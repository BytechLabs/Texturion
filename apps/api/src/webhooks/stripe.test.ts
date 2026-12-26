/**
 * Stripe webhook suite (D13 dedicated suites: signature verification + the §9
 * subscription state machine). Real product code end to end — the Hono route,
 * constructEventAsync over the RAW body, supabase-js PostgREST, stripe-node
 * re-fetches — with only global fetch stubbed. Signatures are REAL: payloads
 * are signed with the stripe library itself and verified by the route.
 *
 * The telnyx contract functions (provisionCompanyNumber, ...) resolve to typed
 * test doubles via the vitest alias (see vitest.config.ts) because that track
 * lands in a parallel worktree.
 */
import { Hono } from "hono";
import { exceptionsCaptured, resetCaptures } from "../test/capture-mock";
import { Stripe } from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stripeWebhookRoute } from "./stripe";
import {
  heldNoticeNoRecipientsAlert,
  heldNoticeUnannouncedAlert,
} from "../billing/number-allowance";
import { POSTHOG_CAPTURE_URL } from "../analytics/posthog";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { sweepWebhookEvents } from "../messaging/crons";
import { endpoint, makeExecutionContext, makeHarness } from '../test/billing-support';
import type { Harness, StubEndpoint } from '../test/billing-support';
import { completeEnv, stubFetch } from "../test/support";
import { startPortSaga } from "../test/telnyx-doubles/porting";
import {
  closeOutDeadProvisioningBestEffort,
  provisionCompanyNumber,
  suspendCompanyNumbers,
} from "../test/telnyx-doubles/provisioning";
import { submitRegistration } from "../test/telnyx-doubles/registration";
import { resendAnswer, sentTogether } from "../test/resend-support";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const reported = () => exceptionsCaptured().map((entry) => entry.error);

const env = completeEnv();
const COMPANY_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
/** #421: the owner who must be told a cancellation started. */
const OWNER_ID = "1f2e3d4c-5b6a-4798-8a9b-0c1d2e3f4a5b";
const PERIOD_START = 1_750_000_000;
/** #327: Stripe's own subscription start — the retention cohort anchor. */
const SUBSCRIPTION_START = 1_740_000_000;
const PERIOD_END = 1_752_592_000;
const EVENT_CREATED = 1_750_001_000;

const app = new Hono<AppEnv>();
app.route("/webhooks/stripe", stripeWebhookRoute);

// The signing side of the wire: the same library Stripe's servers agree with.
const signer = new Stripe("sk_test_signer_only");
function sign(payload: string): string {
  return signer.webhooks.generateTestHeaderString({
    payload,
    secret: env.STRIPE_WEBHOOK_SECRET,
  });
}

let eventCounter = 0;
function eventOf(
  type: string,
  object: unknown,
  overrides: { id?: string; created?: number } = {},
): { id: string; type: string } & Record<string, unknown> {
  eventCounter += 1;
  return {
    id: overrides.id ?? `evt_${eventCounter}`,
    object: "event",
    api_version: "2026-06-24.dahlia",
    created: overrides.created ?? EVENT_CREATED,
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
    data: { object },
  };
}

function subscriptionFixture(
  overrides: {
    id?: string;
    status?: string;
    licensed?: string;
    metered?: string;
    cancelAtPeriodEnd?: boolean;
    modulePriceIds?: string[];
    canceledAt?: number | null;
    endedAt?: number | null;
    /** #327: Stripe's `start_date`; null models a payload without one. */
    startDate?: number | null;
    /** #134/D42: every subscription carries the per-plan voice METERED item
     *  (the default, matched to `licensed`); `null` models pre-D42 drift for
     *  the convergence test. */
    voiceMetered?: { id: string; priceId: string } | null;
    /** #277: the licensed item's unit_amount, which is what the pause mirror
     *  reads the holding fee from. Defaults to the Starter price. */
    licensedUnitAmount?: number;
  } = {},
) {
  const {
    id = "sub_1",
    status = "active",
    licensed = env.STRIPE_STARTER_PRICE_ID,
    metered = env.STRIPE_STARTER_OVERAGE_PRICE_ID,
    cancelAtPeriodEnd = false,
    modulePriceIds = [],
    canceledAt = null,
    endedAt = null,
    startDate = SUBSCRIPTION_START,
    licensedUnitAmount = 2900,
  } = overrides;
  const voiceMetered =
    overrides.voiceMetered === undefined
      ? {
          id: "si_voice_metered",
          priceId:
            licensed === env.STRIPE_PRO_PRICE_ID
              ? env.STRIPE_PRO_VOICE_OVERAGE_PRICE_ID!
              : env.STRIPE_STARTER_VOICE_OVERAGE_PRICE_ID!,
        }
      : overrides.voiceMetered;
  return {
    id,
    object: "subscription",
    status,
    cancel_at_period_end: cancelAtPeriodEnd,
    canceled_at: canceledAt,
    ended_at: endedAt,
    start_date: startDate,
    schedule: null,
    items: {
      object: "list",
      data: [
        {
          id: "si_licensed",
          object: "subscription_item",
          quantity: 1,
          current_period_start: PERIOD_START,
          current_period_end: PERIOD_END,
          price: {
            id: licensed,
            object: "price",
            unit_amount: licensedUnitAmount,
            recurring: { interval: "month" },
          },
        },
        {
          id: "si_metered",
          object: "subscription_item",
          current_period_start: PERIOD_START,
          current_period_end: PERIOD_END,
          price: {
            id: metered,
            object: "price",
            recurring: { interval: "month", meter: "mtr_1" },
          },
        },
        ...modulePriceIds.map((priceId, i) => ({
          id: `si_module_${i}`,
          object: "subscription_item",
          quantity: 1,
          current_period_start: PERIOD_START,
          current_period_end: PERIOD_END,
          price: { id: priceId, object: "price", recurring: { interval: "month" } },
        })),
        ...(voiceMetered
          ? [
              {
                id: voiceMetered.id,
                object: "subscription_item",
                current_period_start: PERIOD_START,
                current_period_end: PERIOD_END,
                price: {
                  id: voiceMetered.priceId,
                  object: "price",
                  recurring: { interval: "month", meter: "mtr_voice_1" },
                },
              },
            ]
          : []),
      ],
    },
  };
}

function checkoutSessionFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "cs_1",
    object: "checkout.session",
    mode: "subscription",
    payment_status: "paid",
    client_reference_id: COMPANY_ID,
    subscription: "sub_1",
    customer: "cus_1",
    ...overrides,
  };
}

function invoiceFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "in_1",
    object: "invoice",
    metadata: {},
    hosted_invoice_url: "https://invoice.stripe.test/i/in_1",
    parent: {
      type: "subscription_details",
      subscription_details: { subscription: "sub_1", metadata: {} },
    },
    ...overrides,
  };
}

/**
 * The §9 checkout activation claim (claim_checkout_activation) — the
 * double-charge fail-safe that replaced the unconditional activation PATCH.
 * Defaults to 'claimed' with no existing modules (the fresh-checkout path);
 * a test prepends its own stub to exercise 'duplicate'. Non-checkout webhook
 * tests never call the RPC, so this is inert for them.
 */
function activationRpc(
  opts: {
    outcome?: "claimed" | "noop" | "duplicate";
    existingSub?: string | null;
    modules?: unknown[];
  } = {},
): StubEndpoint {
  return endpoint("POST", /\/rest\/v1\/rpc\/claim_checkout_activation/, () => ({
    outcome: opts.outcome ?? "claimed",
    existing_subscription_id: opts.existingSub ?? null,
    modules: opts.modules ?? [],
  }));
}

/** webhook_events ledger: dedupes on event_id like the real PK does. */
function ledgerEndpoints(seen = new Set<string>()): StubEndpoint[] {
  return [
    activationRpc(),
    endpoint("POST", /\/rest\/v1\/webhook_events/, (call) => {
      const row = call.json() as { event_id: string };
      if (seen.has(row.event_id)) return [];
      seen.add(row.event_id);
      return [{ event_id: row.event_id }];
    }),
    endpoint("GET", /\/rest\/v1\/webhook_events/, () => [{ attempts: 0 }]),
    endpoint("PATCH", /\/rest\/v1\/webhook_events/, () => new Response(null, { status: 204 })),
    // PORTING.md §4: the paid-checkout handler queries port_requests for any
    // pending port to drive (startPendingPorts). No pending ports in the
    // billing suites — the port saga has its own dedicated suite.
    endpoint("GET", /\/rest\/v1\/port_requests/, () => []),
    // #52 default: one-shot email claims succeed (fresh ledger). Tests that
    // need a conflict register their own endpoint BEFORE this one.
    endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => [call.json()]),
    // #110/#523: the raise fence, read BEFORE the subscription snapshot it
    // fences. Matched on the SELECT LIST rather than on the table, so it cannot
    // shadow a test's own `GET companies` stub.
    endpoint("GET", /\/rest\/v1\/companies\?select=paid_capacity_epoch/, () => [
      { paid_capacity_epoch: 0 },
    ]),
    // #523: the allowance claim that replaced the unfiltered un-suspend. The
    // ambient answer is what every checkout test written before #523 assumed —
    // the plan covers everything this workspace holds, so nothing comes back
    // held. A test that exercises the hold prepends its own stub.
    endpoint("POST", /\/rest\/v1\/rpc\/claim_number_allowance/, () => ({
      applied: true,
      plan_known: true,
      allowance: 1,
      capacity: 0,
      capacity_fenced: false,
      restored: [],
      held: [],
    })),
    endpoint("POST", /\/rest\/v1\/rpc\/api_reanchor_cancellation/, () => true),
    // #134/D42: every LIVE-subscription mirror pass voice-binds the
    // workspace's numbers (enableVoiceForCompany). No active numbers in the
    // billing suites — a quiet no-op.
    endpoint("GET", /\/rest\/v1\/phone_numbers/, () => []),
  ];
}

function recipientEndpoints(profiles: { user_id: string; locale: string }[] = []): StubEndpoint[] {
  return [
    endpoint("GET", /\/rest\/v1\/company_members/, () => [
      { user_id: "11111111-1111-4111-8111-111111111111" },
      { user_id: "22222222-2222-4222-8222-222222222222" },
    ]),
    endpoint("GET", /\/rest\/v1\/profiles/, () => profiles),
    endpoint("GET", /\/auth\/v1\/admin\/users\/1{4}/, () => ({
      id: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
    })),
    endpoint("GET", /\/auth\/v1\/admin\/users\/2{4}/, () => ({
      id: "22222222-2222-4222-8222-222222222222",
      email: "admin@example.com",
    })),
    endpoint("POST", /api\.resend\.com\/emails/, (call) => resendAnswer(call.json())),
    // #252: the grace warning now reaches the phone too, because losing a
    // business number is too consequential to depend on email alone. Nobody is
    // subscribed in the billing suites, so it is a quiet no-op — the push has
    // its own assertions in grace.test.ts.
    endpoint("GET", /\/rest\/v1\/push_subscriptions/, () => []),
  ];
}

async function deliver(
  event: object,
  harness: Harness,
  options: { body?: string; header?: string | null; env?: Env } = {},
): Promise<Response> {
  const payload = options.body ?? JSON.stringify(event);
  const header =
    options.header === undefined ? sign(JSON.stringify(event)) : options.header;
  stubFetch(harness.route);
  const { ctx, drain } = makeExecutionContext();
  const response = await app.request(
    "/webhooks/stripe",
    {
      method: "POST",
      body: payload,
      headers: header === null ? {} : { "stripe-signature": header },
    },
    options.env ?? env,
    ctx,
  );
  await drain();
  return response;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetCaptures();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signature verification (real signed payloads)", () => {
  const event = () => eventOf("customer.subscription.updated", subscriptionFixture());

  it("accepts a correctly signed payload and writes the ledger", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
    ]);
    const response = await deliver(event(), harness);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });
    expect(harness.callsTo("POST", /webhook_events/)).toHaveLength(1);
  });

  it("rejects a missing signature header with 400 and touches nothing", async () => {
    const harness = makeHarness([]);
    const response = await deliver(event(), harness, { header: null });
    expect(response.status).toBe(400);
    expect(harness.calls).toHaveLength(0);
  });

  it("rejects a signature minted with the wrong secret", async () => {
    const harness = makeHarness([]);
    const payload = JSON.stringify(event());
    const forged = new Stripe("sk_test_x").webhooks.generateTestHeaderString({
      payload,
      secret: "whsec_someone_elses_secret",
    });
    const response = await deliver(event(), harness, { header: forged });
    expect(response.status).toBe(400);
    expect(harness.calls).toHaveLength(0);
  });

  it("rejects a tampered body (signature was for the original)", async () => {
    const harness = makeHarness([]);
    const original = event();
    const tampered = JSON.stringify({
      ...original,
      data: { object: subscriptionFixture({ status: "canceled" }) },
    });
    // Header signs the ORIGINAL payload; body arrives modified.
    const response = await deliver(original, harness, { body: tampered });
    expect(response.status).toBe(400);
    expect(harness.calls).toHaveLength(0);
  });
});

describe("replay: the webhook_events ledger makes redelivery a no-op", () => {
  it("processes a duplicated event id exactly once", async () => {
    const seen = new Set<string>();
    const buildHarness = () =>
      makeHarness([
        ...ledgerEndpoints(seen),
        endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
          subscriptionFixture(),
        ),
        endpoint(
          "GET",
          /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
          () => ({ object: "list", data: [] }),
        ),
        endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
        endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
      ]);
    const event = eventOf("checkout.session.completed", checkoutSessionFixture(), {
      id: "evt_replayed",
    });

    // Each delivery gets a fresh harness; the shared `seen` set plays the PK.
    const firstHarness = buildHarness();
    const responseA = await deliver(event, firstHarness);
    expect(responseA.status).toBe(200);
    await expect(responseA.json()).resolves.toEqual({ received: true });

    const secondHarness = buildHarness();
    const responseB = await deliver(event, secondHarness);
    expect(responseB.status).toBe(200);
    await expect(responseB.json()).resolves.toEqual({ received: true, duplicate: true });

    // First delivery: ledger write + full processing (one activation claim).
    expect(
      firstHarness.callsTo("POST", /rpc\/claim_checkout_activation/),
    ).toHaveLength(1);
    expect(firstHarness.callsTo("GET", /subscriptions/)).toHaveLength(1);
    // Replay: the ONLY PostgREST traffic is the conflicting ledger insert.
    expect(secondHarness.callsTo("POST", /webhook_events/)).toHaveLength(1);
    expect(
      secondHarness.callsTo("POST", /rpc\/claim_checkout_activation/),
    ).toHaveLength(0);
    expect(secondHarness.callsTo("GET", /subscriptions/)).toHaveLength(0);
    expect(provisionCompanyNumber).toHaveBeenCalledOnce();
    expect(submitRegistration).toHaveBeenCalledOnce();
  });
});

describe("§9 event → state table", () => {
  it("checkout.session.completed (paid): activate, stamp ids + fee, un-suspend, provision, submit registration", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({
          object: "list",
          data: [
            { id: "li_1", price: { id: env.STRIPE_STARTER_PRICE_ID } },
            { id: "li_2", price: { id: env.STRIPE_US_FEE_PRICE_ID } },
          ],
        }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
    ]);
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    expect(response.status).toBe(200);

    // Re-fetch-from-Stripe guard: the subscription was retrieved.
    expect(harness.callsTo("GET", /subscriptions\/sub_1/)).toHaveLength(1);

    // §9 double-charge fail-safe: activation is an ATOMIC claim (one live
    // subscription per company), not the old unconditional PATCH.
    const claims = harness.callsTo("POST", /rpc\/claim_checkout_activation/);
    expect(claims).toHaveLength(1);
    expect(claims[0].json()).toEqual({
      p_company_id: COMPANY_ID,
      p_customer_id: "cus_1",
      p_subscription_id: "sub_1",
      p_status: "active",
      p_plan: "starter",
      p_period_start: new Date(PERIOD_START * 1000).toISOString(),
      p_period_end: new Date(PERIOD_END * 1000).toISOString(),
      p_cancel_at_period_end: false,
    });

    // The ONLY companies PATCH now is the fee stamp (the claim owns activation).
    const companyPatches = harness.callsTo("PATCH", /companies/);
    expect(companyPatches).toHaveLength(1);
    // Fee stamp: gated on registration_fee_paid_at IS NULL (once ever, §2).
    const [feeStamp] = companyPatches;
    expect(feeStamp.url.searchParams.get("registration_fee_paid_at")).toBe("is.null");
    expect(feeStamp.json()).toEqual({
      registration_fee_paid_at: expect.any(String),
    });

    // Resubscribe-within-grace: suspended numbers come back — through the
    // allowance claim, bounded by the plan that was just paid for.
    //
    // #523 REPLACED A CEILING HERE. This used to assert the exact PATCH the
    // handler sent: `status=eq.suspended` with `{status: 'active', suspended_at:
    // null}` and no other term. That is what an unfiltered un-suspend looks
    // like, and pinning it made the assertion a ceiling rather than a check —
    // it would have failed the moment the un-suspend became plan-aware, and its
    // failure would have been the correct behaviour arriving. What is pinned now
    // is the DECISION (which plan, how much capacity, which fence), because that
    // is the thing a regression would get wrong.
    expect(harness.callsTo("PATCH", /phone_numbers/)).toHaveLength(0);
    const allowanceClaims = harness.callsTo(
      "POST",
      /rpc\/claim_number_allowance/,
    );
    expect(allowanceClaims).toHaveLength(1);
    expect(allowanceClaims[0].json()).toEqual({
      p_company_id: COMPANY_ID,
      // PLAN_LIMITS.starter.numbers — the session bought Starter.
      p_included: 1,
      // A fresh checkout session carries no extra-number line, so the capacity a
      // DEAD subscription left behind is cleared rather than inherited.
      p_paid_extras: 0,
      p_expected_epoch: 0,
      // Nobody named a number here: a resubscribe settles the WHOLE workspace,
      // oldest-first. Naming one is the paid reinstate's business.
      p_prefer_id: null,
    });

    expect(provisionCompanyNumber).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_1",
    });
    // §4.1 step 5c / §9: the paid checkout submits the 10DLC registration
    // (R1, or the §4.4 post-grace campaign reactivation) — never manual.
    expect(submitRegistration).toHaveBeenCalledExactlyOnceWith(env, COMPANY_ID);
  });

  it("#523 the win-back onto a SMALLER plan: what the plan covers comes back, the rest is HELD, and the owner is told once", async () => {
    // The issue, end to end. A Pro workspace holding two numbers cancelled, sat
    // in the grace window, and pressed "Come back on Starter". Starter includes
    // one, and the session bought no extras, so the second number stays
    // suspended — never released — and the owner gets an email and a push
    // saying which one and how to get it back.
    const held = {
      id: "b1f1f6a1-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
      number_e164: "+14155550102",
      suspended_at: "2026-07-30T00:00:00.000Z",
    };
    const harness = makeHarness([
      // Prepended so it wins the ambient nothing-held default.
      endpoint("POST", /\/rest\/v1\/rpc\/claim_number_allowance/, () => ({
        applied: true,
        plan_known: true,
        allowance: 1,
        capacity: 0,
        capacity_fenced: false,
        restored: [{ id: "a0e0e5a0-1b2c-4d5e-8f9a-0b1c2d3e4f5a", number_e164: "+14155550101" }],
        held: [held],
      })),
      endpoint("GET", /\/rest\/v1\/companies\?select=name/, () => [
        { name: "523 Roofing" },
      ]),
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    expect(response.status).toBe(200);

    // NOTHING was released. The only write to phone_numbers is the claim's, and
    // the claim never releases — that is the property the whole answer rests on.
    expect(harness.callsTo("DELETE", /phone_numbers/)).toHaveLength(0);
    expect(harness.callsTo("PATCH", /phone_numbers/)).toHaveLength(0);

    // One email, claimed against the CHECKOUT SESSION so the webhook, the
    // confirm-checkout poller and a sweeper replay cannot tell them three times.
    const claims = harness.callsTo("POST", /email_ledger/);
    expect(claims).toHaveLength(1);
    expect(claims[0].json()).toMatchObject({
      company_id: COMPANY_ID,
      email_key: "numbers_held:cs_1",
    });

    const emails = harness.callsTo("POST", /api\.resend\.com\/emails/);
    expect(emails).toHaveLength(1);
    const email = sentTogether(emails[0].json() as { to: string[]; subject: string; text: string });
    expect(email.subject).toBe("One of your numbers is on hold");
    // It names the number, says the plan's figure, and never says "released" —
    // because nothing was.
    expect(email.text).toContain("+14155550102");
    expect(email.text).toContain("Your plan covers 1 number");
    expect(email.text).not.toMatch(/released|given up to|gone/i);
    // And it names both ways back on Starter.
    expect(email.text).toContain("Move to Pro");
    expect(email.text).toContain("paid extra number");
  });

  it("retries a failed held-number email after checkout provisions the number", async () => {
    const event = eventOf("checkout.session.completed", checkoutSessionFixture());
    let resendAvailable = false;
    const held = {
      id: "b1f1f6a1-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
      number_e164: "+14155550102",
      suspended_at: "2026-07-30T00:00:00.000Z",
    };
    const harness = makeHarness([
      endpoint("POST", /\/rest\/v1\/rpc\/claim_number_allowance/, () => ({
        applied: true,
        plan_known: true,
        allowance: 1,
        capacity: 0,
        capacity_fenced: false,
        restored: [],
        held: [held],
      })),
      endpoint("GET", /\/rest\/v1\/companies\?select=name/, () => [
        { name: "523 Roofing" },
      ]),
      endpoint(
        "POST",
        /api\.resend\.com\/emails/,
        (call) => resendAvailable
          ? resendAnswer(call.json())
          : new Response("service unavailable", { status: 503 }),
      ),
      endpoint("DELETE", /\/rest\/v1\/email_ledger/, () => []),
      endpoint("GET", /\/rest\/v1\/webhook_events\?select=provider/, () => [{
        provider: "stripe",
        event_id: event.id,
        event_type: event.type,
        payload: event,
        attempts: 1,
      }]),
      endpoint("PATCH", /\/rest\/v1\/webhook_events.*select=event_id/, () => [
        { event_id: event.id },
      ]),
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    const response = await deliver(event, harness);
    expect(response.status).toBe(200);

    expect(provisionCompanyNumber).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_1",
    });
    expect(submitRegistration).toHaveBeenCalledExactlyOnceWith(env, COMPANY_ID);
    expect(harness.callsTo("PATCH", /webhook_events/).map((call) => call.json())).toEqual([
      {
        attempts: 1,
        claimed_at: null,
        next_attempt_at: expect.any(String),
        abandoned_at: null,
        last_error: expect.any(String),
      },
    ]);
    const released = harness.callsTo("DELETE", /email_ledger/);
    expect(released).toHaveLength(1);
    expect(released[0].url.searchParams.get("email_key")).toBe("eq.numbers_held:cs_1");

    resendAvailable = true;
    await sweepWebhookEvents(env);

    expect(harness.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(2);
    expect(harness.callsTo("DELETE", /email_ledger/)).toHaveLength(1);
    expect(harness.callsTo("PATCH", /webhook_events/).at(-1)?.json()).toEqual({
      processed_at: expect.any(String),
      claimed_at: null,
      next_attempt_at: null,
    });
  });

  it("#526 the ghost rows are closed out while the workspace is still cancelled — BEFORE the activation claim", async () => {
    // The last window neither the cancellation webhook nor the daily grace job
    // can reach: a saga that recorded its failure a second after cancellation,
    // on a workspace that came back before the next daily pass. Everything
    // downstream here counts rows — the allowance claim settles the hold
    // against every row that is not released, and provisionCompanyNumber skips
    // the buy entirely when it finds a row under a foreign provisioning key —
    // so a ghost standing at this moment can cost a returning customer their
    // number outright.
    //
    // And the ORDER is the property, not just the call. The close-out is
    // refused for a live workspace by design; the activation claim on the very
    // next line is what makes this one live. One line later and it is a no-op.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    let activationsWhenClosedOut = -1;
    closeOutDeadProvisioningBestEffort.mockImplementationOnce(async () => {
      activationsWhenClosedOut = harness.callsTo(
        "POST",
        /rpc\/claim_checkout_activation/,
      ).length;
    });

    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    expect(response.status).toBe(200);
    expect(closeOutDeadProvisioningBestEffort).toHaveBeenCalledWith(
      expect.anything(),
      COMPANY_ID,
      expect.stringContaining("cs_1"),
    );
    expect(activationsWhenClosedOut).toBe(0);
    expect(harness.callsTo("POST", /rpc\/claim_checkout_activation/)).toHaveLength(1);
  });

  it("#526 a hold nobody could be told about is on the record, by name", async () => {
    const held = {
      id: "b1f1f6a1-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
      number_e164: "+14155550102",
      suspended_at: "2026-07-30T00:00:00.000Z",
    };
    const harness = makeHarness([
      endpoint("POST", /\/rest\/v1\/rpc\/claim_number_allowance/, () => ({
        applied: true,
        plan_known: true,
        allowance: 1,
        capacity: 0,
        capacity_fenced: false,
        restored: [],
        held: [held],
      })),
      endpoint("GET", /\/rest\/v1\/companies\?select=name/, () => [
        { name: "523 Roofing" },
      ]),
      endpoint(
        "POST",
        /api\.resend\.com\/emails/,
        () => new Response("service unavailable", { status: 503 }),
      ),
      endpoint("DELETE", /\/rest\/v1\/email_ledger/, () => []),
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    // The shipped sentence, not one typed in here: a differently-worded
    // replacement is a different alert, and this test would not notice.
    expect(reported()).toContain(
      heldNoticeUnannouncedAlert({
        companyId: COMPANY_ID,
        sessionId: "cs_1",
        held: 1,
      }),
    );
    // And the cause itself, so the sentence is not the only thing an operator has.
    expect(reported().some((error) => error instanceof Error)).toBe(true);
  });

  it("#526 a workspace with no billing email is on the record too — that branch throws nothing", async () => {
    // The silent one. `billingRecipients` comes back empty, so there is no send
    // to fail, no error to catch, and the test above would never fire: the
    // handler runs to completion having emailed nobody about a number that has
    // stopped sending.
    const held = {
      id: "b1f1f6a1-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
      number_e164: "+14155550102",
      suspended_at: "2026-07-30T00:00:00.000Z",
    };
    const harness = makeHarness([
      endpoint("POST", /\/rest\/v1\/rpc\/claim_number_allowance/, () => ({
        applied: true,
        plan_known: true,
        allowance: 1,
        capacity: 0,
        capacity_fenced: false,
        restored: [],
        held: [held],
      })),
      endpoint("GET", /\/rest\/v1\/companies\?select=name/, () => [
        { name: "523 Roofing" },
      ]),
      // Nobody on this workspace has an email address we can reach.
      endpoint("GET", /\/rest\/v1\/company_members/, () => []),
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    expect(response.status).toBe(200);
    expect(harness.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(0);
    expect(reported()).toContain(heldNoticeNoRecipientsAlert({ companyId: COMPANY_ID, held: 1 }));
  });

  it("#523 an ordinary first checkout is told nothing: no hold, no email", async () => {
    // The ambient claim answers "nothing held", which is every signup. The
    // notice must be a consequence of the hold, not of the resubscribe — a new
    // customer being emailed about numbers on hold would be nonsense.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      ...recipientEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
    ]);
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    expect(response.status).toBe(200);
    expect(harness.callsTo("POST", /email_ledger/)).toHaveLength(0);
    expect(harness.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(0);
  });

  it("checkout.session.completed (DUPLICATE): cancels the orphan subscription and does NOT provision", async () => {
    // §9 double-charge fail-safe: a raced second checkout completes while a live
    // subscription already owns the company. The claim returns 'duplicate' → the
    // handler cancels THIS subscription (so it never bills) and skips provisioning.
    const harness = makeHarness([
      // Prepended so it wins the shared 'claimed' default.
      activationRpc({ outcome: "duplicate", existingSub: "sub_old" }),
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint("DELETE", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "canceled" }),
      ),
    ]);
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    expect(response.status).toBe(200);

    // The duplicate subscription was cancelled…
    expect(harness.callsTo("DELETE", /subscriptions\/sub_1/)).toHaveLength(1);
    // …and NOTHING was provisioned or activated for it (no orphan number/fee).
    expect(provisionCompanyNumber).not.toHaveBeenCalled();
    expect(submitRegistration).not.toHaveBeenCalled();
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
    expect(harness.callsTo("GET", /checkout\/sessions\/cs_1\/line_items/)).toHaveLength(0);
  });

  it("checkout.session.completed enables the purchased plan-builder modules (#12)", async () => {
    const moduleUpserts: unknown[] = [];
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          // #121/#134: the extra_storage AND voice prices no longer map to a
          // module — a stale line item carrying either must enable NOTHING
          // (the daily reconcile's retired-price sweep strips them
          // separately, with credit).
          modulePriceIds: [
            env.STRIPE_MODULE_EXTRA_STORAGE_PRICE_ID!,
            env.STRIPE_MODULE_VOICE_PRICE_ID!,
            env.STRIPE_MODULE_REGIONS_CA_PRICE_ID!,
          ],
        }),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
      endpoint("POST", /\/rest\/v1\/company_modules/, (call) => {
        moduleUpserts.push(call.json());
        return [];
      }),
    ]);

    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    expect(response.status).toBe(200);

    // One upsert carrying the ONE live purchased module, enabled
    // (disabled_at null) — the retired extra_storage/voice prices enabled
    // nothing (#134: calling is included, not a module).
    expect(moduleUpserts).toHaveLength(1);
    const rows = moduleUpserts[0] as {
      company_id: string;
      module: string;
      disabled_at: string | null;
    }[];
    expect(rows.map((r) => r.module)).toEqual(["regions_ca"]);
    expect(rows.every((r) => r.company_id === COMPANY_ID)).toBe(true);
    expect(rows.every((r) => r.disabled_at === null)).toBe(true);
  });

  it("checkout.session.completed fires the checkout_completed PostHog event (§12 step 18)", async () => {
    const buildHarness = () =>
      makeHarness([
        ...ledgerEndpoints(),
        endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
          subscriptionFixture(),
        ),
        endpoint(
          "GET",
          /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
          () => ({
            object: "list",
            data: [{ id: "li_1", price: { id: env.STRIPE_STARTER_PRICE_ID } }],
          }),
        ),
        endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
        endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
        endpoint("POST", /us\.i\.posthog\.com\/capture/, () => ({ status: 1 })),
      ]);

    // Key set → one capture, distinct_id = company_id, plan as safe metadata.
    const withKey = buildHarness();
    const response = await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture({ recovered_from: "cs_expired" })),
      withKey,
      { env: { ...env, POSTHOG_API_KEY: "phc_test_key" } },
    );
    expect(response.status).toBe(200);
    const captures = withKey.callsTo("POST", /posthog/);
    expect(captures).toHaveLength(1);
    expect(captures[0].url.href).toBe(POSTHOG_CAPTURE_URL);
    expect(captures[0].json()).toEqual({
      api_key: "phc_test_key",
      event: "checkout_completed",
      distinct_id: COMPANY_ID,
      properties: { plan: "starter", recovered: true, environment: "local" },
    });

    // Key unset (every other suite's env) → zero PostHog traffic.
    const withoutKey = buildHarness();
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      withoutKey,
    );
    expect(withoutKey.callsTo("POST", /posthog/)).toHaveLength(0);
    expect(
      withoutKey.callsTo("POST", /rpc\/claim_checkout_activation/),
    ).toHaveLength(1);
  });

  it("checkout.session.completed without the fee line does not stamp the fee", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({
          object: "list",
          data: [{ id: "li_1", price: { id: env.STRIPE_STARTER_PRICE_ID } }],
        }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );
    // No fee line → no fee stamp; activation is the claim RPC, not a PATCH.
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
    expect(harness.callsTo("POST", /rpc\/claim_checkout_activation/)).toHaveLength(1);
  });

  it("checkout.session.completed guard: payment_status != 'paid' is a pure no-op", async () => {
    const harness = makeHarness([...ledgerEndpoints()]);
    const response = await deliver(
      eventOf(
        "checkout.session.completed",
        checkoutSessionFixture({ payment_status: "unpaid" }),
      ),
      harness,
    );
    expect(response.status).toBe(200);
    expect(harness.callsTo("GET", /api\.stripe\.com/)).toHaveLength(0);
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
    expect(provisionCompanyNumber).not.toHaveBeenCalled();
    expect(submitRegistration).not.toHaveBeenCalled();
    // ...but the ledger row was still stamped processed.
    expect(harness.callsTo("PATCH", /webhook_events/)).toHaveLength(1);
  });

  it("checkout.session.completed (no_payment_required / 100%-off coupon): provisions like paid", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({
          object: "list",
          data: [{ id: "li_1", price: { id: env.STRIPE_STARTER_PRICE_ID } }],
        }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
    ]);
    const response = await deliver(
      eventOf(
        "checkout.session.completed",
        checkoutSessionFixture({ payment_status: "no_payment_required" }),
      ),
      harness,
    );
    expect(response.status).toBe(200);
    // NOT a no-op: a comp'd $0 company activates + provisions exactly like paid.
    expect(harness.callsTo("GET", /subscriptions\/sub_1/)).toHaveLength(1);
    expect(
      harness.callsTo("POST", /rpc\/claim_checkout_activation/)[0].json(),
    ).toMatchObject({ p_status: "active" });
    expect(provisionCompanyNumber).toHaveBeenCalled();
  });

  it.each(["customer.subscription.created", "customer.subscription.updated"])(
    "%s mirrors the RE-FETCHED status, not the event payload's",
    async (type) => {
      // The event claims 'active'; Stripe's API — the truth — says 'past_due'.
      const harness = makeHarness([
        ...ledgerEndpoints(),
        endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
          subscriptionFixture({ status: "past_due" }),
        ),
        endpoint("PATCH", /\/rest\/v1\/companies/, () => [
          { id: COMPANY_ID, name: "Acme Plumbing" },
        ]),
      ]);
      await deliver(
        eventOf(type, subscriptionFixture({ status: "active" })),
        harness,
      );

      expect(harness.callsTo("GET", /subscriptions\/sub_1/)).toHaveLength(1);
      // #327 added a SECOND companies PATCH — the cohort anchor — so the mirror
      // is selected by what it writes rather than by being the only one.
      const patches = harness
        .callsTo("PATCH", /companies/)
        .filter((call) => "subscription_status" in (call.json() as object));
      expect(patches).toHaveLength(1);
      expect(patches[0].url.searchParams.get("stripe_subscription_id")).toBe(
        "eq.sub_1",
      );
      expect(patches[0].json()).toEqual({
        subscription_status: "past_due",
        plan: "starter",
        current_period_start: new Date(PERIOD_START * 1000).toISOString(),
        current_period_end: new Date(PERIOD_END * 1000).toISOString(),
        cancel_at_period_end: false,
      });
    },
  );

  it("#722: reports Stripe's own move once, as a state_transition", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "past_due" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [{ id: COMPANY_ID, name: "Acme Plumbing" }]),
      endpoint("POST", /us\.i\.posthog\.com\/capture/, () => ({ status: 1 })),
    ]);
    const event = eventOf("customer.subscription.updated", subscriptionFixture({ status: "past_due" }));
    (event.data as Record<string, unknown>).previous_attributes = { status: "active" };
    await deliver(event, harness, { env: { ...env, POSTHOG_API_KEY: "phc_test_key" } });

    const moves = harness
      .callsTo("POST", /posthog/)
      .map((call) => call.json() as { event: string; properties: Record<string, unknown> })
      .filter((body) => body.event === "state_transition");
    expect(moves).toHaveLength(1);
    expect(moves[0].properties).toMatchObject({
      machine: "subscription",
      from: "active",
      to: "past_due",
      cause: "stripe",
      expected: true,
    });
  });

  // #327 — D12's week-4 retention target needs a cohort anchor, and no column
  // held one: created_at is signup rather than payment, current_period_start
  // advances monthly, and the funnel events live in PostHog where they cannot
  // be joined against subscription dates in SQL.
  it("stamps the retention cohort anchor from Stripe's own start_date", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture({ status: "active" })),
      harness,
    );

    const anchors = harness
      .callsTo("PATCH", /companies/)
      .filter((call) => "subscription_started_at" in (call.json() as object));
    expect(anchors).toHaveLength(1);
    // From Stripe's start_date, NOT from now(): this webhook is replayed by
    // Stripe and by the daily reconcile, and a wall-clock stamp would move the
    // workspace into whichever cohort the last replay happened to land in.
    expect(anchors[0].json()).toEqual({
      subscription_started_at: new Date(SUBSCRIPTION_START * 1000).toISOString(),
    });
    // Guarded on null, so the anchor is stamped once and never moved.
    expect(anchors[0].url.searchParams.get("subscription_started_at")).toBe("is.null");
  });

  it("does not stamp an anchor for a subscription that is not live", async () => {
    // A cohort is "paying signups".  mirrors to itself and is NOT
    // live, so this exercises the hasLiveSubscription guard rather than the
    // earlier unmappable-status return — stamping here would put a workspace
    // that never paid into a retention denominator. past_due and unpaid ARE
    // live and do get an anchor, correctly: they paid once and are now late.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "incomplete" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    expect(
      harness
        .callsTo("PATCH", /companies/)
        .filter((call) => "subscription_started_at" in (call.json() as object)),
    ).toHaveLength(0);
  });

  it("skips the anchor when Stripe sends no start_date rather than inventing one", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active", startDate: null }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    expect(
      harness
        .callsTo("PATCH", /companies/)
        .filter((call) => "subscription_started_at" in (call.json() as object)),
    ).toHaveLength(0);
  });

  it("customer.subscription.updated mirrors a pending period-end cancellation (SPEC §9 cancel_at_period_end display)", async () => {
    // Portal cancellation: Stripe keeps status 'active' but flags
    // cancel_at_period_end — the mirror must carry the flag (re-fetched
    // truth) so /settings/billing can announce "your plan ends on {date}".
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active", cancelAtPeriodEnd: true }),
      ),
      // #421: the pre-read that decides whether this is the MOMENT of
      // cancellation or a restatement of one. Returning a row that is not yet
      // cancelling makes this the moment, which is what this test is about.
      endpoint("GET", /\/rest\/v1\/companies/, () => [
        { cancel_at_period_end: false },
      ]),
      // #252: being the MOMENT means the notice fires, and the notice now
      // pushes as well as emails — which reads the owner/admin audience.
      // Scoped to this test rather than to ledgerEndpoints(), because that
      // list is spread FIRST and a company_members stub in it shadows the
      // real member fixture five other tests depend on (first match wins).
      endpoint("GET", /\/rest\/v1\/company_members/, () => []),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing", owner_user_id: OWNER_ID },
      ]),
      // The owner notice: an audit row and one email. Both best-effort, and
      // both stubbed here so the mirror assertions below are about the mirror.
      endpoint("POST", /\/rest\/v1\/audit_log/, () => []),
      endpoint("GET", /\/auth\/v1\/admin\/users\//, () => ({
        id: OWNER_ID,
        email: "owner@acme.test",
      })),
      endpoint("POST", /api\.resend\.com\/emails/, (call) => resendAnswer(call.json())),
    ]);
    await deliver(
      // The event body still claims no pending cancellation; the re-fetch wins.
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );
    // #327: the cohort-anchor PATCH is a second write to the same table, so
    // the mirror is selected by what it writes.
    const patches = harness
      .callsTo("PATCH", /companies/)
      .filter((call) => "subscription_status" in (call.json() as object));
    expect(patches).toHaveLength(1);
    expect(patches[0].json()).toEqual({
      subscription_status: "active",
      plan: "starter",
      current_period_start: new Date(PERIOD_START * 1000).toISOString(),
      current_period_end: new Date(PERIOD_END * 1000).toISOString(),
      cancel_at_period_end: true,
    });
  });

  it("says nothing about a plan that is ending because its workspace was closed", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active", cancelAtPeriodEnd: true }),
      ),
      endpoint("GET", /\/rest\/v1\/companies/, () => [{ cancel_at_period_end: false }]),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Acme Plumbing",
          owner_user_id: OWNER_ID,
          deleted_at: "2026-07-26T00:00:00+00:00",
        },
      ]),
    ]);

    await deliver(eventOf("customer.subscription.updated", subscriptionFixture()), harness);

    expect(harness.callsTo("PATCH", /companies/)).not.toHaveLength(0);
    expect(harness.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(0);
    expect(harness.callsTo("POST", /audit_log/)).toHaveLength(0);
  });

  it("customer.subscription.updated syncs a plan change (upgrade rollover)", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          licensed: env.STRIPE_PRO_PRICE_ID,
          metered: env.STRIPE_PRO_OVERAGE_PRICE_ID,
        }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );
    expect(harness.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      plan: "pro",
      subscription_status: "active",
    });
  });

  it("customer.subscription.deleted: canceled + suspend + day-1 notice through the ledger", async () => {
    const serviceEndedAt = Math.floor(Date.now() / 1000);
    const requestedAt = serviceEndedAt - 29 * 24 * 60 * 60;
    const graceInserts: unknown[] = [];
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
      endpoint("POST", /\/rest\/v1\/grace_notices/, (call) => {
        graceInserts.push(call.json());
        return [{ company_id: COMPANY_ID }];
      }),
      ...recipientEndpoints(),
    ]);
    await deliver(
      eventOf(
        "customer.subscription.deleted",
        subscriptionFixture({
          canceledAt: requestedAt,
          endedAt: serviceEndedAt,
        }),
        {
          created: serviceEndedAt,
        },
      ),
      harness,
    );

    const canceledAt = new Date(serviceEndedAt * 1000).toISOString();
    const patches = harness.callsTo("PATCH", /companies/);
    expect(patches).toHaveLength(2);
    expect(patches[0].json()).toEqual({
      subscription_status: "canceled",
      cancel_at_period_end: false,
    });
    // canceled_at is CLAIMED first-writer-wins (guarded on IS NULL) so a late
    // redelivery after the reconcile backstop converges on ONE ledger key.
    expect(patches[1].url.searchParams.get("canceled_at")).toBe("is.null");
    expect(patches[1].json()).toEqual({ canceled_at: canceledAt });
    expect(suspendCompanyNumbers).toHaveBeenCalledExactlyOnceWith(env, COMPANY_ID);
    // Ledger row FIRST, keyed to the same canceled_at the company row got.
    expect(graceInserts).toEqual([
      { company_id: COMPANY_ID, canceled_at: canceledAt, threshold_day: 1 },
    ]);
    const emails = harness.callsTo("POST", /api\.resend\.com/);
    expect(emails).toHaveLength(1);
    expect(sentTogether(emails[0].json() as { to: string[] })).toMatchObject({
      from: env.RESEND_FROM,
      to: ["owner@example.com", "admin@example.com"],
    });
  });

  it("customer.subscription.deleted for a ledger-known cancellation does not re-email", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
      // Conflict: the §11 cron (or a prior delivery) already inserted day 1.
      endpoint("POST", /\/rest\/v1\/grace_notices/, () => []),
      ...recipientEndpoints(),
    ]);
    await deliver(
      eventOf("customer.subscription.deleted", subscriptionFixture()),
      harness,
    );
    expect(suspendCompanyNumbers).toHaveBeenCalledOnce();
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
  });

  it("customer.subscription.deleted only mirrors a closed workspace", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Acme Plumbing",
          canceled_at: null,
          deleted_at: "2026-11-01T00:00:00.000Z",
        },
      ]),
    ]);

    await deliver(
      eventOf("customer.subscription.deleted", subscriptionFixture()),
      harness,
    );

    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(1);
    expect(suspendCompanyNumbers).not.toHaveBeenCalled();
    expect(harness.callsTo("POST", /grace_notices/)).toHaveLength(0);
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
  });

  it("invoice.paid: re-fetch mirrors the subscription back to active", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
    ]);
    await deliver(eventOf("invoice.paid", invoiceFixture()), harness);
    expect(harness.callsTo("GET", /subscriptions\/sub_1/)).toHaveLength(1);
    expect(harness.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      subscription_status: "active",
    });
    // A plain subscription invoice is not the enable-us branch.
    expect(submitRegistration).not.toHaveBeenCalled();
  });

  it("invoice.paid with us_registration metadata stamps the fee and submits (enable-us branch)", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf(
        "invoice.paid",
        invoiceFixture({
          metadata: { purpose: "us_registration", company_id: COMPANY_ID },
          parent: null, // one-off invoice — not subscription-linked
        }),
      ),
      harness,
    );
    const patches = harness.callsTo("PATCH", /companies/);
    expect(patches).toHaveLength(1);
    expect(patches[0].url.searchParams.get("id")).toBe(`eq.${COMPANY_ID}`);
    expect(patches[0].url.searchParams.get("registration_fee_paid_at")).toBe(
      "is.null",
    );
    // The flag is re-asserted, not assumed: a first-attempt decline turns it
    // off and the invoice stays payable, so the later success is the only
    // thing that can turn back on what the $29 bought.
    expect(patches[0].json()).toEqual({
      registration_fee_paid_at: expect.any(String),
      us_texting_enabled: true,
    });
    // §9: "stamp registration_fee_paid_at and start the §4.4 submission
    // (R1)" — the paid enable-us invoice must trigger the submission itself.
    expect(submitRegistration).toHaveBeenCalledExactlyOnceWith(env, COMPANY_ID);
    // No subscription on the invoice → no status mirror attempted.
    expect(harness.callsTo("GET", /api\.stripe\.com/)).toHaveLength(0);
  });

  it("invoice.payment_failed: → past_due (re-fetched) + dunning email", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "past_due" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
      ...recipientEndpoints(),
    ]);
    await deliver(eventOf("invoice.payment_failed", invoiceFixture()), harness);

    expect(harness.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      subscription_status: "past_due",
    });
    const emails = harness.callsTo("POST", /api\.resend\.com/);
    expect(emails).toHaveLength(1);
    const email = sentTogether(emails[0].json() as { to: string[]; subject: string; text: string });
    expect(email.subject).toContain("payment failed");
    expect(email.text).toContain("https://invoice.stripe.test/i/in_1");
  });

  it("invoice.payment_failed: sends each recipient group its own language", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "past_due" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing", locale: "en" },
      ]),
      ...recipientEndpoints([{ user_id: "22222222-2222-4222-8222-222222222222", locale: "fr-CA" }]),
    ]);
    await deliver(eventOf("invoice.payment_failed", invoiceFixture()), harness);

    const emails = harness.callsTo("POST", /api\.resend\.com/).map((call) => call.json());
    expect(emails).toHaveLength(2);
    expect(emails).toEqual(expect.arrayContaining([
      expect.objectContaining({
        to: ["owner@example.com"],
        subject: expect.stringContaining("payment failed"),
      }),
      expect.objectContaining({
        to: ["admin@example.com"],
        subject: expect.stringContaining("Votre paiement Loonext a échoué"),
        html: expect.stringContaining('<html lang="fr-CA">'),
        text: expect.stringContaining("Mettez à jour votre mode de paiement"),
      }),
    ]));
  });

  it("invoice.payment_failed: no dunning email when the re-fetched subscription is active (out-of-order)", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      // A later payment success already flipped the subscription back to active;
      // this failed-payment event arrives out of order.
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ status: "active" }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
      ...recipientEndpoints(),
    ]);
    await deliver(eventOf("invoice.payment_failed", invoiceFixture()), harness);

    // Status still mirrors the truth (active)…
    expect(harness.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      subscription_status: "active",
    });
    // …but texting isn't paused, so the alarming dunning email must NOT send.
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
  });

  it("invoice.payment_failed with us_registration metadata rolls back the WHOLE enable-us write (retry unblocked, §2)", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("POST", /api\.stripe\.com\/v1\/invoices\/.*\/void/, () =>
        Response.json({ id: "in_test", status: "void" }),
      ),
    ]);
    await deliver(
      eventOf(
        "invoice.payment_failed",
        invoiceFixture({
          metadata: { purpose: "us_registration", company_id: COMPANY_ID },
          parent: null, // one-off fee invoice — not subscription-linked
        }),
      ),
      harness,
    );
    const patches = harness.callsTo("PATCH", /companies/);
    expect(patches).toHaveLength(1);
    // Gated on registration_fee_paid_at IS NULL (a since-paid fee never reopens).
    expect(patches[0].url.searchParams.get("registration_fee_paid_at")).toBe(
      "is.null",
    );
    // `us_texting_enabled` is flipped true BEFORE the invoice, and collection is
    // async — so the decline must undo it too, or enable-us hard-409s ("US
    // texting is already enabled.") forever and the $29 is never collected.
    expect(patches[0].json()).toEqual({
      registration_fee_charge_started_at: null,
      us_texting_enabled: false,
    });
    // The failed invoice is closed. Left open it stays in Stripe's automatic
    // retry schedule for about two weeks, while the rollback above invites the
    // owner to press enable-us again: the idempotency key that would replay the
    // first invoice expires after about a day, so the retry mints a SECOND one
    // and both can collect $29.
    expect(harness.callsTo("POST", /api\.stripe\.com\/v1\/invoices\/.*\/void/))
      .toHaveLength(1);
    // No subscription on the fee invoice → no dunning email, no status mirror.
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
    expect(harness.callsTo("GET", /api\.stripe\.com/)).toHaveLength(0);
  });

  it("a declined fee that later succeeds still delivers what was paid for", async () => {
    // The whole sequence, because the halves were each correct alone and wrong
    // together: the decline turns US texting back off and closes that invoice,
    // and the later success (a fresh invoice from a second enable-us attempt)
    // used to stamp only the fee — leaving a company charged $29 with the
    // capability still off and no carrier registration ever filed.
    const feeInvoice = () =>
      invoiceFixture({
        metadata: { purpose: "us_registration", company_id: COMPANY_ID },
        parent: null,
      });
    const patchOk = () =>
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 }));
    const voidOk = () =>
      endpoint("POST", /api\.stripe\.com\/v1\/invoices\/.*\/void/, () =>
        Response.json({ id: "in_test", status: "void" }),
      );

    const declined = makeHarness([...ledgerEndpoints(), patchOk(), voidOk()]);
    await deliver(eventOf("invoice.payment_failed", feeInvoice()), declined);
    expect(declined.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      us_texting_enabled: false,
    });

    const paid = makeHarness([...ledgerEndpoints(), patchOk()]);
    await deliver(eventOf("invoice.paid", feeInvoice()), paid);
    expect(paid.callsTo("PATCH", /companies/)[0].json()).toMatchObject({
      us_texting_enabled: true,
    });
    // And the registration is actually filed, which is the thing the $29 buys.
    expect(submitRegistration).toHaveBeenCalledWith(env, COMPANY_ID);
  });

  it("a void refused because the invoice was already paid never blocks the rollback", async () => {
    // Stripe refuses to void an invoice that just got paid. That is the paid
    // path winning, which is a consistent outcome, so the rollback must still
    // stand rather than the whole event failing and being replayed.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("POST", /api\.stripe\.com\/v1\/invoices\/.*\/void/, () =>
        Response.json(
          { error: { message: "Invoice is already paid", type: "invalid_request_error" } },
          { status: 400 },
        ),
      ),
    ]);

    await deliver(
      eventOf(
        "invoice.payment_failed",
        invoiceFixture({
          metadata: { purpose: "us_registration", company_id: COMPANY_ID },
          parent: null,
        }),
      ),
      harness,
    );

    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(1);
  });

  it("a void that fails on a server error goes back on the ledger to be retried", async () => {
    // A transport or server error leaves the invoice open and still inside
    // Stripe's retry schedule, so giving up would quietly restore the double
    // charge. Recording the failure is what gets the sweeper to replay this
    // handler; the rollback is guarded and safe to run again.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("POST", /api\.stripe\.com\/v1\/invoices\/.*\/void/, () =>
        Response.json({ error: { message: "upstream", type: "api_error" } }, { status: 500 }),
      ),
    ]);

    await deliver(
      eventOf(
        "invoice.payment_failed",
        invoiceFixture({
          metadata: { purpose: "us_registration", company_id: COMPANY_ID },
          parent: null,
        }),
      ),
      harness,
    );

    // The rollback still stands, and the event is marked owed rather than done.
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(1);
    const ledger = harness.callsTo("PATCH", /webhook_events/);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].json()).toMatchObject({
      attempts: 1,
      last_error: expect.any(String),
    });
  });

  it("retries localized payment confirmation emails without changing subscription status", async () => {
    const event = eventOf("invoice.payment_action_required", invoiceFixture({ attempt_count: 2 }));
    const key = "invoice_payment_action_required:in_1:2";
    let frenchDeliveryAvailable = false;
    const claimed = new Set<string>();
    const harness = makeHarness([
      endpoint("GET", /\/rest\/v1\/webhook_events\?select=provider/, () => [{
        provider: "stripe",
        event_id: event.id,
        event_type: event.type,
        payload: event,
        attempts: 1,
      }]),
      endpoint("PATCH", /\/rest\/v1\/webhook_events.*select=event_id/, () => [
        { event_id: event.id },
      ]),
      endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => {
        const row = call.json() as { company_id: string; email_key: string };
        if (claimed.has(row.email_key)) return [];
        claimed.add(row.email_key);
        return [row];
      }),
      endpoint("DELETE", /\/rest\/v1\/email_ledger/, (call) => {
        expect(call.url.searchParams.get("email_key")).toBe(`eq.${key}:fr-CA`);
        claimed.delete(`${key}:fr-CA`);
        return new Response(null, { status: 204 });
      }),
      endpoint("POST", /api\.resend\.com\/emails/, (call) => {
        const french = call.headers.get("idempotency-key")?.endsWith(":fr-CA");
        return french && !frenchDeliveryAvailable
          ? new Response("service unavailable", { status: 503 })
          : resendAnswer(call.json());
      }),
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/invoices\/in_1/, () => ({
        id: "in_1",
        status: "open",
        hosted_invoice_url: "https://invoice.stripe.test/i/current",
      })),
      endpoint("GET", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing", locale: "en" },
      ]),
      ...recipientEndpoints([
        { user_id: "22222222-2222-4222-8222-222222222222", locale: "fr-CA" },
      ]),
    ]);

    expect((await deliver(event, harness)).status).toBe(200);
    expect(harness.callsTo("PATCH", /webhook_events/)[0].json()).toMatchObject({ attempts: 1 });
    expect(harness.callsTo("DELETE", /email_ledger/)).toHaveLength(1);

    frenchDeliveryAvailable = true;
    await sweepWebhookEvents(env);
    expect(harness.callsTo("PATCH", /webhook_events/).at(-1)?.json()).toEqual({
      processed_at: expect.any(String),
      claimed_at: null,
      next_attempt_at: null,
    });

    await deliver(
      eventOf("invoice.payment_action_required", invoiceFixture({ attempt_count: 2 }), { id: "evt_duplicate" }),
      harness,
    );
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
    const emails = harness.callsTo("POST", /api\.resend\.com\/emails/);
    expect(emails).toHaveLength(3);
    for (const [locale, address, subject, count] of [
      ["en", "owner@example.com", "confirm your Loonext payment", 1],
      ["fr-CA", "admin@example.com", "confirmez votre paiement Loonext", 2],
    ] as const) {
      const attempts = emails.filter((call) =>
        call.headers.get("idempotency-key") === `${COMPANY_ID}:${key}:${locale}`);
      expect(attempts).toHaveLength(count);
      for (const attempt of attempts) {
        expect(attempt.json()).toMatchObject({
          to: [address],
          subject: expect.stringContaining(subject),
          text: expect.stringContaining("https://invoice.stripe.test/i/current"),
        });
      }
    }
  });

  it("invoice.payment_action_required: no SCA email when the re-fetched invoice is already paid", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      // Out-of-order / replay: the invoice was confirmed since — status 'paid'.
      endpoint("GET", /api\.stripe\.com\/v1\/invoices\/in_1/, () => ({
        id: "in_1",
        status: "paid",
      })),
      endpoint("GET", /\/rest\/v1\/companies/, () => [
        { id: COMPANY_ID, name: "Acme Plumbing" },
      ]),
      ...recipientEndpoints(),
    ]);
    await deliver(
      eventOf("invoice.payment_action_required", invoiceFixture()),
      harness,
    );
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
  });

  it("a processing failure records attempts + last_error for the sweeper cron", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/subscriptions\/sub_1/,
        () =>
          Response.json({ error: { message: "boom" } }, {
            status: 500,
          }),
      ),
    ]);
    const response = await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );
    expect(response.status).toBe(200); // still acked — durability is the ledger's job
    const patches = harness.callsTo("PATCH", /webhook_events/);
    expect(patches).toHaveLength(1);
    expect(patches[0].json()).toMatchObject({
      attempts: 1,
      last_error: expect.any(String),
    });
  });
});

describe("module reconcile from the subscription's paid items (#17)", () => {
  const moduleRow = (
    module: string,
    overrides: Partial<{ disabled_at: string | null; grandfathered: boolean }> = {},
  ) => ({ module, disabled_at: null, grandfathered: false, ...overrides });

  /** Companies PATCH answering the activation with embedded module rows. */
  function companiesWithModules(rows: unknown[]): StubEndpoint {
    return endpoint("PATCH", /\/rest\/v1\/companies/, () => [
      { id: COMPANY_ID, name: "Acme Plumbing", canceled_at: null, company_modules: rows },
    ]);
  }

  it("checkout on a base-only resubscribe DISABLES stale modules — voice settings are never touched (#134)", async () => {
    // The #17 leak: enable regions_ca, cancel, resubscribe base-only — the
    // stale row used to stay enabled (free capability) forever. The
    // extra_storage (#121) and voice (#134) rows are pre-migration
    // stragglers: no longer modules, they are ignored (neither disabled nor
    // a crash), and NO forwarding/MCTB clear happens anymore.
    const harness = makeHarness([
      // The claim returns the stale modules (prepended so it wins the shared default).
      activationRpc({
        modules: [
          moduleRow("extra_storage"),
          moduleRow("regions_ca"),
          moduleRow("voice"),
        ],
      }),
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(), // base plan only — no module line items
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
      endpoint("PATCH", /\/rest\/v1\/company_modules/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    // The unpaid LIVE module disabled in one guarded update — the retired
    // extra_storage/voice stragglers are not in the set (#121/#134).
    const disables = harness.callsTo("PATCH", /\/rest\/v1\/company_modules/);
    expect(disables).toHaveLength(1);
    expect(disables[0].url.searchParams.get("module")).toBe("in.(regions_ca)");
    expect(disables[0].url.searchParams.get("disabled_at")).toBe("is.null");
    expect(disables[0].json()).toEqual({ disabled_at: expect.any(String) });
    // …nothing re-enabled…
    expect(harness.callsTo("POST", /\/rest\/v1\/company_modules/)).toHaveLength(0);
    // …and NO companies PATCH at all: the activation claim owns the write and
    // the old voice-disable forwarding clear died with the module (#134) —
    // an attempted clear would fail loudly as unstubbed.
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
  });

  it("attaches the missing voice metered item to EVERY live subscription (#134 convergence)", async () => {
    // Pre-D42 drift (or a partially-failed checkout) leaves a live
    // subscription without the metered overage item — its calling seconds
    // would meter but never bill. Calling is included on every plan now, so
    // every mirror pass converges EVERY live subscription, no licensed voice
    // item required.
    const itemCreate = endpoint(
      "POST",
      /api\.stripe\.com\/v1\/subscription_items$/,
      () => ({ id: "si_voice_metered", object: "subscription_item" }),
    );
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ voiceMetered: null }), // base plan, no metered item
      ),
      itemCreate,
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Acme Plumbing",
          canceled_at: null,
          company_modules: [],
        },
      ]),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    const creates = harness.callsTo("POST", /subscription_items$/);
    expect(creates).toHaveLength(1);
    const form = creates[0].form();
    expect(form.get("subscription")).toBe("sub_1");

    // #133/#134: every live mirror pass also voice-binds the numbers, so a
    // paying workspace's numbers are CALLABLE without waiting for MCTB or
    // forwarding to be configured.
    expect(
      harness.callsTo("GET", /\/rest\/v1\/phone_numbers/).length,
    ).toBeGreaterThan(0);
    // Starter subscription → the Starter voice tiering; metered = no quantity.
    expect(form.get("price")).toBe(env.STRIPE_STARTER_VOICE_OVERAGE_PRICE_ID);
    expect(form.has("quantity")).toBe(false);
  });

  it.each([
    { code: "idempotency_key_in_use", attempts: 2, recovers: true },
    { code: "idempotency_key_in_use", attempts: 2, recovers: false },
    { code: "resource_missing", attempts: 1, recovers: false },
  ])("handles $code while attaching the voice meter (recovers=$recovers)", async ({ code, attempts, recovers }) => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({ voiceMetered: null }),
      ),
      endpoint("POST", /api\.stripe\.com\/v1\/subscription_items$/, () =>
        !recovers || harness.callsTo("POST", /subscription_items$/).length === 1
          ? Response.json({ error: { type: "invalid_request_error", code } }, { status: 400 })
          : { id: "si_voice_metered", object: "subscription_item" },
      ),
      companiesWithModules([]),
    ]);
    await deliver(eventOf("customer.subscription.updated", subscriptionFixture()), harness);

    const creates = harness.callsTo("POST", /subscription_items$/);
    expect(creates).toHaveLength(attempts);
    const key = creates[0].headers.get("idempotency-key");
    expect(key).toContain("voice_metered_attach");
    expect(new Set(creates.map((call) => call.headers.get("idempotency-key")))).toEqual(new Set([key]));
    expect(new Set(creates.map((call) => call.form().toString()))).toEqual(new Set([creates[0].form().toString()]));
    const errorWithCode = expect.objectContaining({ code });
    expect(reported()).toEqual(recovers ? [] : [errorWithCode]);
  });

  it("grandfathered seed modules survive a base-only checkout untouched", async () => {
    const harness = makeHarness([
      // The claim returns the grandfathered rows (prepended to win the default).
      // The voice row is a pre-#134 straggler — ignored, never disabled.
      activationRpc({
        modules: [
          moduleRow("regions_ca", { grandfathered: true }),
          moduleRow("voice", { grandfathered: true }),
        ],
      }),
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    // No company_modules traffic at all, no voice clearing — and the event
    // fully processed (nothing threw on an unexpected write). Activation is the
    // claim RPC now, so there is NO companies PATCH.
    expect(
      harness.calls.filter((call) =>
        call.url.href.includes('/rest/v1/company_modules'),
      ),
    ).toHaveLength(0);
    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(0);
    expect(harness.callsTo("PATCH", /webhook_events/)[0].json()).toEqual({
      processed_at: expect.any(String),
      claimed_at: null,
      next_attempt_at: null,
    });
  });

  it("customer.subscription.updated converges the DB onto the paid set (re-enable, grandfather cleared)", async () => {
    // Paid: regions_ca (currently disabled row). The voice row is a pre-#134
    // straggler — not a module anymore, ignored by the reconcile.
    const moduleUpserts: unknown[] = [];
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          modulePriceIds: [env.STRIPE_MODULE_REGIONS_CA_PRICE_ID!],
        }),
      ),
      companiesWithModules([
        moduleRow("regions_ca", { disabled_at: "2026-06-01T00:00:00.000Z" }),
        moduleRow("voice"),
      ]),
      endpoint("POST", /\/rest\/v1\/company_modules/, (call) => {
        moduleUpserts.push(call.json());
        return [];
      }),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    // regions_ca re-enabled with the grandfather flag cleared (paid now)…
    expect(moduleUpserts).toEqual([
      [
        {
          company_id: COMPANY_ID,
          module: "regions_ca",
          enabled_at: expect.any(String),
          disabled_at: null,
          grandfathered: false,
        },
      ],
    ]);
    // …the voice straggler triggers NOTHING: no disable (it is not a module),
    // no forwarding clear (#134) — either write would fail loudly as
    // unstubbed.
    expect(harness.callsTo("PATCH", /\/rest\/v1\/company_modules/)).toHaveLength(0);
  });
});

describe("#584 a prepaid year survives a cancel-and-resubscribe", () => {
  /**
   * The case D107 names by name, end to end through the real mirror pass.
   *
   * A resubscribe produces a NEW subscription with a new licensed item and no
   * discounts on it, while `prepayments` still says the customer is covered until
   * next year. Before this, the months they paid for were simply gone — up to $790,
   * with nothing on our side that would ever notice. D107 requirement 1 promised
   * the discount would be "re-asserted on every mirror pass ... so a
   * cancel-and-resubscribe self-heals", and that convergence was never built.
   *
   * Driven through `customer.subscription.created` rather than by calling the
   * convergence directly, because "it runs on the mirror pass" is the half that was
   * missing — a unit test of the function would have passed against a version
   * nothing ever called.
   */
  const openYear = {
    session_id: "cs_prepay_1",
    plan: "starter",
    amount_cents: 29_000,
    currency: "usd",
    months_granted: 12,
    granted_at: "2025-01-15T15:06:40.000Z",
    // Six invoices after the fixture's period end.
    granted_through: "2026-01-15T15:06:40.000Z",
    discount_id: "loonext_prepaid_year",
  };

  it("puts the discount back, sized to the six invoices that remain", async () => {
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("POST", /\/rest\/v1\/rpc\/open_prepayment/, () => openYear),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      // Not provisioned yet, so the convergence mints it — the safety net must not
      // depend on an operator having re-run `stripe-setup`.
      endpoint("GET", /api\.stripe\.com\/v1\/coupons\//, () => {
        throw new Error("No such coupon");
      }),
      endpoint("POST", /api\.stripe\.com\/v1\/coupons$/, () => ({
        id: "loonext_prepaid_year_remainder_6",
        object: "coupon",
      })),
      endpoint("POST", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Acme Plumbing",
          canceled_at: null,
          company_modules: [],
        },
      ]),
    ]);

    await deliver(
      eventOf("customer.subscription.created", subscriptionFixture()),
      harness,
    );

    const writes = harness.callsTo("POST", /api\.stripe\.com\/v1\/subscriptions\/sub_1/);
    expect(writes).toHaveLength(1);
    const form = writes[0].form();
    expect(form.get("items[0][id]")).toBe("si_licensed");
    // SIX, not twelve. Re-applying the full year is the defect the claim table was
    // invented to prevent: it would cover the customer eighteen months for a
    // twelve-month payment, at our expense, with nothing to detect it.
    expect(form.get("items[0][discounts][0][coupon]")).toBe(
      "loonext_prepaid_year_remainder_6",
    );

    const minted = harness.callsTo("POST", /api\.stripe\.com\/v1\/coupons$/);
    expect(minted).toHaveLength(1);
    expect(minted[0].form().get("duration_in_months")).toBe("6");
    expect(minted[0].form().get("percent_off")).toBe("100");
  });

  it("leaves an ordinary subscription alone — nobody else pays for this", async () => {
    // The ambient case, and the one that matters most for cost: this runs on every
    // subscription webhook for every workspace, and almost none of them ever bought
    // a year. One RPC that answers null, and nothing else.
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => [
        {
          id: COMPANY_ID,
          name: "Acme Plumbing",
          canceled_at: null,
          company_modules: [],
        },
      ]),
    ]);

    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    // No coupon read, no coupon minted, no item write.
    expect(harness.callsTo("GET", /api\.stripe\.com\/v1\/coupons/)).toHaveLength(0);
    expect(harness.callsTo("POST", /api\.stripe\.com\/v1\/coupons/)).toHaveLength(0);
    expect(
      harness.callsTo("POST", /api\.stripe\.com\/v1\/subscriptions\/sub_1/),
    ).toHaveLength(0);
  });
});

describe("missed-cancellation backstop (#21)", () => {
  const STRIPE_CANCELED_AT = Math.floor(Date.now() / 1000) - 3600;
  const STRIPE_CANCELED_ISO = new Date(STRIPE_CANCELED_AT * 1000).toISOString();

  /**
   * Companies PATCH split on shape: the status mirror (no canceled_at filter)
   * returns the company with canceled_at as given; the guarded canceled_at
   * claim (filters on canceled_at=is.null) succeeds.
   */
  function companiesEndpoint(existingCanceledAt: string | null): StubEndpoint {
    return endpoint("PATCH", /\/rest\/v1\/companies/, (call) =>
      call.url.searchParams.get("canceled_at") === "is.null"
        ? [{ id: COMPANY_ID }]
        : [
            {
              id: COMPANY_ID,
              name: "Acme Plumbing",
              canceled_at: existingCanceledAt,
              company_modules: [],
            },
          ],
    );
  }

  it("a sync that discovers 'canceled' claims canceled_at, suspends numbers, and starts grace", async () => {
    const graceInserts: unknown[] = [];
    const harness = makeHarness([
      ...ledgerEndpoints(),
      // The reconcile/webhook re-fetch finds a cancellation nobody mirrored
      // (the deleted event was missed entirely).
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          status: "canceled",
          canceledAt: STRIPE_CANCELED_AT,
        }),
      ),
      companiesEndpoint(null),
      endpoint("POST", /\/rest\/v1\/grace_notices/, (call) => {
        graceInserts.push(call.json());
        return [{ company_id: COMPANY_ID }];
      }),
      ...recipientEndpoints(),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    const patches = harness.callsTo("PATCH", /companies/);
    expect(patches).toHaveLength(2);
    // Mirror: canceled forces the pending-cancellation flag off.
    expect(patches[0].json()).toMatchObject({
      subscription_status: "canceled",
      cancel_at_period_end: false,
    });
    // Claim: Stripe's own cancellation moment, guarded first-writer-wins.
    expect(patches[1].url.searchParams.get("canceled_at")).toBe("is.null");
    expect(patches[1].json()).toEqual({ canceled_at: STRIPE_CANCELED_ISO });
    // The SAME machinery the deleted handler runs: suspend + day-1 notice.
    expect(suspendCompanyNumbers).toHaveBeenCalledExactlyOnceWith(env, COMPANY_ID);
    expect(graceInserts).toEqual([
      {
        company_id: COMPANY_ID,
        canceled_at: STRIPE_CANCELED_ISO,
        threshold_day: 1,
      },
    ]);
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(1);
  });

  it("moves an early request anchor to service end without duplicating day 1", async () => {
    const EXISTING = new Date((STRIPE_CANCELED_AT - 86_400) * 1000).toISOString();
    const harness = makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          status: "canceled",
          canceledAt: STRIPE_CANCELED_AT,
          endedAt: STRIPE_CANCELED_AT,
        }),
      ),
      companiesEndpoint(EXISTING),
      // The grace ledger already carries day 1 for this cancellation.
      endpoint("POST", /\/rest\/v1\/grace_notices/, () => []),
      ...recipientEndpoints(),
    ]);
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    expect(harness.callsTo("PATCH", /companies/)).toHaveLength(1);
    expect(
      harness.callsTo("POST", /rpc\/api_reanchor_cancellation/)[0].json(),
    ).toEqual({
      p_company_id: COMPANY_ID,
      p_old_canceled_at: EXISTING,
      p_new_canceled_at: STRIPE_CANCELED_ISO,
    });
    expect(suspendCompanyNumbers).toHaveBeenCalledOnce(); // idempotent
    expect(harness.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);
  });
});

describe("one-shot email ledger (#52)", () => {
  it("payment-failed dunning sends once per attempt, replays never re-send", async () => {
    const claimed = new Set<string>();
    const buildHarness = () =>
      makeHarness([
        // Registered BEFORE ledgerEndpoints so this claim logic wins.
        endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => {
          const row = call.json() as { email_key: string };
          if (claimed.has(row.email_key)) return [];
          claimed.add(row.email_key);
          return [row];
        }),
        ...ledgerEndpoints(),
        endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
          subscriptionFixture({ status: "past_due" }),
        ),
        endpoint("PATCH", /\/rest\/v1\/companies/, () => [
          { id: COMPANY_ID, name: "Acme Plumbing", canceled_at: null },
        ]),
        ...recipientEndpoints(),
      ]);

    // First delivery of attempt 1: claimed + emailed.
    const first = buildHarness();
    await deliver(
      eventOf("invoice.payment_failed", invoiceFixture({ attempt_count: 1 })),
      first,
    );
    expect(first.callsTo("POST", /email_ledger/)[0].json()).toEqual({
      company_id: COMPANY_ID,
      email_key: "invoice_payment_failed:in_1:1",
    });
    expect(first.callsTo("POST", /api\.resend\.com/)).toHaveLength(1);

    // A sweeper-style re-run of the same attempt: claim conflicts, no email.
    const replay = buildHarness();
    await deliver(
      eventOf("invoice.payment_failed", invoiceFixture({ attempt_count: 1 })),
      replay,
    );
    expect(replay.callsTo("POST", /api\.resend\.com/)).toHaveLength(0);

    // Stripe's NEXT retry (a genuinely new failure) still notifies.
    const nextAttempt = buildHarness();
    await deliver(
      eventOf("invoice.payment_failed", invoiceFixture({ attempt_count: 2 })),
      nextAttempt,
    );
    expect(nextAttempt.callsTo("POST", /api\.resend\.com/)).toHaveLength(1);
  });
});

describe("pending ports on paid checkout (PORTING.md §4 / D16 bridge number)", () => {
  const PORT_ID = "5f2b8f0a-7425-40de-944b-e07fc1f90ae8";

  /**
   * Registered BEFORE ledgerEndpoints so this port_requests GET wins over the
   * default empty one (makeHarness dispatches to the first matching endpoint).
   */
  function portEndpoints(port: Record<string, unknown>): StubEndpoint[] {
    return [
      endpoint("GET", /\/rest\/v1\/port_requests/, () => [{ phone_e164: "+15125550111", ...port }]),
      endpoint(
        "PATCH",
        /\/rest\/v1\/port_requests/,
        () => new Response(null, { status: 204 }),
      ),
    ];
  }

  /** The paid-checkout happy-path far side (no fee line, no suspended rows). */
  function checkoutEndpoints(): StubEndpoint[] {
    return [
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture(),
      ),
      endpoint(
        "GET",
        /api\.stripe\.com\/v1\/checkout\/sessions\/cs_1\/line_items/,
        () => ({ object: "list", data: [] }),
      ),
      endpoint("PATCH", /\/rest\/v1\/companies/, () => new Response(null, { status: 204 })),
      endpoint("PATCH", /\/rest\/v1\/phone_numbers/, () => new Response(null, { status: 204 })),
      ...recipientEndpoints(),
    ];
  }

  it("provisions the opted-in bridge under its own key and links bridge_number_id", async () => {
    const harness = makeHarness([
      ...portEndpoints({
        id: PORT_ID,
        wants_bridge_number: true,
        bridge_number_id: null,
      }),
      ...ledgerEndpoints(),
      ...checkoutEndpoints(),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    // Bridge first (its own deterministic key + the bridge flag that ignores
    // the port's own source='ported' row), then the plain provisioning call
    // (which skips — a non-released number now exists under another key).
    expect(provisionCompanyNumber).toHaveBeenCalledTimes(2);
    expect(provisionCompanyNumber).toHaveBeenNthCalledWith(1, env, {
      companyId: COMPANY_ID,
      checkoutSessionId: `cs_1:bridge:${PORT_ID}`,
      bridge: true,
    });
    expect(provisionCompanyNumber).toHaveBeenNthCalledWith(2, env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_1",
    });
    expect(startPortSaga).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      portRequestId: PORT_ID,
    });

    // The durable port ↔ bridge link, guarded on bridge_number_id IS NULL so
    // overlapping runs never re-link.
    const links = harness.callsTo("PATCH", /port_requests/);
    expect(links).toHaveLength(1);
    expect(links[0].url.searchParams.get("id")).toBe(`eq.${PORT_ID}`);
    expect(links[0].url.searchParams.get("bridge_number_id")).toBe("is.null");
    expect(links[0].json()).toEqual({
      bridge_number_id: "bridge-number-double",
    });
  });

  it("redelivery converges: the duplicate event provisions NO second bridge", async () => {
    const seen = new Set<string>();
    const buildHarness = () =>
      makeHarness([
        ...portEndpoints({
          id: PORT_ID,
          wants_bridge_number: true,
          bridge_number_id: null,
        }),
        ...ledgerEndpoints(seen),
        ...checkoutEndpoints(),
      ]);
    const event = eventOf("checkout.session.completed", checkoutSessionFixture(), {
      id: "evt_bridge_replay",
    });

    const first = buildHarness();
    await deliver(event, first);
    const second = buildHarness();
    const response = await deliver(event, second);
    await expect(response.json()).resolves.toEqual({ received: true, duplicate: true });

    // Exactly ONE bridge-keyed provisioning call across both deliveries (the
    // provisioning_key backstop covers the sweeper/waitUntil overlap case —
    // provisioning.test.ts proves the same key converges on one row).
    const bridgeCalls = provisionCompanyNumber.mock.calls.filter(
      ([, input]) => input.bridge === true,
    );
    expect(bridgeCalls).toHaveLength(1);
    expect(first.callsTo("PATCH", /port_requests/)).toHaveLength(1);
    expect(second.callsTo("PATCH", /port_requests/)).toHaveLength(0);
  });

  it("a port whose bridge is already linked is not re-provisioned (sweeper re-run)", async () => {
    const harness = makeHarness([
      ...portEndpoints({
        id: PORT_ID,
        wants_bridge_number: true,
        bridge_number_id: "pn-bridge-existing",
      }),
      ...ledgerEndpoints(),
      ...checkoutEndpoints(),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    // Only the plain provisioning call — no second bridge, no re-link.
    expect(provisionCompanyNumber).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_1",
    });
    expect(harness.callsTo("PATCH", /port_requests/)).toHaveLength(0);
    expect(startPortSaga).toHaveBeenCalledOnce();
  });

  it("retries the port-documents email after delivery fails and sends it once", async () => {
    const claimed = new Set<string>();
    const buildHarness = (failSend = false) =>
      makeHarness([
        // Registered BEFORE ledgerEndpoints so this claim logic wins.
        endpoint("POST", /\/rest\/v1\/email_ledger/, (call) => {
          const row = call.json() as { email_key: string };
          if (claimed.has(row.email_key)) return [];
          claimed.add(row.email_key);
          return [row];
        }),
        endpoint("DELETE", /\/rest\/v1\/email_ledger/, (call) => {
          expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
          expect(call.url.searchParams.get("email_key")).toBe(`eq.port_documents_needed:${PORT_ID}`);
          claimed.delete(`port_documents_needed:${PORT_ID}`);
          return new Response(null, { status: 204 });
        }),
        ...(failSend ? [endpoint("POST", /api\.resend\.com\/emails/, () =>
          Response.json({ message: "Delivery unavailable" }, { status: 503 }),
        )] : []),
        ...portEndpoints({
          id: PORT_ID,
          phone_e164: "+15125550111",
          wants_bridge_number: false,
          bridge_number_id: null,
          telnyx_loa_document_id: null,
          telnyx_invoice_document_id: null,
        }),
        ...ledgerEndpoints(),
        ...checkoutEndpoints(),
      ]);

    const first = buildHarness(true);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture(), {
        id: "evt_port_nudge_1",
      }),
      first,
    );
    expect(first.callsTo("POST", /email_ledger/)[0].json()).toEqual({
      company_id: COMPANY_ID,
      email_key: `port_documents_needed:${PORT_ID}`,
    });
    expect(first.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(1);
    expect(first.callsTo("DELETE", /email_ledger/)).toHaveLength(1);
    expect(provisionCompanyNumber).toHaveBeenCalledOnce();
    expect(submitRegistration).toHaveBeenCalledOnce();

    const rerun = buildHarness();
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture(), {
        id: "evt_port_nudge_2",
      }),
      rerun,
    );
    expect(rerun.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(1);
    const duplicate = buildHarness();
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture(), { id: "evt_port_nudge_3" }),
      duplicate,
    );
    expect(duplicate.callsTo("POST", /api\.resend\.com\/emails/)).toHaveLength(0);
  });

  it("a pending port WITHOUT the bridge opt-in starts the saga and buys nothing extra", async () => {
    const harness = makeHarness([
      ...portEndpoints({
        id: PORT_ID,
        wants_bridge_number: false,
        bridge_number_id: null,
      }),
      ...ledgerEndpoints(),
      ...checkoutEndpoints(),
    ]);
    await deliver(
      eventOf("checkout.session.completed", checkoutSessionFixture()),
      harness,
    );

    expect(startPortSaga).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      portRequestId: PORT_ID,
    });
    expect(provisionCompanyNumber).toHaveBeenCalledExactlyOnceWith(env, {
      companyId: COMPANY_ID,
      checkoutSessionId: "cs_1",
    });
    expect(harness.callsTo("PATCH", /port_requests/)).toHaveLength(0);
  });
});

/**
 * #277 — the pause fact, mirrored from the subscription's own licensed item.
 *
 * This is the ONLY writer of `companies.paused_at`, which is what stops the
 * pause route and the webhook from becoming two places that decide. The three
 * assertions that matter are all about a reading the obvious implementation
 * gets wrong:
 *
 *  - a subscription carrying the pause price marks the workspace paused;
 *  - a subscription carrying a PLAN price clears it;
 *  - a subscription carrying NEITHER — which is what every paused workspace
 *    looks like the moment STRIPE_PAUSE_PRICE_ID goes missing from a deploy —
 *    changes nothing at all.
 */
describe("the pause mirror (#277)", () => {
  /** The companies PATCH, answering with whatever the stored row currently is. */
  function companiesEndpoint(
    stored: { paused_at: string | null; paused_price_cents: number | null },
  ): StubEndpoint {
    return endpoint("PATCH", /\/rest\/v1\/companies/, () => [
      {
        id: COMPANY_ID,
        name: "Acme Plumbing",
        canceled_at: null,
        company_modules: [],
        ...stored,
      },
    ]);
  }

  function pauseHarness(
    licensed: string,
    stored: { paused_at: string | null; paused_price_cents: number | null },
  ) {
    return makeHarness([
      ...ledgerEndpoints(),
      endpoint("GET", /api\.stripe\.com\/v1\/subscriptions\/sub_1/, () =>
        subscriptionFixture({
          licensed,
          voiceMetered: null,
          // What the pause price bills, in the price's base currency.
          licensedUnitAmount: licensed === "price_pause_0001" ? 500 : 2900,
        }),
      ),
      // The voice convergence attaches an item on a live subscription; a quiet
      // stub keeps this suite about the pause.
      endpoint("POST", /api\.stripe\.com\/v1\/subscription_items/, () => ({
        id: "si_voice_metered",
      })),
      companiesEndpoint(stored),
    ]);
  }

  /** Every companies PATCH body this delivery produced. */
  function patchBodies(harness: Harness): Record<string, unknown>[] {
    return harness
      .callsTo("PATCH", /companies/)
      .map((call) => call.json() as Record<string, unknown>);
  }

  it("marks a workspace paused when the subscription carries the pause price", async () => {
    const harness = pauseHarness("price_pause_0001", {
      paused_at: null,
      paused_price_cents: null,
    });
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    const bodies = patchBodies(harness);
    // The plan is LEFT ALONE — planForLicensedPrice returns null for the pause
    // price, so `plan` keeps holding what they resume onto, and the overage
    // spending cap that keys on it keeps firing.
    expect(bodies[0]).not.toHaveProperty("plan");
    expect(bodies.some((b) => typeof b.paused_at === "string")).toBe(true);
    // And the fee comes from the item we already held — no extra Stripe call.
    expect(bodies.some((b) => b.paused_price_cents === 500)).toBe(true);
  });

  it("stamps paused_at ONCE — a daily re-mirror must not walk the date forward", async () => {
    // "Paused since 4 November" is shown to the customer, and this function
    // re-mirrors every subscription daily as well as on every Stripe event.
    const harness = pauseHarness("price_pause_0001", {
      paused_at: "2026-11-04T00:00:00.000Z",
      paused_price_cents: 500,
    });
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    // An already-correct row costs ZERO extra writes, on the hottest billing
    // path in the product — the naive version PATCHes companies a second time
    // on every mirror pass for every workspace, paused or not.
    const bodies = patchBodies(harness);
    expect(bodies.some((b) => "paused_at" in b)).toBe(false);
    expect(bodies.some((b) => "paused_price_cents" in b)).toBe(false);
  });

  it("clears the pause when the subscription carries a PLAN price again", async () => {
    const harness = pauseHarness(env.STRIPE_STARTER_PRICE_ID, {
      paused_at: "2026-11-04T00:00:00.000Z",
      paused_price_cents: 500,
    });
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
    );

    const bodies = patchBodies(harness);
    expect(bodies).toContainEqual({ paused_at: null, paused_price_cents: null });
    // Resume needs no code of its own: the same pass re-writes `plan`.
    expect(bodies[0]).toMatchObject({ plan: "starter" });
  });

  it("changes NOTHING when it recognises neither price — the un-provisioned deploy", async () => {
    // THE ASSERTION THIS FEATURE MOST NEEDS. Under the obvious two-state
    // reading ("pause price absent → not paused") an env var lost in a deploy
    // makes every paused subscription stop matching, so the next reconcile
    // would clear paused_at on all of them and hand out full service at the
    // holding fee — silently, on a cron, with nothing failing.
    const bare = { ...env, STRIPE_PAUSE_PRICE_ID: undefined };
    const harness = pauseHarness("price_pause_0001", {
      paused_at: "2026-11-04T00:00:00.000Z",
      paused_price_cents: 500,
    });
    await deliver(
      eventOf("customer.subscription.updated", subscriptionFixture()),
      harness,
      { env: bare },
    );

    const bodies = patchBodies(harness);
    expect(bodies.some((b) => "paused_at" in b)).toBe(false);
    expect(bodies.some((b) => "paused_price_cents" in b)).toBe(false);
  });
});
