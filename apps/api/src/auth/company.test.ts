import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv, MemberRole } from "../context";
import { authorizeRoute, completeEnv, stubFetch } from '../test/support';
import type { CapturedRequest } from '../test/support';
import type { Capability } from "@loonext/shared";

import {
  COMPANY_EXEMPT_ROUTES,
  companyContext,
  requireCapability,
  requireRole,
} from "./company";

const env = completeEnv();
const USER_ID = "6f0c2f0e-6a5a-4bfa-9b6e-2d6d1a6c9e01";
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";

// Probe app: userId is planted by test wiring (the JWT middleware owns that in
// production — its own suite covers it); companyContext is the REAL middleware
// and its PostgREST lookup goes through the stubbed network edge.
const SESSION_ID = "3c7a1e52-9d40-4b18-8a6f-2b5c4d3e1f00";

const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  c.set("userId", USER_ID);
  c.set("sessionId", SESSION_ID);
  // Password alone unless a test says otherwise — the conservative default,
  // and the one the enforcement gate is about.
  c.set("aal", "aal1");
  await next();
});
app.use("*", companyContext());
app.get("/v1/probe", (c) =>
  c.json({
    companyId: c.get("companyId"),
    role: c.get("role"),
    memberId: c.get("memberId"),
  }),
);
app.get("/v1/me", (c) => c.json({ companyId: c.get("companyId") ?? null }));
app.post("/v1/company/ownership/:step", (c) => c.json({ step: c.req.param("step") }));

/** The same probe, but presenting a token that carries a verified factor. */
const aal2App = new Hono<AppEnv>();
aal2App.use("*", async (c, next) => {
  c.set("userId", USER_ID);
  c.set("sessionId", SESSION_ID);
  c.set("aal", "aal2");
  await next();
});
aal2App.use("*", companyContext());
aal2App.get("/v1/probe", (c) => c.json({ role: c.get("role") }));

afterEach(() => {
  vi.unstubAllGlobals();
});

function request(headers: Record<string, string> = {}) {
  return app.request("/v1/probe", { headers }, env);
}

describe("companyContext (SPEC §10: X-Company-Id validated against company_members)", () => {
  it("attaches { companyId, role, memberId } for an active member", async () => {
    const captured: CapturedRequest = {};
    stubFetch(authorizeRoute(env, { id: MEMBER_ID, role: "admin" }, { captured }));

    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      companyId: COMPANY_ID,
      role: "admin",
      memberId: MEMBER_ID,
    });

    // The lookup went over PostgREST with the sb_secret key, scoped to the
    // (company, user) pair. The membership filter itself now lives inside the
    // RPC (api_authorize_request), so what the wire has to prove is that the
    // caller's identity and the named company both travel server-side.
    await expect(captured.request!.json()).resolves.toMatchObject({
      p_user_id: USER_ID,
      p_company_id: COMPANY_ID,
      p_session_id: SESSION_ID,
    });
    expect(captured.request!.headers.get("apikey")).toBe(
      env.SUPABASE_SECRET_KEY,
    );
  });

  it("returns 403 forbidden when the user is not an active member", async () => {
    stubFetch(authorizeRoute(env, null));
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({
      error: { code: "forbidden", message: expect.any(String) },
    });
  });

  // #236: the acceptance criterion the issue leads with — a signed-out device
  // fails its NEXT call, not its next hour.
  it("401s a session that has been signed out, on a company route", async () => {
    stubFetch(authorizeRoute(env, { id: MEMBER_ID, role: "owner" }, { revoked: true }));
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({
      error: { code: "unauthorized", message: expect.any(String) },
    });
  });

  // A deleted account's token stays valid until it expires. The database used to
  // break a foreign key while recording the session, and the caller saw a 500.
  // It now answers "revoked" with no membership and no posture; this pins what
  // the middleware does with that answer.
  it("401s the token of a deleted account instead of erroring", async () => {
    const href = `${env.SUPABASE_URL}/rest/v1/rpc/api_authorize_request`;
    stubFetch((url) =>
      url.href.startsWith(href)
        ? Response.json({
            session_revoked: true,
            session_new: false,
            member: null,
            mfa: null,
          })
        : undefined,
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({
      error: { code: "unauthorized", message: expect.any(String) },
    });

    const exempt = await app.request("/v1/me", {}, env);
    expect(exempt.status).toBe(401);
  });

  it("401s only in the workspace an admin signed the member out of", async () => {
    const OTHER_COMPANY = "9b2c4d6e-8f0a-4b3c-9d5e-7f9a1b3c5d7e";
    const href = `${env.SUPABASE_URL}/rest/v1/rpc/api_authorize_request`;
    stubFetch((url) =>
      url.href.startsWith(href)
        ? Response.json({
            session_revoked: false,
            session_new: false,
            member: { id: MEMBER_ID, role: "member" },
            mfa: null,
            signed_out_of: [COMPANY_ID],
          })
        : undefined,
    );
    expect((await request({ "X-Company-Id": COMPANY_ID })).status).toBe(401);
    expect((await request({ "X-Company-Id": OTHER_COMPANY })).status).toBe(200);
    expect((await app.request("/v1/me", {}, env)).status).toBe(200);
  });

  // #314. The lockout risk is the whole design constraint here, so what these
  // pin is mostly when the gate must NOT fire.
  it("does not demand a factor while the grace window is still open", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: { required: true, grace_until: "2099-01-01T00:00:00Z", enforcing: false },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    // The crew keeps working. Enforcement that starts the instant it is
    // switched on is how a security feature becomes an outage mid-shift.
    expect(res.status).toBe(200);
  });

  it("403s mfa_required once the grace window has passed", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: { required: true, grace_until: "2020-01-01T00:00:00Z", enforcing: true },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(403);
    // Its own code, not a 403 with prose: all three clients route on this to
    // the enrolment screen, and a message-sniffing client would break the
    // first time somebody edited the copy.
    await expect(res.json()).resolves.toEqual({
      error: { code: "mfa_required", message: expect.any(String) },
    });
  });

  it("lets somebody who has to set up a second step ask for the code it takes, and nothing more", async () => {
    const post = async (step: string) =>
      app.request(`/v1/company/ownership/${step}`, { method: "POST", headers: { "X-Company-Id": COMPANY_ID } }, env);
    const waiting = { required: true, grace_until: "2020-01-01T00:00:00Z", enforcing: true };
    stubFetch(authorizeRoute(env, { id: MEMBER_ID, role: "member" }, { mfa: waiting }));
    for (const step of ["confirm-code", "confirm"]) expect((await post(step)).status).toBe(200);
    for (const step of ["offer", "claim", "accept"]) expect((await post(step)).status).toBe(403);

    // Whoever has one already gives its code, and gets none by email.
    stubFetch(authorizeRoute(env, { id: MEMBER_ID, role: "member" }, { mfa: { ...waiting, enrolled: true } }));
    for (const step of ["confirm-code", "confirm"]) expect((await post(step)).status).toBe(403);
  });

  it("lets a token that HAS a second factor straight through", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: { required: true, grace_until: "2020-01-01T00:00:00Z", enforcing: true },
      }),
    );
    const res = await aal2App.request(
      "/v1/probe",
      { headers: { "X-Company-Id": COMPANY_ID } },
      env,
    );
    expect(res.status).toBe(200);
  });

  // #496 — "I am able to login without any 2fa codes even though 2fa is
  // enabled." Enrolling is itself the demand: no workspace policy, no grace
  // window, no owner involved.
  it("403s a user who HOLDS a factor but presents an aal1 token", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        // The workspace has NO policy at all — this is the case that was open.
        mfa: {
          required: false,
          grace_until: null,
          enforcing: false,
          enrolled: true,
        },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(403);
    // Not `mfa_required`: that code sends somebody to ENROL, and this person
    // already has a factor. Offering them a second one is a dead end.
    await expect(res.json()).resolves.toEqual({
      error: { code: "mfa_challenge_required", message: expect.any(String) },
    });
  });

  it("asks an enrolled user in an enforcing workspace for their existing code", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: {
          required: true,
          grace_until: "2020-01-01T00:00:00Z",
          enforcing: true,
          enrolled: true,
        },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({
      error: { code: "mfa_challenge_required", message: expect.any(String) },
    });
  });

  it("lets an enrolled user through once they have presented the code", async () => {
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: {
          required: false,
          grace_until: null,
          enforcing: false,
          enrolled: true,
        },
      }),
    );
    const res = await aal2App.request(
      "/v1/probe",
      { headers: { "X-Company-Id": COMPANY_ID } },
      env,
    );
    expect(res.status).toBe(200);
  });

  it("does not demand a code from somebody who never finished enrolling", async () => {
    // An abandoned enrolment leaves an `unverified` factor row. The SQL side
    // filters those out; this pins that the middleware never invents a demand
    // the database did not report.
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: {
          required: false,
          grace_until: null,
          enforcing: false,
          enrolled: false,
        },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(200);
  });

  it("lets an enrolled user reach the routes that get them OUT of it", async () => {
    // The lockout risk, and the reason the gate sits after the company-exempt
    // early return: somebody whose authenticator is on a phone at the bottom of
    // a lake needs /v1/mfa/recover, and it must not itself require the code
    // they cannot produce.
    stubFetch(
      authorizeRoute(env, null, {
        mfa: {
          required: false,
          grace_until: null,
          enforcing: false,
          enrolled: true,
        },
      }),
    );
    for (const route of ["/v1/me", "/v1/mfa", "/v1/sessions"]) {
      const res = await app.request(route, {}, env);
      expect(res.status, route).not.toBe(403);
    }
  });

  it("reads a missing enrolled field as not enrolled, for the deploy window", async () => {
    // Expand/contract again: a Worker carrying this gate can be live before the
    // migration that reports the field. Reading absence as "enrolled" would
    // lock every user out of the product for the length of that window.
    stubFetch(
      authorizeRoute(env, { id: MEMBER_ID, role: "member" }, {
        mfa: { required: false, grace_until: null, enforcing: false },
      }),
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(200);
  });

  it("reads a missing mfa field as no policy, so a Worker ahead of the migration still serves", async () => {
    // Expand/contract: the Worker can deploy before the migration lands. For
    // an auth middleware, 500ing every request in that window is the product
    // being down.
    stubFetch(authorizeRoute(env, { id: MEMBER_ID, role: "member" }));
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(200);
  });

  it("401s a signed-out session on the company-EXEMPT routes too", async () => {
    // The exempt routes are exactly where a revoked device would otherwise
    // keep breathing: /v1/me still reads a profile, and the push-token routes
    // would keep a phone subscribed to customer messages.
    stubFetch(authorizeRoute(env, null, { revoked: true }));
    const res = await app.request("/v1/me", {}, env);
    expect(res.status).toBe(401);
  });

  it("returns 422 validation_failed for a non-UUID X-Company-Id without touching the network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await request({ "X-Company-Id": "not-a-uuid" });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: { code: "validation_failed", message: expect.any(String) },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns 422 validation_failed when the header is missing entirely", async () => {
    stubFetch();
    const res = await request();
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: { code: "validation_failed", message: expect.any(String) },
    });
  });

  it("skips the COMPANY half on the exempt routes (SPEC §7: GET /v1/me needs no company header)", async () => {
    const captured: CapturedRequest = {};
    stubFetch(authorizeRoute(env, null, { captured }));
    const res = await app.request("/v1/me", {}, env);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ companyId: null });
    // No company is named, so no membership is demanded — but the session
    // half still ran (#236).
    await expect(captured.request!.json()).resolves.toMatchObject({
      p_company_id: null,
      p_session_id: SESSION_ID,
    });
  });

  it("surfaces a PostgREST failure as a 500, never as an authorization result", async () => {
    // 4xx (not 5xx): supabase-js transparently retries 5xx GETs with backoff,
    // which is production-correct but would just slow this test down.
    stubFetch((url) =>
      url.pathname.startsWith("/rest/v1/rpc/api_authorize_request")
        ? Response.json(
            { message: "permission denied", code: "42501" },
            { status: 400 },
          )
        : undefined,
    );
    const res = await request({ "X-Company-Id": COMPANY_ID });
    expect(res.status).toBe(500);
  });
});

/**
 * #315: only these three have a RANK. `read_only` is deliberately absent — it
 * is a capability SET, not a rung — and the tests below pin that every rank
 * gate refuses it while the capability gates answer it precisely.
 */
const HIERARCHY = ["owner", "admin", "member"] as const;

describe("requireRole (SPEC §10 role matrix: owner ⊃ admin ⊃ member)", () => {
  function gateApp(actual: MemberRole | undefined, minimum: MemberRole) {
    const gated = new Hono<AppEnv>();
    gated.use("*", async (c, next) => {
      if (actual !== undefined) c.set("role", actual);
      await next();
    });
    gated.use("*", requireRole(minimum));
    gated.get("/action", (c) => c.json({ ok: true }));
    return gated;
  }

  const RANK: Record<(typeof HIERARCHY)[number], number> = {
    member: 1,
    admin: 2,
    owner: 3,
  };

  const roleCases = HIERARCHY.flatMap((minimum) =>
    HIERARCHY.map((actual) => {
      const allowed = RANK[actual] >= RANK[minimum];
      const name = `${actual} ${allowed ? "passes" : "is refused by"} requireRole('${minimum}')`;
      return [name, actual, minimum, allowed] as const;
    }),
  );

  it.each(roleCases)("%s", async (_name, actual, minimum, allowed) => {
    const res = await gateApp(actual, minimum).request("/action", {}, env);
    const deniedBody = { error: { code: "forbidden", message: expect.any(String) } };
    expect(res.status).toBe(allowed ? 200 : 403);
    await expect(res.json()).resolves.toEqual(allowed ? { ok: true } : deniedBody);
  });

  it("refuses when no role is attached at all (gate used without company context)", async () => {
    const res = await gateApp(undefined, "member").request("/action", {}, env);
    expect(res.status).toBe(403);
  });

  it("refuses a role that is not on the hierarchy at all", async () => {
    // #315: the presets that close the bookkeeper and read-only gaps are NOT
    // on the owner ⊃ admin ⊃ member line, and they must be refused by every
    // gate that has not yet been moved to its axis. That is what makes the
    // conversion safe to do a few routes at a time: an unconverted route can
    // never leak access to a role it was not written for.
    for (const minimum of HIERARCHY) {
      const res = await gateApp("read_only", minimum).request("/action", {}, env);
      expect(res.status, `requireRole('${minimum}')`).toBe(403);
    }
  });
});

describe("requireCapability (#315: the axis, not the rung)", () => {
  function capApp(actual: MemberRole | undefined, capability: Capability) {
    const gated = new Hono<AppEnv>();
    gated.use("*", async (c, next) => {
      if (actual !== undefined) c.set("role", actual);
      await next();
    });
    gated.use("*", requireCapability(capability));
    gated.get("/action", (c) => c.json({ ok: true }));
    return gated;
  }

  async function allows(role: MemberRole, capability: Capability) {
    const res = await capApp(role, capability).request("/action", {}, env);
    return res.status === 200;
  }

  it("answers billing exactly as the rank did, for the roles that exist today", async () => {
    // The conversion of the billing router is only behaviour-preserving if
    // this holds. It is the route-level twin of the equivalence test in
    // @loonext/shared.
    await expect(allows("owner", "billing.manage")).resolves.toBe(true);
    await expect(allows("admin", "billing.manage")).resolves.toBe(true);
    await expect(allows("member", "billing.manage")).resolves.toBe(false);
  });

  it("keeps the irreversible capability with the owner", async () => {
    await expect(allows("owner", "workspace.own")).resolves.toBe(true);
    await expect(allows("admin", "workspace.own")).resolves.toBe(false);
    await expect(allows("member", "workspace.own")).resolves.toBe(false);
  });

  it("lets every role that works the inbox see it", async () => {
    // Not every role: #315's bookkeeper preset is billing and NOT the inbox,
    // which is the entire reason it exists. Naming the exception here rather
    // than looping over MEMBER_ROLES keeps the claim true as roles are added.
    for (const role of [...HIERARCHY, "read_only"] as MemberRole[]) {
      await expect(allows(role, "conversations.read")).resolves.toBe(true);
    }
    await expect(allows("bookkeeper", "conversations.read")).resolves.toBe(false);
  });

  it("lets a bookkeeper manage billing and nothing else", async () => {
    // The case #315 names as the one currently forcing credential sharing.
    await expect(allows("bookkeeper", "billing.manage")).resolves.toBe(true);
    await expect(allows("bookkeeper", "workspace.access")).resolves.toBe(true);
    for (const cap of [
      "conversations.read",
      "conversations.send",
      "settings.manage",
      "team.manage",
      "contacts.bulk",
      "workspace.own",
    ] as Capability[]) {
      await expect(allows("bookkeeper", cap)).resolves.toBe(false);
    }
  });

  it("lets everyone but the observer text a customer", async () => {
    // #315: the read-only observer is exactly the gap between reading and
    // sending, and this is the route-level proof that the gap is real.
    for (const role of HIERARCHY) {
      await expect(allows(role, "conversations.send")).resolves.toBe(true);
    }
    await expect(allows("read_only", "conversations.send")).resolves.toBe(false);
    await expect(allows("read_only", "conversations.note")).resolves.toBe(false);
  });

  it("refuses when no role is attached at all", async () => {
    const res = await capApp(undefined, "billing.manage").request(
      "/action",
      {},
      env,
    );
    expect(res.status).toBe(403);
  });

  it("refuses a role the capability table has never heard of", async () => {
    const offLine = "auditor" as unknown as MemberRole;
    const res = await capApp(offLine, "billing.manage").request(
      "/action",
      {},
      env,
    );
    // Fail closed: a role with no entry carries no capabilities, so it is
    // refused until the table says otherwise.
    expect(res.status).toBe(403);
  });
});

/**
 * #347 acceptance: "cross-tenant access is asserted to fail by test, not by
 * inspection."
 *
 * The behavioural assertion is above, once — an active-member lookup that
 * comes back empty is a 403, at the single place tenancy is decided. Repeating
 * it per route would assert the same middleware thirty-three times and prove
 * nothing extra, because no route decides this for itself.
 *
 * What is NOT proven by that, and is proven here, is that nothing can BYPASS
 * it. Three ways it could, all of them silent:
 *
 *   1. a handler reads a company id out of the request instead of the context,
 *   2. a route joins the exempt list without anyone deciding to exempt it,
 *   3. a route is mounted where the middleware does not run.
 *
 * Each would leave every existing test green.
 */
describe("#347 — nothing bypasses the company context", () => {
  const API_SRC = join(import.meta.dirname, "..");

  function routeSources(): { path: string; source: string }[] {
    const found: { path: string; source: string }[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) continue;
        found.push({
          path: relative(API_SRC, full).replaceAll("\\", "/"),
          source: readFileSync(full, "utf8"),
        });
      }
    };
    walk(join(API_SRC, "routes"));
    return found;
  }

  it("never takes a company id from the request", () => {
    // The middleware's whole guarantee is that the scope is derived
    // server-side from a membership lookup. A handler that read `company_id`
    // out of a body or a query string would be scoping to a company the
    // caller merely NAMED — which is a cross-tenant read with a company_id in
    // it, so the #347 scope scan would pass it happily.
    const offenders: string[] = [];
    for (const { path, source } of routeSources()) {
      const patterns: [RegExp, string][] = [
        [/company_id\s*:\s*z\./, "a company_id field in a request schema"],
        [/req\.param\(\s*["'`]company_?[Ii]d["'`]/, "a company id path param"],
        [/req\.query\(\s*["'`]company_?[Ii]d["'`]/, "a company id query param"],
        [/body\.company_?[Ii]d/, "a company id read off the request body"],
      ];
      for (const [pattern, what] of patterns) {
        if (pattern.test(source)) offenders.push(`${path}: ${what}`);
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("pins the exempt routes, so a new one is a decision and not a slip", () => {
    // Every entry here is a route that runs with a JWT and NO company scope.
    // That is correct for all of them — they act on the caller's own person
    // rather than on a workspace — but it is exactly the list somebody would
    // append to in order to make a 422 go away.
    expect([...COMPANY_EXEMPT_ROUTES].toSorted()).toEqual(
      [
        "DELETE /v1/account",
        "DELETE /v1/device-push-tokens",
        "GET /v1/account/deletion-preview",
        "GET /v1/area-codes",
        "GET /v1/available-numbers",
        "GET /v1/invites/mine",
        "GET /v1/me",
        "PATCH /v1/me",
        "POST /v1/companies",
        "POST /v1/device-push-tokens",
        "POST /v1/invites/accept",
        "POST /v1/me/email/retry",
        "GET /v1/sessions",
        "POST /v1/sessions/revoke",
        // #314: the escape hatches. Every one of these is a route somebody
        // told "enrol in MFA" has to be able to reach, so exempting them is
        // what makes the enforcement gate safe rather than an outage.
        "GET /v1/mfa",
        "POST /v1/mfa/proof",
        "DELETE /v1/mfa",
        "POST /v1/mfa/recovery-codes",
        "POST /v1/mfa/recover",
        "POST /v1/company/reopen",
        // D337: a locked workspace refuses its own people, and this is how one of them
        // says who wrote to us.
        "POST /v1/recovery/vouch",
      ].toSorted(),
    );
  });

  it("registers the middleware before any /v1 route it must cover", () => {
    // Hono applies `app.use` to handlers registered AFTER it. A sub-app
    // mounted above the middleware line would answer with no company context
    // at all — and its handlers would read `c.get("companyId")` as undefined,
    // which scopes a query to nothing rather than refusing it.
    const index = readFileSync(join(API_SRC, "index.ts"), "utf8");
    const middlewareAt = index.indexOf('app.use("/v1/*", companyContext())');
    expect(middlewareAt, "companyContext() is not applied to /v1/*").toBeGreaterThan(-1);

    const firstMount = index.search(/app\.route\(\s*["'`]\/v1/);
    expect(firstMount, "no /v1 sub-app is mounted at all").toBeGreaterThan(-1);
    expect(
      middlewareAt,
      "a /v1 sub-app is mounted BEFORE companyContext() and so runs without it",
    ).toBeLessThan(firstMount);
  });
});

/**
 * #315 acceptance: "role reduction must reduce live session capability
 * immediately."
 *
 * It does, and by architecture rather than by a revocation step — which is both
 * stronger and easier to lose. The role is not a claim in the token; it is read
 * from `api_authorize_request` on EVERY request, so a demotion lands on the very
 * next call, with no session to terminate and nobody signed out.
 *
 * This test exists because that property is invisible in the code: nothing says
 * "do not cache the role", and putting it in the JWT is exactly the optimisation
 * somebody would reach for. A demoted admin would then keep admin powers until
 * their token expired, which is the failure #315 is about.
 */
describe("a role change lands on the next request, with no session to revoke", () => {
  it("refuses the same caller the moment their role is reduced", async () => {
    const gated = new Hono<AppEnv>();
    gated.use("*", async (c, next) => {
      c.set("userId", USER_ID);
      c.set("sessionId", SESSION_ID);
      c.set("aal", "aal1");
      await next();
    });
    gated.use("*", companyContext());
    gated.use("*", requireCapability("billing.manage"));
    gated.get("/v1/billing", (c) => c.json({ ok: true }));

    // ONE responder whose answer changes the way the database's would — same
    // caller, same session, nothing re-authenticated in between.
    let role = "admin";
    stubFetch((url) =>
      url.pathname.endsWith("/rpc/api_authorize_request")
        ? Response.json({
            session_revoked: false,
            session_new: false,
            member: { id: MEMBER_ID, role },
          })
        : undefined,
    );

    const before = await gated.request(
      "/v1/billing",
      { headers: { "X-Company-Id": COMPANY_ID } },
      env,
    );
    expect(before.status).toBe(200);

    // The owner demotes them.
    role = "read_only";

    const after = await gated.request(
      "/v1/billing",
      { headers: { "X-Company-Id": COMPANY_ID } },
      env,
    );
    expect(after.status).toBe(403);
  });
});
