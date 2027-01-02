/**
 * #224 — text-to-pay, and the four things that must never happen.
 *
 * 1. A payment request must not exist at Stripe for a send that was going to be
 *    refused anyway. An opted-out contact, a lapsed subscription, a suspended
 *    workspace — every one of those is decided BEFORE a link is minted, because
 *    a live payment link for a text that never went out is a page a homeowner
 *    can pay against a request nobody made.
 * 2. A workspace that cannot take a card must not be able to ask for one, and
 *    must be told exactly what is outstanding.
 * 3. A paid request must not be cancellable, and must not offer a Cancel that
 *    silently does nothing.
 * 4. The public page must not hand out a card form for money already taken.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, requireString, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { moneyOwedRoutes } from "./money-owed";
import { paymentAccountRoutes, paymentRequestRoutes, publicPaymentRoutes } from "./payments";

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const OWNER_ID = "10000000-aaaa-4000-8000-000000000001";
const CONVERSATION_ID = "22222222-0000-4000-8000-000000000022";
const CONTACT_ID = "33333333-0000-4000-8000-000000000033";
const NUMBER_ID = "44444444-0000-4000-8000-000000000044";
const ACCOUNT_ID = "acct_test_0001";
const MESSAGE_ID = "66666666-0000-4000-8000-000000000066";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

interface StripeCall {
  method: string;
  url: URL;
  form: URLSearchParams;
  headers: Headers;
}

/**
 * A far side for Stripe, recording every call.
 *
 * Recording is the point rather than a convenience: the first assertion this
 * suite makes is that a refused send reaches Stripe ZERO times, and that is only
 * observable by counting.
 */
function stripeRoute(calls: StripeCall[], overrides: Record<string, unknown> = {}): FetchRoute {
  return async (url, request) => {
    if (url.origin !== "https://api.stripe.com") return undefined;
    const body = await request.clone().text();
    calls.push({
      method: request.method,
      url,
      form: new URLSearchParams(body),
      headers: request.headers,
    });

    if (url.pathname.startsWith("/v1/accounts/acct_")) {
      return Response.json({
        id: ACCOUNT_ID,
        object: "account",
        country: "US",
        default_currency: "usd",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        requirements: { currently_due: [], disabled_reason: null, current_deadline: null },
        ...overrides,
      });
    }
    if (url.pathname === "/v1/payment_links") {
      return Response.json({
        id: "plink_0001",
        object: "payment_link",
        url: "https://buy.stripe.com/test_0001",
        active: true,
      });
    }
    if (url.pathname.startsWith("/v1/payment_links/")) {
      return Response.json({
        id: "plink_0001",
        object: "payment_link",
        url: "https://buy.stripe.com/test_0001",
        active: true,
      });
    }
    return Response.json({ id: "unexpected" });
  };
}

function buildHarness(options: {
  account?: Record<string, unknown> | null;
  accountOverrides?: Record<string, unknown>;
  locale?: "en" | "fr-CA";
  optedOut?: boolean;
  /** Stripe's answer to creating a connected account, when it refuses. */
  refuseAccountCreate?: string;
  requests?: Record<string, unknown>[];
  /** Finished work nobody has asked the money for (D338). */
  toBill?: Record<string, unknown>[];
  role?: "owner" | "admin" | "member" | "read_only" | "bookkeeper";
} = {}) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("companies");
  rest.table("profiles");
  rest.table("conversations");
  rest.table("contacts");
  rest.table("phone_numbers");
  rest.table("stripe_connect_accounts", {}, [["company_id"]]);
  rest.table("payment_requests", { status: "requested" });
  rest.table("quotes");
  rest.table("tasks");
  rest.table("public_links");
  rest.table("messages");
  rest.table("conversation_events");
  rest.table("audit_log");
  // The gates runPreSendGates consults on its way through. Empty means "nobody
  // has opted out and nothing is switched off", which is the ordinary case.
  rest.table("opt_outs");
  rest.table("feature_flag_overrides");
  rest.table("messaging_registrations");

  rest.insert("companies", { id: COMPANY_ID, name: "Northline Plumbing", country: "US", locale: options.locale, timezone: "America/Toronto" });
  // `profiles` has no email column; the owner's email is on the auth user.
  rest.insert("profiles", { id: OWNER_ID });
  rest.insert("contacts", { id: CONTACT_ID, company_id: COMPANY_ID, name: "Maria", address: null, timezone: null });
  rest.insert("phone_numbers", {
    id: NUMBER_ID,
    number_e164: "+14155550100",
    status: "active",
  });
  rest.insert("conversations", {
    id: CONVERSATION_ID,
    company_id: COMPANY_ID,
    contact_id: CONTACT_ID,
    phone_number_id: NUMBER_ID,
    contact_phone_e164: "+14155550199",
    // FakeRest does not resolve PostgREST embeds, so the joined shapes the
    // route selects are seeded on the row itself.
    phone_numbers: { number_e164: "+14155550100", status: "active" },
    companies: { name: "Northline Plumbing", timezone: "America/Toronto" },
  });
  if (options.account !== null) {
    rest.insert("stripe_connect_accounts", {
      company_id: COMPANY_ID,
      stripe_account_id: ACCOUNT_ID,
      country: "US",
      default_currency: "usd",
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
      disabled_reason: null,
      requirements_due: [],
      requirements_deadline: null,
      ...options.account,
    });
  }
  for (const row of options.requests ?? []) rest.insert("payment_requests", row);

  // The gates the send path asks about, answered as a workspace in good
  // standing unless a test says otherwise.
  rest.rpc("api_send_gates", () => ({
    subscription_active: true,
    aup_enforcement: "none",
    paused: false,
    registration_status: "approved",
  }));
  rest.rpc("api_evaluate_flags", () => ({}));
  rest.rpc("api_work_to_bill", () => options.toBill ?? []);
  rest.rpc("api_mint_public_link", () => "link-0001");
  rest.rpc("api_revoke_public_link", () => null);
  const queueText = (args: Record<string, unknown>) => {
    if (options.optedOut) {
      return { outcome: "opted_out" };
    }
    // The real RPC inserts the row atomically with the gate; the double has to
    // do the same, because the dispatch path immediately updates it by id.
    const message = rest.insert("messages", {
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      direction: "outbound",
      status: "queued",
      body: requireString(args.p_body ?? ""),
      segments: 1,
    });
    return { outcome: "queued", message };
  };
  rest.rpc("api_gate_public_link_send", queueText);
  rest.rpc("gate_outbound_send", queueText);

  const app = new Hono<AppEnv>();
  app.use("/v1/*", async (c, next) => {
    c.set("userId", OWNER_ID);
    c.set("companyId", COMPANY_ID);
    c.set("role", options.role ?? "owner");
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1", paymentAccountRoutes);
  app.route("/v1", paymentRequestRoutes);
  app.route("/v1", moneyOwedRoutes);
  app.route("/", publicPaymentRoutes);
  app.onError((error, c) => {
    if (error instanceof ApiError) return errorResponse(c, error.code, error.message, error.reference);
    return c.json({ error: { code: "internal_error", message: String(error) } }, 500);
  });

  const stripeCalls: StripeCall[] = [];
  const telnyx: FetchRoute = async (url) =>
    url.origin === "https://api.telnyx.com"
      ? Response.json({ data: { id: "telnyx-msg-0001", parts: 2 } })
      : undefined;
  const authUsers: FetchRoute = async (url) =>
    url.pathname.startsWith("/auth/v1/admin/users/")
      ? Response.json({ id: OWNER_ID, email: "owner@example.com" })
      : undefined;
  const refuseCreate: FetchRoute = async (url, request) =>
    options.refuseAccountCreate &&
    url.origin === "https://api.stripe.com" &&
    url.pathname === "/v1/accounts" &&
    request.method === "POST"
      ? Response.json(
          { error: { type: "invalid_request_error", message: options.refuseAccountCreate } },
          { status: 400 },
        )
      : undefined;
  stubFetch(refuseCreate, stripeRoute(stripeCalls, options.accountOverrides), telnyx, authUsers, rest.route());
  return {
    env,
    rest,
    stripeCalls,
    request: (path: string, init?: RequestInit) =>
      app.request(path, init, env),
  };
}

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-0001",
    },
    body: JSON.stringify(body),
  };
}

describe("#224 the account", () => {
  it("sets up Stripe with the owner's email from their sign-in", async () => {
    const harness = buildHarness({ account: null });
    const response = await harness.request("/v1/payments/account/onboarding", { method: "POST" });
    expect(response.status).toBe(200);
    const create = harness.stripeCalls.find(
      (call) => call.method === "POST" && call.url.pathname === "/v1/accounts",
    );
    expect(create?.form.get("email")).toBe("owner@example.com");
  });

  it("leads back to the phone app that opened Stripe's setup", async () => {
    const harness = buildHarness({ account: null });
    await harness.request("/v1/payments/account/onboarding?return_to=android", { method: "POST" });
    const link = harness.stripeCalls.find((call) => call.url.pathname === "/v1/account_links");
    expect(link?.form.get("return_url")).toBe(`${completeEnv().API_ORIGIN}/app-return/android`);
    expect(link?.form.get("refresh_url")).toBe(`${completeEnv().API_ORIGIN}/app-return/android`);
  });

  it("says payments are not open yet when Stripe's platform profile is unfinished", async () => {
    const harness = buildHarness({
      account: null,
      refuseAccountCreate:
        "You must complete your platform profile to use Connect and create live connected accounts.",
    });
    const response = await harness.request("/v1/payments/account/onboarding", { method: "POST" });
    expect(response.status).toBe(503);
    const body = await response.json<{ error: { code: string; message: string; message_key?: string } }>();
    expect(body.error.code).toBe("service_unavailable");
    expect(body.error.message).toMatch(/isn't open yet/);
    expect(body.error.message_key).toBe("apiRefusals.paymentByCardNotOpen");
  });

  it("still reports any other Stripe refusal as an error", async () => {
    const harness = buildHarness({ account: null, refuseAccountCreate: "Invalid email address." });
    const response = await harness.request("/v1/payments/account/onboarding", { method: "POST" });
    expect(response.status).toBe(500);
  });

  it("tells a workspace with no account exactly what to do", async () => {
    const harness = buildHarness({ account: null });
    const response = await harness.request("/v1/payments/account");
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.connected).toBe(false);
    expect(body.readiness).toBe("not_connected");
    expect(body.action).toBe("Set up payments");
    // #228: the key travels BESIDE the sentence. Both, on purpose — a phone
    // built before the keys renders `action` and has never heard of
    // `action_key`, and #339 puts those builds on real phones for months.
    expect(body.title_key).toBe("payments.payoutNotConnectedTitle");
    expect(body.detail_key).toBe("payments.payoutNotConnectedDetail");
    expect(body.action_key).toBe("payments.payoutActionSetUp");
  });

  it("nulls the action KEY wherever it nulls the action", async () => {
    /*
     * A sender sees the state and no button, because every action on this
     * object opens a screen they cannot reach. If the key survived while the
     * sentence was nulled, a client that prefers the key would draw exactly the
     * dead end the old one knew better than to draw.
     */
    // A member, so `scopeFor` answers "sender": no `billing.manage`.
    const harness = buildHarness({ account: null, role: "member" });
    const response = await harness.request("/v1/payments/account");
    const body = await response.json<Record<string, unknown>>();
    expect(body.action).toBeNull();
    expect(body.action_key).toBeNull();
    // The state itself still speaks: a workspace that cannot charge has to be
    // able to say so on every surface.
    expect(body.title_key).toBe("payments.payoutNotConnectedTitle");
  });

  it("returns a translatable refusal if the payments dashboard is unavailable before setup", async () => {
    const harness = buildHarness({ account: null });
    const response = await harness.request("/v1/payments/account/dashboard");
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { message_key: "apiRefusals.paymentsNotSetUp" },
    });
  });

  it("offers to finish setup for an unsubmitted account with past-due requirements", async () => {
    const harness = buildHarness({
      account: { charges_enabled: false, details_submitted: false },
      accountOverrides: {
        charges_enabled: false,
        details_submitted: false,
        requirements: {
          currently_due: ["external_account", "tos_acceptance.date", "tos_acceptance.ip"],
          disabled_reason: "requirements.past_due",
          current_deadline: null,
        },
      },
    });
    const response = await harness.request("/v1/payments/account");
    const body = await response.json<Record<string, unknown>>();
    expect(body.readiness).toBe("onboarding_incomplete");
    expect(body.action).toBe("Finish setting up");
    expect(body.action_key).toBe("payments.payoutActionFinish");
    expect(body.charges_enabled).toBe(false);
    expect(body.requirements_due).toEqual([
      "external_account",
      "tos_acceptance.date",
      "tos_acceptance.ip",
    ]);
  });

  /**
   * The mirror is the fallback, not the answer. A settings page that says "we
   * cannot reach Stripe" is a page nobody can act on; the last known state is
   * right almost always.
   */
  it("falls back to the stored mirror when Stripe is unreachable", async () => {
    const harness = buildHarness();
    stubFetch(
      async (url) => {
        if (url.origin === "https://api.stripe.com") {
          return new Response("upstream is down", { status: 500 });
        }
        return undefined;
      },
      harness.rest.route(),
    );
    const response = await harness.request("/v1/payments/account");
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.readiness).toBe("ready");
  });
});

/**
 * The gate on the readiness read, which is the one that decides whether the
 * feature reaches the person it was written for.
 *
 * It was `billing.manage` alone in the first cut, and that made the whole
 * feature invisible to a plain member: they hold `conversations.send` and not
 * `billing.manage`, so their composer could never learn whether payments were
 * on, so the "Ask for payment" control could never appear. On every thread.
 * Permanently.
 */
describe("#224 who may ask whether payments are on", () => {
  it("answers a member, because a member is who sends the request", async () => {
    const harness = buildHarness({ role: "member" });
    const response = await harness.request("/v1/payments/account");
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.readiness).toBe("ready");
    expect(body.currency).toBe("usd");
  });

  it("does not tell a member what the OWNER personally owes Stripe", async () => {
    const harness = buildHarness({
      role: "member",
      account: { charges_enabled: false, details_submitted: false },
      accountOverrides: {
        charges_enabled: false,
        details_submitted: false,
        requirements: {
          currently_due: ["individual.id_number"],
          disabled_reason: "requirements.past_due",
          current_deadline: null,
        },
      },
    });
    const body = await (await harness.request("/v1/payments/account")).json<Record<string, unknown>>();
    // Enough to decide whether to draw a control.
    expect(body.readiness).toBe("onboarding_incomplete");
    // And nothing about the owner's identity documents or the business's
    // standing with a payment processor.
    expect(body.requirements_due).toBeUndefined();
    expect(body.disabled_reason).toBeUndefined();
    expect(body.details_submitted).toBeUndefined();
    // No action either: every action leads to a screen they cannot open.
    expect(body.action).toBeNull();
  });

  it("names an admin no step that only the owner can take", async () => {
    const harness = buildHarness({
      role: "admin",
      account: { charges_enabled: false, details_submitted: false },
      accountOverrides: { charges_enabled: false, details_submitted: false },
    });
    const body = await (await harness.request("/v1/payments/account")).json<Record<string, unknown>>();
    expect(body.readiness).toBe("onboarding_incomplete");
    expect(body.action).toBeNull();
    expect(body.action_key).toBeNull();
  });

  it("gives the bookkeeper the whole object", async () => {
    const harness = buildHarness({ role: "bookkeeper" });
    const body = await (await harness.request("/v1/payments/account")).json<Record<string, unknown>>();
    expect(body.requirements_due).toEqual([]);
    expect(body.action).toBe("Open Stripe");
  });

  it("refuses a read-only observer, who neither sends nor does the books", async () => {
    const harness = buildHarness({ role: "read_only" });
    const response = await harness.request("/v1/payments/account");
    expect(response.status).toBe(403);
  });
});

describe("#224 asking for money", () => {
  it("refuses a workspace that has not connected, and says why", async () => {
    const harness = buildHarness({ account: null });
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 25_000, description: "Deposit" }),
    );
    expect(response.status).toBe(409);
    const body = await response.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("Set up payments in Settings");
    // Nothing was created at Stripe for a request that was never going to send.
    expect(harness.stripeCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("refuses an amount below Stripe's own floor before touching Stripe", async () => {
    const harness = buildHarness();
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 50, description: "Deposit" }),
    );
    expect(response.status).toBe(422);
    expect(
      harness.stripeCalls.filter((call) => call.url.pathname === "/v1/payment_links"),
    ).toHaveLength(0);
  });

  it("refuses the missed decimal", async () => {
    const harness = buildHarness();
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 4_500_000, description: "Full job" }),
    );
    expect(response.status).toBe(422);
  });

  /**
   * THE gate-order test. An opted-out contact is refused by the shared send
   * gate, and the refusal has to land before a payment link exists — otherwise
   * a person who asked to be left alone has a live page asking them for money.
   */
  it("creates nothing at Stripe when the contact has opted out", async () => {
    const harness = buildHarness({ optedOut: true });
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 25_000, description: "Deposit" }),
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    // The link may have been created before the gate ran — what must NOT
    // survive is an ACTIVE one. Either it was never made, or it was switched
    // off on the way out.
    const created = harness.stripeCalls.filter(
      (call) => call.url.pathname === "/v1/payment_links" && call.method === "POST",
    );
    const deactivated = harness.stripeCalls.filter(
      (call) =>
        call.url.pathname.startsWith("/v1/payment_links/") &&
        call.method === "POST" &&
        call.form.get("active") === "false",
    );
    expect(created).toHaveLength(deactivated.length);
    const rows = harness.rest.rows("payment_requests");
    for (const row of rows) expect(row.status).not.toBe("requested");
  });

  it("leaves nobody owing when the card link can't be made (D347)", async () => {
    const harness = buildHarness();
    const revoke = vi.fn();
    harness.rest.rpc("api_mint_public_link", () => "link-0001");
    harness.rest.rpc("api_revoke_public_link", revoke);
    stubFetch(
      async (url) => url.pathname === "/v1/payment_links"
        ? Response.json({ error: { message: "down" } }, { status: 500 })
        : undefined,
      stripeRoute([]),
      harness.rest.route(),
    );

    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 25_000, description: "Deposit" }),
    );

    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(harness.rest.rows("payment_requests").map((row) => row.status)).toEqual(["cancelled"]);
    expect(revoke).toHaveBeenCalledOnce();
  });

  it("mints a direct charge on the connected account with no platform fee", async () => {
    const harness = buildHarness();
    const mint = vi.fn(() => "link-0001");
    harness.rest.rpc("api_mint_public_link", mint);
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 25_000, description: "Deposit for Tuesday" }),
    );
    expect(response.status).toBe(201);
    const requestExpiry = new Date(String(harness.rest.rows("payment_requests")[0].expires_at));
    const receiptExpiry = new Date(requestExpiry.getTime() + 30 * 24 * 60 * 60 * 1000);
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ p_expires_at: receiptExpiry.toISOString() }));

    const create = harness.stripeCalls.find(
      (call) => call.url.pathname === "/v1/payment_links" && call.method === "POST",
    );
    expect(create).toBeDefined();
    // The whole liability decision, expressed as one header: the charge is
    // created ON the connected account, so the business is the merchant of
    // record and a chargeback settles against them.
    expect(create?.headers.get("Stripe-Account")).toBe(ACCOUNT_ID);
    // ZERO platform fee. If either of these ever appears, we are in the path of
    // somebody else's money and D133 has been reversed by accident.
    expect(create?.form.get("application_fee_amount")).toBeNull();
    expect(create?.form.has("transfer_data[destination]")).toBe(false);
    expect(create?.form.get("line_items[0][price_data][unit_amount]")).toBe("25000");
    expect(create?.form.get("line_items[0][price_data][currency]")).toBe("usd");
  });

  it("records the request and puts it on the timeline", async () => {
    const harness = buildHarness();
    await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payment-requests`,
      post({ amount_cents: 25_000, description: "Deposit for Tuesday" }),
    );
    const rows = harness.rest.rows("payment_requests");
    expect(rows).toHaveLength(1);
    expect(rows[0].amount_cents).toBe(25_000);
    expect(rows[0].stripe_account_id).toBe(ACCOUNT_ID);
    expect(rows[0].status).toBe("requested");

    const events = harness.rest.rows("conversation_events");
    expect(events.map((event) => event.type)).toContain("payment_requested");
  });
});

describe("#224 calling it off", () => {
  it("refuses to cancel one that is already paid", async () => {
    const harness = buildHarness({
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000055",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: ACCOUNT_ID,
          stripe_payment_link_id: "plink_0001",
          status: "paid",
          paid_at: "2026-08-01T00:00:00Z",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    const response = await harness.request(
      "/v1/payment-requests/55555555-0000-4000-8000-000000000055/cancel",
      { method: "POST" },
    );
    expect(response.status).toBe(409);
    const body = await response.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("A refund is made in your Stripe dashboard");
  });

  it("is idempotent on one that is already cancelled", async () => {
    const harness = buildHarness({
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000056",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: ACCOUNT_ID,
          status: "cancelled",
          cancelled_at: "2026-08-01T00:00:00Z",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    const response = await harness.request(
      "/v1/payment-requests/55555555-0000-4000-8000-000000000056/cancel",
      { method: "POST" },
    );
    expect(response.status).toBe(200);
  });

  it("deactivates checkout and keeps the cancelled page open", async () => {
    const requestId = "55555555-0000-4000-8000-000000000057";
    const harness = buildHarness({
      requests: [
        {
          id: requestId,
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: ACCOUNT_ID,
          stripe_payment_link_id: "plink_0001",
          public_link_id: "link-0001",
          status: "requested",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    let revoked = false;
    harness.rest.rpc("api_revoke_public_link", () => {
      revoked = true;
    });
    harness.rest.rpc("api_resolve_public_link", () => revoked ? { ok: false, outcome: "revoked" } : {
      ok: true,
      outcome: "ok",
      company_id: COMPANY_ID,
      subject_id: requestId,
    });
    const response = await harness.request(`/v1/payment-requests/${requestId}/cancel`, {
      method: "POST",
    });
    expect(response.status).toBe(200);
    const deactivate = harness.stripeCalls.find(
      (call) => call.url.pathname === "/v1/payment_links/plink_0001",
    );
    expect(deactivate?.form.get("active")).toBe("false");
    expect(deactivate?.headers.get("Stripe-Account")).toBe(ACCOUNT_ID);
    expect(harness.rest.rows("payment_requests")[0].status).toBe("cancelled");
    const receipt = await harness.request(`/pay/${"a".repeat(43)}`);
    expect(receipt.status).toBe(200);
    await expect(receipt.json()).resolves.toMatchObject({ state: "cancelled", pay_url: null });
  });

  it("the same cancel applied twice writes one thread event and calls Stripe once", async () => {
    const harness = buildHarness({
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000059",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: ACCOUNT_ID,
          stripe_payment_link_id: "plink_0002",
          public_link_id: "link-0002",
          status: "requested",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    const cancel = () =>
      harness.request("/v1/payment-requests/55555555-0000-4000-8000-000000000059/cancel", {
        method: "POST",
      });
    const cancelledEvents = () =>
      harness.rest.rows("conversation_events").filter((event) => event.type === "payment_cancelled");

    expect((await cancel()).status).toBe(200);
    expect(cancelledEvents()).toHaveLength(1);
    const stripeCalls = harness.stripeCalls.length;
    expect(stripeCalls).toBeGreaterThan(0);

    expect((await cancel()).status).toBe(200);
    expect(cancelledEvents(), "the thread was told twice").toHaveLength(1);
    expect(harness.stripeCalls, "Stripe was asked again").toHaveLength(stripeCalls);
  });

  it("reports a payment that settles during cancellation without recording a cancellation", async () => {
    const requestId = "55555555-0000-4000-8000-000000000060";
    const harness = buildHarness({
      requests: [{
        id: requestId,
        company_id: COMPANY_ID,
        conversation_id: CONVERSATION_ID,
        contact_id: CONTACT_ID,
        amount_cents: 25_000,
        currency: "usd",
        description: "Deposit",
        status: "requested",
        stripe_account_id: ACCOUNT_ID,
        stripe_payment_link_id: "plink_0001",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      }],
    });
    const vendorFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.url === "https://api.stripe.com/v1/payment_links/plink_0001" && request.method === "POST") {
        Object.assign(harness.rest.rows("payment_requests")[0], { status: "paid", paid_at: new Date().toISOString() });
      }
      return vendorFetch(request);
    });

    const response = await harness.request(`/v1/payment-requests/${requestId}/cancel`, { method: "POST" });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ state: "paid" });
    expect(harness.rest.rows("conversation_events")).toHaveLength(0);
  });

  it("refuses a request belonging to another workspace as a 404", async () => {
    const harness = buildHarness({
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000058",
          company_id: "99999999-0000-4000-8000-000000000099",
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: "acct_someone_else",
          status: "requested",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    const response = await harness.request("/v1/payment-requests/55555555-0000-4000-8000-000000000058/cancel", {
      method: "POST",
    });
    expect(response.status).toBe(404);
  });
});

describe("#224 the customer's page", () => {
  it("withholds a payment request when its conversation is trashed", async () => {
    const id = "55555555-0000-4000-8000-000000000059";
    const harness = buildHarness({
      requests: [{
        id,
        company_id: COMPANY_ID,
        conversation_id: CONVERSATION_ID,
        "conversations.deleted_at": "2026-08-01T00:00:00Z",
      }],
    });
    harness.rest.rpc("api_resolve_public_link", () => ({
      ok: true,
      company_id: COMPANY_ID,
      subject_id: id,
    }));

    const response = await harness.request(`/pay/${"a".repeat(43)}`);

    expect(response.status).toBe(404);
    expect(harness.stripeCalls).toHaveLength(0);
  });

  it("says the same thing for every failure", async () => {
    const harness = buildHarness();
    harness.rest.rpc("api_resolve_public_link", () => ({
      ok: false,
      outcome: "expired",
    }));
    const response = await harness.request("/pay/".concat("z".repeat(43)));
    expect(response.status).toBe(404);
    const body = await response.json<{ error: { message: string } }>();
    // The word "expired" may appear as a possibility, never as the verdict —
    // a holder who can tell expired from never-existed has an oracle (D75).
    expect(body.error.message).toContain("may have expired");
  });

  it.each([
    [{ status: "paid" }, { state: "paid", refunded: null, refunded_in_full: false }],
    [{ refunded_at: "2026-08-02T00:00:00Z", amount_refunded_cents: 10_000 }, { state: "refunded", refunded: "$100", refunded_in_full: false }],
    [{ refunded_at: "2026-08-02T00:00:00Z", amount_refunded_cents: 25_000 }, { state: "refunded", refunded: "$250", refunded_in_full: true }],
  ])("tells the customer what went back to them (%o)", async (fields, expected) => {
    const harness = buildHarness({
      requests: [{
        id: "55555555-0000-4000-8000-000000000055",
        company_id: COMPANY_ID,
        conversation_id: CONVERSATION_ID,
        contact_id: CONTACT_ID,
        amount_cents: 25_000,
        currency: "usd",
        description: "Deposit",
        stripe_account_id: ACCOUNT_ID,
        stripe_payment_link_id: "plink_0001",
        paid_at: "2026-08-01T00:00:00Z",
        expires_at: "2026-09-01T00:00:00Z",
        ...fields,
      }],
    });
    harness.rest.rpc("api_resolve_public_link", () => ({
      ok: true,
      company_id: COMPANY_ID,
      subject_id: "55555555-0000-4000-8000-000000000055",
    }));

    const response = await harness.request("/pay/".concat("a".repeat(43)));

    await expect(response.json()).resolves.toMatchObject(expected);
  });

  it("has the words for a receipt once it is paid, and the day on the customer's page", async () => {
    const row = {
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      contact_id: CONTACT_ID,
      amount_cents: 25_000,
      currency: "usd",
      description: "Deposit",
      expires_at: "2099-09-01T00:00:00Z",
    };
    const paid = { ...row, id: "55555555-0000-4000-8000-000000000055", status: "paid", paid_by: "cash", paid_at: "2026-08-01T02:00:00Z" };
    const harness = buildHarness({
      requests: [
        paid,
        { ...row, id: "55555555-0000-4000-8000-000000000056", status: "requested" },
        { ...paid, id: "55555555-0000-4000-8000-000000000057", refunded_at: "2026-08-02T00:00:00Z", amount_refunded_cents: 10_000 },
      ],
    });
    const list = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`);
    const { payment_requests: rows } = await list.json<{ payment_requests: { id: string; receipt_text: string | null }[] }>();
    expect(Object.fromEntries(rows.map(({ id, receipt_text }) => [id.slice(-2), receipt_text]))).toEqual({
      55: "Receipt from Northline Plumbing: $250 paid in cash on July 31, 2026 (Deposit). Thank you!",
      56: null,
      57: null,
    });

    harness.rest.rpc("api_resolve_public_link", () => ({ ok: true, company_id: COMPANY_ID, subject_id: paid.id }));
    const page = await harness.request("/pay/".concat("a".repeat(43)));
    await expect(page.json()).resolves.toMatchObject({ state: "paid", paid_on: "July 31, 2026" });
  });

  it("withholds the card form once the money is in", async () => {
    const harness = buildHarness({
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000055",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit",
          stripe_account_id: ACCOUNT_ID,
          stripe_payment_link_id: "plink_0001",
          status: "paid",
          paid_at: "2026-08-01T00:00:00Z",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    harness.rest.rpc("api_resolve_public_link", () => ({
      ok: true,
      outcome: "ok",
      company_id: COMPANY_ID,
      subject_type: "payment_request",
      subject_id: "55555555-0000-4000-8000-000000000055",
    }));
    const response = await harness.request("/pay/".concat("a".repeat(43)));
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.state).toBe("paid");
    expect(body.pay_url).toBeNull();
  });

  it.each([
    ["en", null, "$250"],
    ["fr-CA", null, "250 $"],
    ["en", "fr-CA", "250 $"],
  ] as const)("formats the amount for company %s and contact %s", async (locale, contactLocale, amount) => {
    const harness = buildHarness({
      locale,
      requests: [
        {
          id: "55555555-0000-4000-8000-000000000057",
          company_id: COMPANY_ID,
          conversation_id: CONVERSATION_ID,
          contact_id: CONTACT_ID,
          contact: contactLocale === null ? null : { locale: contactLocale },
          amount_cents: 25_000,
          currency: "usd",
          description: "Deposit for Tuesday",
          stripe_account_id: ACCOUNT_ID,
          stripe_payment_link_id: "plink_0001",
          status: "requested",
          expires_at: "2026-09-01T00:00:00Z",
        },
      ],
    });
    harness.rest.rpc("api_resolve_public_link", () => ({
      ok: true,
      outcome: "ok",
      company_id: COMPANY_ID,
      subject_type: "payment_request",
      subject_id: "55555555-0000-4000-8000-000000000057",
    }));
    const response = await harness.request("/pay/".concat("b".repeat(43)));
    const body = await response.json<Record<string, unknown>>();
    expect(body.business_name).toBe("Northline Plumbing");
    expect(body.amount).toBe(amount);
    expect(body.locale).toBe(contactLocale ?? locale);
    expect(body.pay_url).toBe("https://buy.stripe.com/test_0001");
    // The customer's own details are NOT on a page that lives in SMS logs and
    // browser history. They already know them; putting them here adds only risk.
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("Maria");
    expect(serialized).not.toContain("4155550199");
  });
});

describe("what customers owe (D259)", () => {
  const REQUEST_ID = "55555555-0000-4000-8000-000000000228";
  const owed = (fields: Record<string, unknown> = {}) => ({
    id: REQUEST_ID,
    company_id: COMPANY_ID,
    conversation_id: CONVERSATION_ID,
    contact_id: CONTACT_ID,
    message_id: MESSAGE_ID,
    amount_cents: 45_000,
    currency: "usd",
    description: "Deck stain",
    stripe_account_id: ACCOUNT_ID,
    stripe_payment_link_id: "plink_0001",
    status: "requested",
    paid_at: null,
    paid_by: null,
    reminded_at: null,
    created_at: "2026-07-01T00:00:00Z",
    expires_at: "2026-07-15T00:00:00Z",
    conversations: { phone_number_id: NUMBER_ID, deleted_at: null, purged_at: null },
    contact: { name: "Maria", phone_e164: "+14155550199" },
    ...fields,
  });
  const QUOTE_ID = "55555555-0000-4000-8000-000000000338";
  const stored = (harness: ReturnType<typeof buildHarness>) => harness.rest.rows("payment_requests")[0];
  const told = (harness: ReturnType<typeof buildHarness>) => harness.rest.rows("conversation_events");
  const linkUpdates = (harness: ReturnType<typeof buildHarness>) =>
    harness.stripeCalls
      .filter((call) => call.url.pathname === "/v1/payment_links/plink_0001" && call.method === "POST")
      .map((call) => call.form.get("active"));

  it("lists what isn't settled with who owes it and the total, a link that ran out included", async () => {
    const harness = buildHarness({
      requests: [
        owed({ status: "expired" }),
        owed({ id: "55555555-0000-4000-8000-000000000229", amount_cents: 5000, created_at: "2026-07-02T00:00:00Z" }),
        owed({ id: "55555555-0000-4000-8000-000000000230", status: "paid", paid_at: "2026-07-02T00:00:00Z" }),
        owed({ id: "55555555-0000-4000-8000-000000000231", status: "cancelled" }),
      ],
    });
    const response = await harness.request("/v1/payment-requests");
    expect(response.status).toBe(200);
    const body = await response.json<{ data: Record<string, unknown>[]; totals: unknown }>();
    expect(body.data.map((row) => row.amount_cents)).toEqual([45_000, 5000]);
    expect(body.data[0]).toMatchObject({
      contact: { name: "Maria" },
      allowed_actions: ["mark_paid", "remind", "cancel"],
    });
    expect(body.data[0]).not.toHaveProperty("conversations");
    expect(body.totals).toEqual([{ currency: "usd", amount_cents: 50_000 }]);
  });

  it("says when the text asking for it never arrived", async () => {
    const text = { message_id: MESSAGE_ID, message: { status: "failed", error_reason: "content_blocked", error_code: "40002" } };
    const harness = buildHarness({
      requests: [
        owed(text),
        owed({ ...text, id: "55555555-0000-4000-8000-000000000229", status: "expired" }),
      ],
    });
    const response = await harness.request("/v1/payment-requests");
    const { data } = await response.json<{ data: Record<string, unknown>[] }>();
    expect(data.map((row) => row.failed_text)).toEqual([{ message_id: MESSAGE_ID, send_again: true }, null]);
    expect(data[0]).not.toHaveProperty("message");
  });

  it("says when a reminder about it never arrived, also once it is late", async () => {
    const lost = {
      reminder_message_id: MESSAGE_ID,
      reminder: { status: "failed", error_reason: "unreachable", error_code: "40012", created_at: new Date().toISOString() },
    };
    const harness = buildHarness({
      requests: [owed(lost), owed({ ...lost, id: "55555555-0000-4000-8000-000000000229", status: "expired" })],
    });
    const response = await harness.request("/v1/payment-requests");
    const { data } = await response.json<{ data: Record<string, unknown>[] }>();
    for (const row of data) {
      expect(row.failed_text).toEqual({ message_id: MESSAGE_ID, send_again: false, reminder: true });
      expect(row).not.toHaveProperty("reminder_message_id");
    }
    expect(data).toHaveLength(2);
  });

  it("says until when a dispute is to be answered, to whoever can do something about it, and how it ended (D365)", async () => {
    const soon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const taken = {
      status: "paid", paid_at: "2026-07-02T00:00:00Z", disputed_at: "2026-08-01T00:00:00Z",
      dispute_answer_by: null, dispute_outcome: null, dispute_closed_at: null,
    };
    const read = async (fields: Record<string, unknown>, role: "owner" | "member" = "owner") => {
      const harness = buildHarness({ requests: [owed({ ...taken, ...fields })], role });
      harness.rest.rpc("member_number_levels", () => []);
      const listed = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`);
      return (await listed.json<{ payment_requests: Record<string, unknown>[] }>()).payment_requests[0];
    };
    await expect(read({ dispute_answer_by: soon })).resolves.toMatchObject({
      state: "disputed",
      disputed_at: taken.disputed_at,
      dispute: { answer_by: soon, outcome: null, closed_at: null },
      allowed_actions: ["answer_dispute", "export_history"],
    });
    await expect(read({ dispute_answer_by: soon }, "member")).resolves.toMatchObject({ state: "disputed", allowed_actions: [] });
    await expect(read({ dispute_answer_by: "2026-08-10T00:00:00Z" })).resolves.toMatchObject({
      dispute: { answer_by: null, outcome: null },
      allowed_actions: [],
    });
    const closed = { dispute_closed_at: "2026-09-01T00:00:00Z" };
    await expect(read({ ...closed, dispute_outcome: "won" })).resolves.toMatchObject({
      state: "paid",
      disputed_at: null,
      dispute: { answer_by: null, outcome: "won", closed_at: closed.dispute_closed_at },
    });
    await expect(read({ ...closed, dispute_outcome: "lost" })).resolves.toMatchObject({
      state: "disputed",
      disputed_at: taken.disputed_at,
      dispute: { outcome: "lost" },
    });
  });

  it("lists the disputes to answer, apart from what is owed, for whoever can answer them (D365)", async () => {
    const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    const taken = { status: "paid", paid_at: "2026-07-02T00:00:00Z", disputed_at: "2026-08-01T00:00:00Z" };
    const soonest = inDays(2);
    const requests = [
      owed(),
      owed({ ...taken, id: "55555555-0000-4000-8000-000000000229", dispute_answer_by: inDays(9) }),
      owed({ ...taken, id: "55555555-0000-4000-8000-000000000230", dispute_answer_by: soonest }),
      owed({ ...taken, id: "55555555-0000-4000-8000-000000000231", dispute_answer_by: inDays(-1) }),
    ];
    const read = async (role: "owner" | "member") => {
      const harness = buildHarness({ requests: structuredClone(requests), role });
      harness.rest.rpc("member_number_levels", () => []);
      const response = await harness.request("/v1/payment-requests");
      return response.json<{ data: { id: string }[]; to_answer: { id: string; contact: unknown }[]; totals: unknown }>();
    };
    const owner = await read("owner");
    expect(owner.to_answer.map((row) => row.id.slice(-3))).toEqual(["230", "229"]);
    expect(owner.to_answer[0]).toMatchObject({ contact: { name: "Maria" }, dispute: { answer_by: soonest } });
    expect(owner.data.map((row) => row.id.slice(-3))).toEqual(["228"]);
    expect(owner.totals).toEqual([{ currency: "usd", amount_cents: 45_000 }]);
    expect((await read("member")).to_answer).toEqual([]);
  });

  it("marks one paid by hand, stops the link and says how in the thread", async () => {
    const harness = buildHarness({ requests: [owed()], role: "member" });
    harness.rest.rpc("member_number_levels", () => []);
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/paid`, post({ paid_by: "cash" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ state: "paid", paid_by: "cash", allowed_actions: ["mark_unpaid"] });
    expect(stored(harness)).toMatchObject({ status: "paid", amount_received_cents: 45_000 });
    expect(linkUpdates(harness)).toEqual(["false"]);
    expect(told(harness)).toEqual([
      expect.objectContaining({ type: "payment_paid", actor_user_id: OWNER_ID, payload: expect.objectContaining({ paid_by: "cash" }) }),
    ]);

    // A second press changes nothing and tells nobody again.
    const again = await harness.request(`/v1/payment-requests/${REQUEST_ID}/paid`, post({ paid_by: "cheque" }));
    await expect(again.json()).resolves.toMatchObject({ paid_by: "cash" });
    expect(told(harness)).toHaveLength(1);
  });

  it("takes that back, and the link works again", async () => {
    const harness = buildHarness({ requests: [owed({ status: "paid", paid_at: "2026-07-02T00:00:00Z", paid_by: "cash" })] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
    await expect(response.json()).resolves.toMatchObject({ state: "requested", paid_by: null, paid_at: null });
    expect(linkUpdates(harness)).toEqual(["true"]);
  });

  it("D338: what was only written down against a quote goes, so the quote is to bill again", async () => {
    const written = { status: "paid", paid_at: "2026-07-02T00:00:00Z", paid_by: "cash", quote_id: QUOTE_ID, message_id: null, stripe_payment_link_id: null };
    const harness = buildHarness({ requests: [owed(written)] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
    await expect(response.json()).resolves.toMatchObject({ id: REQUEST_ID, state: "cancelled", paid_by: null });
    expect(stored(harness)).toBeUndefined();
    expect(told(harness)).toEqual([expect.objectContaining({ type: "payment_requested", payload: expect.objectContaining({ reopened: true }) })]);

    // The customer was texted about this one, so they still owe it.
    const asked = buildHarness({ requests: [owed({ ...written, reminded_at: "2026-07-01T00:00:00Z" })] });
    await asked.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
    expect(stored(asked)).toMatchObject({ status: "requested", paid_by: null });
  });

  it("takes back \"No longer owed\", and the link works again", async () => {
    const dropped = { status: "cancelled", cancelled_at: "2026-07-02T00:00:00Z", cancelled_by: OWNER_ID };
    const harness = buildHarness({ requests: [owed(dropped)] });
    const listed = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`);
    await expect(listed.json()).resolves.toMatchObject({ payment_requests: [{ state: "cancelled", allowed_actions: ["mark_unpaid"] }] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
    await expect(response.json()).resolves.toMatchObject({ state: "requested", cancelled_at: null });
    expect(stored(harness)).toMatchObject({ status: "requested", cancelled_by: null });
    expect(linkUpdates(harness)).toEqual(["true"]);
    expect(told(harness)).toEqual([expect.objectContaining({ type: "payment_requested", payload: expect.objectContaining({ reopened: true }) })]);

    // Its text never went out, so nobody called it off and there is nothing to put back.
    const unsent = buildHarness({ requests: [owed({ ...dropped, cancelled_by: null })] });
    const refused = await unsent.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
    expect(refused.status).toBe(409);
    expect(stored(unsent).status).toBe("cancelled");
  });

  it("never reopens a card payment", async () => {
    for (const paidBy of ["card", null]) {
      const harness = buildHarness({ requests: [owed({ status: "paid", paid_at: "2026-07-02T00:00:00Z", paid_by: paidBy })] });
      const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/unpaid`, post({}));
      expect(response.status).toBe(409);
      expect(stored(harness).status).toBe("paid");
    }
  });

  it("refuses to call a cancelled one paid", async () => {
    const harness = buildHarness({ requests: [owed({ status: "cancelled" })] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/paid`, post({ paid_by: "cash" }));
    expect(response.status).toBe(409);
  });

  it("writes down money already taken, without Stripe and without a text", async () => {
    const harness = buildHarness({ account: null });
    const record = { id: REQUEST_ID, amount_cents: 20_000, description: "Gutter repair", paid_by: "transfer" };
    const response = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payments`, post(record));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ state: "paid", currency: "usd", paid_by: "transfer" });
    expect(harness.rest.rows("messages")).toEqual([]);
    expect(harness.stripeCalls).toEqual([]);

    const twice = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payments`, post(record));
    expect(twice.status).toBe(200);
    expect(harness.rest.rows("payment_requests")).toHaveLength(1);
    expect(told(harness)).toHaveLength(1);
  });

  it("writes down an amount still owed", async () => {
    const harness = buildHarness({ account: null });
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payments`,
      post({ id: REQUEST_ID, amount_cents: 20_000, description: "Gutter repair", paid_by: null }),
    );
    await expect(response.json()).resolves.toMatchObject({ state: "requested", allowed_actions: ["mark_paid", "remind", "cancel"] });
    expect(told(harness)[0]).toMatchObject({ type: "payment_requested", payload: { written_down: true } });
  });

  describe("finished work nobody asked the money for (D338)", () => {
    const work = {
      quote_id: QUOTE_ID, task_id: "55555555-0000-4000-8000-000000000339", conversation_id: CONVERSATION_ID, contact_id: CONTACT_ID,
      phone_number_id: NUMBER_ID, amount_cents: 25_000, currency: "usd", description: "Deck stain", done_at: "2026-07-01T00:00:00Z",
    };

    it("is listed with who it was for, beside what was asked for", async () => {
      const harness = buildHarness({ requests: [owed()], toBill: [work] });
      const body = await (await harness.request("/v1/payment-requests")).json<Record<string, unknown>>();
      const { phone_number_id: _line, ...shown } = work;
      expect(body.to_bill).toEqual([{ ...shown, can_ask: true, contact: expect.objectContaining({ name: "Maria" }) }]);
      // Apps from before it add up what they can show.
      expect(body.totals).toEqual([{ currency: "usd", amount_cents: 45_000 }]);
    });

    it("can only be looked at by somebody who can't text the customer", async () => {
      const harness = buildHarness({ role: "read_only", toBill: [work] });
      harness.rest.rpc("member_number_levels", () => []);
      const body = await (await harness.request("/v1/payment-requests")).json<Record<string, unknown>>();
      expect(body.to_bill).toMatchObject([{ can_ask: false }]);
    });

    it("is what a payment says it is for, whether it was asked for or written down", async () => {
      const harness = buildHarness();
      harness.rest.insert("quotes", { id: QUOTE_ID, company_id: COMPANY_ID, conversation_id: CONVERSATION_ID });
      const written = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payments`,
        post({ id: REQUEST_ID, amount_cents: 5000, description: "Deck stain", paid_by: "cash", quote_id: QUOTE_ID }));
      expect(written.status).toBe(201);
      const asked = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`,
        post({ amount_cents: 20_000, description: "Deck stain", quote_id: QUOTE_ID }));
      expect(asked.status, await asked.clone().text()).toBe(201);
      expect(harness.rest.rows("payment_requests").map((row) => row.quote_id)).toEqual([QUOTE_ID, QUOTE_ID]);
    });

    it("is for nothing in particular when the quote is null", async () => {
      const harness = buildHarness();
      const written = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payments`,
        post({ id: REQUEST_ID, amount_cents: 5000, description: "Deposit", paid_by: null, quote_id: null }));
      const asked = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`,
        post({ amount_cents: 20_000, description: "Deposit", quote_id: null }));
      expect([written.status, asked.status]).toEqual([201, 201]);
      expect(harness.rest.rows("payment_requests").map((row) => row.quote_id)).toEqual([null, null]);
    });

    it("can't be another customer's quote", async () => {
      const harness = buildHarness();
      harness.rest.insert("quotes", { id: QUOTE_ID, company_id: COMPANY_ID, conversation_id: "55555555-0000-4000-8000-000000000340" });
      for (const [path, body] of [
        ["payments", { id: REQUEST_ID, amount_cents: 5000, description: "Deck stain", paid_by: "cash", quote_id: QUOTE_ID }],
        ["payment-requests", { amount_cents: 5000, description: "Deck stain", quote_id: QUOTE_ID }],
      ] as const) {
        const response = await harness.request(`/v1/conversations/${CONVERSATION_ID}/${path}`, post(body));
        expect(response.status).toBe(404);
      }
      expect(harness.rest.rows("payment_requests")).toEqual([]);
      expect(harness.stripeCalls).toEqual([]);
    });

    it("can be a task nobody quoted, of this customer and of no other (D345)", async () => {
      const taskId = "55555555-0000-4000-8000-000000000345";
      for (const [about, status] of [
        [{ conversation_id: CONVERSATION_ID, contact_id: null }, 201],
        [{ conversation_id: null, contact_id: CONTACT_ID }, 201],
        [{ conversation_id: "55555555-0000-4000-8000-000000000340", contact_id: null }, 404],
        [{ conversation_id: null, contact_id: null }, 404],
        [{ conversation_id: CONVERSATION_ID, contact_id: null, deleted_at: "2026-07-01T00:00:00Z" }, 404],
      ] as const) {
        const harness = buildHarness();
        harness.rest.insert("tasks", { id: taskId, company_id: COMPANY_ID, deleted_at: null, ...about });
        const written = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payments`,
          post({ id: REQUEST_ID, amount_cents: 5000, description: "Deck stain", paid_by: "cash", task_id: taskId }));
        const asked = await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`,
          post({ amount_cents: 20_000, description: "Deck stain", task_id: taskId }));
        expect([written.status, asked.status], JSON.stringify(about)).toEqual([status, status]);
        expect(harness.rest.rows("payment_requests").map((row) => row.task_id)).toEqual(status === 201 ? [taskId, taskId] : []);
      }
    });
  });

  describe("what a new payment is most likely for (D345)", () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    async function workDone({ done = 2, asked, quoted, role }: { done?: number; asked?: Record<string, unknown>; quoted?: string; role?: "read_only" } = {}) {
      const harness = buildHarness({ role, requests: asked && [{ ...owed(), id: REQUEST_ID, ...asked }] });
      harness.rest.rpc("member_number_levels", () => []);
      const at = daysAgo(done);
      for (const [id, title, when] of [["older", "Seal the driveway", daysAgo(done + 1)], ["last", "Replace the blower motor", at]] as const) {
        harness.rest.insert("tasks", {
          id, title, company_id: COMPANY_ID, conversation_id: CONVERSATION_ID, message_id: "asked-for-it", independent_source: false,
          deleted_at: null, task_done_at: when, done_state: when,
        });
      }
      if (quoted) harness.rest.insert("quotes", { id: QUOTE_ID, company_id: COMPANY_ID, message_id: "asked-for-it", status: quoted });
      const body = await (await harness.request(`/v1/conversations/${CONVERSATION_ID}/payment-requests`)).json<{ work_done: unknown }>();
      return body.work_done;
    }

    it("is the work finished last", async () => {
      await expect(workDone()).resolves.toEqual({ task_id: "last", title: "Replace the blower motor" });
      await expect(workDone({ quoted: "declined" })).resolves.toMatchObject({ task_id: "last" });
      await expect(workDone({ asked: { created_at: daysAgo(3) } })).resolves.toMatchObject({ task_id: "last" });
      await expect(workDone({ asked: { created_at: daysAgo(1), quote_id: QUOTE_ID } })).resolves.toMatchObject({ task_id: "last" });
      await expect(workDone({ asked: { created_at: daysAgo(1), task_id: "other" } })).resolves.toMatchObject({ task_id: "last" });
      // A text that never went out asked nobody for anything.
      await expect(workDone({ asked: { created_at: daysAgo(1), status: "cancelled", cancelled_by: null } })).resolves.toMatchObject({ task_id: "last" });
    });

    it("is nothing in particular once it was asked for, was quoted or is long done", async () => {
      await expect(workDone({ asked: { created_at: daysAgo(1) } })).resolves.toBeNull();
      await expect(workDone({ quoted: "accepted" })).resolves.toBeNull();
      await expect(workDone({ done: 15 })).resolves.toBeNull();
      await expect(workDone({ role: "read_only" })).resolves.toBeNull();
    });
  });

  it("refuses an amount of nothing", async () => {
    const harness = buildHarness();
    const response = await harness.request(
      `/v1/conversations/${CONVERSATION_ID}/payments`,
      post({ id: REQUEST_ID, amount_cents: 0, description: "Gutter repair", paid_by: "cash" }),
    );
    expect(response.status).toBe(422);
  });

  it("reminds the customer with a link that works, and not twice in a day", async () => {
    const harness = buildHarness({ requests: [owed({ status: "expired" })] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/remind`, post({}));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ state: "requested", allowed_actions: ["mark_paid", "cancel"] });
    const [text] = harness.rest.rows("messages");
    expect(text.body).toContain("a reminder that $450 for Deck stain is still unpaid");
    expect(text.body).toContain("/pay/");
    expect(stored(harness).reminder_message_id).toBe(text.id);

    const again = await harness.request(`/v1/payment-requests/${REQUEST_ID}/remind`, post({}));
    expect(again.status).toBe(409);
    expect(harness.rest.rows("messages")).toHaveLength(1);
  });

  it("reminds without a link when the business can't take cards", async () => {
    const harness = buildHarness({ account: null, requests: [owed({ stripe_account_id: null, stripe_payment_link_id: null })] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/remind`, post({}));
    expect(response.status).toBe(200);
    expect(harness.rest.rows("messages")[0].body).not.toContain("http");
  });

  it("puts a card link on money written down by hand when it reminds", async () => {
    const harness = buildHarness({ requests: [owed({ message_id: null, stripe_account_id: null, stripe_payment_link_id: null })] });
    await harness.request(`/v1/payment-requests/${REQUEST_ID}/remind`, post({}));
    expect(stored(harness)).toMatchObject({ stripe_account_id: ACCOUNT_ID, stripe_payment_link_id: "plink_0001" });
    expect(harness.rest.rows("messages")[0].body).toContain("/pay/");
  });

  it("doesn't remind an opted-out customer, and leaves the reminder to be sent later", async () => {
    const harness = buildHarness({ optedOut: true, requests: [owed()] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/remind`, post({}));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(stored(harness).reminded_at).toBeNull();
  });

  it("calls off one whose link ran out", async () => {
    const harness = buildHarness({ requests: [owed({ status: "expired" })] });
    const response = await harness.request(`/v1/payment-requests/${REQUEST_ID}/cancel`, post({}));
    await expect(response.json()).resolves.toMatchObject({ state: "cancelled" });
  });
});
