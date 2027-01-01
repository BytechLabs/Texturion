import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { runQuoteReminderJob } from "../messaging/quote-reminders";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, requireString, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { quotesRoutes } from "./quotes";

/**
 * #287 — sending a quote SENDS IT.
 *
 * ## Why this file exists, in the words of the bug it is here to stop
 *
 * The send route used to mint two link tokens and return them for "whoever
 * composes the text". Nobody composed it: all three clients called send, took
 * the tokens and dropped them. The row flipped to `sent`, the strip read
 * "Waiting", the outstanding queue filled up with prices — and the customer
 * received nothing at all. It reached production.
 *
 * The only test the send had asserted a CAPABILITY: that a bookkeeper is
 * refused. Everything about whether a text existed was unasserted, which is
 * why a route that sent nothing looked finished. So the first assertion here is
 * the one nobody wrote: a message exists, and it carries the link.
 *
 * The harness is the payment ask's, because the two paths are now the same
 * pipeline and a second style of faking it would drift from the first.
 */

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const CONVERSATION_ID = "33333333-3333-4333-8333-333333333333";
const CONTACT_ID = "44444444-4444-4444-8444-444444444444";
const NUMBER_ID = "55555555-5555-4555-8555-555555555555";
const QUOTE_ID = "66666666-6666-4666-8666-666666666666";
const MESSAGE_ID = "77777777-7777-4777-8777-777777777777";

function buildHarness(
  options: { optedOut?: boolean; carrierDown?: boolean; numberStatus?: string; quote?: Record<string, unknown> } = {},
) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("companies");
  rest.table("conversations");
  rest.table("contacts");
  rest.table("phone_numbers");
  rest.table("quotes");
  rest.table("public_links");
  rest.table("messages");
  rest.table("conversation_events");
  rest.table("audit_log");
  // The gates runPreSendGates consults. Empty means "nobody has opted out and
  // nothing is switched off", which is the ordinary case.
  rest.table("opt_outs");
  rest.table("feature_flag_overrides");
  rest.table("messaging_registrations");

  rest.insert("companies", { id: COMPANY_ID, name: "Northline Plumbing", country: "US" });
  rest.insert("contacts", { id: CONTACT_ID, name: "Maria" });
  rest.insert("phone_numbers", {
    id: NUMBER_ID,
    number_e164: "+14155550100",
    status: options.numberStatus ?? "active",
  });
  rest.insert("conversations", {
    id: CONVERSATION_ID,
    company_id: COMPANY_ID,
    contact_id: CONTACT_ID,
    phone_number_id: NUMBER_ID,
    contact_phone_e164: "+14155550199",
    // FakeRest does not resolve PostgREST embeds, so the joined shapes the
    // route selects are seeded on the row itself.
    phone_numbers: {
      number_e164: "+14155550100",
      status: options.numberStatus ?? "active",
    },
    companies: { name: "Northline Plumbing", owner_user_id: OWNER_ID },
  });
  rest.insert("quotes", {
    id: QUOTE_ID,
    company_id: COMPANY_ID,
    conversation_id: CONVERSATION_ID,
    contact_id: CONTACT_ID,
    amount_cents: 45_000,
    currency: "usd",
    description: "Replace the water heater",
    status: "draft",
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    sent_at: null,
    viewed_at: null,
    decided_at: null,
    updated_at: new Date().toISOString(),
    message_id: null,
    reminded_at: null,
    replaces_quote_id: null,
    auto_remind: false,
    next_reminder_at: null,
    conversations: { contact_phone_e164: "+14155550199", contacts: null },
    ...options.quote,
  });

  rest.rpc("api_send_gates", () => ({
    subscription_active: true,
    aup_enforcement: "none",
    paused: false,
    registration_status: "approved",
  }));
  rest.rpc("api_evaluate_flags", () => ({}));
  rest.rpc("api_mint_public_link", () => "link-token-0001");
  rest.rpc("api_revoke_public_link", () => null);
  const gates: Record<string, unknown>[] = [];
  rest.rpc("api_gate_public_link_send", (args) => {
    gates.push(args);
    if (options.optedOut) return { outcome: "opted_out" };
    // The real RPC inserts the row atomically with the gate; the double does
    // the same, because dispatch immediately updates it by id.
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
  });

  const app = new Hono<AppEnv>();
  app.use("/v1/*", async (c, next) => {
    c.set("userId", OWNER_ID);
    c.set("companyId", COMPANY_ID);
    c.set("role", "owner");
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1", quotesRoutes);
  app.onError((error, c) => {
    if (error instanceof ApiError) return errorResponse(c, error.code, error.message);
    return c.json({ error: { code: "internal_error", message: String(error) } }, 500);
  });

  const telnyxCalls: { text: string }[] = [];
  const telnyx: FetchRoute = async (url, request) => {
    if (url.origin !== "https://api.telnyx.com") return undefined;
    telnyxCalls.push(await request.json<{ text: string }>());
    if (options.carrierDown) return Response.json({ errors: [{ code: "10015", title: "Bad request" }] }, { status: 400 });
    return Response.json({ data: { id: "telnyx-msg-0001", parts: 2 } });
  };
  stubFetch(telnyx, rest.route());

  return {
    env,
    rest,
    telnyxCalls,
    gates,
    send: () => post("send"),
    remind: () => post("remind"),
    reminders: (on: boolean) => post("reminders", { on }),
  };

  function post(action: string, body?: unknown) {
    return app.request(
      `/v1/quotes/${QUOTE_ID}/${action}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
      env,
    );
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("#287 POST /quotes/:id/send", () => {
  it("stores the quote text with a placeholder for the customer link", async () => {
    // THE ASSERTION NOBODY WROTE. The route returned 200 and marked the row
    // sent while no message existed, and every test passed.
    const harness = buildHarness();
    const response = await harness.send();
    expect(response.status).toBe(200);

    const messages = harness.rest.rows("messages");
    expect(messages, "no text was created for a sent quote").toHaveLength(1);
    const body = String(messages[0].body);
    expect(body).toContain("Northline Plumbing");
    expect(body).toContain("Replace the water heater");
    // The amount, so nobody has to open a link to learn what they are quoted.
    expect(body).toContain("450");
    expect(body).toContain("https://app.loonext.com/q/[private link]");
  });

  it("hands it to the carrier rather than only writing a row", async () => {
    // A queued message that never dispatches is the same silence with an extra
    // row in it.
    const harness = buildHarness();
    await harness.send();
    const [carrier] = harness.telnyxCalls;
    expect(carrier?.text).toMatch(/\/q\/[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/);
  });

  it("records WHICH message carried it", async () => {
    // #287 opens with "nobody can answer what did we quote". The answer is the
    // message the customer received, not the row.
    const harness = buildHarness();
    await harness.send();
    const [quote] = harness.rest.rows("quotes");
    expect(quote.message_id).toBe(MESSAGE_ID);
  });

  it("never returns the tokens", async () => {
    // They are the customer's, once, in a text they already have. Handing a
    // copy back to the sender is a credential with nothing to do — and it is
    // what made the old shape look finished while nothing was delivered.
    const harness = buildHarness();
    const body = await (await harness.send()).json<Record<string, unknown>>();
    expect(Object.keys(body)).not.toContain("view_token");
    expect(Object.keys(body)).not.toContain("accept_token");
    expect(body.effective_status).toBe("sent");
  });

  it("sends nothing to a contact who has opted out", async () => {
    /*
     * THE gate that matters. An opt-out can only be lifted by the customer —
     * carrier truth, not our policy — and a send path that goes around it is
     * the one that gets the number blocked.
     */
    const harness = buildHarness({ optedOut: true });
    const response = await harness.send();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(harness.rest.rows("messages")).toHaveLength(0);
    expect(harness.telnyxCalls).toHaveLength(0);
    // And the quote is NOT left claiming it was sent.
    expect(harness.rest.rows("quotes")[0].sent_at).toBeNull();
    // #722: it never left draft, and the send's claim is released for a retry.
    expect(harness.rest.rows("quotes")[0].status).toBe("draft");
    expect(harness.rest.rows("quotes")[0].sending_at).toBeNull();
  });

  it("#722: a second send while the first holds the draft is refused", async () => {
    const harness = buildHarness({ quote: { sending_at: new Date().toISOString() } });
    const response = await harness.send();
    expect(response.status).toBe(409);
    expect(harness.rest.rows("messages")).toHaveLength(0);
  });

  it("#722: a claim from a send that died long ago does not block a new one", async () => {
    const harness = buildHarness({
      quote: { sending_at: new Date(Date.now() - 10 * 60_000).toISOString() },
    });
    const response = await harness.send();
    expect(response.status).toBe(200);
    expect(harness.rest.rows("quotes")[0].status).toBe("sent");
    expect(harness.rest.rows("quotes")[0].sending_at).toBeNull();
  });

  it("sends the text that failed again, rather than leaving it marked as failed", async () => {
    const harness = buildHarness({ quote: { message_id: MESSAGE_ID } });
    const failed = harness.rest.insert("messages", {
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      direction: "outbound",
      status: "failed",
      body: "Northline Plumbing sent you a quote: https://app.loonext.com/q/[private link]",
      segments: 1,
    });
    harness.rest.rpc("api_gate_public_link_send", () => ({ message: failed, existing: true }));
    harness.rest.rpc("claim_message_retry", () => ({ message: Object.assign(failed, { status: "queued" }) }));

    expect((await harness.send()).status).toBe(200);
    expect(harness.telnyxCalls).toHaveLength(1);
    expect(harness.rest.rows("messages")).toMatchObject([{ status: "queued", telnyx_message_id: "telnyx-msg-0001" }]);
    expect(harness.rest.rows("quotes")[0].status).toBe("sent");
  });

  it("refuses when the thread's number cannot text", async () => {
    const harness = buildHarness({ numberStatus: "released" });
    const response = await harness.send();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(harness.rest.rows("messages")).toHaveLength(0);
  });

  it("the same send applied twice texts the customer once", async () => {
    const harness = buildHarness();

    expect((await harness.send()).status).toBe(200);
    expect(harness.rest.rows("messages")).toHaveLength(1);
    const carrierCalls = harness.telnyxCalls.length;
    expect(carrierCalls).toBeGreaterThan(0);

    const again = await harness.send();
    expect(again.status).toBeGreaterThanOrEqual(400);
    expect(harness.rest.rows("messages"), "a second text carried the same quote").toHaveLength(1);
    expect(harness.telnyxCalls).toHaveLength(carrierCalls);
  });

  it("refuses to send a quote twice", async () => {
    // Guarded in the WHERE clause: two taps on a slow connection are two
    // requests, and the second must not text the customer the same price again.
    const harness = buildHarness({ quote: { status: "sent", sent_at: new Date().toISOString() } });
    const response = await harness.send();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(harness.rest.rows("messages")).toHaveLength(0);
  });
});

describe("D223 another version of a quote", () => {
  it("does not go out once the customer has said yes to the earlier one", async () => {
    const earlier = "88888888-8888-4888-8888-888888888888";
    const harness = buildHarness({ quote: { replaces_quote_id: earlier } });
    harness.rest.insert("quotes", { id: earlier, company_id: COMPANY_ID, status: "accepted" });

    const response = await harness.send();

    expect(response.status).toBe(409);
    expect(harness.telnyxCalls).toHaveLength(0);
    expect(harness.rest.rows("quotes")[0].status).toBe("draft");
  });
});

describe("D223 POST /quotes/:id/remind", () => {
  const DAY = 86_400_000;
  const waiting = { status: "viewed", sent_at: new Date(Date.now() - 3 * DAY).toISOString() };

  it("texts the customer the open quote with a link that works", async () => {
    const harness = buildHarness({ quote: waiting });
    const response = await harness.remind();

    expect(response.status).toBe(200);
    expect(harness.telnyxCalls).toHaveLength(1);
    expect(harness.telnyxCalls[0].text).toContain("your quote of $450 for Replace the water heater is still open");
    expect(harness.telnyxCalls[0].text).toMatch(/\/q\/[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/);
    expect(String(harness.rest.rows("messages")[0].body)).toContain("/q/[private link]");
    const [quote] = harness.rest.rows("quotes");
    expect(quote.status).toBe("viewed");
    expect(quote.reminded_at).not.toBeNull();
    expect(quote.reminder_message_id).toBe(MESSAGE_ID);
    await expect(response.json()).resolves.not.toHaveProperty("message_id");
  });

  it("texts once when it is pressed twice", async () => {
    const harness = buildHarness({ quote: waiting });
    expect((await harness.remind()).status).toBe(200);
    expect((await harness.remind()).status).toBe(409);
    expect(harness.telnyxCalls).toHaveLength(1);
  });

  it.each([
    ["accepted", { ...waiting, status: "accepted" }],
    ["lapsed", { ...waiting, expires_at: new Date(Date.now() - DAY).toISOString() }],
    ["sent this morning", { ...waiting, sent_at: new Date().toISOString() }],
    ["still a draft", {}],
  ])("sends nothing about a quote that is %s", async (_name, quote) => {
    const harness = buildHarness({ quote });
    expect((await harness.remind()).status).toBe(409);
    expect(harness.telnyxCalls).toHaveLength(0);
  });

  it.each([{ optedOut: true }, { carrierDown: true }])("can be pressed again when no text went out: %o", async (options) => {
    const harness = buildHarness({ ...options, quote: waiting });
    expect((await harness.remind()).status).toBeGreaterThanOrEqual(400);
    expect(harness.rest.rows("quotes")[0].reminded_at).toBeNull();
  });

  it("remembers which text never went out", async () => {
    const harness = buildHarness({ carrierDown: true, quote: waiting });
    await harness.remind();
    expect(harness.rest.rows("quotes")[0].reminder_message_id).toBe(MESSAGE_ID);
  });
});

describe("D290 a quote that reminds by itself", () => {
  const DAY = 86_400_000;
  /** Just after ten in the morning at the customer's, in San Francisco. */
  const NOW = new Date("2026-06-10T17:05:00.000Z");
  const due = {
    status: "sent",
    auto_remind: true,
    created_by: OWNER_ID,
    sent_at: new Date(NOW.getTime() - 3 * DAY).toISOString(),
    expires_at: new Date(NOW.getTime() + 11 * DAY).toISOString(),
    next_reminder_at: "2026-06-10T17:00:00.000Z",
  };

  function dueHarness(options: Parameters<typeof buildHarness>[0] = {}) {
    const harness = buildHarness({ ...options, quote: { ...due, ...options.quote } });
    harness.rest.rpc("api_claim_due_quote_reminders", () => harness.rest.rows("quotes"));
    return { ...harness, run: () => runQuoteReminderJob(harness.env, NOW), quote: () => harness.rest.rows("quotes")[0] };
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("plans the first one when the quote goes out, and only when it was asked for", async () => {
    const asked = buildHarness({ quote: { auto_remind: true, expires_at: due.expires_at } });
    await expect((await asked.send()).json()).resolves.toMatchObject({ next_reminder_at: "2026-06-13T17:00:00.000Z" });

    const not = buildHarness({ quote: { auto_remind: false, expires_at: due.expires_at } });
    await expect((await not.send()).json()).resolves.toMatchObject({ next_reminder_at: null });
  });

  it("texts the customer, says it went out by itself, and plans the last one", async () => {
    const harness = dueHarness();
    await expect(harness.run()).resolves.toBe(1);
    expect(harness.telnyxCalls).toHaveLength(1);
    expect(harness.telnyxCalls[0].text).toContain("is still open");
    expect(harness.gates[0]).toMatchObject({
      p_automation: "quote_reminder",
      p_idempotency_key: `quote-reminder:${QUOTE_ID}:${due.next_reminder_at}`,
    });
    expect(harness.quote()).toMatchObject({
      reminded_at: NOW.toISOString(),
      reminder_message_id: MESSAGE_ID,
      next_reminder_at: "2026-06-14T17:00:00.000Z",
    });
  });

  it("leaves out one when somebody texted the customer in the last day", async () => {
    const harness = dueHarness();
    harness.rest.insert("messages", {
      id: "99999999-9999-4999-8999-999999999999",
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      direction: "outbound",
      created_at: new Date(NOW.getTime() - 3_600_000).toISOString(),
    });
    await expect(harness.run()).resolves.toBe(0);
    expect(harness.telnyxCalls).toHaveLength(0);
    expect(harness.quote()).toMatchObject({ reminded_at: null, next_reminder_at: "2026-06-14T17:00:00.000Z" });
  });

  it("doesn't send one that is days late", async () => {
    const harness = dueHarness({ quote: { next_reminder_at: new Date(NOW.getTime() - 2 * DAY).toISOString() } });
    await expect(harness.run()).resolves.toBe(0);
    expect(harness.telnyxCalls).toHaveLength(0);
    expect(harness.quote().next_reminder_at).toBe("2026-06-14T17:00:00.000Z");
  });

  it("waits for the morning at the customer's", async () => {
    const harness = dueHarness();
    const night = new Date("2026-06-11T04:00:00Z");
    harness.rest.rows("quotes")[0].next_reminder_at = "2026-06-11T03:55:00.000Z";
    await expect(runQuoteReminderJob(harness.env, night)).resolves.toBe(0);
    expect(harness.telnyxCalls).toHaveLength(0);
    expect(harness.quote().next_reminder_at).toBe("2026-06-11T15:00:00.000Z");
  });

  it("gives the quote back to the crew when the customer opted out or the carrier refuses", async () => {
    for (const carrierDown of [false, true]) {
      const harness = dueHarness({ carrierDown });
      if (!carrierDown) {
        harness.rest.insert("opt_outs", { company_id: COMPANY_ID, phone_e164: "+14155550199", revoked_at: null });
      }
      await expect(harness.run()).resolves.toBe(0);
      expect(harness.quote()).toMatchObject({ reminded_at: null, next_reminder_at: null });
    }
  });

  it("says nothing to somebody who answered since it was picked up", async () => {
    const harness = dueHarness();
    harness.rest.rpc("api_claim_due_quote_reminders", () => {
      const picked = structuredClone(harness.rest.rows("quotes"));
      harness.quote().status = "accepted";
      return picked;
    });
    await expect(harness.run()).resolves.toBe(0);
    expect(harness.telnyxCalls).toHaveLength(0);
  });

  it("stops and starts again", async () => {
    const harness = dueHarness();
    await expect((await harness.reminders(false)).json()).resolves.toMatchObject({ next_reminder_at: null });
    // The next quote still starts as this one did.
    expect(harness.quote().auto_remind).toBe(true);
    await expect((await harness.reminders(true)).json()).resolves.toMatchObject({ next_reminder_at: "2026-06-14T17:00:00.000Z" });
  });
});
