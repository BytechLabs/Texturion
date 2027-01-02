/**
 * #332 — the ownership surface. Real product code over the stubbed network
 * edge (D13).
 *
 * The SQL suite (supabase/tests/ownership_transfer.test.sql) owns the rules
 * about who may do what; these pin the parts that live in TypeScript and would
 * be silently wrong without them: the role gates on the two owner-only routes,
 * the mapping from each SQL outcome to a §7 error a person can act on, that
 * `can_claim` is decided on the server rather than by three clients, and that
 * the whole crew is emailed — not just the two people involved.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { ownershipRoutes } from "./ownership";
import { addSent, EMAIL_URL, sentEmail } from "../test/email-support";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const PARTNER_MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b60";
const PARTNER_USER_ID = "5b4a3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c10";

let auth: TestAuth;
const app = buildTestApp(ownershipRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

interface StateOverrides {
  owner_user_id?: string;
  backup_owner_user_id?: string | null;
  backup_member_id?: string | null;
  pending?: Record<string, unknown> | null;
}

function state(overrides: StateOverrides = {}) {
  return {
    owner_user_id: auth.subject,
    owner_member_id: MEMBER_ID,
    backup_owner_user_id: null,
    backup_member_id: null,
    pending: null,
    ...overrides,
  };
}

interface StubOptions {
  role?: string;
  state?: ReturnType<typeof state>;
  /** The emails every member of the workspace would receive. */
  emails?: string[];
  /**
   * #537: has this person a verified second factor?
   *
   * Defaults to false, which is what leaves every test written before the step-up
   * behaving exactly as it did — `requireStepUpForEnrolled` asks nothing of
   * somebody who holds no factor.
   */
  enrolled?: boolean;
  /** #537: does the emailed code check out? Defaults to yes. */
  codeOk?: boolean;
}

function stub(options: StubOptions = {}): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, options.role ?? "owner"),
  );
  sb.on("POST", "/rest/v1/rpc/api_ownership_state", () => options.state ?? state());
  sb.on("GET", "/rest/v1/companies", () => [{ name: "Founder Plumbing" }]);
  sb.on("GET", "/rest/v1/company_members", () => [
    { user_id: auth.subject },
    { user_id: PARTNER_USER_ID },
  ]);
  sb.on("GET", /\/auth\/v1\/admin\/users\//, (call) => ({
    id: call.path.split("/").pop(),
    email: `${call.path.split("/").pop()}@crew.example`,
  }));
  sb.on("POST", "/rest/v1/audit_log", () => []);
  sb.on(
    "POST",
    "/rest/v1/rpc/user_has_verified_mfa",
    () => options.enrolled ?? false,
  );
  // #537: the emailed code is accepted by default, so a test about the handover
  // does not have to re-teach the confirmation. `codeOk: false` is how the tests
  // ABOUT the confirmation make it refuse.
  sb.on(
    "POST",
    "/rest/v1/rpc/api_use_ownership_code",
    () => options.codeOk ?? true,
  );
  sb.on("POST", "/rest/v1/rpc/api_issue_ownership_code", () => "424242");
  return sb;
}

/** Every email this test made. */
function mailStub(): { sent: { to: string[]; subject: string }[]; route: ReturnType<typeof vi.fn> } {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  const route = vi.fn(async (url: URL, request: Request) => {
    if (url.href !== EMAIL_URL) return undefined;
    addSent(sent, await sentEmail(request));
    return Response.json({ MessageId: "email_1" });
  });
  return { sent, route: route as never };
}

describe("GET /v1/company/ownership", () => {
  it("tells the caller what THEY may do, rather than shipping raw ids", async () => {
    const sb = stub({
      role: "member",
      state: state({
        owner_user_id: PARTNER_USER_ID,
        backup_owner_user_id: auth.subject,
        backup_member_id: MEMBER_ID,
      }),
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/company/ownership", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      i_am_owner: false,
      i_am_backup: true,
      // The one field a client would get subtly wrong on its own — and
      // getting it wrong means showing somebody a button that takes a
      // business.
      can_claim: true,
      can_offer: false,
      pending: null,
    });
  });

  it("offers no claim button to a member who is not the named backup", async () => {
    const sb = stub({
      role: "member",
      state: state({
        owner_user_id: PARTNER_USER_ID,
        backup_owner_user_id: PARTNER_USER_ID,
        backup_member_id: PARTNER_MEMBER_ID,
      }),
    });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/company/ownership", {
      companyId: COMPANY_ID,
    });
    await expect(res.json()).resolves.toMatchObject({ can_claim: false, i_am_backup: false });
  });

  it("marks a claim not yet ripe as not ready, so no client has to do the arithmetic", async () => {
    const sb = stub({
      state: state({
        pending: {
          id: "t-1",
          kind: "claim",
          from_user_id: auth.subject,
          to_user_id: PARTNER_USER_ID,
          to_member_id: PARTNER_MEMBER_ID,
          ripens_at: new Date(Date.now() + 86_400_000).toISOString(),
          expires_at: new Date(Date.now() + 800 * 86_400_000).toISOString(),
          created_at: new Date().toISOString(),
        },
      }),
    });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/company/ownership", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{
      pending: { ready: boolean; mine: boolean };
      can_cancel: boolean;
    }>();
    expect(body.pending.ready).toBe(false);
    expect(body.pending.mine).toBe(false);
    // The owner's veto is live for the whole waiting period. This is the
    // entire safety property of the claim path.
    expect(body.can_cancel).toBe(true);
  });
});

describe("POST /v1/company/ownership/backup", () => {
  it("is owner-only — an admin cannot choose who may one day take the business", async () => {
    const sb = stub({ role: "admin" });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/backup",
      { method: "POST", companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" } },
    );
    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/rpc/api_set_backup_owner")).toHaveLength(0);
  });

  it("names one, records it, and tells the person named", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_set_backup_owner", () => ({
      outcome: "set",
      user_id: PARTNER_USER_ID,
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/backup",
      { method: "POST", companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "ownership.backup_named",
    });
    // A standing right to take over a business is not something to discover
    // on the day you need it.
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toEqual([`${PARTNER_USER_ID}@crew.example`]);
  });

  it("refuses a backup who is the owner, in words that say why", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_set_backup_owner", () => ({ outcome: "self" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/backup",
      { method: "POST", companyId: COMPANY_ID, body: { member_id: MEMBER_ID } },
    );
    expect(res.status).toBe(422);
    expect((await res.json<{ error: { message: string } }>()).error.message).toContain(
      "your own backup",
    );
  });

  it("takes null as an answer — clearing the nomination is a real choice", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_set_backup_owner", () => ({ outcome: "cleared" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/backup",
      { method: "POST", companyId: COMPANY_ID, body: { member_id: null } },
    );
    expect(res.status).toBe(200);
    // Nobody was named, so nobody is emailed about being named.
    expect(sb.find("POST", "/rest/v1/rpc/api_set_backup_owner")[0].body).toMatchObject({
      p_member_id: null,
    });
  });
});

describe("POST /v1/company/ownership/offer", () => {
  it("is owner-only", async () => {
    const sb = stub({ role: "admin" });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      { method: "POST", companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" } },
    );
    expect(res.status).toBe(403);
  });

  it("tells the WHOLE crew, not just the two people involved", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
      outcome: "offered",
      to_user_id: PARTNER_USER_ID,
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      { method: "POST", companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" } },
    );
    expect(res.status).toBe(200);
    // A handover nobody was told about is indistinguishable from a takeover,
    // and the people best placed to notice a wrong one are the colleagues.
    expect(mail.sent).toHaveLength(1);
    // Each gets their own email, in either order.
    expect(mail.sent[0].to.toSorted()).toEqual([
      `${auth.subject}@crew.example`,
      `${PARTNER_USER_ID}@crew.example`,
    ].toSorted());
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "ownership.offered",
    });
  });

  it("409s a second handover rather than racing the first", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({ outcome: "in_flight" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      { method: "POST", companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" } },
    );
    expect(res.status).toBe(409);
  });
});

describe("POST /v1/company/ownership/claim", () => {
  it("is open to a plain MEMBER — the named backup need not be an admin", async () => {
    const sb = stub({ role: "member" });
    sb.on("POST", "/rest/v1/rpc/api_claim_ownership", () => ({
      outcome: "claimed",
      ripens_at: "2026-08-05T00:00:00Z",
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/claim",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(200);
    // The loudest message in the feature: the owner has a week and one click.
    expect(mail.sent[0].subject).toContain("Somebody is asking to take over");
    expect(mail.sent[0].to).toHaveLength(2);
  });

  it("says nothing about who the backup IS when refusing", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_claim_ownership", () => ({ outcome: "forbidden" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/claim",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(403);
    const {message} = (await res.json<{ error: { message: string } }>()).error;
    // Somebody probing this route learns only that it is not them.
    expect(message).not.toContain("@");
    expect(message).toContain("named as backup");
  });
});

describe("POST /v1/company/ownership/accept", () => {
  it("completes the handover and tells everyone it happened", async () => {
    const sb = stub({
      role: "member",
      state: state({
        owner_user_id: PARTNER_USER_ID,
        pending: {
          id: "t-1",
          kind: "offer",
          from_user_id: PARTNER_USER_ID,
          to_user_id: auth.subject,
          to_member_id: MEMBER_ID,
          ripens_at: new Date(Date.now() - 1000).toISOString(),
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          created_at: new Date().toISOString(),
        },
      }),
    });
    sb.on("POST", "/rest/v1/rpc/api_accept_ownership", () => ({
      outcome: "accepted",
      kind: "offer",
      from_user_id: PARTNER_USER_ID,
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/accept",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "ownership.transferred",
      before: { owner_member_id: MEMBER_ID },
    });
    expect(mail.sent[0].subject).toContain("new owner");
  });

  it("409s a claim that has not finished waiting", async () => {
    const sb = stub({ role: "member" });
    sb.on("POST", "/rest/v1/rpc/api_accept_ownership", () => ({ outcome: "not_yet" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/accept",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(409);
  });

  it("403s somebody who left the team between the offer and the answer", async () => {
    const sb = stub({ role: "member" });
    sb.on("POST", "/rest/v1/rpc/api_accept_ownership", () => ({ outcome: "no_member" }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/accept",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(403);
  });
});

describe("POST /v1/company/ownership/cancel", () => {
  it("lets the owner veto, and says nothing changed", async () => {
    const sb = stub();
    sb.on("POST", "/rest/v1/rpc/api_cancel_ownership_transfer", () => ({
      outcome: "canceled",
      kind: "claim",
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/cancel",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "ownership.canceled",
      after: { kind: "claim", declined: false },
    });
    expect(mail.sent[0].subject).toContain("stopped");
  });

  it("403s an uninvolved member — an admin must not be able to freeze a dead owner's workspace", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_cancel_ownership_transfer", () => ({
      outcome: "forbidden",
    }));
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/cancel",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    expect(res.status).toBe(403);
  });
});

describe("#537 — proving it is you before the business moves", () => {
  /**
   * Every route here is already behind the company gate, which demands a second
   * factor from anybody holding one AT SIGN-IN. These ask again at the moment of
   * the act, because a session that proved itself this morning is not the same
   * claim as "the person tapping this right now is the owner".
   */
  const MOVES: { path: string; body?: Record<string, unknown> }[] = [
    { path: "offer", body: { member_id: PARTNER_MEMBER_ID } },
    { path: "claim" },
    { path: "accept" },
  ];

  const ownershipMoves = MOVES.map(move => [move.path, move] as const);

  it.each(ownershipMoves)(
    "asks an enrolled owner for a code before %s",
    async (_movePath, move) => {
      const sb = stub({ enrolled: true });
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        // A session that has NOT presented the second factor.
        await auth.token(),
        `/v1/company/ownership/${move.path}`,
        { method: "POST", companyId: COMPANY_ID, body: move.body ?? {} },
      );
      expect(res.status).toBe(403);
      // The CODE, not just the status. `workspace.own` also answers 403, so a
      // status-only assertion would pass just as happily if the step-up were
      // deleted and the capability gate happened to refuse instead.
      //
      // #581/#7: this used to expect `mfa_challenge_required`, and it passed for
      // the wrong reason. The old gate returned early on `aal === "aal2"`, and the
      // token here is aal1 — but PRODUCTION cannot present an aal1 token to this
      // route, because `companyContext` forces aal2 for anybody enrolled before
      // the route runs. So the assertion described a request that cannot happen,
      // and the real caller was waved straight through. Now the gate asks about
      // FRESHNESS instead of assurance, which is a question aal2 does not answer,
      // and the token above carries no `amr` at all.
      const refusal = await res.json<{ error: { code: string } }>();
      expect(refusal.error.code).toBe("mfa_reprove_required");
      // And nothing happened. A refusal that still moved the business would be
      // the worst of both.
      expect(
        sb.find("POST", `/rest/v1/rpc/api_${move.path}_ownership`),
      ).toHaveLength(0);
    },
  );

  it.each(ownershipMoves)(
    "lets them through once they have presented it: %s",
    async (_movePath, move) => {
      const sb = stub({ enrolled: true });
      sb.on("POST", `/rest/v1/rpc/api_${move.path}_ownership`, () => ({
        outcome: "forbidden",
      }));
      stubFetch(jwksRoute(auth), sb.route);

      const passed = await apiRequest(
        app,
        env,
        // #581/#7: a factor proved a minute ago. `aal: "aal2"` alone no longer
        // opens this — it is the claim `companyContext` has already forced, so
        // accepting it was the same as accepting everybody. What passes now is
        // recency, which is what "prove it at the moment of the act" means.
        await auth.token({ aal: "aal2", factorProvedSecondsAgo: 60 }),
        `/v1/company/ownership/${move.path}`,
        { method: "POST", companyId: COMPANY_ID, body: move.body ?? {} },
      );
      // Past the step-up and into the SQL, which is what this asserts — the
      // outcome beyond it is that route's own business. Asserted on the CODE
      // rather than the status, because the stubbed outcome is itself a 403.
      const body = await passed.json<{ error?: { code: string } }>();
      expect(body.error?.code).not.toBe("mfa_reprove_required");
      expect(body.error?.code).not.toBe("mfa_challenge_required");
      expect(body.error?.code).not.toBe("confirmation_code_required");
      expect(
        sb.find("POST", `/rest/v1/rpc/api_${move.path}_ownership`),
      ).toHaveLength(1);
    },
  );

  it("NEVER asks for a code to cancel", async () => {
    // THE ONE THAT MATTERS MOST. Cancelling is the safe direction: it is how an
    // owner stops a handover they did not intend. Asking for a code while
    // somebody is racing to veto a takeover would be helping the attacker, and
    // an owner who has lost their authenticator must still be able to say no.
    const sb = stub({ enrolled: true });
    sb.on("POST", "/rest/v1/rpc/api_cancel_ownership_transfer", () => ({
      outcome: "cancelled",
    }));
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const cancelled = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/cancel",
      { method: "POST", companyId: COMPANY_ID, body: { confirmation_code: "424242" } },
    );
    // Neither kind of confirmation was demanded, and the veto went through.
    const body = await cancelled.json<{ error?: { code: string } }>();
    expect(body.error?.code).not.toBe("mfa_challenge_required");
    expect(body.error?.code).not.toBe("confirmation_code_required");
    expect(
      sb.find("POST", "/rest/v1/rpc/api_cancel_ownership_transfer"),
    ).toHaveLength(1);
  });

  it("asks somebody with no authenticator for the code emailed to them", async () => {
    // The other fork. Most owners hold no factor, so this is the path that
    // actually protects most of them.
    const sb = stub({ enrolled: false });
    sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
      outcome: "forbidden",
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      { method: "POST", companyId: COMPANY_ID, body: { member_id: PARTNER_MEMBER_ID } },
    );
    expect(res.status).toBe(403);
    const refusal = await res.json<{ error: { code: string } }>();
    expect(refusal.error.code).toBe("confirmation_code_required");
    expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(0);
  });

  it("refuses a code that does not check out, without saying why", async () => {
    // Wrong, expired, already spent and out of attempts all answer the same way.
    // Telling somebody WHICH would tell an attacker whether they had the digits.
    const sb = stub({ enrolled: false, codeOk: false });
    sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
      outcome: "forbidden",
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "000000" },
      },
    );
    expect(res.status).toBe(403);
    const refusal = await res.json<{ error: { message: string } }>();
    expect(refusal.error.message).not.toContain("expired");
    expect(refusal.error.message).not.toContain("attempts");
    expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(0);
  });

  it("#581/#7: an aal2 session whose factor is STALE is still asked to re-prove", async () => {
    /**
     * THE DEFECT ITSELF, which nothing in this repo asserted before.
     *
     * This is the request production actually makes and the test suite could not
     * express: an enrolled owner, `aal2` — because `companyContext` forces it for
     * anybody enrolled — whose factor was proved hours ago. The old gate returned
     * early on that aal2 and asked for NOTHING, so handing the business over
     * needed no more than a live session.
     *
     * Six hours is chosen to sit far outside the five-minute window without
     * being absurd; it is an ordinary working day.
     */
    const sb = stub({ enrolled: true });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token({ aal: "aal2", factorProvedSecondsAgo: 6 * 60 * 60 }),
      "/v1/company/ownership/offer",
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID },
      },
    );
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe(
      "mfa_reprove_required",
    );
    // And the business did not move, which is the half that matters.
    expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(0);
  });

  it("#581/#7: five minutes is the window — just inside passes, just outside does not", async () => {
    // Pins the boundary in both directions. A window asserted on one side only is
    // satisfied by a gate that always refuses, or one that never does.
    for (const [secondsAgo, shouldPass] of [
      [4 * 60, true],
      [6 * 60, false],
    ] as const) {
      const sb = stub({ enrolled: true });
      sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
        outcome: "forbidden",
      }));
      stubFetch(jwksRoute(auth), sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token({ aal: "aal2", factorProvedSecondsAgo: secondsAgo }),
        "/v1/company/ownership/offer",
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { member_id: PARTNER_MEMBER_ID },
        },
      );
      const body = await res.json<{ error?: { code: string } }>();
      expect(body.error?.code === "mfa_reprove_required").toBe(!shouldPass);
      expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(shouldPass ? 1 : 0);
    }
  });

  it("never lets a code stand in for an authenticator somebody HAS", async () => {
    // THE SECURITY PROPERTY. If a factor-holder could fall back to email, the
    // weaker mechanism would quietly become the effective one for everybody —
    // and an attacker with the password plus mailbox access would be past a
    // second factor that was never asked for.
    const sb = stub({ enrolled: true, codeOk: true });
    sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
      outcome: "forbidden",
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/offer",
      {
        method: "POST",
        companyId: COMPANY_ID,
        body: { member_id: PARTNER_MEMBER_ID, confirmation_code: "424242" },
      },
    );
    expect(res.status).toBe(403);
    const refusal = await res.json<{ error: { code: string } }>();
    // #581/#7: the PROPERTY is unchanged and is the point — a factor-holder's
    // emailed code is refused. Only the code names the remedy more precisely now:
    // `mfa_challenge_required` is the wall in front of the whole workspace,
    // `mfa_reprove_required` is "tap your authenticator for THIS act".
    //
    // I tried to build a fallback here — stale factor drops to the emailed code —
    // so that no state could lock an owner out of a transfer. This test refused
    // it, and it was right: the comment above states the reason better than I did.
    expect(refusal.error.code).toBe("mfa_reprove_required");
    // And the code was never even looked at.
    expect(sb.find("POST", "/rest/v1/rpc/api_use_ownership_code")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(0);
  });

  it.each([
    { timing: "during", code: undefined, error: "confirmation_code_required" },
    { timing: "during", code: "424242", error: undefined },
    { timing: "both", code: undefined, error: "confirmation_code_required" },
    { timing: "both", code: "424242", error: undefined },
  ])(
    "asks for the emailed code when an authenticator is as new as the sign-in: $timing, $code",
    async ({ timing, code, error }) => {
      const sb = stub({ enrolled: true });
      sb.on("POST", "/rest/v1/rpc/second_factor_timing", () => timing);
      sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({
        outcome: "ok",
        transfer_id: "t-1",
      }));
      stubFetch(jwksRoute(auth), mailStub().route as never, sb.route);

      const res = await apiRequest(
        app,
        env,
        await auth.token({ aal: "aal2", factorProvedSecondsAgo: 5 }),
        "/v1/company/ownership/offer",
        {
          method: "POST",
          companyId: COMPANY_ID,
          body: { member_id: PARTNER_MEMBER_ID, confirmation_code: code },
        },
      );
      const body = await res.json<{ error?: { code: string } }>();
      expect(body.error?.code).toBe(error);
      expect(sb.find("POST", "/rest/v1/rpc/api_offer_ownership")).toHaveLength(error ? 0 : 1);
    },
  );

  it("emails the code to the CALLER and nobody else", async () => {
    // `announce` mails the whole crew, which is right for "a handover is
    // happening" and catastrophic for a code — it would hand every teammate the
    // confirmation.
    const sb = stub({ enrolled: false });
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/confirm-code",
      { method: "POST", companyId: COMPANY_ID, body: { action: "offer" } },
    );
    expect(res.status).toBe(200);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toEqual([`${auth.subject}@crew.example`]);
    // Not the partner, who is the other member of this workspace.
    expect(mail.sent[0].to).not.toContain(`${PARTNER_USER_ID}@crew.example`);
  });

  it("says nothing in the response about whether it could have worked", async () => {
    // A request that reported "you are not the owner" would be a way to
    // enumerate who is.
    const sb = stub({ role: "member", enrolled: false });
    const mail = mailStub();
    stubFetch(jwksRoute(auth), mail.route as never, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/company/ownership/confirm-code",
      { method: "POST", companyId: COMPANY_ID, body: { action: "accept" } },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ sent: true });
  });
});

describe("the code asked for before deleting", () => {
  const post = async (path: string, body: unknown, sb: SupabaseStub, ...rest: never[]) => {
    stubFetch(jwksRoute(auth), sb.route, ...rest);
    return apiRequest(app, env, await auth.token(), `/v1/company/ownership/${path}`, {
      method: "POST", companyId: COMPANY_ID, body,
    });
  };

  it.each([
    ["en", "Founder Plumbing: your code to delete", "somebody else is using your account"],
    ["fr-CA", "Founder Plumbing : votre code pour supprimer", "utilise votre compte"],
  ])("says in %s what it is for, to the person who asked", async (locale, subject, warning) => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_issue_proof_code", () => "424242");
    sb.on("GET", "/rest/v1/profiles", () => ({ locale }));
    const mail = mailStub();
    const res = await post("confirm-code", { action: "delete_records" }, sb, mail.route as never);
    expect(res.status).toBe(200);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      subject,
      text: expect.stringContaining("424242"),
    });
    expect([mail.sent[0].to].flat()).toEqual([`${auth.subject}@crew.example`]);
    expect(JSON.stringify(mail.sent[0])).toContain(warning);
    expect(sb.find("POST", "/rest/v1/rpc/api_issue_proof_code")[0].body).toEqual({
      p_user_id: auth.subject, p_session_id: auth.sessionId,
    });
  });

  it("names the other thing it can be for", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_issue_proof_code", () => "424242");
    const mail = mailStub();
    await post("confirm-code", { action: "make_admin" }, sb, mail.route as never);
    expect(mail.sent[0]).toMatchObject({
      subject: "Founder Plumbing: your code to add an admin",
      text: expect.stringContaining("If you are not adding an admin, somebody else is using your account."),
    });
  });

  it("emails nothing once a sign-in had its codes for the day", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_issue_proof_code", () => null);
    const mail = mailStub();
    const res = await post("confirm-code", { action: "make_admin" }, sb, mail.route as never);
    expect(res.status).toBe(429);
    expect(mail.sent).toEqual([]);
  });

  it("proves it for the sign-in that gave it", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_prove_sign_in", () => true);
    const res = await post("confirm", { action: "delete_records", code: "424242" }, sb);
    await expect(res.json()).resolves.toEqual({ confirmed: true });
    expect(sb.find("POST", "/rest/v1/rpc/api_prove_sign_in")[0].body).toEqual({
      p_user_id: auth.subject,
      p_session_id: auth.sessionId,
      p_code: "424242",
    });
  });

  it("says one thing about a code that did not work, and proves nothing else", async () => {
    const sb = stub({ role: "admin" });
    sb.on("POST", "/rest/v1/rpc/api_prove_sign_in", () => false);
    const wrong = await post("confirm", { action: "delete_records", code: "000000" }, sb);
    expect(wrong.status).toBe(403);
    await expect(wrong.json()).resolves.toMatchObject({
      error: { code: "confirmation_code_required" },
    });
    const other = await post("confirm", { action: "close_workspace", code: "424242" }, sb);
    expect(other.status).toBe(422);
  });
});
