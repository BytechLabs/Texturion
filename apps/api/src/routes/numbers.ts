import {
  ASSIGNABLE_ROLES,
  billingCurrencyOf,
  companySettingDefault,
  isValidBusinessHours,
  isValidHoursExceptions,
  NANP_AREA_CODES,
  resolveNumberIdentity,RING_SECONDS_MAX,RING_SECONDS_MIN,roleHasCapability,stateMachines
} from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import type { AfterHoursCalls, RingStrategy } from '@loonext/shared';

import { assertOwnGreeting } from "./companies";
import { assertOwnLeadSource } from "./lead-sources";

import { isValidIanaTimezone } from "./core/timezone";

import { auditDiff } from "../audit/diff";
import { recordAuditFromRequest } from "../audit/log";
import { WRITTEN_SETTINGS } from "../audit/setting-names";
import { requireCapability } from "../auth/company";
import { requireActionConfirmation } from "../auth/confirm-action";
import { resolveNumberAccess } from "../auth/number-access";
import { computeRingContext } from "../calls/runtime";
import { MAX_LEGS_PER_SESSION } from "../calls/transitions";
import {
  convergeExtraNumberQuantity,
  countNonReleasedNumbers,
  countSuspendedNumbers,
  desiredExtraQuantity,
  extraNumberPrice,
  extraNumberPurchasable,
  findExtraNumberItem,
  setExtraNumberQuantity,
  syncPaidExtraCapacity,
} from "../billing/extra-numbers";
import { idempotencyKey } from "../billing/idempotency";
import { claimNumberAllowance } from "../billing/number-allowance";
import { PENDING_PLAN_NUMBER_LIMIT } from "../billing/pending-plan";
import { loadNumberHealth } from "../messaging/number-health-read";
import { NUMBER_PROVISION_CHURN_CAP, PLAN_LIMITS } from '../billing/plans';
import type { PlanId } from '../billing/plans';
import { getStripe } from "../billing/stripe";
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure, workerEnv } from "../observability/capture";
import { ApiError, errorResponse } from "../http/errors";
import {
  parseJsonBody,
  parseOptionalJsonBody,
  parseWith,
  pathUuid,
} from "./core/http";
import { areaCodeOf, giveUpNumber, isStillOurs, MAX_PROVISION_ATTEMPTS, resumeProvisioning } from '../telnyx/provisioning';
import type { PhoneNumberRow } from '../telnyx/provisioning';

/**
 * Numbers routes (SPEC §7 route table, §4.2/§4.3, §10, §12 step 18). Mounted
 * by the integration layer under `/v1/numbers`, behind the /v1 middleware
 * chain. Read = any member; provision = owner/admin; release = owner only.
 */
export const numbersRoutes = new Hono<AppEnv>();

const NUMBER_COLUMNS =
  "id,company_id,status,source,voice_enabled,provisioning_key," +
  "requested_area_code,country," +
  "number_e164,requested_number_e164,telnyx_phone_number_id,telnyx_order_id,provision_attempts," +
  "last_provision_error,provision_failure_reason,updated_at,created_at," +
  "suspended_at,released_at,kept_until";

/** What a number can keep for itself. Null in a column follows the workspace. */
const OWN_SETTING_COLUMNS = [
  "label",
  "voicemail_greeting",
  "voicemail_greeting_id",
  "away_message",
  "mctb_enabled",
  "mctb_message",
  "timezone",
  "business_hours",
  "business_hours_exceptions",
  "after_hours_calls",
  "after_hours_greeting_id",
  "ring_strategy",
  "ring_seconds",
];

type NumberRowFull = PhoneNumberRow & {
  voice_enabled?: boolean;
} & Record<string, unknown>;

/**
 * Vendor ids and provisioning internals stay server-side. The COARSE
 * failure_reason + provision_attempts + a derived `retrying` flag ARE exposed
 * so the UI can render provision_failed honestly and actionably — but the raw
 * last_provision_error and every telnyx_* id are never sent.
 */
function sanitizeNumber(row: NumberRowFull, role: MemberRole) {
  return {
    id: row.id,
    status: row.status,
    // #722: what this member may do to the number now, from the shared
    // machine. Remediation is for a failed BUY only (the route refuses any
    // other source), so it is withheld from a hosted or ported number.
    allowed_actions: stateMachines
      .allowedActions(
        stateMachines.phoneNumberMachine,
        row.status as stateMachines.PhoneNumberState,
        role,
      )
      .filter((action) => action !== "remediate" || row.source === "provisioned"),
    // Hosted-vs-purchased + voice state (FEATURE-GAPS voice wave): the web
    // renders keep-your-number rows differently from bought inventory.
    source: row.source,
    voice_enabled: row.voice_enabled ?? false,
    // Every client names the row by this, so a hosted number still waiting on
    // its carrier shows the number that was asked for.
    number_e164: row.number_e164 ?? row.requested_number_e164 ?? null,
    country: row.country,
    requested_area_code: row.requested_area_code,
    failure_reason: row.provision_failure_reason,
    provision_attempts: row.provision_attempts,
    // Still auto-retrying under the cron budget vs. genuinely stuck (out of
    // attempts) — drives "we're retrying" vs "choose a number" copy.
    retrying:
      row.status === "provision_failed" &&
      row.provision_attempts < MAX_PROVISION_ATTEMPTS,
    created_at: row.created_at ?? null,
    suspended_at: row.suspended_at ?? null,
    released_at: row.released_at ?? null,
    // Until when this person can take the number back. Null for anybody who can't.
    kept_until:
      roleHasCapability(role, "workspace.own") &&
      row.kept_until &&
      Date.parse(row.kept_until) > Date.now()
        ? row.kept_until
        : null,
  };
}

async function listCompanyNumbers(
  db: SupabaseClient,
  companyId: string,
): Promise<NumberRowFull[]> {
  const { data, error } = await db
    .from("phone_numbers")
    .select([NUMBER_COLUMNS, ...OWN_SETTING_COLUMNS].join(","))
    .eq("company_id", companyId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  return (data ?? []) as unknown as NumberRowFull[];
}

/** Whether one more number would work, counted as `api_take_back_number` counts it. */
async function planHasRoom(db: SupabaseClient, companyId: string, rows: NumberRowFull[]): Promise<boolean> {
  const { data, error } = await db
    .from("companies")
    .select("plan,paid_extra_numbers")
    .eq("id", companyId)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const [company]: { plan: PlanId | null; paid_extra_numbers: number }[] = data;
  const included = company.plan ? PLAN_LIMITS[company.plan].numbers : 0;
  return rows.filter((row) => row.status !== "released").length < included + company.paid_extra_numbers;
}

/** GET /v1/numbers — any member: list numbers with status (SPEC §7). */
numbersRoutes.get("/", async (c) => {
  const db = getDb(getEnv(c.env));
  const [rows, access, health] = await Promise.all([
    listCompanyNumbers(db, c.get("companyId")),
    // #106: a restricted member must not even see a number hidden from them (the
    // composer's "text from" picker reads this list). Owners/admins and no-rules
    // companies resolve unrestricted and skip the filter.
    resolveNumberAccess(db, {
      companyId: c.get("companyId"),
      userId: c.get("userId"),
      role: c.get("role"),
    }),
    // #235: the number's own delivery health, so a degraded line is visible in
    // the app rather than discovered from a customer who stopped getting
    // replies. Best-effort: a failure here must never take down the numbers
    // list, which is what the composer's "text from" picker reads. No health is
    // the same as healthy, the honest reading of "we have not assessed this".
    loadNumberHealth(db, c.get("companyId")),
  ]);
  const visible =
    access.hiddenNumberIds === null
      ? rows
      : ((hidden) => rows.filter((row) => !hidden.has(row.id)))(
          new Set(access.hiddenNumberIds),
        );

  // #366: how many people an inbound call to this number could ring.
  //
  // Derived from THE SAME function the live call uses, rather than counted
  // separately here. A second implementation of "who is eligible" would drift
  // from the real fan-out, and a stale "you have 26 people" is worse than no
  // number — it sends an owner looking for a problem that already resolved.
  //
  // Best-effort, like the health read above: this is a note on a settings
  // screen, and it must never take down the list the composer's "text from"
  // picker depends on.
  const ringTargets = new Map<string, number>();
  await Promise.all(
    visible
      .filter((row) => row.status === "active")
      .map(async (row) => {
        try {
          const { dialTargets } = await computeRingContext(
            db,
            c.get("companyId"),
            row.id,
          );
          ringTargets.set(row.id, dialTargets.length);
        } catch (error) {
          void reportHandledFailure(workerEnv(), "number-ring-target-count", error, {
            ids: { phoneNumberId: row.id },
          });
        }
      }),
  );

  // A company holds at most 2 numbers (SPEC §2) — the list envelope keeps the
  // §7 shape with no second page ever.
  const numbers = visible.map((row) => sanitizeNumber(row, c.get("role")));
  const isFull =
    numbers.some((number) => number.kept_until !== null) &&
    !(await planHasRoom(db, c.get("companyId"), rows));
  return c.json({
    data: visible.map((row, index) => ({
      ...numbers[index],
      // What taking this number back would do now (D322).
      comes_back_on_hold: numbers[index].kept_until !== null && isFull,
      // A workspace with one number sets everything on the workspace, so the
      // apps offer a number's own settings only once there is a second number
      // or something here to undo.
      has_own_settings: OWN_SETTING_COLUMNS.some(
        (column) => (row[column] ?? null) !== null,
      ),
      health: health.get(row.id) ?? null,
      /** #366: null when it could not be resolved — never a guess. */
      ring_targets: ringTargets.get(row.id) ?? null,
      /** The ceiling itself, so a client never hard-codes 24. */
      ring_target_limit: MAX_LEGS_PER_SESSION,
    })),
    /**
     * #286 — how many numbers this member cannot see.
     *
     * The filter above is silent, and silence is the worse failure. A tech who
     * knows the shop has two lines and finds one in the picker reads that as
     * the app being broken, and the person they ask is the owner, who has to
     * work out that they configured it on purpose (#106).
     *
     * A COUNT and nothing else. Naming the numbers would undo the access rule
     * it is explaining, and a member does not need to know which line exists
     * to understand that one does.
     */
    hidden_count: rows.length - visible.length,
    next_cursor: null,
  });
});

const provisionBodySchema = z
  .strictObject({
    // The user must give agency to their number BEFORE we order (issue #75): a
    // specific E.164 (US, and any revealed number) is ordered exactly; a bare
    // area code (masked/CA inventory) assigns a number in that code. One is
    // required — we never auto-pick a number the user hasn't chosen.
    requested_area_code: z
      .string()
      .trim()
      .regex(/^[2-9]\d{2}$/, "must be a 3-digit area code")
      .optional(),
    chosen_number_e164: z
      .string()
      .trim()
      .regex(/^\+1\d{10}$/, "must be an E.164 NANP number")
      .optional(),
  })
  .refine((b) => Boolean(b.chosen_number_e164 || b.requested_area_code), {
    error: "a chosen number or an area code is required",
  });

const idempotencyKeySchema = z.uuid();

interface SlotResult {
  outcome:
    | "created"
    | "exists"
    | "plan_limit"
    | "sole_prop_cap"
    | "provision_cap";
  number: NumberRowFull | null;
}

/**
 * POST /v1/numbers/provision — owner/admin (SPEC §7, §10): Pro's 2nd number.
 * Gate order: role → Idempotency-Key (client UUID, §7) → area-code validation
 * against the shared NANP table (country fixed to the company's) → active
 * subscription (402) → idempotent replay → #277 not paused (402) → the atomic
 * slot claim (`provision_number_slot` RPC:
 * company-row lock + count-vs-plan + §4.2 sole-prop cap + insert, one
 * transaction) → the §4.3 saga from S2.
 */
numbersRoutes.post("/provision", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");

  const rawKey = c.req.header("Idempotency-Key");
  const parsedKey = idempotencyKeySchema.safeParse(rawKey);
  if (!parsedKey.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Idempotency-Key header (a client-generated UUID) is required.",
      { key: "apiRefusals.idempotencyKeyRequired" },
    );
  }
  const body = await parseJsonBody(c, provisionBodySchema);

  const { data: companyRows, error: companyError } = await db
    .from("companies")
    .select(
      "id,country,subscription_status,plan,us_texting_enabled," +
        "stripe_subscription_id,paid_capacity_epoch,paused_at,pending_plan," +
        // #522: what Stripe actually charges this workspace. The extra-number
        // prices are filed in USD only, so a subscription billed in anything
        // else cannot take one.
        "billing_currency",
    )
    .eq("id", companyId)
    .limit(1);
  if (companyError) {
    throw new Error(`companies lookup failed: ${companyError.message}`);
  }
  const company = (companyRows?.[0] ?? null) as unknown as {
    id: string;
    country: "US" | "CA";
    subscription_status: string;
    plan: PlanId | null;
    pending_plan?: PlanId | null;
    us_texting_enabled: boolean;
    stripe_subscription_id: string | null;
    /** #110 raise fence — read BEFORE any billing conclusion below. */
    paid_capacity_epoch: number;
    /** #277 pause. Optional: a row read before the column shipped has no key. */
    paused_at?: string | null;
    /** #328/#522. Read through `billingCurrencyOf` — absent means USD. */
    billing_currency?: string | null;
  } | null;
  if (!company) throw new ApiError("not_found", "Company not found.");

  // Resolve the request to a concrete area code (fixed to the company's country)
  // and, when the user picked a specific number, the exact E.164 to order. A
  // chosen number is validated against its OWN area code's country (issue #75:
  // pick-then-order, never auto-assign).
  let chosen: string | null = null;
  let areaCode: string;
  if (body.chosen_number_e164) {
    const ndc = areaCodeOf(body.chosen_number_e164);
    const entry = ndc ? NANP_AREA_CODES[ndc] : undefined;
    if (!ndc || !entry?.geographic) {
      throw new ApiError(
        "validation_failed",
        "chosen_number_e164 is not an assigned US/CA geographic number.",
        { key: "apiRefusals.numberNotAssigned" },
      );
    }
    if (entry.country !== company.country) {
      throw new ApiError(
        "validation_failed",
        `chosen_number_e164 must be a ${company.country} number (the company's country).`,
        { key: "apiRefusals.numberCountryMismatch", vars: { country: company.country } },
      );
    }
    chosen = body.chosen_number_e164;
    areaCode = ndc;
  } else {
    const code = body.requested_area_code!;
    const entry = NANP_AREA_CODES[code];
    if (!entry?.geographic) {
      throw new ApiError(
        "validation_failed",
        "requested_area_code is not an assigned US/CA geographic area code.",
        { key: "apiRefusals.areaCodeNotAssigned" },
      );
    }
    if (entry.country !== company.country) {
      throw new ApiError(
        "validation_failed",
        `requested_area_code must be a ${company.country} area code (the company's country).`,
        { key: "apiRefusals.areaCodeCountryMismatch", vars: { country: company.country } },
      );
    }
    areaCode = code;
  }

  if (company.subscription_status !== "active" || company.plan === null) {
    return errorResponse(
      c,
      "subscription_inactive",
      "An active subscription is required to provision a number.",
    );
  }

  // Idempotent replay FIRST (§7): a retried Idempotency-Key whose original
  // request already created the row must return it — BEFORE the paid-extra
  // branch below, which would otherwise re-derive the world from the NEW count
  // (409ing a Starter retry at the hard max, or replaying the Stripe key with
  // different params). The slot RPC has the same replay check, but the paid
  // branch runs before the RPC, so the route needs its own.
  {
    const { data: replayRows, error: replayError } = await db
      .from("phone_numbers")
      .select(NUMBER_COLUMNS)
      .eq("company_id", companyId)
      .eq("provisioning_key", parsedKey.data)
      .limit(1);
    if (replayError) {
      throw new Error(`replay lookup failed: ${replayError.message}`);
    }
    const replay = (replayRows?.[0] ?? null) as unknown as NumberRowFull | null;
    if (replay) return c.json(sanitizeNumber(replay, c.get("role")), 200);
  }

  /**
   * #277 — a paused workspace does not buy numbers.
   *
   * The subscription test above cannot catch this: a pause is a licensed-PRICE
   * swap, so `subscription_status` is genuinely 'active' and `plan` is genuinely
   * populated (it is what they resume onto). Both of that gate's terms survive a
   * pause, so without this line a paused crew could be charged $4-5/mo for an
   * extra number they are gated from texting from and gated from calling on —
   * and even an INCLUDED number is not free to us, since we pay the carrier to
   * hold it while they pay only the holding fee.
   *
   * Placed AFTER the idempotent replay on purpose. A replay returns a row that
   * already exists and moves no money; refusing it would strand a purchase that
   * completed just before the pause behind a lost HTTP response, with no way to
   * discover the number they already own. Every path that can ORDER or CHARGE
   * is below this line.
   *
   * `?? null` rather than a bare `!== null`: a row that carries no such key
   * reads undefined, and the safe reading of "we do not know" is "not paused" —
   * the same coalesce, for the same reason, as getSendGates and the calls
   * route. Nothing re-mirrors a paused workspace on a timer (see the note at
   * that coalesce in routes/calls.ts), so the one way this gate could read
   * undefined forever is a select that stops asking for the column, which is
   * what numbers.test.ts NP-5 pins.
   */
  if ((company.paused_at ?? null) !== null) {
    return errorResponse(
      c,
      "workspace_paused",
      "Your plan is paused, so you can't add a number right now. The numbers " +
        "you already have are being held. Resume your plan in billing and " +
        "you can add another straight away.",
    );
  }

  // #105 (#80): numbers beyond the plan's included count are PAID extras
  // ($5/mo Starter, $4/mo Pro; Starter hard-capped at 2 total; US-enabled
  // companies only). EVERY gate that could refuse the number runs BEFORE the
  // Stripe charge (never charge-then-409): purchasability, the §4.2 sole-prop
  // cap, and the #74 churn cap are all pre-checked here; the RPC re-checks
  // them atomically. The quantity is bumped BEFORE the slot claim with an
  // Idempotency-Key-derived Stripe key, so a retried request never
  // double-charges — and a later order failure never loses the paid capacity
  // (the slot stays open; remediation fills it without a new charge). Within
  // the included count this path is never consulted (no Stripe read).
  const included = PLAN_LIMITS[company.plan].numbers;
  const currentCount = await countNonReleasedNumbers(db, companyId);
  if (company.pending_plan && currentCount >= PLAN_LIMITS[company.pending_plan].numbers) {
    return errorResponse(c, "conflict", "Your scheduled plan has no room for another phone number.", { key: "apiRefusals.scheduledPlanNumberLimit" });
  }
  if (currentCount >= included) {
    const purchasable = extraNumberPurchasable({
      plan: company.plan,
      currentCount,
      country: company.country,
      usTextingEnabled: company.us_texting_enabled,
      billingCurrency: billingCurrencyOf(company.billing_currency),
    });
    if (!purchasable.ok) {
      return errorResponse(c, "conflict", purchasable.reason, { key: "apiRefusals.extraNumberPlanLimit" });
    }
    // §4.2 sole-prop cap — mirror the RPC's predicate so the refusal lands
    // before any money moves.
    const { data: soleRows, error: soleError } = await db
      .from("messaging_registrations")
      .select("id")
      .eq("company_id", companyId)
      .eq("kind", "brand")
      .eq("sole_proprietor", true)
      .limit(1);
    if (soleError) {
      throw new Error(`sole-prop lookup failed: ${soleError.message}`);
    }
    if ((soleRows ?? []).length > 0 && currentCount >= 1) {
      return errorResponse(
        c,
        "conflict",
        "Sole Proprietor registration allows 1 phone number.",
        { key: "apiRefusals.soleProprietorNumberLimit" },
      );
    }
    // #74 churn cap — same pre-check, same copy as the RPC outcome.
    const { data: churnRows, error: churnError } = await db
      .from("companies")
      .select("number_provision_count")
      .eq("id", companyId)
      .limit(1);
    if (churnError) {
      throw new Error(`churn count lookup failed: ${churnError.message}`);
    }
    const provisioned = Number(churnRows?.[0]?.number_provision_count ?? 0);
    if (provisioned >= NUMBER_PROVISION_CHURN_CAP) {
      return errorResponse(
        c,
        "conflict",
        "You've set up new numbers many times on this account. Contact support to add another.",
        { key: "apiRefusals.numberSetupLimit" },
      );
    }
    const price = extraNumberPrice(env, company.plan);
    if (!price || !company.stripe_subscription_id) {
      // Fail CLOSED: no provisioned price (or no subscription id to bill) →
      // extras are not sellable here — never a free extra number.
      return errorResponse(
        c,
        "conflict",
        "Extra numbers aren't available yet. Contact support.",
        { key: "apiRefusals.extraNumberUnavailable" },
      );
    }
    const stripe = getStripe(env);
    const subscription = await stripe.subscriptions.retrieve(
      company.stripe_subscription_id,
    );
    if (subscription.schedule) {
      // #18: a pending plan change owns the subscription's items — a quantity
      // bump would be rejected or undone at rollover. Rare; say so plainly.
      return errorResponse(
        c,
        "conflict",
        "A plan change is scheduled on your account. Add the number after it completes at the period end.",
        { key: "apiRefusals.numberWaitForPlanChange" },
      );
    }
    const quantity = desiredExtraQuantity(currentCount + 1, company.plan);
    try {
      await setExtraNumberQuantity({
        stripe,
        subscription,
        price,
        quantity,
        // The charge lands NOW — the customer pays for the extra as they add
        // it, never a surprise at the next invoice.
        proration: "always_invoice",
        idempotencyKey: idempotencyKey(
          companyId,
          "extra_number_buy",
          parsedKey.data,
        ),
      });
    } catch (error) {
      // A raced concurrent first-extra buy: the loser's item CREATE hits
      // Stripe's one-item-per-price rule. Clean conflict, not a 500 — the
      // winner's quantity is live, so a retry sees it and updates instead.
      const message = error instanceof Error ? error.message : String(error);
      if (/same price|duplicate/i.test(message)) {
        return errorResponse(
          c,
          "conflict",
          "Another number purchase just went through on this account. Try again in a moment.",
          { key: "apiRefusals.numberPurchaseInProgress" },
        );
      }
      throw error;
    }
    // #110 VERIFY-AFTER-WRITE: re-read the live item before trusting our own
    // intent. Two ways the write above can be a ghost: (a) Stripe replayed a
    // CACHED create for an item a later converge already deleted (same key
    // within the 24h idempotency window — no new item, no charge); (b) a
    // concurrent converge credited the quantity right after our write. Either
    // way the customer is NOT billed for `quantity` — admitting would mint a
    // free number, so fail closed and ask for a fresh attempt.
    const verified = await stripe.subscriptions.retrieve(
      company.stripe_subscription_id,
    );
    const liveQuantity = findExtraNumberItem(verified, price)?.quantity ?? 0;
    if (liveQuantity < quantity) {
      return errorResponse(
        c,
        "conflict",
        "A billing update just ran on this account and the purchase didn't complete. Try again.",
        { key: "apiRefusals.numberBillingChangedRetry" },
      );
    }
    // Mirror the bought capacity into companies.paid_extra_numbers — the slot
    // claim below reads it UNDER the company lock. The RAISE is fenced with
    // the epoch read at the top of this request: if any converge claimed a
    // credit since, the raise is refused and we fail closed (a stale
    // conclusion must never resurrect credited capacity).
    const sync = await syncPaidExtraCapacity(
      db,
      companyId,
      quantity,
      company.paid_capacity_epoch,
    );
    if (!sync.applied) {
      return errorResponse(
        c,
        "conflict",
        "A billing update just ran on this account. Try again in a moment.",
        { key: "apiRefusals.numberBillingChangedRetry" },
      );
    }
  }

  const { data: slotData, error: slotError } = await db.rpc(
    "provision_number_slot",
    {
      p_company_id: companyId,
      p_provisioning_key: parsedKey.data,
      p_requested_area_code: areaCode,
      p_country: company.country,
      // #110: the Worker passes the plan-INCLUDED allowance; the RPC adds the
      // paid capacity from companies.paid_extra_numbers under its row lock.
      p_included_numbers: included,
      p_chosen_number_e164: chosen,
      p_provision_cap: NUMBER_PROVISION_CHURN_CAP,
    },
  );
  if (slotError) {
    if (slotError.code === PENDING_PLAN_NUMBER_LIMIT) {
      return errorResponse(c, "conflict", "Your scheduled plan has no room for another phone number.", { key: "apiRefusals.scheduledPlanNumberLimit" });
    }
    throw new Error(`provision_number_slot failed: ${slotError.message}`);
  }
  const slot = parseWith(
    z.object({
      outcome: z.enum([
        "created",
        "exists",
        "plan_limit",
        "sole_prop_cap",
        "provision_cap",
      ]),
      number: z.record(z.string(), z.unknown()).nullable(),
    }),
    slotData,
  ) as SlotResult;

  if (slot.outcome === "plan_limit") {
    // Reachable only via a raced concurrent provision (the paid path already
    // raised the allowance). A bumped-but-unused quantity is credited back by
    // the daily reconcile's convergence, or consumed by the racer's number.
    return errorResponse(
      c,
      "conflict",
      "Another number was just added on this account. Check Settings › Numbers, then try again if you still need one more.",
      { key: "apiRefusals.numberCheckNewPurchase" },
    );
  }
  if (slot.outcome === "sole_prop_cap") {
    // §4.2: Sole Proprietor registration is capped at 1 number regardless of plan.
    return errorResponse(
      c,
      "conflict",
      "Sole Proprietor registration allows 1 phone number.",
      { key: "apiRefusals.soleProprietorNumberLimit" },
    );
  }
  if (slot.outcome === "provision_cap") {
    // #74 churn cap: too many lifetime provisions on this company. Each buys a
    // fresh Telnyx number, so we stop the cycle and hand off to support (who can
    // reset the counter) rather than keep purchasing.
    return errorResponse(
      c,
      "conflict",
      "You've set up new numbers many times on this account. Contact support to add another.",
      { key: "apiRefusals.numberSetupLimit" },
    );
  }
  if (!slot.number) throw new Error("provision_number_slot returned no row");

  if (slot.outcome === "exists") {
    // Idempotent replay (§7): the same Idempotency-Key returns the same row.
    return c.json(sanitizeNumber(slot.number, c.get("role")), 200);
  }

  const provisioned = await resumeProvisioning(
    env,
    slot.number,
  );
  return c.json(sanitizeNumber(provisioned as NumberRowFull, c.get("role")), 201);
});

/**
 * DELETE /v1/numbers/:id — owner only (SPEC §7, §12 step 18): release a
 * number (type-to-confirm in the UI, needed pre-downgrade, never automatic).
 * It can be taken back for a month (D322, POST /v1/numbers/:id/take-back).
 */
/**
 * The body exists only to carry the confirmation code (#537 audit). A DELETE with a
 * body is already how `/v1/device-push-tokens` works, and the alternative — a code in
 * a query string — puts a credential in every access log between here and the
 * customer.
 */
const releaseBodySchema = z.object({
  confirmation_code: z.string().trim().min(1).max(16).optional(),
});

numbersRoutes.delete("/:id", requireCapability("workspace.own"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const body = await parseOptionalJsonBody(c, releaseBodySchema);

  const row = await findNumber(db, companyId, id);
  if (!row) return noSuchNumber(c);
  if (row.status === "released") {
    return errorResponse(c, "conflict", "This number is already released.", { key: "apiRefusals.numberAlreadyReleased" });
  }

  // #537 audit: the line goes silent at once, and whoever holds this number after its
  // month receives the texts this business's customers send it. Typing the number to
  // confirm guards against a slip; it is no guard at all against somebody who is not the owner. Asked AFTER
  // the lookup so an already-released number still says so plainly rather than
  // demanding a code for something that cannot happen.
  const refused = await requireActionConfirmation(
    c,
    "release_number",
    "giving this number up",
    body.confirmation_code,
  );
  if (refused) return refused;

  const released = await giveUpNumber(env, row);

  // #105: releasing a PAID extra stops its billing right away — converge the
  // Stripe quantity down to the formula (credit rides the next invoice).
  // Best-effort: a failure here never blocks the release (the number is gone
  // either way) — the daily reconcile converges as the backstop.
  try {
    const { data: companyRows } = await db
      .from("companies")
      .select("plan,stripe_subscription_id,subscription_status,paused_at")
      .eq("id", companyId)
      .limit(1);
    const company = (companyRows?.[0] ?? null);
    if (company?.plan && company.stripe_subscription_id) {
      await convergeExtraNumberQuantity({
        env,
        db,
        stripe: getStripe(env),
        companyId,
        plan: company.plan,
        stripeSubscriptionId: company.stripe_subscription_id,
        now: new Date(),
      });
      const isPlanRunning = company.subscription_status === "active" && !company.paused_at;
      if (isPlanRunning && (await countSuspendedNumbers(db, companyId)) > 0) {
        await fillPlanFromHold(db, companyId, company.plan);
      }
    }
  } catch (error_) {
    void reportHandledFailure(env, "extra-number-release-convergence", error_, {
      ids: { companyId },
    });
  }

  return c.json(sanitizeNumber(released as NumberRowFull, c.get("role")));
});

/** The place a released number leaves goes to one on hold, which would otherwise be sold for it. */
async function fillPlanFromHold(db: SupabaseClient, companyId: string, plan: PlanId): Promise<void> {
  const { data, error } = await db
    .from("companies")
    .select("paid_extra_numbers")
    .eq("id", companyId)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  await claimNumberAllowance(db, {
    companyId,
    included: PLAN_LIMITS[plan].numbers,
    paidExtras: data[0].paid_extra_numbers,
  });
}

/**
 * POST /v1/numbers/:id/take-back — owner only: undo a release while the carrier
 * still keeps the number for us (D322). It works again at once when the plan has room
 * for it. When it has none the number comes back on hold, which costs nothing, and its
 * own row then offers to add it to the plan.
 */
numbersRoutes.post("/:id/take-back", requireCapability("workspace.own"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");

  const row = await findNumber(db, companyId, id);
  if (!row) return noSuchNumber(c);
  // Pressed twice, or a second time after the answer was lost.
  if (row.status !== "released") return c.json(sanitizeNumber(row, c.get("role")));

  const { data, error } = await db
    .from("companies")
    .select("plan,subscription_status,paused_at")
    .eq("id", companyId)
    .is("deleted_at", null)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const company = data[0] as
    | { plan: PlanId | null; subscription_status: string; paused_at: string | null }
    | undefined;
  const needsPlan = () =>
    errorResponse(c, "conflict", "Your plan isn't active right now. Once it is, you can take this number back.", {
      key: "apiRefusals.numberTakeBackNeedsPlan",
    });
  if (!company?.plan || company.subscription_status !== "active" || company.paused_at) return needsPlan();

  const gone = () =>
    errorResponse(c, "conflict", "This number went back to the phone company, so it can't be taken back.", {
      key: "apiRefusals.numberWentBack",
    });
  if (!row.kept_until || !row.telnyx_phone_number_id || !(await isStillOurs(env, row.telnyx_phone_number_id))) {
    return gone();
  }

  const { data: outcome, error: takeBackError } = await db.rpc("api_take_back_number", {
    p_company_id: companyId,
    p_number_id: id,
    p_included: PLAN_LIMITS[company.plan].numbers,
  });
  if (takeBackError?.code === PENDING_PLAN_NUMBER_LIMIT) {
    return errorResponse(c, "conflict", "Your scheduled plan has no room for another phone number.", { key: "apiRefusals.scheduledPlanNumberLimit" });
  }
  // Another workspace has it in service by now.
  if (takeBackError?.code === "23505") return gone();
  if (takeBackError) throw new Error(`api_take_back_number failed: ${takeBackError.message}`);
  if (outcome === "sole_prop_cap") {
    return errorResponse(c, "conflict", "Sole Proprietor registration allows 1 phone number.", {
      key: "apiRefusals.soleProprietorNumberLimit",
    });
  }
  if (outcome === "no_room") {
    return errorResponse(c, "conflict", "Another number is already on hold. Add it to your plan or release it, then take this one back.", {
      key: "apiRefusals.numberTakeBackOneOnHold",
    });
  }
  if (outcome === "needs_plan") return needsPlan();

  const back = await findNumber(db, companyId, id);
  // A second press at the same moment finds the number back already.
  if (!back || back.status === "released") return gone();
  return c.json(sanitizeNumber(back, c.get("role")));
});

const noSuchNumber = (c: Context<AppEnv>) => errorResponse(c, "not_found", "No such number.");

async function findNumber(db: SupabaseClient, companyId: string, id: string): Promise<NumberRowFull | null> {
  const { data, error } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("id", id)
    .eq("company_id", companyId)
    .limit(1);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  return (data?.[0] ?? null) as unknown as NumberRowFull | null;
}

/**
 * #106: who can use a number, in the settings model's three shapes. `everyone`
 * clears the rules (the default — full use for the whole team); `role` and
 * `users` restrict to that principal set at ONE level ('text' = full,
 * 'note' = read + internal notes only). Anyone outside the set has no access:
 * the number and its conversations are hidden. Owners/admins always retain
 * full access (enforced in the resolver — no self-lockout).
 */
const accessBodySchema = z.discriminatedUnion("access", [
  z.strictObject({ access: z.literal("everyone") }),
  z.strictObject({
    access: z.literal("role"),
    role: z.enum(["admin", "member"]),
    level: z.enum(["text", "note"]),
  }),
  z.strictObject({
    access: z.literal("users"),
    user_ids: z.array(z.uuid()).min(1).max(50),
    level: z.enum(["text", "note"]),
  }),
]);

/**
 * #307 — this line's own identity, and what it inherits.
 *
 * GET returns every field RESOLVED plus whether each came from the workspace,
 * because a screen showing resolved text in a box cannot otherwise tell an
 * owner whether editing it changes one line or all of them — the difference
 * between fixing a sales greeting and rewriting the one their customers
 * already know.
 *
 * PATCH takes null to CLEAR an override back to inherit. That is the whole
 * shape of the feature: a cleared box restores the workspace value rather
 * than silencing the line, so an owner can always get back to where they
 * started without knowing what they started with.
 */
/**
 * Exported so a test can assert the GET returns everything the PATCH accepts.
 *
 * #278 shipped four new fields on this route and the GET returned none of
 * them: the clients read `.inherited` off `undefined` and the identity dialog
 * crashed. Nothing caught it, because the PATCH tests assert a status and the
 * client tests mock this call. A list of fields kept in two places by hand is
 * a list that will differ again, so the guard derives one from the other.
 */
export const identityBodySchema = z
  .strictObject({
    label: z.string().trim().max(60).nullable().optional(),
    voicemail_greeting: z.string().max(1000).nullable().optional(),
    away_message: z.string().max(1000).nullable().optional(),
    // Tri-state, and the third state is the point: false is "this line stays
    // silent when missed" and null is "do whatever the workspace does". A
    // two-state boolean cannot say the second, so a line could never go back
    // to following the workspace once it had been touched.
    mctb_enabled: z.boolean().nullable().optional(),
    mctb_message: z.string().max(1000).nullable().optional(),
    // #309: which RECORDING plays. Null is the written words, which is
    // what a line does until somebody chooses otherwise.
    voicemail_greeting_id: z.uuid().nullable().optional(),
    // The clock this line keeps. Structural validity is checked below with
    // the SAME validators the workspace route uses — a second near-identical
    // rule here is how two surfaces end up disagreeing about what a valid
    // Tuesday looks like.
    timezone: z.string().trim().min(1).max(100).nullable().optional(),
    business_hours: z
      .record(z.string(), z.object({ open: z.string(), close: z.string() }).nullable())
      .nullable()
      .optional(),
    business_hours_exceptions: z.array(z.unknown()).nullable().optional(),
    // #278: what a call to THIS line does outside those hours, and which
    // recording says so. Null is inherit on both, the same tri-state rule
    // mctb_enabled needed — a line that has been set to take messages after
    // hours must be able to go back to following the workspace.
    after_hours_calls: z
      .enum(["ring_everyone", "on_call_only", "voicemail"])
      .nullable()
      .optional(),
    after_hours_greeting_id: z.uuid().nullable().optional(),
    // #278: how this line's phones ring, and for how long. Null is inherit on
    // both — the same tri-state every override here needs.
    ring_strategy: z.enum(["all", "in_turn"]).nullable().optional(),
    ring_seconds: z
      .number()
      .int()
      .min(RING_SECONDS_MIN)
      .max(RING_SECONDS_MAX)
      .nullable()
      .optional(),
    /**
     * #301 — where calls and texts to THIS line come from.
     *
     * The one field on this route that does NOT inherit, and the exception is
     * the point: a lead source is a fact about a specific line — the number on
     * the truck, the number in the ad — and a workspace-level default would
     * attribute every line to the same place, which is the opposite of what
     * tracking numbers are for. Null means untracked, not "use the
     * workspace's", so it never reaches `resolveNumberIdentity`.
     */
    lead_source_id: z.uuid().nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    error: "give at least one field to change",
  });

/** Blank is CLEAR, never an empty override — the resolver's rule, at the door. */
function overrideValue(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value.trim() === "" ? null : value;
}

/** The number's identity, resolved against its workspace. */
async function loadIdentity(
  db: ReturnType<typeof getDb>,
  companyId: string,
  numberId: string,
) {
  const [numberRes, companyRes] = await Promise.all([
    db
      .from("phone_numbers")
      // ONE literal, deliberately: splitting it with `+` defeats the client's
      // literal-type inference and the row stops being assignable.
      .select(
        "id,label,voicemail_greeting,away_message,mctb_enabled,mctb_message,timezone,business_hours,business_hours_exceptions,voicemail_greeting_id,after_hours_calls,after_hours_greeting_id,ring_strategy,ring_seconds,lead_source_id",
      )
      .eq("company_id", companyId)
      .eq("id", numberId)
      .limit(1),
    db
      .from("companies")
      .select(
        "name,timezone,voicemail_greeting,away_message,away_enabled,mctb_enabled,mctb_message,business_hours,business_hours_exceptions,voicemail_greeting_id,after_hours_calls,after_hours_greeting_id,ring_strategy,ring_seconds",
      )
      .eq("id", companyId)
      .limit(1),
  ]);
  if (numberRes.error) {
    throw new Error(`phone_numbers lookup failed: ${numberRes.error.message}`);
  }
  if (companyRes.error) {
    throw new Error(`companies lookup failed: ${companyRes.error.message}`);
  }
  const number = (numberRes.data ?? [])[0] as
    | {
        id: string;
        label: string | null;
        voicemail_greeting: string | null;
        away_message: string | null;
        mctb_enabled: boolean | null;
        mctb_message: string | null;
        timezone: string | null;
        business_hours: unknown;
        business_hours_exceptions: unknown;
        voicemail_greeting_id: string | null;
        after_hours_calls: AfterHoursCalls | null;
        after_hours_greeting_id: string | null;
        ring_strategy: RingStrategy | null;
        ring_seconds: number | null;
        lead_source_id: string | null;
      }
    | undefined;
  if (!number) return null;

  const [company] = companyRes.data ?? [];

  const identity = resolveNumberIdentity(
    {
      name: company.name,
      timezone: company.timezone,
      voicemailGreeting: company.voicemail_greeting,
      awayMessage: company.away_message,
      awayEnabled: company.away_enabled,
      businessHours: company.business_hours,
      businessHoursExceptions: company.business_hours_exceptions,
      mctbEnabled: company.mctb_enabled,
      mctbMessage: company.mctb_message,
      voicemailGreetingId: company.voicemail_greeting_id,
      // A workspace row's value is NOT NULL in the schema; the coalesce is for
      // a row read before the column existed, which resolves to the behaviour
      // that predates it.
      afterHoursCalls: company.after_hours_calls ?? companySettingDefault("after_hours_calls"),
      afterHoursGreetingId: company.after_hours_greeting_id,
      ringStrategy: company.ring_strategy ?? companySettingDefault("ring_strategy"),
      ringSeconds: company.ring_seconds ?? companySettingDefault("ring_seconds"),
    },
    {
      label: number.label,
      voicemailGreeting: number.voicemail_greeting,
      awayMessage: number.away_message,
      mctbEnabled: number.mctb_enabled,
      mctbMessage: number.mctb_message,
      timezone: number.timezone,
      businessHours: number.business_hours,
      businessHoursExceptions: number.business_hours_exceptions,
      voicemailGreetingId: number.voicemail_greeting_id,
      afterHoursCalls: number.after_hours_calls,
      afterHoursGreetingId: number.after_hours_greeting_id,
      ringStrategy: number.ring_strategy,
      ringSeconds: number.ring_seconds,
    },
  );

  // #301 rides ALONGSIDE the resolved identity rather than inside it, because
  // it does not inherit. Folding a non-inheriting field into a resolver whose
  // entire contract is "the line's value, else the workspace's" would make the
  // one exception invisible to the next reader.
  // `?? null` and not a bare read: JSON drops an `undefined` key entirely, so a
  // narrower select would silently turn "untracked" into "field absent" — and
  // a client checking `lead_source_id === null` and one checking `in` would
  // then disagree about the same line.
  const leadSourceId = number.lead_source_id ?? null;

  return {
    label: identity.label,
    voicemail_greeting: identity.voicemailGreeting,
    away_message: identity.awayMessage,
    mctb_enabled: identity.mctbEnabled,
    mctb_message: identity.mctbMessage,
    timezone: identity.timezone,
    business_hours: identity.businessHours,
    business_hours_exceptions: identity.businessHoursExceptions,
    voicemail_greeting_id: identity.voicemailGreetingId,
    after_hours_calls: identity.afterHoursCalls,
    after_hours_greeting_id: identity.afterHoursGreetingId,
    ring_strategy: identity.ringStrategy,
    ring_seconds: identity.ringSeconds,
    // #301: a bare value, not a Resolved<> — this one does not inherit, and a
    // shape that claimed it did would have the UI offering "use the
    // workspace's" for a setting no workspace has.
    lead_source_id: leadSourceId,
  };
}

/** GET /v1/numbers/:id/identity — resolved, with what is inherited (O/A). */
numbersRoutes.get("/:id/identity", requireCapability("numbers.manage"), async (c) => {
  const db = getDb(getEnv(c.env));
  const identity = await loadIdentity(db, c.get("companyId"), pathUuid(c, "id"));
  if (!identity) return errorResponse(c, "not_found", "No such number.");
  return c.json(identity);
});

/** PATCH /v1/numbers/:id/identity — set or CLEAR this line's overrides (O/A). */
numbersRoutes.patch("/:id/identity", requireCapability("numbers.manage"), async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const id = pathUuid(c, "id");
  const body = await parseJsonBody(c, identityBodySchema);

  const patch: Record<string, unknown> = {};
  if ("label" in body) patch.label = overrideValue(body.label) ?? null;
  if ("voicemail_greeting" in body) {
    patch.voicemail_greeting = overrideValue(body.voicemail_greeting) ?? null;
  }
  if ("away_message" in body) {
    patch.away_message = overrideValue(body.away_message) ?? null;
  }
  // `?? null` and not `|| null`: false is a real override here, and `||` would
  // quietly turn "this line never texts back" into "follow the workspace" —
  // the one value an owner sets this field to on purpose.
  if ("mctb_enabled" in body) patch.mctb_enabled = body.mctb_enabled ?? null;
  if ("mctb_message" in body) {
    patch.mctb_message = overrideValue(body.mctb_message) ?? null;
  }
  if ("timezone" in body) {
    const zone = overrideValue(body.timezone) ?? null;
    // An unresolvable zone is refused rather than stored. The away clock reads
    // this on every inbound, and an invalid zone there resolves to "open" —
    // so a typo would not error, it would quietly stop the line ever counting
    // as after-hours, which is indistinguishable from the feature being off.
    if (zone !== null && !isValidIanaTimezone(zone)) {
      throw new ApiError(
        "validation_failed",
        "timezone must be a valid IANA zone, like America/Toronto.",
        { key: "apiRefusals.numberInvalidTimezone" },
      );
    }
    patch.timezone = zone;
  }
  // The SAME validators the workspace route uses. Two surfaces with two
  // near-identical rules is how they end up disagreeing about what a valid
  // Tuesday looks like.
  if ("business_hours" in body) {
    if (body.business_hours !== null && !isValidBusinessHours(body.business_hours)) {
      throw new ApiError(
        "validation_failed",
        "business_hours must map weekdays (mon..sun) to { open, close } HH:MM windows.",
        { key: "apiRefusals.numberInvalidBusinessHours" },
      );
    }
    patch.business_hours = body.business_hours ?? null;
  }
  // #309/#278 — the two greeting SELECTIONS, each checked against this
  // workspace's own recordings.
  //
  // This USED to say the check was unnecessary because "this row is already
  // scoped by company_id below". That reasoning was wrong, and finding out why
  // is worth writing down: the company scope decides which phone_numbers ROW
  // is updated, not which id is stored in it. The FK only requires the
  // greeting to exist somewhere. So a member could store another workspace's
  // greeting id on their own line, and the identity screen would show it
  // selected.
  //
  // Nothing ever PLAYED, because `greetingAudioUrl` re-scopes its own read by
  // company and falls back to TTS on a miss — which is exactly why this went
  // unnoticed: the only symptom was an owner seeing a greeting chosen that
  // their callers never heard. Refused here now, at the one door that writes
  // it, rather than relying on a downstream read to keep being careful.
  for (const key of ["voicemail_greeting_id", "after_hours_greeting_id"] as const) {
    if (!(key in body)) continue;
    const greetingId = body[key] ?? null;
    if (greetingId !== null) await assertOwnGreeting(c, greetingId);
    patch[key] = greetingId;
  }
  // `?? null` for the same reason mctb_enabled uses it: null is INHERIT, and
  // it is a value an owner sets on purpose when they want a line to go back to
  // following the workspace.
  if ("after_hours_calls" in body) {
    patch.after_hours_calls = body.after_hours_calls ?? null;
  }
  // #301: checked against this workspace's own sources, for the same reason
  // the greeting ids are — the company scope on the UPDATE decides which row
  // is written, never which id lands in it.
  if ("lead_source_id" in body) {
    const sourceId = body.lead_source_id ?? null;
    if (sourceId !== null) await assertOwnLeadSource(c, sourceId);
    patch.lead_source_id = sourceId;
  }
  if ("ring_strategy" in body) patch.ring_strategy = body.ring_strategy ?? null;
  if ("ring_seconds" in body) patch.ring_seconds = body.ring_seconds ?? null;
  if ("business_hours_exceptions" in body) {
    if (
      body.business_hours_exceptions !== null &&
      !isValidHoursExceptions(body.business_hours_exceptions)
    ) {
      throw new ApiError(
        "validation_failed",
        "Each closed date needs a from and to date (YYYY-MM-DD, to on or after from) " +
          "and either no hours or an { open, close } HH:MM window.",
        { key: "apiRefusals.numberInvalidClosedDates" },
      );
    }
    patch.business_hours_exceptions = body.business_hours_exceptions ?? null;
  }

  const prior = await db
    .from("phone_numbers")
    .select(Object.keys(patch).join(","))
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();

  const { data, error } = await db
    .from("phone_numbers")
    .update(patch)
    .eq("company_id", companyId)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`phone_numbers update failed: ${error.message}`);
  if ((data ?? []).length === 0) {
    return errorResponse(c, "not_found", "No such number.");
  }

  // #231: an identity change is what a CALLER meets, and "who changed how we
  // answer the phone" is asked after somebody complains about the greeting.
  const delta = auditDiff((prior.data ?? {}) as unknown as Record<string, unknown>, patch, {
    textKeys: WRITTEN_SETTINGS,
  });
  if (delta) {
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "number.identity_changed",
      targetType: "phone_number",
      targetId: id,
      before: delta.before,
      after: delta.after,
    });
  }

  const identity = await loadIdentity(db, companyId, id);
  return c.json(identity);
});

interface AccessRule {
  principal_kind: "all" | "role" | "user";
  principal: string | null;
  level: "text" | "note" | "none";
}

/**
 * The rules as one of the three shapes the number's screen draws. D237: `people` are those
 * whose own level differs, when there are any.
 */
function accessShape(rules: AccessRule[]) {
  const everybody = rules.find((rule) => rule.principal_kind === "all");
  const role = rules.find((rule) => rule.principal_kind === "role");
  const named = rules.flatMap((rule) =>
    rule.principal_kind === "user" && rule.principal ? [{ user_id: rule.principal, level: rule.level }] : [],
  );
  const people = named.length > 0 ? { people: named } : {};
  if (role) return { access: "role", role: role.principal, level: role.level, ...people };
  if (rules.length === 0 || everybody?.level === "text") return { access: "everyone", ...people };
  if (everybody) return { access: "role", role: "member", level: "note", ...people };

  const allowed = named.filter((person) => person.level !== "none");
  // Everybody was left out one by one, which is only owners and admins.
  if (allowed.length === 0) return { access: "role", role: "admin", level: "text" };
  return {
    access: "users",
    user_ids: allowed.map((person) => person.user_id),
    level: allowed.every((person) => person.level === "text") ? "text" : "note",
    ...people,
  };
}

/** GET /v1/numbers/:id/access — the number's current access shape (O/A). */
numbersRoutes.get("/:id/access", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");

  const { data: numberRows, error: numberError } = await db
    .from("phone_numbers")
    .select("id")
    .eq("company_id", companyId)
    .eq("id", id)
    .limit(1);
  if (numberError) {
    throw new Error(`phone_numbers lookup failed: ${numberError.message}`);
  }
  if ((numberRows ?? []).length === 0) {
    return errorResponse(c, "not_found", "No such number.");
  }

  const { data, error } = await db
    .from("number_access")
    .select("principal_kind,principal,level")
    .eq("company_id", companyId)
    .eq("phone_number_id", id);
  if (error) throw new Error(`number_access lookup failed: ${error.message}`);
  const rules = (data ?? []) as AccessRule[];

  return c.json(accessShape(rules));
});

/**
 * GET /v1/numbers/access/explain/:userId (#348) — what this member actually
 * reaches, and WHY.
 *
 * #348: *"A permission model that cannot be inspected is one nobody trusts, and
 * one where a misconfiguration is found by a customer rather than by the person
 * who made it."* The model has been complete and entirely invisible: nothing
 * anywhere showed an owner which numbers a given member reaches, at what level,
 * or which of three interacting rules produced that answer.
 *
 * The whole answer comes from `member_number_access_explained` — the single
 * implementation of the #106 precedence rule (D88/D90). This route joins names
 * onto it and returns; it decides nothing. Ranking the rules here would be a
 * second implementation of a security decision, which is what
 * `number-access-surfaces.test.ts` fails the build over.
 *
 * Owner/admin only. It answers for ANOTHER person, which is a management
 * question — a member asking what they themselves can reach is the /v1/me
 * company embed, already filtered.
 */
/**
 * GET /v1/numbers/access/me (#286) — what I reach, and why.
 *
 * #286's second Acceptance line: *"A member can find out which numbers they
 * can and cannot see, and why."* Until now the only answer available to a
 * member was the FILTERED list on /v1/me — which is exactly the silent absence
 * the issue calls the worse failure. A new tech who sees one line and not
 * another has no way to tell a deliberate restriction from the app being
 * broken, and the way they resolve that is by asking the owner, one at a time,
 * which is the cost this route removes.
 *
 * Same RPC, same shape, same words as the owner-facing explain above — read by
 * the person they are about (`viewer: "self"` in the shared copy). Deciding
 * anything here would be a second implementation of a security rule, which
 * `number-access-surfaces.test.ts` fails the build over.
 *
 * `workspace.access`, the baseline every role holds: this answers only about
 * the CALLER, so there is nobody to be protected from. The userId comes from
 * the session and is never a parameter — a route that took one would be the
 * owner-facing route with the gate removed.
 */
numbersRoutes.get("/access/me", requireCapability("workspace.access"), async (c) => {
  const userId = c.get("userId");
  return c.json({ user_id: userId, numbers: await explainedNumbers(c, userId, false) });
});

numbersRoutes.get("/access/explain/:userId", requireCapability("numbers.manage"), async (c) => {
  const userId = pathUuid(c, "userId");
  return c.json({ user_id: userId, numbers: await explainedNumbers(c, userId, true) });
});

const newcomerQuerySchema = z.object({ role: z.enum(ASSIGNABLE_ROLES) });

/** D237: GET /v1/numbers/access/newcomer?role= — what somebody invited in that role starts with. */
numbersRoutes.get("/access/newcomer", requireCapability("team.manage"), async (c) => {
  const { role } = parseWith(newcomerQuerySchema, c.req.query());
  const levels = await getDb(getEnv(c.env)).rpc("number_access_for", {
    p_company_id: c.get("companyId"),
    p_role: role,
  });
  if (levels.error) throw new Error(`number_access_for failed: ${levels.error.message}`);
  return c.json({ numbers: await withNumbers(c, levels.data as ExplainedLevel[], true) });
});

interface ExplainedLevel {
  phone_number_id: string;
  level: "text" | "note" | "none";
  decided_by: string;
  principal: string | null;
}

async function explainedNumbers(c: Context<AppEnv>, userId: string, named: boolean) {
  const { data, error } = await getDb(getEnv(c.env)).rpc("member_number_access_explained", {
    p_user_id: userId,
    p_company_id: c.get("companyId"),
  });
  if (error) throw new Error(`member_number_access_explained failed: ${error.message}`);
  return withNumbers(c, data as ExplainedLevel[], named);
}

/**
 * The levels with each number's digits. The hidden ones are in it on purpose, because a
 * member is told what they can't reach as well, and then only the digits cross. Its name is
 * for whoever manages the numbers. A released number is gone, so it is left out.
 */
async function withNumbers(c: Context<AppEnv>, levels: ExplainedLevel[] | null, named: boolean) {
  const { data, error } = await getDb(getEnv(c.env))
    .from("phone_numbers")
    .select("id,number_e164,label")
    .eq("company_id", c.get("companyId"))
    .neq("status", "released");
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  const numbers = new Map(
    ((data ?? []) as { id: string; number_e164: string | null; label: string | null }[]).map((row) => [row.id, row]),
  );
  return (levels ?? [])
    .filter((row) => numbers.has(row.phone_number_id))
    .map((row) => ({
      phone_number_id: row.phone_number_id,
      number_e164: numbers.get(row.phone_number_id)?.number_e164 ?? null,
      ...(named ? { label: numbers.get(row.phone_number_id)?.label ?? null } : {}),
      level: row.level,
      decided_by: row.decided_by,
      principal: row.principal,
    }));
}

const personLevelSchema = z.strictObject({ level: z.enum(["text", "note", "none"]) });

/**
 * D237: PUT /v1/numbers/:id/access/people/:userId — what one person can do on this number.
 * Everybody else keeps what they have.
 */
numbersRoutes.put("/:id/access/people/:userId", requireCapability("numbers.manage"), async (c) => {
  const id = pathUuid(c, "id");
  const userId = pathUuid(c, "userId");
  const companyId = c.get("companyId");
  const { level } = await parseJsonBody(c, personLevelSchema);
  const db = getDb(getEnv(c.env));

  const { data: outcome, error } = await db.rpc("api_set_member_number", {
    p_company_id: companyId,
    p_user_id: userId,
    p_phone_number_id: id,
    p_level: level,
  });
  if (error) throw new Error(`api_set_member_number failed: ${error.message}`);
  if (outcome === "number_not_found") {
    return errorResponse(c, "not_found", "This number is no longer in your workspace.", { key: "apiRefusals.numberGone" });
  }
  if (outcome === "person_not_found") {
    return errorResponse(c, "not_found", "This person is no longer on the team.", { key: "apiRefusals.personLeft" });
  }
  if (outcome === "has_every_number") {
    return errorResponse(c, "conflict", "Owners and admins can use every number.", {
      key: "apiRefusals.personHasEveryNumber",
    });
  }

  const [member, number] = await Promise.all([
    db.from("company_members").select("id").eq("company_id", companyId).eq("user_id", userId).limit(1),
    db.from("phone_numbers").select("number_e164").eq("company_id", companyId).eq("id", id).limit(1),
  ]);
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "member.number_changed",
    targetType: "member",
    targetId: member.data?.[0]?.id ?? null,
    after: { number: number.data?.[0]?.number_e164, level },
  });
  return c.json({ phone_number_id: id, user_id: userId, level });
});

/** PUT /v1/numbers/:id/access — replace the number's access rules (O/A). */
numbersRoutes.put("/:id/access", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const body = await parseJsonBody(c, accessBodySchema);

  const { data: numberRows, error: numberError } = await db
    .from("phone_numbers")
    .select("id")
    .eq("company_id", companyId)
    .eq("id", id)
    .limit(1);
  if (numberError) {
    throw new Error(`phone_numbers lookup failed: ${numberError.message}`);
  }
  if ((numberRows ?? []).length === 0) {
    return errorResponse(c, "not_found", "No such number.");
  }

  // Dedupe the people list up front: a repeated user id would insert two rows
  // for the same (number, principal) and trip the unique constraint (500). The
  // deduped set is what we validate AND insert below.
  const userIds =
    body.access === "users" ? [...new Set(body.user_ids)] : [];

  if (body.access === "users") {
    // Every listed person must be an ACTIVE member — a rule naming a stranger
    // (or a deactivated seat) would silently mean "nobody".
    const { data: memberRows, error: memberError } = await db
      .from("company_members")
      .select("user_id")
      .eq("company_id", companyId)
      .is("deactivated_at", null)
      .in("user_id", userIds);
    if (memberError) {
      throw new Error(`company_members lookup failed: ${memberError.message}`);
    }
    const active = new Set(
      ((memberRows ?? []) as { user_id: string }[]).map((row) => row.user_id),
    );
    const unknown = userIds.filter((userId) => !active.has(userId));
    if (unknown.length > 0) {
      return errorResponse(
        c,
        "validation_failed",
        "Every person must be an active member of this workspace.",
        { key: "apiRefusals.numberMembersMustBeActive" },
      );
    }
  }

  // Replace-all: delete then insert. The tiny crash window between the two
  // fails OPEN to "everyone" (today's default) — never a lockout, and the
  // owner simply re-saves. Both writes are company-scoped (§10).
  const { error: deleteError } = await db
    .from("number_access")
    .delete()
    .eq("company_id", companyId)
    .eq("phone_number_id", id);
  if (deleteError) {
    throw new Error(`number_access delete failed: ${deleteError.message}`);
  }

  if (body.access !== "everyone") {
    const rows =
      body.access === "role"
        ? [
            {
              company_id: companyId,
              phone_number_id: id,
              principal_kind: "role",
              principal: body.role,
              level: body.level,
            },
          ]
        : userIds.map((userId) => ({
            company_id: companyId,
            phone_number_id: id,
            principal_kind: "user",
            principal: userId,
            level: body.level,
          }));
    const { error: insertError } = await db.from("number_access").insert(rows);
    if (insertError) {
      throw new Error(`number_access insert failed: ${insertError.message}`);
    }
  }

  // #231: "who granted the new guy access to the main number" — and, after
  // someone leaves, whether anything was quietly opened up on the way out.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "number_access.changed",
    targetType: "phone_number",
    targetId: id,
    after:
      body.access === "everyone"
        ? { access: "everyone" }
        : (body.access === "role"
          ? { access: "role", role: body.role, level: body.level }
          : { access: "people", people: userIds.length, level: body.level }),
  });

  return c.json(body);
});

const remediateBodySchema = z.strictObject({
  requested_area_code: z
    .string()
    .trim()
    .regex(/^[2-9]\d{2}$/, "must be a 3-digit area code")
    .optional(),
  chosen_number_e164: z
    .string()
    .trim()
    .regex(/^\+1\d{10}$/, "must be an E.164 NANP number")
    .optional(),
});

/**
 * POST /v1/numbers/:id/remediate — owner/admin: finish a provision_failed number
 * WITHOUT a new charge. Re-arms the EXISTING paid row (resets the attempt budget,
 * status → provisioning) and re-runs the saga via resumeProvisioning — it NEVER
 * calls provision_number_slot (the paid slot claim) and NEVER touches Stripe.
 * The user can change the area code and/or pick a specific number; a chosen
 * number is validated against its OWN area code's country (never the old
 * requested code — that would reject the exhausted-416 → pick-a-647 remedy).
 */
numbersRoutes.post("/:id/remediate", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const id = pathUuid(c, "id");
  const body = await parseJsonBody(c, remediateBodySchema);

  const { data, error } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("id", id)
    .eq("company_id", companyId)
    .limit(1);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  const row = (data?.[0] ?? null) as unknown as NumberRowFull | null;
  if (!row) return errorResponse(c, "not_found", "No such number.");
  // Only a failed BUY-saga row is remediable: a ported/hosted number has no
  // inventory to search, and an active/released one is nothing to fix.
  if (row.source !== "provisioned") {
    return errorResponse(c, "conflict", "This number can't be set up this way.", { key: "apiRefusals.numberSetupUnavailable" });
  }
  if (
    !stateMachines
      .allowedActions(
        stateMachines.phoneNumberMachine,
        row.status,
        c.get("role"),
      )
      .includes("remediate")
  ) {
    return errorResponse(c, "conflict", "This number isn't waiting to be set up.", { key: "apiRefusals.numberNotAwaitingSetup" });
  }

  const { data: companyRows, error: companyError } = await db
    .from("companies")
    .select("country")
    .eq("id", companyId)
    .limit(1);
  if (companyError) throw new Error(`company lookup failed: ${companyError.message}`);
  const country = (companyRows?.[0] as { country?: string } | undefined)?.country;
  if (country !== "US" && country !== "CA") {
    return errorResponse(c, "not_found", "No such company.");
  }

  // Each retry searches and may order at the carrier.
  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({
      key: `number-remediate:${companyId}`,
    });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many tries. Wait a minute and try again.",
        { key: "apiRefusals.tooManyTries" },
      );
    }
  }

  let chosen: string | null = null;
  let areaCode: string | null = null;
  if (body.chosen_number_e164) {
    const ndc = areaCodeOf(body.chosen_number_e164);
    const entry = ndc ? NANP_AREA_CODES[ndc] : undefined;
    if (!ndc || !entry?.geographic || entry.country !== country) {
      return errorResponse(
        c,
        "validation_failed",
        `That number isn't a ${country} local number.`,
        { key: "apiRefusals.numberLocalCountryRequired", vars: { country } },
      );
    }
    // A live order for the auto-searched number would pre-empt the pick (and
    // clearing it blindly risks a double-buy). Require a clean order slate; the
    // common no-inventory remedy always has a null order id anyway.
    if (row.telnyx_order_id) {
      return errorResponse(
        c,
        "conflict",
        "We're finishing an earlier order. Try choosing again in a minute.",
        { key: "apiRefusals.numberOrderStillRunning" },
      );
    }
    chosen = body.chosen_number_e164;
    areaCode = ndc;
  } else if (body.requested_area_code) {
    const entry = NANP_AREA_CODES[body.requested_area_code];
    if (!entry || !entry.geographic || entry.country !== country) {
      return errorResponse(
        c,
        "validation_failed",
        `Area code ${body.requested_area_code} isn't a ${country} area code.`,
        { key: "apiRefusals.areaCodeChooseCountry", vars: { areaCode: body.requested_area_code, country } },
      );
    }
    areaCode = body.requested_area_code;
  }

  // Atomic re-arm on the existing PAID row. The `status = 'provision_failed'`
  // guard is also the concurrency lock: a double-clicked retry updates 0 rows.
  const { data: armedRows, error: armError } = await db
    .from("phone_numbers")
    .update({
      status: "provisioning",
      provision_attempts: 0,
      last_provision_error: null,
      provision_failure_reason: null,
      chosen_number_e164: chosen,
      ...(areaCode ? { requested_area_code: areaCode } : {}),
    })
    .eq("id", id)
    .eq("company_id", companyId)
    .eq("status", "provision_failed")
    .select(NUMBER_COLUMNS);
  if (armError) throw new Error(`remediate update failed: ${armError.message}`);
  const armed = (armedRows?.[0] ?? null) as unknown as PhoneNumberRow | null;
  if (!armed) {
    return errorResponse(c, "conflict", "A retry is already in progress.", { key: "apiRefusals.numberRetryInProgress" });
  }

  const result = await resumeProvisioning(env, armed);
  return c.json(sanitizeNumber(result as NumberRowFull, c.get("role")));
});
