/**
 * #224 — events about somebody else's Stripe account.
 *
 * Two things are being defended here and only one of them is obvious.
 *
 * THE OBVIOUS ONE: a customer paid, and the thread has to say so. Once, whatever
 * the delivery count — a redelivery and the five-minute sweeper both re-run this
 * path, and a second timeline row for one payment is a crew wondering whether
 * they were paid twice.
 *
 * THE ONE THAT MATTERS MORE: Connect events arrive on an endpoint anybody who
 * has ever created a Stripe account can reach. The object in the payload is
 * theirs and they control every field of it, so an event naming another
 * workspace's payment link must resolve to nothing. Every lookup is keyed on the
 * object AND `event.account`, and this suite is what proves the second half is
 * really there.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeRest } from "../telnyx/test-support";
import { completeEnv, stubFetch } from "../test/support";
import type { Stripe } from "../billing/stripe";
import { notifyPayment } from "../notifications/payment";
import type * as PaymentNotifications from "../notifications/payment";
import { publicPaymentRoutes } from "../routes/payments";
import { processStripeEvent } from "./stripe";

/**
 * #607 option B — the alert is doubled here, and covered for real in
 * `notifications/payment.test.ts`. What this file is responsible for is the
 * WIRING: that each of the three outcomes reaches it, carrying the same figure
 * the thread will show, and that a failure inside it cannot fail the webhook.
 */
vi.mock("../notifications/payment", async (importOriginal) => ({
  ...(await importOriginal<typeof PaymentNotifications>()),
  notifyPayment: vi.fn(),
}));

const alerted = vi.mocked(notifyPayment);

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "22222222-0000-4000-8000-000000000022";
const ACCOUNT_ID = "acct_theirs_0001";
const OTHER_ACCOUNT = "acct_somebody_else";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/**
 * A faithful double of `api_mark_payment_request_paid`.
 *
 * Faithful specifically in the two places the SQL is load-bearing: it matches on
 * the payment link AND the account, and it refuses to write a second time.
 */
function buildHarness(rows: Record<string, unknown>[] = []) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("payment_requests");
  rest.table("conversation_events");
  rest.table("stripe_connect_accounts");
  for (const row of rows) rest.insert("payment_requests", row);

  rest.rpc("api_mark_payment_request_paid", (args) => {
    const row = rest
      .rows("payment_requests")
      .find(
        (candidate) =>
          candidate.stripe_payment_link_id === args.p_payment_link_id &&
          candidate.stripe_account_id === args.p_account,
      );
    if (!row) return { outcome: "unknown" };
    if (row.paid_at) return { outcome: "already_paid", payment_request_id: row.id };
    row.status = "paid";
    row.paid_at = new Date().toISOString();
    row.amount_received_cents = args.p_amount_received;
    row.stripe_charge_id = args.p_charge;
    return {
      outcome: "paid",
      payment_request_id: row.id,
      company_id: row.company_id,
      conversation_id: row.conversation_id,
      contact_id: row.contact_id,
      amount_cents: row.amount_cents,
      currency: row.currency,
      description: row.description,
      public_link_id: row.public_link_id ?? null,
    };
  });

  rest.rpc("api_mark_payment_request_settled", (args) => {
    const row = rest
      .rows("payment_requests")
      .find(
        (candidate) =>
          candidate.stripe_charge_id === args.p_charge &&
          candidate.stripe_account_id === args.p_account,
      );
    if (!row) return { outcome: "unknown" };
    if (row.refunded_at) return { outcome: "noop" };
    row.refunded_at = new Date().toISOString();
    row.amount_refunded_cents = args.p_amount;
    return {
      outcome: args.p_kind,
      payment_request_id: row.id,
      company_id: row.company_id,
      conversation_id: row.conversation_id,
      amount_cents: row.amount_cents,
      amount_refunded_cents: row.amount_refunded_cents ?? null,
      currency: row.currency,
      description: row.description,
    };
  });

  // The order of events and repeats are the database's (PR-19 in payment_requests.test.sql).
  rest.rpc("api_mark_payment_request_disputed", (args) => {
    const row = rest.rows("payment_requests").find(
      (candidate) => candidate.stripe_charge_id === args.p_charge && candidate.stripe_account_id === args.p_account,
    );
    if (!row) return { outcome: "unknown" };
    const starts = !row.disputed_at;
    row.disputed_at ??= new Date().toISOString();
    Object.assign(row, { stripe_dispute_id: args.p_dispute, dispute_answer_by: args.p_answer_by, dispute_outcome: args.p_outcome });
    return {
      outcome: args.p_outcome ?? (starts ? "disputed" : "noop"),
      payment_request_id: row.id,
      company_id: row.company_id,
      conversation_id: row.conversation_id,
      amount_cents: row.amount_cents,
      currency: row.currency,
      description: row.description,
    };
  });

  const stripeCalls: string[] = [];
  stubFetch(
    async (url) => {
      if (url.origin !== "https://api.stripe.com") return undefined;
      stripeCalls.push(url.pathname);
      if (url.pathname.startsWith("/v1/payment_intents/")) {
        return Response.json({
          id: "pi_0001",
          object: "payment_intent",
          latest_charge: "ch_0001",
        });
      }
      if (url.pathname.startsWith("/v1/accounts/")) {
        return Response.json({
          id: ACCOUNT_ID,
          object: "account",
          country: "US",
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
          requirements: { currently_due: [], disabled_reason: null, current_deadline: null },
        });
      }
      return Response.json({});
    },
    rest.route(),
  );

  return { env, rest, stripeCalls };
}

function openRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: "77777777-0000-4000-8000-000000000077",
    company_id: COMPANY_ID,
    conversation_id: CONVERSATION_ID,
    contact_id: "33333333-0000-4000-8000-000000000033",
    amount_cents: 25_000,
    currency: "usd",
    description: "Deposit for Tuesday",
    stripe_account_id: ACCOUNT_ID,
    stripe_payment_link_id: "plink_0001",
    public_link_id: "link-0001",
    status: "requested",
    paid_at: null,
    expires_at: "2026-09-01T00:00:00Z",
    ...overrides,
  };
}

function checkoutEvent(account: string, linkId = "plink_0001"): Stripe.Event {
  return {
    id: "evt_0001",
    object: "event",
    account,
    type: "checkout.session.completed",
    created: 1_754_000_000,
    data: {
      object: {
        id: "cs_0001",
        object: "checkout.session",
        payment_status: "paid",
        payment_link: linkId,
        payment_intent: "pi_0001",
        amount_total: 25_000,
      },
    },
  } as unknown as Stripe.Event;
}

describe("#224 a connected account's checkout", () => {
  it("marks the request paid and says so in the thread", async () => {
    const harness = buildHarness([openRequest()]);
    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));

    const [row] = harness.rest.rows("payment_requests");
    expect(row.status).toBe("paid");
    expect(row.amount_received_cents).toBe(25_000);
    // The charge id, read from the payment intent ON the connected account. It
    // is the only thing a later refund or dispute can be matched by.
    expect(row.stripe_charge_id).toBe("ch_0001");

    const events = harness.rest.rows("conversation_events");
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("payment_paid");
    // No actor: the customer did this, and stamping a crew member would put a
    // name against somebody else's action.
    expect(events[0].actor_user_id).toBeNull();
  });

  it("keeps the customer's original link open as a receipt after the webhook", async () => {
    const harness = buildHarness([openRequest()]);
    harness.rest.table("companies").insert("companies", { id: COMPANY_ID, name: "Northline Plumbing" });
    let revoked = false;
    harness.rest.rpc("api_revoke_public_link", () => {
      revoked = true;
    });
    harness.rest.rpc("api_resolve_public_link", () => revoked ? { ok: false, outcome: "revoked" } : {
      ok: true,
      outcome: "ok",
      company_id: COMPANY_ID,
      subject_id: harness.rest.rows("payment_requests")[0].id,
    });

    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));
    const receipt = await publicPaymentRoutes.request(`/pay/${"a".repeat(43)}`, {}, harness.env);
    expect(receipt.status).toBe(200);
    await expect(receipt.json()).resolves.toMatchObject({ state: "paid", pay_url: null });
  });

  /**
   * The security control. A hostile connected account naming another
   * workspace's payment link must change nothing at all.
   */
  it("ignores an event whose account is not the one the request was made on", async () => {
    const harness = buildHarness([openRequest()]);
    await processStripeEvent(harness.env, checkoutEvent(OTHER_ACCOUNT));

    expect(harness.rest.rows("payment_requests")[0].status).toBe("requested");
    expect(harness.rest.rows("conversation_events")).toHaveLength(0);
  });

  it("writes one timeline row however many times the event is delivered", async () => {
    const harness = buildHarness([openRequest()]);
    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));
    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));
    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));

    expect(harness.rest.rows("conversation_events")).toHaveLength(1);
  });

  it("does nothing for a session that has not actually been paid", async () => {
    const harness = buildHarness([openRequest()]);
    const event = checkoutEvent(ACCOUNT_ID);
    (event.data.object as { payment_status: string }).payment_status = "unpaid";
    await processStripeEvent(harness.env, event);

    expect(harness.rest.rows("payment_requests")[0].status).toBe("requested");
  });

  /**
   * The branch that keeps the two keyspaces apart. Without it a connected
   * account's checkout would reach `handleCheckoutCompleted`, which resolves a
   * workspace from a PLATFORM customer id — an id that does not exist on our
   * account at all.
   */
  it("never reaches the subscription handler", async () => {
    const harness = buildHarness([openRequest()]);
    await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));
    // The subscription path retrieves a Checkout Session and a Subscription.
    // The only Stripe call this path may make is the payment-intent read.
    expect(harness.stripeCalls).toEqual(["/v1/payment_intents/pi_0001"]);
  });
});

describe("#224 what happens after the money moved", () => {
  function refundEvent(account: string): Stripe.Event {
    return {
      id: "evt_refund",
      object: "event",
      account,
      type: "charge.refunded",
      created: 1_754_000_100,
      data: {
        object: { id: "ch_0001", object: "charge", amount_refunded: 25_000 },
      },
    } as unknown as Stripe.Event;
  }

  const ANSWER_BY = 1_755_000_000;

  function disputeEvent(account: string, step = "created", status = "needs_response"): Stripe.Event {
    return {
      id: `evt_dispute_${step}`,
      object: "event",
      account,
      type: `charge.dispute.${step}`,
      created: 1_754_000_200,
      // Stripe keeps the date on a dispute that was answered or has ended.
      data: { object: { id: "dp_0001", object: "dispute", charge: "ch_0001", status, evidence_details: { due_by: ANSWER_BY } } },
    } as unknown as Stripe.Event;
  }

  it("puts a refund in the thread, and leaves the request paid", async () => {
    const harness = buildHarness([
      openRequest({
        status: "paid",
        paid_at: "2026-08-01T00:00:00Z",
        stripe_charge_id: "ch_0001",
      }),
    ]);
    await processStripeEvent(harness.env, refundEvent(ACCOUNT_ID));

    const [row] = harness.rest.rows("payment_requests");
    // A refunded payment WAS paid. Collapsing that into the status would
    // destroy the fact the crew most needs.
    expect(row.status).toBe("paid");
    expect(Boolean(row.refunded_at)).toBe(true);
    expect(row.amount_refunded_cents).toBe(25_000);

    const events = harness.rest.rows("conversation_events");
    expect(events.map((event) => event.type)).toEqual(["payment_refunded"]);
  });

  it("puts a chargeback in the thread", async () => {
    const harness = buildHarness([
      openRequest({
        status: "paid",
        paid_at: "2026-08-01T00:00:00Z",
        stripe_charge_id: "ch_0001",
      }),
    ]);
    await processStripeEvent(harness.env, disputeEvent(ACCOUNT_ID));

    expect(Boolean(harness.rest.rows("payment_requests")[0].disputed_at)).toBe(true);
    expect(harness.rest.rows("conversation_events")[0].type).toBe("payment_disputed");
  });

  it.each([
    { status: "won", type: "payment_dispute_won", outcome: "dispute_won" },
    { status: "warning_closed", type: "payment_dispute_won", outcome: "dispute_won" },
    { status: "lost", type: "payment_dispute_lost", outcome: "dispute_lost" },
  ])("says until when to answer, and tells the crew how it ended: $status", async ({ status, type, outcome }) => {
    const harness = buildHarness([
      openRequest({ status: "paid", paid_at: "2026-08-01T00:00:00Z", stripe_charge_id: "ch_0001" }),
    ]);
    const request = () => harness.rest.rows("payment_requests")[0];
    await processStripeEvent(harness.env, disputeEvent(ACCOUNT_ID));
    expect(request().dispute_answer_by).toBe(new Date(ANSWER_BY * 1000).toISOString());

    // Answered: nothing is left to do, and nobody is told that.
    await processStripeEvent(harness.env, disputeEvent(ACCOUNT_ID, "updated", "under_review"));
    expect(request().dispute_answer_by).toBeNull();
    expect(alerted).toHaveBeenCalledOnce();

    await processStripeEvent(harness.env, disputeEvent(ACCOUNT_ID, "closed", status));
    expect(harness.rest.rows("conversation_events").map((event) => event.type)).toEqual(["payment_disputed", type]);
    expect(alerted.mock.calls.at(-1)?.[1]).toMatchObject({ outcome, amountCents: 25_000 });
  });

  it("ignores a refund from an account that does not own the charge", async () => {
    const harness = buildHarness([
      openRequest({
        status: "paid",
        paid_at: "2026-08-01T00:00:00Z",
        stripe_charge_id: "ch_0001",
      }),
    ]);
    await processStripeEvent(harness.env, refundEvent(OTHER_ACCOUNT));

    expect(Boolean(harness.rest.rows("payment_requests")[0].refunded_at)).toBe(false);
    expect(harness.rest.rows("conversation_events")).toHaveLength(0);
  });

  describe("#607 and the phones hear about all three", () => {
    const settled = () =>
      openRequest({
        status: "paid",
        paid_at: "2026-08-01T00:00:00Z",
        stripe_charge_id: "ch_0001",
      });

    it("alerts on a payment, a refund and a chargeback", async () => {
      // Option A put the three on an open screen. A crew on a job site is not
      // looking at one, and a chargeback is more time-sensitive than the
      // deposit that preceded it.
      const paid = buildHarness([openRequest()]);
      await processStripeEvent(paid.env, checkoutEvent(ACCOUNT_ID));
      const refunded = buildHarness([settled()]);
      await processStripeEvent(refunded.env, refundEvent(ACCOUNT_ID));
      const disputed = buildHarness([settled()]);
      await processStripeEvent(disputed.env, disputeEvent(ACCOUNT_ID));

      expect(alerted.mock.calls.map((call) => call[1].outcome)).toEqual([
        "paid",
        "refunded",
        "disputed",
      ]);
      expect(alerted.mock.calls[0][1]).toMatchObject({
        companyId: COMPANY_ID,
        conversationId: CONVERSATION_ID,
        paymentRequestId: "77777777-0000-4000-8000-000000000077",
        // The figure the THREAD will show, so a lock screen and a timeline
        // never quote two different numbers about one payment.
        amountCents: 25_000,
        currency: "usd",
        description: "Deposit for Tuesday",
      });
      // …and a refund narrates what went BACK, which is the number the timeline
      // renders for `payment_refunded`.
      expect(alerted.mock.calls[1][1].amountCents).toBe(25_000);
    });

    it("says nothing twice for a redelivered event", async () => {
      // The RPC resolves `already_paid` and returns before the alert, so a
      // Stripe redelivery cannot buzz the crew about the same deposit again.
      const harness = buildHarness([openRequest()]);
      await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));
      await processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID));

      expect(alerted).toHaveBeenCalledOnce();
    });

    it("does not fail the webhook when the alert cannot be delivered", async () => {
      // BEST-EFFORT BY CONTRACT. A thrown failure here would mark the Connect
      // event failed, and the redelivery would resolve `already_paid` and never
      // re-send the alert — so the retry could only re-fail. The money is
      // already recorded and the open thread already updated.
      alerted.mockRejectedValueOnce(new Error("every device token is dead"));
      const harness = buildHarness([openRequest()]);

      await expect(
        processStripeEvent(harness.env, checkoutEvent(ACCOUNT_ID)),
      ).resolves.toBeUndefined();
      expect(harness.rest.rows("conversation_events")).toHaveLength(1);
      expect(harness.rest.rows("payment_requests")[0].status).toBe("paid");
    });
  });
});

describe("#224 account.updated", () => {
  it("replaces the mirror wholesale", async () => {
    const harness = buildHarness();
    harness.rest.insert("stripe_connect_accounts", {
      company_id: COMPANY_ID,
      stripe_account_id: ACCOUNT_ID,
      country: "US",
      charges_enabled: false,
      details_submitted: false,
      // A stale reason that must NOT survive: left beside a fresh
      // charges_enabled it would read as restricted forever.
      disabled_reason: "requirements.past_due",
      requirements_due: ["external_account"],
    });

    await processStripeEvent(harness.env, {
      id: "evt_account",
      object: "event",
      account: ACCOUNT_ID,
      type: "account.updated",
      created: 1_754_000_300,
      data: {
        object: {
          id: ACCOUNT_ID,
          object: "account",
          country: "US",
          default_currency: "usd",
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
          requirements: {
            currently_due: [],
            disabled_reason: null,
            current_deadline: null,
          },
        },
      },
    } as unknown as Stripe.Event);

    const [row] = harness.rest.rows("stripe_connect_accounts");
    expect(row.charges_enabled).toBe(true);
    expect(row.disabled_reason).toBeNull();
    expect(row.requirements_due).toEqual([]);
  });

  it("does nothing for an account we hold no row for", async () => {
    const harness = buildHarness();
    await processStripeEvent(harness.env, {
      id: "evt_account_unknown",
      object: "event",
      account: "acct_never_seen",
      type: "account.updated",
      created: 1_754_000_400,
      data: { object: { id: "acct_never_seen", object: "account" } },
    } as unknown as Stripe.Event);

    expect(harness.rest.rows("stripe_connect_accounts")).toHaveLength(0);
  });
});
