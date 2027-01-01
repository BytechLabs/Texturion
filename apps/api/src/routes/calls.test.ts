/**
 * GET /v1/calls (#129 Calls feature): the number-access-filtered call log.
 * Real product code over the stubbed network edge (D13).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { restMatch, stubRoute } from '../test/messaging-support';
import type { Stub } from '../test/messaging-support';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { callsRoutes } from "./calls";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const HIDDEN_NUMBER = "11111111-2222-4333-8444-555555555555";

let auth: TestAuth;
const app = buildTestApp(callsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function callRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    caller_e164: "+16135551000",
    contact_id: null,
    contact_name: "Dana Roofer",
    phone_number_id: "bbbbbbbb-0000-4000-8000-000000000002",
    conversation_id: "cccccccc-0000-4000-8000-000000000003",
    outcome: "missed",
    forward_seconds: 0,
    started_at: "2026-07-10T15:00:00+00:00",
    // #191: resolved in the route from answered_by_user_id (null actor → null).
    answered_by_name: null,
    ...overrides,
  };
}

function callsStub(
  rows: unknown[],
  opts: { role?: string; accessRules?: unknown[]; optedOut?: string[] } = {},
): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, opts.role ?? "member"),
  );
  // #106 resolver: member-role reads number_access rules (empty = no rules).
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => opts.accessRules ?? []);
  sb.on("POST", "/rest/v1/rpc/api_list_calls", () => rows);
  sb.on("GET", "/rest/v1/opt_outs", () => (opts.optedOut ?? []).map((phone_e164) => ({ phone_e164 })));
  return sb;
}

describe("GET /v1/calls", () => {
  it("returns the page envelope with the RPC's rows", async () => {
    const sb = callsStub([callRow()]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const responseBody = await res.json();
    expect(responseBody).toEqual({
      data: [{ ...callRow(), opted_out: false }],
      next_cursor: null,
    });

    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_list_calls");
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_limit: 26, // limit + 1 sentinel row
      p_outcome: null,
      p_cursor_ts: null,
      p_cursor_id: null,
      p_contact_id: null, // #205: absent param = unfiltered, unchanged shape
    });
  });

  it("#191: resolves answered_by_name from the actor's profile (the placer/answerer)", async () => {
    const ACTOR = "dddddddd-0000-4000-8000-00000000000d";
    const sb = callsStub([
      callRow({ id: "aaaaaaaa-0000-4000-8000-000000000009", answered_by_user_id: ACTOR }),
    ]);
    // #191 attribution: the route batch-resolves the actor via a profiles lookup.
    sb.on("GET", "/rest/v1/profiles", () => [
      { user_id: ACTOR, display_name: "Sam Owner" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { answered_by_name: string | null }[] }>();
    expect(body.data[0].answered_by_name).toBe("Sam Owner");
    // The lookup was scoped to the page's actor ids.
    const lookup = sb.find("GET", "/rest/v1/profiles");
    expect(lookup).toHaveLength(1);
  });

  it("#191: answered_by_name stays null when the actor has no profile / no actor (no wasted lookup)", async () => {
    const sb = callsStub([callRow()]); // answered_by_user_id absent
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { answered_by_name: string | null }[] }>();
    expect(body.data[0].answered_by_name).toBeNull();
    // No actor ids on the page → the profiles lookup is skipped entirely.
    expect(sb.find("GET", "/rest/v1/profiles")).toHaveLength(0);
  });

  it("#722: a row with a state carries what the member may do to it; a legacy row carries none", async () => {
    const sb = callsStub([
      callRow({ state: "ended_missed" }),
      callRow({ id: "aaaaaaaa-0000-4000-8000-000000000008", state: "answered" }),
      callRow({ id: "aaaaaaaa-0000-4000-8000-000000000007", state: null }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{ data: { allowed_actions?: string[] }[] }>();
    expect(body.data[0].allowed_actions).toEqual(["call_back"]);
    expect(body.data[1].allowed_actions).toEqual(["hang_up", "transfer"]);
    expect(body.data[2].allowed_actions).toBeUndefined();
  });

  it("offers no call back to somebody who opted out, whatever the row's age (D279)", async () => {
    const sb = callsStub(
      [
        callRow({ state: "ended_missed" }),
        callRow({ id: "aaaaaaaa-0000-4000-8000-000000000008", state: null }),
        callRow({ id: "aaaaaaaa-0000-4000-8000-000000000007", state: "ended_missed", caller_e164: "+16135551001" }),
      ],
      { optedOut: ["+16135551000"] },
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", { companyId: COMPANY_ID });
    const body = await res.json<{ data: { opted_out: boolean; allowed_actions?: string[] }[] }>();
    expect(body.data.map((call) => [call.opted_out, call.allowed_actions])).toEqual([
      [true, []],
      [true, []],
      [false, ["call_back"]],
    ]);
  });

  it("offers no call back to somebody who may only look, whatever the row's age (D335)", async () => {
    const sb = callsStub([callRow({ state: "ended_missed" }), callRow({ state: null })], { role: "read_only" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", { companyId: COMPANY_ID });
    const body = await res.json<{ data: { allowed_actions?: string[] }[] }>();
    expect(body.data.map((call) => call.allowed_actions)).toEqual([[], []]);
  });

  it("passes the #106 deny list into the SQL for a restricted member", async () => {
    const sb = callsStub([], {
      accessRules: [
        { user_id: MEMBER_ID, phone_number_id: HIDDEN_NUMBER, level: "none" },
      ],
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);

    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_list_calls");
    expect(rpc.body).toMatchObject({
      p_hidden_number_ids: [HIDDEN_NUMBER],
    });
  });

  it("owner short-circuits unrestricted (null deny list, no rules read)", async () => {
    const sb = callsStub([callRow()], { role: "owner" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_list_calls");
    expect((rpc.body as { p_hidden_number_ids: unknown }).p_hidden_number_ids).toBeNull();
    expect(sb.find("POST", "/rest/v1/rpc/member_number_levels")).toHaveLength(0);
  });

  it("narrows on ?outcome= and rejects garbage values", async () => {
    const sb = callsStub([]);
    stubFetch(jwksRoute(auth), sb.route);

    const ok = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls?outcome=missed",
      { companyId: COMPANY_ID },
    );
    expect(ok.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body,
    ).toMatchObject({ p_outcome: "missed" });

    const bad = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls?outcome=ring",
      { companyId: COMPANY_ID },
    );
    expect(bad.status).toBe(422);
  });

  it("narrows on ?contact_id= (#205) and rejects a non-uuid value", async () => {
    const contactId = "dddddddd-0000-4000-8000-000000000004";
    const sb = callsStub([callRow({ contact_id: contactId })]);
    stubFetch(jwksRoute(auth), sb.route);

    const ok = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls?contact_id=${contactId}`,
      { companyId: COMPANY_ID },
    );
    expect(ok.status).toBe(200);
    const body = await ok.json<{ data: { contact_id: string }[] }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].contact_id).toBe(contactId);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body,
    ).toMatchObject({ p_contact_id: contactId });

    const bad = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls?contact_id=not-a-uuid",
      { companyId: COMPANY_ID },
    );
    expect(bad.status).toBe(422);
  });

  it("composes ?contact_id= with ?outcome= (#205): both reach the SQL", async () => {
    const contactId = "dddddddd-0000-4000-8000-000000000004";
    const sb = callsStub([]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls?contact_id=${contactId}&outcome=missed`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body,
    ).toMatchObject({ p_contact_id: contactId, p_outcome: "missed" });
  });

  it("still passes the #106 deny list alongside ?contact_id= (#205)", async () => {
    const contactId = "dddddddd-0000-4000-8000-000000000004";
    const sb = callsStub([], {
      accessRules: [
        { user_id: MEMBER_ID, phone_number_id: HIDDEN_NUMBER, level: "none" },
      ],
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls?contact_id=${contactId}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body,
    ).toMatchObject({
      p_contact_id: contactId,
      p_hidden_number_ids: [HIDDEN_NUMBER],
    });
  });

  it("keeps keyset pagination with ?contact_id= (#205): the cursor round-trips", async () => {
    const contactId = "dddddddd-0000-4000-8000-000000000004";
    const rows = [
      callRow({
        id: "aaaaaaaa-0000-4000-8000-000000000001",
        contact_id: contactId,
      }),
      callRow({
        id: "aaaaaaaa-0000-4000-8000-000000000002",
        contact_id: contactId,
        started_at: "2026-07-10T14:00:00+00:00",
      }),
    ];
    const sb = callsStub(rows);
    stubFetch(jwksRoute(auth), sb.route);

    const first = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls?contact_id=${contactId}&limit=1`,
      { companyId: COMPANY_ID },
    );
    expect(first.status).toBe(200);
    const page = await first.json<{
      data: unknown[];
      next_cursor: string | null;
    }>();
    expect(page.data).toHaveLength(1);
    expect(page.next_cursor).toEqual(expect.any(String));

    const second = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls?contact_id=${contactId}&limit=1&cursor=${encodeURIComponent(
        page.next_cursor!,
      )}`,
      { companyId: COMPANY_ID },
    );
    expect(second.status).toBe(200);
    const [, rpc] = sb.find("POST", "/rest/v1/rpc/api_list_calls");
    expect(rpc.body).toMatchObject({
      p_contact_id: contactId,
      p_cursor_ts: "2026-07-10T15:00:00+00:00",
      p_cursor_id: "aaaaaaaa-0000-4000-8000-000000000001",
    });
  });

  it("emits a next_cursor when the sentinel row overflows the page", async () => {
    const rows = [
      callRow({ id: "aaaaaaaa-0000-4000-8000-000000000001" }),
      callRow({
        id: "aaaaaaaa-0000-4000-8000-000000000002",
        started_at: "2026-07-10T14:00:00+00:00",
      }),
    ];
    const sb = callsStub(rows);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls?limit=1",
      { companyId: COMPANY_ID },
    );
    const body = await res.json<{
      data: unknown[];
      next_cursor: string | null;
    }>();
    expect(body.data).toHaveLength(1);
    expect(body.next_cursor).toEqual(expect.any(String));
  });
});

/**
 * D40 (#133) cell verification: PUT texts a code from the business number
 * (a raw Telnyx send — no messages row, never metered), verify checks it
 * attempt-capped, and only a verified cell dials.
 */
describe("POST /v1/calls/browser (D43)", () => {
  const CONVERSATION = "cccccccc-0000-4000-8000-000000000003";

  const BUSINESS_NUMBER_ID = "bbbbbbbb-0000-4000-8000-000000000002";
  const CONTACT_ID = "aaaaaaaa-0000-4000-8000-000000000009";

  function browserWorld(
    opts: {
      subscriptionStatus?: string;
      voiceSeconds?: number;
      inflight?: unknown[];
      lineBusy?: boolean;
      role?: string;
      /** Active numbers the company owns (contact/dialer number resolution). */
      numbers?: { id: string; number_e164: string }[];
      /** The stored number for a contact_id call. */
      contactPhone?: string | null;
      /** #448 api_period_forwarded_calls — the per-dial COUNT this period. */
      dials?: number;
      /**
       * #277 the seasonal pause, exactly as the companies row carries it.
       * `undefined` deliberately means "the row has no such key" (the pre-
       * migration read), which is a distinct case from `null` — see PC-5.
       */
      pausedAt?: string | null;
      /** Outbound calls and their seconds since midnight UTC. */
      today?: [number, number];
    } = {},
  ): SupabaseStub {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, opts.role ?? "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/opt_outs", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [
      {
        id: CONVERSATION,
        contact_id: CONTACT_ID,
        phone_number_id: BUSINESS_NUMBER_ID,
        contact_phone_e164: "+16135551000",
        contacts: { phone_e164: "+16135551000" },
        phone_numbers: { number_e164: "+16135550100", status: "active" },
      },
    ]);
    // Contact- and dialer-originated calls resolve the customer + the business
    // number from these two reads (the conversation path never hits them).
    sb.on("GET", "/rest/v1/contacts", () =>
      opts.contactPhone === null
        ? []
        : [{ phone_e164: opts.contactPhone ?? "+16135551000" }],
    );
    sb.on("GET", "/rest/v1/phone_numbers", () =>
      opts.numbers ?? [{ id: BUSINESS_NUMBER_ID, number_e164: "+16135550100" }],
    );
    sb.on("GET", "/rest/v1/companies", () => [
      {
        plan: "starter",
        current_period_start: "2026-07-01T00:00:00Z",
        overage_cap_multiplier: "3.00",
        subscription_status: opts.subscriptionStatus ?? "active",
        // Absent unless the test asks for it: the pre-#277 row shape, which is
        // what every other test in this describe is written against.
        ...("pausedAt" in opts ? { paused_at: opts.pausedAt } : {}),
      },
    ]);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_period_forward_seconds",
      () => opts.voiceSeconds ?? 0,
    );
    sb.on(
      "POST",
      "/rest/v1/rpc/api_period_forwarded_calls",
      () => opts.dials ?? 0,
    );
    sb.on("GET", "/rest/v1/calls", () => opts.inflight ?? []);
    const [calls, seconds] = opts.today ?? [0, 0];
    sb.on("POST", "/rest/v1/rpc/api_outbound_calls_since", () => [
      { company_calls: calls, company_seconds: seconds, all_calls: calls, all_seconds: seconds },
    ]);
    if (opts.today) sb.on("POST", "/rest/v1/usage_alerts", () => [{ company_id: COMPANY_ID }]);
    // D43: the endpoint atomically claims the line + mints the single-use
    // authorization via api_claim_outbound_line (true = claimed, false = busy).
    sb.on(
      "POST",
      "/rest/v1/rpc/api_claim_outbound_line",
      () => !(opts.lineBusy ?? false),
    );
    return sb;
  }

  /** #213: the server now dials the customer (POST https://api.telnyx.com/v2/calls)
   *  on the success path — every test that gets past the gates + line claim must
   *  stub it or the unstubbed fetch throws (→ 500). */
  function telnyxDialStub(): Stub {
    return stubRoute(
      (url, request) =>
        request.method === "POST" &&
        url.href === "https://api.telnyx.com/v2/calls",
      () => ({ data: { call_control_id: "oc-leg-ccid" } }),
    );
  }

  it.each([
    { conversation_id: CONVERSATION },
    { contact_id: CONTACT_ID },
    { to: "+16135551000" },
  ])("refuses an opted-out destination before reserving the line for %j", async (body) => {
    const sb = browserWorld();
    const optOut = stubRoute(restMatch(env, "GET", "opt_outs"), () => [{ id: "opt-out" }]);
    const dial = telnyxDialStub();
    stubFetch(jwksRoute(auth), optOut.route, sb.route, dial.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body,
    });

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "recipient_opted_out" } });
    expect(optOut.calls[0]?.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(optOut.calls[0]?.url.searchParams.get("phone_e164")).toBe("eq.+16135551000");
    expect(optOut.calls[0]?.url.searchParams.get("revoked_at")).toBe("is.null");
    expect(sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line")).toHaveLength(0);
    expect(dial.calls).toHaveLength(0);
  });

  it("#213: authorizes, mints a single-use auth, AND server-dials the customer as the oc leg (X-Loonext-Session=S)", async () => {
    const sb = browserWorld();
    const dial = telnyxDialStub();
    stubFetch(jwksRoute(auth), sb.route, dial.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls/browser",
      { companyId: COMPANY_ID, method: "POST", body: { conversation_id: CONVERSATION } },
    );
    expect(res.status).toBe(200);
    const bodyOut = await res.json<{
      from: string;
      to: string;
      client_state: string;
      call_session_id: string | null;
    }>();
    expect(bodyOut.from).toBe("+16135550100");
    expect(bodyOut.to).toBe("+16135551000");
    // #211: the tag is the 4-part base64("oc_customer|<customer>|<nonce>|<S>").
    // S (part-4) is the ONE id the DO, the calls-row PK, and the client all key
    // on — echoed back as call_session_id.
    const decoded = atob(bodyOut.client_state).split("|");
    expect(decoded).toHaveLength(4);
    expect(decoded[0]).toBe("oc_customer");
    expect(decoded[1]).toBe("+16135551000");
    expect(Boolean(decoded[2])).toBe(true); // a nonce is present
    expect(Boolean(bodyOut.call_session_id)).toBe(true);
    expect(decoded[3]).toBe(bodyOut.call_session_id); // part-4 == S
    // The atomic line-claim RPC was called with that exact nonce + caller ID.
    const claim = sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line");
    expect(claim).toHaveLength(1);
    expect(claim[0].body).toMatchObject({
      p_nonce: decoded[2],
      p_from: "+16135550100",
      p_customer: "+16135551000",
      p_call_session_id: bodyOut.call_session_id,
    });
    expect(Boolean((claim[0].body as { p_user_id?: string }).p_user_id)).toBe(true);
    // #213: the SERVER dials the customer as a real Call-Control leg — the exact
    // oc tag + X-Loonext-Session=S so the leg's webhook flows to the DO keyed on S
    // and stamps customer_call_control_id = THIS controllable customer leg.
    expect(dial.calls).toHaveLength(1);
    const dialBody = dial.calls[0].body as {
      to: string;
      from: string;
      client_state: string;
      custom_headers: { name: string; value: string }[];
    };
    expect(dialBody.to).toBe("+16135551000");
    expect(dialBody.from).toBe("+16135550100");
    expect(dialBody.client_state).toBe(bodyOut.client_state);
    expect(dialBody.custom_headers).toContainEqual({
      name: "X-Loonext-Session",
      value: bodyOut.call_session_id,
    });
  });

  it("402s a non-active subscription", async () => {
    const sb = browserWorld({ subscriptionStatus: "canceled" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls/browser",
      { companyId: COMPANY_ID, method: "POST", body: { conversation_id: CONVERSATION } },
    );
    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "subscription_inactive" },
    });
  });

  it("402s at the voice spending cap — never authorizes", async () => {
    const sb = browserWorld({ voiceSeconds: 7500 * 60 }); // 2,500 × 3
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls/browser",
      { companyId: COMPANY_ID, method: "POST", body: { conversation_id: CONVERSATION } },
    );
    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "usage_cap_reached" },
    });
  });

  it("#448: 402s at the dial-count ceiling, which the minute cap cannot see", async () => {
    // The exposure the SECONDS cap misses: zero minutes used, 1,500 dials
    // placed (starter at 3x → 900 alert, 4,500 stop... at 1x it is 1,500).
    // voiceSeconds 0 means the minute gate passes cleanly, so this asserts the
    // dial gate and nothing else.
    const sb = browserWorld({ voiceSeconds: 0, dials: 4500 });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "usage_cap_reached" },
    });
  });

  it("refuses the call that would pass today's budget, before the line is held", async () => {
    // Starter: 800 cents a day. 64 two-minute calls cost 793.6, one more dial 10.
    const sb = browserWorld({ today: [64, 64 * 120] });
    const dial = telnyxDialStub();
    stubFetch(jwksRoute(auth), sb.route, dial.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "usage_cap_reached", message_key: "apiRefusals.dailyCallLimit" },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line")).toHaveLength(0);
    expect(dial.calls).toHaveLength(0);
  });

  it("limits how fast a workspace can start calls", async () => {
    const sb = browserWorld();
    const dial = telnyxDialStub();
    stubFetch(jwksRoute(auth), sb.route, dial.route);
    const limit = vi.fn(async (_options: { key: string }) => ({ success: false }));

    const res = await apiRequest(
      app,
      { ...env, CALL_RATE_LIMITER: { limit } },
      await auth.token(),
      "/v1/calls/browser",
      { companyId: COMPANY_ID, method: "POST", body: { conversation_id: CONVERSATION } },
    );
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: `call-out:${COMPANY_ID}` });
    expect(dial.calls).toHaveLength(0);
  });

  it("#448: a normal outbound day is nowhere near the dial ceiling", async () => {
    // 200 calls in a period must not be refused — the ceiling exists to catch
    // a loop, and refusing a real customer's call is the worse failure (#401).
    // Asserted on the GATE rather than a 200: what matters here is that this
    // request is not the one turned away for volume.
    const sb = browserWorld({ voiceSeconds: 0, dials: 200 });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).not.toBe(402);
  });

  it("402s when live in-flight calls' reserved minutes push a near-cap tenant over (#144)", async () => {
    // Terminated usage alone is 60s UNDER the cap (2,500 × 3 = 450,000s), so
    // the old boundary check would authorize. Two already-live outbound calls
    // reserve 2 × 120s = 240s, projecting past the cap → refuse the fan-out.
    const sb = browserWorld({
      voiceSeconds: 7500 * 60 - 60,
      inflight: [{ id: "live-1" }, { id: "live-2" }],
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "usage_cap_reached" },
    });
    // The atomic line claim is never reached — the cap refuses first.
    expect(sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line")).toHaveLength(
      0,
    );
  });

  it("authorizes a near-cap tenant with NO live calls — the reserve only bites on concurrency (#144)", async () => {
    // Same 60s-under-cap usage, but no in-flight calls → reserve 0 → allowed.
    const sb = browserWorld({ voiceSeconds: 7500 * 60 - 60, inflight: [] });
    stubFetch(jwksRoute(auth), sb.route, telnyxDialStub().route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(200);
  });

  it("409s while ANY call on this NUMBER is in flight (line model — the atomic claim returns busy)", async () => {
    const sb = browserWorld({ lineBusy: true });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/calls/browser",
      { companyId: COMPANY_ID, method: "POST", body: { conversation_id: CONVERSATION } },
    );
    expect(res.status).toBe(409);
    const responseBody = await res.json();
    expect(responseBody).toMatchObject({
      error: { message: expect.stringContaining("on another call") },
    });
  });

  it("calls a CONTACT with no thread yet (contact_id) — resolves the sole active number", async () => {
    const sb = browserWorld({ contactPhone: "+16475551234" });
    stubFetch(jwksRoute(auth), sb.route, telnyxDialStub().route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { contact_id: CONTACT_ID },
    });
    expect(res.status).toBe(200);
    const out = await res.json<{ from: string; to: string }>();
    expect(out.from).toBe("+16135550100"); // the company's sole active number
    expect(out.to).toBe("+16475551234"); // the contact's stored number
    const claim = sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line");
    expect(claim[0].body).toMatchObject({
      p_phone_number_id: BUSINESS_NUMBER_ID,
      p_from: "+16135550100",
      p_customer: "+16475551234",
    });
  });

  it("DIALS a raw number (dialer) — normalizes it and resolves the sole active number", async () => {
    const sb = browserWorld();
    stubFetch(jwksRoute(auth), sb.route, telnyxDialStub().route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { to: "(418) 655-3839" }, // human-typed → normalized to +1418…
    });
    expect(res.status).toBe(200);
    const out = await res.json<{ from: string; to: string }>();
    expect(out.from).toBe("+16135550100");
    expect(out.to).toBe("+14186553839");
  });

  it.each(["123", "+18765550123", "+442079460958"])("422s an uncallable dialer number %s", async (to) => {
    const sb = browserWorld();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { to },
    });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "validation_failed", message_key: "apiRefusals.outboundDestination" },
    });
  });

  it("asks which number to call from when the company owns several (no phone_number_id)", async () => {
    const sb = browserWorld({
      numbers: [
        { id: BUSINESS_NUMBER_ID, number_e164: "+16135550100" },
        { id: "bbbbbbbb-0000-4000-8000-000000000003", number_e164: "+14165550200" },
      ],
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { to: "+14186553839" },
    });
    expect(res.status).toBe(422);
    const responseBody = await res.json();
    expect(responseBody).toMatchObject({
      error: { message: expect.stringContaining("which of your numbers") },
    });
  });

  it("#213: a 4xx customer-dial refusal RELEASES the line reservation (no wedged 'on another call')", async () => {
    const sb = browserWorld();
    sb.on("DELETE", "/rest/v1/outbound_call_authorizations", () => []);
    const dial = stubRoute(
      (url, request) =>
        request.method === "POST" && url.href === "https://api.telnyx.com/v2/calls",
      () => Response.json({ errors: [{ code: "10015" }] }, { status: 422 }),
    );
    stubFetch(jwksRoute(auth), sb.route, dial.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(500); // no SPEC §7 code for a carrier fault → framework 500
    // The reservation was released so a retry isn't blocked as "on another call".
    expect(sb.find("DELETE", "/rest/v1/outbound_call_authorizations")).toHaveLength(1);
  });

  it("#213: a 5xx customer-dial fault does NOT release the line (a leg may exist; the webhook path self-heals)", async () => {
    const sb = browserWorld();
    sb.on("DELETE", "/rest/v1/outbound_call_authorizations", () => []);
    const dial = stubRoute(
      (url, request) =>
        request.method === "POST" && url.href === "https://api.telnyx.com/v2/calls",
      () => new Response("upstream", { status: 502 }),
    );
    stubFetch(jwksRoute(auth), sb.route, dial.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: { conversation_id: CONVERSATION },
    });
    expect(res.status).toBe(500);
    // NOT released — the 10-min authorization sweeper is the backstop if no leg formed.
    expect(sb.find("DELETE", "/rest/v1/outbound_call_authorizations")).toHaveLength(0);
  });

  it("presents the chosen phone_number_id when the company owns several", async () => {
    const sb = browserWorld({
      numbers: [
        { id: BUSINESS_NUMBER_ID, number_e164: "+16135550100" },
        { id: "bbbbbbbb-0000-4000-8000-000000000003", number_e164: "+14165550200" },
      ],
    });
    stubFetch(jwksRoute(auth), sb.route, telnyxDialStub().route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
      companyId: COMPANY_ID,
      method: "POST",
      body: {
        to: "+14186553839",
        phone_number_id: "bbbbbbbb-0000-4000-8000-000000000003",
      },
    });
    expect(res.status).toBe(200);
    const out = await res.json<{ from: string }>();
    expect(out.from).toBe("+14165550200"); // the chosen number
  });

  /**
   * #277 — the pause, on the most expensive door in the product.
   *
   * A pause is a licensed-PRICE swap, so `subscription_status` is genuinely
   * 'active' and `plan` is genuinely populated: every gate this route had
   * before #277 passes for a paused workspace. Dialling costs ~10c per dial
   * command whatever happens next, plus ~1.2c a minute on BOTH legs, against a
   * holding fee of a few dollars a month — so this is the largest spend a
   * workspace that has stopped paying could still reach.
   *
   * This block exists because the gate was written with no assertion anywhere
   * in the suite: replacing its condition with `if (false)` left all 3,640
   * tests green. PC-4 and PC-5 are the two that make the rest real — one
   * proves a refusal is not the fixture refusing for some other reason, the
   * other proves the route still ASKS the database for the column, which is
   * the way this gate dies silently rather than loudly.
   */
  describe("#277 a paused workspace does not dial", () => {
    const PAUSED_AT = "2026-08-01T09:00:00+00:00";

    it("PC-1: 402s workspace_paused BEFORE the line claim and before Telnyx", async () => {
      const sb = browserWorld({ pausedAt: PAUSED_AT });
      const dial = telnyxDialStub();
      stubFetch(jwksRoute(auth), sb.route, dial.route);

      const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      expect(res.status).toBe(402);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "workspace_paused" },
      });
      // The two things that cost money or wedge a line, both untouched: no
      // nonce minted (so no sweeper-freed reservation), no dial command.
      expect(sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line")).toHaveLength(0);
      expect(dial.calls).toHaveLength(0);
    });

    it("PC-2: the refusal never borrows the suspension code or its accusation", async () => {
      // Same rule as the send gate's PG-3. A crew that chose a cheaper winter
      // must not be told their account is under review, and the sentence has
      // to say what is being HELD — that is the thing the holding fee buys.
      const sb = browserWorld({ pausedAt: PAUSED_AT });
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      const body = await res.json<{ error: { code: string; message: string } }>();
      expect(body.error.code).not.toBe("subscription_inactive");
      expect(body.error.code).not.toBe("sending_suspended");
      const message = body.error.message.toLowerCase();
      for (const accusation of ["review", "suspend", "abuse", "violat"]) {
        expect(message).not.toContain(accusation);
      }
      expect(message).toContain("number");
      expect(message).toContain("resume");
    });

    it("PC-3: a cancellation outranks the pause", async () => {
      // A workspace that paused and then cancelled has both facts true. The
      // cancellation is the one with a 30-day clock on their phone number
      // attached, so it is the one they hear about.
      const sb = browserWorld({ pausedAt: PAUSED_AT, subscriptionStatus: "canceled" });
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      expect(res.status).toBe(402);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "subscription_inactive" },
      });
    });

    it("PC-4: the identical world with the pause LIFTED dials — so PC-1 is the gate", async () => {
      // PROVE THE GUARD BY BREAKING IT. Every field is the one PC-1 used
      // except paused_at, so a green PC-1 cannot be some other gate refusing.
      const sb = browserWorld({ pausedAt: null });
      const dial = telnyxDialStub();
      stubFetch(jwksRoute(auth), sb.route, dial.route);

      const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      expect(res.status).toBe(200);
      expect(dial.calls).toHaveLength(1);
      expect(sb.find("POST", "/rest/v1/rpc/api_claim_outbound_line")).toHaveLength(1);
    });

    it("PC-5: the route ASKS for paused_at, and an absent column is not a pause", async () => {
      // How this gate dies without a single test going red: someone edits the
      // companies select and drops the column. Every row then reads undefined,
      // the `?? null` coalesce says "not paused", and a paused crew dials all
      // winter. The stub answers whatever it likes regardless of the select,
      // so only this assertion can see it.
      const sb = browserWorld({ pausedAt: PAUSED_AT });
      stubFetch(jwksRoute(auth), sb.route);
      await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      const [read] = sb.find("GET", "/rest/v1/companies");
      expect(read.url.searchParams.get("select")).toContain("paused_at");

      // And the other half of the coalesce: a row with no such key is "not
      // paused", never an accidental refusal of a paying crew's call.
      const noColumn = browserWorld(); // no `paused_at` key at all
      const dial = telnyxDialStub();
      stubFetch(jwksRoute(auth), noColumn.route, dial.route);
      const res = await apiRequest(app, env, await auth.token(), "/v1/calls/browser", {
        companyId: COMPANY_ID,
        method: "POST",
        body: { conversation_id: CONVERSATION },
      });
      expect(res.status).toBe(200);
    });
  });
});

/**
 * #261: the egress claim is per OBJECT now, so the claim body carries a list
 * rather than one bucket + byte count. These read the same facts back out.
 */
function claimedBytes(body: unknown): number {
  const objects = (body as { p_objects?: { bytes: number }[] }).p_objects ?? [];
  return objects.reduce((sum, object) => sum + object.bytes, 0);
}

function claimedBuckets(body: unknown): string {
  const objects = (body as { p_objects?: { bucket: string }[] }).p_objects ?? [];
  return [...new Set(objects.map((object) => object.bucket))].join(",");
}

describe("GET /v1/calls/:sessionId (#336 — a call has an address)", () => {
  const SESSION = "85011718-87f2-11f1-b490-02420aef29a0";
  const CALL_NUMBER_ID = "bbbbbbbb-0000-4000-8000-000000000002";

  function detailStub(opts: { hidden?: boolean; returned?: boolean; optedOut?: boolean; row?: Record<string, unknown> } = {}) {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    // #106: a rule hiding this number from this member.
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () =>
      opts.hidden
        ? [
            // Named for somebody else, so the caller resolves to hidden.
            { phone_number_id: CALL_NUMBER_ID, level: "none" },
          ]
        : [],
    );
    sb.on("GET", "/rest/v1/phone_numbers", () => [{ id: CALL_NUMBER_ID }]);
    sb.on("GET", "/rest/v1/calls", () => [
      {
        id: "cccccccc-0000-4000-8000-000000000009",
        call_session_id: SESSION,
        caller_e164: "+16135551234",
        contact_id: null,
        caller_name: "MARIA ALVAREZ",
        phone_number_id: CALL_NUMBER_ID,
        conversation_id: null,
        outcome: "voicemail",
        forward_seconds: 0,
        screening_result: null,
        stir_attestation: "A",
        voicemail_seconds: 12,
        voicemail_transcript: "Leaking tap upstairs.",
        voicemail_transcript_attempted_at: null,
        voicemail_path: `${COMPANY_ID}/${SESSION}.mp3`,
        answered_by_user_id: null,
        state: "ended_voicemail",
        answered_at: null,
        started_at: "2026-07-29T10:00:00.000Z",
        ended_at: "2026-07-29T10:00:40.000Z",
        direction: "inbound",
        contacts: null,
        ...opts.row,
      },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_call_returned", () => opts.returned ?? false);
    sb.on("GET", "/rest/v1/opt_outs", () => (opts.optedOut ? [{ phone_e164: "+16135551234" }] : []));
    sb.on("GET", "/rest/v1/profiles", () => []);
    return sb;
  }

  it("returns the full detail for a readable call", async () => {
    const sb = detailStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    expect(body.call_session_id).toBe(SESSION);
    expect(body.voicemail_transcript).toBe("Leaking tap upstairs.");
    expect(body.outcome).toBe("voicemail");
    expect(body.returned).toBe(false);
  });

  it("says when somebody has got back to them since (D262)", async () => {
    const sb = detailStub({ returned: true });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/calls/${SESSION}`, {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({ returned: true });
    const [asked] = sb.find("POST", "/rest/v1/rpc/api_call_returned");
    expect(asked.body).toEqual({ p_call_id: "cccccccc-0000-4000-8000-000000000009" });
  });

  it("says when they opted out, and then offers no call back (D279)", async () => {
    const sb = detailStub({ optedOut: true, row: { state: "ended_missed" } });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/calls/${SESSION}`, { companyId: COMPANY_ID });
    await expect(res.json()).resolves.toMatchObject({ opted_out: true, allowed_actions: [] });
  });

  it.each([
    ["marks a new voicemail heard once its words are read", { voicemail_heard_at: null }, false, 1],
    ["leaves one somebody heard before", { voicemail_heard_at: "2026-07-29T11:00:00.000Z" }, true, 0],
    ["leaves one with no words to read", { voicemail_heard_at: null, voicemail_transcript: null }, false, 0],
  ])("%s (D279)", async (_, row, heard, marks) => {
    const sb = detailStub({ row });
    sb.on("PATCH", "/rest/v1/calls", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), `/v1/calls/${SESSION}`, {
      companyId: COMPANY_ID,
    });
    const body = await res.json<Record<string, unknown>>();
    expect(body.voicemail_heard).toBe(heard);
    expect(body.voicemail_heard_at).toBeUndefined();
    const written = sb.find("PATCH", "/rest/v1/calls");
    expect(written).toHaveLength(marks);
    for (const { url } of written) {
      // The first time counts, also for two people opening it at once.
      expect(url.searchParams.get("voicemail_heard_at")).toBe("is.null");
      expect(url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    }
  });

  it("says whether there is audio WITHOUT leaking the storage key", async () => {
    // The path is a storage key; the signed URL is minted on demand by the
    // voicemail endpoint. A client only needs to know there is something to
    // play, and shipping the key would hand out a durable reference.
    const sb = detailStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}`,
      { companyId: COMPANY_ID },
    );
    const body = await res.json<Record<string, unknown>>();
    expect(body.has_voicemail).toBe(true);
    expect(body.voicemail_path).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(".mp3");
  });

  it("404s a call on a number this member cannot read", async () => {
    // A permalink is the classic place a deny-list gets missed, because the
    // guard is usually written on the LIST query. 404 rather than 403: the
    // detail route must not confirm the call exists.
    const sb = detailStub({ hidden: true });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });

  it("404s an unknown session", async () => {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("GET", "/rest/v1/calls", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });

  it("reports an absent transcript honestly rather than as an empty one", async () => {
    // The transcript pipeline is best-effort by design, so "no words" is a
    // normal state, not an exceptional one. The client needs to tell "we
    // tried and there was nothing" from "we never tried".
    const sb = detailStub({
      row: {
        voicemail_transcript: null,
        voicemail_transcript_attempted_at: "2026-07-29T10:01:00.000Z",
      },
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}`,
      { companyId: COMPANY_ID },
    );
    const body = await res.json<Record<string, unknown>>();
    expect(body.voicemail_transcript).toBeNull();
    expect(body.voicemail_transcript_attempted_at).toBe("2026-07-29T10:01:00.000Z");
    expect(body.has_voicemail).toBe(true);
  });
});

describe("GET /v1/calls/:sessionId/voicemail", () => {
  const SESSION = "85011718-87f2-11f1-b490-02420aef29a0";
  const PATH = `${COMPANY_ID}/${SESSION}.mp3`;

  function voicemailStub(
    opts: {
      allowed?: boolean;
      transcript?: string | null;
      attemptedAt?: string | null;
      transcribe?: boolean;
      heardAt?: string | null;
    } = {},
  ): SupabaseStub {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("PATCH", "/rest/v1/calls", () => []);
    sb.on("GET", "/rest/v1/calls", () => [
      {
        id: "cccccccc-0000-4000-8000-000000000009",
        voicemail_heard_at: opts.heardAt === undefined ? "2026-07-24T10:00:00.000Z" : opts.heardAt,
        phone_number_id: "bbbbbbbb-0000-4000-8000-000000000002",
        voicemail_path: PATH,
        voicemail_seconds: 12,
        voicemail_transcript:
          opts.transcript === undefined ? "Leaking tap upstairs." : opts.transcript,
        voicemail_transcript_attempted_at: opts.attemptedAt ?? null,
      },
    ]);
    sb.on("GET", "/rest/v1/companies", () => [
      { plan: "starter", current_period_start: "2026-07-01T00:00:00.000Z" },
    ]);
    // Read before the egress claim, to decide whether a second copy of the
    // recording will be pulled for transcription.
    sb.on("GET", "/rest/v1/company_ai_settings", () => [
      {
        enrich_task_address: true,
        enrich_task_due: true,
        suggest_replies: true,
        business_description: null,
        transcribe_voicemail: opts.transcribe ?? true,
      },
    ]);
    sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", (call) => ({
      allowed: opts.allowed ?? true,
      used_bytes: 1024,
      claimed_bytes: (opts.allowed ?? true) ? claimedBytes(call.body) : 0,
    }));
    return sb;
  }

  const { origin } = new URL(env.SUPABASE_URL);

  function listRoute(): Stub {
    return stubRoute(
      (url, request) =>
        request.method === "POST" &&
        url.origin === origin &&
        url.pathname.startsWith("/storage/v1/object/list/voicemails"),
      () => [{ name: `${SESSION}.mp3`, metadata: { size: 26_374 } }],
    );
  }

  function signRoute(): Stub {
    return stubRoute(
      (url, request) =>
        request.method === "POST" &&
        url.origin === origin &&
        url.pathname.startsWith("/storage/v1/object/sign/voicemails/"),
      () => ({ signedURL: `/object/sign/voicemails/${PATH}?token=t` }),
    );
  }

  function storageRoutes(): Stub[] {
    return [listRoute(), signRoute()];
  }

  async function play(sb: SupabaseStub, extra: Stub[]) {
    // Storage routes first: the broad Supabase stub matches on origin and
    // would otherwise swallow the /storage/v1 calls.
    stubFetch(jwksRoute(auth), ...extra.map((stub) => stub.route), sb.route);
    return apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/calls/${SESSION}/voicemail`,
      { companyId: COMPANY_ID },
    );
  }

  it("claims the recording's real size against the egress allowance", async () => {
    const sb = voicemailStub();
    const res = await play(sb, storageRoutes());

    expect(res.status).toBe(200);
    const claims = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    expect(claims).toHaveLength(1);
    // Measured from the object, not estimated from its duration.
    expect(claimedBytes(claims[0].body)).toBe(26_374);
    expect(claimedBuckets(claims[0].body)).toBe("voicemails");
  });

  it("refuses to sign once the period allowance is used up", async () => {
    const res = await play(voicemailStub({ allowed: false }), storageRoutes());
    expect(res.status).toBe(402);
  });

  it("marks a new voicemail heard when it is played, and only then (D279)", async () => {
    const played = voicemailStub({ heardAt: null });
    expect((await play(played, storageRoutes())).status).toBe(200);
    expect(played.find("PATCH", "/rest/v1/calls").map(({ body }) => Object.keys(body as object))).toEqual([
      ["voicemail_heard_at"],
    ]);

    const refused = voicemailStub({ heardAt: null, allowed: false });
    await play(refused, storageRoutes());
    expect(refused.find("PATCH", "/rest/v1/calls")).toHaveLength(0);

    const again = voicemailStub();
    await play(again, storageRoutes());
    expect(again.find("PATCH", "/rest/v1/calls")).toHaveLength(0);
  });

  it("still plays a recording whose size cannot be measured", async () => {
    // An unmeasurable object claims zero rather than withholding a message a
    // customer left.
    const sb = voicemailStub();
    const res = await play(sb, [
      stubRoute(
        (url, request) =>
          request.method === "POST" &&
          url.origin === origin &&
          url.pathname.startsWith("/storage/v1/object/list/voicemails"),
        () => new Response("nope", { status: 500 }),
      ),
      signRoute(),
    ]);

    expect(res.status).toBe(200);
    const claims = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    expect(claimedBytes(claims[0].body)).toBe(0);
  });

  it("does not buy a transcript twice for a recording that had nothing in it", async () => {
    // A hang-up after the beep transcribes to nothing, so no words are stored
    // and the column stays null. The clients mint a fresh URL on every tap and
    // never cache, so keying the backfill on the transcript alone meant every
    // replay downloaded the audio again and spent another monthly unit.
    const sb = voicemailStub({
      transcript: null,
      attemptedAt: "2026-07-24T10:00:00.000Z",
    });
    const res = await play(sb, [listRoute(), signRoute()]);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ transcript: null });
    // Nothing was written, which is what proves the model was never called.
    expect(sb.find("PATCH", "/rest/v1/calls")).toHaveLength(0);
  });

  it("claims both copies when the words still have to be written down", async () => {
    // Writing the words down pulls its own copy from storage, so an open that
    // backfills moves the file twice. The meter has to see both.
    const sb = voicemailStub({ transcript: null });
    const res = await play(sb, [listRoute(), signRoute()]);

    expect(res.status).toBe(200);
    const [claim] = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    expect(claimedBytes(claim.body)).toBe(26_374 * 2);
  });

  it("pays for one copy when transcription is turned off", async () => {
    // The opt-in used to be checked only after the file had been fetched, so a
    // company that had declined transcription still paid for the download.
    const sb = voicemailStub({ transcript: null, transcribe: false });
    const res = await play(sb, [listRoute(), signRoute()]);

    expect(res.status).toBe(200);
    const [claim] = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    expect(claimedBytes(claim.body)).toBe(26_374);
    await expect(res.json()).resolves.toMatchObject({ transcript: null });
  });

  it("does not mark a recording tried when nothing was ever spent on it", async () => {
    // Over the monthly cap, or a ledger the gate could not read and so treated
    // as over cap, says nothing about this recording. Recording it as an
    // attempt would strand it permanently, unreadable even after the cap
    // resets, over a moment's trouble that cost nothing.
    const sb = voicemailStub({ transcript: null });
    sb.on("POST", "/rest/v1/rpc/ai_usage_reserve", () => ({
      count: 501,
      over_cap: true,
      reached_cap: false,
    }));
    const res = await play(sb, [listRoute(), signRoute()]);

    expect(res.status).toBe(200);
    expect(sb.find("PATCH", "/rest/v1/calls")).toHaveLength(0);
  });
});

describe("#725 calls by reason", () => {
  it("composes the selected phone line and Lou activity with the outcome", async () => {
    const lineId = "985bb816-1de2-440b-b0ae-66e37a54507d";
    const sb = callsStub([]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app, env, await auth.token(),
      `/v1/calls?outcome=voicemail&phone_number_id=${lineId}&lou_activity=1`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body).toMatchObject({
      p_outcome: "voicemail",
      p_phone_number_id: lineId,
      p_lou_activity: true,
    });
  });

  it("passes one reason to the list, and refuses one it does not know", async () => {
    const sb = callsStub([]);
    stubFetch(jwksRoute(auth), sb.route);
    const ok = await apiRequest(app, env, await auth.token(), "/v1/calls?reason=after_hours", {
      companyId: COMPANY_ID,
    });
    expect(ok.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_list_calls")[0].body).toMatchObject({
      p_reason: "after_hours",
    });
    const bad = await apiRequest(app, env, await auth.token(), "/v1/calls?reason=nope", {
      companyId: COMPANY_ID,
    });
    expect(bad.status).toBe(422);
  });

  it("counts each reason once per call over the last 30 days", async () => {
    const sb = callsStub([], { role: "owner" });
    sb.on("POST", "/rest/v1/rpc/api_call_effect_counts", () => ({
      after_hours: 1200,
      left_voicemail: 500,
      nobody_reachable: 1,
    }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/effects", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      days: 30,
      counts: {
        after_hours: 1200,
        left_voicemail: 500,
        nobody_reachable: 1,
      },
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_call_effect_counts")[0].body)
      .toMatchObject({ p_company: COMPANY_ID, p_since: expect.any(String) });
  });

  it("is a settings read, so a member is refused", async () => {
    const sb = callsStub([]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/calls/effects", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(403);
  });
});
