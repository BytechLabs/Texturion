import { checkoutCurrency } from "../billing/checkout-currency";
import {
  BILLING_CURRENCIES,
  billingCurrencyOf,
  EXTRA_NUMBER_CURRENCY,
  EXTRA_NUMBER_MONTHLY_CENTS,
  formatMoney,
  MONEY_BACK_DAYS,
  PLAN_PRICE_CENTS,
  resolveLocale,
  stateMachines,
  SUPPORT_EMAIL,
} from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { hasLiveSubscription, PLAN_IDS, PLAN_LIMITS, planForLicensedPrice, planPrices, PREPAY_MONTHS, prepayYearPrice } from '../billing/plans';
import type { LocalSubscriptionStatus, PlanId } from '../billing/plans';
import { PAUSE_PRORATION, pausedLicensedItem, pauseEligibility, pausePriceSnapshot, planLicensedItem } from '../billing/pause';
import type { PauseEligibility } from '../billing/pause';
import { enabledModules, isSellableModule } from "../billing/company-modules";
import {
  allExtraNumberPrices,
  extraNumberPrice,
  findExtraNumberItem,
  setExtraNumberQuantity,
} from "../billing/extra-numbers";
import {
  billedExtraQuantity,
  canBuyMoreCapacity,
  claimNumberAllowance,
  maxTotalNumbers,
} from "../billing/number-allowance";
import { cartSignature, idempotencyKey } from "../billing/idempotency";
import { clearPendingDowngrade, pendingDowngrade, recordPendingDowngrade } from "../billing/pending-plan";
import { moneyBackOf } from "../billing/money-back";
import {
  conversionPreview,
  convertPrepaidYear,
  itemCouponIds,
  openPrepayment,
  prepaidCouponPending,
  PREPAY_METADATA_FIELD,
  PREPAY_METADATA_KIND,
  PREPAY_PLAN_FIELD,
  prepayEligibility,
} from "../billing/prepay";
import type { PrepayEligibility } from "../billing/prepay";
import {
  allVoiceOveragePrices,
  isPlanModule,
  MODULE_CATALOG,
  MODULE_PRICE_CURRENCY,
  moduleForPrice,
  modulePrice,
  PLAN_MODULES,
  voiceOveragePrice,
} from "../billing/modules";
import { owesUsRegistration, registrationRowSubmittable } from '../billing/registration-draft';
import type { RegistrationRow } from '../billing/registration-draft';
import {
  applyPriceToSchedulePhases,
} from "../billing/schedule-phases";
import { getStripe, retrieveSubscription, Stripe } from '../billing/stripe';
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { emailLayout, toHtml } from "../email/html";
import { sendEmail } from "../email/send";
import { callerIp } from "../public-links/guard";
import { getEnv } from '../env';
import type { Env } from '../env';
import { ApiError, errorResponse } from "../http/errors";
import { returnApp, returnUrl } from "./app-return";
import { expectOk, parseJsonBody, unwrap } from "./core/http";
import {
  handleCheckoutCompleted,
  isProvisionableCheckout,
  syncSubscription,
} from "../webhooks/stripe";
import { captureException, errorLogText, reportHandledFailure } from "../observability/capture";

const planBodySchema = z.object({
  plan: z.enum(PLAN_IDS),
  // #12 plan builder: opt-in module add-ons selected at checkout.
  // #134 review (deploy skew): accept ANY string ids and silently DROP
  // retired ones below — a pre-D42 bundle still selling the $8 Calling
  // add-on must not dead-end at the pay button with a 422. Unknown ids that
  // were never modules still 422 (typo protection).
  // Bounded: there are only a handful of real module ids, so a 20-item array of
  // ≤64-char strings is generous and rejects an abusive payload with a clean 422
  // (the handler materializes this into a Set + two filter passes).
  modules: z.array(z.string().max(64)).max(20).optional(),
  /**
   * #583/D131 — "yes, end my prepaid year and credit me the rest".
   *
   * Only `change-plan` reads it, and only when a prepaid window is open. Absent is
   * the safe value: the request is refused with the arithmetic, the client shows it,
   * and the customer comes back with this set. Nobody's prepaid year is converted by
   * a click that did not say so.
   */
  convert_prepaid: z.boolean().optional(),
});

const checkoutBodySchema = planBodySchema.extend({
  expected_currency: z.enum(BILLING_CURRENCIES).optional(),
});

const moduleBodySchema = z.object({
  // #134 deploy skew: 'voice' is accepted at the SCHEMA so a stale pre-D42
  // settings bundle toggling the retired Calling add-on gets an HONEST 409
  // ("calling is included now") from the handler instead of a generic 422.
  module: z.enum([...PLAN_MODULES, "voice"] as const),
  enabled: z.boolean(),
});

/**
 * #277. Both fields optional: a reason that cannot be skipped is a reason that
 * cannot be trusted, and this must never add a step to cancelling. The reason
 * is a short code the client picked from its list; `detail` is what they wrote.
 */
const cancellationReasonSchema = z.object({
  reason: z.string().trim().max(40).nullable().optional(),
  detail: z.string().trim().max(2000).nullable().optional(),
});

const confirmCheckoutSchema = z.object({
  sessionId: z.string().min(1),
});

const PREPAY_REFUSAL_KEYS: Partial<Record<NonNullable<PrepayEligibility["reason"]>, string>> = {
  not_activated: "apiRefusals.billingPrepayActivateFirst",
  subscription_unhealthy: "apiRefusals.billingPrepayFixPayment",
  no_subscription: "apiRefusals.billingPrepaySubscribeFirst",
  already_prepaid: "apiRefusals.billingPrepayAlreadyPaid",
  plan_change_pending: "apiRefusals.billingPrepayWaitForPlanChange",
  referral_month_pending: "apiRefusals.billingPrepayWaitForReferral",
};

const PAUSE_REFUSAL_KEYS: Partial<Record<NonNullable<PauseEligibility["reason"]>, string>> = {
  no_subscription: "apiRefusals.billingPauseSubscribeFirst",
  already_paused: "apiRefusals.billingAlreadyPaused",
  subscription_unhealthy: "apiRefusals.billingPauseFixPayment",
  plan_change_pending: "apiRefusals.billingPauseWaitForPlanChange",
  already_prepaid: "apiRefusals.billingPausePrepaid",
  prepaid_coupon_orphaned: "apiRefusals.billingPausePrepaidContact",
  referral_month_pending: "apiRefusals.billingPauseWaitForReferral",
};

interface BillingCompany {
  id: string;
  plan: PlanId | null;
  pending_plan_effective_at?: string | null;
  pending_plan_schedule_id?: string | null;
  country: string;
  locale: string | null;
  us_texting_enabled: boolean;
  subscription_status: LocalSubscriptionStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  registration_fee_paid_at: string | null;
  /** #328: what this workspace is charged in. */
  billing_currency: string | null;
  /** #277: when this workspace's plan was paused, or null. */
  paused_at: string | null;
  /** #277: what the pause bills per month, USD cents, mirrored from Stripe. */
  paused_price_cents: number | null;
  /** #110: paid extra-number capacity, mirroring the live Stripe quantity. */
  paid_extra_numbers: number;
  /** #110 raise fence — read BEFORE any billed conclusion is formed. */
  paid_capacity_epoch: number;
}

async function fetchCompany(
  db: SupabaseClient,
  companyId: string,
): Promise<BillingCompany> {
  const { data, error } = await db
    .from("companies")
    .select(
      "id,plan,country,locale,us_texting_enabled,subscription_status," +
        "stripe_customer_id,stripe_subscription_id,registration_fee_paid_at," +
        // #328: the currency every line item on this session is charged in.
        "billing_currency," +
        // #277: the pause. Read on EVERY billing path rather than only the
        // pause routes — change-plan, prepay and checkout each break in their
        // own way against a subscription whose licensed line is the pause price.
        "paused_at,paused_price_cents," +
        // #523: what the plan's included numbers are topped up by, and the
        // #110 fence that makes raising it safe. Read HERE, before any route
        // touches Stripe, which is the order the fence requires.
        "paid_extra_numbers,paid_capacity_epoch,pending_plan_effective_at,pending_plan_schedule_id",
    )
    .eq("id", companyId)
    // A soft-deleted company is not billable — match usage.ts + the billing
    // background jobs, which all filter deleted_at (it's never hard-deleted).
    .is("deleted_at", null)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  // supabase-js cannot statically type an untyped-database select; the row
  // shape is the selected column list above.
  const row = (data?.[0] ?? null) as unknown as BillingCompany | null;
  if (!row) throw new ApiError("not_found", "Company not found.");
  return row;
}

/**
 * A subscription item is the metered (overage) half iff its price is bound to
 * a Billing Meter; the licensed flat price has no meter (SPEC §9 catalog).
 */
function isMeteredItem(item: Stripe.SubscriptionItem): boolean {
  return Boolean(item.price.recurring?.meter);
}

async function countNonReleasedNumbers(
  db: SupabaseClient,
  companyId: string,
): Promise<number> {
  const { count, error } = await db
    .from("phone_numbers")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .neq("status", "released");
  if (error) throw new Error(`phone_numbers count failed: ${error.message}`);
  return count ?? 0;
}

/**
 * Customer-facing plan names. The wire ids are lowercase and nobody outside the
 * code reads those, so a 409 that says "starter" names something the customer
 * has never seen on a pricing page.
 */
const PLAN_NAME: Record<PlanId, string> = { starter: "Starter", pro: "Pro" };

async function countActiveMembers(
  db: SupabaseClient,
  companyId: string,
): Promise<number> {
  const { count, error } = await db
    .from("company_members")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .is("deactivated_at", null);
  if (error) throw new Error(`company_members count failed: ${error.message}`);
  return count ?? 0;
}

/**
 * Billing routes (SPEC §7, §9). Mounted by the integration layer under
 * `/v1/billing`, behind the /v1 middleware chain (JWT + company context).
 * All three routes are owner/admin (SPEC §10 role matrix).
 */
export const billingRoutes = new Hono<AppEnv>();

// #315: billing is its own axis, not a rung on a ladder. The bookkeeper or
// spouse doing the books needs THIS and not every customer conversation, and
// the only way to give it to them today is to make them an admin — which hands
// over the whole inbox, and in practice means the owner shares their login.
// Asking for the capability is the same answer for owner and admin as the rank
// was; it is what lets a preset carry billing alone.
billingRoutes.use("*", requireCapability("billing.manage"));

/**
 * #722: whether the shared machines let this member take `action` now. The
 * subscription machine decides checkout, the workspace machine pause and resume.
 */
function subscriptionAllows(
  company: BillingCompany,
  role: MemberRole,
  action: string,
): boolean {
  return stateMachines
    .allowedActions(
      stateMachines.subscriptionMachine,
      company.subscription_status,
      role,
    )
    .includes(action);
}

function workspaceAllows(
  company: BillingCompany,
  role: MemberRole,
  action: string,
): boolean {
  return stateMachines
    .allowedActions(
      stateMachines.workspaceMachine,
      stateMachines.workspaceState({ paused_at: company.paused_at }),
      role,
    )
    .includes(action);
}

billingRoutes.get("/checkout-currencies", async (c) => {
  const env = getEnv(c.env);
  const company = await fetchCompany(getDb(env), c.get("companyId"));
  const stripe = getStripe(env);
  const currencies = await Promise.all(PLAN_IDS.map(async (plan) => [
    plan,
    await checkoutCurrency(stripe, {
      wanted: company.billing_currency,
      licensedPriceId: planPrices(env, plan).licensed,
    }),
  ] as const));
  return c.json(Object.fromEntries(currencies));
});

/**
 * POST /v1/billing/checkout (SPEC §4.1 step 4, §9 checkout composition).
 */
billingRoutes.post("/checkout", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);

  /**
   * #581/#586: the burst limit SPEC.md said was at the front door.
   *
   * It was not. Forty back-to-back POSTs from one IP on 2026-08-09 all answered
   * 401 — no 429 anywhere — so the documented Cloudflare rule either does not exist
   * or does not match this path. Enforced here instead, where it can be read from a
   * clone, reviewed in a diff and tested.
   *
   * FIRST in the handler, before the body is parsed and before any read: the cost
   * being bounded is the whole request, and a limiter that runs after the work is a
   * limiter that pays for it.
   *
   * Keyed on IP because a checkout is how somebody with no subscription gets one —
   * there is an account, but nothing per-tenant worth bounding, and the abuse shape
   * is one host hammering the path. Absent binding → skipped, like every other
   * limiter in this Worker, so dev and tests are unchanged.
   */
  const limiter = env.CHECKOUT_RATE_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `checkout:${callerIp(c)}` });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many checkout attempts. Wait a minute and try again.",
      );
    }
  }

  const parsed = checkoutBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Body must be { plan: 'starter' | 'pro' }.",
      { key: "apiRefusals.billingInvalidPlan" },
    );
  }
  const { plan } = parsed.data;
  // De-dupe the selected modules (order-independent; a repeat is not an
  // error). #134 deploy skew: RETIRED ids (voice, mms, extra_storage) are
  // silently dropped — the capability is included/free now, so honoring the
  // stale bundle's intent means "check out without it". Ids that were NEVER
  // modules are a 422 (typo/abuse protection).
  const RETIRED_MODULE_IDS = new Set(["voice", "mms", "extra_storage"]);
  const requestedModules = [...new Set(parsed.data.modules)];
  const unknownModules = requestedModules.filter(
    (id) => !isPlanModule(id) && !RETIRED_MODULE_IDS.has(id),
  );
  if (unknownModules.length > 0) {
    return errorResponse(
      c,
      "validation_failed",
      `Unknown module: ${unknownModules[0]}.`,
      { key: "apiRefusals.billingUnknownModule", vars: { module: unknownModules[0] } },
    );
  }
  const selectedModules = requestedModules.filter(isPlanModule);

  const company = await fetchCompany(db, c.get("companyId"));

  // Gate 1 (409): one subscription per company, ever concurrent. A workspace
  // may subscribe or resubscribe exactly when the machine offers either.
  const role = c.get("role");
  if (
    !subscriptionAllows(company, role, "subscribe") &&
    !subscriptionAllows(company, role, "resubscribe")
  ) {
    return errorResponse(
      c,
      "conflict",
      "This company already has a subscription.",
      { key: "apiRefusals.billingAlreadySubscribed" },
    );
  }

  const owesRegistration = owesUsRegistration(company);
  if (owesRegistration && company.subscription_status === "canceled") {
    const { data, error } = await db
      .from("messaging_registrations")
      .select("kind,status,sole_proprietor,data")
      .eq("company_id", company.id)
      .eq("status", "rejected");
    if (error) {
      throw new Error(`messaging_registrations lookup failed: ${error.message}`);
    }
    if (((data ?? []) as RegistrationRow[]).some((row) => !registrationRowSubmittable(row))) {
      return errorResponse(
        c,
        "conflict",
        "Update your rejected US texting registration before restarting your subscription.",
        { key: "apiRefusals.billingCheckoutTextingRequired" },
      );
    }
  }

  /**
   * Gate 3 (409) — #523: SEATS. The half of that issue with no other answer.
   *
   * Checkout enforced no plan limit at all, which mattered because of where it
   * sits: `change-plan` 409s a canceled subscription outright ("resubscribe to
   * change plans"), so during the 30-day grace window checkout is the only route
   * back and the #277 win-back button lands here. A Pro workspace with 8 members
   * could press "Come back on Starter" and arrive on a 3-seat plan with 8 people
   * on it, permanently, with five of them free.
   *
   * NUMBERS are deliberately NOT gated here, and that is not an omission — it is
   * #277's decision, which stands. Coming back is never refused: the surplus is
   * respected AFTER the money moves (`claimNumberAllowance` restores what the
   * plan covers and leaves the rest suspended, nothing released) and the owner is
   * told, with both priced routes out. A number can be held; it stays alive in
   * history, and the customer may well be downgrading precisely to shed it.
   *
   * A seat has neither property. There is no per-seat price in the catalog, so
   * no amount of money makes this subscription correct — and nothing about a
   * seat can be "held", because the only way to fit is to deactivate a person.
   * That is a decision about a colleague's access, and it belongs to the owner.
   *
   * So this is the one place a refusal is the honest answer, and it names the
   * route that needs no deactivation rather than leaving the reader stuck.
   */
  const memberCount = await countActiveMembers(db, company.id);
  const { seats } = PLAN_LIMITS[plan];
  if (memberCount > seats) {
    const over = memberCount - seats;
    const alternative =
      plan === "starter"
        ? ` Pro allows ${PLAN_LIMITS.pro.seats}.`
        : "";
    return errorResponse(
      c,
      "conflict",
      `${PLAN_NAME[plan]} allows ${seats} members and this workspace has ` +
        `${memberCount}. Remove ${over} ` +
        `${over === 1 ? "member" : "members"} before checking out.${alternative}`,
      {
        key: "apiRefusals.billingCheckoutSeatLimit",
        vars: {
          plan: PLAN_NAME[plan],
          seats: String(seats),
          members: String(memberCount),
          over: String(over),
        },
      },
    );
  }

  const prices = planPrices(env, plan);
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: prices.licensed, quantity: 1 },
    // Metered price: NO quantity — required for metered items (SPEC §9).
    { price: prices.metered },
  ];

  // #523: NO extra-number line is added here, deliberately. Putting one on the
  // session would make the win-back cost more than the button that opened it —
  // "Come back on Starter, $39" arriving at Stripe as $44 — for a number the
  // customer may be downgrading specifically to shed. The plan they clicked is
  // the plan they are charged for, and the surplus is settled afterwards by the
  // allowance claim, which holds rather than bills and lets them choose.
  // One-time $29 US-registration fee: only while the company owes registration
  // AND has never paid the fee — at most once per company, ever (SPEC §2, §9).
  if (owesRegistration && company.registration_fee_paid_at === null) {
    lineItems.push({ price: env.STRIPE_US_FEE_PRICE_ID, quantity: 1 });
  }

  // #12 plan-builder modules: one flat licensed line item per selected add-on.
  // A module that isn't sellable yet (#41: regions_ca gates nothing until
  // multi-region provisioning ships — selling it charges $5/mo for nothing) or
  // whose Stripe price isn't provisioned in this environment is rejected
  // rather than silently dropped (the customer would be under-charged and
  // think they bought it). Enablement is written on checkout.completed.
  for (const moduleKey of selectedModules) {
    const price = modulePrice(env, moduleKey);
    if (!isSellableModule(moduleKey) || !price) {
      return errorResponse(
        c,
        "validation_failed",
        `The ${MODULE_CATALOG[moduleKey].label} add-on isn't available yet.`,
        { key: "apiRefusals.billingModuleUnavailable", vars: { module: MODULE_CATALOG[moduleKey].label } },
      );
    }
    lineItems.push({ price, quantity: 1 });
  }
  // D36/#134: calling is INCLUDED on every plan, so EVERY checkout carries
  // the per-plan voice metered overage price (tier 1 at $0 up to the
  // fair-use allowance, then 1¢/min). NO quantity — metered. Unprovisioned →
  // minutes go unbilled, never over-billed.
  {
    const voiceMetered = voiceOveragePrice(env, plan);
    if (voiceMetered) lineItems.push({ price: voiceMetered });
  }

  // #328: what the workspace should be charged in, reconciled against what the
  // catalog can presently honour. Read once, before the session, because a
  // currency the price does not carry gets the whole session refused.
  const sessionCurrency = await checkoutCurrency(getStripe(env), {
    wanted: company.billing_currency,
    licensedPriceId: planPrices(env, plan).licensed,
  });
  if (parsed.data.expected_currency && sessionCurrency !== parsed.data.expected_currency) {
    return errorResponse(c, "conflict", "The checkout currency changed. Review the updated plan price.", {
      key: "apiRefusals.billingCheckoutCurrencyChanged",
    });
  }

  // #522: and the row is corrected to match, because until now nothing wrote
  // this decision down.
  //
  // `api_create_company` guesses the currency from the country, so every
  // Canadian workspace was born saying `cad`. The catalog is USD-only until an
  // operator runs `stripe:setup` — verified against live Stripe: all thirteen
  // active prices carry `currency_options: [usd]` and nothing else — so
  // `checkoutCurrency` degrades the session to USD and the customer is charged
  // in USD. The column went on saying `cad`, and every screen that quotes a
  // price reads the column.
  //
  // That is how a card came to promise CA$39 for a fee Stripe invoices at
  // US$29. The figure was not wrong because the client formatted it badly; it
  // was wrong because it was denominated in a currency nobody was ever charged.
  //
  // Written here rather than guessed earlier because THIS is the moment the
  // currency becomes a fact: Stripe pins it on the Customer at the first
  // invoice and it cannot be changed afterwards. Before a checkout there is no
  // answer to record, and after one there is only this one.
  //
  // It heals in the other direction too. Once the CAD prices are filed,
  // `checkoutCurrency` stops degrading and the next new Canadian workspace
  // records `cad` because that is what it was actually charged.
  if (sessionCurrency !== company.billing_currency) {
    const { error: currencyError } = await db
      .from("companies")
      .update({ billing_currency: sessionCurrency })
      .eq("id", company.id);
    // Best effort: a session we can create beats a row we could not correct,
    // and the next checkout tries again. Quoting the wrong currency is bad;
    // refusing to sell is worse.
    if (currencyError) {
      console.error(
        `[billing] could not record the checkout currency for ${company.id}: ${currencyError.message}`,
      );
    }
  }

  const app = returnApp(c);
  const checkoutParams: Stripe.Checkout.SessionCreateParams = {
    mode: "subscription",
    // #328: the currency this session charges in — see checkout-currency.ts.
    //
    // Stripe pins the currency on the SUBSCRIPTION, which is why the company
    // row is the source rather than a request field: a session must never
    // charge in a currency the workspace did not choose.
    //
    // Resolved against the CATALOG rather than taken on trust, because a
    // session asking for a currency the price does not carry is refused
    // outright — and the CAD price book shipped before the Stripe catalog
    // could be updated.
    currency: sessionCurrency,
    client_reference_id: company.id,
    // Let customers enter a Stripe promo code at checkout (marketing promos and
    // comp accounts). A 100%-off code makes a $0 session that reports
    // payment_status 'no_payment_required'; handleCheckoutCompleted provisions
    // on that too, so a comp'd company still gets its number.
    allow_promotion_codes: true,
    // Resubscribes reuse the existing Stripe customer so invoices, tax state,
    // and the meter's customer mapping stay on one object.
    ...(company.stripe_customer_id
      ? { customer: company.stripe_customer_id }
      : {}),
    line_items: lineItems,
    automatic_tax: { enabled: true },
    // Land directly on the real post-checkout surfaces (the onboarding step
    // machine routes a just-paid company to setting-up, an unpaid one back to
    // plan). Avoids a /dashboard 307 hop whose extra navigation the offline
    // service worker could mask as "You're offline" on a slow return.
    success_url: returnUrl(env, app, "/onboarding/setting-up?checkout=success&session_id={CHECKOUT_SESSION_ID}"),
    cancel_url: returnUrl(env, app, "/onboarding/plan?checkout=canceled"),
  };
  const checkoutOptions = {
    // Stable, cart-derived key: two concurrent identical submits collapse to ONE
    // Checkout Session (Stripe replays the first), so a double-click can never
    // start two subscriptions. A genuinely different cart yields a different key
    // and its own session, as intended. handleCheckoutCompleted's activation
    // claim is the completion-side backstop for the different-cart case.
    //
    // #260: the key is derived from the LINE ITEMS, not from a hand-listed set
    // of inputs. It used to be plan + modules, and the $29 US-registration line
    // depends on neither — it depends on country, us_texting_enabled and
    // registration_fee_paid_at. Both of the first two are editable on the plan
    // step between two attempts BY DESIGN, so a customer who changed their US
    // answer produced the same key with different parameters, Stripe returned
    // idempotency_error, and checkout was hard-blocked for ~24 hours with no
    // way out. Deriving the key from the cart it describes means any future
    // line-item input is covered by construction rather than by remembering to
    // add it here.
    //
    // The app is part of it too: it changes the return addresses, and Stripe refuses a
    // key it has seen with other parameters.
    idempotencyKey: idempotencyKey(company.id, "checkout", cartSignature(lineItems), ...(app ? [app] : [])),
  };
  const checkout = getStripe(env).checkout.sessions;
  let session: Stripe.Checkout.Session;
  try {
    session = await checkout.create({
      ...checkoutParams,
      after_expiration: {
        recovery: { enabled: true, allow_promotion_codes: true },
      },
    }, checkoutOptions);
  } catch (error) {
    if (!(error instanceof Error) || !("type" in error) || error.type !== "StripeIdempotencyError") {
      throw error;
    }
    // Replay an open session created before recovery was added to the request.
    session = await checkout.create(checkoutParams, checkoutOptions);
  }

  if (!session.url) {
    throw new Error(`Stripe checkout session ${session.id} returned no URL.`);
  }
  return c.json({ url: session.url, session_id: session.id });
});

/**
 * POST /v1/billing/confirm-checkout — the resilience nudge for the return from
 * hosted Checkout (SPEC §9). The success_url lands the browser on
 * /onboarding/setting-up?session_id=…; the setting-up screen posts that id
 * here. We retrieve the session, verify it belongs to THIS company and is paid,
 * then apply the EXACT same activation as the `checkout.session.completed`
 * webhook (handleCheckoutCompleted) — fully idempotent, so a later webhook /
 * sweeper delivery is a harmless no-op.
 *
 * Why this exists: activation must not hang solely on the async webhook. A
 * delayed, dropped, or (in local dev, without `stripe listen`) never-forwarded
 * webhook otherwise strands a paying customer as `incomplete` — the app then
 * bounces /for-you → /onboarding/plan and the setting-up screen sits forever on
 * "Confirming your payment". This route flips the company active the moment the
 * customer returns from Checkout. Owner/admin only (this group requires admin).
 */
billingRoutes.post("/confirm-checkout", async (c) => {
  const env = getEnv(c.env);
  const parsed = confirmCheckoutSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success) {
    return errorResponse(c, "validation_failed", "Body must be { sessionId }.", { key: "apiRefusals.billingSessionRequired" });
  }

  const companyId = c.get("companyId");
  const session = await getStripe(env).checkout.sessions.retrieve(
    parsed.data.sessionId,
  );
  // Authz: only act on a session created for THIS company (checkout sets
  // client_reference_id = company id). Never activate off a foreign session.
  if (session.client_reference_id !== companyId) {
    return errorResponse(
      c,
      "forbidden",
      "That checkout session isn't for this company.",
    );
  }
  if (!isProvisionableCheckout(session)) {
    // Still settling on Stripe's side — the setting-up poller retries.
    return c.json({ confirmed: false });
  }

  // Apply activation in the background so a slow Telnyx provisioning call never
  // stalls the response; handleCheckoutCompleted is idempotent with the webhook.
  c.executionCtx.waitUntil(handleCheckoutCompleted(env, session));
  return c.json({ confirmed: true });
});

/**
 * POST /v1/billing/cancellation-reason — #277. Why this workspace is leaving,
 * asked before the handoff to Stripe.
 *
 * ASKED BEFORE, because afterwards they are gone and nobody answers a survey
 * about a product they have just left. But saying why is not leaving: some
 * people read the screen, see what else is on offer, and stay. So this records
 * a STATEMENT, and the `customer.subscription.deleted` webhook stamps
 * `confirmed_at` if the subscription really ends. Two numbers instead of one,
 * and the second - who said why and then stayed - is what any retention offer
 * has to be measured against.
 *
 * NOTHING IS REQUIRED. #277's own devil's advocate is binding: "a reason we
 * cannot skip is a reason we cannot trust", and cancelling must never take more
 * steps than subscribing did. Both fields are optional, and a call with neither
 * is a valid record that somebody skipped the question. The route deliberately
 * does not gate the portal on having been called.
 *
 * UPSERT ON THE OPEN ROW. Opening the cancel screen three times is one person
 * giving one reason, not three, and three rows would triple-count them in every
 * report. The partial unique index on `(company_id) where confirmed_at is null`
 * is what makes that true in the database rather than in this handler.
 *
 * THROUGH AN RPC, because that index cannot be named over PostgREST. A
 * `.upsert(..., { onConflict: "company_id" })` sends a bare `ON CONFLICT
 * (company_id)`, Postgres will not match a bare column list to a PARTIAL index,
 * and every call raised 42P10 and 500ed. `api_record_cancellation_reason`
 * repeats the predicate, which is the one spelling Postgres accepts.
 */
billingRoutes.post("/cancellation-reason", async (c) => {
  const body = await parseJsonBody(c, cancellationReasonSchema);
  const env = getEnv(c.env);
  const db = getDb(env);

  expectOk(
    await db.rpc("api_record_cancellation_reason", {
      p_company_id: c.get("companyId"),
      p_user_id: c.get("userId"),
      p_reason: body.reason ?? null,
      p_detail: body.detail ?? null,
    }),
    "cancellation reason",
  );
  return c.body(null, 204);
});

/**
 * GET /v1/billing/cancellation-reason — #277 follow-up. What they told us, read
 * back, so the canceled-state card can answer during the grace window what the
 * cancel card answered on the way out.
 *
 * A DEDICATED ROUTE RATHER THAN A FIELD ON company_view, and the reasoning is
 * the same one `missed-while-off` beside it already uses. `loadCompanyView` is
 * the hottest path in the product — every GET /v1/company and every GET /v1/me,
 * for every role, on every app boot — and this answer can only ever be non-null
 * for a workspace that has already cancelled. Putting it there would have every
 * paying workspace run a query for a feature it can never see, forever, and the
 * card that needs it renders on exactly one screen in exactly one state.
 *
 * THE OPEN ROW ONLY. `confirmed_at is null` is what the partial unique index
 * makes at-most-one of; a confirmed row belongs to a cancellation that has
 * already run its course, and answering a year-old reason on a new one would be
 * answering a question nobody just asked.
 *
 * NEVER THE FREE TEXT. `detail` is what somebody wrote about us, in their own
 * words, and reading it back to them on a win-back card would be quoting them at
 * themselves. The reason CODE is all the card needs to pick an answer.
 *
 * `billing.manage` like every route in this file: a stated reason for leaving is
 * not something a tech should be able to read off their own workspace.
 */
billingRoutes.get("/cancellation-reason", async (c) => {
  const db = getDb(getEnv(c.env));
  const { data, error } = await db
    .from("cancellation_reasons")
    .select("reason,created_at")
    .eq("company_id", c.get("companyId"))
    .is("confirmed_at", null)
    .limit(1);
  if (error) throw new Error(`cancellation reason lookup failed: ${error.message}`);
  const row = (data ?? [])[0] as
    | { reason: string | null; created_at: string }
    | undefined;
  // `reason: null` is a real answer and NOT the same as no row: it means
  // somebody opened the cancel screen and skipped the question, which is
  // allowed on purpose. Both render nothing, but only one of them is a person
  // declining to say, and the report the whole feature feeds counts them apart.
  return c.json({
    reason: row?.reason ?? null,
    stated_at: row?.created_at ?? null,
  });
});

/**
 * POST /v1/billing/dismiss-winback — #277 follow-up. "Stop showing me this."
 *
 * The grace emails on day 1, 15 and 27 all link to /settings/billing, so the
 * canceled-state card is seen on a cadence rather than once. Anything shown
 * three times needs a way to be shown zero times, and until now there was no
 * dismissal state anywhere in the schema.
 *
 * A TIMESTAMP, COMPARED AGAINST `canceled_at`, not a boolean — the reasoning is
 * in the migration and the property is that a dismissal belongs to ONE
 * cancellation. Somebody who dismisses this, resubscribes, and cancels again a
 * year later gets the offer back, because that second cancellation stamps a
 * newer `canceled_at` than the dismissal. Nothing has to clear it.
 *
 * DELIBERATELY UNCONDITIONAL. It does not check that the workspace is cancelled
 * first: a stamp written while nothing is cancelled suppresses nothing (the next
 * `canceled_at` is later than it), so the guard would only add a way for a
 * legitimate press to fail. 204 for the same reason a dismissal is not worth a
 * body — there is nothing the client needs back that it did not already know.
 */
billingRoutes.post("/dismiss-winback", async (c) => {
  const db = getDb(getEnv(c.env));
  expectOk(
    await db
      .from("companies")
      .update({ winback_dismissed_at: new Date().toISOString() })
      .eq("id", c.get("companyId"))
      // A soft-deleted company is not billable — matches fetchCompany above.
      .is("deleted_at", null),
    "dismiss winback",
  );
  return c.body(null, 204);
});

interface MoneyBackCompany extends Record<string, unknown> {
  name: string;
  plan: string | null;
  stripe_customer_id: string | null;
  subscription_started_at: string | null;
}

/**
 * POST /v1/billing/money-back: the 30-day guarantee, asked for in one press. Somebody on our side
 * ends the plan and issues the refund, as for an email, so nothing here moves money.
 */
billingRoutes.post("/money-back", async (c) => {
  if (c.get("role") !== "owner") {
    return errorResponse(c, "forbidden", "Only the owner can ask for the money back.", {
      key: "apiRefusals.moneyBackOwnerOnly",
    });
  }
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const company = unwrap<MoneyBackCompany>(
    await db
      .from("companies")
      .select("name,plan,stripe_customer_id,subscription_started_at,subscription_start_approximate,money_back_asked_at")
      .eq("id", companyId)
      .is("deleted_at", null)
      .single(),
    "money back company",
  );
  const state = moneyBackOf(company);
  if (state === null) {
    return errorResponse(
      c,
      "conflict",
      `Your first ${MONEY_BACK_DAYS} days are over, so the first payment can't be refunded.`,
      { key: "apiRefusals.moneyBackOver" },
    );
  }
  if (state.asked_at !== null) return c.json({ money_back: state });

  const { data: account, error: accountError } = await db.auth.admin.getUserById(c.get("userId"));
  if (accountError) throw new Error(`money back sender lookup failed: ${accountError.message}`);
  const { email } = account.user;
  if (!email) throw new Error("money back sender has no email address");

  const askedAt = new Date().toISOString();
  // Two presses send one request: only the first finds it empty.
  const claimed = unwrap(
    await db
      .from("companies")
      .update({ money_back_asked_at: askedAt })
      .eq("id", companyId)
      .is("money_back_asked_at", null)
      .select("id"),
    "money back claim",
  );
  if (claimed.length === 1) {
    const text = [
      `${company.name} asked for their first payment back, inside their first ${MONEY_BACK_DAYS} days.`,
      "Cancel the subscription now and refund the whole first invoice, then reply to this email.",
      "",
      "---",
      `From: ${email}, owner`,
      `Workspace: ${company.name} (${companyId})`,
      `Plan: ${company.plan ?? "none"}`,
      `Stripe customer: ${company.stripe_customer_id ?? "none"}`,
      `First paid: ${company.subscription_started_at}`,
    ].join("\n");
    try {
      await sendEmail(env, {
        to: SUPPORT_EMAIL,
        replyTo: email,
        subject: `Money back: ${company.name}`,
        text,
        html: emailLayout(toHtml(text)),
        orThrow: true,
      });
    } catch (error) {
      // Nobody was told, so it must not look asked for. The app offers it again.
      expectOk(
        await db
          .from("companies")
          .update({ money_back_asked_at: null })
          .eq("id", companyId)
          .eq("money_back_asked_at", askedAt),
        "money back release",
      );
      throw error;
    }
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "billing.money_back_asked",
      targetType: "company",
      targetId: companyId,
    });
  }
  return c.json({ money_back: { until: state.until, asked_at: askedAt } });
});

function explicitlyDisabled(enabled: unknown): boolean {
  return enabled === false;
}

async function portalConfiguration(env: Env, isOwner: boolean): Promise<string | null> {
  const id = isOwner
    ? env.STRIPE_OWNER_PORTAL_CONFIG_ID
    : env.STRIPE_PAYMENT_INVOICES_PORTAL_CONFIG_ID;
  if (!id && !isOwner) return null;

  const { configurations } = getStripe(env).billingPortal;
  const configuration = id
    ? await configurations.retrieve(id)
    : (await configurations.list({ active: true, is_default: true, limit: 1 })).data[0];
  if (
    !configuration?.active ||
    !configuration.features.invoice_history.enabled ||
    !configuration.features.payment_method_update.enabled
  ) {
    return null;
  }

  const { features } = configuration;
  if (isOwner) {
    return features.subscription_cancel.enabled && features.subscription_cancel.mode === "at_period_end"
      ? configuration.id
      : null;
  }

  return explicitlyDisabled(features.subscription_cancel.enabled) &&
    explicitlyDisabled(features.subscription_update.enabled) &&
    !features.subscription_pause?.enabled &&
    explicitlyDisabled(features.customer_update.enabled)
    ? configuration.id
    : null;
}

billingRoutes.post("/portal", async (c) => {
  const env = getEnv(c.env);
  const company = await fetchCompany(getDb(env), c.get("companyId"));

  if (!company.stripe_customer_id) {
    return errorResponse(
      c,
      "conflict",
      "No billing account yet. Complete checkout first.",
      { key: "apiRefusals.billingAccountRequired" },
    );
  }

  const isOwner = c.get("role") === "owner";
  const scope = isOwner ? "full" : "payment_and_invoices";
  let operation = "read_configuration";
  try {
    const configuration = await portalConfiguration(env, isOwner);
    if (configuration) {
      operation = "create_session";
      const session = await getStripe(env).billingPortal.sessions.create({
        configuration,
        customer: company.stripe_customer_id,
        return_url: returnUrl(env, returnApp(c), "/settings/billing"),
      });
      return c.json({ url: session.url, scope });
    }
    void reportHandledFailure(
      env,
      "stripe-billing-portal",
      new Error("Stripe billing portal configuration is unavailable"),
      { ids: { scope, operation, reason: "configuration_unavailable" } },
    );
  } catch (error) {
    const stripeStatus = error instanceof Stripe.errors.StripeError ? error.statusCode : undefined;
    const denied = stripeStatus === 403;
    void reportHandledFailure(
      env,
      "stripe-billing-portal",
      new Error(denied ? "Stripe denied access to the billing portal" : "Stripe billing portal request failed"),
      {
        ids: {
          scope,
          operation,
          reason: denied ? "stripe_permission_denied" : "stripe_request_failed",
          ...(stripeStatus === undefined ? {} : { stripe_status: String(stripeStatus) }),
        },
      },
    );
  }
  return errorResponse(
    c,
    "service_unavailable",
    "The billing portal is unavailable. Please try again later.",
  );
});

/**
 * POST /v1/billing/change-plan (SPEC §9 plan changes):
 * upgrades swap both subscription items to the Pro prices with
 * `proration_behavior='always_invoice'` (immediate); downgrades apply at
 * period end via a subscription schedule and are blocked (409) until extra
 * numbers are released and active members fit the Starter seat limit.
 */
/**
 * The item-level discounts on a subscription item, in the shape a SCHEDULE
 * PHASE takes — or nothing when there are none.
 *
 * #400/D107. Rebuilding a phase from a bare price id silently drops every
 * discount on that line, and the discount on the licensed line is a prepaid
 * year somebody paid for. Spread rather than always-set so a subscription with
 * no discounts produces exactly the payload it produced before.
 */
function phaseDiscounts(
  item: Stripe.SubscriptionItem,
): { discounts?: { coupon: string }[] } {
  const coupons = itemCouponIds(item);
  return coupons.length > 0
    ? { discounts: coupons.map((coupon) => ({ coupon })) }
    : {};
}

billingRoutes.post("/change-plan", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);

  const parsed = planBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Body must be { plan: 'starter' | 'pro' }.",
      { key: "apiRefusals.billingInvalidPlan" },
    );
  }
  const target = parsed.data.plan;

  const company = await fetchCompany(db, c.get("companyId"));
  if (!company.stripe_subscription_id || company.plan === null) {
    return errorResponse(
      c,
      "conflict",
      "No subscription to change. Complete checkout first.",
      { key: "apiRefusals.billingSubscriptionRequired" },
    );
  }
  if (company.plan === target) {
    return errorResponse(c, "conflict", `Already on the ${target} plan.`, { key: "apiRefusals.billingAlreadyOnPlan", vars: { plan: PLAN_NAME[target] } });
  }
  // A canceled subscription keeps `plan` + `stripe_subscription_id` populated
  // (handleSubscriptionDeleted only flips subscription_status), so without this
  // guard change-plan would call Stripe against a dead subscription and 500 —
  // the same guard its /modules sibling already has.
  if (!hasLiveSubscription(company.subscription_status)) {
    return errorResponse(
      c,
      "conflict",
      "Your subscription is canceled. Resubscribe to change plans.",
      { key: "apiRefusals.billingResubscribeToChange" },
    );
  }
  if (target === "starter" && company.pending_plan_effective_at &&
      Date.parse(company.pending_plan_effective_at) > Date.now()) {
    return c.json({ plan: "starter", effective: "period_end", effective_at: company.pending_plan_effective_at });
  }
  /**
   * #277 — a paused workspace changing plans gets a sentence, not a 500.
   *
   * Below, the licensed+metered pair is located by price and a miss THROWS,
   * which becomes an `internal_error` and a PostHog error. That throw is right
   * for what it was written for — a subscription missing its own plan prices is
   * a genuine invariant violation — but a paused subscription carries the pause
   * price instead of a plan price, so it hits that throw by design. The
   * customer sees "Something went wrong" for a perfectly ordinary thing to try,
   * and the founder gets paged for it.
   *
   * Refused rather than performed, and not because performing it is hard: a
   * plan change during a pause is ambiguous in a way only the customer can
   * settle. Do they want to resume now on the new plan, or to keep paying the
   * holding fee and land on the new plan in spring? Guessing the first bills
   * them today for a plan they may not want yet; guessing the second stores an
   * intention with no visible place to see or cancel it. So: resume, then
   * change, in that order — two clear steps instead of one silent assumption.
   */
  if (company.paused_at) {
    return errorResponse(
      c,
      "conflict",
      "Your plan is paused. Resume it first, then switch plans. That way you " +
        "choose when the new plan starts billing.",
      { key: "apiRefusals.billingResumeBeforeChanging" },
    );
  }

  const stripe = getStripe(env);
  let subscription = await retrieveSubscription(stripe, company.stripe_subscription_id);

  /**
   * D107 requirement 4 — a plan change during a prepaid year is a branch, not a
   * default. This is the branch, and it refuses.
   *
   * A prepaid year is a 100%-off/12-month coupon riding the LICENSED item, and
   * both plan branches below rewrite that item's price. Stripe carries an item's
   * discounts across a price-only update untouched — the semantics
   * `prepaidCouponPending` is built on. (Removing one is a separate write with a
   * separate value: an empty array is a no-op, so the clear is the empty string —
   * see `clearItemDiscounts`.) So without this gate:
   *
   *   - UPGRADING re-points a live 100%-off coupon at the Pro price. Two clicks
   *     turn $290 of prepaid Starter into a year of Pro worth $948, repeatable
   *     per workspace, and nothing detects it afterwards — the cost model reads
   *     the claim row, so that tenant still reports $24/mo of revenue.
   *   - DOWNGRADING is the same defect pointed the other way: the customer paid
   *     for a Pro year and spends the rest of it on Starter. D107 calls that
   *     outcome equally unacceptable, which is why the gate sits above the
   *     branch rather than inside the upgrade arm.
   *
   * #583/D131 — IT NOW CONVERTS, and the refusal became the first half of a
   * two-step rather than the end of the road. Converting revokes the coupon,
   * credits the unconsumed value to the customer's Stripe balance in the currency
   * we collected, and lets the branches below reprice normally. Settling in money
   * rather than in months is what makes the remainder problem disappear: $217.50 of
   * remaining Starter buys two whole months of Pro and $59.50 over, and every way of
   * placing that leftover is worse than not having one.
   *
   * It still never happens on an unqualified click. A request with no
   * `convert_prepaid` is refused WITH THE ARITHMETIC — consumed months, the credit,
   * the currency — the client renders it, and the customer comes back having read
   * the figure. Same reasoning as the paused-workspace refusal above: where only the
   * customer can settle it, ask.
   *
   * Ordered exactly as `pauseEligibility` orders it — the row first because the
   * row is the record, then the coupon as the backstop for the one case where
   * the row is missing (see `prepaidCouponPending`).
   */
  const openPrepaid = await openPrepayment(db, company.id);
  if (openPrepaid) {
    const preview = await conversionPreview(db, company.id);
    if (!parsed.data.convert_prepaid) {
      // The refusal carries the numbers the customer is being asked to accept. It
      // reads as an offer rather than a wall, which is the point — the previous
      // version of this sentence sent them to support for up to eleven months.
      const credit = preview
        ? formatMoney(preview.credit_cents, billingCurrencyOf(preview.currency), undefined, resolveLocale(null, company.locale))
        : null;
      return errorResponse(
        c,
        "conflict",
        `You have already paid for a year of ${openPrepaid.plan}, and it runs until ${openPrepaid.granted_through.slice(0, 10)}. Switching to ${target} ends ${credit
            ? `that year and puts ${credit} of it back on your account as credit, ` +
              `which comes off your next invoices. Confirm and we'll switch you over.`
            : `that year. Confirm and we'll switch you over.`}`,
        {
          key: credit ? "apiRefusals.billingConfirmPrepaidConversionCredit" : "apiRefusals.billingConfirmPrepaidConversion",
          vars: {
            plan: openPrepaid.plan,
            date: openPrepaid.granted_through.slice(0, 10),
            credit: credit ?? "",
          },
        },
      );
    }
    // A credit is held per currency in Stripe, so one issued in a currency this
    // subscription does not bill in would sit on the account unusable. The
    // customer would be switched, charged in full, and told they had credit they
    // could not spend. Refused instead, because only a human can settle it.
    const collected = preview ? billingCurrencyOf(preview.currency) : null;
    const billed = billingCurrencyOf(company.billing_currency);
    if (preview && preview.credit_cents > 0 && collected !== billed) {
      return errorResponse(
        c,
        "conflict",
        `Your prepaid year was paid in ${(collected ?? "usd").toUpperCase()} and ` +
          `this workspace is now billed in ${billed.toUpperCase()}, so we can't put ` +
          `the unused part back as credit automatically. Get in touch and we'll ` +
          `sort it out with you. You won't lose it.`,
        {
          key: "apiRefusals.billingPrepaidCurrencyMismatch",
          vars: {
            paid: (collected ?? "usd").toUpperCase(),
            current: billed.toUpperCase(),
          },
        },
      );
    }
    await convertPrepaidYear(env, db, company, target);
    // The year's coupon is off now, and the checks and phases below read the item.
    subscription = await retrieveSubscription(stripe, company.stripe_subscription_id);
  }
  if (prepaidCouponPending(env, subscription)) {
    return errorResponse(
      c,
      "conflict",
      "Your prepaid year is still running on this plan, so switching would move " +
        "those paid months onto a different price. Get in touch and we'll sort it out.",
      { key: "apiRefusals.billingPrepaidPlanLocked" },
    );
  }

  // D36: a voice-module subscription carries TWO metered items (SMS + voice),
  // so "the metered item" must be identified by price, not by find-first.
  const licensedItem = subscription.items.data.find(
    (item) => planForLicensedPrice(env, item.price.id) !== null,
  );
  const smsOveragePrices = new Set([
    env.STRIPE_STARTER_OVERAGE_PRICE_ID,
    env.STRIPE_PRO_OVERAGE_PRICE_ID,
  ]);
  const meteredItem = subscription.items.data.find((item) =>
    smsOveragePrices.has(item.price.id),
  );
  if (!licensedItem || !meteredItem) {
    throw new Error(
      `Subscription ${subscription.id} does not carry the licensed+metered item pair.`,
    );
  }
  const voiceOveragePriceSet = new Set(allVoiceOveragePrices(env));
  const voiceMeteredItem = subscription.items.data.find((item) =>
    voiceOveragePriceSet.has(item.price.id),
  );

  if (target === "pro") {
    // UPGRADE: immediate, prorated onto an invoice issued now (SPEC §9).
    const prices = planPrices(env, "pro");
    // #105: a paid Starter extra-number item must move to the Pro price ($4)
    // WITH the upgrade — left behind it would bill the Starter price forever,
    // invisible to the (per-plan-price) convergence formula.
    const starterExtraPrice = extraNumberPrice(env, "starter");
    const proExtraPrice = extraNumberPrice(env, "pro");
    const extraItem = starterExtraPrice
      ? findExtraNumberItem(subscription, starterExtraPrice)
      : undefined;
    // D36: the voice metered item must move to the Pro tiering (allowance
    // 6,000, not 2,500) WITH the upgrade — left on the Starter price it would
    // over-bill minutes 2,500–6,000 that the Pro allowance includes. If the
    // Pro voice price isn't provisioned, DROP the item (unbilled beats
    // over-billed; the toggle re-attaches once provisioned).
    const proVoicePrice = voiceOveragePrice(env, "pro");
    await stripe.subscriptions.update(subscription.id, {
      items: [
        { id: licensedItem.id, price: prices.licensed },
        { id: meteredItem.id, price: prices.metered },
        ...(extraItem && proExtraPrice
          ? [
              {
                id: extraItem.id,
                price: proExtraPrice,
                quantity: extraItem.quantity ?? 1,
              },
            ]
          : []),
        ...(voiceMeteredItem
          ? [
              proVoicePrice
                ? { id: voiceMeteredItem.id, price: proVoicePrice }
                : { id: voiceMeteredItem.id, deleted: true as const },
            ]
          : []),
      ],
      proration_behavior: "always_invoice",
    });
    // Mirror immediately; the subscription.updated webhook re-mirrors from a
    // re-fetch anyway (SPEC §9 out-of-order guard).
    const { error } = await db
      .from("companies")
      .update({ plan: "pro" })
      .eq("id", company.id);
    if (error) throw new Error(`companies plan update failed: ${error.message}`);
    // #523: Pro includes two numbers, so the allowance just grew — and a
    // workspace that came back on Starter holding more than one has a number on
    // hold waiting for exactly this. Without the claim, upgrading raises the
    // ceiling and nothing acts on it: the owner pays $79 and their second line
    // is still dead, which makes the upgrade look like it did not work.
    //
    // The extra-number quantity is unchanged by the upgrade (the item is
    // migrated to the Pro price at the same quantity above), so this is never a
    // raise and the fence is satisfied by construction; the epoch is passed
    // anyway because it was read before the Stripe work, which is the only
    // ordering that makes it meaningful.
    //
    // `?? 1` mirrors the quantity the item swap above writes to Stripe — an
    // item with no quantity field bills one, and understating it here would
    // hold a number the customer is paying for.
    const upgraded = await claimNumberAllowance(db, {
      companyId: company.id,
      included: PLAN_LIMITS.pro.numbers,
      paidExtras: extraItem ? (extraItem.quantity ?? 1) : 0,
      expectedEpoch: company.paid_capacity_epoch,
    });
    // #345: the plan is what the workspace is billed and limited by, so "who
    // moved us to Pro, and when" is a question with a real answer attached to
    // it. Recorded after the mirror, so the row only exists for a change that
    // actually took.
    await recordAuditFromRequest(db, c, {
      companyId: company.id,
      action: "billing.plan_changed",
      targetType: "company",
      targetId: company.id,
      before: { plan: "starter" },
      after: { plan: "pro", effective: "now" },
    });
    return c.json({
      plan: "pro",
      effective: "now",
      // #523: what the bigger allowance brought back with it, so the client can
      // say "your second number is live again" rather than leaving the owner to
      // notice. Empty on every ordinary upgrade.
      reinstated: upgraded.restored,
      held: upgraded.held,
    });
  }

  // DOWNGRADE: blocked until the tenant fits Starter limits (SPEC §9).
  const numberCount = await countNonReleasedNumbers(db, company.id);
  if (numberCount > PLAN_LIMITS.starter.numbers) {
    return errorResponse(
      c,
      "conflict",
      "Release your extra phone number before downgrading to Starter.",
      { key: "apiRefusals.billingDowngradeReleaseNumber" },
    );
  }
  const memberCount = await countActiveMembers(db, company.id);
  const starterSeats = PLAN_LIMITS.starter.seats;
  if (memberCount > starterSeats) {
    return errorResponse(
      c,
      "conflict",
      `Starter allows ${starterSeats} members. Remove extra members before downgrading.`,
      { key: "apiRefusals.billingDowngradeMemberLimit", vars: { seats: String(starterSeats) } },
    );
  }

  // Apply at period end via a subscription schedule (the hosted portal cannot
  // switch plans on multi-item usage-based subscriptions — SPEC §9).
  const scheduleId =
    typeof subscription.schedule === "string"
      ? subscription.schedule
      : subscription.schedule?.id;
  const schedule = scheduleId
    ? await stripe.subscriptionSchedules.retrieve(scheduleId)
    : await stripe.subscriptionSchedules.create({
        from_subscription: subscription.id,
      });

  const currentPeriodEnd = licensedItem.current_period_end;
  const phaseStart =
    schedule.current_phase?.start_date ?? schedule.phases[0].start_date;
  const starterPrices = planPrices(env, "starter");
  // #105: the downgrade requires count ≤ 1, so ANY surviving extra-number item
  // is stale (a crashed release-convergence). Pin it into NEITHER phase — the
  // current-phase drop credits it now instead of freezing the charge into the
  // schedule for up to a month.
  const staleExtraPrices = new Set(allExtraNumberPrices(env));
  await stripe.subscriptionSchedules.update(schedule.id, {
    end_behavior: "release",
    phases: [
      {
        // Current phase: today's items, unchanged, through the period end.
        //
        // #400/D107: `discounts` is carried through explicitly. A phase is
        // rebuilt from a bare item LIST, so anything not re-emitted here is
        // dropped — and the thing that would be dropped is the 100%-off coupon
        // that IS somebody's prepaid year. Up to $711 of paid Pro service would
        // evaporate the instant they asked for a smaller plan, and nothing
        // would notice, because the only record was the object being replaced.
        items: subscription.items.data
          .filter((item) => !staleExtraPrices.has(item.price.id))
          .map((item) =>
            isMeteredItem(item)
              ? { price: item.price.id }
              : {
                  price: item.price.id,
                  quantity: item.quantity ?? 1,
                  ...phaseDiscounts(item),
                },
          ),
        start_date: phaseStart,
        end_date: currentPeriodEnd,
      },
      {
        items: [
          // #400/D107: the prepaid discount rides the licensed line into the
          // NEW phase too. Without this the coupon simply stops at rollover and
          // the customer starts paying again for months they already bought.
          {
            price: starterPrices.licensed,
            quantity: 1,
            ...phaseDiscounts(licensedItem),
          },
          { price: starterPrices.metered },
          // #12: carry the company's purchased add-on modules through the
          // downgrade. Modules are plan-agnostic, so without this Stripe would
          // drop them at period end while company_modules stays enabled —
          // handing the customer the paid capability for $0 (and us the cost).
          ...subscription.items.data
            .filter((item) => moduleForPrice(env, item.price.id) !== null)
            .map((item) => ({ price: item.price.id, quantity: 1 })),
          // D36: the voice metered item rolls over on the STARTER tiering
          // (allowance 2,500) — the Pro price left in place would under-bill
          // by treating minutes up to 6,000 as included. Unprovisioned →
          // dropped at rollover (unbilled, never mis-billed).
          ...(voiceMeteredItem && voiceOveragePrice(env, "starter")
            ? [{ price: voiceOveragePrice(env, "starter")! }]
            : []),
        ],
      },
    ],
  });

  const effectiveAt = new Date(currentPeriodEnd * 1000).toISOString();
  const saved = await recordPendingDowngrade(
    db, company.id, subscription.id, { id: schedule.id, effectiveAt }, true,
  );
  if (saved !== "scheduled") {
    await stripe.subscriptionSchedules.release(schedule.id, {}, {
      idempotencyKey: idempotencyKey(company.id, "release_plan_schedule", schedule.id),
    });
    await clearPendingDowngrade(db, company.id, schedule.id);
    if (saved === "seat_limit") {
      return errorResponse(c, "conflict", `Starter allows ${starterSeats} seats. Revoke extra invites or remove members before downgrading.`, { key: "apiRefusals.billingDowngradeSeatLimit", vars: { seats: String(starterSeats) } });
    }
    if (saved === "number_limit") {
      return errorResponse(c, "conflict", "Release your extra phone number before downgrading to Starter.", { key: "apiRefusals.billingDowngradeReleaseNumber" });
    }
    return errorResponse(c, "conflict", "Your subscription just changed. Refresh Billing and try again.", { key: "apiRefusals.billingSubscriptionChanged" });
  }

  // #345: a downgrade is the half worth having most. It takes effect at the
  // period end, so the person who notices the smaller allowance is rarely the
  // person who chose it, and often weeks later.
  await recordAuditFromRequest(db, c, {
    companyId: company.id,
    action: "billing.plan_changed",
    targetType: "company",
    targetId: company.id,
    before: { plan: "pro" },
    after: {
      plan: "starter",
      effective: "period_end",
      effective_at: effectiveAt,
    },
  });
  return c.json({
    plan: "starter",
    effective: "period_end",
    effective_at: effectiveAt,
  });
});

billingRoutes.post("/cancel-plan-change", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));
  const scheduleId = company.pending_plan_schedule_id;
  if (!scheduleId) return c.json({ pending_plan: null });
  if (company.plan !== "pro" || !company.pending_plan_effective_at ||
      Date.parse(company.pending_plan_effective_at) <= Date.now()) {
    return errorResponse(c, "conflict", "The plan change has already taken effect. Refresh Billing.", { key: "apiRefusals.billingPlanChangeApplied" });
  }

  const stripe = getStripe(env);
  const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
  const downgrade = pendingDowngrade(env, schedule);
  if (downgrade) {
    if (Date.parse(downgrade.effectiveAt) <= Date.now()) {
      return errorResponse(c, "conflict", "The plan change has already taken effect. Refresh Billing.", { key: "apiRefusals.billingPlanChangeApplied" });
    }
    await stripe.subscriptionSchedules.release(scheduleId, {}, {
      idempotencyKey: idempotencyKey(company.id, "release_plan_schedule", scheduleId),
    });
  }
  await clearPendingDowngrade(db, company.id, scheduleId);
  await recordAuditFromRequest(db, c, {
    companyId: company.id,
    action: "billing.plan_changed",
    targetType: "company",
    targetId: company.id,
    after: { plan: company.plan, pending_plan: null },
  });
  return c.json({ pending_plan: null });
});

/**
 * GET /v1/billing/prepay (#400/D107) — may this workspace buy a year, and is
 * one already running?
 *
 * One request answers both, because the surface needs both: the offer renders
 * only when eligible, and a workspace already inside a window should see when
 * it ends rather than the offer again.
 */
billingRoutes.get("/prepay", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));

  // The schedule gate needs the live subscription. Skipped entirely for a
  // company that has none — that is the no_subscription answer anyway, and it
  // saves a Stripe round trip on the surface that polls this.
  let subscription: Stripe.Subscription | null = null;
  if (company.stripe_subscription_id) {
    subscription = await retrieveSubscription(
      getStripe(env),
      company.stripe_subscription_id,
    );
  }
  const eligibility = await prepayEligibility(env, db, company, subscription);
  /**
   * #583/D131 — what ending this year early would pay back.
   *
   * Published on the OPEN WINDOW rather than as its own endpoint, because it is a
   * fact about that window and it has to be printed in the currency stated beside
   * it. The change-plan dialog reads it to show the figure BEFORE the customer
   * clicks; `change-plan` recomputes it from the same function when they confirm,
   * so nothing here can become the number that was actually paid.
   */
  const conversion = eligibility.open
    ? await conversionPreview(db, company.id)
    : null;

  return c.json({
    eligible: eligibility.eligible,
    reason: eligibility.reason ?? null,
    price_cents: eligibility.priceCents ?? null,
    // #522: the currency EVERY figure in this response is in — the offer price,
    // the monthly it is compared against, and the amount of any open window. A
    // client that formats `price_cents` without it prints CAD as "$290" and the
    // card is charged US$290, which is the defect this closes.
    currency: eligibility.currency,
    // The figure the offer is sold against ("instead of $348 a year"), in the
    // same currency, from the same price book. Sent rather than left to the
    // client to look up, so the comparison cannot end up in a different money
    // from the price it is comparing.
    monthly_cents:
      company.plan === null
        ? null
        : PLAN_PRICE_CENTS[eligibility.currency][company.plan],
    months: PREPAY_MONTHS,
    open: eligibility.open
      ? {
          plan: eligibility.open.plan,
          amount_cents: eligibility.open.amount_cents,
          // What was ACTUALLY collected is stored with its own currency, and a
          // year bought before the CAD option was filed is genuinely USD even
          // on a workspace that is CAD today. Reporting the workspace's current
          // currency here would relabel somebody's past payment.
          currency: billingCurrencyOf(eligibility.open.currency),
          granted_through: eligibility.open.granted_through,
          // #583: both figures are in `currency` above — what was COLLECTED, not
          // what this workspace bills in today. Null when the row predates the
          // conversion columns or the window closed between the two reads.
          conversion: conversion
            ? {
                consumed_months: conversion.consumed_months,
                credit_cents: conversion.credit_cents,
              }
            : null,
        }
      : null,
  });
});

/**
 * POST /v1/billing/prepay (#400/D107) — buy a year up front.
 *
 * A ONE-TIME Checkout Session. The money buys a 100%-off coupon on the licensed
 * subscription item for twelve months (see billing/prepay.ts); the subscription
 * itself is never touched here, which is the whole point of D107.
 *
 * `automatic_tax` is on because Stripe Tax is live with a Canadian registration,
 * so GST/HST is charged at collection — the monthly licensed line is then $0 and
 * carries no tax, and no supply is taxed twice.
 */
billingRoutes.post("/prepay", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));

  let subscription: Stripe.Subscription | null = null;
  if (company.stripe_subscription_id) {
    subscription = await retrieveSubscription(
      getStripe(env),
      company.stripe_subscription_id,
    );
  }
  const eligibility = await prepayEligibility(env, db, company, subscription);
  if (!eligibility.eligible) {
    // Each refusal says the thing the customer can act on, and no more. An
    // unprovisioned catalog is our problem, not theirs.
    let message: string;
    switch (eligibility.reason) {
      case "not_activated": {
        message = "Send your first message first, then you can pay for a year up front.";
        break;
      }
      case "subscription_unhealthy": {
        message = "Sort out your payment method before paying for a year up front.";
        break;
      }
      case "no_subscription": {
        message = "Subscribe first. A year up front pays for a plan you already have.";
        break;
      }
      case "already_prepaid": {
        message = `You have already paid for a year. It runs until ${new Date(eligibility.open?.granted_through ?? "").toISOString().slice(0, 10)}.`;
        break;
      }
      case "plan_change_pending": {
        message = "You have a plan change waiting to take effect. Once it lands you can pay for a year.";
        break;
      }
      case "referral_month_pending": {
        message = "You have a free month from a referral waiting on your next " +
          "bill. Paying for a year now would use it up on a $0 line. " +
          "Let it land first, then buy the year.";
        break;
      }
      default: {
        message = "Paying for a year up front isn't available right now.";
      }
    }
    const key = PREPAY_REFUSAL_KEYS[eligibility.reason ?? "not_provisioned"] ?? "apiRefusals.billingPrepayUnavailable";
    const date = eligibility.open?.granted_through.slice(0, 10);
    return errorResponse(c, "conflict", message, { key, vars: date ? { date } : undefined });
  }

  const plan = company.plan!;
  const price = prepayYearPrice(env, plan);
  if (!price || !company.stripe_customer_id) {
    return errorResponse(
      c,
      "conflict",
      "Paying for a year up front isn't available right now.",
      { key: "apiRefusals.billingPrepayUnavailable" },
    );
  }

  const app = returnApp(c);
  const session = await getStripe(env).checkout.sessions.create(
    {
      mode: "payment",
      // #522: the money this collects, stated rather than defaulted.
      //
      // A ONE-TIME price does not refuse a currency it has no option for the
      // way a subscription price does — it bills its base currency and says
      // nothing. So the whole defect was an omission: no `currency`, a USD base
      // price, and a Canadian workspace quoted "$290" paying US$290. Passing it
      // is safe because `prepayEligibility` has already established the catalog
      // carries it; without that check this line would be the refusal instead.
      currency: eligibility.currency,
      client_reference_id: company.id,
      // The SAME customer as the subscription, always: the discount lands on
      // that customer's subscription, so a payment on a second customer object
      // would buy nothing.
      customer: company.stripe_customer_id,
      line_items: [{ price, quantity: 1 }],
      automatic_tax: { enabled: true },
      // How the webhook tells this from a subscription checkout. Checked rather
      // than inferred from `mode`, because guessing wrong moves money silently.
      metadata: {
        [PREPAY_METADATA_FIELD]: PREPAY_METADATA_KIND,
        [PREPAY_PLAN_FIELD]: plan,
      },
      success_url: returnUrl(env, app, "/settings/billing?prepay=success"),
      cancel_url: returnUrl(env, app, "/settings/billing?prepay=canceled"),
    },
    {
      // Keyed on the plan too: a workspace that upgrades between two attempts is
      // buying a different thing at a different price, and reusing the key would
      // replay the cheaper session.
      idempotencyKey: idempotencyKey(company.id, "prepaid_year", plan, ...(app ? [app] : [])),
    },
  );

  if (!session.url) {
    throw new Error(`Stripe prepay session ${session.id} returned no URL.`);
  }
  return c.json({ url: session.url });
});

/**
 * The sentence a refused pause or resume says, per reason.
 *
 * Each names the thing the customer can act on and nothing else — an
 * unprovisioned catalog is our problem, not theirs, which is why
 * `not_provisioned` says the offer is unavailable rather than explaining our
 * configuration. Same shape and same rule as the prepay refusals above.
 */
function pauseRefusal(eligibility: PauseEligibility): string {
  switch (eligibility.reason) {
    case "no_subscription": {
      return "Subscribe first. Pausing holds a plan you already have.";
    }
    case "already_paused": {
      return "Your plan is already paused.";
    }
    case "subscription_unhealthy": {
      return "Sort out your payment method first, then you can pause.";
    }
    case "plan_change_pending": {
      return "You have a plan change waiting to take effect. Once it lands you can pause.";
    }
    case "already_prepaid": {
      const grantedThrough = new Date(eligibility.open?.granted_through ?? "").toISOString().slice(0, 10);
      return `You have already paid for a year, and it runs until ${grantedThrough}. Pausing would spend those months on a hold instead of on the plan you bought.`;
    }
    case "prepaid_coupon_orphaned": {
      // The `prepayments` row is missing but the year is plainly running, so we
      // cannot name a date the way `already_prepaid` does. Say the true thing:
      // a pause would spend the year on a hold, and support can see the coupon.
      return (
        "Your prepaid year is still running on this plan, so pausing would " +
        "spend those months on a hold instead. Get in touch and we'll sort it out."
      );
    }
    case "referral_month_pending": {
      // Same harm as `already_prepaid`, said the same way: the free month rides
      // the line a pause would swap, so pausing spends a $29/$79 credit on a
      // holding fee. Naming the bill it lands on is what makes waiting obvious.
      return (
        "You have a free month from a referral waiting on your next bill. " +
        "Pausing would spend it on the hold instead of on your plan. Let it " +
        "land first, then pause."
      );
    }
    default: {
      return "Pausing isn't available right now.";
    }
  }
}

/**
 * Mirror the pause fact after a swap that has already landed at Stripe.
 *
 * #277. Both pause routes have the same shape and the same hazard: the Stripe
 * write moves money, and the mirror that follows it can throw. `syncSubscription`
 * raises on any PostgREST error, so a transient database failure used to leave
 * the customer charged for a state our database refuses to grant them — billed
 * for a plan they cannot send on, or texting at full quota on a holding fee.
 *
 * The fallback is NOT a second opinion about what "paused" means. It re-states
 * the conclusion of the swap we just made — that swap either put the pause price
 * on the licensed item or took it off, and Stripe accepted it — and it runs only
 * when the one place that decides could not be reached. When it lands, the
 * canonical writer runs anyway moments later on the `customer.subscription.updated`
 * event our own write produced, and agrees.
 *
 * A failure of BOTH is allowed to throw, and the throw is honest: the database
 * is unreachable, nothing we say about the account would be true, and the retry
 * is the customer pressing the button again — which replays the same Stripe
 * idempotency key rather than charging twice.
 */
async function mirrorAfterSwap(
  env: Env,
  db: SupabaseClient,
  subscriptionId: string,
  fallback: () => PromiseLike<{ error: { message: string } | null }>,
): Promise<void> {
  try {
    await syncSubscription(env, subscriptionId, db);
  } catch (error_) {
    const { error } = await fallback();
    if (error) throw error_;
    void reportHandledFailure(env, "subscription-pause-mirror", error_, {
      ids: { subscriptionId },
    });
  }
}

/**
 * GET /v1/billing/pause (#277) — may this workspace pause, what would it cost,
 * and is it paused already?
 *
 * One request answers all three, because the billing screen needs all three:
 * the offer renders only when eligible, a workspace already paused should see
 * since when rather than the offer again, and the price has to be shown before
 * anybody presses anything.
 *
 * NO PRICE ID CROSSES THIS BOUNDARY. Clients get cents. A price id in a client
 * bundle is a value somebody can put in a checkout call, and mirrors the shape
 * GET /v1/billing/prepay already established.
 *
 * `monthly_cents` COMES FROM TWO PLACES, on purpose:
 *
 *   * PAUSED — the mirror on the company row, written from the subscription
 *     item at pause time. That is genuinely what THIS workspace is being
 *     charged, which the catalog price is not once the founder reprices a pause
 *     somebody is already living on.
 *   * NOT PAUSED AND ELIGIBLE — the live catalog price, read through the same
 *     {@link pausePriceSnapshot} the pause itself is gated on. The mirror is
 *     null until a first pause has happened, so quoting it would price every
 *     FIRST pause blind — asking somebody to agree to a recurring charge whose
 *     amount we refuse to name. And where it is NOT null it is last winter's
 *     fee, while the offer on the screen is today's.
 *
 * Reading the offer through `pausePriceSnapshot` rather than a second price
 * lookup is what keeps the quote and the charge the same number: a price it
 * refuses (archived, $0, no recurrence) is one POST /pause will not swap onto
 * either, so this cannot advertise a pause that would then be declined.
 *
 * Ineligible and not paused answers null and makes no Stripe call. There is no
 * offer to price, and this route renders on every visit to the billing screen.
 *
 * A Stripe failure THROWS rather than degrading to null. Swallowing it would
 * put the screen back in exactly the state this closes — the offer visible with
 * no price beside it — and the handler already round-trips to Stripe for the
 * subscription, so this is the failure surface the route always had.
 */
billingRoutes.get("/pause", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));

  // The schedule gate needs the live subscription; skipped for a company with
  // none, which is the no_subscription answer anyway and saves a round trip on
  // a screen that renders this on every visit.
  let subscription: Stripe.Subscription | null = null;
  if (company.stripe_subscription_id) {
    subscription = await retrieveSubscription(
      getStripe(env),
      company.stripe_subscription_id,
    );
  }
  const eligibility = await pauseEligibility(env, db, company, subscription);
  const offer = eligibility.eligible
    ? await pausePriceSnapshot(env, getStripe(env))
    : null;

  return c.json({
    // A pause we cannot quote is not offered. `pausePriceSnapshot` returns null
    // for a price that would bill NOTHING, and a $0 pause price passes every
    // other guard in this feature — the env var is set, the swap succeeds, the
    // subscription is active — while handing out a held number and a live 10DLC
    // campaign for free. Reporting `eligible` here without the figure would put
    // that button on the screen.
    eligible: eligibility.eligible && offer !== null,
    reason: eligibility.reason ?? (offer === null ? "not_provisioned" : null),
    paused_at: company.paused_at,
    monthly_cents:
      company.paused_at === null ? (offer?.cents ?? null) : company.paused_price_cents,
    // What they come back to. The pause never touches `plan` — that is the
    // whole reason it is not a third plan_id — so this is a real answer even
    // months in.
    resume_plan: company.plan,
  });
});

/**
 * POST /v1/billing/pause (#277) — hold the number, stop the texting.
 *
 * A licensed-price swap on the SAME subscription: the plan's licensed item
 * becomes the pause price and nothing else on the subscription is touched. The
 * 10DLC campaign stays live (deactivating it to save its fee would cost the
 * customer 3-7 business days of US texting on their return, out of a lifetime
 * budget of four reactivations), the numbers stay ours, and the history is
 * never in question.
 *
 * The pause FACT is then mirrored by {@link syncSubscription} — the same
 * function the webhook calls, run here with the truth freshly re-read from
 * Stripe. Calling it rather than writing `paused_at` inline is what keeps one
 * definition of "paused": if this route wrote the column itself, the route and
 * the webhook would be two places that decide, and the day they disagree is the
 * day a workspace is billed for a pause it can still send from.
 */
billingRoutes.post("/pause", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));
  // #722: a workspace that is not active (already paused) cannot be paused.
  if (!workspaceAllows(company, c.get("role"), "pause")) {
    return errorResponse(
      c,
      "conflict",
      pauseRefusal({ eligible: false, reason: "already_paused" }),
      { key: "apiRefusals.billingAlreadyPaused" },
    );
  }

  let subscription: Stripe.Subscription | null = null;
  if (company.stripe_subscription_id) {
    subscription = await retrieveSubscription(
      getStripe(env),
      company.stripe_subscription_id,
    );
  }
  const eligibility = await pauseEligibility(env, db, company, subscription);
  if (!eligibility.eligible || !subscription) {
    const key = PAUSE_REFUSAL_KEYS[eligibility.reason ?? "not_provisioned"] ?? "apiRefusals.billingPauseUnavailable";
    const date = eligibility.open?.granted_through.slice(0, 10);
    return errorResponse(c, "conflict", pauseRefusal(eligibility), { key, vars: date ? { date } : undefined });
  }

  // Read from the CATALOG, not just from the env var. `pauseLicensedPrice` only
  // says an id is configured; this says the id names a price that can charge a
  // monthly amount above zero. A price provisioned at $0 by mistake is a
  // genuinely free pause that nothing else here would catch, and the fee is the
  // entire reason this feature is allowed to exist (a held number plus a live
  // campaign is FIXED_MONTHLY_COST_CENTS of ours, every month, whether or not a
  // message moves). Fail closed on the same reader GET /pause quotes from, so
  // the screen and the button cannot disagree.
  const pausePrice = await pausePriceSnapshot(env, getStripe(env));
  const licensedItem = planLicensedItem(env, subscription);
  if (!pausePrice || !licensedItem) {
    // Not an invariant violation worth a 500: a subscription with no plan
    // licensed item is a subscription mid-something (a schedule that just
    // released, a manual edit in the dashboard), and the useful answer is to
    // try again rather than a stack trace.
    return errorResponse(c, "conflict", "Pausing isn't available right now.", { key: "apiRefusals.billingPauseUnavailable" });
  }

  await getStripe(env).subscriptions.update(
    subscription.id,
    {
      items: [{ id: licensedItem.id, price: pausePrice.id }],
      proration_behavior: PAUSE_PRORATION,
    },
    {
      // Day-scoped, like the voice-item attach: a retried request within the
      // same day replays rather than swapping twice.
      //
      // AND IT CANNOT TELL A RETRY FROM A SECOND PAUSE. Nothing observable on
      // the subscription distinguishes them — after a resume the licensed item
      // is back on the same id at the same plan price, so pause → resume →
      // pause inside one day sends Stripe a byte-identical request under a key
      // it has already answered, and the cached response comes back with no
      // swap performed. `paused_at` names a pause that exists, so the resume
      // side could key on it (see below); a pause has no such handle before it
      // happens. The re-read after this call is what makes that case honest
      // rather than a 200 for a pause nobody is being charged for.
      idempotencyKey: idempotencyKey(
        company.id,
        "pause",
        `${subscription.id}:${new Date().toISOString().slice(0, 10)}`,
      ),
    },
  );

  // THE SWAP HAS LANDED. From here the workspace is billed the holding fee in
  // Stripe, so anything that leaves `paused_at` unset leaves it texting at full
  // plan quota on a ~$5 line — the cost leak this whole feature is priced
  // against. syncSubscription is the one place that DECIDES the pause fact and
  // it throws on any PostgREST error, so the fallback re-states the same
  // conclusion from the swap we just made rather than deciding a second time,
  // and only when the canonical writer could not run.
  await mirrorAfterSwap(env, db, subscription.id, () =>
    db
      .from("companies")
      .update({ paused_at: new Date().toISOString(), paused_price_cents: pausePrice.cents })
      .eq("id", company.id)
      .is("paused_at", null),
  );

  // Told from the mirror, and REFUSED when the mirror does not agree — the same
  // rule POST /resume follows, for the same reason and one more.
  //
  // The extra reason is the idempotency key above: a replayed pause returns a
  // cached Stripe response, so the licensed item is never swapped, `paused_at`
  // stays null, and every step after the swap still succeeds. Answering 200 with
  // whatever the row happens to say would tell somebody who pressed Pause that
  // they had paused, on a workspace still being billed the full plan price and
  // still able to send. This is the one place that difference is visible.
  const paused = await fetchCompany(db, company.id);
  if (paused.paused_at === null) {
    return errorResponse(
      c,
      "conflict",
      "Your plan hasn't paused yet. If you resumed earlier today, try again " +
        "tomorrow. You won't be charged twice for pausing.",
      { key: "apiRefusals.billingPauseMayTakeTime" },
    );
  }

  await recordAuditFromRequest(db, c, {
    companyId: company.id,
    action: "billing.paused",
    targetType: "company",
    targetId: company.id,
    before: { plan: company.plan, paused: false },
    after: { plan: company.plan, paused: true },
  });

  return c.json({
    paused_at: paused.paused_at,
    monthly_cents: paused.paused_price_cents,
    resume_plan: paused.plan,
  });
});

/**
 * POST /v1/billing/resume (#277) — come back in the spring.
 *
 * The exact inverse: the pause price becomes the plan's licensed price again,
 * on the same item, on the same subscription. Everything else has been sitting
 * where it was left — the number, the campaign, the message history, the
 * scheduled sends that were held rather than failed — so there is nothing to
 * restore and nothing to re-approve.
 *
 * `companies.plan` is where the plan came from, and it has been untouched the
 * whole time. That is the payoff for the pause not being a third plan_id.
 */
billingRoutes.post("/resume", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));

  if (!workspaceAllows(company, c.get("role"), "resume")) {
    return errorResponse(c, "conflict", "Your plan isn't paused.", { key: "apiRefusals.billingPlanNotPaused" });
  }
  if (!company.stripe_subscription_id || company.plan === null) {
    return errorResponse(c, "conflict", "No subscription to resume.", { key: "apiRefusals.billingNoSubscriptionToResume" });
  }

  const stripe = getStripe(env);
  const subscription = await stripe.subscriptions.retrieve(
    company.stripe_subscription_id,
  );
  if (subscription.schedule) {
    return errorResponse(
      c,
      "conflict",
      "You have a plan change waiting to take effect. Once it lands you can resume.",
      { key: "apiRefusals.billingResumeWaitForPlanChange" },
    );
  }

  const pausedItem = pausedLicensedItem(env, subscription);
  if (!pausedItem) {
    // The subscription does not carry the pause price, so there is nothing to
    // swap back — the mirror will clear `paused_at` on its next pass. Telling
    // the customer to try again is better than swapping a line we cannot
    // identify.
    return errorResponse(c, "conflict", "Resuming isn't available right now.", { key: "apiRefusals.billingResumeUnavailable" });
  }

  await stripe.subscriptions.update(
    subscription.id,
    {
      items: [{ id: pausedItem.id, price: planPrices(env, company.plan).licensed }],
      proration_behavior: PAUSE_PRORATION,
    },
    {
      // Keyed on THE PAUSE BEING LIFTED, not on the calendar day. A day-scoped
      // key made resume → pause → resume inside one day replay the FIRST
      // resume: Stripe returns the cached response, no swap happens, and the
      // customer is told they resumed while they stay paused and unable to
      // send. `paused_at` is stamped once per pause and never walked forward,
      // so it names this pause exactly — a genuine retry of the same resume
      // still replays, which is what stops a second proration.
      idempotencyKey: idempotencyKey(
        company.id,
        "resume",
        `${subscription.id}:${company.paused_at}`,
      ),
    },
  );

  // THE CHARGE HAS HAPPENED. `create_prorations` has just billed the balance of
  // the period back up to the plan price. From here the only acceptable outcomes
  // are "the pause is lifted" or "try again" — never "charged and still
  // blocked", which is what a bare throw out of syncSubscription produced: a
  // 500, a full-price bill, and five SQL send gates still refusing every text.
  //
  // Mirrors `paused_at` back to null, and — because this is the same path the
  // subscription webhook runs — re-points the voice metered item at the resumed
  // plan's price and re-reconciles the modules, with no resume-specific code.
  await mirrorAfterSwap(env, db, subscription.id, () =>
    db
      .from("companies")
      .update({ paused_at: null, paused_price_cents: null })
      .eq("id", company.id),
  );

  // Told from the mirror rather than asserted. A response that says
  // `paused_at: null` because the literal null was typed here is a response that
  // stays right when everything else has gone wrong — and the customer acts on
  // it, believing they can send.
  const resumed = await fetchCompany(db, company.id);
  if (resumed.paused_at !== null) {
    return errorResponse(
      c,
      "conflict",
      "Your plan hasn't come back yet. Give it a minute and try again. You " +
        "won't be charged twice for resuming.",
      { key: "apiRefusals.billingResumeMayTakeTime" },
    );
  }

  await recordAuditFromRequest(db, c, {
    companyId: company.id,
    action: "billing.resumed",
    targetType: "company",
    targetId: company.id,
    before: { plan: company.plan, paused: true },
    after: { plan: company.plan, paused: false },
  });

  return c.json({ plan: resumed.plan, paused_at: resumed.paused_at });
});

/**
 * GET /v1/billing/modules (#12 plan builder) — the module catalog with each
 * one's current enabled state, for the settings plan-builder surface.
 *
 * #522 — WHY `currency` IS ALWAYS "usd" HERE, AND WHY THAT IS THE HONEST ANSWER.
 *
 * `MODULE_CATALOG` has no currency axis, and `scripts/stripe-setup.ts` files no
 * `currency_options` on the module prices — unlike the plans, the overage
 * meters and the registration fee, which all carry CAD. That is not an
 * oversight: `regions_ca` is the only module left and it is not sellable
 * (SELLABLE_MODULES excludes it), so no CAD figure was ever decided and
 * inventing one to make this field vary would quote a price nobody chose.
 *
 * So the figure is stated in the currency it is actually in, and a client
 * billed in CAD renders it with `formatMoney(cents, "usd", "cad")` — "US$5/mo",
 * which is exactly what a not-yet-sellable US-priced add-on is. The formatter's
 * `audience` parameter exists for this. What must not happen is the bare "$5",
 * which to a Canadian reader means CAD, on a figure we have never filed in CAD.
 */
billingRoutes.get("/modules", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const enabled = new Set(await enabledModules(db, c.get("companyId")));
  return c.json({
    modules: PLAN_MODULES.map((id) => ({
      id,
      label: MODULE_CATALOG[id].label,
      blurb: MODULE_CATALOG[id].blurb,
      detail: MODULE_CATALOG[id].detail ?? null,
      monthly_cents: MODULE_CATALOG[id].monthlyCents,
      /** The currency `monthly_cents` is in — see the note above. */
      currency: MODULE_PRICE_CURRENCY,
      enabled: enabled.has(id),
      // #41: `available` is what we can actually DELIVER and bill — an
      // unsellable module (regions_ca until multi-region ships) reads as
      // coming-soon here and is refused by checkout + the toggle below.
      available: isSellableModule(id) && modulePrice(env, id) !== null,
    })),
  });
});

/**
 * GET /v1/billing/missed-while-off (#490) — how many calls reached this number
 * while it could not take them, and when.
 *
 * The argument for reinstating, with evidence attached. Every one of these is a
 * customer who rang and got nothing; before this the business was never told
 * they had called at all, so the case for coming back was a feeling rather than
 * a number.
 *
 * Its OWN route rather than a field on the company read. The count is an
 * aggregate over the busiest table in the product and the company read is on
 * every screen — paying for this query on every request, for every workspace,
 * to answer a question only a suspended one asks, is the wrong trade. This is
 * fetched by the billing screen when the subscription is not active.
 *
 * Behind this router's `billing.manage` gate like everything else here, so it
 * lands with the person who can act on it — which since #315 includes a
 * bookkeeper, whose whole role is this screen.
 */
billingRoutes.get("/missed-while-off", async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");

  // Bounded deliberately. A number left suspended for months would otherwise
  // grow an unbounded count, and "1,400 calls" is not a more persuasive
  // number than "the last 90 days" — it is just an older one, most of which
  // belongs to customers who have long since gone elsewhere.
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

  const { count, error } = await db
    .from("calls")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("unattended", true)
    .gte("started_at", since);
  if (error) throw new Error(`missed-while-off count failed: ${error.message}`);

  // The most recent one, so the copy can say WHEN rather than only how many.
  // "Someone rang yesterday" is a different sentence from "someone rang in
  // April", and only one of them is worth acting on today.
  const { data: latest, error: latestError } = await db
    .from("calls")
    .select("started_at")
    .eq("company_id", companyId)
    .eq("unattended", true)
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .limit(1);
  if (latestError) {
    throw new Error(`missed-while-off latest failed: ${latestError.message}`);
  }

  return c.json({
  count: count ?? 0,
  since,
  last_at: latest?.[0]?.started_at ?? null,
  });
});

/**
 * GET /v1/billing/held-numbers (#523) — which numbers this workspace holds that
 * its plan does not cover, and both ways to bring them back.
 *
 * A number goes on hold when a resubscribe lands on a plan smaller than the one
 * the workspace left. Nothing is released, so the row is still there and still
 * receiving; it simply cannot send or answer. That state is only defensible if
 * the owner can see it and act on it, and until this route there was nowhere in
 * the product that said WHY a number was suspended.
 *
 * WHY NOT `company_view`. The numbers list already carries `status`, so a client
 * can see THAT a number is suspended — what it cannot see is why, or what the
 * plan covers, or what un-holding one costs. Putting that on `loadCompanyView`
 * would run the arithmetic on the hottest hydration path in the product (every
 * GET /v1/company and GET /v1/me, every role, every app boot) to answer a
 * question only a workspace with a held number ever asks. Same trade, same
 * reasoning, as `missed-while-off` and `cancellation-reason` above.
 *
 * EVERY FIGURE COMES FROM HERE. The price of un-holding one, the currency it is
 * denominated in, the allowance and the plan's hard cap are all served rather
 * than left for four clients to derive — the drift #392 and #464 both came down
 * to. A client that renders "$5" out of its own head on a workspace billed in
 * CAD is #522 happening again.
 */
billingRoutes.get("/held-numbers", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const company = await fetchCompany(db, c.get("companyId"));

  const { data, error } = await db
    .from("phone_numbers")
    .select("id,number_e164,suspended_at,created_at")
    .eq("company_id", company.id)
    .eq("status", "suspended")
    .order("created_at", { ascending: true });
  if (error) throw new Error(`held numbers lookup failed: ${error.message}`);
  const held = (data ?? []) as unknown as {
    id: string;
    number_e164: string | null;
    suspended_at: string | null;
  }[];

  const { plan } = company;
  const included = plan === null ? null : PLAN_LIMITS[plan].numbers;
  const allowance = included === null ? null : included + company.paid_extra_numbers;

  // A cancelled workspace's numbers are suspended for a DIFFERENT reason — the
  // grace window — and the answer there is the win-back card, not this. Said
  // plainly rather than left for the client to infer from two fields, because
  // inferring it is exactly how the same state gets described three ways.
  const reason: "over_plan_allowance" | "subscription_inactive" | null =
    held.length === 0
      ? null
      : (company.subscription_status === "active"
        ? "over_plan_allowance"
        : "subscription_inactive");

  return c.json({
    plan,
    included,
    paid_extras: company.paid_extra_numbers,
    allowance,
    /** The plan's hard TOTAL cap (#80), or null when it has none. */
    max_total: plan === null ? null : maxTotalNumbers(plan),
    reason,
    held,
    /** What buying capacity for ONE held number costs, from the price book. */
    extra_number_cents: plan === null ? null : EXTRA_NUMBER_MONTHLY_CENTS[plan],
    extra_number_currency: EXTRA_NUMBER_CURRENCY,
    /**
     * Whether POST .../reinstate would be accepted right now. Sent so the
     * button can be absent rather than fail — being told "no" after pressing it
     * is how somebody concludes the product is broken.
     */
    can_reinstate:
      reason === "over_plan_allowance" &&
      plan !== null &&
      (company.paused_at ?? null) === null &&
      extraNumberPrice(env, plan) !== null &&
      company.stripe_subscription_id !== null &&
      canBuyMoreCapacity(plan, company.paid_extra_numbers),
    /** Starter only: the other way back, and it needs no extra-number purchase. */
    can_upgrade: plan === "starter",
  });
});

/**
 * POST /v1/billing/held-numbers/:id/reinstate (#523) — buy the capacity for one
 * held number and bring it back.
 *
 * THE POINT OF THE WHOLE ISSUE. Holding a number is only honest if there is a
 * way out of the hold that is not "give it up". There are two: move to Pro,
 * which raises the included count (and `change-plan` reinstates what fits), or
 * this — pay for the number as a plan extra, at the price already in the book,
 * at a moment the customer chose. That last clause is what separates it from
 * adding an extra-number line to the checkout session: a charge above the number
 * on the button somebody just pressed is the shape of dishonesty #277 exists to
 * prevent, while a $5 line the owner presses a button for is a purchase.
 *
 * ONE AT A TIME. A workspace holding three numbers buys them back one by one,
 * each with its own consent. The quantity moves from what is billed today to one
 * more, never to the whole surplus.
 *
 * ── ORDER: CLAIM, THEN CHARGE. WHY. ───────────────────────────────────────
 *
 * This used to charge first and claim after, and that order had one outcome it
 * could not survive: the claim's #110 raise fence refusing the capacity AFTER
 * Stripe had been told to bill for it. Money taken, number still held, response
 * saying `restored: 0` — and nothing downstream repaired it, because the daily
 * reconcile mirrors the capacity column but never un-suspends a number.
 *
 * So the claim goes first, and it is all-or-nothing (`preferId`): under the
 * company-row lock it either brings THAT number back — before anything is
 * charged — or writes nothing whatsoever and says `applied: false`. The charge
 * then follows what the claim actually did. Every way this can fail now fails
 * on the side of not taking money:
 *
 *   fence fired / no budget    nothing written, nothing charged, retryable
 *   claim ok, charge refused   the number is put back on hold and the capacity
 *                              lowered again — but ONLY after Stripe confirms
 *                              the change did not land (see the catch)
 *   claim ok, Stripe unclear   the number STAYS with the customer and we page
 *                              ourselves; taking a number back from somebody
 *                              who may have paid for it is the one outcome
 *                              worth more than the $5 it might cost us
 *
 * The idempotency key still derives from the request's, so a retry of the
 * charge itself can never double-bill. What a retry after a lost RESPONSE finds
 * is a number that is already active, which returns `already_active` without
 * charging — deliberately: a second charge for a number that is already back is
 * worse than the unbilled capacity the daily converge reports to us.
 */
billingRoutes.post("/held-numbers/:id/reinstate", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  // Validated rather than passed through: a non-UUID reaches PostgREST as a
  // malformed uuid filter and comes back a 500, which reads as our fault for
  // what is a bad request.
  const parsedId = z.uuid().safeParse(c.req.param("id"));
  if (!parsedId.success) {
    return errorResponse(c, "validation_failed", "That isn't a number id.", { key: "apiRefusals.billingInvalidNumberId" });
  }
  const numberId = parsedId.data;

  const rawKey = c.req.header("Idempotency-Key");
  const parsedKey = z.uuid().safeParse(rawKey);
  if (!parsedKey.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Idempotency-Key header (a client-generated UUID) is required.",
      { key: "apiRefusals.idempotencyKeyRequired" },
    );
  }

  // Read the company BEFORE Stripe: `paid_capacity_epoch` is the #110 raise
  // fence and is only sound if it predates the billed conclusion below.
  const company = await fetchCompany(db, c.get("companyId"));

  if (
    company.plan === null ||
    company.stripe_subscription_id === null ||
    !hasLiveSubscription(company.subscription_status)
  ) {
    return errorResponse(
      c,
      "conflict",
      "Start your subscription again first. Then you can bring this number back.",
      { key: "apiRefusals.billingStartBeforeRestoringNumber" },
    );
  }
  // #277: a paused workspace cannot be sold anything. Same gate, same reasoning,
  // as POST /v1/numbers/provision: the pause is a licensed-PRICE swap, so
  // `subscription_status` is genuinely active and the test above cannot see it.
  if ((company.paused_at ?? null) !== null) {
    return errorResponse(
      c,
      "workspace_paused",
      "Your plan is paused. Resume it in billing and you can bring this number back.",
    );
  }

  // `suspended_at` rides along so the undo below can put the hold back exactly
  // as it was rather than restarting its clock — the billing screen tells the
  // owner how long a number has been held, and a failed purchase must not
  // rewrite that history.
  const { data: rows, error } = await db
    .from("phone_numbers")
    .select("id,status,number_e164,suspended_at")
    .eq("company_id", company.id)
    .eq("id", numberId)
    .limit(1);
  if (error) throw new Error(`phone_numbers lookup failed: ${error.message}`);
  const row = (rows?.[0] ?? null) as unknown as {
    id: string;
    status: string;
    number_e164: string | null;
    suspended_at: string | null;
  } | null;
  if (!row) return errorResponse(c, "not_found", "That number isn't on this workspace.");
  if (row.status !== "suspended") {
    // Already back — a double-press, or a change-plan upgrade reinstated it
    // between the screen loading and the button being pressed. Not an error and
    // emphatically not a second charge.
    return c.json({ reinstated: false, already_active: row.status === "active" });
  }

  if (!canBuyMoreCapacity(company.plan, company.paid_extra_numbers)) {
    return errorResponse(
      c,
      "conflict",
      `Starter tops out at ${maxTotalNumbers("starter")} numbers. Move to Pro to bring this one back.`,
      { key: "apiRefusals.billingRestoreNumberLimit", vars: { count: String(maxTotalNumbers("starter")) } },
    );
  }
  const price = extraNumberPrice(env, company.plan);
  if (!price) {
    // Fail CLOSED, like the provision route: no provisioned price means extras
    // are not sellable here, and a free extra is never the answer.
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
    // #18: a pending plan change owns the items — a quantity bump would be
    // rejected or undone at rollover.
    return errorResponse(
      c,
      "conflict",
      "A plan change is scheduled on your account. Bring this number back after it takes effect at the period end.",
      { key: "apiRefusals.billingRestoreWaitForPlanChange" },
    );
  }

  // What Stripe bills TODAY, not what the column says: the column mirrors it,
  // and mirroring can lag. One more than that is what this purchase buys.
  const billed = billedExtraQuantity(env, subscription, company.plan);
  const quantity = billed + 1;

  // THE CLAIM DECIDES, AND IT DECIDES FIRST (see the ordering note above).
  const allowance = await claimNumberAllowance(db, {
    companyId: company.id,
    included: PLAN_LIMITS[company.plan].numbers,
    paidExtras: quantity,
    expectedEpoch: company.paid_capacity_epoch,
    preferId: row.id,
  });
  // Both halves are checked, not just `applied`: the field says the claim wrote
  // something, and the list says WHAT. Charging on the strength of the first
  // alone would trust a contract instead of an outcome, which is how "we took
  // the money and the card still says on hold" happens.
  const delivered =
    allowance.applied && allowance.restored.some((entry) => entry.id === row.id);
  if (!delivered) {
    if (allowance.capacityFenced) {
      // #110: a capacity decision landed between our read and this claim, so the
      // figure we were about to bill for is stale. Nothing was written and
      // nothing was charged — pressing again forms a fresh conclusion.
      return errorResponse(
        c,
        "conflict",
        "Another change to your numbers just landed. Try again in a moment.",
        { key: "apiRefusals.billingNumberChangeRetry" },
      );
    }
    // The plan's numbers are all spoken for by rows that are not on hold — a
    // port mid-transfer, a number mid-provision. Said plainly, because the
    // alternative is charging for a slot we cannot hand over.
    return errorResponse(
      c,
      "conflict",
      "Another of your numbers is still being set up, so there's no room to bring this one back yet. Try again once it's finished.",
      { key: "apiRefusals.billingRestoreWaitForNumberSetup" },
    );
  }

  try {
    await setExtraNumberQuantity({
      stripe,
      subscription,
      price,
      quantity,
      // The charge lands NOW — the customer pays as they bring it back, never
      // a surprise on the next invoice.
      proration: "always_invoice",
      idempotencyKey: idempotencyKey(
        company.id,
        "held_number_reinstate",
        parsedKey.data,
      ),
    });
  } catch (error_) {
    const settled = await undoUnpaidReinstate(env, db, {
      stripe,
      subscriptionId: company.stripe_subscription_id,
      plan: company.plan,
      companyId: company.id,
      row,
      billed,
      quantity,
      cause: error_,
    });
    if (!settled) {
      const message = error_ instanceof Error ? error_.message : String(error_);
      if (/same price|duplicate/i.test(message)) {
        // A raced concurrent buy: the loser's item CREATE hits Stripe's
        // one-item-per-price rule. A clean conflict, not a 500 — a retry sees the
        // winner's quantity and updates instead.
        return errorResponse(
          c,
          "conflict",
          "Another change to your numbers is in flight. Try again in a moment.",
          { key: "apiRefusals.billingNumberChangeRetry" },
        );
      }
      throw error_;
    }
    // Stripe had the change after all — the error was on the way back, not on
    // the way in. This is also how two simultaneous presses settle: the loser's
    // item CREATE is refused because the winner's already exists, the re-read
    // shows the quantity the winner bought, and both numbers are back inside the
    // allowance that one unit pays for. Either way the customer is billed for
    // what they hold; saying anything else would send them to press again.
  }

  await recordAuditFromRequest(db, c, {
    companyId: company.id,
    action: "billing.number_reinstated",
    targetType: "phone_number",
    targetId: row.id,
    before: { status: "suspended", paid_extra_numbers: billed },
    after: { status: "active", paid_extra_numbers: allowance.capacity },
  });

  return c.json({
    // Pinned to what the claim actually did, not to having reached this line.
    reinstated: delivered,
    paid_extras: allowance.capacity,
    allowance: allowance.allowance,
    held: allowance.held,
  });
});

/**
 * The charge for a just-restored number did not come back clean. Decide what
 * the workspace is left holding.
 *
 * ASK STRIPE BEFORE UNDOING ANYTHING. A thrown error covers two different
 * worlds: the change was refused (nothing billed) and the change landed but the
 * response was lost (billed). Re-reading the subscription tells them apart, and
 * the difference matters more than anything else in this route — putting a
 * number back on hold that somebody was charged for is precisely the defect the
 * claim-first ordering exists to prevent.
 *
 * Returns TRUE when Stripe shows the quantity we asked for: the purchase
 * settled and the caller should treat the request as successful.
 *
 * Returns FALSE having put the workspace back where it started: the number
 * returns to the hold it was in a moment ago — with its original `suspended_at`,
 * so its clock is not restarted — and the paid capacity is lowered again so the
 * unbilled slot cannot be spent by a port or an enablement claim. That is an
 * undo of an unpaid change, not a release: nothing is handed back to a carrier,
 * no history is touched, and inbound keeps landing exactly as it did while the
 * number was held.
 *
 * When Stripe cannot be re-read at all we do NOT undo. The number stays with
 * the customer, PostHog gets an error, and the daily converge reports the unbilled
 * number until a human settles it — a bounded, visible cost we can eat, unlike
 * taking a working number away from somebody who paid for it.
 */
async function undoUnpaidReinstate(
  env: Env,
  db: SupabaseClient,
  args: {
    stripe: Stripe;
    subscriptionId: string;
    plan: PlanId;
    companyId: string;
    row: { id: string; suspended_at: string | null };
    billed: number;
    quantity: number;
    cause: unknown;
  },
): Promise<boolean> {
  void captureException(env, args.cause, { source: "api" });
  try {
    const fresh = await args.stripe.subscriptions.retrieve(args.subscriptionId);
    if (billedExtraQuantity(env, fresh, args.plan) >= args.quantity) return true;
  } catch (readError) {
    void captureException(env, readError, { source: "api" });
    void captureException(
      env,
      `reinstate ${args.row.id}: the extra-number charge failed and Stripe could not be re-read — the number is staying with the customer, unbilled, until somebody settles it`,
      { source: "api" },
    );
    return true;
  }

  // Stripe never took the change. Undo ours, in this order: the number goes
  // back on hold first, so there is never a window in which a working number
  // sits outside a shrunken allowance.
  try {
    const { error: holdError } = await db
      .from("phone_numbers")
      .update({
        status: "suspended",
        suspended_at: args.row.suspended_at ?? new Date().toISOString(),
      })
      .eq("id", args.row.id)
      .eq("company_id", args.companyId)
      // Only the row this request restored, and only if nothing else has moved
      // it since — a change-plan upgrade that reinstated it for real must not
      // be undone by our failed purchase.
      .eq("status", "active");
    if (holdError) throw new Error(holdError.message);

    await claimNumberAllowance(db, {
      companyId: args.companyId,
      included: PLAN_LIMITS[args.plan].numbers,
      // A LOWER back to what is actually billed. Lowers need no epoch — the
      // fence only guards raises.
      paidExtras: args.billed,
    });
  } catch (undoError) {
    // Never silent: an undo that fails leaves paid capacity nobody paid for.
    void captureException(env, undoError, { source: "api" });
    console.error(
      `reinstate ${args.row.id}: unpaid capacity could not be undone:`,
      errorLogText(undoError),
    );
  }
  return false;
}

/**
 * POST /v1/billing/modules (#12 plan builder) — turn a module on/off on an
 * existing subscription. Enabling adds the module's flat line item (prorated
 * now); disabling removes it AND clears any capability it gated (voice →
 * forward + missed-call text) so a switched-off module can never keep costing
 * us. Schedule-aware (#18): with a pending downgrade the change is written
 * into the schedule's phases instead of the raw items. Mirrored to
 * `company_modules`; the subscription webhook re-mirrors too. #277: a PAUSED
 * workspace cannot enable one — see the gate below — but may still disable.
 */
billingRoutes.post("/modules", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");

  const parsed = moduleBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Body must be { module, enabled }.",
      { key: "apiRefusals.billingInvalidModuleRequest" },
    );
  }
  const { module: requestedModule, enabled } = parsed.data;
  // #134 deploy skew: the retired Calling add-on — honest answer, no charge.
  if (requestedModule === "voice") {
    return errorResponse(
      c,
      "conflict",
      "Calling is included on every plan now. There's nothing to turn on or pay for. Reload the app to see the current plan.",
      { key: "apiRefusals.billingCallingIncluded" },
    );
  }

  const company = await fetchCompany(db, companyId);
  if (!company.stripe_subscription_id || company.plan === null) {
    return errorResponse(
      c,
      "conflict",
      "No subscription yet. Complete checkout first.",
      { key: "apiRefusals.billingAddOnsRequireSubscription" },
    );
  }
  // #44: a canceled (in-grace) or otherwise dead subscription cannot take
  // item changes — Stripe rejects writes against it, which used to surface as
  // an unhandled 500. Say what to do instead.
  if (!hasLiveSubscription(company.subscription_status)) {
    return errorResponse(
      c,
      "conflict",
      "Your subscription is canceled. Resubscribe to change add-ons.",
      { key: "apiRefusals.billingResubscribeForAddOns" },
    );
  }
  const price = modulePrice(env, requestedModule);
  // #41: refuse to sell what we can't deliver (regions_ca until multi-region
  // ships), and refuse a module with no provisioned price in this environment.
  if (!isSellableModule(requestedModule) || !price) {
    return errorResponse(
      c,
      "validation_failed",
      `The ${MODULE_CATALOG[requestedModule].label} add-on isn't available yet.`,
      { key: "apiRefusals.billingModuleUnavailable", vars: { module: MODULE_CATALOG[requestedModule].label } },
    );
  }
  /**
   * #277 — a paused workspace does not buy add-ons.
   *
   * NONE of the gates above can see a pause. It is a licensed-PRICE swap, so
   * `subscription_status` stays genuinely 'active' and `plan` stays genuinely
   * populated — both terms of the canceled gate survive it — while the
   * workspace cannot send and cannot dial. The enable path below charges
   * IMMEDIATELY (`always_invoice`), so without this line an owner is billed
   * today, in full, for a capability the pause has switched off, on top of the
   * holding fee they are already paying to be switched off.
   *
   * Refused rather than queued, for the reason `/change-plan` gives above: only
   * the customer can settle whether they mean "resume and add this now" or "add
   * it when I come back", and storing the second is an intention with nowhere
   * to see or cancel it.
   *
   * ONLY THE ENABLE DIRECTION, and that asymmetry is deliberate. A module's
   * line item keeps billing straight through a pause — the swap touches the
   * plan's licensed item and nothing else — so a disable is the customer
   * STOPPING a charge for something they cannot use. Refusing it would answer
   * "resume your plan, at full price, if you want to stop paying for this",
   * which is not a sentence we could defend.
   *
   * AFTER the availability check above, also deliberate. A module we cannot
   * sell here — unsellable, or a price this environment never provisioned — is
   * unbuyable whatever the plan is doing, so leading with the pause would send
   * somebody to resume (a plan month, in real money) to reach a 422.
   *
   * `conflict`, not the `workspace_paused` 402 the numbers and send paths use
   * for the same fact. That code exists so a surface ELSEWHERE in the app can
   * route somebody back to the one button that resumes the plan
   * (packages/shared/src/error-codes.ts); here that button is already on the same
   * screen, and this route's other state refusals are 409s whose sentence the
   * clients render beside the toggle. Matching them keeps the answer a sentence
   * rather than a status a settings screen has never seen from this route.
   */
  if (enabled && company.paused_at) {
    return errorResponse(
      c,
      "conflict",
      `Your plan is paused. Resume it first, then turn on ${MODULE_CATALOG[requestedModule].label}. ` +
        "That way you start paying for it on the day you can use it.",
      {
        key: "apiRefusals.billingResumeBeforeAddingModule",
        vars: {
          module: MODULE_CATALOG[requestedModule].label,
        },
      },
    );
  }

  const stripe = getStripe(env);
  const subscription = await stripe.subscriptions.retrieve(
    company.stripe_subscription_id,
  );
  const existingItem = subscription.items.data.find(
    (item) => item.price?.id === price,
  );
  // #18 OWNER DECISION: a pending-downgrade subscription schedule OWNS the
  // subscription's items. Mutating items directly on a schedule-managed
  // subscription is rejected by Stripe (500 to the customer), and even if it
  // landed, the schedule's pinned phase-2 item list would re-apply the OLD
  // module set at period end — re-billing a disabled module or dropping a
  // paid one while company_modules keeps it enabled. So when a schedule is
  // attached we rebuild every remaining phase's item list with the module
  // added/removed (same prices, same phase boundaries) and let Stripe prorate
  // the current-phase change onto an immediate invoice: the toggle takes
  // effect NOW and survives the plan change, instead of locking the customer
  // out of add-on management until period end.
  const scheduleId =
    typeof subscription.schedule === "string"
      ? subscription.schedule
      : subscription.schedule?.id;

  if (enabled) {
    if (scheduleId) {
      await applyPriceToSchedulePhases(stripe, scheduleId, price, true);
    } else if (!existingItem) {
      await stripe.subscriptionItems.create({
        subscription: subscription.id,
        price,
        proration_behavior: "always_invoice",
      });
    }
    const { error } = await db.from("company_modules").upsert(
      {
        company_id: companyId,
        module: requestedModule,
        enabled_at: new Date().toISOString(),
        disabled_at: null,
        // An explicit purchase — from here on the subscription is the truth
        // for this module (#17 reconcile may disable it when unpaid).
        grandfathered: false,
      },
      { onConflict: "company_id,module" },
    );
    if (error) throw new Error(`module enable failed: ${error.message}`);
    // #345: a module is a recurring charge somebody added.
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "billing.module_changed",
      targetType: "company",
      targetId: companyId,
      after: { module: requestedModule, enabled: true },
    });
    return c.json({ module: requestedModule, enabled: true });
  }

  // Disable: drop the line item, mark disabled, and clear the gated
  // capability. (#134: the voice metered item is plan furniture now — it
  // never rides a module toggle.)
  if (scheduleId) {
    await applyPriceToSchedulePhases(stripe, scheduleId, price, false);
  } else if (existingItem) {
    await stripe.subscriptionItems.del(existingItem.id, {
      proration_behavior: "always_invoice",
    });
  }
  const { error } = await db
    .from("company_modules")
    .update({ disabled_at: new Date().toISOString() })
    .eq("company_id", companyId)
    .eq("module", requestedModule)
    .is("disabled_at", null);
  if (error) throw new Error(`module disable failed: ${error.message}`);
  // #134: no voice arm — forwarding/MCTB are plan features now, never
  // cleared by a module toggle.
  // #345: and the disable direction, which is the one that removes a
  // capability somebody else may be relying on.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "billing.module_changed",
    targetType: "company",
    targetId: companyId,
    after: { module: requestedModule, enabled: false },
  });
  return c.json({ module: requestedModule, enabled: false });
});
