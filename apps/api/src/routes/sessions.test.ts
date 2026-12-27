/**
 * #236 — the signed-in-devices surface. Real product code over the stubbed
 * network edge (D13): the self list and its `current` marker, the two ways to
 * sign a device out, the workspace view's role gate and its narrower shape,
 * and the two refusals that keep the feature from being a foot-gun (signing
 * out the browser you are holding; an admin signing out the owner).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { sessionsRoutes } from "./sessions";
import { EMAIL_URL, sentEmail } from "../test/email-support";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const OTHER_MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b60";
const OTHER_USER_ID = "5b4a3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c10";
const OTHER_SESSION = "9f8e7d6c-5b4a-4392-8172-6051403f2e1d";

let auth: TestAuth;
const app = buildTestApp(sessionsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sessionRow(overrides: Record<string, unknown> = {}) {
  return {
    session_id: OTHER_SESSION,
    user_id: auth.subject,
    client: "android",
    user_agent: "okhttp/4.12.0",
    ip_country: "CA",
    ip_region: "Ontario",
    ip_city: "Toronto",
    first_seen_at: "2026-07-01T09:00:00+00:00",
    last_seen_at: "2026-07-28T18:22:00+00:00",
    signed_in_at: "2026-07-01T08:59:00+00:00",
    ...overrides,
  };
}

function mailbox() {
  const sent: { to: string[]; subject: string }[] = [];
  const route: FetchRoute = async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    sent.push(await sentEmail(request));
    return Response.json({ MessageId: "email_1" });
  };
  return { sent, route };
}

function stub(rows: unknown[], role = "member"): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, role),
  );
  sb.on("POST", "/rest/v1/rpc/api_list_user_sessions", () => rows);
  return sb;
}

describe("GET /v1/sessions — your own devices", () => {
  it("lists them newest-active-first, with a location and no raw IP", async () => {
    const sb = stub([sessionRow()]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/sessions", {
      companyId: null, // bearer-only: sessions belong to the person
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: OTHER_SESSION,
          client: "android",
          user_agent: "okhttp/4.12.0",
          location: "Toronto, Ontario, CA",
          signed_in_at: "2026-07-01T08:59:00+00:00",
          last_active_at: "2026-07-28T18:22:00+00:00",
          // The token this test presents carries a different session id, so
          // the Android phone is somebody else's device, not this browser.
          current: false,
        },
      ],
      next_cursor: null,
    });

    // Scoped to the caller's own sub — a person cannot ask for anyone else's.
    const [call] = sb.find("POST", "/rest/v1/rpc/api_list_user_sessions");
    expect(call.body).toEqual({ p_user_ids: [auth.subject] });
  });

  it("marks the session the request itself is on", async () => {
    const token = await auth.token();
    const {sessionId} = auth;
    const sb = stub([sessionRow({ session_id: sessionId, client: "web" })]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, token, "/v1/sessions", {
      companyId: null,
    });
    const body = await res.json<{ data: { current: boolean }[] }>();
    expect(body.data[0].current).toBe(true);
  });

  it("reports no location rather than a partial one when geo is unknown", async () => {
    const sb = stub([
      sessionRow({ ip_country: null, ip_region: null, ip_city: null }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/sessions", {
      companyId: null,
    });
    const body = await res.json<{ data: { location: null }[] }>();
    expect(body.data[0].location).toBeNull();
  });
});

describe("before the second sign-in step", () => {
  const halfway = () => {
    const sb = stub([sessionRow()]);
    sb.on("POST", "/rest/v1/rpc/user_has_verified_mfa", () => true);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({ sessions: 1, devices: 0 }));
    stubFetch(jwksRoute(auth), sb.route);
    return sb;
  };

  it("does not list devices", async () => {
    const sb = halfway();
    const res = await apiRequest(app, env, await auth.token(), "/v1/sessions", { companyId: null });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "mfa_challenge_required" } });
    expect(sb.find("POST", "/rest/v1/rpc/api_list_user_sessions")).toHaveLength(0);
  });

  it.each([{ others: true }, { session_id: OTHER_SESSION }])(
    "does not sign other devices out: %o",
    async (body) => {
      const sb = halfway();
      const res = await apiRequest(app, env, await auth.token(), "/v1/sessions/revoke", {
        method: "POST",
        companyId: null,
        body,
      });
      expect(res.status).toBe(403);
      expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
    },
  );

  it("still signs this device out", async () => {
    halfway();
    const res = await apiRequest(app, env, await auth.token(), "/v1/sessions/revoke", {
      method: "POST",
      companyId: null,
      body: { self: true },
    });
    expect(res.status).toBe(200);
  });
});

describe("#573 signing out stops the softphone", () => {
  it("deletes the Telnyx credential the revocation orphaned", async () => {
    // The gap: the session, the push token and the refresh tokens all went, and
    // the telephony credential did not. It has no expiry, and the login token
    // minted from it stays valid — so a handset that had already registered kept
    // ringing and could answer a customer as the business after being signed out.
    // Deleting the row is not enough; the credential has to die AT Telnyx.
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 1,
      devices: 1,
      voice_credentials: ["cred-abc", "cred-def"],
    }));
    const deleted: string[] = [];
    // A FetchRoute is a function `(url, request) => Response | undefined`, not an
    // object. Getting that wrong is invisible here: the throw lands in revoke()'s
    // best-effort catch and the count stays 0, which reads as "the code did not
    // call Telnyx" rather than "the stub was the wrong shape".
    stubFetch(jwksRoute(auth), sb.route, (url, request) => {
      if (!url.pathname.startsWith("/v2/telephony_credentials/")) return undefined;
      if (request.method === "DELETE") {
        deleted.push(url.pathname.split("/").pop() ?? "");
      }
      return Response.json({ data: {} });
    });

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/sessions/revoke",
      { method: "POST", companyId: null, body: { session_id: OTHER_SESSION } },
    );

    expect(res.status).toBe(200);
    expect(deleted).toEqual(["cred-abc", "cred-def"]);
    await expect(res.json()).resolves.toEqual({ sessions: 1, devices: 1, voice: 2 });
  });

  it("still signs the device out when Telnyx refuses", async () => {
    // A Telnyx outage must not make a sign-out fail. The session, the push token
    // and the refresh tokens are already gone by this point, so the account is far
    // better off than before — and the credential that survived is logged with its
    // id rather than counted, because it means a device that can still ring.
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 1,
      devices: 1,
      voice_credentials: ["cred-doomed"],
    }));
    stubFetch(jwksRoute(auth), sb.route, (url) =>
      url.pathname.startsWith("/v2/telephony_credentials/")
        ? new Response("upstream is down", { status: 503 })
        : undefined,
    );

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/sessions/revoke",
      { method: "POST", companyId: null, body: { session_id: OTHER_SESSION } },
    );

    expect(res.status).toBe(200);
    // Zero deleted, and the sign-out still happened.
    await expect(res.json()).resolves.toEqual({ sessions: 1, devices: 1, voice: 0 });
  });
});

describe("POST /v1/sessions/revoke", () => {
  it("signs one device out and reports what it took with it", async () => {
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 1,
      devices: 1,
      // #573: no softphone credential existed for this member, so nothing to
      // delete at Telnyx — the common case for somebody who never made a call.
      voice_credentials: [],
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/sessions/revoke",
      { method: "POST", companyId: null, body: { session_id: OTHER_SESSION } },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ sessions: 1, devices: 1, voice: 0 });

    // Scoped to the caller and to exactly the session they named.
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body).toEqual({
      p_user_id: auth.subject,
      p_session_ids: [OTHER_SESSION],
      p_except: null,
      p_actor: auth.subject,
      p_reason: "self",
    });
  });

  it("signs out everywhere EXCEPT the device asking", async () => {
    const token = await auth.token();
    const {sessionId} = auth;
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 3,
      devices: 4,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, token, "/v1/sessions/revoke", {
      method: "POST",
      companyId: null,
      body: { others: true },
    });
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body).toEqual({
      p_user_id: auth.subject,
      p_session_ids: null,
      p_except: sessionId,
      p_actor: auth.subject,
      p_reason: "sign_out_all",
    });
  });

  it("refuses to sign out the device making the request", async () => {
    const token = await auth.token();
    const {sessionId} = auth;
    const sb = stub([]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, token, "/v1/sessions/revoke", {
      method: "POST",
      companyId: null,
      body: { session_id: sessionId },
    });
    // 409, and nothing was revoked: signing yourself out from inside the list
    // would 401 the very response reporting it.
    expect(res.status).toBe(409);
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
  });

  it("404s a session id that is not the caller's", async () => {
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 0,
      devices: 0,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/sessions/revoke",
      { method: "POST", companyId: null, body: { session_id: OTHER_SESSION } },
    );
    expect(res.status).toBe(404);
  });

  it("signs THIS device out on { self: true }, which the sign-out button never did", async () => {
    /**
     * Every client used to end a session by calling GoTrue `/logout` and nothing
     * else. That deletes the auth session; it leaves `user_sessions.revoked_at`
     * null and never sweeps the softphone credential, because both of those
     * happen only inside `api_revoke_sessions`. Since authorization is
     * `revoked_at is null` and never checks the GoTrue session still exists, a
     * captured access token kept full read and send for the rest of its life
     * after somebody pressed Sign out — and the row that needed killing was
     * missing from Settings → Devices, because that list inner-joins
     * `auth.sessions`, which `/logout` had just deleted.
     *
     * `session_id` naming your own session still 409s (the test below), because
     * that refusal is about the devices LIST. `self` is the sign-out button, where
     * 401ing the next request is the whole point.
     */
    const token = await auth.token();
    const {sessionId} = auth;
    const sb = stub([]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 1,
      devices: 1,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, token, "/v1/sessions/revoke", {
      method: "POST",
      companyId: null,
      body: { self: true },
    });
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body).toEqual({
      p_user_id: auth.subject,
      // THIS session, named — not a null sweep, which the RPC reads as "every
      // session this user has" and would sign them out of every device they own.
      p_session_ids: [sessionId],
      p_except: null,
      p_actor: auth.subject,
      // 'self' because `user_sessions.revoke_reason` is a CHECK constraint whose
      // comment defines it as "the person killed this one device". A new
      // 'sign_out' value would have violated the constraint and failed the write.
      p_reason: "self",
    });
  });

  it("422s a body that names neither a session nor everything else", async () => {
    const sb = stub([]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/sessions/revoke",
      { method: "POST", companyId: null, body: {} },
    );
    expect(res.status).toBe(422);
  });
});

describe("GET /v1/members/sessions — the workspace view", () => {
  it("is admin-and-up only", async () => {
    const sb = stub([], "member");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/members/sessions",
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(403);
  });

  it("shows every active member's devices, and nothing an owner has no business reading", async () => {
    const sb = stub(
      [sessionRow({ user_id: OTHER_USER_ID, client: "ios" })],
      "owner",
    );
    sb.on("GET", "/rest/v1/company_members", () => [
      { id: MEMBER_ID, user_id: auth.subject },
      { id: OTHER_MEMBER_ID, user_id: OTHER_USER_ID },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/members/sessions",
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: OTHER_SESSION,
          member_id: OTHER_MEMBER_ID,
          client: "ios",
          // The city is the member's own business.
          location: "Ontario, CA",
          signed_in_at: "2026-07-01T08:59:00+00:00",
          last_active_at: "2026-07-28T18:22:00+00:00",
        },
      ],
      next_cursor: null,
    });
    // The member lookup is scoped to this workspace's ACTIVE members only.
    const [members] = sb.find("GET", "/rest/v1/company_members");
    expect(members.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(members.url.searchParams.get("deactivated_at")).toBe("is.null");
  });

  it("leaves out sign-ins the workspace has ended", async () => {
    const sb = stub(
      [
        sessionRow({ user_id: OTHER_USER_ID }),
        sessionRow({
          user_id: OTHER_USER_ID,
          session_id: "9f8e7d6c-5b4a-4392-8172-6051403f2e1e",
          signed_in_at: "2026-07-20T08:59:00+00:00",
        }),
      ],
      "owner",
    );
    sb.on("GET", "/rest/v1/company_members", () => [
      {
        id: OTHER_MEMBER_ID,
        user_id: OTHER_USER_ID,
        signed_out_before: "2026-07-10T00:00:00+00:00",
      },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/members/sessions", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{ data: { signed_in_at: string }[] }>();
    expect(body.data.map((row) => row.signed_in_at)).toEqual(["2026-07-20T08:59:00+00:00"]);
  });
});

describe("POST /v1/members/:id/sessions/revoke", () => {
  function revokeStub(
    role: string,
    target: { user_id: string; role: string },
    signOut?: Record<string, unknown>,
  ) {
    const sb = stub([], role);
    sb.on("POST", "/rest/v1/rpc/api_sign_member_out", () => signOut ?? { outcome: "only_workspace" });
    sb.on("GET", "/rest/v1/companies", () => [
      { name: "Founder Plumbing", owner_user_id: auth.subject },
    ]);
    sb.on("GET", /^\/auth\/v1\/admin\/users\//, () => ({
      id: target.user_id,
      email: "tech@crew.test",
    }));
    sb.on("GET", "/rest/v1/company_members", () => [target]);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
      sessions: 2,
      devices: 3,
      voice_credentials: [],
    }));
    sb.on("POST", "/rest/v1/audit_log", () => []);
    return sb;
  }

  it("signs out a tech who only works here, records it, and tells them", async () => {
    const sb = revokeStub("admin", { user_id: OTHER_USER_ID, role: "member" });
    const mail = mailbox();
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${OTHER_MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ sessions: 2, devices: 3, voice: 0 });

    // Every session of theirs, with no exception — the point is that the
    // person is gone.
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body).toEqual({
      p_user_id: OTHER_USER_ID,
      p_session_ids: null,
      p_except: null,
      p_actor: auth.subject,
      p_reason: "admin",
    });
    const [audit] = sb.find("POST", "/rest/v1/audit_log");
    expect(audit.body).toMatchObject({
      action: "member.sessions_revoked",
      target_type: "member",
      target_id: OTHER_MEMBER_ID,
      after: { sessions_ended: 2, push_devices_removed: 3 },
    });
    await vi.waitFor(() => expect(mail.sent).toHaveLength(1));
    expect(mail.sent[0]).toMatchObject({
      to: ["tech@crew.test"],
      subject: "You were signed out of Founder Plumbing",
    });
    expect(sb.find("GET", "/rest/v1/company_members")[0].url.searchParams.get("deactivated_at"))
      .toBe("is.null");
  });

  it("leaves a tech signed in to the other business they work for", async () => {
    const sb = revokeStub(
      "admin",
      { user_id: OTHER_USER_ID, role: "member" },
      { outcome: "signed_out", sessions: 1, devices: 1, voice_credentials: [] },
    );
    stubFetch(jwksRoute(auth), sb.route, mailbox().route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${OTHER_MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ sessions: 1, devices: 1, voice: 0 });
    expect(sb.find("POST", "/rest/v1/rpc/api_sign_member_out")[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_member_id: OTHER_MEMBER_ID,
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
  });

  it("writes no email when nobody was signed in", async () => {
    const sb = revokeStub(
      "admin",
      { user_id: OTHER_USER_ID, role: "member" },
      { outcome: "signed_out", sessions: 0, devices: 0, voice_credentials: [] },
    );
    stubFetch(jwksRoute(auth), sb.route, mailbox().route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${OTHER_MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(200);
    expect(sb.find("GET", /^\/auth\/v1\/admin\/users\//)).toHaveLength(0);
  });

  it("refuses an admin signing the OWNER out of their own business", async () => {
    const sb = revokeStub("admin", { user_id: OTHER_USER_ID, role: "owner" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${OTHER_MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
  });

  it("lets an owner clear their own other devices without locking themselves out", async () => {
    const token = await auth.token();
    const {sessionId} = auth;
    const sb = revokeStub("owner", { user_id: auth.subject, role: "owner" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      token,
      `/v1/members/${MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(200);
    expect(
      (sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body as {
        p_except: string;
      }).p_except,
    ).toBe(sessionId);
  });

  it("404s a member id from another workspace", async () => {
    const sb = stub([], "owner");
    sb.on("GET", "/rest/v1/company_members", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${OTHER_MEMBER_ID}/sessions/revoke`,
      { method: "POST", companyId: COMPANY_ID, body: {} },
    );
    expect(res.status).toBe(404);
  });
});
