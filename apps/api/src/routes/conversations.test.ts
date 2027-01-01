/**
 * Conversation routes (SPEC §6, §7): cursor list filter composition, detail
 * with embedded messages, PATCH event emission per changed field, read
 * upsert, events timeline, create-on-attach tags.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { encodeCursor } from "../http/pagination";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { conversationsRoutes } from "./conversations";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONV_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const TAG_ID = "bbbbbbbb-1111-4222-8333-444444444444";
const ASSIGNEE = "cccccccc-1111-4222-8333-444444444444";
const INBOX_LINE = "eeeeeeee-1111-4222-8333-444444444444";

let auth: TestAuth;
const app = buildTestApp(conversationsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function memberStub(levels: { phone_number_id: string; level: string }[] = []): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, "member"),
  );
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => levels);
  // #293: the detail route reads the caller's own deferral. "Not deferred" is
  // the state every test in this file was written against; the snooze suite
  // asserts on the write path, which is where the interesting behaviour is.
  sb.on("GET", "/rest/v1/conversation_snoozes", () => []);
  // #244: no unclaimed after-hours page, which is the answer on nearly every
  // thread. The suite that cares registers its own.
  sb.on("GET", "/rest/v1/alert_escalations", () => []);
  return sb;
}

function conversationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CONV_ID,
    company_id: COMPANY_ID,
    contact_id: "dddddddd-1111-4222-8333-444444444444",
    phone_number_id: "eeeeeeee-1111-4222-8333-444444444444",
    status: "open",
    is_spam: false,
    assigned_user_id: null,
    contact: { id: "dddddddd-1111-4222-8333-444444444444", name: null, phone_e164: "+14155550111" },
    last_message_at: "2026-07-01T10:00:00+00:00",
    closed_at: null,
    created_at: "2026-06-30T10:00:00+00:00",
    updated_at: "2026-07-01T10:00:00+00:00",
    ...overrides,
  };
}

describe("find messages in one conversation", () => {
  const rpc = "/rest/v1/rpc/api_find_thread_messages";
  const endpoint = `/v1/conversations/${CONV_ID}/messages/search?q=furn`;

  it("passes a bounded search and signals the first omitted match", async () => {
    const sb = memberStub();
    sb.on("POST", rpc, () => Array.from({ length: 51 }, (_, index) => ({ id: String(index) })));
    stubFetch(jwksRoute(auth), sb.route);
    const response = await apiRequest(app, env, await auth.token(), endpoint, { companyId: COMPANY_ID });
    expect(response.status).toBe(200);
    const result = await response.json<{ data: { id: string }[]; truncated: boolean }>();
    expect(result.data).toHaveLength(50);
    expect(result.truncated).toBe(true);
    expect(sb.find("POST", rpc)[0].body).toEqual({ p_company: COMPANY_ID, p_thread: CONV_ID, p_query: "furn" });
  });

  it("denies access to a hidden number before querying message content", async () => {
    const sb = supabaseStub(env);
    const row = conversationRow();
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [{ phone_number_id: row.phone_number_id, level: "none" }]);
    sb.on("GET", "/rest/v1/conversations", () => [row]);
    stubFetch(jwksRoute(auth), sb.route);
    const response = await apiRequest(app, env, await auth.token(), endpoint, { companyId: COMPANY_ID });
    expect(response.status).toBe(404);
    expect(sb.find("POST", rpc)).toHaveLength(0);
  });
});

describe("GET /v1/conversations (cursor + filter composition)", () => {
  it("excludes both hidden and note-only numbers from share targets", async () => {
    const otherLine = "eeeeeeee-1111-4222-8333-333333333333";
    const sb = memberStub([
      { phone_number_id: INBOX_LINE, level: "note" },
      { phone_number_id: otherLine, level: "none" },
      { phone_number_id: TAG_ID, level: "text" },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/conversations?textable=true", {
      companyId: COMPANY_ID,
    });

    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body).toMatchObject({
      p_hidden_number_ids: [INBOX_LINE, otherLine],
    });
  });

  it("offers no share targets to a member who cannot send", async () => {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "read_only"));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/conversations?textable=true", {
      companyId: COMPANY_ID,
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [], next_cursor: null });
    expect(sb.find("POST", "/rest/v1/rpc/api_list_conversations")).toHaveLength(0);
  });

  it("passes every filter and the decoded cursor to api_list_conversations", async () => {
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const cursor = encodeCursor({
      ts: "2026-07-01T10:00:00+00:00",
      id: CONV_ID,
    });
    const qs = new URLSearchParams({
      status: "open",
      assigned_user_id: ASSIGNEE,
      tag_id: TAG_ID,
      is_spam: "false",
      unread: "true",
      q: "smith_50%",
      limit: "10",
      cursor,
    });
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations?${qs.toString()}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [], next_cursor: null });

    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_list_conversations");
    expect(rpc.body).toEqual({
      p_company_id: COMPANY_ID,
      p_user_id: auth.subject,
      p_limit: 11, // limit + 1 sentinel row
      p_status: "open",
      p_assigned_user_id: ASSIGNEE,
      p_unassigned: false,
      p_phone_number_id: null,
      p_tag_id: TAG_ID,
      p_is_spam: false,
      p_unread: true,
      p_q: String.raw`smith\_50\%`, // LIKE wildcards escaped
      p_cursor_ts: "2026-07-01T10:00:00+00:00",
      p_cursor_id: CONV_ID,
      p_pinned: null,
      // #106: unrestricted callers pass null (no deny filter).
      p_hidden_number_ids: null,
      // #293: the ordinary inbox does not show what this member deferred, and
      // it says so on EVERY call rather than relying on the RPC's default —
      // one explicit value beats two places that have to agree.
      p_snoozed: "exclude",
      // #508: unset means no filter, unlike `snoozed`. The ordinary inbox
      // shows answered and unanswered alike; only a reader arriving from the
      // response-time card asks the narrower question.
      p_awaiting: null,
    });
  });

  it("passes Unassigned and the requested visible line to the list function", async () => {
    const sb = memberStub([{ phone_number_id: INBOX_LINE, level: "note" }]);
    sb.on("GET", "/rest/v1/phone_numbers", () => [{ id: INBOX_LINE }]);
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations?unassigned=true&phone_number_id=${INBOX_LINE}`,
      { companyId: COMPANY_ID },
    );

    expect(res.status).toBe(200);
    const [lineRead] = sb.find("GET", "/rest/v1/phone_numbers");
    expect(lineRead.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(lineRead.url.searchParams.get("id")).toBe(`eq.${INBOX_LINE}`);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body).toMatchObject({
      p_unassigned: true,
      p_phone_number_id: INBOX_LINE,
    });
  });

  it.each([
    ["hidden", INBOX_LINE, true],
    ["hidden uppercase", INBOX_LINE.toUpperCase(), true],
    ["missing", INBOX_LINE, false],
  ])("rejects a %s line before running the list function", async (_kind, line, hidden) => {
    const levels = hidden ? [{ phone_number_id: INBOX_LINE, level: "none" }] : [];
    const sb = memberStub(levels);
    sb.on("GET", "/rest/v1/phone_numbers", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations?phone_number_id=${line}`,
      { companyId: COMPANY_ID },
    );

    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_conversations")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/phone_numbers")).toHaveLength(hidden ? 0 : 1);
  });

  it("rejects a named assignee combined with Unassigned", async () => {
    const sb = memberStub();
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations?unassigned=true&assigned_user_id=${ASSIGNEE}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_conversations")).toHaveLength(0);
  });

  it("#722: each row carries the status moves and visibility actions for the caller", async () => {
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => [
      conversationRow({ status: "closed" }),
      conversationRow({ status: "new", is_spam: true }),
    ]);
    sb.on("GET", "/rest/v1/conversation_member_prefs", () => []);
    sb.on("GET", "/rest/v1/opt_outs", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/conversations", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{ data: { allowed_actions: string[] }[] }>();
    expect(body.data[0].allowed_actions).toEqual(
      expect.arrayContaining(["reopen", "mark_waiting", "mark_spam"]),
    );
    expect(body.data[1].allowed_actions).toEqual(
      expect.arrayContaining(["mark_open", "close", "unmark_spam"]),
    );
  });

  it("says which customers don't want texts, from one read of this company's opt-outs", async () => {
    const contact = (phone_e164: string) => ({ id: ASSIGNEE, name: null, phone_e164 });
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => [
      conversationRow({ contact: contact("+14155550111") }),
      conversationRow({ contact: contact("+14155550122") }),
    ]);
    sb.on("GET", "/rest/v1/conversation_member_prefs", () => []);
    sb.on("GET", "/rest/v1/opt_outs", () => [{ phone_e164: "+14155550122" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/conversations", { companyId: COMPANY_ID });
    const body = await res.json<{ data: { opted_out: boolean }[] }>();
    expect(body.data.map((row) => row.opted_out)).toEqual([false, true]);
    const reads = sb.find("GET", "/rest/v1/opt_outs");
    expect(reads).toHaveLength(1);
    expect(reads[0].url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(reads[0].url.searchParams.get("revoked_at")).toBe("is.null");
  });

  it("defaults: limit 25, spam excluded, no filters", async () => {
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations",
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_list_conversations");
    expect(rpc.body).toMatchObject({
      p_limit: 26,
      p_status: null,
      p_is_spam: false,
      p_unread: false,
      p_q: null,
      p_cursor_ts: null,
    });
  });

  it("#13: ?pinned=only forwards p_pinned; a bad value is rejected (422)", async () => {
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const ok = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations?pinned=only",
      { companyId: COMPANY_ID },
    );
    expect(ok.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body,
    ).toMatchObject({ p_pinned: "only" });

    const bad = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations?pinned=sometimes",
      { companyId: COMPANY_ID },
    );
    expect(bad.status).toBe(422);
  });

  it("#293: the list defaults to hiding deferrals; ?snoozed= opts in or out", async () => {
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    // A client that asks for nothing gets the ordinary inbox — minus what it
    // deferred. This is the assertion that "snooze" means something to a
    // caller written before #293 existed.
    const plain = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations",
      { companyId: COMPANY_ID },
    );
    expect(plain.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body,
    ).toMatchObject({ p_snoozed: "exclude" });
  });

  it("#508: ?awaiting=only reaches the RPC as the lead-clock filter", async () => {
    // The destination the response-time card links to. `status=new` was the
    // old one and meant something else entirely — nothing moves a conversation
    // off `new` when the crew replies — so this asserts the parameter that
    // actually narrows to threads nobody has answered.
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations?awaiting=only",
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_conversations")[0].body,
    ).toMatchObject({ p_awaiting: "only" });

    for (const [value, expected] of [
      ["only", "only"], // the "what did I defer" view
      ["all", "all"], // deliberately opting out of the filter
    ] as const) {
      const conversationResponse = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations?snoozed=${value}`,
        { companyId: COMPANY_ID },
      );
      expect(conversationResponse.status).toBe(200);
      const calls = sb.find("POST", "/rest/v1/rpc/api_list_conversations");
      expect(calls[calls.length - 1].body).toMatchObject({
        p_snoozed: expected,
      });
    }

    const bad = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations?snoozed=later",
      { companyId: COMPANY_ID },
    );
    expect(bad.status).toBe(422);
  });

  describe("GET /v1/conversations/:id/arrived", () => {
    const KEYS = ["0b5f8a52-3c1d-4e6f-8a7b-9c0d1e2f3a4b", "1b5f8a52-3c1d-4e6f-8a7b-9c0d1e2f3a4b"];
    const ask = async (sb: ReturnType<typeof memberStub>, keys: string) => {
      stubFetch(jwksRoute(auth), sb.route);
      return apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/arrived?keys=${keys}`, {
        companyId: COMPANY_ID,
      });
    };

    it("names only the caller's own sends in this conversation", async () => {
      const sb = memberStub();
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("GET", "/rest/v1/messages", () => [{ idempotency_key: KEYS[0] }]);
      const res = await ask(sb, KEYS.join(","));
      await expect(res.json()).resolves.toEqual({ data: [KEYS[0]] });
      const { searchParams } = sb.find("GET", "/rest/v1/messages")[0].url;
      expect(searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
      expect(searchParams.get("conversation_id")).toBe(`eq.${CONV_ID}`);
      expect(searchParams.get("sent_by_user_id")).toBe(`eq.${auth.subject}`);
      expect(searchParams.get("idempotency_key")).toContain(KEYS[1]);
    });

    it("reads nothing for a conversation that isn't there, or without keys", async () => {
      const gone = memberStub();
      gone.on("GET", "/rest/v1/conversations", () => []);
      expect((await ask(gone, KEYS[0])).status).toBe(404);
      expect(gone.find("GET", "/rest/v1/messages")).toHaveLength(0);
      const none = memberStub();
      expect((await ask(none, "")).status).toBe(422);
      expect(none.find("GET", "/rest/v1/messages")).toHaveLength(0);
    });
  });

  it("a conversation in the Trash has no pinned messages to show", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/pinned`, {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(404);
    expect(sb.find("GET", "/rest/v1/conversations")[0].url.searchParams.get("deleted_at")).toBe("is.null");
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
  });

  it("#13: GET /conversations/:id/pinned returns the conversation's pinned messages", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONV_ID, phone_number_id: null }]);
    // Attachments ride the embedded message_attachments join (same as the
    // thread list), not a separate lookup.
    sb.on("GET", "/rest/v1/messages", () => [
      { id: "m2", conversation_id: CONV_ID, body: "gate code 1234", pinned_at: "2026-07-02T10:00:00+00:00", message_attachments: [] },
      { id: "m1", conversation_id: CONV_ID, body: "5 Main St", pinned_at: "2026-07-01T10:00:00+00:00", message_attachments: [] },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/pinned`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { id: string; attachments: unknown[]; body_tsv?: unknown }[];
    }>();
    expect(body.data.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(body.data[0].attachments).toEqual([]);
    expect(body.data[0]).not.toHaveProperty("body_tsv");

    // The query filters pinned + orders pinned_at desc, company-scoped, and
    // fetches a NAMED column set — never `*` (which would drag body_tsv over
    // the wire) and never the internal COGS/idempotency columns the thread
    // list also omits.
    const msgReq = sb.find("GET", "/rest/v1/messages").at(-1)!;
    expect(msgReq.url.searchParams.get("pinned_at")).toBe("not.is.null");
    expect(msgReq.url.searchParams.get("order")).toContain("pinned_at.desc");
    expect(msgReq.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    const select = msgReq.url.searchParams.get("select") ?? "";
    expect(select).not.toBe("*");
    expect(select).not.toContain("provider_cost");
    expect(select).not.toContain("idempotency_key");
    expect(select).toContain("message_attachments");
  });

  it("pages: limit+1 rows in → limit rows out with a next_cursor on the last row", async () => {
    const rows = Array.from({ length: 26 }, (_, i) =>
      conversationRow({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        last_message_at: `2026-07-01T10:00:${String(59 - i).padStart(2, "0")}+00:00`,
      }),
    );
    const sb = memberStub();
    sb.on("POST", "/rest/v1/rpc/api_list_conversations", () => rows);
    sb.on("GET", "/rest/v1/opt_outs", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/conversations",
      { companyId: COMPANY_ID },
    );
    const body = await res.json<{
      data: { id: string }[];
      next_cursor: string | null;
    }>();
    expect(body.data).toHaveLength(25);
    expect(body.next_cursor).toBe(
      encodeCursor({
        ts: "2026-07-01T10:00:35+00:00",
        id: "00000000-0000-4000-8000-000000000024",
      }),
    );
  });

  it("422s on a garbage cursor and an out-of-range limit", async () => {
    const sb = memberStub();
    stubFetch(jwksRoute(auth), sb.route);
    // Non-canonical numeric forms Number() would silently coerce must 422 too
    // (strict surface): 1e2→100, 0x19→25, 25.0, whitespace-padded.
    for (const qs of [
      "cursor=garbage",
      "limit=0",
      "limit=101",
      "status=bogus",
      "limit=1e2",
      "limit=0x19",
      "limit=25.0",
      "limit=%2025",
    ]) {
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations?${qs}`,
        { companyId: COMPANY_ID },
      );
      expect(res.status, qs).toBe(422);
    }
  });
});

describe("GET /v1/conversations/:id (embedded first message page)", () => {
  it("looks up opt-out standing for the actual thread number", async () => {
    const sb = memberStub();
    const secondary = "+16135551000";
    sb.on("GET", "/rest/v1/conversations", () => [
      conversationRow({
        contact_phone_e164: secondary,
        contacts: { name: "Jo", phone_e164: "+14155550100" },
        conversation_tags: [],
      }),
    ]);
    sb.on("GET", "/rest/v1/messages", () => []);
    sb.on("GET", "/rest/v1/opt_outs", () => [{ source: "carrier", created_at: "2026-11-01T09:00:00Z" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      companyId: COMPANY_ID,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      opted_out: true,
      opt_out_source: "carrier",
      destination_clock: { timezone: "America/Toronto" },
    });
    const lookup = sb.find("GET", "/rest/v1/opt_outs")[0].url.searchParams;
    expect(lookup.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(lookup.get("phone_e164")).toBe(`eq.${secondary}`);
  });

  // #225: the composer needs to know what time it is where they are, and it
  // must get that answer from the SAME module the send gate uses. A hint that
  // says one thing while the gate does another is worse than no hint, because
  // the person stops believing the next one.
  it("carries the destination clock, resolved by the send gate's own resolver", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [
      {
        ...conversationRow(),
        // 613 is Ottawa: America/Toronto, and no contact override.
        contacts: {
          id: "dddddddd-1111-4222-8333-444444444444",
          name: "Jo",
          phone_e164: "+16135551000",
          timezone: null,
        },
        conversation_tags: [],
      },
    ]);
    sb.on("GET", "/rest/v1/messages", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    const clock = body.destination_clock as Record<string, unknown>;
    expect(clock).toMatchObject({
      timezone: "America/Toronto",
      // The provenance, so a screen can say "from their area code" rather than
      // presenting a guess as a fact.
      source: "area_code",
    });
    expect(clock.local_hour).toBeTypeOf("number");
    expect(clock.quiet).toBeTypeOf("boolean");
  });

  it("returns conversation + contact + tags + messages page with attachments", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [
      {
        ...conversationRow(),
        contacts: { id: "dddddddd-1111-4222-8333-444444444444", name: "Jo" },
        conversation_tags: [
          { tags: { id: TAG_ID, name: "Won", color: null } },
        ],
      },
    ]);
    sb.on("GET", "/rest/v1/messages", () => [
      {
        id: "99999999-1111-4222-8333-444444444444",
        conversation_id: CONV_ID,
        direction: "inbound",
        body: "hi",
        status: "received",
        created_at: "2026-07-01T10:00:00+00:00",
        message_attachments: [
          { id: "77777777-1111-4222-8333-444444444444", content_type: "image/png", size_bytes: 123 },
        ],
      },
    ]);
    // T5.1: the embedded page annotates has_task + promoted_task from a batch
    // tasks lookup. Promote the one message so the embed flags it.
    sb.on("GET", "/rest/v1/tasks", () => [
      {
        id: "aaaaaaaa-1111-4222-8333-444444444444",
        title: "Order the part",
        message_id: "99999999-1111-4222-8333-444444444444",
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    expect(body.contact).toMatchObject({ name: "Jo" });
    expect(body.tags).toEqual([{ id: TAG_ID, name: "Won", color: null }]);
    const messages = body.messages as {
      data: {
        attachments: unknown[];
        has_task: boolean;
        promoted_task: { id: string; title: string } | null;
      }[];
      next_cursor: string | null;
    };
    expect(messages.data[0].attachments).toEqual([
      {
        id: "77777777-1111-4222-8333-444444444444",
        content_type: "image/png",
        size_bytes: 123,
      },
    ]);
    expect(messages.data[0].has_task).toBe(true);
    expect(messages.data[0].promoted_task).toEqual({
      id: "aaaaaaaa-1111-4222-8333-444444444444",
      title: "Order the part",
    });
    expect(messages.next_cursor).toBeNull();

    // The messages page is company-scoped and newest-first with limit 50+1.
    const [msgCall] = sb.find("GET", "/rest/v1/messages");
    expect(msgCall.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(msgCall.url.searchParams.get("limit")).toBe("51");
    // D14: the embedded first page carries the done fields too.
    expect(msgCall.url.searchParams.get("select")).toContain("done_at");
    expect(msgCall.url.searchParams.get("select")).toContain("done_by_user_id");
  });

  const NUMBER_ID = "eeeeeeee-1111-4222-8333-444444444444";
  const MESSAGE_ID = "99999999-1111-4222-8333-444444444444";
  const INBOUND = { direction: "inbound", status: "received" };

  /** A member opening a thread with one message and an unclaimed page on it. */
  function threadWorld(
    levels: { phone_number_id: string; level: string }[],
    message: { direction: string; status: string | null } = INBOUND,
  ) {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => levels);
    sb.on("GET", "/rest/v1/conversations", () => [
      {
        ...conversationRow({ phone_number_id: NUMBER_ID }),
        // A toll-free number, so the clock falls through to the workspace.
        contacts: { id: "d", name: "Jo", phone_e164: "+18005551000", timezone: null },
        conversation_tags: [],
        companies: { timezone: "America/Vancouver" },
      },
    ]);
    sb.on("GET", "/rest/v1/messages", () => [
      {
        id: MESSAGE_ID,
        conversation_id: CONV_ID,
        body: "hi",
        created_at: "2026-07-01T10:00:00+00:00",
        message_attachments: [],
        ...message,
      },
    ]);
    sb.on("GET", "/rest/v1/conversation_snoozes", () => []);
    sb.on("GET", "/rest/v1/alert_escalations", () => [
      {
        id: "alert-1",
        kind: "missed_call",
        on_call_user_id: ASSIGNEE,
        created_at: "2026-08-02T03:40:00+00:00",
      },
    ]);
    sb.on("GET", "/rest/v1/tasks", () => []);
    sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Dana" }]);
    return sb;
  }

  /**
   * Answers Supabase a beat late and remembers, for each path, what was still
   * in flight when it was first asked: two reads are one wave only if they
   * overlap.
   */
  function overlapProbe(route: FetchRoute) {
    const inFlight = new Map<string, number>();
    const seen = new Map<string, string[]>();
    const probed: FetchRoute = async (url, request) => {
      const answer = route(url, request);
      if (answer === undefined) return undefined;
      const path = url.pathname;
      if (!seen.has(path)) seen.set(path, [...inFlight.keys()]);
      inFlight.set(path, (inFlight.get(path) ?? 0) + 1);
      try {
        const response = await answer;
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        return response;
      } finally {
        const left = (inFlight.get(path) ?? 1) - 1;
        if (left > 0) inFlight.set(path, left);
        else inFlight.delete(path);
      }
    };
    const together = (a: string, b: string) =>
      (seen.get(a) ?? []).includes(b) || (seen.get(b) ?? []).includes(a);
    return { route: probed, together };
  }

  it.each([
    [`/v1/conversations/${CONV_ID}`, (body: { messages: { data: unknown[] } }) => body.messages.data],
    [`/v1/conversations/${CONV_ID}/pinned`, (body: { data: unknown[] }) => body.data],
  ])("GET %s shows a note with its files", async (path, messagesOf) => {
    const sb = threadWorld([], { direction: "note", status: null });
    const file = { id: "f1", file_name: "gauge.jpg", content_type: "image/jpeg", size_bytes: 9 };
    sb.on("GET", "/rest/v1/attachments", () => [{ ...file, owner_id: MESSAGE_ID }]);
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), path, {
      companyId: COMPANY_ID,
    });

    expect(response.status).toBe(200);
    expect(messagesOf(await response.json())).toMatchObject([{ id: MESSAGE_ID, attachments: [file] }]);
  });

  it("reads the thread in two waves: everything keyed on the id, then what the page needs", async () => {
    const sb = threadWorld([]);
    const probe = overlapProbe(sb.route);
    stubFetch(jwksRoute(auth), probe.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    for (const path of [
      "/rest/v1/messages",
      "/rest/v1/conversation_snoozes",
      "/rest/v1/conversation_member_prefs",
      "/rest/v1/alert_escalations",
      "/rest/v1/conversation_reads",
      "/rest/v1/rpc/member_number_levels",
    ]) {
      expect(probe.together("/rest/v1/conversations", path), path).toBe(true);
    }
    expect(probe.together("/rest/v1/tasks", "/rest/v1/profiles")).toBe(true);
    expect((await res.json<{ open_alert: unknown }>()).open_alert).toMatchObject({
      on_call_name: "Dana",
    });
  });

  it("D245: says when the caller last had it open, and that they never did", async () => {
    const lastReadAt = "2026-07-01T09:00:00+00:00";
    for (const [rows, expected] of [[[{ last_read_at: lastReadAt }], lastReadAt], [[], null]] as const) {
      const sb = threadWorld([]);
      sb.on("GET", "/rest/v1/conversation_reads", () => rows);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
        companyId: COMPANY_ID,
      });
      await expect(res.json<Record<string, unknown>>()).resolves.toMatchObject({ last_read_at: expected });
      const [read] = sb.find("GET", "/rest/v1/conversation_reads");
      expect(read?.url.searchParams.get("user_id")).toBe(`eq.${auth.subject}`);
    }
  });

  it("takes the workspace's clock from the row it already read", async () => {
    const sb = threadWorld([]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    expect(body.destination_clock).toMatchObject({
      timezone: "America/Vancouver",
      source: "company",
    });
    expect(sb.find("GET", "/rest/v1/companies")).toHaveLength(0);
    // The embed is how the clock was answered, not part of the thread.
    expect(body).not.toHaveProperty("companies");
  });

  it("#106: a hidden number's thread 404s before its messages are decorated or returned", async () => {
    // The messages page is read beside the access decision, so this keeps it
    // from being used before that decision.
    const sb = threadWorld([{ phone_number_id: NUMBER_ID, level: "none" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
    const body = await res.json<{ error: { code: string; message: string } }>();
    expect(body.error).toEqual({ code: "not_found", message: "No such conversation." });
    expect(JSON.stringify(body)).not.toContain(MESSAGE_ID);
    // No message id reached loadMessageTaskFlags, and nothing was looked up
    // for the page.
    expect(sb.find("GET", "/rest/v1/tasks")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/profiles")).toHaveLength(0);
  });

  it("404s for another company's conversation and malformed ids", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => []);
    // The thread's other reads start with the lookup, before it is known to be missing.
    sb.on("GET", /^\/rest\/v1\/(messages|conversation_snoozes|conversation_member_prefs|alert_escalations)$/, () => []);
    stubFetch(jwksRoute(auth), sb.route);
    for (const id of [CONV_ID, "not-a-uuid"]) {
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${id}`,
        { companyId: COMPANY_ID },
      );
      expect(res.status).toBe(404);
    }
  });
});

describe("PATCH /v1/conversations/:id (events per changed field)", () => {
  function patchStub(current: Record<string, unknown>): SupabaseStub {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [current]);
    sb.on("PATCH", "/rest/v1/conversations", (call) => [
      { ...current, ...(call.body as Record<string, unknown>) },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    // #515: a hand-off now wakes the new owner, and outside a Worker there is
    // no execution context to defer that to — so the alert's own lookups run
    // inline here. Answering "nobody" makes it a silent no-op, which is what
    // these tests want: they are about the event row and the patch, and the
    // alert has its own suite (notifications/assignment.test.ts).
    //
    // Narrowed to the alert's own roster read and returning undefined
    // otherwise, so the route's `select=id` assignee probe still falls through
    // to whatever the individual test registered.
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("select")?.startsWith("user_id,role") ? [] : undefined,
    );
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", "/rest/v1/push_subscriptions", () => []);
    return sb;
  }

  it("status change: sets closed_at when closing and emits status_changed", async () => {
    const sb = patchStub(conversationRow({ status: "open" }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { status: "closed" } },
    );
    expect(res.status).toBe(200);

    const update = sb.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    expect(update.status).toBe("closed");
    expect(update.closed_at).toBeTypeOf("string");

    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as unknown[];
    expect(events).toEqual([
      expect.objectContaining({
        company_id: COMPANY_ID,
        conversation_id: CONV_ID,
        actor_user_id: auth.subject,
        type: "status_changed",
        payload: { from: "open", to: "closed" },
      }),
    ]);
  });

  it("reopening clears closed_at", async () => {
    const sb = patchStub(
      conversationRow({ status: "closed", closed_at: "2026-06-30T00:00:00+00:00" }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { status: "open" },
    });
    const update = sb.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    expect(update).toMatchObject({ status: "open", closed_at: null });
  });

  it("assignment change validates the assignee is an active member and emits assigned", async () => {
    const sb = patchStub(conversationRow());
    // Route-level assignee probe (select=id) — falls through membershipResponder.
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("select") === "id" &&
      call.url.searchParams.get("user_id") === `eq.${ASSIGNEE}`
        ? [{ id: "f0f0f0f0-1111-4222-8333-444444444444" }]
        : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      {
        method: "PATCH",
        companyId: COMPANY_ID,
        body: { assigned_user_id: ASSIGNEE },
      },
    );
    expect(res.status).toBe(200);
    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as unknown[];
    expect(events).toEqual([
      expect.objectContaining({
        type: "assigned",
        payload: { from: null, to: ASSIGNEE },
      }),
    ]);
  });

  it("422s when the assignee is not an active member", async () => {
    const sb = patchStub(conversationRow());
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("select") === "id" ? [] : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      {
        method: "PATCH",
        companyId: COMPANY_ID,
        body: { assigned_user_id: ASSIGNEE },
      },
    );
    expect(res.status).toBe(422);
  });

  it("two changed fields → two events (status + assignment)", async () => {
    const sb = patchStub(conversationRow({ status: "new" }));
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("select") === "id"
        ? [{ id: "f0f0f0f0-1111-4222-8333-444444444444" }]
        : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { status: "open", assigned_user_id: ASSIGNEE },
    });
    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as { type: string }[];
    expect(events.map((e) => e.type).toSorted()).toEqual([
      "assigned",
      "status_changed",
    ]);
  });

  it("is_spam=true forces closed and emits spam_marked; un-spam only lifts the mark", async () => {
    const sb = patchStub(conversationRow({ status: "open" }));
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { is_spam: true },
    });
    const update = sb.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    expect(update.is_spam).toBe(true);
    expect(update.status).toBe("closed");
    expect(update.closed_at).toBeTypeOf("string");
    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as { type: string }[];
    expect(events.map((e) => e.type)).toEqual(["spam_marked"]);

    // un-spam: the flag alone, and the database brings the conversation back
    const sb2 = patchStub(
      conversationRow({
        status: "closed",
        is_spam: true,
        closed_at: "2026-06-30T00:00:00+00:00",
      }),
    );
    vi.unstubAllGlobals();
    stubFetch(jwksRoute(auth), sb2.route);
    await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { is_spam: false },
    });
    const update2 = sb2.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    // #342: lifting the mark clears the review watermark too, so a later
    // re-mark counts fresh rather than inheriting a confirmation that was
    // about entirely different messages.
    expect(update2).toEqual({ is_spam: false, spam_reviewed_at: null });
    const events2 = sb2.find("POST", "/rest/v1/conversation_events")[0]
      .body as { type: string }[];
    expect(events2.map((e) => e.type)).toEqual(["spam_unmarked"]);
  });

  it("no-op patch (same values) writes no update and no events", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [
      conversationRow({ status: "open" }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { status: "open" } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("PATCH", "/rest/v1/conversations")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/conversation_events")).toHaveLength(0);
  });

  it("422s an empty body", async () => {
    const sb = memberStub();
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(422);
  });

  it("pin: stamps pinned_at + pinned_by_user_id and emits NO audit event (#3)", async () => {
    const sb = patchStub(
      conversationRow({ pinned_at: null, pinned_by_user_id: null }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { pinned: true } },
    );
    expect(res.status).toBe(200);

    const update = sb.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    expect(update.pinned_at).toBeTypeOf("string");
    expect(update.pinned_by_user_id).toBe(auth.subject);
    // A pin is organizational — no conversation_events row.
    expect(sb.find("POST", "/rest/v1/conversation_events")).toHaveLength(0);
  });

  it("takes the urgent mark off, and puts it back as it was but never later than now", async () => {
    const patched = async (emergencyAt: string | null, body: string | null) => {
      const sb = patchStub(conversationRow({ emergency_at: emergencyAt }));
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
        method: "PATCH", companyId: COMPANY_ID, body: { emergency_at: body },
      });
      expect(res.status).toBe(200);
      const [update] = sb.find("PATCH", "/rest/v1/conversations");
      return (update?.body as { emergency_at: string | null } | undefined)?.emergency_at;
    };
    const since = "2026-07-04T09:00:00.000Z";
    await expect(patched(since, null)).resolves.toBeNull();
    await expect(patched(null, since)).resolves.toBe(since);
    const later = await patched(null, new Date(Date.now() + 86_400_000).toISOString());
    expect(Date.parse(later ?? "")).toBeLessThanOrEqual(Date.now());
    // Already urgent: the newer alarm stands.
    await expect(patched(since, "2026-07-01T09:00:00Z")).resolves.toBeUndefined();
  });

  it("unpin: clears both pin columns (#3)", async () => {
    const sb = patchStub(
      conversationRow({
        pinned_at: "2026-07-04T09:00:00+00:00",
        pinned_by_user_id: auth.subject,
      }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { pinned: false },
    });
    const update = sb.find("PATCH", "/rest/v1/conversations")[0]
      .body as Record<string, unknown>;
    expect(update).toMatchObject({ pinned_at: null, pinned_by_user_id: null });
  });

  it("pinning an already-pinned conversation is an idempotent no-op (#3)", async () => {
    const sb = patchStub(
      conversationRow({
        pinned_at: "2026-07-04T09:00:00+00:00",
        pinned_by_user_id: auth.subject,
      }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { pinned: true } },
    );
    expect(res.status).toBe(200);
    // Already pinned → the no-op guard returns current without an UPDATE.
    expect(sb.find("PATCH", "/rest/v1/conversations")).toHaveLength(0);
  });
});

describe("POST /v1/conversations/:id/read", () => {
  it("upserts conversation_reads for the caller", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/conversation_reads", () => new Response(null, { status: 201 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/read`,
      { method: "POST", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const [upsert] = sb.find("POST", "/rest/v1/conversation_reads");
    expect(upsert.body).toMatchObject({
      conversation_id: CONV_ID,
      user_id: auth.subject,
    });
    expect(upsert.url.searchParams.get("on_conflict")).toBe(
      "conversation_id,user_id",
    );
    expect(upsert.headers.get("prefer")).toContain("resolution=merge-duplicates");
  });
});

describe("DELETE /v1/conversations/:id/read", () => {
  it("deletes the caller's conversation_reads row (mark unread)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("DELETE", "/rest/v1/conversation_reads", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/read`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(204);
    const [del] = sb.find("DELETE", "/rest/v1/conversation_reads");
    expect(del.url.searchParams.get("conversation_id")).toBe(`eq.${CONV_ID}`);
    expect(del.url.searchParams.get("user_id")).toBe(`eq.${auth.subject}`);
  });

  it("404s for a conversation outside the company", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/read`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });
});

describe("POST /v1/conversations/:id/notes", () => {
  const NOTE_ID = "abababab-1111-4222-8333-444444444444";

  function noteRow(overrides: Record<string, unknown> = {}) {
    return {
      id: NOTE_ID,
      conversation_id: CONV_ID,
      direction: "note",
      body: "Customer prefers mornings",
      status: null,
      segments: null,
      encoding: null,
      sent_by_user_id: auth.subject,
      error_code: null,
      error_detail: null,
      telnyx_message_id: null,
      done_at: null,
      done_by_user_id: null,
      task_id: null,
      created_at: "2026-07-01T11:00:00+00:00",
      ...overrides,
    };
  }

  it("inserts a direction='note' messages row (status NULL) and bumps activity", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/messages", () => Response.json([noteRow()], { status: 201 }));
    sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { body: "Customer prefers mornings" },
      },
    );
    expect(res.status).toBe(201);
    // An unlinked note carries task: null (no task_id in the body).
    await expect(res.json()).resolves.toEqual({
      ...noteRow(),
      attachments: [],
      task: null,
    });

    const [insert] = sb.find("POST", "/rest/v1/messages");
    expect(insert.body).toMatchObject({
      company_id: COMPANY_ID,
      conversation_id: CONV_ID,
      direction: "note",
      body: "Customer prefers mornings",
      status: null,
      sent_by_user_id: auth.subject,
      task_id: null,
    });

    // last_message_at moves forward only (never backwards).
    const [bump] = sb.find("PATCH", "/rest/v1/conversations");
    expect(bump.body).toEqual({ last_message_at: "2026-07-01T11:00:00+00:00" });
    expect(bump.url.searchParams.get("last_message_at")).toBe(
      "lt.2026-07-01T11:00:00+00:00",
    );
    expect(bump.url.searchParams.get("id")).toBe(`eq.${CONV_ID}`);
    expect(bump.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("answers with the first note when a phone sends the same one again (D226)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/messages", () =>
      Response.json({ code: "23505", message: "duplicate key" }, { status: 409 }),
    );
    sb.on("GET", "/rest/v1/messages", () => [noteRow()]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/notes`, {
      method: "POST",
      companyId: COMPANY_ID,
      headers: { "Idempotency-Key": "note-1" },
      body: { body: "Customer prefers mornings" },
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ id: NOTE_ID });
    expect(sb.find("POST", "/rest/v1/messages")[0].body).toMatchObject({ idempotency_key: "note-1" });
    const [lookup] = sb.find("GET", "/rest/v1/messages");
    expect(lookup.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(lookup.url.searchParams.get("sent_by_user_id")).toBe(`eq.${auth.subject}`);
    expect(sb.find("PATCH", "/rest/v1/conversations")).toHaveLength(0);
  });

  it("reads the references out of a note that has a hash, after it is saved (#690)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/messages", () =>
      Response.json([noteRow({ body: "Blocked by #T-12" })], { status: 201 }),
    );
    sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
    sb.on("POST", "/rest/v1/rpc/api_sync_references", () => ({ outcome: "ok", references: [] }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/notes`, {
      method: "POST",
      companyId: COMPANY_ID,
      body: { body: "Blocked by #T-12" },
    });
    expect(res.status).toBe(201);
    const sync = sb.find("POST", "/rest/v1/rpc/api_sync_references");
    expect(sync).toHaveLength(1);
    expect(sync[0].body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_source_kind: "note",
      p_source_id: NOTE_ID,
      p_text: "Blocked by #T-12",
    });
  });

  it("does not look for references in a note with no hash (#690)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/messages", () => Response.json([noteRow()], { status: 201 }));
    sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/notes`, {
      method: "POST",
      companyId: COMPANY_ID,
      body: { body: "Customer prefers mornings" },
    });
    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_sync_references")).toHaveLength(0);
  });

  it("allows an attachment-only note with an empty body (files upload later)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/messages", () =>
      Response.json([noteRow({ body: "" })], { status: 201 }),
    );
    sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      { method: "POST", companyId: COMPANY_ID, body: { body: "" } },
    );
    expect(res.status).toBe(201);
    const [insert] = sb.find("POST", "/rest/v1/messages");
    expect(insert.body).toMatchObject({ direction: "note", body: "" });
  });

  describe("#294 — before and after, carried by the note", () => {
    it("saves the label the tech chose", async () => {
      const sb = memberStub();
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("POST", "/rest/v1/messages", () =>
        Response.json([noteRow({ work_phase: "after" })], { status: 201 }),
      );
      sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/notes`,
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { body: "All done", work_phase: "after" },
        },
      );

      expect(res.status).toBe(201);
      expect(sb.find("POST", "/rest/v1/messages")[0].body).toMatchObject({
        direction: "note",
        work_phase: "after",
      });
    });

    it("writes null when nobody said, which is most notes", async () => {
      // "Part is on order, back Thursday" is not an unlabelled before. NULL has to
      // mean neither, or the column reads as something somebody failed to fill in.
      const sb = memberStub();
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("POST", "/rest/v1/messages", () =>
        Response.json([noteRow()], { status: 201 }),
      );
      sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
      stubFetch(jwksRoute(auth), sb.route);

      await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/notes`,
        { method: "POST", companyId: COMPANY_ID, body: { body: "Part on order" } },
      );

      expect(sb.find("POST", "/rest/v1/messages")[0].body).toMatchObject({
        work_phase: null,
      });
    });

    it("refuses a label that is not one of the two", async () => {
      // The database constrains this as well. Both, because a value that reaches
      // the column is a value every client then has to render.
      const sb = memberStub();
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("POST", "/rest/v1/messages", () =>
        Response.json([noteRow()], { status: 201 }),
      );
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/notes`,
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { body: "Halfway", work_phase: "during" },
        },
      );

      expect(res.status).toBe(422);
      expect(sb.find("POST", "/rest/v1/messages")).toHaveLength(0);
    });
  });

  describe("@mentions", () => {
    const TEAMMATE = "eeeeeeee-1111-4222-8333-444444444444";
    const OUTSIDER = "ffffffff-1111-4222-8333-444444444444";

    /** The audience query listConversationViewers runs (select=user_id,role). */
    function viewersResponder(rows: { user_id: string; role: string }[]) {
      return (call: { url: URL }) =>
        call.url.searchParams.get("select")?.startsWith("user_id,role") ? rows : undefined;
    }

    /**
     * #480: the same people, as the INVERSE resolver answers — every member with
     * their level on the conversation's number.
     *
     * Registered from the same list as `viewersResponder` so a fixture cannot
     * describe one audience to the member query and a different one to the
     * resolver. `level` defaults to 'text'; a test that needs somebody hidden
     * passes it explicitly.
     */
    function audience(
      sb: SupabaseStub,
      rows: { user_id: string; role: string; level?: string }[],
    ) {
      sb.on("GET", "/rest/v1/company_members", viewersResponder(rows));
      sb.on("POST", "/rest/v1/rpc/number_member_levels", () =>
        rows.map((row) => ({ ...row, level: row.level ?? "text" })),
      );
    }

    it("records a mention for a teammate who can see the thread", async () => {
      const sb = memberStub();
      audience(sb, [
        { user_id: auth.subject, role: "member" },
        { user_id: TEAMMATE, role: "member" },
      ]);
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("POST", "/rest/v1/messages", () =>
        Response.json([noteRow()], { status: 201 }),
      );
      sb.on("POST", "/rest/v1/message_mentions", () => new Response(null, { status: 201 }));
      sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
      sb.on("GET", "/rest/v1/notification_prefs", () => []);
      sb.on("GET", "/rest/v1/push_subscriptions", () => []);
      sb.on("GET", "/rest/v1/device_push_tokens", () => []);
      sb.on("GET", "/rest/v1/profiles", () => []);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/notes`,
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { body: "@Teammate can you check this?", mention_user_ids: [TEAMMATE] },
        },
      );

      expect(res.status).toBe(201);
      const [rows] = sb.find("POST", "/rest/v1/message_mentions");
      expect(rows.body).toEqual([
        {
          message_id: NOTE_ID,
          user_id: TEAMMATE,
          company_id: COMPANY_ID,
          conversation_id: CONV_ID,
        },
      ]);
      // The body is untouched, so clients that know nothing about mentions
      // render the note exactly as typed.
      const [insert] = sb.find("POST", "/rest/v1/messages");
      expect(insert.body).toMatchObject({ body: "@Teammate can you check this?" });
    });

    it("refuses a mention for someone who cannot see the conversation, saving nothing", async () => {
      // A note body quotes the customer, and the alert carries a snippet of it,
      // so an id outside the audience must never reach the table.
      const sb = memberStub();
      audience(sb, [{ user_id: auth.subject, role: "member" }]);
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/notes`,
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { body: "@Outsider look", mention_user_ids: [OUTSIDER] },
        },
      );

      expect(res.status).toBe(422);
      expect(sb.find("POST", "/rest/v1/messages")).toHaveLength(0);
      expect(sb.find("POST", "/rest/v1/message_mentions")).toHaveLength(0);
    });

    it("offers only teammates who can see the conversation", async () => {
      const sb = memberStub();
      audience(sb, [
        { user_id: auth.subject, role: "member" },
        { user_id: TEAMMATE, role: "member" },
      ]);
      sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
      sb.on("GET", "/rest/v1/profiles", () => [
        { user_id: TEAMMATE, display_name: "Sam Rivera" },
      ]);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/mentionable-members`,
        { companyId: COMPANY_ID },
      );

      expect(res.status).toBe(200);
      const page = await res.json<{
        data: { user_id: string; display_name: string }[];
      }>();
      expect(page.data).toContainEqual({
        user_id: TEAMMATE,
        role: "member",
        display_name: "Sam Rivera",
      });
      // Naming yourself sends no alert, so it is not offered.
      expect(page.data.map((row) => row.user_id)).not.toContain(auth.subject);
    });

    it("404s the picker for an unknown conversation", async () => {
      const sb = memberStub();
      sb.on("GET", "/rest/v1/conversations", () => []);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/mentionable-members`,
        { companyId: COMPANY_ID },
      );
      expect(res.status).toBe(404);
    });
  });

  it("404s an unknown conversation without inserting", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      { method: "POST", companyId: COMPANY_ID, body: { body: "hello" } },
    );
    expect(res.status).toBe(404);
    expect(sb.find("POST", "/rest/v1/messages")).toHaveLength(0);
  });

  it("links a note to a task in the same conversation (D-D) and returns the task chip", async () => {
    const TASK_ID = "cccccccc-1111-4222-8333-444444444444";
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    // The task-link validation lookup: a LIVE task in this conversation+company.
    sb.on("GET", "/rest/v1/tasks", () => [
      { id: TASK_ID, title: "Fix the sink" },
    ]);
    sb.on("POST", "/rest/v1/messages", () =>
      Response.json([noteRow({ task_id: TASK_ID })], { status: 201 }),
    );
    sb.on("PATCH", "/rest/v1/conversations", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { body: "Ordered the part", task_id: TASK_ID },
      },
    );
    expect(res.status).toBe(201);
    const json = await res.json<{ task: unknown; task_id: string }>();
    expect(json.task).toEqual({ id: TASK_ID, title: "Fix the sink" });
    expect(json.task_id).toBe(TASK_ID);

    // The validation lookup was scoped to this conversation + company + live.
    const [lookup] = sb.find("GET", "/rest/v1/tasks");
    expect(lookup.url.searchParams.get("id")).toBe(`eq.${TASK_ID}`);
    expect(lookup.url.searchParams.get("conversation_id")).toBe(`eq.${CONV_ID}`);
    expect(lookup.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(lookup.url.searchParams.get("deleted_at")).toBe("is.null");

    // The insert carried the task_id.
    const [insert] = sb.find("POST", "/rest/v1/messages");
    expect(insert.body).toMatchObject({ task_id: TASK_ID });
  });

  it("422s a note linked to a task outside the conversation, without inserting", async () => {
    const TASK_ID = "cccccccc-1111-4222-8333-444444444444";
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    // No live task in this conversation matches → validation fails.
    sb.on("GET", "/rest/v1/tasks", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { body: "stray note", task_id: TASK_ID },
      },
    );
    expect(res.status).toBe(422);
    expect(sb.find("POST", "/rest/v1/messages")).toHaveLength(0);
  });

  it("422s a missing body field (empty/whitespace is allowed — attachment-only)", async () => {
    const sb = memberStub();
    stubFetch(jwksRoute(auth), sb.route);

    // The `body` field is still required by the schema, but an empty/whitespace
    // value is now valid (an attachment-only note; files upload separately).
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/notes`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(422);
  });
});

it("marks the thread opted out through the conversation-scoped write", async () => {
  const sb = memberStub();
  sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
  const path = "/rest/v1/rpc/api_change_manual_opt_out";
  sb.on("POST", path, () => ({
    outcome: "changed",
    opt_out: { source: "manual", phone_e164: "+16135551000" },
  }));
  stubFetch(jwksRoute(auth), sb.route);

  const response = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/opt-out`, {
    method: "POST",
    companyId: COMPANY_ID,
  });
  expect(response.status).toBe(201);
  expect(sb.find("POST", path)[0].body).toEqual({
    p_company_id: COMPANY_ID,
    p_user_id: auth.subject,
    p_conversation_id: CONV_ID,
    p_contact_id: null,
    p_enabled: true,
  });
});

it("lets a note-only member record an opt-out, and only a member who can text undo it", async () => {
  const line = "99999999-8888-4777-8666-555555555555";
  const path = "/rest/v1/rpc/api_change_manual_opt_out";
  for (const [method, status] of [["POST", 201], ["DELETE", 403]] as const) {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [{ phone_number_id: line, level: "note" }]);
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow({ phone_number_id: line })]);
    sb.on("POST", path, () => ({ outcome: "changed", opt_out: { source: "manual", phone_e164: "+16135551000" } }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/opt-out`, {
      method,
      companyId: COMPANY_ID,
    });
    expect(res.status, method).toBe(status);
    expect(sb.find("POST", path)).toHaveLength(status === 201 ? 1 : 0);
  }
});

describe("GET /v1/conversations/:id/events", () => {
  it("applies the keyset cursor and returns the page envelope", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/conversation_events", () => [
      {
        id: "12121212-1111-4222-8333-444444444444",
        conversation_id: CONV_ID,
        actor_user_id: null,
        type: "status_changed",
        payload: {},
        created_at: "2026-07-01T09:00:00+00:00",
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const cursor = encodeCursor({
      ts: "2026-07-01T10:00:00+00:00",
      id: CONV_ID,
    });
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/events?cursor=${cursor}&limit=10`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{ data: unknown[]; next_cursor: null }>();
    expect(body.data).toHaveLength(1);
    expect(body.next_cursor).toBeNull();

    const [eventsCall] = sb.find("GET", "/rest/v1/conversation_events");
    expect(eventsCall.url.searchParams.get("or")).toBe(
      `(created_at.lt.2026-07-01T10:00:00+00:00,and(created_at.eq.2026-07-01T10:00:00+00:00,id.lt.${CONV_ID}))`,
    );
    expect(eventsCall.url.searchParams.get("limit")).toBe("11");
  });

  /**
   * #517 — "Call answered" left out the one thing the rest of the crew wanted
   * to know. The answerer is joined in at READ time rather than stamped into
   * the payload at insert, so calls ALREADY in the product gain the name too.
   */
  it("names who answered each call line, from the calls row", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/conversation_events", () => [
      {
        id: "12121212-1111-4222-8333-444444444444",
        conversation_id: CONV_ID,
        actor_user_id: null,
        type: "call_completed",
        payload: { call_session_id: "sess-1", outcome: "answered" },
        created_at: "2026-07-01T09:00:00+00:00",
      },
      {
        id: "13131313-1111-4222-8333-444444444444",
        conversation_id: CONV_ID,
        actor_user_id: null,
        type: "status_changed",
        payload: {},
        created_at: "2026-07-01T08:00:00+00:00",
      },
    ]);
    sb.on("GET", "/rest/v1/calls", (call) =>
      call.url.searchParams.get("select")?.includes("deleted_at")
        ? []
        : [{ call_session_id: "sess-1", answered_by_user_id: ASSIGNEE }],
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/events`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { type: string; payload: Record<string, unknown> }[];
    }>();
    const call = body.data.find((row) => row.type === "call_completed");
    expect(call?.payload.answered_by_user_id).toBe(ASSIGNEE);
    // The rest of the payload survives the rewrite untouched.
    expect(call?.payload.outcome).toBe("answered");
    // And a non-call line is not given a field that means nothing on it.
    const status = body.data.find((row) => row.type === "status_changed");
    expect(status?.payload).not.toHaveProperty("answered_by_user_id");
  });

  it("drops a call line whose call is in the Trash, and a voicemail line whose voicemail is (#691)", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    const line = (id: string, session: string, kind?: string) => ({
      id,
      conversation_id: CONV_ID,
      actor_user_id: null,
      type: "call_completed",
      payload: { call_session_id: session, outcome: "answered", ...(kind ? { kind } : {}) },
      created_at: "2026-07-01T09:00:00+00:00",
    });
    sb.on("GET", "/rest/v1/conversation_events", () => [
      line("12121212-1111-4222-8333-444444444444", "gone"),
      line("13131313-1111-4222-8333-444444444444", "vm-gone", "voicemail"),
      line("14141414-1111-4222-8333-444444444444", "kept"),
      line("15151515-1111-4222-8333-444444444444", "vm-kept", "voicemail"),
    ]);
    sb.on("GET", "/rest/v1/calls", (call) =>
      call.url.searchParams.get("select")?.includes("deleted_at")
        ? [
            { call_session_id: "gone", deleted_at: "2026-11-01T00:00:00Z", voicemail_deleted_at: null },
            { call_session_id: "vm-gone", deleted_at: null, voicemail_deleted_at: "2026-11-01T00:00:00Z" },
            {
              id: "07894d46-191b-4a1d-a09d-278894830000",
              call_session_id: "vm-kept",
              deleted_at: null,
              voicemail_deleted_at: null,
              outcome: "voicemail",
              voicemail_path: "private.mp3",
              voicemail_transcript: "  There is no heat.  ",
              voicemail_intake: { problem: " No heat ", address: "42 Elm St", name: null, callback: null },
            },
          ]
        : [],
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/events`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { payload: { call_session_id: string } }[] }>();
    expect(body.data.map((row) => row.payload.call_session_id)).toEqual(["kept", "vm-kept"]);
    const [answered, voicemail] = body.data;
    expect(answered).not.toHaveProperty("voicemail_task");
    expect(voicemail).toMatchObject({
      voicemail_intake: { address: "42 Elm St" },
      voicemail_task: {
        call_id: "07894d46-191b-4a1d-a09d-278894830000",
        title: "No heat",
        description: "There is no heat.",
      },
    });
    expect(JSON.stringify(body)).not.toContain("private.mp3");
  });

  it("still serves the thread when the answerer lookup fails", async () => {
    // The name decorates a line that already reads correctly without it, so a
    // failed join must degrade to "Call answered" — never 500 a thread
    // somebody is trying to read.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/conversation_events", () => [
      {
        id: "12121212-1111-4222-8333-444444444444",
        conversation_id: CONV_ID,
        actor_user_id: null,
        type: "call_completed",
        payload: { call_session_id: "sess-1", outcome: "answered" },
        created_at: "2026-07-01T09:00:00+00:00",
      },
    ]);
    // #691: the Trash filter reads the same table first and must succeed; only
    // the decoration lookup (the answerer) is the one that fails here.
    sb.on("GET", "/rest/v1/calls", (call) =>
      call.url.searchParams.get("select")?.includes("deleted_at")
        ? []
        : new Response("boom", { status: 500 }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/events`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { payload: Record<string, unknown> }[];
    }>();
    expect(body.data[0].payload).not.toHaveProperty("answered_by_user_id");
    expect(body.data[0].payload.outcome).toBe("answered");
  });
});

describe("POST /v1/conversations/:id/tags (create-on-attach)", () => {
  it("attaches an existing tag by id and emits tag_added", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/tags", () => [
      { id: TAG_ID, name: "Won", color: null },
    ]);
    sb.on("POST", "/rest/v1/conversation_tags", () => [
      { conversation_id: CONV_ID, tag_id: TAG_ID },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { tag_id: TAG_ID } },
    );
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ id: TAG_ID, name: "Won", color: null });
    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as unknown[];
    expect(events).toEqual([
      expect.objectContaining({
        type: "tag_added",
        payload: { tag_id: TAG_ID, name: "Won" },
      }),
    ]);
  });

  it("creates-or-reuses the tag on attach by name via the atomic find-or-create RPC", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: TAG_ID, name: "Follow up", color: null },
    ]);
    sb.on("POST", "/rest/v1/conversation_tags", () => [
      { conversation_id: CONV_ID, tag_id: TAG_ID },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "Follow up" } },
    );
    expect(res.status).toBe(201);
    // The atomic RPC (keyed on lower(name)) replaces the find/insert/re-select
    // dance and its create/select race.
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_find_or_create_tag");
    // #298 added p_may_create; the name still reaches the RPC untouched,
    // which is what this test has always been about.
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_name: "Follow up",
    });
  });

  it("attaches a tag whose name contains '*' — the raw name reaches the RPC (no escapeLike stripping)", async () => {
    // The old ilike lookup used escapeLike, which DELETES '*', so a name like
    // "VIP*" matched the wrong tag or 500'd on the second attach.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: TAG_ID, name: "VIP*", color: null },
    ]);
    sb.on("POST", "/rest/v1/conversation_tags", () => [
      { conversation_id: CONV_ID, tag_id: TAG_ID },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "VIP*" } },
    );
    expect(res.status).toBe(201);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_find_or_create_tag");
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_name: "VIP*",
    });
    await expect(res.json()).resolves.toMatchObject({ id: TAG_ID });
  });

  it("already-attached tag: 200, no duplicate event", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/tags", () => [
      { id: TAG_ID, name: "Won", color: null },
    ]);
    // ignoreDuplicates upsert returns no rows for an existing pair.
    sb.on("POST", "/rest/v1/conversation_tags", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { tag_id: TAG_ID } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/conversation_events")).toHaveLength(0);
  });

  it("404s a tag from another company; 422s when both/neither key given", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("GET", "/rest/v1/tags", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const missing = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { tag_id: TAG_ID } },
    );
    expect(missing.status).toBe(404);

    for (const body of [{}, { tag_id: TAG_ID, name: "Won" }]) {
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/tags`,
        { method: "POST", companyId: COMPANY_ID, body },
      );
      expect(res.status).toBe(422);
    }
  });
});

describe("DELETE /v1/conversations/:id/tags/:tag_id", () => {
  it("detaches, emits tag_removed, 204", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("DELETE", "/rest/v1/conversation_tags", () => [{ tag_id: TAG_ID }]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags/${TAG_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(204);
    const events = sb.find("POST", "/rest/v1/conversation_events")[0]
      .body as { type: string }[];
    expect(events.map((e) => e.type)).toEqual(["tag_removed"]);
  });

  it("404s when the tag is not attached", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("DELETE", "/rest/v1/conversation_tags", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags/${TAG_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });
});

describe("POST /v1/conversations/bulk (#275)", () => {
  function bulkStub(
    payload?: Record<string, unknown>,
  ): { sb: SupabaseStub; calls: Record<string, unknown>[] } {
    const result = payload ?? { action: "set_status", matched: 2, applied: [], failed: [], capped: false };
    const sb = memberStub();
    const calls: Record<string, unknown>[] = [];
    sb.on("POST", "/rest/v1/rpc/api_bulk_conversations", (call) => {
      calls.push(call.body as Record<string, unknown>);
      return result;
    });
    sb.on("GET", "/rest/v1/conversations", () =>
      ((result.applied as { id: string }[] | undefined) ?? []).map((row) => ({
        id: row.id,
        phone_number_id: null,
      })),
    );
    return { sb, calls };
  }

  const post = async (body: unknown) =>
    apiRequest(app, env, await auth.token(), "/v1/conversations/bulk", {
      method: "POST",
      companyId: COMPANY_ID,
      body,
    });

  it("acts on everything matching the filter, not just a loaded page", async () => {
    // The headline case: back from a week off, close everything still open.
    // The client sends the FILTER — sending 340 ids would mean the client decided
    // which rows are in scope, and it does not know about the deny list.
    const { sb, calls } = bulkStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await post({
      action: "set_status",
      filter: { status: "open" },
      target_status: "closed",
    });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      p_action: "set_status",
      p_ids: null,
      p_status: "open",
      p_target_status: "closed",
    });
  });

  it("hands over every filter the list takes, and leaves snoozed threads out by default", async () => {
    const { sb, calls } = bulkStub();
    stubFetch(jwksRoute(auth), sb.route);

    const line = "7f3c2b1a-0d9e-4c8b-a7f6-5e4d3c2b1a09";
    await post({
      action: "mark_read",
      filter: { unassigned: true, phone_number_id: line, snoozed: "only", awaiting: "only" },
    });
    await post({ action: "mark_read", filter: {} });
    expect(calls[0]).toMatchObject({
      p_unassigned: true,
      p_phone_number_id: line,
      p_snoozed: "only",
      p_awaiting: "only",
    });
    expect(calls[1]).toMatchObject({
      p_unassigned: false,
      p_phone_number_id: null,
      p_snoozed: "exclude",
      p_awaiting: null,
    });
  });

  it("passes the caller's hidden numbers so the RPC can enforce #106", async () => {
    // The route cannot filter rows itself — it never sees them. What it MUST do
    // is hand over the deny list; forgetting it would make every bulk action
    // reach every number in the company.
    // Built without memberStub(), which registers an EMPTY number_access — and
    // an empty rule set means unrestricted, so the second handler would never be
    // consulted and the assertion would pass against a null it did not intend.
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    const calls: Record<string, unknown>[] = [];
    // One admins-only rule this member cannot match → that number is hidden.
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: "eeeeeeee-1111-4222-8333-444444444444", level: "none" },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_bulk_conversations", (call) => {
      calls.push(call.body as Record<string, unknown>);
      return { action: "mark_read", matched: 0, applied: [], failed: [], capped: false };
    });
    stubFetch(jwksRoute(auth), sb.route);

    await post({ action: "mark_read", filter: { unread: true } });
    expect(calls[0].p_hidden_number_ids).not.toBeNull();
    expect(calls[0].p_hidden_number_ids).toContain(
      "eeeeeeee-1111-4222-8333-444444444444",
    );
  });

  it("refuses every shape of bulk send at the route, before the database", async () => {
    // The SQL enum is the backstop; this is the first gate. Multi-select plus a
    // compose box is a mass-texting tool and this product does not have one.
    const { sb, calls } = bulkStub();
    stubFetch(jwksRoute(auth), sb.route);

    for (const action of ["send", "bulk_send", "message", "text", "delete"]) {
      const res = await post({ action, ids: [CONV_ID] });
      expect(res.status, action).toBe(422);
    }
    // Nothing reached the database.
    expect(calls).toHaveLength(0);
  });

  it("refuses a request with neither ids nor filter", async () => {
    // Both absent would mean "every conversation in the company", which no UI
    // should be able to ask for by omitting a field.
    const { sb, calls } = bulkStub();
    stubFetch(jwksRoute(auth), sb.route);

    expect((await post({ action: "mark_read" })).status).toBe(422);
    expect(calls).toHaveLength(0);
  });

  it("surfaces the RPC's own coherence rejection as a 422", async () => {
    // e.g. an assign across a whole filter with no target user: the RPC refuses
    // rather than unassigning everything on screen.
    const { sb } = bulkStub({ error: "validation_failed" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await post({ action: "assign", filter: { status: "open" } });
    expect(res.status).toBe(422);
  });

  it("returns the applied rows with prior values, and names what it could not reach", async () => {
    // The client builds its undo from `applied[].previous` and shows the failures
    // — a bulk action that half-worked must never render as a clean success.
    const { sb } = bulkStub({
      action: "set_status",
      matched: 3,
      applied: [
        { id: CONV_ID, previous: { status: "open" } },
        { id: "aaaaaaaa-2222-4222-8333-444444444444", previous: { status: "waiting" } },
      ],
      failed: [{ id: "aaaaaaaa-3333-4222-8333-444444444444", reason: "not_found" }],
      capped: false,
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await post({
      action: "set_status",
      ids: [CONV_ID],
      target_status: "closed",
    });
    const body = await res.json<{
      applied: { id: string; previous: { status: string } }[];
      failed: { id: string; reason: string }[];
      matched: number;
    }>();
    expect(body.applied).toHaveLength(2);
    expect(body.applied[0].previous.status).toBe("open");
    expect(body.applied[1].previous.status).toBe("waiting");
    expect(body.failed).toHaveLength(1);
    expect(body.matched).toBe(3);
  });

  it("records one activity row for each conversation the bulk action actually changed (#714)", async () => {
    const { sb } = bulkStub({
      action: "assign",
      matched: 2,
      applied: [
        { id: CONV_ID, previous: { assigned_user_id: null } },
        // Already on the target: nothing changed, nothing recorded.
        { id: "aaaaaaaa-2222-4222-8333-444444444444", previous: { assigned_user_id: auth.subject } },
      ],
      failed: [],
      capped: false,
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await post({ action: "assign", ids: [CONV_ID], target_user_id: auth.subject });
    expect(res.status).toBe(200);
    const recorded = sb.find("POST", "/rest/v1/rpc/record_activity_add");
    expect(recorded).toHaveLength(1);
    expect(recorded[0].body).toMatchObject({
      p_record_type: "conversation",
      p_record_id: CONV_ID,
      p_kind: "assigned",
      p_actor_user_id: auth.subject,
      p_payload: { from_user_id: null, to_user_id: auth.subject },
    });
  });

  it("escapes a search filter before it reaches the RPC", async () => {
    // The filter is echoed into an ilike inside the function, so a % typed into
    // the search box must not widen the selection.
    const { sb, calls } = bulkStub();
    stubFetch(jwksRoute(auth), sb.route);

    await post({ action: "mark_read", filter: { q: "50%" } });
    // escapeLike backslash-escapes the LIKE wildcards, so "50%" reaches the
    // function as the literal characters 5, 0, \, % — matching a contact called
    // "50%" rather than every contact starting with "50".
    expect(calls[0].p_q).toBe(String.raw`50\%`);
  });
});

describe("#293 snooze routes", () => {
  // `found: false` is the other-company case. It has to be decided here rather
  // than overridden per-test: responders run in registration order, so a later
  // `on()` for the same path never wins.
  function snoozeStub(found = true) {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () =>
      found ? [conversationRow()] : [],
    );
    const writes: { method: string; body: unknown }[] = [];
    sb.on("POST", "/rest/v1/conversation_snoozes", (req) => {
      writes.push({ method: "POST", body: req.body });
      return new Response(null, { status: 201 });
    });
    sb.on("DELETE", "/rest/v1/conversation_snoozes", (req) => {
      writes.push({ method: "DELETE", body: req.url });
      return new Response(null, { status: 204 });
    });
    return { sb, writes };
  }

  const soon = () => new Date(Date.now() + 86_400_000).toISOString();

  it("defers the thread for the caller, with the note they left", async () => {
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);

    const until = soon();
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { until, note: "waiting on the supplier" },
      },
    );
    expect(res.status).toBe(200);
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({
      company_id: COMPANY_ID,
      conversation_id: CONV_ID,
      // The deferral is keyed to the PERSON, never the workspace — a colleague
      // must still see the thread.
      user_id: auth.subject,
      until: new Date(until).toISOString(),
      note: "waiting on the supplier",
    });
  });

  it("takes a follow-up reminder as the same act with a different kind", async () => {
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);

    const until = soon();
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { until, kind: "follow_up", note: "chase the quote" },
      },
    );
    expect(res.status).toBe(200);
    expect(writes[0].body).toMatchObject({
      kind: "follow_up",
      note: "chase the quote",
    });

    // Omitting it is a plain snooze. Defaulting HERE rather than only in the
    // column means a client that has not shipped the field yet cannot get a
    // reminder it never asked for.
    const plain = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      { method: "POST", companyId: COMPANY_ID, body: { until } },
    );
    expect(plain.status).toBe(200);
    expect(writes[1].body).toMatchObject({ kind: "snooze" });

    // …and it is closed. An unknown kind is a typo, not a third mode.
    const bad = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      { method: "POST", companyId: COMPANY_ID, body: { until, kind: "nag" } },
    );
    expect(bad.status).toBe(422);
    expect(writes).toHaveLength(2);
  });

  it("refuses a return time in the past rather than accepting a no-op", async () => {
    // Accepting it would hide the thread for zero seconds and then simply not.
    // That is indistinguishable from a broken feature, so it is a 422.
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { until: new Date(Date.now() - 60_000).toISOString() },
      },
    );
    expect(res.status).toBe(422);
    expect(writes).toHaveLength(0);
  });

  it("puts a reminder back that was already due", async () => {
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);
    const until = new Date(Date.now() - 60_000).toISOString();
    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/snooze`, {
      method: "POST", companyId: COMPANY_ID, body: { until, kind: "follow_up" },
    });
    expect(res.status).toBe(200);
    expect(writes[0].body).toMatchObject({ until, kind: "follow_up" });
  });

  it("refuses a return time past the cap, and a note past the column check", async () => {
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);

    const tooFar = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: {
          until: new Date(Date.now() + 400 * 86_400_000).toISOString(),
        },
      },
    );
    expect(tooFar.status).toBe(422);

    // 120 chars is the CHECK on the column. Catching it here turns a 500 from
    // Postgres into the ordinary validation envelope every client handles.
    const tooLong = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { until: soon(), note: "x".repeat(121) },
      },
    );
    expect(tooLong.status).toBe(422);
    expect(writes).toHaveLength(0);
  });

  it("rides the thread payload, so a deep-linked thread knows it is deferred", async () => {
    // Without this the only place the state exists is the list row, and a
    // thread opened from search or a notification would offer no way back —
    // it would just re-hide itself the next time the inbox loaded.
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/conversation_snoozes", () => [
      { until: "2026-08-06T15:00:00+00:00", note: "waiting on the supplier" },
    ]);
    sb.on("GET", "/rest/v1/alert_escalations", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [
      { ...conversationRow(), contacts: { id: "d", name: "Jo" }, conversation_tags: [] },
    ]);
    sb.on("GET", "/rest/v1/messages", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      snoozed_until: "2026-08-06T15:00:00+00:00",
      snooze_note: "waiting on the supplier",
    });

    // Read as the CALLER's deferral, not the thread's — a colleague's snooze
    // must not show up here.
    const [read] = sb.find("GET", "/rest/v1/conversation_snoozes");
    expect(read.url.searchParams.get("user_id")).toBe(`eq.${auth.subject}`);
    expect(read.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it("brings it back in one tap, idempotently", async () => {
    const { sb, writes } = snoozeStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/snooze`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(204);
    expect(writes[0].method).toBe("DELETE");
    // Scoped to the caller: un-snoozing must not clear a colleague's deferral.
    expect(String(writes[0].body)).toContain(`user_id=eq.${auth.subject}`);
  });

  it("404s on another company's conversation before writing anything", async () => {
    const { sb, writes } = snoozeStub(false);
    stubFetch(jwksRoute(auth), sb.route);

    for (const method of ["POST", "DELETE"] as const) {
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        `/v1/conversations/${CONV_ID}/snooze`,
        {
          method,
          companyId: COMPANY_ID,
          ...(method === "POST" ? { body: { until: soon() } } : {}),
        },
      );
      expect(res.status).toBe(404);
    }
    expect(writes).toHaveLength(0);
  });
});

describe("#298 a locked tag list restricts CREATION, never attachment", () => {
  it("refuses a member inventing a NEW tag", async () => {
    // The RPC answers both questions in one statement: does this name already
    // exist, and may this caller invent it. The Worker only supplies WHO.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: null, name: null, color: null, refused: true },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "Wrnty" } },
    );
    expect(res.status).toBe(403);
    // Nothing was attached on a refusal.
    expect(sb.find("POST", "/rest/v1/conversation_tags")).toHaveLength(0);
  });

  it("still lets that member attach a tag that already EXISTS", async () => {
    // The whole point of the setting: a tech who cannot categorise a thread
    // does not categorise it in the notes instead, they leave it
    // uncategorised. The lock is on inventing a tag, not on using one.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: TAG_ID, name: "Warranty", color: null, refused: false },
    ]);
    sb.on("POST", "/rest/v1/conversation_tags", () => [
      { conversation_id: CONV_ID, tag_id: TAG_ID },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "Warranty" } },
    );
    expect(res.status).toBe(201);
  });

  it("says WHY when the workspace is at its tag ceiling, not just no", async () => {
    // Two refusals with one sentence between them would send somebody to an
    // admin who cannot help: the ceiling is not a permission, and the fix is
    // to go and find whatever is creating tags automatically.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: null, name: null, color: null, refused: true, reason: "at_ceiling" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "Two hundred and one" } },
    );
    expect(res.status).toBe(409);
    const body = await res.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("200-tag limit");
    // Nothing was attached on a refusal.
    expect(sb.find("POST", "/rest/v1/conversation_tags")).toHaveLength(0);
  });

  it("tells the RPC whether the caller may create, and costs no extra read", async () => {
    // Off by default, and it must cost an open workspace nothing: a companies
    // lookup on every attach for a setting almost nobody enables is a tax on
    // the common path, which is why the check lives in the RPC.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/conversations", () => [conversationRow()]);
    sb.on("POST", "/rest/v1/rpc/api_find_or_create_tag", () => [
      { id: TAG_ID, name: "Roof", color: null, refused: false },
    ]);
    sb.on("POST", "/rest/v1/conversation_tags", () => [
      { conversation_id: CONV_ID, tag_id: TAG_ID },
    ]);
    sb.on("POST", "/rest/v1/conversation_events", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/tags`,
      { method: "POST", companyId: COMPANY_ID, body: { name: "Roof" } },
    );
    expect(res.status).toBe(201);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_find_or_create_tag");
    expect(rpc.body).toMatchObject({ p_may_create: false });
    expect(sb.find("GET", "/rest/v1/companies")).toHaveLength(0);
  });
});

/**
 * #244 — the open page rides the thread, so a second person can take it.
 *
 * The banner has to be reachable from ANY route into the thread, not just the
 * deep link in the notification: the whole point of acknowledging is that
 * somebody other than the person paged can claim it, and that person did not
 * get the push.
 */
describe("#244 an unclaimed after-hours page on the thread", () => {
  function alertWorld(alerts: Record<string, unknown>[]) {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/conversation_snoozes", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [
      { ...conversationRow(), contacts: { id: "d", name: "Jo" }, conversation_tags: [] },
    ]);
    sb.on("GET", "/rest/v1/messages", () => []);
    sb.on("GET", "/rest/v1/alert_escalations", () => alerts);
    sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Dana" }]);
    stubFetch(jwksRoute(auth), sb.route);
    return sb;
  }

  async function open(): Promise<Record<string, unknown>> {
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    return res.json<Record<string, unknown>>();
  }

  it("AL-1: carries the alert, so any member who opens the thread can claim it", async () => {
    alertWorld([
      {
        id: "alert-1",
        kind: "missed_call",
        on_call_user_id: MEMBER_ID,
        created_at: "2026-08-02T03:40:00+00:00",
      },
    ]);

    const body = await open();

    // The NAME too, resolved server-side: "Dana was told first" is what makes
    // the banner worth reading, and a bare uuid is not. Three clients each
    // fetching the roster to answer it would be three requests for one word.
    expect(body.open_alert).toMatchObject({
      id: "alert-1",
      kind: "missed_call",
      on_call_name: "Dana",
    });
  });

  it("AL-2: asks only for the unacknowledged one, newest first", async () => {
    const sb = alertWorld([]);

    await open();

    const read = sb.calls.find((c) => c.path === "/rest/v1/alert_escalations");
    // An acknowledged alert is history — the timeline shows who took it, and a
    // banner that lingers after somebody claimed it trains people to ignore
    // banners.
    expect(read?.url.searchParams.get("acknowledged_at")).toBe("is.null");
    expect(read?.url.searchParams.get("conversation_id")).toBe(`eq.${CONV_ID}`);
    expect(read?.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(read?.url.searchParams.get("order")).toContain("created_at.desc");
  });

  it("AL-3: null on the threads that have never been paged, which is nearly all", async () => {
    alertWorld([]);

    const body = await open();

    expect(body.open_alert).toBeNull();
  });
});
