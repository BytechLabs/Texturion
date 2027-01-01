/**
 * #287 — the authenticated quote routes.
 *
 * The cases worth having are the ones where a plausible implementation is
 * wrong: an outstanding queue that trusts the stored status and hands back a
 * quote that expired last week, and a create that trusts a foreign key to
 * enforce tenancy when the constraint knows nothing about companies.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { quotesRoutes } from "./quotes";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONVERSATION_ID = "11111111-2222-4333-8444-555555555555";
const CONTACT_ID = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const QUOTE_ID = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";

const DAY = 24 * 60 * 60 * 1000;
/** Computed from now, never a literal: a fixed future date becomes a past one. */
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

let auth: TestAuth;
const app = buildTestApp(quotesRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubWithRole(role: string | null): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, role),
  );
  return sb;
}

const row = (over: Record<string, unknown> = {}) => ({
  id: QUOTE_ID,
  conversation_id: CONVERSATION_ID,
  contact_id: CONTACT_ID,
  amount_cents: 45_000,
  currency: "cad",
  description: "Replace the water heater",
  status: "sent",
  expires_at: inDays(7),
  sent_at: null,
  viewed_at: null,
  decided_at: null,
  sending_at: null,
  message_id: null,
  created_by: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...over,
});

describe("GET /v1/quotes", () => {
  it("#722: says what the reader may do with each quote in its state", async () => {
    for (const [role, draftActions] of [
      ["member", ["send", "edit", "delete"]],
      ["read_only", []],
    ] as const) {
      const sb = stubWithRole(role);
      sb.on("GET", "/rest/v1/quotes", () => [row({ id: "q-draft", status: "draft" }), row()]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
        companyId: COMPANY_ID,
      });
      const body = await res.json<{ data: { allowed_actions: string[] }[] }>();
      expect(body.data[0].allowed_actions, role).toEqual(draftActions);
      expect(body.data[1].allowed_actions, `${role}, sent`).toEqual(role === "member" ? ["remind", "revise", "withdraw", "accept", "decline"] : []);
      vi.unstubAllGlobals();
    }
  });

  it("offers a reminder only once the customer has had time to answer", async () => {
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: "just-sent", sent_at: hoursAgo(1) }),
      row({ id: "waiting", sent_at: hoursAgo(30) }),
      row({ id: "just-reminded", sent_at: hoursAgo(90), reminded_at: hoursAgo(2) }),
      row({ id: "lapsed", sent_at: hoursAgo(90), expires_at: inDays(-1) }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; allowed_actions: string[] }[] }>();
    expect(data.filter((quote) => quote.allowed_actions.includes("remind")).map((quote) => quote.id)).toEqual(["waiting"]);
    expect(data.find((quote) => quote.id === "lapsed")?.allowed_actions).toEqual(["revise", "accept"]);
  });

  it("past the last day, only a yes that somebody here wrote down can be taken back", async () => {
    const answered = { status: "accepted", expires_at: inDays(-1) };
    const sb = stubWithRole("owner");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: "heard", ...answered, decided_by_user_id: "somebody here" }),
      row({ id: "from-the-link", ...answered, decided_by_user_id: null }),
    ]);
    sb.on("GET", "/rest/v1/tasks", () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; allowed_actions: string[] }[] }>();
    expect(data.map((quote) => [quote.id, quote.allowed_actions])).toEqual([["heard", ["undo_acceptance"]], ["from-the-link", []]]);
  });

  it("says when the text with the quote never arrived, and whether sending it again can help", async () => {
    const failed = { status: "failed", error_reason: "content_blocked", error_code: "40002" };
    const landline = { status: "failed", error_reason: "unreachable", error_code: "40012" };
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: "not-delivered", message_id: "m-1", message: failed }),
      row({ id: "refused-at-once", status: "draft", message_id: "m-2", message: failed }),
      row({ id: "landline", message_id: "m-3", message: landline }),
      row({ id: "arrived", message_id: "m-4", message: { ...failed, status: "delivered" } }),
      row({ id: "opened", status: "viewed", message_id: "m-5", message: failed }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; failed_text: unknown }[] }>();
    expect(data.map((quote) => [quote.id, quote.failed_text])).toEqual([
      ["not-delivered", { message_id: "m-1", send_again: true }],
      ["refused-at-once", { message_id: "m-2", send_again: true }],
      ["landline", { message_id: "m-3", send_again: false }],
      ["arrived", null],
      ["opened", null],
    ]);
    expect(data[0]).not.toHaveProperty("message");
  });

  it("goes by the last text: a reminder that arrived carries the link, and one that didn't says so", async () => {
    const failed = { status: "failed", error_reason: "content_blocked", error_code: "40002", created_at: inDays(-1) };
    const arrived = { ...failed, status: "delivered" };
    const reminded = { message_id: "m-1", reminder_message_id: "r-1", message: arrived, reminder: failed };
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: "reminder-lost", ...reminded }),
      row({ id: "opened-before", ...reminded, status: "viewed", viewed_at: inDays(-2) }),
      row({ id: "opened-since", ...reminded, status: "viewed", viewed_at: inDays(-0.5) }),
      row({ id: "both-lost", ...reminded, message: failed }),
      row({ id: "reminder-arrived", ...reminded, message: failed, reminder: arrived }),
      row({ id: "answered", ...reminded, status: "accepted" }),
    ]);
    sb.on("GET", "/rest/v1/tasks", () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; failed_text: unknown }[] }>();
    const lost = { message_id: "r-1", send_again: true, reminder: true };
    expect(data.map((quote) => [quote.id, quote.failed_text])).toEqual([
      ["reminder-lost", lost],
      ["opened-before", lost],
      ["opened-since", null],
      ["both-lost", { message_id: "r-1", send_again: true }],
      ["reminder-arrived", null],
      ["answered", null],
    ]);
    for (const hidden of ["reminder", "reminder_message_id"]) expect(data[0]).not.toHaveProperty(hidden);
  });

  it("lets a draft be changed when its text never arrived, and not while it is on its way", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => ["failed", "queued"].map((status) =>
      row({ id: status, status: "draft", message_id: "m-1", message: { status, error_reason: null, error_code: "10009" } })
    ));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; allowed_actions: string[] }[] }>();
    expect(data.map((quote) => [quote.id, quote.allowed_actions])).toEqual([
      ["failed", ["send", "edit", "delete"]],
      ["queued", ["send"]],
    ]);
  });

  it("leaves out a quote another one replaced, and says which work needs a day or asks for its money", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: "draft-again", status: "draft", replaces_quote_id: "still-open" }),
      row({ id: "still-open" }),
      row({ id: "newer", status: "accepted", sent_at: inDays(-1), replaces_quote_id: "older", message_id: "m-1" }),
      row({ id: "older", status: "withdrawn", sent_at: inDays(-2) }),
      row({ id: "booked", status: "accepted", sent_at: inDays(-3), message_id: "m-2" }),
      row({ id: "finished", status: "accepted", sent_at: inDays(-4), message_id: "m-3" }),
      row({ id: "let-go", status: "accepted", sent_at: inDays(-5), message_id: "m-4", settled_at: inDays(0) }),
      row({ id: "long-done", status: "accepted", sent_at: inDays(-6), message_id: "m-5", settled_at: inDays(-3) }),
      row({ id: "asked-since", status: "accepted", sent_at: inDays(-7), message_id: "m-6", settled_at: inDays(-1) }),
    ]);
    sb.on("GET", "/rest/v1/tasks", () => [
      { id: "t-1", message_id: "m-1", due_on: null, done_state: null, task_schedule_blocks: [] },
      { id: "t-2", message_id: "m-2", due_on: null, done_state: null, task_schedule_blocks: [{ id: "b-1" }] },
      { id: "t-3", message_id: "m-3", due_on: null, done_state: inDays(0), task_schedule_blocks: [] },
      { id: "t-4", message_id: "m-4", due_on: null, done_state: inDays(-1), task_schedule_blocks: [] },
      { id: "t-5", message_id: "m-5", due_on: null, done_state: inDays(-3), task_schedule_blocks: [] },
      { id: "t-6", message_id: "m-6", due_on: null, done_state: inDays(-2), task_schedule_blocks: [] },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_work_to_bill", () => [{ quote_id: "finished", amount_cents: 25_000 }]);
    sb.on("GET", "/rest/v1/payment_requests", () => [{ quote_id: "asked-since", created_at: inDays(0) }, { quote_id: "let-go", created_at: inDays(-3) }]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID });
    const { data } = await res.json<{ data: { id: string; task: unknown; to_bill_cents: number | null; settled: boolean }[] }>();
    expect(data.map((quote) => [quote.id, quote.task, quote.to_bill_cents])).toEqual([
      ["draft-again", null, null],
      ["still-open", null, null],
      ["newer", { id: "t-1", booked: false, done: false }, null],
      ["booked", { id: "t-2", booked: true, done: false }, null],
      // Done without a day is done, and some of the price was asked for already.
      ["finished", { id: "t-3", booked: true, done: true }, 25_000],
      ["let-go", { id: "t-4", booked: true, done: true }, null],
      ["long-done", { id: "t-5", booked: true, done: true }, null],
      ["asked-since", { id: "t-6", booked: true, done: true }, null],
    ]);
    // What was done before D338 was settled at that moment, and nobody said so. Asking for the money after all counts more.
    expect(data.filter((quote) => quote.settled).map((quote) => quote.id)).toEqual(["let-go"]);
    expect(sb.find("GET", "/rest/v1/tasks")[0].url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("carries the effective status beside the stored one", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ data: Record<string, unknown>[] }>();
    // Both, deliberately: the stored one is what a transition is checked
    // against, the effective one is what a person is shown.
    expect(body.data[0].status).toBe("sent");
    expect(body.data[0].effective_status).toBe("sent");
    const [call] = sb.find("GET", "/rest/v1/quotes");
    expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("does not return an expired quote as outstanding, though the row says sent", async () => {
    /*
     * THE CASE THIS FEATURE GETS WRONG. Nothing writes `expired`, so a query
     * filtering the stored column returns a quote that lapsed last week and
     * the owner chases a price the business no longer honours. The filter
     * asks the shared rule instead.
     */
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [
      row({ id: QUOTE_ID, status: "sent", expires_at: inDays(-1) }),
      row({ id: "cccccccc-dddd-4eee-8fff-000000000000", status: "sent" }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/quotes?status=outstanding",
      { companyId: COMPANY_ID },
    );
    const body = await res.json<{ data: { id: string }[] }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).not.toBe(QUOTE_ID);
  });

  it("counts outstanding quotes before limiting the oldest rows", async () => {
    const sb = stubWithRole("owner");
    sb.on("GET", "/rest/v1/quotes", (call) => {
      expect(call.url.searchParams.get("status")).toBe("in.(sent,viewed)");
      expect(call.url.searchParams.get("expires_at")).toMatch(/^gt\./);
      expect(call.url.searchParams.get("order")).toBe("sent_at.asc.nullslast,id.asc");
      return Response.json([row()], { headers: { "Content-Range": "0-0/501" } });
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes?status=outstanding", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ data: unknown[]; total: number }>();
    expect(body.data).toHaveLength(1);
    expect(body.total).toBe(501);
  });

  it("scopes to one conversation when asked", async () => {
    // The thread strip needs this thread's quotes. Filtering client-side
    // would break against the 500-row cap the moment a busy workspace has
    // more quotes than one thread's worth.
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/quotes?conversation_id=${CONVERSATION_ID}`,
      { companyId: COMPANY_ID },
    );
    const [call] = sb.find("GET", "/rest/v1/quotes");
    expect(call.url.searchParams.get("conversation_id")).toBe(`eq.${CONVERSATION_ID}`);
    // Still scoped to the workspace: a conversation id is not authorisation.
    expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("refuses a status filter it does not know", async () => {
    const sb = stubWithRole("member");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/quotes?status=paid",
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(422);
  });
});

describe("POST /v1/quotes/:id/withdraw", () => {
  it("allows a sender on the line to withdraw the quote", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONVERSATION_ID, phone_number_id: null }]);
    sb.on("POST", "/rest/v1/rpc/api_withdraw_quote", () => true);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/withdraw`, {
      method: "POST", companyId: COMPANY_ID,
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ withdrawn: true });
    expect(sb.find("POST", "/rest/v1/rpc/api_withdraw_quote")[0]?.body).toMatchObject({
      p_company_id: COMPANY_ID, p_quote_id: QUOTE_ID,
    });
  });

  it("forbids a read-only member before writing", async () => {
    const sb = stubWithRole("read_only");
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/withdraw`, {
      method: "POST", companyId: COMPANY_ID,
    });
    expect(response.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/rpc/api_withdraw_quote")).toHaveLength(0);
  });
});

describe("quote draft mutations", () => {
  it("gives a read-only member no acceptance credential or quote write", async () => {
    const sb = stubWithRole("read_only");
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    stubFetch(jwksRoute(auth), sb.route);
    const token = await auth.token();
    const path = `/v1/quotes/${QUOTE_ID}`;
    const response = await apiRequest(app, env, token, path, { companyId: COMPANY_ID });
    expect(response.status).toBe(200);
    const quote = await response.json<Record<string, unknown>>();
    expect(quote.allowed_actions).toEqual([]);
    expect(quote).not.toHaveProperty("view_token");
    expect(quote).not.toHaveProperty("accept_token");

    const write = await apiRequest(app, env, token, path, {
      method: "PATCH", companyId: COMPANY_ID, body: { status: "accepted" },
    });
    expect(write.status).toBe(403);
    expect(sb.find("PATCH", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("edits only an unsent draft without a send in progress", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "draft" })]);
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONVERSATION_ID, phone_number_id: null }]);
    sb.on("PATCH", "/rest/v1/quotes", ({ body }) => [row({ status: "draft", ...body as object })]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}`, {
      method: "PATCH", companyId: COMPANY_ID, body: { amount_cents: 46_000 },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ amount_cents: 46_000, status: "draft" });
    const [{ url }] = sb.find("PATCH", "/rest/v1/quotes");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      company_id: `eq.${COMPANY_ID}`, id: `eq.${QUOTE_ID}`, status: "eq.draft",
      sending_at: "is.null", message_id: "is.null",
    });
  });

  it.each([
    ["new prices", { options: [{ name: "Tank", amount_cents: 210_000 }, { name: "Patch", amount_cents: 90_000 }] },
      { amount_cents: 90_000, options: [{ name: "Tank", amount_cents: 210_000 }, { name: "Patch", amount_cents: 90_000 }] }],
    ["one price from an app that knows no others", { amount_cents: 46_000 }, { amount_cents: 46_000, options: null }],
  ])("D282: keeps the prices of a draft whole with %s", async (_name, sent, written) => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "draft" })]);
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONVERSATION_ID, phone_number_id: null }]);
    sb.on("PATCH", "/rest/v1/quotes", ({ body }) => [row({ status: "draft", ...body as object })]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}`, {
      method: "PATCH", companyId: COMPANY_ID, body: sent,
    });
    expect(response.status).toBe(200);
    expect(sb.find("PATCH", "/rest/v1/quotes")[0]?.body).toMatchObject(written);
  });

  it("refuses deletion after a send has claimed the draft", async () => {
    const sb = stubWithRole("owner");
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "draft" })]);
    sb.on("DELETE", "/rest/v1/quotes", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}`, {
      method: "DELETE", companyId: COMPANY_ID,
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { message_key: "apiRefusals.quoteDraftLocked" } });
    const [{ url }] = sb.find("DELETE", "/rest/v1/quotes");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      status: "eq.draft", sending_at: "is.null", message_id: "is.null",
    });
  });

  it.each(["PATCH", "DELETE"] as const)("lets go of the text that never arrived on %s, so its link opens nothing", async (method) => {
    const sb = stubWithRole("owner");
    const message = { status: "failed", error_reason: null, error_code: "10009" };
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "draft", message_id: "m-1", message })]);
    sb.on(method, "/rest/v1/quotes", () => [row({ status: "draft" })]);
    sb.on("PATCH", "/rest/v1/public_links", () => [{ id: "l-1" }]);
    sb.on("PATCH", "/rest/v1/messages", () => [{ id: "m-1" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}`, {
      method, companyId: COMPANY_ID, ...(method === "PATCH" ? { body: { amount_cents: 46_000 } } : {}),
    });
    expect(response.status).toBe(200);
    const changed = sb.calls.find((call) => call.method === method && call.url.pathname === "/rest/v1/quotes");
    expect(changed?.url.searchParams.get("message_id")).toBe("eq.m-1");
    const [{ url, body }] = sb.find("PATCH", "/rest/v1/public_links");
    expect(url.searchParams.get("subject_id")).toBe(`eq.${QUOTE_ID}`);
    expect(body).toMatchObject({ revoke_reason: "quote changed" });
    // The next send is a new text with the new price, not the old one again.
    expect(sb.find("PATCH", "/rest/v1/messages")[0].body).toEqual({ idempotency_key: null });
  });
});

describe("quote decisions", () => {
  it.each([
    ["owner", null, true],
    ["admin", null, true],
    ["member", null, false],
    ["member", "somebody here", true],
    ["read_only", "somebody here", false],
  ])("lets a %s take back a yes recorded by %s: %s", async (role, recordedBy, allowed) => {
    const sb = stubWithRole(role);
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "accepted", decided_by_user_id: recordedBy })]);
    sb.on("POST", "/rest/v1/rpc/api_undo_quote_acceptance", () => true);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/undo-acceptance`, {
      method: "POST", companyId: COMPANY_ID,
    });
    expect(response.status).toBe(allowed ? 200 : 403);
    expect(sb.find("POST", "/rest/v1/rpc/api_undo_quote_acceptance")).toHaveLength(allowed ? 1 : 0);
  });

  it("records a yes heard on the phone, and makes the task to book", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row({ message_id: "m-1", description: "Replace the heater" })]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    sb.on("POST", "/rest/v1/rpc/create_task", () => ({ outcome: "created", task: { id: "t-1" } }));
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/accept`, {
      method: "POST", companyId: COMPANY_ID,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({
      p_quote_id: QUOTE_ID, p_actor: auth.subject, p_decision: "accepted", p_link_id: null, p_name: null,
    });
    expect(sb.find("POST", "/rest/v1/rpc/create_task")[0]?.body).toMatchObject({
      p_message_id: "m-1", p_title: "Replace the heater", p_actor_user_id: auth.subject,
    });
  });

  describe("D282: with several prices", () => {
    const options = [{ name: "Repair", amount_cents: 45_000 }, { name: "New heater", amount_cents: 210_000 }];
    async function sayYes(body?: unknown) {
      const sb = stubWithRole("member");
      sb.on("GET", "/rest/v1/quotes", () => [row({ message_id: "m-1", options })]);
      sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
      sb.on("POST", "/rest/v1/rpc/create_task", () => ({ outcome: "created", task: { id: "t-1" } }));
      stubFetch(jwksRoute(auth), sb.route);
      const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/accept`, {
        method: "POST", companyId: COMPANY_ID, ...(body ? { body } : {}),
      });
      return { sb, response };
    }

    it("books the one they said yes to", async () => {
      const { sb, response } = await sayYes({ option: 1 });
      expect(response.status, await response.clone().text()).toBe(200);
      expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({ p_option: 1 });
      expect(sb.find("POST", "/rest/v1/rpc/create_task")[0]?.body).toMatchObject({
        p_title: "Replace the water heater: New heater",
      });
    });

    it.each([undefined, {}, { option: 2 }, { option: "1" }])("records nothing without a price they can have: %j", async (body) => {
      const { sb, response } = await sayYes(body);
      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toMatchObject({ error: { message_key: "apiRefusals.quotePriceNeeded" } });
      expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")).toHaveLength(0);
    });
  });

  it("has nothing left to bill once somebody says so, until they take that back (D338)", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "accepted" })]);
    sb.on("PATCH", "/rest/v1/quotes", ({ url }) => (url.searchParams.get("status") === "eq.accepted" ? [row({ status: "accepted" })] : []));
    stubFetch(jwksRoute(auth), sb.route);
    const settle = async (settled: unknown) => apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/settled`, {
      method: "POST", companyId: COMPANY_ID, body: { settled },
    });
    expect((await settle(true)).status).toBe(200);
    expect((await settle(false)).status).toBe(200);
    expect((await settle("yes")).status).toBe(422);
    expect(sb.find("PATCH", "/rest/v1/quotes").map((call) => (call.body as { settled_at: unknown }).settled_at)).toEqual([expect.any(String), null]);
  });

  it("makes no task when the quote was answered in the meantime", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/quotes", () => [row({ message_id: "m-1" })]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => false);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/accept`, {
      method: "POST", companyId: COMPANY_ID,
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { message_key: "apiRefusals.quoteAcceptUnavailable" } });
    expect(sb.find("POST", "/rest/v1/rpc/create_task")).toHaveLength(0);
  });

  it("records a crew decline with its trimmed reason", async () => {
    const sb = stubWithRole("owner");
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    sb.on("POST", "/rest/v1/rpc/api_record_quote_decision", () => true);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/quotes/${QUOTE_ID}/decline`, {
      method: "POST", companyId: COMPANY_ID, body: { reason: "  Customer postponed the work  " },
    });
    expect(response.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_record_quote_decision")[0]?.body).toMatchObject({
      p_company_id: COMPANY_ID, p_quote_id: QUOTE_ID, p_actor: auth.subject, p_decision: "declined",
      p_reason: "Customer postponed the work", p_link_id: null,
    });
  });
});

describe("POST /v1/quotes", () => {
  function stubCreate(sb: SupabaseStub, opts: { conversation?: boolean; contact?: boolean; paidIn?: string } = {}) {
    sb.on("GET", "/rest/v1/conversations", () =>
      opts.conversation === false
        ? []
        : [{ id: CONVERSATION_ID, contact_id: opts.contact === false ? null : CONTACT_ID }],
    );
    sb.on("GET", "/rest/v1/companies", () => [{ country: "CA", billing_currency: "usd" }]);
    sb.on("GET", "/rest/v1/stripe_connect_accounts", () => opts.paidIn ? [{ country: "CA", default_currency: opts.paidIn }] : []);
    sb.on("POST", "/rest/v1/quotes", () => [row({ status: "draft" })]);
  }

  const body = () => ({
    conversation_id: CONVERSATION_ID,
    amount_cents: 45_000,
    description: "Replace the water heater",
    expires_at: inDays(7),
  });

  it("creates a DRAFT, never a sent quote", async () => {
    // Sending is its own act. The moment an offer becomes an offer is a fact
    // worth recording separately from the moment somebody typed it.
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    expect(res.status).toBe(201);
    const [written] = sb.find("POST", "/rest/v1/quotes");
    expect((written.body as { status: string }).status).toBe("draft");
    expect((written.body as { company_id: string }).company_id).toBe(COMPANY_ID);
  });

  it("D282: lists a quote with several prices at the lowest", async () => {
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);
    const options = [{ name: " New heater ", amount_cents: 210_000 }, { name: "Repair", amount_cents: 45_000 }];

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID, method: "POST", body: { ...body(), amount_cents: 210_000, options },
    });
    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/quotes")[0]?.body).toMatchObject({
      amount_cents: 45_000,
      options: [{ name: "New heater", amount_cents: 210_000 }, { name: "Repair", amount_cents: 45_000 }],
    });
  });

  it.each([
    ["one", [{ name: "Repair", amount_cents: 1 }]],
    ["four", Array.from({ length: 4 }, () => ({ name: "Repair", amount_cents: 1 }))],
    ["a nameless one", [{ name: " ", amount_cents: 1 }, { name: "Repair", amount_cents: 1 }]],
    ["a free one", [{ name: "Look", amount_cents: 0 }, { name: "Repair", amount_cents: 1 }]],
  ])("D282: refuses %s among the prices", async (_name, options) => {
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID, method: "POST", body: { ...body(), options },
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
  });

  describe("from a customer's own page", () => {
    const LINE = "99999999-7777-4888-8999-aaaaaaaaaaaa";
    const HIDDEN = "99999999-7777-4888-8999-bbbbbbbbbbbb";
    const customerQuote = () => {
      const { conversation_id: _, ...rest } = body();
      return { ...rest, contact_id: CONTACT_ID };
    };
    /** The first read lists the customer's conversations; the next checks the one chosen. */
    function stubCustomer(
      threads: { id: string; closed_at: string | null; phone_number_id: string }[],
      { optedOut = false, levels = [] }: { optedOut?: boolean; levels?: { phone_number_id: string; level: string }[] } = {},
    ) {
      const sb = stubWithRole("member");
      sb.on("POST", "/rest/v1/rpc/member_number_levels", () => levels);
      sb.on("POST", "/rest/v1/quotes", () => [row({ status: "draft" })]);
      sb.on("GET", "/rest/v1/contacts", () => [{ phone_e164: "+14165550188", consent_source: null }]);
      sb.on("GET", "/rest/v1/conversations", (call) =>
        call.url.searchParams.has("contact_id") ? threads : [{ id: CONVERSATION_ID, contact_id: CONTACT_ID }]);
      sb.on("GET", "/rest/v1/phone_numbers", () => [{ id: LINE }]);
      sb.on("GET", "/rest/v1/opt_outs", () => (optedOut ? [{ id: "stopped" }] : []));
      sb.on("GET", "/rest/v1/companies", () => [
        { billing_currency: "cad", subscription_status: "active", us_texting_enabled: true, country: "CA" },
      ]);
      sb.on("GET", "/rest/v1/stripe_connect_accounts", () => []);
      sb.on("POST", "/rest/v1/conversations", () => [{ id: CONVERSATION_ID }]);
      sb.on("POST", "/rest/v1/conversation_events", () => []);
      sb.on("PATCH", "/rest/v1/contacts", () => []);
      return sb;
    }
    async function write(sb: SupabaseStub, sent: Record<string, unknown>) {
      stubFetch(jwksRoute(auth), sb.route);
      return apiRequest(app, env, await auth.token(), "/v1/quotes", { companyId: COMPANY_ID, method: "POST", body: sent });
    }
    const quotedIn = (sb: SupabaseStub) =>
      sb.find("POST", "/rest/v1/quotes").map((call) => (call.body as { conversation_id: string }).conversation_id);

    it("uses the open conversation before a newer closed one", async () => {
      const sb = stubCustomer([
        { id: "closed", closed_at: inDays(-1), phone_number_id: LINE },
        { id: "open", closed_at: null, phone_number_id: LINE },
      ]);
      const res = await write(sb, customerQuote());
      expect(res.status, await res.clone().text()).toBe(201);
      expect(quotedIn(sb)).toEqual(["open"]);
      expect(sb.find("POST", "/rest/v1/conversations")).toHaveLength(0);
    });

    it("starts a conversation with a customer who has none, and records that they agreed", async () => {
      const sb = stubCustomer([]);
      const res = await write(sb, customerQuote());
      expect(res.status, await res.clone().text()).toBe(201);
      const [started] = sb.find("POST", "/rest/v1/conversations");
      expect(started.body).toMatchObject({ company_id: COMPANY_ID, contact_id: CONTACT_ID, phone_number_id: LINE });
      expect(sb.find("POST", "/rest/v1/conversation_events")).toHaveLength(1);
      expect(sb.find("PATCH", "/rest/v1/contacts")).toHaveLength(1);
    });

    it("starts nothing for a customer who said stop", async () => {
      const sb = stubCustomer([], { optedOut: true });
      const res = await write(sb, customerQuote());
      expect(res.status).toBe(403);
      expect(sb.find("POST", "/rest/v1/conversations")).toHaveLength(0);
      expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
    });

    it("passes over a line this member can't text from", async () => {
      const sb = stubCustomer([{ id: "theirs", closed_at: null, phone_number_id: HIDDEN }], {
        levels: [{ phone_number_id: HIDDEN, level: "none" }],
      });
      const res = await write(sb, customerQuote());
      expect(res.status, await res.clone().text()).toBe(201);
      expect(sb.find("POST", "/rest/v1/conversations")).toHaveLength(1);
    });

    it("takes one of the two, never both or neither", async () => {
      const { contact_id: _, ...neither } = customerQuote();
      for (const sent of [{ ...body(), contact_id: CONTACT_ID }, neither]) {
        expect((await write(stubCustomer([]), sent)).status).toBe(422);
        vi.unstubAllGlobals();
      }
    });
  });

  it("writes another version of a quote on the same conversation, unless that one was accepted", async () => {
    for (const [status, expected] of [["sent", 201], ["accepted", 409], [null, 404]] as const) {
      const sb = stubWithRole("member");
      stubCreate(sb);
      sb.on("GET", "/rest/v1/quotes", () => (status ? [{ status }] : []));
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
        companyId: COMPANY_ID, method: "POST", body: { ...body(), replaces_quote_id: QUOTE_ID },
      });
      expect(res.status, String(status)).toBe(expected);
      const [lookup] = sb.find("GET", "/rest/v1/quotes");
      expect(lookup.url.searchParams.get("conversation_id")).toBe(`eq.${CONVERSATION_ID}`);
      const written = sb.find("POST", "/rest/v1/quotes");
      expect(written.map((call) => (call.body as { replaces_quote_id: string }).replaces_quote_id))
        .toEqual(expected === 201 ? [QUOTE_ID] : []);
      vi.unstubAllGlobals();
    }
  });

  it("refuses a conversation belonging to another workspace", async () => {
    /*
     * The foreign key would ACCEPT this. `conversation_id` references
     * conversations, and that constraint knows nothing about tenancy — a row
     * pointing at another company's thread satisfies it perfectly. #347: the
     * API scopes every query and the database is not a second opinion.
     */
    const sb = stubWithRole("member");
    stubCreate(sb, { conversation: false });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    expect(res.status).toBe(404);
    expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("refuses a thread that has no contact to quote", async () => {
    // Rare, and refused rather than written as a row with a dangling
    // reference. The contact is READ from the conversation now, so this is
    // the case that replaces "a contact from another workspace" - a client
    // can no longer name one at all.
    const sb = stubWithRole("member");
    stubCreate(sb, { contact: false });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    expect(res.status).toBe(409);
    expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("takes the contact and the currency from the workspace, not the caller", async () => {
    // Neither is a decision a crew member naming a price should make, and
    // both are things the server already knows.
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    const written = sb.find("POST", "/rest/v1/quotes")[0].body as Record<string, unknown>;
    expect(written.contact_id).toBe(CONTACT_ID);
    // Their country's, not the currency they pay us in.
    expect(written.currency).toBe("cad");
  });

  it("writes a quote in the currency their card payments arrive in", async () => {
    const sb = stubWithRole("member");
    stubCreate(sb, { paidIn: "usd" });
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    expect(sb.find("POST", "/rest/v1/quotes")[0].body).toMatchObject({ currency: "usd" });
  });

  it("refuses an expiry already in the past", async () => {
    // Dead on arrival. Storing it would leave a row every reader has to
    // explain.
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { ...body(), expires_at: inDays(-1) },
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("refuses a zero or negative amount", async () => {
    const sb = stubWithRole("member");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);

    for (const amount_cents of [0, -100]) {
      const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { ...body(), amount_cents },
      });
      expect(res.status, `${amount_cents}`).toBe(422);
    }
  });

  it("needs send authority, not just read", async () => {
    // Naming a price is speaking for the business, which is the same
    // authority as sending a text.
    const sb = stubWithRole("bookkeeper");
    stubCreate(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
      method: "POST",
      body: body(),
    });
    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/quotes")).toHaveLength(0);
  });
});

/**
 * #581 finding 2 / #106 — a member denied a phone line cannot read or send
 * quotes on it.
 *
 * ## What was missing
 *
 * All four quote routes had zero number-access enforcement. A member with a
 * rule at level `none` on a line could:
 *
 *   1. `GET /v1/quotes` and receive up to 500 rows for the WHOLE workspace —
 *      the amounts, the free-text scope, and the conversation ids for threads
 *      their own inbox refuses to show them;
 *   2. use a conversation id from step 1 to draft a quote on that thread;
 *   3. `POST /v1/quotes/:id/send` and put an SMS on the carrier FROM the line
 *      they are denied.
 *
 * `POST /v1/messages` on the same thread answers 404, because `send-text.ts`
 * calls `assertNumberLevel(need: "text")`. The quote send entered one rung
 * lower, at `gateOutboundSend`, so that check was simply not on the path.
 * `payments.ts:363` asks for it on the identical act.
 *
 * ## Why the existing suite could not catch it
 *
 * Every case above runs as `owner`, and owners short-circuit access resolution
 * before any rule is read. A feature can therefore have no enforcement at all
 * and a full green suite, which is what happened here.
 */
describe("#106 quotes respect the caller's number access", () => {
  const DENIED_NUMBER = "99999999-8888-4777-8666-555555555555";

  /** A member with a rule denying them one line. */
  function restricted(): SupabaseStub {
    const sb = stubWithRole("member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: DENIED_NUMBER, level: "none" },
    ]);
    return sb;
  }

  it("filters the list through the caller's deny list", async () => {
    const sb = restricted();
    sb.on("GET", "/rest/v1/quotes", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/quotes", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);

    // The filter is asserted on the QUERY, because a stub can only return what
    // it is asked for — checking the response would prove the stub, not the
    // route.
    const [call] = sb.find("GET", "/rest/v1/quotes");
    const query = call.url.searchParams.toString();
    expect(query).toContain("conversations");
    expect(query).toContain(DENIED_NUMBER);
  });

  it("refuses to read a quote on a line the member is denied", async () => {
    const sb = restricted();
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    sb.on("GET", "/rest/v1/conversations", () => [
      { id: CONVERSATION_ID, phone_number_id: DENIED_NUMBER },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/quotes/${QUOTE_ID}`,
      { companyId: COMPANY_ID },
    );

    // "No such conversation", not "forbidden": a denied member must not learn
    // that the quote exists.
    expect(res.status).toBe(404);
  });

  it("refuses to send a quote from a line the member is denied", async () => {
    // THE ONE THAT REACHES A CUSTOMER. Everything above is disclosure; this
    // puts a text on the carrier from a number the member holds no right to.
    const sb = restricted();
    sb.on("GET", "/rest/v1/quotes", () => [row({ status: "draft" })]);
    sb.on("GET", "/rest/v1/conversations", () => [
      { id: CONVERSATION_ID, phone_number_id: DENIED_NUMBER },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/quotes/${QUOTE_ID}/send`,
      { companyId: COMPANY_ID, method: "POST" },
    );

    expect(res.status).toBe(404);
    // And nothing was written on the way to refusing.
    expect(sb.find("PATCH", "/rest/v1/quotes")).toHaveLength(0);
  });

  it("still lets an unrestricted member through", async () => {
    // The other half: a check that refuses everybody is not a check, it is an
    // outage.
    const sb = stubWithRole("member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/quotes", () => [row()]);
    sb.on("GET", "/rest/v1/conversations", () => [
      { id: CONVERSATION_ID, phone_number_id: DENIED_NUMBER },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/quotes/${QUOTE_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
  });
});
