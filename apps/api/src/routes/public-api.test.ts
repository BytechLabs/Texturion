/**
 * #243 — the public API's door.
 *
 * The assertions that matter are the refusals. A public surface's whole risk
 * is that something reaches it which should not: an unknown token, a revoked
 * one, a key whose creator has left the workspace, or a key holding one scope
 * being used for another. Each of those is a separate failure and each is
 * pinned here.
 *
 * Only the network edge is stubbed, so the token hashing is real SHA-256 and
 * the request bodies go through real supabase-js encoding.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { API_KEY_PREFIX, API_KEY_REQUESTS_PER_MINUTE, PUBLIC_API_VERSION_HEADER } from "@loonext/shared";

import { Hono } from "hono";

import { API_KEY_LIMIT_WINDOW_SECONDS } from "../auth/api-key";
import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { decodeCursor } from "../http/pagination";
import { membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { stripComments } from "../test/source-tree";
import { publicApiRoutes } from "./public-api";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CREATOR = "6f0c2f0e-6a5a-4bfa-9b6e-2d6d1a6c9e01";
const KEY_ID = "cccccccc-1111-4222-8333-444444444444";
const CONVERSATION_ID = "dddddddd-1111-4222-8333-444444444444";
const TOKEN = `${API_KEY_PREFIX}0123456789abcdef0123456789abcdef`;

let auth: TestAuth;

/**
 * The public surface mounts at the ROOT, not under `/v1`, and carries its own
 * credential instead of the JWT + company-context chain.
 *
 * So it cannot use `buildTestApp`, which exists to reproduce that chain — and
 * using it would be worse than inconvenient: the routes would answer behind a
 * member session, which is the one thing this surface must never require. This
 * mirrors `index.ts`'s mount exactly, including the shared `onError`, so a
 * refusal here is shaped like a refusal in production.
 */
const app = new Hono<AppEnv>();
app.route("/", publicApiRoutes);
app.notFound((c) => errorResponse(c, "not_found", "No such route."));
app.onError((error, c) => {
  if (error instanceof ApiError) return errorResponse(c, error.code, error.message);
  throw error;
});

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * A stub where the token resolves and its creator is an active member.
 *
 * `scopes` is the knob every test below turns; the point of the surface is
 * that holding one scope grants exactly one thing.
 */
function stubWithKey(
  scopes: string[],
  role = "owner",
  labelDefaults = true,
): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_resolve_key", () => [
    { id: KEY_ID, company_id: COMPANY_ID, scopes, created_by: CREATOR },
  ]);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, role),
  );
  // #693: every task response carries its labels and repeat.
  if (labelDefaults) {
    sb.on("GET", "/rest/v1/task_tags", () => []);
    sb.on("GET", "/rest/v1/task_series", () => []);
    sb.on("GET", "/rest/v1/task_assignees", () => []);
  }
  return sb;
}

/** A public request carries a key, never a session or a company header. */
function publicRequest(path: string, init: RequestInit = {}) {
  return app.request(
    `http://localhost${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        ...(init.headers as Record<string, string> | undefined),
      },
    },
    env,
  );
}

describe("the door", () => {
  it("answers with the version on every response, including refusals", async () => {
    const sb = supabaseStub(env);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await app.request(
      "http://localhost/public/v1/me",
      { headers: {} },
      env,
    );
    expect(res.status).toBe(401);
    // A client that pins nothing still gets told what answered, which is what
    // turns "our integration broke" into a report with a fact in it.
    expect(res.headers.get(PUBLIC_API_VERSION_HEADER)).toBe("v1");
  });

  it("never looks a connected app's own token up as a key, though it starts the same way", async () => {
    const sb = supabaseStub(env);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await app.request(
      "http://localhost/public/v1/me",
      { headers: { Authorization: `Bearer lnx_app_1_${"a".repeat(43)}${"b".repeat(22)}` } },
      env,
    );
    expect(res.status).toBe(401);
    expect(sb.find("POST", "/rest/v1/rpc/api_resolve_key")).toHaveLength(0);
  });

  it("never reaches the database for something that is not one of our tokens", async () => {
    const sb = supabaseStub(env);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await app.request(
      "http://localhost/public/v1/me",
      { headers: { Authorization: "Bearer hunter2" } },
      env,
    );
    expect(res.status).toBe(401);
    // The prefix check is what keeps an unauthenticated request costing a
    // string comparison instead of a lookup.
    expect(sb.find("POST", "/rest/v1/rpc/api_resolve_key")).toHaveLength(0);
  });

  it("refuses an unknown, revoked or expired key with one indistinguishable answer", async () => {
    const sb = supabaseStub(env);
    // The RPC answers with nothing for all three cases, on purpose.
    sb.on("POST", "/rest/v1/rpc/api_resolve_key", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/me");
    expect(res.status).toBe(401);
    const body = await res.json<{ error: { message: string } }>();
    // Nothing in the answer says which of the three it was — a public endpoint
    // that distinguishes them tells whoever is guessing which guess was real.
    expect(body.error.message).toBe("That API key is not valid.");
  });

  it("stops working when the creator is no longer an active member", async () => {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_resolve_key", () => [
      { id: KEY_ID, company_id: COMPANY_ID, scopes: ["contacts:read"], created_by: CREATOR },
    ]);
    // No membership: the person was deactivated or removed.
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", () => ({
      session_revoked: false,
      session_new: false,
      member: null,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts");
    // THE ONE THAT MATTERS. A key must never become a way to keep an access
    // that has been withdrawn, and the membership is resolved live on every
    // request precisely so this cannot be cached into being true.
    expect(res.status).toBe(403);
    // Asserted by MESSAGE, not just status, and that is not fussiness. With
    // only the status, this test passed while the membership check was
    // disabled — the capability gate downstream refused a caller with no role
    // and produced the same 403. A guard whose answer is indistinguishable
    // from its neighbour's is measuring the neighbour.
    const body = await res.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("no longer active in this workspace");
  });

  it("does not reach the workspace's data when the creator has left", async () => {
    // The other half of the same claim: refusing is not enough if the query
    // already ran. Nothing below the middleware may execute.
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_resolve_key", () => [
      { id: KEY_ID, company_id: COMPANY_ID, scopes: ["contacts:read"], created_by: CREATOR },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", () => ({
      session_revoked: false,
      session_new: false,
      member: null,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    await publicRequest("/public/v1/contacts");
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("says what the key is and what it may do, without needing a scope to ask", async () => {
    const sb = stubWithKey(["contacts:read", "tasks:write"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/me");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      company_id: COMPANY_ID,
      key_id: KEY_ID,
      scopes: ["contacts:read", "tasks:write"],
    });
  });

  it("hashes the token rather than sending it", async () => {
    const sb = stubWithKey(["contacts:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    await publicRequest("/public/v1/me");

    const [call] = sb.find("POST", "/rest/v1/rpc/api_resolve_key");
    const body = call.body as { p_token_hash: string };
    expect(body.p_token_hash).toMatch(/^[0-9a-f]{64}$/);
    // The token itself must not appear anywhere in what we send.
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });
});

describe("scopes are the second gate", () => {
  it("lets a key read contacts when it holds contacts:read", async () => {
    const sb = stubWithKey(["contacts:read"]);
    sb.on("GET", "/rest/v1/contacts", () => [{ id: "ct-1", phone_e164: "+14165550100" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts");
    expect(res.status).toBe(200);
    const body = await res.json<{ data: unknown[]; limit: number }>();
    expect(body.data).toHaveLength(1);
    expect(body.limit).toBe(25);

    const [call] = sb.find("GET", "/rest/v1/contacts");
    expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    // The published column list is the enforcement — a `select("*")` here
    // would publish every internal column as a shape somebody parses.
    expect(call.url.searchParams.get("select")).not.toContain("custom_fields");
  });

  it("#695: publishes a contact's tags as plain names, and not the join row", async () => {
    const sb = stubWithKey(["contacts:read"]);
    sb.on("GET", "/rest/v1/contacts", () => [
      {
        id: "ct-1",
        phone_e164: "+14165550100",
        contact_tags: [{ tags: { name: "Warranty" } }, { tags: { name: "Commercial" } }],
      },
      { id: "ct-2", phone_e164: "+14165550101", contact_tags: [] },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts");
    const body = await res.json<{ data: Record<string, unknown>[] }>();
    expect(body.data[0].tags).toEqual(["Commercial", "Warranty"]);
    expect(body.data[0]).not.toHaveProperty("contact_tags");
    expect(body.data[1].tags).toEqual([]);
  });

  it("refuses a read to a key that can only write", async () => {
    // Write does not imply read. A key that may create a contact has no
    // business enumerating the customer list.
    const sb = stubWithKey(["contacts:write"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts");
    expect(res.status).toBe(403);
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("refuses a write to a key that can only read", async () => {
    const sb = stubWithKey(["contacts:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "+14165550100" }),
    });
    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("refuses every route to a key holding no scope at all", async () => {
    const sb = stubWithKey([]);
    stubFetch(jwksRoute(auth), sb.route);

    for (const path of ["/public/v1/contacts", "/public/v1/tasks"]) {
      const res = await publicRequest(path);
      expect(res.status, path).toBe(403);
    }
  });

  it("still applies the CREATOR's capability, not just the key's scope", async () => {
    // A bookkeeper holds billing and nothing else (#315). Their key carries
    // their role, so the same scopes reach less than an owner's would — which
    // is the whole point of a key acting AS the person who made it.
    const sb = stubWithKey(["contacts:read"], "bookkeeper");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts");
    expect(res.status).toBe(403);
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
  });
});

describe("public list pagination", () => {
  const createdAt = "2026-11-17T12:00:00Z";
  const ids = [
    "aaaaaaaa-0000-4000-8000-000000000003",
    "aaaaaaaa-0000-4000-8000-000000000002",
    "aaaaaaaa-0000-4000-8000-000000000001",
  ];
  const rows = ids.map((id) => ({ id, created_at: createdAt }));

  it.each([
    { scope: "contacts:read", route: "/contacts", table: "contacts" },
    { scope: "tasks:read", route: "/tasks", table: "tasks" },
    {
      scope: "messages:read",
      route: `/conversations/${CONVERSATION_ID}/messages`,
      table: "messages",
    },
  ])("continues the $table list when timestamps tie", async ({ scope, route, table }) => {
    const sb = stubWithKey([scope]);
    const restPath = `/rest/v1/${table}`;
    if (table === "messages") {
      sb.on("GET", "/rest/v1/conversations", (call) =>
        call.url.searchParams.get("select") === "created_at"
          ? []
          : [{ id: CONVERSATION_ID, phone_number_id: null }],
      );
    }
    sb.on("GET", restPath, (call) => {
      const params = call.url.searchParams;
      expect(params.get("limit")).toBe("3");
      expect(params.get("order")).toBe("created_at.desc,id.desc");
      expect(params.get("company_id")).toBe(`eq.${COMPANY_ID}`);
      const cursorFilter = params.get("or");
      if (cursorFilter === null) return rows;
      expect(cursorFilter).toBe(
        `(created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${ids[1]}))`,
      );
      return rows.slice(2);
    });
    stubFetch(jwksRoute(auth), sb.route);

    const first = await publicRequest(`/public/v1${route}?limit=2`);
    expect(first.status).toBe(200);
    const page = await first.json<{ data: { id: string }[]; next_cursor: string; limit: number }>();
    expect(page.limit).toBe(2);
    expect(page.data.map(({ id }) => id)).toEqual(ids.slice(0, 2));
    expect(decodeCursor(page.next_cursor)).toEqual({ ts: createdAt, id: ids[1] });

    const second = await publicRequest(`/public/v1${route}?limit=2&cursor=${page.next_cursor}`);
    expect(second.status).toBe(200);
    const end = await second.json<{ data: { id: string }[]; next_cursor: null }>();
    expect(end.data.map(({ id }) => id)).toEqual(ids.slice(2));
    expect(end.next_cursor).toBeNull();
  });

  it("passes the last activity cursor to the conversation list", async () => {
    const sb = stubWithKey(["conversations:read"]);
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", (call) => {
      const input = call.body as { p_cursor_id: string | null };
      return (input.p_cursor_id === null ? ids : ids.slice(2)).map((id) => ({
        id,
        last_message_at: createdAt,
      }));
    });
    stubFetch(jwksRoute(auth), sb.route);

    const path = "/public/v1/conversations?limit=2&status=open";
    const first = await publicRequest(path);
    expect(first.status).toBe(200);
    const page = await first.json<{ data: { id: string }[]; next_cursor: string }>();
    expect(page.data.map(({ id }) => id)).toEqual(ids.slice(0, 2));

    const second = await publicRequest(`${path}&cursor=${page.next_cursor}`);
    expect(second.status).toBe(200);
    const nextPage = await second.json();
    expect(nextPage).toMatchObject({ data: [{ id: ids[2] }], next_cursor: null });
    const calls = sb.find("POST", "/rest/v1/rpc/api_list_conversations");
    expect(calls[0].body).toMatchObject({ p_cursor_id: null, p_cursor_ts: null, p_limit: 3 });
    expect(calls[1].body).toMatchObject({
      p_cursor_id: ids[1],
      p_cursor_ts: createdAt,
      p_limit: 3,
      p_status: "open",
    });
  });

  it("normalizes the phone filter before looking up contacts", async () => {
    const sb = stubWithKey(["contacts:read"]);
    sb.on("GET", "/rest/v1/contacts", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await publicRequest("/public/v1/contacts?phone=(416)%20555-0100");
    expect(response.status).toBe(200);
    const [call] = sb.find("GET", "/rest/v1/contacts");
    expect(call.url.searchParams.get("phone_e164")).toBe("eq.+14165550100");
  });

  it("matches both standalone tasks and tasks from the contact's live threads", async () => {
    const sb = stubWithKey(["tasks:read"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: ids[1], level: "none" },
    ]);
    sb.on("GET", "/rest/v1/tasks", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await publicRequest(`/public/v1/tasks?contact_id=${ids[0]}`);
    expect(response.status).toBe(200);
    const [call] = sb.find("GET", "/rest/v1/tasks");
    expect(call.url.searchParams.get("select")).toContain(
      "conversations!conversation_id()",
    );
    expect(call.url.searchParams.get("conversations.contact_id")).toBe(`eq.${ids[0]}`);
    expect(call.url.searchParams.get("conversations.deleted_at")).toBe("is.null");
    expect(call.url.searchParams.get("conversations.or")).toBe(
      `(phone_number_id.is.null,phone_number_id.not.in.(${ids[1]}))`,
    );
    expect(call.url.searchParams.get("or")).toBe(
      `(contact_id.eq.${ids[0]},conversations.not.is.null)`,
    );
  });

  it("leaves out tasks on numbers hidden from the key's maker", async () => {
    const sb = stubWithKey(["tasks:read"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: ids[1], level: "none" },
    ]);
    sb.on("GET", "/rest/v1/tasks", () => [
      { id: "t1", message_id: "m1", source_call_id: null, hidden_line: null },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await publicRequest("/public/v1/tasks");
    expect(response.status).toBe(200);
    const query = sb.find("GET", "/rest/v1/tasks")[0].url.searchParams;
    expect(query.get("select")).toContain("hidden_line:conversations!conversation_id()");
    expect(query.get("hidden_line.phone_number_id")).toBe(`in.(${ids[1]})`);
    expect(query.get("hidden_line")).toBe("is.null");
    const body = await response.json<{ data: Record<string, unknown>[] }>();
    expect(body.data[0]).not.toHaveProperty("hidden_line");
  });

  it.each([
    ["contacts:read", "/contacts?cursor=invalid"],
    ["contacts:read", "/contacts?phone=invalid"],
    ["tasks:read", "/tasks?contact_id=invalid"],
  ])("rejects invalid list input on %s %s", async (scope, route) => {
    const sb = stubWithKey([scope]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await publicRequest(`/public/v1${route}`);
    expect(response.status).toBe(422);
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/tasks")).toHaveLength(0);
  });
});

describe("#106 travels with the key", () => {
  it("filters the conversation list by the CREATOR's number access", async () => {
    // A restricted MEMBER, not an owner: resolveNumberAccess short-circuits
    // to unrestricted for owner/admin, so an owner here would exercise none of
    // the deny-list path this test is about.
    const sb = stubWithKey(["conversations:read"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: "nnnnnnnn-1111-4222-8333-444444444444", level: "none" },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/conversations");
    expect(res.status).toBe(200);

    // THE ONE THAT MATTERS. A key must not enumerate conversations on a number
    // its creator cannot see, and the deny list has to reach the query — not
    // merely be computed and dropped.
    const [call] = sb.find("POST", "/rest/v1/rpc/api_list_conversations");
    const body = call.body as { p_hidden_number_ids: string[] };
    expect(body.p_hidden_number_ids).toEqual([
      "nnnnnnnn-1111-4222-8333-444444444444",
    ]);
  });

  it("404s a thread on a number the creator cannot see", async () => {
    const sb = stubWithKey(["messages:read"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: "nnnnnnnn-1111-4222-8333-444444444444", level: "none" },
    ]);
    // The conversation exists, on the denied number.
    sb.on("GET", "/rest/v1/conversations", (call) =>
      call.url.searchParams.get("select") === "created_at"
        ? []
        : [{ id: CONVERSATION_ID, phone_number_id: "nnnnnnnn-1111-4222-8333-444444444444" }],
    );
    sb.on("GET", "/rest/v1/messages", () => [{ id: "m-1" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest(`/public/v1/conversations/${CONVERSATION_ID}/messages`);
    // 404, not 403: a thread on a hidden number is indistinguishable from one
    // that does not exist, which is what stops a key probing for them.
    expect(res.status).toBe(404);
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
  });

  it("reads a thread the creator can see, scoped to the workspace", async () => {
    const sb = stubWithKey(["messages:read"]);
    sb.on("GET", "/rest/v1/conversations", (call) =>
      call.url.searchParams.get("select") === "created_at"
        ? []
        : [{ id: CONVERSATION_ID, phone_number_id: null }],
    );
    sb.on("GET", "/rest/v1/messages", () => [
      { id: "m-1", direction: "inbound", body: "the boiler is out" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest(`/public/v1/conversations/${CONVERSATION_ID}/messages`);
    expect(res.status).toBe(200);

    const [call] = sb.find("GET", "/rest/v1/messages");
    expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(call.url.searchParams.get("conversation_id")).toBe(`eq.${CONVERSATION_ID}`);
    // A deliberate subset. Every column published becomes a shape somebody
    // parses, and `error_detail` is the carrier's sentence, not ours to promise.
    expect(call.url.searchParams.get("select")).not.toContain("error_detail");
  });
});

describe("sending", () => {
  it("refuses a send with no Idempotency-Key, before anything is written", async () => {
    // An integration retries — that is what makes it an integration — and a
    // send endpoint without a key turns every network blip into a second text
    // to a real customer.
    const sb = stubWithKey(["messages:send"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/messages", {
      method: "POST",
      body: JSON.stringify({ conversation_id: CONVERSATION_ID, body: "on my way" }),
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/rpc/gate_outbound_send")).toHaveLength(0);
  });

  it("refuses a send to a key without messages:send, even one that can read", async () => {
    const sb = stubWithKey(["conversations:read", "messages:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/messages", {
      method: "POST",
      headers: { "Idempotency-Key": "k-1" },
      body: JSON.stringify({ conversation_id: CONVERSATION_ID, body: "on my way" }),
    });
    // Reading a thread never grants the right to speak on the workspace's
    // number — the only scope that can put the business's number on a
    // stranger's phone is its own.
    expect(res.status).toBe(403);
  });

  it("owns no part of the send order — it delegates the whole sequence", () => {
    // THE ONE THAT MATTERS, and it is asserted on the SOURCE for the same
    // reason `send-paths.test.ts` is: the claim is about which code exists,
    // not about what one request did. Opt-out is carrier truth — a STOP can
    // only be lifted by the customer — and the danger is not that this route
    // gets the order wrong today. It is that it grows its own copy of it, and
    // the copy drifts.
    //
    // So: this file may call the shared sequence, and may not reach for any of
    // the pieces the sequence is made of.
    const source = stripComments(
      readFileSync(join(import.meta.dirname, "public-api.ts"), "utf8"),
    );

    expect(source).toContain("sendTextToConversation(");
    for (const piece of [
      "runPreSendGates(",
      "gateOutboundSend(",
      "dispatchOutbound(",
      "applySendMergeFields(",
    ]) {
      expect(source).not.toContain(piece);
    }
  });
});

describe("writes", () => {
  it("upserts a contact so a connector replaying its queue does not duplicate", async () => {
    const sb = stubWithKey(["contacts:write"]);
    // #581: a brand-new number takes the insert arm, so the lookup answers empty.
    sb.on("GET", "/rest/v1/contacts", () => []);
    const saved = {
      id: "ct-1",
      phone_e164: "+14165550100",
      name: "Maria Alvarez",
      email: "maria@example.com",
      notes: "Gate code 4411",
    };
    sb.on("POST", "/rest/v1/contacts", () => [saved]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "(416) 555-0100", name: "Maria Alvarez" }),
    });
    expect(res.status).toBe(201);
    // A key is answered with the whole contact, as it always was: only a
    // connected app that may not read customers gets less (D325).
    await expect(res.clone().json()).resolves.toEqual(saved);

    const [call] = sb.find("POST", "/rest/v1/contacts");
    // A replayed queue is the normal case for an integration, not the
    // exception, so the conflict target has to be the one the first-party
    // route uses.
    expect(call.url.searchParams.get("on_conflict")).toBe("company_id,phone_e164");
    expect(call.headers.get("prefer")).toContain("resolution=merge-duplicates");
    expect(call.body).toMatchObject({
      company_id: COMPANY_ID,
      phone_e164: "+14165550100",
      name: "Maria Alvarez",
      created_by_user_id: CREATOR,
    });
  });

  it("rejects a number outside the supported contact phone format", async () => {
    const sb = stubWithKey(["contacts:write"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "+44 20 7946 0958" }),
    });
    expect(res.status).toBe(422);
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("creates a public booking and runs reminder and assignment follow-ups", async () => {
    const sb = stubWithKey(["tasks:write"]);
    const due = new Date(Date.now() + 3 * 86_400_000);
    due.setUTCHours(18, 0, 0, 0);
    const task = {
      id: "11111111-1111-4111-8111-111111111112",
      title: "Fix the boiler",
      message_id: "11111111-1111-4111-8111-111111111111",
      conversation_id: CONVERSATION_ID,
      due_at: due.toISOString(),
      reminders_off: false,
    };
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      outcome: "created",
      task,
    }));
    sb.on("GET", "/rest/v1/tasks", () => [{
      ...task,
      appointment_at: task.due_at,
      appointment_on: null,
      conversations: { contact_phone_e164: "+14165550100", contacts: { timezone: "America/Toronto" } },
      companies: { locale: null, name: "Ace Plumbing", timezone: "America/Toronto" },
    }]);
    sb.on("GET", "/rest/v1/appointment_reminder_rules", () => [
      { offset_minutes: 120, body: "See you before the visit.", enabled: true },
    ]);
    sb.on("GET", "/rest/v1/companies", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [{ phone_number_id: null }]);
    sb.on("GET", "/rest/v1/company_members", () => [{ user_id: MEMBER_ID, role: "member" }]);
    sb.on("GET", "/rest/v1/notification_prefs", () => [{ user_id: MEMBER_ID, push_enabled: false }]);
    sb.on("POST", "/rest/v1/rpc/api_sync_task_reminders", () => ({ outcome: "synced", added: 1 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({
        message_id: task.message_id,
        title: task.title,
        due_at: task.due_at,
        assigned_user_id: MEMBER_ID,
      }),
    });
    expect(res.status).toBe(201);

    const [call] = sb.find("POST", "/rest/v1/rpc/api_create_public_task");
    expect(call.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_actor_user_id: CREATOR,
      p_idempotency_key: null,
      p_task: { title: task.title, due_at: task.due_at, assigned_user_id: MEMBER_ID },
    });
    const [preferenceRead] = sb.find("GET", "/rest/v1/notification_prefs");
    expect(preferenceRead.url.searchParams.get("user_id")).toBe(`eq.${MEMBER_ID}`);
    const [reminderSync] = sb.find("POST", "/rest/v1/rpc/api_sync_task_reminders");
    expect(reminderSync.body).toMatchObject({
      p_task_id: task.id,
      p_reminders: [{ offset_minutes: 120, body: "See you before the visit." }],
    });
  });

  it("returns the existing task for an idempotent replay", async () => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      outcome: "replayed",
      task: { id: "tk-1", title: "Fix the boiler" },
    }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      headers: { "Idempotency-Key": "task-create-1" },
      body: JSON.stringify({ title: "Fix the boiler" }),
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ id: "tk-1" });
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")[0].body).toMatchObject({
      p_api_key_id: KEY_ID,
      p_idempotency_key: "task-create-1",
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_sync_task_reminders")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/notification_prefs")).toHaveLength(0);
  });

  it("returns a keyed conflict when a task request reuses an idempotency key", async () => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({ outcome: "key_conflict" }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      headers: { "Idempotency-Key": "task-create-1" },
      body: JSON.stringify({ title: "Check the furnace" }),
    });

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "conflict", message_key: "apiRefusals.taskCreateKeyUsed" },
    });
  });

  it.each([
    [{ outcome: "tag_not_found" }, { message_key: "apiRefusals.publicTaskUnknownTag" }],
    [{ outcome: "needs_due" }, { message_key: "apiRefusals.publicTaskRepeatNeedsDueDate" }],
    [{ outcome: "invalid" }, { message_key: "apiRefusals.publicTaskInvalidRepeat" }],
    [
      { outcome: "invalid", reason: "ends" },
      { message_key: "apiRefusals.publicTaskInvalidRepeatField", message_vars: { field: "ends" } },
    ],
  ])("returns a catalogue key for task refusal %j", async (outcome, reference) => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => outcome);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "Check the furnace" }),
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "validation_failed", ...reference },
    });
  });

  it("creates a task with a priority, labels and a repeat (#693)", async () => {
    const TAG = "66666666-0000-4000-8000-000000000066";
    const sb = stubWithKey(["tasks:write"], "owner", false);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      outcome: "created",
      task: { id: "tk-3", title: "Annual backflow test", priority: "high", series_id: "s-1" },
    }));
    sb.on("GET", "/rest/v1/task_assignees", () => []);
    sb.on("GET", "/rest/v1/task_tags", () => [
      { task_id: "tk-3", tag: { id: TAG, name: "inspection", color: null } },
    ]);
    sb.on("GET", "/rest/v1/task_series", () => [
      {
        id: "s-1", kind: "schedule", unit: "year", every: 1, weekdays: null,
        month_day: null, nth: null, nth_weekday: null, ends_kind: "never",
        ends_on: null, ends_after: null, paused: false, stopped_at: null,
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: "Annual backflow test",
        due_at: "2027-05-01T14:00:00.000Z",
        priority: "high",
        label_ids: [TAG],
        repeat: { kind: "schedule", unit: "year" },
      }),
    });
    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")[0].body).toMatchObject({
      p_task: { priority: "high", label_ids: [TAG], repeat: { kind: "schedule", unit: "year" } },
    });
    const body = await res.json<{
      priority: string; labels: { name: string }[]; repeat: { unit: string }; series_id?: string;
    }>();
    expect(body.priority).toBe("high");
    expect(body.labels[0].name).toBe("inspection");
    expect(body.repeat.unit).toBe("year");
    expect(body).not.toHaveProperty("series_id");
  });

  it("a schedule needs a due_at, said before anything is created (#693)", async () => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({ outcome: "created", task: { id: "x" } }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "Weekly", repeat: { kind: "schedule", unit: "week" } }),
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")).toHaveLength(0);
  });

  it("creates a standalone task from a title alone, with source null", async () => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      outcome: "created",
      task: { id: "tk-2", title: "Order a filter", message_id: null, source_call_id: null },
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: "Order a filter",
        contact_id: "22222222-2222-4222-8222-222222222222",
      }),
    });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ source: null, message_id: null });
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")[0].body).toMatchObject({
      p_task: { title: "Order a filter", contact_id: "22222222-2222-4222-8222-222222222222" },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_sync_task_reminders")).toHaveLength(0);
  });

  it("creates a task for a crew and reports assignee_ids with assigned_user_id as the first (#689 C)", async () => {
    const A = "aaaaaaaa-0000-4000-8000-0000000000a1";
    const B = "bbbbbbbb-0000-4000-8000-0000000000b2";
    const sb = stubWithKey(["tasks:write"], "owner", false);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      outcome: "created",
      task: { id: "tk-9", title: "Install", assigned_user_id: A, series_id: null },
    }));
    sb.on("GET", "/rest/v1/task_tags", () => []);
    sb.on("GET", "/rest/v1/task_series", () => []);
    sb.on("GET", "/rest/v1/task_assignees", () => [
      { task_id: "tk-9", user_id: A },
      { task_id: "tk-9", user_id: B },
    ]);
    sb.on("GET", "/rest/v1/company_members", () => [{ user_id: A }, { user_id: B }]);
    sb.on("GET", "/rest/v1/notification_prefs", () => [
      { user_id: A, push_enabled: false },
      { user_id: B, push_enabled: false },
    ]);
    sb.on("GET", "/rest/v1/profiles", () => [
      { user_id: A, display_name: "Ana" },
      { user_id: B, display_name: "Ben" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "Install", assignee_ids: [A, B] }),
    });
    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")[0].body).toMatchObject({
      p_task: { assignee_ids: [A, B] },
    });
    const body = await res.json<Record<string, unknown>>();
    expect(body.assigned_user_id).toBe(A);
    expect(body.assignee_ids).toEqual([A, B]);
    // Names stay internal.
    expect(body).not.toHaveProperty("assignees");
  });

  it("refuses more than ten assignees (#689 C)", async () => {
    const sb = stubWithKey(["tasks:write"], "owner", false);
    stubFetch(jwksRoute(auth), sb.route);
    const ids = Array.from({ length: 11 }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "Too many", assignee_ids: ids }),
    });
    expect(res.status).toBe(422);
  });

  it("refuses a task with neither a message nor a title", async () => {
    const sb = stubWithKey(["tasks:write"]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ description: "no title" }),
    });
    expect(res.status).toBe(422);
  });

  it("reports an already-promoted message as a conflict rather than a 500", async () => {
    const sb = stubWithKey(["tasks:write"]);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({ outcome: "conflict" }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ message_id: "11111111-1111-4111-8111-111111111111" }),
    });
    expect(res.status).toBe(409);
  });

  it("names what each task came from, and keeps message_id for old integrations", async () => {
    const sb = stubWithKey(["tasks:read"]);
    sb.on("GET", "/rest/v1/tasks", () => [
      { id: "t1", message_id: "m1", source_call_id: null },
      { id: "t2", message_id: null, source_call_id: "c1" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks");
    const body = await res.json<{ data: Record<string, unknown>[] }>();
    expect(body.data[0]).toMatchObject({
      message_id: "m1",
      source: { kind: "message", id: "m1" },
    });
    expect(body.data[1]).toMatchObject({
      message_id: null,
      source: { kind: "call", id: "c1" },
    });
    expect(body.data[1]).not.toHaveProperty("source_call_id");
  });

  it("bounds a page even when the caller asks for everything", async () => {
    const sb = stubWithKey(["tasks:read"]);
    sb.on("GET", "/rest/v1/tasks", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks?limit=100000");
    expect(res.status).toBe(200);
    await expect(res.json<{ limit: number }>()).resolves.toMatchObject({ limit: 100 });
  });
});

describe("REST hooks — how Zapier and Make actually work", () => {
  it("subscribes, records the key that did it, and shows the secret once", async () => {
    const sb = stubWithKey(["webhooks:manage", "tasks:read"]);
    sb.on("POST", "/rest/v1/webhook_endpoints", () => [
      { id: "wh-1", url: "https://hooks.zapier.com/x", events: ["task.created"] },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://hooks.zapier.com/x",
        events: ["task.created"],
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json<{ secret_once: string }>();
    expect(body.secret_once.startsWith("whsec_")).toBe(true);

    const insert = sb.find("POST", "/rest/v1/webhook_endpoints")[0].body as {
      created_by_api_key_id: string;
      secret: string;
    };
    // The bound that makes unsubscribe safe: the endpoint remembers which key
    // made it.
    expect(insert.created_by_api_key_id).toBe(KEY_ID);
    expect(insert.secret).toBe(body.secret_once);
  });

  it("refuses an address the settings screen would refuse", async () => {
    // A connector is not more trusted than a person. Same SSRF gate.
    const sb = stubWithKey(["webhooks:manage", "tasks:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://169.254.169.254/latest/meta-data/",
        events: ["task.created"],
      }),
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/webhook_endpoints")).toHaveLength(0);
  });

  it("unsubscribes only what THIS key created", async () => {
    const sb = stubWithKey(["webhooks:manage", "tasks:read"]);
    sb.on("DELETE", "/rest/v1/webhook_endpoints", () => [{ id: "wh-1" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest(
      "/public/v1/webhooks/dddddddd-1111-4222-8333-444444444444",
      { method: "DELETE" },
    );
    expect(res.status).toBe(204);

    // THE ONE THAT MATTERS. Without this filter a Zap could tear down a
    // webhook the same person set up by hand in Settings, or one belonging to
    // a different Zap — invisible until the messages stopped arriving.
    const [call] = sb.find("DELETE", "/rest/v1/webhook_endpoints");
    expect(call.url.searchParams.get("created_by_api_key_id")).toBe(`eq.${KEY_ID}`);
    expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("404s a webhook this key did not create", async () => {
    const sb = stubWithKey(["webhooks:manage", "tasks:read"]);
    // The filtered delete matches nothing — somebody else's endpoint.
    sb.on("DELETE", "/rest/v1/webhook_endpoints", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest(
      "/public/v1/webhooks/dddddddd-1111-4222-8333-444444444444",
      { method: "DELETE" },
    );
    expect(res.status).toBe(404);
  });

  it("refuses both routes to a key without the scope", async () => {
    const sb = stubWithKey(["tasks:read", "contacts:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const created = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({ url: "https://hooks.example.com/x", events: ["task.created"] }),
    });
    expect(created.status).toBe(403);

    const removed = await publicRequest(
      "/public/v1/webhooks/dddddddd-1111-4222-8333-444444444444",
      { method: "DELETE" },
    );
    expect(removed.status).toBe(403);
  });
});

describe("#243 acceptance: a key cannot reach a number its owner cannot", () => {
  /**
   * The issue's fourth acceptance line, asserted on every route that touches a
   * number rather than on the one that was easiest to stub.
   *
   * Three routes reach conversation data: the thread list, one thread's
   * messages, and the send. Each resolves #106 through a different helper, so
   * "the send is fine because the list is" is not an argument — it is the
   * assumption that leaves one of three open.
   */
  const HIDDEN = "nnnnnnnn-1111-4222-8333-444444444444";

  /** A restricted MEMBER: owner/admin short-circuit to unrestricted. */
  function restrictedKey(scopes: string[]): SupabaseStub {
    const sb = stubWithKey(scopes, "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: HIDDEN, level: "none" },
    ]);
    return sb;
  }

  it("the thread list is filtered by the deny list", async () => {
    const sb = restrictedKey(["conversations:read"]);
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    await publicRequest("/public/v1/conversations");

    const body = sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body as {
      p_hidden_number_ids: string[];
    };
    expect(body.p_hidden_number_ids).toEqual([HIDDEN]);
  });

  it("a thread on a hidden number 404s, and its messages are never read", async () => {
    const sb = restrictedKey(["messages:read"]);
    sb.on("GET", "/rest/v1/conversations", (call) =>
      call.url.searchParams.get("select") === "created_at"
        ? []
        : [{ id: CONVERSATION_ID, phone_number_id: HIDDEN }],
    );
    sb.on("GET", "/rest/v1/messages", () => [{ id: "m-1" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest(
      `/public/v1/conversations/${CONVERSATION_ID}/messages`,
    );
    expect(res.status).toBe(404);
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
  });

  it("a send to a hidden number is refused before the carrier is reached", async () => {
    // THE ONE MOST WORTH PINNING. The send runs the deny list through a THIRD
    // helper — `assertNumberLevel` with need "text", inside the shared
    // sequence — so it is the route where "the others are filtered" proves
    // nothing at all.
    const sb = restrictedKey(["messages:send"]);
    sb.on("GET", "/rest/v1/conversations", (call) =>
      call.url.searchParams.get("select") === "created_at"
        ? []
        : [
            {
              id: CONVERSATION_ID,
              contact_id: "ct-1",
              phone_number_id: HIDDEN,
              contact_phone_e164: "+14165550100",
              contacts: { id: "ct-1", name: "Maria", address: null, timezone: null },
              phone_numbers: { id: HIDDEN, number_e164: "+14165550111", status: "active" },
              companies: { id: COMPANY_ID, name: "Ace Plumbing" },
            },
          ],
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/messages", {
      method: "POST",
      headers: { "Idempotency-Key": "k-1" },
      body: JSON.stringify({ conversation_id: CONVERSATION_ID, body: "on my way" }),
    });

    expect(res.status).toBeGreaterThanOrEqual(400);
    // Nothing was queued and nothing reached Telnyx.
    expect(sb.find("POST", "/rest/v1/rpc/gate_outbound_send")).toHaveLength(0);
  });
});

/**
 * #581 finding 3 — `webhooks:manage` is not a read-everything scope.
 *
 * ## What it was
 *
 * A key granted ONLY `webhooks:manage` — the scope a customer grants a Zapier
 * or Make connector believing it can do nothing but manage its own
 * subscription — was refused by `GET /public/v1/messages`, `/conversations`
 * and `/contacts`. It then subscribed to `message.received` and received, from
 * the next inbound text onward, every message body with both E.164 numbers,
 * every Whisper voicemail transcript, and every new contact — pushed to a URL
 * of its own choosing.
 *
 * ## Why two gates did not stop it
 *
 * `requireScope("webhooks:manage")` asked for the wrong thing, and
 * `requireCapability("settings.manage")` asks about the ROLE OF THE PERSON WHO
 * MINTED THE KEY rather than about the key's own delegation — so a key narrowed
 * to nothing still passed it. That is the exact failure the two-gate design was
 * written to prevent, and it defeated the invariant the feature's own migration
 * is named for: `a_key_can_do_less_than_the_person_who_made_it`.
 *
 * The three existing subscribe tests all used `task.created`, so none of them
 * ever asked a key to reach data it could not already read.
 */
describe("#581 a key cannot subscribe past its own scopes", () => {
  it.each(["payment.paid", "payment.refunded", "quote.accepted"])(
    "requires conversations:read to subscribe to %s",
    async (event) => {
      const sb = stubWithKey(["webhooks:manage"]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await publicRequest("/public/v1/webhooks", {
        method: "POST",
        body: JSON.stringify({ url: "https://example.invalid/events", events: [event] }),
      });
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({
        error: { message: expect.stringContaining("conversations:read") },
      });
      expect(sb.find("POST", "/rest/v1/webhook_endpoints")).toHaveLength(0);
    },
  );

  it("refuses message events to a key that cannot read messages", async () => {
    // THE ATTACK: the scope a connector is given, pointed at everything.
    const sb = stubWithKey(["webhooks:manage"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://hooks.zapier.com/x",
        events: ["message.received"],
      }),
    });

    expect(res.status).toBe(403);
    // The refusal NAMES the scope. A connector author reading "forbidden"
    // learns nothing, and the next thing they try is a broader key.
    const body = await res.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("messages:read");
    // And nothing was created on the way to refusing.
    expect(sb.find("POST", "/rest/v1/webhook_endpoints")).toHaveLength(0);
  });

  it("refuses voicemail transcripts to a key that cannot read conversations", async () => {
    // The one whose payload is least obvious from its name: a voicemail event
    // carries a transcript of what the customer said.
    const sb = stubWithKey(["webhooks:manage"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://hooks.zapier.com/x",
        events: ["voicemail.received"],
      }),
    });

    expect(res.status).toBe(403);
    expect(
      (await res.json<{ error: { message: string } }>()).error.message,
    ).toContain("conversations:read");
  });

  it("refuses the whole subscription when one event of several is out of scope", async () => {
    // A mixed list must not be granted in part. Subscribing is one act, and a
    // partial grant would be a subscription the caller did not ask for.
    const sb = stubWithKey(["webhooks:manage", "tasks:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://hooks.zapier.com/x",
        events: ["task.created", "message.received"],
      }),
    });

    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/webhook_endpoints")).toHaveLength(0);
  });

  it("allows a key that genuinely holds the read scope", async () => {
    // The other half: a gate that refuses everybody is an outage, not a gate.
    const sb = stubWithKey(["webhooks:manage", "messages:read"]);
    sb.on("POST", "/rest/v1/webhook_endpoints", () => [
      {
        id: "wh-1",
        url: "https://hooks.zapier.com/x",
        events: ["message.received"],
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({
        url: "https://hooks.zapier.com/x",
        events: ["message.received"],
      }),
    });

    expect(res.status).toBe(201);
  });
});

/**
 * #581 — the public task route respects #106, like its first-party twin.
 *
 * `POST /public/v1/tasks` promotes a MESSAGE. Creating a task on a message the
 * key's creator cannot see is two things at once: work appearing on a thread
 * they are denied, and — because the task title defaults to the message body —
 * a way to read that body straight back out of the task list.
 *
 * `routes/tasks.ts` has made this check on the identical act since it shipped.
 * The public twin did not, which is the same shape of gap the quotes feature
 * had: a second route onto one capability, written without the check the first
 * one carries.
 */
describe("#581 a key cannot promote a message on a denied line", () => {
  const DENIED_NUMBER = "99999999-8888-4777-8666-555555555555";
  const MESSAGE_ID = "77777777-6666-4555-8444-333333333333";

  it("refuses when the key's creator cannot see the message's thread", async () => {
    const sb = stubWithKey(["tasks:write"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: DENIED_NUMBER, level: "none" },
    ]);
    sb.on("GET", "/rest/v1/messages", () => [
      { conversation_id: CONVERSATION_ID },
    ]);
    sb.on("GET", "/rest/v1/conversations", () => [
      { id: CONVERSATION_ID, phone_number_id: DENIED_NUMBER },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ message_id: MESSAGE_ID, title: "Fix the sink" }),
    });

    // 404, not 403: a thread on a number the creator cannot see must be
    // indistinguishable from one that does not exist.
    expect(res.status).toBe(404);
    // And nothing was written on the way to refusing.
    expect(sb.find("POST", "/rest/v1/rpc/api_create_public_task")).toHaveLength(0);
  });

  it("lets an unrestricted key through", async () => {
    // A check that refuses everybody is an outage, not a check.
    const sb = stubWithKey(["tasks:write"], "member");
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("POST", "/rest/v1/rpc/api_create_public_task", () => ({
      task: { id: "task-1", title: "Fix the sink" },
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/tasks", {
      method: "POST",
      body: JSON.stringify({ message_id: MESSAGE_ID, title: "Fix the sink" }),
    });

    expect(res.status).not.toBe(404);
  });
});

/**
 * #581 — a connector replaying its queue does not rewrite who added a customer.
 *
 * The public route reused the raw upsert shape without the branch its
 * first-party twin carries. A bare `.upsert()` is `ON CONFLICT DO UPDATE` over
 * every column in the payload, `created_by_user_id` included — so every replay
 * silently restamped "who first added this customer" as the key's creator, and
 * never stamped `updated_by_user_id` at all.
 *
 * Not cosmetic: `contacts.ts` projects `created_by_name` and `updated_by_name`
 * from those columns, so the screen a person reads to answer "who brought this
 * customer in" was being overwritten by a machine — wrong in the direction that
 * erases somebody's work.
 */
describe("#581 replaying a contact preserves its attribution", () => {
  it("returns the owner ID for an alternate number without creating a contact", async () => {
    const sb = stubWithKey(["contacts:write"]);
    sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
      { id: "ct-existing", requested_number: "+14165550101", phone_e164: "+14165550100", deleted_at: null },
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await publicRequest("/public/v1/contacts", {
      method: "POST", body: JSON.stringify({ phone_e164: "+14165550101" }),
    });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ error: { existing_contact_id: "ct-existing" } });
    expect(sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("normalizes a formatted number and updates the existing live contact", async () => {
    const sb = stubWithKey(["contacts:write"]);
    sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
      { id: "ct-existing", phone_e164: "+14165550100", deleted_at: null },
    ]);
    sb.on("PATCH", "/rest/v1/contacts", () => [
      { id: "ct-existing", phone_e164: "+14165550100" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "+1 (416) 555-0100", name: "Maria Alvarez" }),
    });
    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_contact_number_owners")[0].body)
      .toEqual({ p_company_id: COMPANY_ID, p_numbers: ["+14165550100"] });

    // THE ASSERTION: no INSERT at all, so there is nothing to overwrite with.
    expect(sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
    const [patch] = sb.find("PATCH", "/rest/v1/contacts");
    expect(patch.body).toMatchObject({
      name: "Maria Alvarez",
      updated_by_user_id: CREATOR,
    });
    // And the column that says who FIRST added them is not in the payload, so
    // it cannot be rewritten by a replay.
    expect(Object.keys(patch.body as object)).not.toContain(
      "created_by_user_id",
    );
  });

  it("a key that sends only the number still goes through the same update, as before (D325)", async () => {
    const sb = stubWithKey(["contacts:write"]);
    sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
      { id: "ct-existing", phone_e164: "+14165550100", deleted_at: null },
    ]);
    sb.on("PATCH", "/rest/v1/contacts", () => [{ id: "ct-existing", phone_e164: "+14165550100" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "+14165550100" }),
    });
    // Only a connected app is answered without a write when it changes nothing.
    expect(res.status).toBe(201);
    expect(sb.find("PATCH", "/rest/v1/contacts")).toHaveLength(1);
    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("still stamps a fresh creator when resurrecting a deleted contact", async () => {
    // Bringing back somebody who was removed IS a new addition, so the upsert
    // arm — and a fresh created_by — is the right answer there.
    const sb = stubWithKey(["contacts:write"]);
    sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
      { id: "ct-gone", phone_e164: "+14165550100", deleted_at: "2026-01-01T00:00:00Z" },
    ]);
    sb.on("GET", "/rest/v1/contacts", () => [{ id: "ct-gone" }]);
    sb.on("POST", "/rest/v1/contacts", () => [
      { id: "ct-gone", phone_e164: "+14165550100" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await publicRequest("/public/v1/contacts", {
      method: "POST",
      body: JSON.stringify({ phone_e164: "+14165550100", name: "Maria Alvarez" }),
    });
    expect(res.status).toBe(201);

    const [insert] = sb.find("POST", "/rest/v1/contacts");
    expect(insert.body).toMatchObject({
      created_by_user_id: CREATOR,
      updated_by_user_id: CREATOR,
      deleted_at: null,
    });
    // A key still writes over the row in the Trash: only a connected app leaves one alone (D325).
    expect(insert.headers.get("prefer")).toContain("resolution=merge-duplicates");
    // And is told nothing of a day's count, which only an app has.
    expect(res.headers.get("RateLimit")).toBeNull();
    expect(sb.find("POST", "/rest/v1/rpc/app_count_take")).toHaveLength(0);
  });

  it("leaves a contact in the Trash when the key's maker may not restore it", async () => {
    const ask = async (role: string, inTrash: boolean) => {
      const sb = stubWithKey(["contacts:write"], role);
      sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
        { id: "ct-gone", phone_e164: "+14165550100", deleted_at: "2026-01-01T00:00:00Z" },
      ]);
      sb.on("GET", "/rest/v1/contacts", () => (inTrash ? [{ id: "ct-gone" }] : []));
      sb.on("POST", "/rest/v1/contacts", () => [{ id: "ct-gone", phone_e164: "+14165550100" }]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await publicRequest("/public/v1/contacts", {
        method: "POST",
        body: JSON.stringify({ phone_e164: "+14165550100", name: "Maria Alvarez" }),
      });
      return { res, sb };
    };

    const refused = await ask("member", true);
    expect(refused.res.status).toBe(403);
    await expect(refused.res.json()).resolves.toMatchObject({
      error: { code: "forbidden", message: expect.stringContaining("in the Trash") },
    });
    expect(refused.sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
    const [look] = refused.sb.find("GET", "/rest/v1/contacts");
    expect(look.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(look.url.searchParams.get("purged_at")).toBe("is.null");

    expect((await ask("admin", true)).res.status).toBe(201);
    // Deleted forever: only the number is left, and it is free for a new contact.
    expect((await ask("member", false)).res.status).toBe(201);
  });
});

describe("the request counter", () => {
  const counter = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) });
  const production = { ...env, DEPLOY_ENV: "production", POSTHOG_API_KEY: "phc_production_test_key" };
  const request = (bindings: Record<string, unknown>) =>
    app.request(
      "http://localhost/public/v1/me",
      { headers: { Authorization: `Bearer ${TOKEN}` } },
      bindings,
    );
  const wrangler = () => readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");

  it("is asked about the key, and a yes lets the request on", async () => {
    stubFetch(jwksRoute(auth), stubWithKey(["contacts:read"]).route);
    const limiter = counter(true);

    const res = await request({ ...production, PUBLIC_API_RATE_LIMITER: limiter });
    expect(res.status).toBe(200);
    expect(limiter.limit).toHaveBeenCalledWith({ key: KEY_ID });
  });

  it("tells a refused client how long to wait", async () => {
    const sb = stubWithKey(["contacts:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await request({ ...env, PUBLIC_API_RATE_LIMITER: counter(false) });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(API_KEY_LIMIT_WINDOW_SECONDS));
    expect(sb.find("POST", "/rest/v1/rpc/api_authorize_request")).toHaveLength(0);
  });

  it("does not answer in production when it cannot count", async () => {
    const sb = stubWithKey(["contacts:read"]);
    stubFetch(jwksRoute(auth), sb.route);

    await expect(request(production)).rejects.toThrow(/PUBLIC_API_RATE_LIMITER/);
    expect(sb.find("POST", "/rest/v1/rpc/api_authorize_request")).toHaveLength(0);
  });

  it("is deployed with the limit and the minute the refusal names", () => {
    const binding = /"name":\s*"PUBLIC_API_RATE_LIMITER"[\s\S]*?"simple":\s*\{\s*"limit":\s*(\d+),\s*"period":\s*(\d+)/.exec(
      wrangler(),
    );
    expect(binding?.slice(1).map(Number)).toEqual([
      API_KEY_REQUESTS_PER_MINUTE,
      API_KEY_LIMIT_WINDOW_SECONDS,
    ]);
  });

  it("every counter the Worker reads is bound in the deployment", () => {
    // Each is optional in the schema so a laptop can run without it. The
    // deployment is where a missing one would go unnoticed.
    const schema = readFileSync(new URL("../env.ts", import.meta.url), "utf8");
    const read = [...schema.matchAll(/^\s*(\w+_RATE_LIMITER): rateLimiterSchema/gm)].map((match) => match[1]);
    const bound = [...wrangler().matchAll(/"name":\s*"(\w+_RATE_LIMITER)"/g)].map((match) => match[1]);
    expect(read.length).toBeGreaterThan(0);
    expect(bound.toSorted()).toEqual(read.toSorted());
  });
});
