import { NANP_AREA_CODES } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { TelnyxApiError, telnyxRequest } from "./client";
import { provisioningDelayedCopy } from "./emails";
import { ownsTelnyxNumber, partitionOrderFields, reportOwnershipMismatch } from './ownership';
import type { TelnyxPartitionedNumber } from './ownership';
// Type-only (erased at runtime): a VALUE import here would close a module
// cycle with text-enablement.ts (which reuses ensureMessagingProfile /
// fetchProvisioningCompany from this file) and break module init under
// vite-node — so the hosted release below re-issues the two Telnyx DELETEs
// itself instead of calling cancelTextEnablement.
import type { TextEnablementOrderRow } from "./text-enablement";
import { TELNYX_DAILY_SPEND_LIMIT } from "./spend-limits";
import { telnyxWebhookUrl } from "./wizard";
import { billingRecipients } from "../billing/recipients";
import { getDb } from "../db";
import { sendEmail } from "../email/send";
import type { Env } from "../env";
import { captureException, errorLogText, workerEnv } from "../observability/capture";

/**
 * The §4.3 number-provisioning saga. Every step is independently retryable and
 * keyed to a `phone_numbers` row inserted FIRST with `status='provisioning'`
 * and a unique `provisioning_key` (checkout session id for the initial number,
 * the request Idempotency-Key for Pro's 2nd) — the idempotency backstop that
 * makes duplicate `checkout.session.completed` deliveries and double-clicked
 * provision requests order at most one number.
 *
 * Saga steps (SPEC §4.3):
 *   S1  ensure the per-company messaging profile (US/CA geo-permissions,
 *       webhook URL + failover = API_ORIGIN + /webhooks/telnyx)
 *   S2  search inventory by requested area code, falling back to the area
 *       code's state/province (shared NANP table) when the NDC has none
 *   S3  order; persist telnyx_order_id IMMEDIATELY (crash-after-buy
 *       protection), then number + phone-number id; status='active'
 *
 * Crash windows are healed by {@link reconcileNumbers} (§11 15-minute cron):
 * a persisted order id is completed from `GET /v2/number_orders/{id}`, and a
 * Telnyx-side number that no row knows about is adopted via
 * `customer_reference = company_id`.
 */

/**
 * A coarse, customer-SAFE classification of why a number provision failed, so
 * the UI can tell the truth ("no numbers in 416, pick another") and offer the
 * right action without ever leaking the raw vendor error. `no_inventory` is the
 * common, user-actionable case (an exhausted area code); `carrier` is any other
 * Telnyx-side rejection; `unknown` is everything else.
 */
export type ProvisionFailureReason =
  | "no_inventory"
  | "carrier"
  | "unknown"
  | "timeout";

export interface PhoneNumberRow {
  id: string;
  company_id: string;
  status: "provisioning" | "active" | "suspended" | "released" | "provision_failed";
  /**
   * How the row gets its number: 'provisioned' = this saga buys inventory;
   * 'ported' = the port saga (PORTING.md §4) fulfils it; 'hosted' = the
   * text-enablement saga (keep-your-number) adds SMS to an owner-kept number.
   * ONLY 'provisioned' rows may ever be searched/ordered against — running the
   * buy saga on a ported/hosted row would purchase a random new number and
   * overwrite the owner's own number on the row.
   */
  source: "provisioned" | "ported" | "hosted";
  provisioning_key: string;
  requested_area_code: string | null;
  country: string;
  number_e164: string | null;
  /** The number a hosted row is waiting for; it becomes number_e164 when live. */
  requested_number_e164?: string | null;
  telnyx_phone_number_id: string | null;
  telnyx_order_id: string | null;
  provision_attempts: number;
  last_provision_error: string | null;
  /** Coarse, customer-safe failure classification; null until a failure, cleared on activation. */
  provision_failure_reason: ProvisionFailureReason | null;
  /** A user-picked specific number to order exactly; null = auto-search. Cleared on activation / taken-fallback. */
  chosen_number_e164: string | null;
  /** Per-row saga lease (§4.3 double-order fail-safe); null when free. Managed via {@link claimProvisioningLease}. */
  provisioning_lease_until?: string | null;
  /** Deterministic Telnyx Idempotency-Key for this row's order; null until claimed. Managed via {@link claimOrderIdempotencyKey}. */
  telnyx_order_idempotency_key?: string | null;
  /** Until when the carrier still holds a released number, so that it can be taken back. */
  kept_until?: string | null;
  /** Immutable row-creation time — the dwell anchor for the stuck-pending flip (never updated_at, which the lease bumps every cron). */
  created_at?: string;
  updated_at?: string;
}

/** The NANP area code (NDC) of a +1 E.164, or null if not a NANP number. */
export function areaCodeOf(e164: string): string | null {
  return /^\+1(\d{3})\d{7}$/.exec(e164)?.[1] ?? null;
}

export interface ProvisioningCompany {
  id: string;
  name: string;
  country: string;
  requested_area_code: string;
  telnyx_messaging_profile_id: string | null;
  subscription_status: string;
  /** A number the user picked in onboarding, staged pre-checkout; drained onto the row here. */
  chosen_number_e164: string | null;
}

const COMPANY_COLUMNS =
  "id,name,country,requested_area_code,telnyx_messaging_profile_id," +
  "subscription_status,chosen_number_e164";

const NUMBER_COLUMNS =
  "id,company_id,status,source,provisioning_key,requested_area_code,country," +
  "number_e164,requested_number_e164,telnyx_phone_number_id,telnyx_order_id,provision_attempts," +
  "last_provision_error,provision_failure_reason,chosen_number_e164," +
  "kept_until,created_at,updated_at";

/** A number somebody gave up is still ours at the carrier until it goes back. */
const STILL_AT_THE_CARRIER = "status.neq.released,kept_until.not.is.null";

/** SPEC §4.3: an exhausted budget is reported as an error after 5 failed attempts. */
export const MAX_PROVISION_ATTEMPTS = 5;

/**
 * §4.3 double-order fail-safe — the per-row saga lease duration. The saga has
 * five triggers that can fire on one row at once (paid webhook, confirm-checkout,
 * the 15-minute cron, remediation, /provision); {@link resumeProvisioning} claims
 * this lease at the single chokepoint they all funnel through, so exactly one
 * execution runs the saga and ONE paid slot never places TWO number_orders. 3
 * minutes comfortably covers a Telnyx search+order round-trip; a crash mid-lease
 * heals by EXPIRY (the next execution reclaims and recovers from the persisted
 * order id / customer_reference orphan), never a double purchase.
 */
const PROVISIONING_LEASE_SECONDS = 180;

/**
 * §4.3 honest-status dwell bound. A Telnyx number_order normally reaches
 * 'success'/'failed' in seconds; one that sits 'pending' this long is effectively
 * stuck. Before this, {@link recoverFromOrder} returned such a row UNCHANGED
 * forever (never incrementing attempts), pinning it at status='provisioning' and
 * showing "usually under a minute" indefinitely. Past this threshold we flip the
 * row to provision_failed (reason 'timeout') so the customer gets an honest status
 * and the self-service "Choose a number" remediation. 10 minutes is ~2 orders of
 * magnitude beyond a normal order and sits clear of the retry-backoff budget
 * (which governs provision_FAILED rows, never a genuinely-stuck 'provisioning'
 * one). A false trip is harmless: a pending order owns no number, and any late
 * completion is reclaimed by the reconcile orphan-release net.
 */
const STUCK_PENDING_MS = 10 * 60_000;

/**
 * Atomically claim the per-row provisioning lease (SQL: claim_provisioning_lease).
 * Returns the FRESH row — so the winner acts on the latest chosen_number_e164 /
 * requested_area_code (e.g. a remediation written an instant earlier) rather than
 * a stale caller snapshot — or null when another execution already holds it.
 */
async function claimProvisioningLease(
  db: SupabaseClient,
  rowId: string,
): Promise<PhoneNumberRow | null> {
  const { data, error } = await db.rpc("claim_provisioning_lease", {
    p_row_id: rowId,
    p_lease_seconds: PROVISIONING_LEASE_SECONDS,
  });
  if (error) {
    throw new Error(`claim_provisioning_lease failed: ${error.message}`);
  }
  return data ?? null;
}

/**
 * COALESCE-claim the deterministic Telnyx Idempotency-Key for this row's order
 * (SQL: claim_order_idempotency_key), persisted BEFORE the POST. Concurrent
 * executions and post-crash retries share ONE key, so a replayed order POST
 * collapses to a single Telnyx number_order instead of buying a second number.
 */
async function claimOrderIdempotencyKey(
  db: SupabaseClient,
  rowId: string,
): Promise<string> {
  const { data, error } = await db.rpc("claim_order_idempotency_key", {
    p_row_id: rowId,
  });
  if (error) {
    throw new Error(`claim_order_idempotency_key failed: ${error.message}`);
  }
  if (typeof data !== "string" || data.length === 0) {
    throw new Error("claim_order_idempotency_key returned no key");
  }
  return data;
}

/**
 * Fetch the provisioning-shaped company row. Exported for the port saga
 * (PORTING.md §4 P1), which builds the same `ProvisioningCompany` to hand to
 * {@link ensureMessagingProfile} — reusing the profile machinery, not forking
 * it.
 */
export async function fetchProvisioningCompany(
  db: SupabaseClient,
  companyId: string,
): Promise<ProvisioningCompany> {
  const { data, error } = await db
    .from("companies")
    .select(COMPANY_COLUMNS)
    .eq("id", companyId)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const company = (data?.[0] ?? null) as unknown as ProvisioningCompany | null;
  if (!company) throw new Error(`provisioning: company ${companyId} not found`);
  return company;
}

async function fetchCompany(
  db: SupabaseClient,
  companyId: string,
): Promise<ProvisioningCompany> {
  return fetchProvisioningCompany(db, companyId);
}

async function updateNumberRow(
  db: SupabaseClient,
  rowId: string,
  patch: Record<string, unknown>,
): Promise<PhoneNumberRow> {
  const { data, error } = await db
    .from("phone_numbers")
    .update(patch)
    .eq("id", rowId)
    .select(NUMBER_COLUMNS);
  if (error) throw new Error(`phone_numbers update failed: ${error.message}`);
  const row = (data?.[0] ?? null) as unknown as PhoneNumberRow | null;
  if (!row) throw new Error(`phone_numbers row ${rowId} vanished mid-update`);
  return row;
}

// ---------------------------------------------------------------------------
// Telnyx response shapes (only the fields this saga reads).
// ---------------------------------------------------------------------------

interface MessagingProfileResponse {
  data?: { id?: string };
}

interface AvailableNumbersResponse {
  data?: { phone_number?: string }[];
}

interface NumberOrderResponse {
  data?: {
    id?: string;
    status?: string;
    phone_numbers?: { phone_number?: string }[];
  };
}

interface PhoneNumbersListResponse {
  data?: (TelnyxPartitionedNumber & { phone_number?: string })[];
  meta?: { total_pages?: number };
}

interface PhoneNumberResponse {
  data?: TelnyxPartitionedNumber;
}

// ---------------------------------------------------------------------------
// Saga steps
// ---------------------------------------------------------------------------

/**
 * S1 — one Telnyx messaging profile per company (D2), created once.
 *
 * Exported for the port saga (PORTING.md §4 P1 / Verification correction 1):
 * a port creates the same per-company profile up front and reuses this exact
 * helper — never a parallel one. The port saga passes its own fetched company
 * row (same `ProvisioningCompany` shape).
 */
export async function ensureMessagingProfile(
  env: Env,
  db: SupabaseClient,
  company: ProvisioningCompany,
): Promise<string> {
  if (company.telnyx_messaging_profile_id) {
    return company.telnyx_messaging_profile_id;
  }
  const webhook = telnyxWebhookUrl(env);
  const response = await telnyxRequest<MessagingProfileResponse>(env, {
    method: "POST",
    path: "/v2/messaging_profiles",
    body: {
      name: company.id,
      webhook_url: webhook,
      // Same route: enables Telnyx's 3+3 delivery attempts (SPEC §4.3, §7).
      webhook_failover_url: webhook,
      // SMS-pumping defense layer 1 (SPEC §10): US + Canada only.
      whitelisted_destinations: ["US", "CA"],
      // #642: Telnyx's own daily cap, so a runaway send stops at the vendor.
      daily_spend_limit: TELNYX_DAILY_SPEND_LIMIT,
      daily_spend_limit_enabled: true,
    },
  });
  const profileId = response.data?.id;
  if (!profileId) {
    throw new Error("Telnyx messaging profile create returned no id");
  }
  const { error } = await db
    .from("companies")
    .update({ telnyx_messaging_profile_id: profileId })
    .eq("id", company.id)
    .is("telnyx_messaging_profile_id", null);
  if (error) {
    throw new Error(`messaging profile persist failed: ${error.message}`);
  }
  company.telnyx_messaging_profile_id = profileId;
  return profileId;
}

/**
 * S2 — inventory search by NDC, falling back to the area code's region from
 * the shared NANP table (SPEC §4.3: numbers must appear in a recent search to
 * be orderable).
 */
async function searchAvailableNumber(
  env: Env,
  country: string,
  areaCode: string,
): Promise<string> {
  const baseQuery = {
    "filter[country_code]": country,
    "filter[features]": "sms",
    "filter[phone_number_type]": "local",
  };

  // Telnyx answers a filter combination with NO matching inventory with a 400
  // (code 10031), NOT an empty 200 — common for exhausted area codes (e.g. 416
  // Toronto). Treat that as "nothing here" and fall through instead of aborting
  // the whole saga; any other Telnyx error still propagates (the §11 cron
  // retries it).
  // Only fully-revealed numbers are individually orderable. Telnyx MASKS some
  // inventory (e.g. Canadian numbers read "+18253------") that this account
  // level cannot order directly (number_reservations returns 10038); ordering a
  // masked number fails with 10027 — so a masked entry is NEVER a hit.
  let sawMasked = false;
  const isOrderable = (n: string): boolean => /^\+1\d{10}$/.test(n);
  const searchOnce = async (
    extra: Record<string, string>,
  ): Promise<string | null> => {
    try {
      const res = await telnyxRequest<AvailableNumbersResponse>(env, {
        method: "GET",
        path: "/v2/available_phone_numbers",
        query: { ...baseQuery, ...extra },
      });
      const numbers = res.data ?? [];
      const hit = numbers.find(
        (entry) => entry.phone_number && isOrderable(entry.phone_number),
      )?.phone_number;
      if (!hit && numbers.some((entry) => entry.phone_number)) {
        sawMasked = true; // inventory exists but is masked/un-orderable
      }
      return hit ?? null;
    } catch (error) {
      if (error instanceof TelnyxApiError && error.hasCode("10031")) return null;
      throw error;
    }
  };

  // 1. The exact requested area code (NDC).
  const byNdc = await searchOnce({
    "filter[national_destination_code]": areaCode,
  });
  if (byNdc) return byNdc;

  // 2. The area code's state/province from the shared NANP table — a nearby
  //    local number keeps the business's regional presence (416 → ON → 647/437).
  const entry = NANP_AREA_CODES[areaCode];
  const region = entry?.geographic ? entry.region : null;
  if (region) {
    const byRegion = await searchOnce({ "filter[administrative_area]": region });
    if (byRegion) return byRegion;
  }

  // NO country-wide "any number" fallback (issue #75): we never auto-order a
  // number outside the area code the user chose (and its immediate NANP region).
  // Assigning a random far-region number is exactly the automatic assignment the
  // customer must never get — a dry area code + region fails honestly below into
  // provision_failed(no_inventory), which opens the self-service "Choose a
  // number" remediation so the user picks a different area code themselves.

  if (sawMasked) {
    // The country's inventory is masked / un-orderable at this Telnyx account
    // level (number_reservations → 10038). This is an OPERATOR problem, not the
    // customer's: report it with the actionable cause so it gets fixed, and
    // fail honestly rather than ordering a masked number (10027) on a loop that
    // shows a false "still setting up".
    void captureException(
      env,
      "Provisioning blocked: numbers are masked and un-orderable at this Telnyx account " +
        "level (number_reservations returns 10038). Upgrade or verify the Telnyx account.",
      { source: "api", extra: { country } },
    );
    throw new Error(
      `no orderable ${country} inventory: numbers are masked (Telnyx account upgrade required for ${country})`,
    );
  }

  throw new Error(
    `no ${country} inventory for area code ${areaCode}${region ? `, region ${region}` : ""}`,
  );
}

/**
 * Resolve the Telnyx phone-number resource id for an owned number — the id
 * used by `DELETE /v2/phone_numbers/{id}` on release. Listed (not taken from
 * the order response) because the list is the documented authority for owned
 * numbers.
 *
 * Exported for the port saga (PORTING.md §4 P6a / Verification correction 1):
 * once voice ports, the ported number becomes Telnyx-owned and the saga
 * resolves its `telnyx_phone_number_id` through this same listing.
 */
export async function lookupOwnedNumber(
  env: Env,
  e164: string,
): Promise<{ id: string; phone_number: string } | null> {
  const response = await telnyxRequest<PhoneNumbersListResponse>(env, {
    method: "GET",
    path: "/v2/phone_numbers",
    query: { "filter[phone_number]": e164 },
  });
  const match = response.data?.find(
    (item) => item.phone_number === e164 && item.id,
  );
  return match ? { id: match.id!, phone_number: e164 } : null;
}

/** Mark a row active with its purchased number identifiers. */
async function activateRow(
  db: SupabaseClient,
  row: PhoneNumberRow,
  numberE164: string,
  telnyxPhoneNumberId: string | null,
): Promise<PhoneNumberRow> {
  return updateNumberRow(db, row.id, {
    status: "active",
    number_e164: numberE164,
    telnyx_phone_number_id: telnyxPhoneNumberId,
    last_provision_error: null,
    provision_failure_reason: null,
    // The pick is fulfilled (or was replaced by a fallback) — clear it so a
    // later re-provision never re-applies a stale choice.
    chosen_number_e164: null,
    // Terminal success — release the saga lease (§4.3) so nothing waits on it.
    provisioning_lease_until: null,
    suspended_at: null,
  });
}

/**
 * A persisted order id that Telnyx AUTHORITATIVELY reports as dead
 * (`failed`/unknown) — distinct from a transport/5xx failure while the order
 * may still be in flight. Only THIS signal is safe to clear `telnyx_order_id`
 * on; clearing on a transient GET error would discard the recovery pointer for
 * an order that could still succeed, and the next retry would buy a SECOND
 * number (a real double-purchase / cost leak). See {@link resumeProvisioning}.
 */
class OrderDeadError extends Error {
  constructor(orderId: string, status: string) {
    super(`number order ${orderId} finished as '${status}'`);
    this.name = "OrderDeadError";
  }
}

/**
 * Crash-after-buy recovery half 1: a persisted order id is completed from the
 * order resource. Returns the updated row when the order finished, the row
 * unchanged while the order is still pending, or null when there is no order
 * to recover (caller continues the saga).
 *
 * Throws {@link OrderDeadError} ONLY when Telnyx authoritatively reports the
 * order failed/unknown (the caller then clears the id and reorders fresh). A
 * transport/5xx failure propagates as its original error — the order may still
 * be pending, so the caller MUST keep the id and re-GET it next pass rather than
 * ordering a duplicate.
 */
async function recoverFromOrder(
  env: Env,
  db: SupabaseClient,
  row: PhoneNumberRow,
  now: Date,
): Promise<PhoneNumberRow | null> {
  if (!row.telnyx_order_id) return null;
  const order = await telnyxRequest<NumberOrderResponse>(env, {
    method: "GET",
    path: `/v2/number_orders/${row.telnyx_order_id}`,
  });
  const status = order.data?.status;
  const orderedNumber = order.data?.phone_numbers?.[0]?.phone_number ?? null;
  if (status === "success" && orderedNumber) {
    const owned = await lookupOwnedNumber(env, orderedNumber);
    return activateRow(db, row, orderedNumber, owned?.id ?? null);
  }
  if (status === "pending") {
    // Bound the pending dwell (§4.3 honest status). A perpetually-pending order
    // used to leave the row 'provisioning' forever; past STUCK_PENDING_MS we flip
    // it to provision_failed so remediation opens. Anchor on the IMMUTABLE
    // created_at — never updated_at, which the lease claim bumps every cron pass.
    // Unparseable/absent created_at → keep waiting (never a false abandon).
    const anchor = row.created_at ? Date.parse(row.created_at) : Number.NaN;
    if (Number.isFinite(anchor) && now.getTime() - anchor >= STUCK_PENDING_MS) {
      return failStuckPendingOrder(db, row);
    }
    return row; // order in flight, still within the window — wait, don't reorder
  }
  // Authoritatively dead (failed/unknown): safe to clear + reorder fresh.
  throw new OrderDeadError(row.telnyx_order_id, status ?? "unknown");
}

/**
 * A Telnyx number_order stuck 'pending' past {@link STUCK_PENDING_MS}: flip the
 * row to provision_failed so the customer gets an honest status and the
 * self-service "Choose a number" remediation. attempts is set to the MAX so the
 * retry cron leaves it alone (it needs a user pick, not another auto-search) and
 * needsNumberChoice is true; the order id + idempotency key are cleared (like the
 * OrderDeadError abandon) so a remediation orders fresh — any number the stuck
 * order later completes is reclaimed by the reconcile orphan-release net. The
 * lease is released so a remediation an instant later can claim it.
 */
async function failStuckPendingOrder(
  db: SupabaseClient,
  row: PhoneNumberRow,
): Promise<PhoneNumberRow> {
  void captureException(
    workerEnv(),
    "provisioning: Telnyx order stuck pending > 10m, row flipped to provision_failed",
    {
      source: "api",
      level: "warning",
      company_id: row.company_id,
      extra: { telnyx_order_id: row.telnyx_order_id, phone_number_id: row.id },
    },
  );
  return updateNumberRow(db, row.id, {
    status: "provision_failed",
    provision_attempts: MAX_PROVISION_ATTEMPTS,
    provision_failure_reason: "timeout",
    last_provision_error: `number order ${row.telnyx_order_id} stuck pending > 10m`,
    telnyx_order_id: null,
    telnyx_order_idempotency_key: null,
    provisioning_lease_until: null,
  });
}

/**
 * Crash-after-buy recovery half 2 (§4.3 failure handling, §11): list the
 * Telnyx numbers tagged `customer_reference = company_id` and adopt one no
 * row knows about instead of ordering again.
 */
async function adoptOrphanNumber(
  env: Env,
  db: SupabaseClient,
  company: ProvisioningCompany,
  row: PhoneNumberRow,
): Promise<PhoneNumberRow | null> {
  const owned = await telnyxRequest<PhoneNumbersListResponse>(env, {
    method: "GET",
    path: "/v2/phone_numbers",
    query: { "filter[customer_reference]": company.id },
  });
  // D142: a number in another partition is never adopted, whatever it is
  // tagged to. The reconcile sweep counts it and raises the mismatch alert.
  const candidates = (owned.data ?? []).filter((item) =>
    ownsTelnyxNumber(env, item),
  );
  if (candidates.length === 0) return null;

  const { data, error } = await db
    .from("phone_numbers")
    .select("number_e164,requested_number_e164,telnyx_phone_number_id")
    .eq("company_id", company.id)
    .or(STILL_AT_THE_CARRIER);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  const knownE164 = new Set(
    (data ?? [])
      // A hosted number still waiting on its carrier is not an orphan either.
      .flatMap((item) => [item.number_e164, item.requested_number_e164])
      .filter(Boolean),
  );
  const knownIds = new Set(
    (data ?? [])
      .map(
        (item) =>
          (item as { telnyx_phone_number_id: string | null })
            .telnyx_phone_number_id,
      )
      .filter(Boolean),
  );

  const orphan = candidates.find(
    (item) =>
      item.id &&
      item.phone_number &&
      !knownIds.has(item.id) &&
      !knownE164.has(item.phone_number),
  );
  if (!orphan) return null;
  return activateRow(db, row, orphan.phone_number!, orphan.id!);
}

function placeNumberOrder(
  env: Env,
  phoneNumber: string,
  profileId: string,
  companyId: string,
  idempotencyKey: string,
): Promise<NumberOrderResponse> {
  return telnyxRequest<NumberOrderResponse>(env, {
    method: "POST",
    path: "/v2/number_orders",
    // Deterministic per-row key (§4.3 backstop): a crash-then-retry replays this
    // order instead of buying a second number.
    idempotencyKey,
    body: {
      phone_numbers: [{ phone_number: phoneNumber }],
      messaging_profile_id: profileId,
      customer_reference: companyId,
      // D142: the purchase lands in this environment's partition. Nothing in
      // production, where numbers carry no billing group.
      ...partitionOrderFields(env),
    },
  });
}

/** S2 + S3 for one row — pick, order, persist-order-id-first, activate. */
async function orderNumberForRow(
  env: Env,
  db: SupabaseClient,
  company: ProvisioningCompany,
  initialRow: PhoneNumberRow,
): Promise<PhoneNumberRow> {
  let row = initialRow;
  const profileId = await ensureMessagingProfile(env, db, company);

  // A user-CHOSEN specific number (onboarding pick / remediation) is ordered
  // EXACTLY. Otherwise, auto-search the requested area code (unchanged path).
  const chosen = row.chosen_number_e164;
  let phoneNumber = chosen ?? null;
  if (!phoneNumber) {
    const areaCode = row.requested_area_code ?? company.requested_area_code;
    phoneNumber = await searchAvailableNumber(env, row.country, areaCode);
  }

  // Claim the deterministic order Idempotency-Key BEFORE the POST (§4.3 backstop):
  // if this execution crashes after the buy but before telnyx_order_id lands (and
  // the lease later expires), the next execution re-sends this SAME key and Telnyx
  // replays the first order instead of buying a second number.
  let idempotencyKey = await claimOrderIdempotencyKey(db, row.id);

  let order: NumberOrderResponse;
  try {
    order = await placeNumberOrder(env, phoneNumber, profileId, company.id, idempotencyKey);
  } catch (error) {
    // A raced chosen number — taken/expired in the seconds since the pick —
    // is a Telnyx 4xx. Drop the pick and fall back to a search in the SAME
    // area code the user picked from, so they still get a nearby local number
    // rather than being stranded. A non-4xx (transport/5xx) propagates: the
    // order may be in flight, so we must NOT reorder (double-buy).
    if (
      chosen &&
      error instanceof TelnyxApiError &&
      error.status >= 400 &&
      error.status < 500
    ) {
      // Drop the pick AND its idempotency key so the fallback order is a FRESH
      // idempotent request — never deduped against the rejected chosen one.
      await updateNumberRow(db, row.id, {
        chosen_number_e164: null,
        telnyx_order_idempotency_key: null,
      });
      row = { ...row, chosen_number_e164: null };
      const areaCode =
        areaCodeOf(chosen) ??
        row.requested_area_code ??
        company.requested_area_code;
      phoneNumber = await searchAvailableNumber(env, row.country, areaCode);
      idempotencyKey = await claimOrderIdempotencyKey(db, row.id);
      order = await placeNumberOrder(env, phoneNumber, profileId, company.id, idempotencyKey);
    } else {
      throw error;
    }
  }

  const orderId = order.data?.id;
  if (!orderId) throw new Error("Telnyx number order returned no id");

  // Persist the order id IMMEDIATELY (SPEC §4.3 S3) — from here on a crash is
  // recoverable from the order resource, never a double purchase.
  await updateNumberRow(db, row.id, { telnyx_order_id: orderId });
  row = { ...row, telnyx_order_id: orderId };

  if (order.data?.status === "success") {
    const owned = await lookupOwnedNumber(env, phoneNumber);
    return activateRow(db, row, phoneNumber, owned?.id ?? null);
  }
  // Order accepted but still processing — the 15-minute cron completes it
  // from the persisted order id. The row stays 'provisioning'.
  return row;
}

/**
 * §4.3 failure handling: `status='provision_failed'`, error stored, attempts
 * incremented, exception reported; owner+admin email on the FIRST failure (the
 * customer-facing "taking longer than usual" note — SPEC copy, no action
 * required); an error-level exception when the attempt budget is exhausted.
 */
/**
 * Coarse, customer-safe classification of a provisioning failure — the ONLY
 * failure detail exposed to the client (the raw message stays server-side).
 * A no-inventory 400 (code 10031) or the "no <country> inventory for area
 * code…" exhaustion Error is the common, user-actionable case (pick another);
 * any other Telnyx rejection is `carrier`; everything else is `unknown`.
 */
function classifyProvisionFailure(cause: unknown): ProvisionFailureReason {
  if (cause instanceof TelnyxApiError) {
    return cause.hasCode("10031") ? "no_inventory" : "carrier";
  }
  if (cause instanceof Error && /no .*inventory/i.test(cause.message)) {
    return "no_inventory";
  }
  return "unknown";
}

async function recordProvisionFailure(
  env: Env,
  db: SupabaseClient,
  company: ProvisioningCompany,
  row: PhoneNumberRow,
  cause: unknown,
): Promise<PhoneNumberRow> {
  const attempts = row.provision_attempts + 1;
  const message = cause instanceof Error ? cause.message : String(cause);
  void captureException(env, cause, {
    source: "api",
    level: "warning",
    company_id: company.id,
    extra: { attempts },
  });
  if (attempts >= MAX_PROVISION_ATTEMPTS) {
    void captureException(env, "number provisioning exhausted its attempts", {
      source: "api",
      company_id: company.id,
      extra: { attempts },
    });
  }

  const updated = await updateNumberRow(db, row.id, {
    status: "provision_failed",
    last_provision_error: message.slice(0, 2000),
    provision_failure_reason: classifyProvisionFailure(cause),
    provision_attempts: attempts,
    // Terminal failure — release the saga lease (§4.3) so the retry cron can
    // reclaim this row (with backoff) rather than waiting out the lease.
    provisioning_lease_until: null,
  });

  if (row.provision_attempts === 0) {
    try {
      const to = await billingRecipients(env, company.id, db, "numbers.manage");
      if (to.length > 0) {
        await sendEmail(env, { to, ...provisioningDelayedCopy(company.name) });
      }
    } catch (emailError) {
      // The email is best-effort; the failure record is the durable state.
      void captureException(env, emailError, { source: "api", company_id: company.id });
    }
  }
  return updated;
}

/**
 * Run (or resume) the saga for one existing row: recover a persisted order,
 * adopt a Telnyx-side orphan, else search + order. Errors are recorded via
 * {@link recordProvisionFailure} — this never throws; the returned row's
 * status says what happened (the §11 cron retries `provision_failed`).
 */
export async function resumeProvisioning(
  env: Env,
  initialRow: PhoneNumberRow,
  now: Date = new Date(),
): Promise<PhoneNumberRow> {
  // Belt-and-braces: this saga BUYS inventory, so it must never run on a
  // keep-your-number row. A ported row is fulfilled by the port saga and a
  // hosted row by the text-enablement saga — ordering here would purchase a
  // random new number and overwrite the owner's own number_e164.
  if (initialRow.source !== "provisioned") {
    void captureException(env, "resumeProvisioning called on a keep-your-number row, skipped", {
      source: "api",
      level: "warning",
      company_id: initialRow.company_id,
      extra: { source: initialRow.source, phone_number_id: initialRow.id },
    });
    return initialRow;
  }
  const db = getDb(env);

  // §4.3 double-order fail-safe — PRIMARY. Claim the per-row lease at the single
  // chokepoint all five triggers funnel through (paid webhook, confirm-checkout,
  // the 15-minute cron, remediation, /provision). An atomic, server-timestamped
  // claim serializes concurrent executions ACROSS Worker isolates: exactly one
  // holds the lease and runs the saga, the rest return the row untouched — so ONE
  // paid slot never places TWO number_orders. We continue on the FRESH returned
  // row (picks up a remediation's just-written chosen_number/area code). The lease
  // is released on the terminal activate/fail; a crash mid-lease heals by expiry
  // (the next execution recovers from the persisted order id / orphan), not a buy.
  const row = await claimProvisioningLease(db, initialRow.id);
  if (!row) return initialRow;

  // §4.3 double-buy guard: a row already failed AND out of attempts is
  // user-remediation-only (e.g. the stuck-pending 'timeout' flip, or an exhausted
  // budget). Never auto-order a second number for it — a duplicate
  // checkout.session.completed reaches provisionCompanyNumber → here, and the
  // 15-min cron already skips attempts>=MAX, but this is the only chokepoint the
  // webhook/confirm paths pass through. Remediation re-arms attempts=0 first, so
  // a legitimate user retry is unaffected. Release the lease and return as-is.
  if (
    row.status === "provision_failed" &&
    row.provision_attempts >= MAX_PROVISION_ATTEMPTS
  ) {
    return updateNumberRow(db, row.id, { provisioning_lease_until: null });
  }

  const company = await fetchCompany(db, row.company_id);
  try {
    const fromOrder = await recoverFromOrder(env, db, row, now);
    if (fromOrder) return fromOrder;
  } catch (error) {
    if (error instanceof OrderDeadError) {
      // Telnyx AUTHORITATIVELY reported the order dead: clear the id AND its
      // idempotency key so the next retry orders fresh (no live order exists to
      // double-buy against, and the fresh order mints a fresh key).
      const cleared = await updateNumberRow(db, row.id, {
        telnyx_order_id: null,
        telnyx_order_idempotency_key: null,
      });
      return recordProvisionFailure(env, db, company, cleared, error);
    }
    // Transport/5xx while the order may still be PENDING: keep telnyx_order_id
    // so the next retry re-GETs the SAME order. Clearing it here would strand a
    // possibly-succeeding order and let orderNumberForRow buy a second number.
    return recordProvisionFailure(env, db, company, row, error);
  }
  try {
    const adopted = await adoptOrphanNumber(env, db, company, row);
    if (adopted) return adopted;
    return await orderNumberForRow(env, db, company, row);
  } catch (error) {
    return recordProvisionFailure(env, db, company, row, error);
  }
}

/**
 * Entry point for the ONLY initial-provisioning trigger — the paid
 * `checkout.session.completed` webhook (SPEC §4.1 step 5, §9, §10).
 *
 * Returns the company's provisioning row, or null when the saga skipped
 * because a non-released number already exists under a different key (§9
 * resubscribe-within-grace: the checkout handler un-suspends instead).
 * Never throws for saga-step failures — those land on the row as
 * `provision_failed` for the §11 cron; only infrastructure failures
 * (database unreachable) propagate, so the webhook ledger retries them.
 *
 * `bridge: true` (PORTING.md D16: the opt-in tide-me-over number bought
 * alongside a port, keyed `${sessionId}:bridge:${portId}`) narrows the
 * foreign-row guard to `source='provisioned'` rows only — the port's own
 * `source='ported'` row ALWAYS exists by webhook time and would otherwise
 * silently veto the very bridge the wizard promised. The `provisioning_key`
 * idempotency is unchanged, so duplicate deliveries still converge on ONE
 * bridge row, and a foreign provisioned number (the company can already
 * text) still skips the purchase.
 */
export async function provisionCompanyNumber(
  env: Env,
  input: { companyId: string; checkoutSessionId: string; bridge?: boolean },
): Promise<PhoneNumberRow | null> {
  const db = getDb(env);
  const company = await fetchCompany(db, input.companyId);

  // §9: resubscribe-within-grace — a non-released number (from a previous
  // checkout / provision request) means nothing to provision here. A bridge
  // call ignores ported/hosted rows in this decision (they are fulfilled by
  // their own sagas and say nothing about whether the company can text
  // today); a normal call must NOT — the ported row is exactly what stops
  // the paid webhook double-provisioning a port-only signup.
  const { data: existing, error: existingError } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("company_id", company.id)
    .neq("status", "released");
  if (existingError) {
    throw new Error(`phone_numbers lookup failed: ${existingError.message}`);
  }
  const rows = (existing ?? []) as unknown as PhoneNumberRow[];
  const foreign = rows.find(
    (row) =>
      row.provisioning_key !== input.checkoutSessionId &&
      (input.bridge !== true || row.source === "provisioned"),
  );
  if (foreign) return null;

  // Insert-first idempotency: the unique provisioning_key makes duplicate
  // webhook deliveries converge on one row (SPEC §4.3).
  const { data: inserted, error: insertError } = await db
    .from("phone_numbers")
    .upsert(
      {
        company_id: company.id,
        status: "provisioning",
        provisioning_key: input.checkoutSessionId,
        requested_area_code: company.requested_area_code,
        country: company.country,
        // Carry the onboarding pick onto the row so orderNumberForRow buys the
        // EXACT number (falling back in-region if it was taken). Null = auto.
        chosen_number_e164: company.chosen_number_e164,
      },
      { onConflict: "provisioning_key", ignoreDuplicates: true },
    )
    .select(NUMBER_COLUMNS);
  if (insertError) {
    throw new Error(`phone_numbers insert failed: ${insertError.message}`);
  }

  // Drain the pre-checkout staging on the company so a later re-provision never
  // re-applies a stale pick (the durable copy now lives on the row above). Only
  // on the first delivery — a duplicate webhook finds it already null.
  if (company.chosen_number_e164) {
    const { error: drainError } = await db
      .from("companies")
      .update({ chosen_number_e164: null })
      .eq("id", company.id);
    if (drainError) {
      throw new Error(`company chosen-number drain failed: ${drainError.message}`);
    }
  }

  let row = (inserted?.[0] ?? null) as unknown as PhoneNumberRow | null;
  if (!row) {
    // Conflict → the row already exists for this checkout session.
    const { data, error } = await db
      .from("phone_numbers")
      .select(NUMBER_COLUMNS)
      .eq("provisioning_key", input.checkoutSessionId)
      .limit(1);
    if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
    row = (data?.[0] ?? null) as unknown as PhoneNumberRow | null;
    if (!row) throw new Error("provisioning row conflict but no row found");
    // Duplicate delivery for a finished (or suspended/released) row: no-op.
    if (row.status !== "provisioning" && row.status !== "provision_failed") {
      return row;
    }
  }

  return resumeProvisioning(env, row);
}

/** One row the close-out marked `released` because it never became a number. */
export interface ClosedOutRow {
  id: string;
  /**
   * An order that may still land. Kept ON the row rather than cleared — see the
   * migration; it is the pointer {@link adoptOrphanNumber} and the reconcile
   * orphan scan work from if it does.
   */
  telnyx_order_id: string | null;
}

export interface DeadProvisioningCloseOut {
  /**
   * False when the workspace is not `canceled`. For a live workspace the same
   * row shape is a purchase in flight — the 15-minute retry cron still owns it,
   * or its owner is looking at the "Choose a number" remediation — so the SQL
   * refuses rather than trusting the caller.
   */
  eligible: boolean;
  closed: ClosedOutRow[];
}

/**
 * #526/#523 — mark `released` the provisioning rows of a CANCELLED workspace
 * that provably never became a number, so they stop occupying the allowance a
 * resubscribe settles against.
 *
 * The predicate is `close_out_dead_provisioning` and lives in SQL on purpose:
 * it is one statement with six terms over live phone-number rows, it needs the
 * DATABASE's clock to decide whether a saga lease is still alive (the same
 * clock `claim_provisioning_lease` wrote it with), and both callers — the
 * cancellation webhook below and the daily grace job — must ask the identical
 * question. 20260805140000_close_out_dead_provisioning.sql argues every clause,
 * and supabase/tests/dead_provisioning.test.sql breaks each one on its own.
 */
export async function closeOutDeadProvisioning(
  db: SupabaseClient,
  companyId: string,
): Promise<DeadProvisioningCloseOut> {
  const { data, error } = await db.rpc("close_out_dead_provisioning", {
    p_company_id: companyId,
  });
  if (error) {
    throw new Error(`close_out_dead_provisioning failed: ${error.message}`);
  }
  const row = data as { eligible?: boolean; closed?: ClosedOutRow[] } | null;
  // Checked rather than coerced: a deploy talking to a database that predates
  // this function would otherwise read as "nothing to close out" forever, which
  // is the silent shape of the very defect it exists to end.
  if (typeof row?.eligible !== "boolean" || !Array.isArray(row.closed)) {
    throw new TypeError("close_out_dead_provisioning returned an unexpected shape");
  }
  return { eligible: row.eligible, closed: row.closed };
}

/**
 * The close-out in the form all three of its callers want: BEST-EFFORT.
 *
 * The cancellation webhook, the paid checkout and the daily grace job each run
 * it, and for every one of them the same trade holds — this is a tidy-up whose
 * only cost of failing is that a row keeps occupying a slot until the next
 * daily pass, while the thing it would take down with it is not:
 *
 *   cancellation   the day-1 "your number is safe for 29 more days" notice, and
 *                  a webhook that retries the whole lifecycle
 *   checkout       a customer who has just paid us to come back getting their
 *                  number provisioned at all
 *   grace          the day-27 "released in three days" warning, which is the
 *                  last thing standing between an owner and losing the number
 *
 * Stated once here rather than as three catch blocks, so nobody has to decide
 * it again — and so the day one of them decides differently, it is visible.
 *
 * It is also what makes the deploy window safe: a Worker that reaches
 * production before the migration does gets a missing-function error from every
 * one of these, and none of them is allowed to be a cancellation that fails or
 * a resubscribe with no number.
 */
export async function closeOutDeadProvisioningBestEffort(
  db: SupabaseClient,
  companyId: string,
  /** Where this ran, so one log line is enough to place it. */
  context: string,
): Promise<void> {
  try {
    const result = await closeOutDeadProvisioning(db, companyId);
    if (result.closed.length === 0) return;
    const orders = result.closed
      .map((row) => row.telnyx_order_id)
      .filter((id): id is string => typeof id === "string");
    console.log(
      `${context}: closed out ${result.closed.length} provisioning row(s) for company ${companyId} that never became a number — they were occupying the plan allowance a resubscribe settles against (#526)${ 
        // An order that might still land is the one part of this that is
        // genuinely open, and it already has an alarm: the reconcile orphan
        // scan pages on a Telnyx number no row claims. Named here so an
        // operator reading that page can find where the row went, not paged
        // again.
        orders.length > 0
          ? `. Order(s) ${orders.join(", ")} may still land; the reconcile orphan net owns those from here.`
          : "."}`,
    );
  } catch (error) {
    void captureException(workerEnv(), error, { source: "api", company_id: companyId });
    console.error(
      `${context}: dead-provisioning close-out failed for ${companyId} (retried on the next daily grace pass):`,
      errorLogText(error),
    );
  }
}

/**
 * Cancellation → suspension (SPEC §1 rule 2, §9): app-side only — inbound
 * keeps flowing and being stored; outbound is blocked by the subscription
 * gate. Returns the suspended rows.
 *
 * #523: it also closes out the rows that are NOT numbers. An order that failed
 * or never finished — no `number_e164`, no Telnyx number — used to survive
 * cancellation in its own status, and every slot claim counts anything that is
 * not `released`. So on the way back in it occupied the plan's allowance: a
 * Starter workspace resubscribing with one such row and one real number on hold
 * got its allowance filled by the row with no phone number in it, and its only
 * working number stayed held. Nothing would have fixed that either — the un-hold
 * is bounded by the allowance, and remediation is the one thing that could
 * revive the dead row, which the owner has no reason to expect.
 *
 * #526: this is the FAST path, not the only one. It runs at the one instant the
 * cancellation lands, which cannot see a saga that fails a second later or a
 * lease that expires tomorrow — and could never have reached a workspace that
 * was already sitting in the grace window. The daily grace job asks the same
 * question again for every cancelled workspace; see `runGraceJob`.
 */
export async function suspendCompanyNumbers(
  env: Env,
  companyId: string,
): Promise<PhoneNumberRow[]> {
  const db = getDb(env);
  const { data, error } = await db
    .from("phone_numbers")
    .update({ status: "suspended", suspended_at: new Date().toISOString() })
    .eq("company_id", companyId)
    .eq("status", "active")
    .select(NUMBER_COLUMNS);
  if (error) throw new Error(`number suspension failed: ${error.message}`);

  await closeOutDeadProvisioningBestEffort(db, companyId, "cancellation");

  return (data ?? []) as unknown as PhoneNumberRow[];
}

/**
 * D142: a release refused because Telnyx places the number outside this
 * environment's partition. No retry can fix it: a person has to change the
 * number's billing group in the portal. The mismatch alert has already been
 * raised by the time this is thrown.
 */
class TelnyxPartitionRefusalError extends Error {
  readonly telnyxPhoneNumberId: string;
  readonly rowId: string;

  constructor(telnyxPhoneNumberId: string, rowId: string) {
    super(
      `release refused: Telnyx number ${telnyxPhoneNumberId} is outside ` +
        `this environment's partition (D142); row ${rowId} stays un-released`,
    );
    this.name = "TelnyxPartitionRefusalError";
    this.telnyxPhoneNumberId = telnyxPhoneNumberId;
    this.rowId = rowId;
  }
}

/**
 * Release one row: undo the Telnyx side (tolerating "already gone"), then mark
 * the row `released` (rows are retained forever — SPEC §6). Used by the
 * grace-expiry job via {@link releaseCompanyNumbers} and by
 * `DELETE /v1/numbers/:id` (§12 step 18).
 *
 * Purchased/ported rows own a Telnyx phone-number resource → DELETE
 * /v2/phone_numbers/{id}. A source='hosted' row owns NO Telnyx number (voice
 * stays on the owner's carrier) — its Telnyx side is the hosted-messaging
 * ORDER: cancelled while non-terminal, or the live hosted NUMBER deleted
 * (DELETE /v2/messaging_hosted_numbers/{id}) once 'completed'; the order row
 * is then marked cancelled. In every branch, only a Telnyx 404 (already gone)
 * lets the row converge to released — any other Telnyx failure keeps it
 * un-released for the daily cron to retry.
 */
export async function releaseNumberRow(
  env: Env,
  row: PhoneNumberRow,
): Promise<PhoneNumberRow> {
  if (row.status === "released") return row;
  if (row.source === "hosted") {
    const db = getDb(env);
    const { data, error } = await db
      .from("text_enablement_orders")
      .select("id,status,telnyx_hosted_order_id,telnyx_hosted_number_id")
      .eq("phone_number_id", row.id)
      .limit(1);
    if (error) {
      throw new Error(`text_enablement_orders lookup failed: ${error.message}`);
    }
    const order = (data?.[0] ?? null) as Pick<
      TextEnablementOrderRow,
      "id" | "status" | "telnyx_hosted_order_id" | "telnyx_hosted_number_id"
    > | null;
    if (!order) {
      // A hosted row without its order is a data bug worth flagging — but
      // never a reason to keep the slot occupied.
      void captureException(env, "release: hosted row has no text_enablement_orders row", {
        source: "api",
        level: "warning",
        company_id: row.company_id,
        extra: { phone_number_id: row.id },
      });
    } else if (order.status !== "cancelled") {
      // Telnyx side first (same DELETE calls cancelTextEnablement uses):
      // 'completed' → the live hosted NUMBER; non-terminal → the ORDER
      // ("delete a messaging hosted number order and all associated phone
      // numbers" — the documented cancel; there is no /actions/cancel).
      const path =
        order.status === "completed"
          ? (order.telnyx_hosted_number_id
            ? `/v2/messaging_hosted_numbers/${order.telnyx_hosted_number_id}`
            : null)
          : (order.telnyx_hosted_order_id
            ? `/v2/messaging_hosted_number_orders/${order.telnyx_hosted_order_id}`
            : null);
      if (path) {
        try {
          await telnyxRequest(env, { method: "DELETE", path });
        } catch (error_) {
          if (!(error_ instanceof TelnyxApiError && error_.status === 404)) {
            throw error_;
          }
        }
      } else if (order.status === "completed") {
        // Completed but the hosted-number id never landed: nothing
        // addressable to delete — flag it, don't hold the slot.
        void captureException(env, "release: completed enablement has no telnyx_hosted_number_id", {
          source: "api",
          level: "warning",
          company_id: row.company_id,
          extra: { text_enablement_order_id: order.id },
        });
      }
      const { error: orderError } = await db
        .from("text_enablement_orders")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("id", order.id);
      if (orderError) {
        throw new Error(
          `text_enablement_orders update failed: ${orderError.message}`,
        );
      }
    }
    return updateNumberRow(db, row.id, {
      status: "released",
      released_at: new Date().toISOString(),
    });
  }
  await deleteAtCarrier(env, row);
  return updateNumberRow(getDb(env), row.id, {
    status: "released",
    released_at: new Date().toISOString(),
  });
}

/** Tolerates a number that is already gone. Every other failure is thrown, to be tried again. */
async function deleteAtCarrier(env: Env, row: PhoneNumberRow): Promise<void> {
  if (!row.telnyx_phone_number_id) return;
  // D142: GET-then-check. The id is this environment's own, but the account
  // is shared, so nothing is DELETEd until Telnyx confirms the number is in
  // this partition. Null means it is already gone.
  const current = await fetchTelnyxNumber(env, row.telnyx_phone_number_id);
  if (current && !ownsTelnyxNumber(env, current)) {
    // Our own row holds this id, which is evidence enough that the number is
    // ours to manage, whatever its customer_reference says.
    await reportOwnershipMismatch(
      env,
      [current],
      `the release of row ${row.id}`,
    );
    // Kept un-released: "released" would claim a number we did not give up.
    throw new TelnyxPartitionRefusalError(row.telnyx_phone_number_id, row.id);
  }
  if (current) {
    try {
      await telnyxRequest(env, {
        method: "DELETE",
        path: `/v2/phone_numbers/${row.telnyx_phone_number_id}`,
      });
    } catch (error) {
      // Already released on the Telnyx side → converge; anything else must
      // keep the row un-released so the daily cron retries.
      if (!(error instanceof TelnyxApiError && error.status === 404)) {
        throw error;
      }
    }
  }
}

/** How long somebody can take back a number they gave up. */
export const NUMBER_KEPT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * An owner gives a number up. The workspace is without it from now on, and the carrier
 * gets it back a month later ({@link releaseKeptNumbers}). A landline stays with its own
 * carrier, so there is nothing to keep, and neither is there for one that never worked.
 */
export async function giveUpNumber(env: Env, row: PhoneNumberRow): Promise<PhoneNumberRow> {
  const isKept =
    row.source !== "hosted" &&
    row.telnyx_phone_number_id !== null &&
    (row.status === "active" || row.status === "suspended");
  if (!isKept) return releaseNumberRow(env, row);
  const now = Date.now();
  return updateNumberRow(getDb(env), row.id, {
    status: "released",
    released_at: new Date(now).toISOString(),
    kept_until: new Date(now + NUMBER_KEPT_DAYS * DAY_MS).toISOString(),
  });
}

/** Whether the carrier still holds a kept number for us. */
export async function isStillOurs(env: Env, telnyxPhoneNumberId: string): Promise<boolean> {
  const number = await fetchTelnyxNumber(env, telnyxPhoneNumberId);
  return number !== null && ownsTelnyxNumber(env, number);
}

/** Whether another row runs on the same number at the carrier. Its line must not be cut. */
async function isInServiceElsewhere(db: SupabaseClient, row: PhoneNumberRow): Promise<boolean> {
  if (!row.telnyx_phone_number_id) return false;
  const { data, error } = await db
    .from("phone_numbers")
    .select("id")
    .eq("telnyx_phone_number_id", row.telnyx_phone_number_id)
    .neq("status", "released")
    .limit(1);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  return data.length > 0;
}

/**
 * Hands the numbers whose month is over by this moment back to the carrier, or all of one
 * workspace's when it is being erased. One failure doesn't stop the others, and the next run tries again.
 */
export async function releaseKeptNumbers(
  env: Env,
  which: Date | { companyId: string },
): Promise<void> {
  const db = getDb(env);
  const kept = db.from("phone_numbers").select(NUMBER_COLUMNS).eq("status", "released");
  // The hour keeps this apart from somebody taking the number back at the last moment.
  const { data, error } = await (which instanceof Date
    ? kept.lte("kept_until", new Date(which.getTime() - 60 * 60 * 1000).toISOString())
    : kept.not("kept_until", "is", null).eq("company_id", which.companyId));
  if (error) throw new Error(`kept numbers lookup failed: ${error.message}`);

  const failures: unknown[] = [];
  for (const row of (data ?? []) as unknown as PhoneNumberRow[]) {
    try {
      if (!(await isInServiceElsewhere(db, row))) await deleteAtCarrier(env, row);
      await updateNumberRow(db, row.id, { kept_until: null });
    } catch (error_) {
      // Already alerted, and no retry can clear it. See releaseCompanyNumbers.
      if (!(error_ instanceof TelnyxPartitionRefusalError)) failures.push(error_);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} kept numbers could not be handed back`);
  }
}

export { TelnyxPartitionRefusalError as TelnyxPartitionRefusal };

/**
 * One Telnyx phone-number resource by id, or null when Telnyx says it no longer
 * exists (404). Any other failure propagates, so a release never guesses.
 *
 * Fails closed: the release DELETEs only on a positive reading. An empty body,
 * `data: null`, a different resource, or one that does not state its billing
 * group would otherwise read as "no group", which is production's partition.
 */
async function fetchTelnyxNumber(
  env: Env,
  telnyxPhoneNumberId: string,
): Promise<TelnyxPartitionedNumber | null> {
  let response: PhoneNumberResponse | undefined;
  try {
    response = await telnyxRequest<PhoneNumberResponse>(env, {
      method: "GET",
      path: `/v2/phone_numbers/${telnyxPhoneNumberId}`,
    });
  } catch (error) {
    if (error instanceof TelnyxApiError && error.status === 404) return null;
    throw error;
  }
  const data = response?.data;
  if (
    !data ||
    typeof data !== "object" ||
    data.id !== telnyxPhoneNumberId ||
    !("billing_group_id" in data)
  ) {
    throw new Error(
      `release: Telnyx's read of number ${telnyxPhoneNumberId} did not confirm ` +
        `its billing group (D142); nothing was deleted`,
    );
  }
  return data;
}

/**
 * Grace-expiry release (SPEC §9, §11): release every non-released number the
 * company has. One number's failure doesn't stop the others; failures are
 * re-thrown in aggregate so the caller's retry machinery sees them.
 *
 * A D142 partition refusal is not one of those failures. It has already
 * raised the mismatch alert, no retry can clear it, and failing the batch
 * would block the grace job's campaign deactivation until someone edits the
 * portal. The row stays un-released, so the next
 * daily pass tries it again, and the reconcile sweep keeps paging about it.
 */
export async function releaseCompanyNumbers(
  env: Env,
  companyId: string,
): Promise<PhoneNumberRow[]> {
  const db = getDb(env);
  const { data, error } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("company_id", companyId)
    .neq("status", "released");
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);

  const released: PhoneNumberRow[] = [];
  const failures: unknown[] = [];
  for (const row of (data ?? []) as unknown as PhoneNumberRow[]) {
    try {
      released.push(await releaseNumberRow(env, row));
    } catch (error_) {
      if (error_ instanceof TelnyxPartitionRefusalError) {
        console.warn(error_.message);
        continue;
      }
      failures.push(error_);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `number release failed for ${failures.length} of ${(data ?? []).length} numbers`,
    );
  }
  return released;
}

/** Exponential backoff gate for the §11 retry cron (minutes: 1,2,4,8,16). */
function retryDue(row: PhoneNumberRow, now: Date): boolean {
  if (!row.updated_at) return true;
  const waitMs = 2 ** row.provision_attempts * 60_000;
  return now.getTime() - new Date(row.updated_at).getTime() >= waitMs;
}

export interface ReconcileSummary {
  retried: number;
  activated: number;
  orphansFlagged: number;
  /** §4.3 cost-protection: double-buy orphans conservatively reclaimed (DELETEd). */
  orphansReleased: number;
  /** D142: numbers in another environment's partition — counted, never flagged, deleted or adopted. */
  foreign: number;
  /**
   * D142: the foreign numbers this environment has evidence are its own
   * (tagged to one of its companies, or claimed by one of its rows). They
   * raise the mismatch alert, at most once every six hours.
   */
  mismatched: number;
}

/**
 * §11 "provisioning retry & reconcile" cron body (every 15 minutes):
 *
 *  1. Resume every `provisioning`/`provision_failed` row under the attempt
 *     budget (with per-attempt exponential backoff), for companies that are
 *     not canceled — resumption itself recovers persisted orders and adopts
 *     `customer_reference`-tagged orphans before ever ordering again.
 *  2. Compare ALL Telnyx-owned numbers against `phone_numbers` and flag any
 *     the database does not know — a number costing money that no tenant is
 *     using is an operator page, not a silent leak (§4.3 failure handling).
 *     "Owned" is this environment's partition only (D142, telnyx/ownership.ts):
 *     the rest of the shared account is counted in `foreign` and left alone.
 */
export async function reconcileNumbers(
  env: Env,
  now: Date = new Date(),
): Promise<ReconcileSummary> {
  const db = getDb(env);
  const summary: ReconcileSummary = {
    retried: 0,
    activated: 0,
    orphansFlagged: 0,
    orphansReleased: 0,
    foreign: 0,
    mismatched: 0,
  };

  // Work-set: ONLY source='provisioned' rows. Ported rows sit at
  // status='provisioning' for the whole multi-week transfer (the port saga's
  // daily cron owns them) and hosted rows for the multi-day carrier review
  // (reconcileTextEnablement owns them) — resuming the buy saga on either
  // would order a brand-new number over the owner's own one.
  const { data, error } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("source", "provisioned")
    .in("status", ["provisioning", "provision_failed"]);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);

  for (const row of (data ?? []) as unknown as PhoneNumberRow[]) {
    if (row.provision_attempts >= MAX_PROVISION_ATTEMPTS) continue;
    if (!retryDue(row, now)) continue;
    const { data: companyRows, error: companyError } = await db
      .from("companies")
      .select("id,subscription_status")
      .eq("id", row.company_id)
      .limit(1);
    if (companyError) {
      throw new Error(`companies lookup failed: ${companyError.message}`);
    }
    const status = (companyRows?.[0] as { subscription_status?: string })
      ?.subscription_status;
    if (status === "canceled") continue; // grace/release path owns these

    summary.retried += 1;
    const result = await resumeProvisioning(env, row, now);
    if (result.status === "active") summary.activated += 1;
  }

  // Orphan scan: every Telnyx-owned number must be known to phone_numbers.
  const { data: knownRows, error: knownError } = await db
    .from("phone_numbers")
    .select("company_id,status,source,number_e164,requested_number_e164,telnyx_phone_number_id")
    .or(STILL_AT_THE_CARRIER);
  if (knownError) {
    throw new Error(`phone_numbers lookup failed: ${knownError.message}`);
  }
  type KnownRow = {
    company_id: string;
    status: string;
    source: string;
    number_e164: string | null;
    requested_number_e164: string | null;
    telnyx_phone_number_id: string | null;
  };
  const known = (knownRows ?? []) as unknown as KnownRow[];
  const knownE164 = new Set(known.map((r) => r.number_e164).filter(Boolean));
  const knownIds = new Set(
    known.map((r) => r.telnyx_phone_number_id).filter(Boolean),
  );
  const knownCompanies = new Set(known.map((r) => r.company_id));

  // §4.3 cost-protection: which companies is it SAFE to auto-reclaim a stray
  // Telnyx number from? Only a SETTLED tenant — one that already holds a live
  // (active/suspended) number — AND has NOTHING still provisioning (no row that
  // could legitimately adopt the number via adoptOrphanNumber, which the retry
  // loop above already ran). An extra owned number tagged to such a company is
  // the double-buy the pre-lease race produced; anything less certain is only
  // flagged, never deleted (deleting a number a company is mid-provisioning
  // would be catastrophic).
  const settledCompanies = new Set(
    known
      .filter((r) => r.status === "active" || r.status === "suspended")
      .map((r) => r.company_id),
  );
  const inFlightCompanies = new Set(
    known
      .filter(
        (r) =>
          r.source === "provisioned" &&
          (r.status === "provisioning" || r.status === "provision_failed"),
      )
      .map((r) => r.company_id),
  );

  // PORTING.md §5.2 orphan-scan exclusion (required edit): an open port row is
  // `status='provisioning'` with number_e164/telnyx_phone_number_id both NULL
  // until P6a adopts the number, so it contributes nothing to knownE164/knownIds
  // — yet the instant voice ports the number becomes Telnyx-owned and appears in
  // the listing, which would falsely page the operator on every port for the
  // whole voice-ported-but-messaging-pending window. Skip any owned number whose
  // E.164 matches a non-cancelled port_requests row (the per-number check).
  const { data: portRows, error: portError } = await db
    .from("port_requests")
    .select("phone_e164")
    .neq("status", "cancelled");
  if (portError) {
    throw new Error(`port_requests lookup failed: ${portError.message}`);
  }
  const portingE164 = new Set(
    (portRows ?? [])
      .map((item) => (item).phone_e164)
      .filter(Boolean),
  );

  const requestedE164 = new Set(
    known.map((r) => r.requested_number_e164).filter(Boolean),
  );

  const mismatched: TelnyxPartitionedNumber[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const listing = await telnyxRequest<PhoneNumbersListResponse>(env, {
      method: "GET",
      path: "/v2/phone_numbers",
      query: { "page[size]": "250", "page[number]": String(page) },
    });
    totalPages = listing.meta?.total_pages ?? 1;
    for (const owned of listing.data ?? []) {
      if (!owned.id) continue;
      // D142: the listing is account-wide and the account is shared. Ownership
      // is decided FIRST — ahead of the known-row checks, so a customer's
      // number that gained a billing group is caught rather than skipped as
      // known, and ahead of everything below that can warn or DELETE.
      if (!ownsTelnyxNumber(env, owned)) {
        summary.foreign += 1;
        // Ours by any evidence the sweep already holds. A ported number never
        // gets our customer_reference, so the row's id and E.164 count too.
        const ref = owned.customer_reference ?? null;
        if (
          (ref && knownCompanies.has(ref)) ||
          knownIds.has(owned.id) ||
          (owned.phone_number && knownE164.has(owned.phone_number))
        ) {
          mismatched.push({
            id: owned.id,
            customer_reference: owned.customer_reference,
            billing_group_id: owned.billing_group_id,
          });
        }
        continue;
      }
      if (knownIds.has(owned.id)) continue;
      if (owned.phone_number && knownE164.has(owned.phone_number)) continue;
      // An in-flight port owns this number even before P6a adopts the row.
      if (owned.phone_number && portingE164.has(owned.phone_number)) continue;
      // So does a hosted order until the carrier completes it.
      if (owned.phone_number && requestedE164.has(owned.phone_number)) continue;

      // §4.3 cost-protection safety net: reclaim (DELETE) a well-attributed
      // double-buy orphan — one tagged to a SETTLED company (already holds a live
      // number) with NOTHING still provisioning, so no row will ever adopt it.
      // Every other unknown number is only flagged, never deleted.
      const ref = owned.customer_reference ?? null;
      if (ref && settledCompanies.has(ref) && !inFlightCompanies.has(ref)) {
        try {
          await telnyxRequest(env, {
            method: "DELETE",
            path: `/v2/phone_numbers/${owned.id}`,
          });
        } catch (error_) {
          // Already gone → done; anything else stays flagged for the next pass.
          if (!(error_ instanceof TelnyxApiError && error_.status === 404)) {
            summary.orphansFlagged += 1;
            void captureException(env, error_, { source: "cron", job: "job:reconcile-numbers" });
            continue;
          }
        }
        summary.orphansReleased += 1;
        // IDs only — never the number itself (SPEC §10 telemetry policy).
        void captureException(
          env,
          "reconcile: reclaimed an orphaned Telnyx number a settled company owned and no row claims",
          {
            source: "cron",
            job: "job:reconcile-numbers",
            level: "warning",
            extra: { telnyx_phone_number_id: owned.id, customer_reference: ref },
          },
        );
        continue;
      }

      summary.orphansFlagged += 1;
      // IDs only — never the number itself (SPEC §10 telemetry policy).
      void captureException(env, "reconcile: a Telnyx number is unknown to phone_numbers", {
        source: "cron",
        job: "job:reconcile-numbers",
        level: "warning",
        extra: {
          telnyx_phone_number_id: owned.id,
          customer_reference: owned.customer_reference ?? null,
        },
      });
    }
    page += 1;
  }

  summary.mismatched = mismatched.length;
  if (summary.foreign > 0) {
    console.log(
      `reconcile: ${summary.foreign} Telnyx number(s) belong to another partition (D142), ` +
        `${summary.mismatched} of them this environment's own — counted, not acted on`,
    );
  }
  await reportOwnershipMismatch(env, mismatched, "the reconcile sweep");
  return summary;
}

/**
 * §4.3 honest-status — a frequent (every 5 min) sweep that flips a genuinely
 * stuck 'provisioning' row (a Telnyx order 'pending' past {@link STUCK_PENDING_MS})
 * to provision_failed so the customer reaches remediation in ~10-15 min rather
 * than waiting on the 15-minute reconcile. This only SELECTs candidates and calls
 * {@link resumeProvisioning}; the flip STILL happens solely inside
 * {@link recoverFromOrder} under the per-row lease, so there is exactly one writer
 * and no race with reconcileNumbers. Canceled-subscription companies are skipped
 * (the grace/release path owns them). The candidate set is empty in the normal
 * case, so the sweep is nearly free.
 */
export async function sweepStuckProvisioning(
  env: Env,
  now: Date = new Date(),
): Promise<{ swept: number; failed: number }> {
  const db = getDb(env);
  const summary = { swept: 0, failed: 0 };
  const cutoff = new Date(now.getTime() - STUCK_PENDING_MS).toISOString();

  const { data, error } = await db
    .from("phone_numbers")
    .select(NUMBER_COLUMNS)
    .eq("source", "provisioned")
    .eq("status", "provisioning")
    .not("telnyx_order_id", "is", null)
    // Strictly older than the cutoff; a row exactly at the boundary is caught by
    // the next 5-min sweep. recoverFromOrder makes the actual (>=) flip decision.
    .lt("created_at", cutoff);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);

  for (const row of (data ?? []) as unknown as PhoneNumberRow[]) {
    const { data: companyRows, error: companyError } = await db
      .from("companies")
      .select("subscription_status")
      .eq("id", row.company_id)
      .limit(1);
    if (companyError) {
      throw new Error(`companies lookup failed: ${companyError.message}`);
    }
    const status = (companyRows?.[0] as { subscription_status?: string })
      ?.subscription_status;
    if (status === "canceled") continue; // grace/release path owns these

    const result = await resumeProvisioning(env, row, now);
    if (result.status === "provision_failed") summary.swept += 1;
    else if (result.status === "provisioning") summary.failed += 1;
  }
  return summary;
}
