/**
 * GET /v1/for-you (D23, HOME-AND-VIEWS.md) — the crew member's focus queue.
 * The route is a thin, correctly-scoped wrapper over the api_for_you RPC (the
 * urgency sort + section derivation live in SQL, exercised by the DB suite).
 * These stub the RPC (the PostGREST network edge) and assert:
 *   - the four sections pass through unchanged, plus each conversation's
 *     newest message;
 *   - the RPC is called with the caller's company + user;
 *   - p_is_lead is still derived from the verified role and never from the
 *     request (#416 stopped it gating triage, but a request-supplied role flag
 *     would be a hole the day anything reads it again);
 *   - the triage section passes through for EVERY role (#416/D53).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { MemberRole } from "../context";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { textOffer } from "../test/text-offer";
import type { StoredOffer } from "../messaging/offers";
import { forYouRoutes } from "./for-you";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
// The signed-in user (matches createTestAuth's default subject) — used only as
// a stub value inside the RPC payload; the route passes it through unchanged.
const USER_ID = "6f0c2f0e-6a5a-4bfa-9b6e-2d6d1a6c9e01";

let auth: TestAuth;
const app = buildTestApp(forYouRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A representative api_for_you payload for a lead (triage populated). */
const LEAD_PAYLOAD = {
  waiting_on_you: [
    {
      conversation_id: "c1000000-0000-4000-8000-000000000001",
      status: "waiting",
      contact: { id: "d1", name: "Jane", phone_e164: "+16135550100" },
      assigned_user_id: USER_ID,
      last_message_at: "2026-07-02T10:00:00+00:00",
      unread: true,
      has_overdue_task: true,
      urgency: 0,
    },
  ],
  my_tasks: [
    {
      task_id: "a1000000-0000-4000-8000-000000000001",
      title: "Send the quote",
      conversation_id: "c1000000-0000-4000-8000-000000000001",
      message_id: "b1000000-0000-4000-8000-000000000001",
      assigned_user_id: USER_ID,
      due_at: "2026-07-01T09:00:00+00:00",
      overdue: true,
    },
  ],
  unread: [
    {
      conversation_id: "c1000000-0000-4000-8000-000000000002",
      status: "open",
      contact: { id: "d2", name: null, phone_e164: "+16135550200" },
      assigned_user_id: null,
      last_message_at: "2026-07-02T11:00:00+00:00",
    },
  ],
  triage: {
    conversations: [
      {
        conversation_id: "c1000000-0000-4000-8000-000000000003",
        status: "new",
        contact: { id: "d3", name: "Bob", phone_e164: "+16135550300" },
        last_message_at: "2026-07-02T12:00:00+00:00",
        unread: true,
      },
    ],
    tasks: [
      {
        task_id: "a1000000-0000-4000-8000-000000000002",
        title: "Call back the new lead",
        conversation_id: "c1000000-0000-4000-8000-000000000003",
        message_id: "b1000000-0000-4000-8000-000000000002",
        due_at: null,
        overdue: false,
      },
    ],
  },
};

/** The same shape as a plain member sees it: triage is null (never leaked). */
// #416/D53: a member's payload carries the same shape as a lead's. The route
// is a pass-through, so what this fixture proves is that nothing in the route
// strips triage on the way out — which is exactly what it used to do by
// receiving `null` and never being asked to.
const MEMBER_PAYLOAD = { ...LEAD_PAYLOAD };

const [WAITING] = LEAD_PAYLOAD.waiting_on_you;
const [UNREAD] = LEAD_PAYLOAD.unread;
const [LEAD] = LEAD_PAYLOAD.triage.conversations;

function newestMessage(over: Record<string, unknown> = {}) {
  return {
    id: "b1000000-0000-4000-8000-0000000000aa",
    direction: "inbound",
    body: "Water is coming through the ceiling",
    created_at: "2026-07-02T10:00:00+00:00",
    ...over,
  };
}

interface Preview {
  id: string;
  said?: ReturnType<typeof newestMessage>;
  calls?: { direction: string; outcome: string; started_at: string }[];
  conversation_unread_basis?: { customer_said_at: string | null; crew_said_at: string | null } | null;
}

function forYouStub(
  role: MemberRole,
  payload: unknown,
  numberAccess: unknown[] = [],
  previews: Preview[] = [],
  crew: string[] = [USER_ID],
  notTold: StoredOffer[] = [],
  disputes: unknown[] = [],
): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, role),
  );
  // #106: the route resolves number_access for members ([] = unrestricted).
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => numberAccess);
  sb.on("POST", "/rest/v1/rpc/customers_not_told", () => notTold);
  sb.on("GET", "/rest/v1/payment_requests", () => disputes);
  sb.on("POST", "/rest/v1/rpc/api_for_you", () => payload);
  sb.on("POST", "/rest/v1/rpc/api_for_you_by_line", () => payload);
  sb.on("GET", "/rest/v1/company_members", () => crew.map((id) => ({ user_id: id })));
  sb.on("POST", "/rest/v1/rpc/conversation_previews", () =>
    previews.filter((row) => row.said).map(({ id, said }) => ({ conversation_id: id, last_message: said })),
  );
  sb.on("GET", "/rest/v1/conversations", () =>
    previews.map(({ id, calls = [], conversation_unread_basis = null }) => ({ id, calls, conversation_unread_basis })),
  );
  return sb;
}

describe("GET /v1/for-you", () => {
  it("lists the customers who still believe the old time, on the line that is asked for", async () => {
    const line = "dddddddd-0000-4000-8000-00000000000d";
    const other = "dddddddd-0000-4000-8000-00000000000e";
    const ask = async (query: string) => {
      const sb = forYouStub("member", MEMBER_PAYLOAD, [], [], [USER_ID], [
        textOffer({ phone_number_id: line }), textOffer({ recipient: "Marc", phone_number_id: other }),
      ]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), `/v1/for-you${query}`, { companyId: COMPANY_ID });
      return (await res.json<{ not_told: { recipient: string }[] }>()).not_told.map(({ recipient }) => recipient);
    };
    await expect(ask("")).resolves.toEqual(["Ana", "Marc"]);
    await expect(ask(`?phone_number_id=${line}`)).resolves.toEqual(["Ana"]);
  });

  it("lists the disputes to answer for whoever can, on lines they may see (D365)", async () => {
    const contact = { id: "k1", name: "Maria", phone_e164: "+14155550142" };
    const taken = { conversation_id: "c1", amount_cents: 45_000, currency: "usd", dispute_answer_by: "2031-01-11T09:00:00Z", contact };
    const ask = async (role: MemberRole) => {
      const sb = forYouStub(role, MEMBER_PAYLOAD, [], [], [USER_ID], [], [{ ...taken, conversations: { phone_number_id: null } }]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", { companyId: COMPANY_ID });
      return { disputes: (await res.json<{ disputes: unknown[] }>()).disputes, asked: sb.find("GET", "/rest/v1/payment_requests") };
    };
    const owner = await ask("owner");
    expect(owner.disputes).toEqual([{ conversation_id: "c1", amount_cents: 45_000, currency: "usd", answer_by: taken.dispute_answer_by, contact }]);
    expect(owner.asked[0].url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    const member = await ask("member");
    expect(member.disputes).toEqual([]);
    expect(member.asked).toHaveLength(0);
  });

  it("passes the selected line and the member's number access to the scoped queue", async () => {
    const lineId = "dddddddd-0000-4000-8000-00000000000d";
    const sb = forYouStub("member", MEMBER_PAYLOAD, [{ phone_number_id: lineId, level: "none" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/for-you?phone_number_id=${lineId}`, {
      companyId: COMPANY_ID,
    });

    expect(res.status).toBe(200);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_for_you_by_line");
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_user_id: auth.subject,
      p_hidden_number_ids: [lineId],
      p_phone_number_id: lineId,
    });
  });

  it("returns the four sections and scopes the RPC to caller + company (member)", async () => {
    const sb = forYouStub("member", MEMBER_PAYLOAD);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject(MEMBER_PAYLOAD);

    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_for_you");
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_user_id: auth.subject,
      p_limit: 20,
    });
    // #454: p_is_lead is no longer sent. It was retained and ignored for one
    // deploy after #416 removed every gate that read it; a boolean named
    // p_is_lead on an access-control RPC reads as though it still scopes
    // something, and the next reader had to trace four call sites to learn it
    // does not.
    expect(rpc.body).not.toHaveProperty("p_is_lead");
    // The clock is injected (testable "overdue") — a real ISO timestamp.
    expect((rpc.body as Record<string, unknown>).p_now).toBeTypeOf("string");
  });

  it("#106: a restricted member's RPC receives the hidden-number deny list", async () => {
    const HIDDEN = "dddddddd-0000-4000-8000-00000000000d";
    const sb = forYouStub("member", MEMBER_PAYLOAD, [
      // An admins-only rule, so a plain member resolves to hidden.
      { phone_number_id: HIDDEN, level: "none" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_for_you");
    expect((rpc.body as Record<string, unknown>).p_hidden_number_ids).toEqual([
      HIDDEN,
    ]);
  });

  it("sends no p_is_lead for any role (#454)", async () => {
    // The flag is gone from the call, not merely false. Asserted per-role
    // because the value used to be role-derived, so "absent for a member" alone
    // would still pass if an owner reintroduced it.
    for (const role of ["owner", "admin"] as const) {
      const sb = forYouStub(role, LEAD_PAYLOAD);
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
        companyId: COMPANY_ID,
      });
      expect(res.status).toBe(200);
      const body = await res.json<typeof LEAD_PAYLOAD>();
      expect(body.triage).not.toBeNull();
      expect(body.triage.conversations).toHaveLength(1);
      expect(body.triage.tasks).toHaveLength(1);

      const [rpc] = sb.find("POST", "/rest/v1/rpc/api_for_you");
      expect(rpc.body, role).not.toHaveProperty("p_is_lead");
      vi.unstubAllGlobals();
    }
  });

  it("a plain member receives the triage section too (#416)", async () => {
    // This asserted the opposite until #416. The company already paged every
    // active member about an unclaimed lead and then showed the queue to
    // nobody but owners, so the notification pointed at a screen its audience
    // could not open. The route must not re-introduce that by filtering.
    const sb = forYouStub("member", MEMBER_PAYLOAD);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<typeof MEMBER_PAYLOAD>();
    expect(body.triage).not.toBeNull();
    expect(body.triage.conversations).toHaveLength(1);
    expect(body.triage.tasks).toHaveLength(1);

    // #454: and the flag is not sent at all. It never gated triage after #416,
    // and it must never become something a caller can assert.
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_for_you");
    expect(rpc.body).not.toHaveProperty("p_is_lead");
  });

  it("waiting_on_you is urgency-sorted as the RPC returns it (overdue pinned)", async () => {
    // The route preserves the RPC's ordering verbatim; assert the contract that
    // the first waiting_on_you item carries the most-urgent rank (urgency 0 =
    // overdue-linked task) so the client renders it first.
    const sb = forYouStub("member", MEMBER_PAYLOAD);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<typeof MEMBER_PAYLOAD>();
    expect(body.waiting_on_you[0].urgency).toBe(0);
    expect(body.waiting_on_you[0].has_overdue_task).toBe(true);
    // my_tasks: the overdue task surfaces with overdue=true (pinned top).
    expect(body.my_tasks[0].overdue).toBe(true);
  });

  it("says on each row what the inbox says for that conversation, in every section", async () => {
    const followUp = { ...UNREAD, conversation_id: WAITING.conversation_id, note: null };
    const asked = newestMessage();
    const sent = newestMessage({ body: "On my way", direction: "outbound", sent_by_name: "Sam Rivera", failed: true });
    const sb = forYouStub("member", { ...MEMBER_PAYLOAD, follow_ups: [followUp] }, [], [
      { id: WAITING.conversation_id, said: asked },
      { id: UNREAD.conversation_id, said: sent },
      { id: LEAD.conversation_id },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<Record<string, { last_message: unknown }[]> & {
      triage: { conversations: { last_message: unknown }[] };
    }>();

    expect(body.waiting_on_you[0].last_message).toEqual(asked);
    expect(body.follow_ups[0].last_message).toEqual(asked);
    expect(body.unread[0].last_message).toEqual(sent);
    expect(body.triage.conversations[0].last_message).toBeNull();

    const [{ body: read }] = sb.find("POST", "/rest/v1/rpc/conversation_previews");
    expect(read).toEqual({
      p_company: COMPANY_ID,
      p_reader: auth.subject,
      p_conversations: [WAITING.conversation_id, UNREAD.conversation_id, LEAD.conversation_id],
    });
    const calls = sb.find("GET", "/rest/v1/conversations");
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
  });

  it.each([
    { what: "a missed call after the last text", outcome: "missed", said: "09:00", missed: { voicemail: false } },
    { what: "a voicemail after it", outcome: "voicemail", said: "09:00", missed: { voicemail: true } },
    { what: "a call somebody took", outcome: "answered", said: "09:00", missed: null },
    { what: "a missed call they texted about since", outcome: "missed", said: "10:30", missed: null },
  ])("says who is waiting because of $what", async ({ outcome, said, missed }) => {
    const at = "2026-07-02T10:00:00+00:00";
    const sb = forYouStub("member", MEMBER_PAYLOAD, [], [
      {
        id: WAITING.conversation_id,
        said: newestMessage(),
        calls: [{ direction: "inbound", outcome, started_at: at }],
        conversation_unread_basis: { customer_said_at: `2026-07-02T${said}:00+00:00`, crew_said_at: null },
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", { companyId: COMPANY_ID });
    const body = await res.json<typeof MEMBER_PAYLOAD & { waiting_on_you: { missed_call: unknown }[] }>();

    expect(body.waiting_on_you[0].missed_call).toEqual(missed && { at, ...missed });
    const [{ url }] = sb.find("GET", "/rest/v1/conversations");
    expect(url.searchParams.get("calls.deleted_at")).toBe("is.null");
    expect(url.searchParams.get("calls.limit")).toBe("1");
  });

  it("says a missed call has been dealt with once the crew has answered", async () => {
    const sb = forYouStub("member", MEMBER_PAYLOAD, [], [
      {
        id: WAITING.conversation_id,
        said: newestMessage(),
        calls: [{ direction: "inbound", outcome: "missed", started_at: "2026-07-02T10:00:00+00:00" }],
        conversation_unread_basis: { customer_said_at: null, crew_said_at: "2026-07-02T10:05:00+00:00" },
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", { companyId: COMPANY_ID });
    const body = await res.json<{ waiting_on_you: { missed_call: unknown }[] }>();
    expect(body.waiting_on_you[0].missed_call).toBeNull();
  });

  it("says what the customers of somebody who is off today want too", async () => {
    const off = { ...WAITING, assignee_name: "Sam Rivera" };
    const sb = forYouStub("member", { ...MEMBER_PAYLOAD, waiting_on_you: [], covering: [off] }, [], [
      { id: off.conversation_id, said: newestMessage(), calls: [], conversation_unread_basis: null },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", { companyId: COMPANY_ID });
    const body = await res.json<{ covering: { assignee_name: string; last_message: unknown }[] }>();
    expect(body.covering).toMatchObject([{ assignee_name: "Sam Rivera", last_message: { direction: "inbound" } }]);
  });

  it("asks for no messages when no conversation is waiting", async () => {
    const empty = { waiting_on_you: [], my_tasks: [], unread: [], triage: null };
    const sb = forYouStub("member", empty);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toEqual({ ...empty, disputes: [], not_told: [], has_teammates: false });
    expect(sb.find("GET", "/rest/v1/conversations")).toHaveLength(0);
  });

  it("says whether anybody else could take a customer nobody has", async () => {
    const sb = forYouStub("member", MEMBER_PAYLOAD, [], [], [USER_ID, "e0000000-0000-4000-8000-00000000000e"]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/for-you", { companyId: COMPANY_ID });
    await expect(res.json()).resolves.toMatchObject({ has_teammates: true });
    const [read] = sb.find("GET", "/rest/v1/company_members");
    expect(read.url.searchParams.get("deactivated_at")).toBe("is.null");
  });

  it("401 without a token; 403 without company membership", async () => {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, null),
    );
    stubFetch(jwksRoute(auth), sb.route);

    const noAuth = await app.request("/v1/for-you", {}, env);
    expect(noAuth.status).toBe(401);

    const noMember = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/for-you",
      { companyId: COMPANY_ID },
    );
    expect(noMember.status).toBe(403);
  });
});
