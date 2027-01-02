/**
 * Integration tests for the mounted app (SPEC §7, §10, §11):
 * CORS → JWT → company context on /v1/*, /health outside the chain,
 * /webhooks/* mounted signature-authenticated and CORS-free, the full §7
 * route inventory, and the §11 cron map in lockstep with wrangler.jsonc.
 * Exercises the REAL exported app; only global fetch (JWKS + PostgREST) is
 * stubbed.
 */
import { readFileSync } from "node:fs";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { CRON_SCHEDULES } from "./crons/schedules";
import { runNumberHealthJob } from "./messaging/number-health";
import { runIdentityRetentionJob } from "./telnyx/identity-retention";
import {
  runContactRetentionJob,
  runMarketingContactRetentionJob,
} from "./marketing/contact-retention";
import { runAupSignalsJob } from "./messaging/aup-watch";
import { sendOpsSnapshot } from "./observability/ops-snapshot";
import { runRetentionEnforceJob } from "./workspace/retention-enforce";
import { runRetentionNoticeJob } from "./workspace/retention-notice";
import { startNextVisits } from "./crons/next-visits";
import { expirePaymentRequests } from "./crons/payment-requests";
import { sendAppNotices, sendSecondFactorNotices } from "./auth/account-notices";
import { closeEndedSessions } from "./auth/revoke-sessions";
import { sendWorkspaceMfaNotices } from "./auth/workspace-mfa-notices";
import { buildDataExports, pruneExpiredExports } from "./workspace/export";
import { runGraceJob } from "./billing/grace";
import { runLeadChaseJob } from "./notifications/lead-chase";
import { runFrontDeskJob } from "./messaging/front-desk";
import { runQuoteReminderJob } from "./messaging/quote-reminders";
import { runScheduledSendJob } from "./messaging/scheduled-send";
import { runPendingInboundNotifications } from "./notifications/pending-inbound";
import { runBatchFlush } from "./notifications/batch-flush";
import { runDailySummary } from "./notifications/daily-summary";
import { runEscalationSweep } from "./notifications/escalation-sweep";
import { notifyOnCallJob } from "./notifications/on-call-notice";
import { runSubscriptionReconcileJob } from "./billing/reconcile";
import { reconcileOptOuts } from "./messaging/opt-out-reconcile";
import { reconcileOutboundReceipts } from "./messaging/receipt-reconcile";
import { runOverageWarningJob } from "./billing/overage-warning";
import { runUsageAlertsJob } from "./billing/usage-alerts";
import { sweepDeletedAttachments } from "./attachments/sweep";
import { sweepUncreditedConversions } from "./billing/prepay";
import { sweepLouProposals } from "./ai/lou-sweep";
import { pruneAuditLog } from "./audit/retention";
import { pruneNotMeLinks, sweepStoppedWorkspaces } from "./auth/not-me";
import { doSupportWork } from "./auth/support-requests";
import { deleteDueAccounts } from "./routes/account";
import { pruneUserSessions } from "./auth/session-retention";
import { sweepAppCounts, sweepAppTokens } from "./connected-apps/sweeps";
import { prunePublicLinkAccess } from "./crons/retention-prunes";
import { purgeClosedWorkspaces } from "./workspace/purge";
import { purgeTrash } from "./trash/purge";
import { processCustomerErasures } from "./trash/customer-erasure";
import { geocodeContactsJob, geocodeTasksJob } from "./geocode/jobs";
import { retryInterruptedSends } from "./messaging/retry-interrupted";
import { notifyDueTasksJob } from "./tasks/due-notice";
import { notifyOverdueTasksJob } from "./tasks/overdue-notice";
import { notifyVisitsJob } from "./tasks/visit-notice";
import { runTaskRepeatsJob } from "./tasks/repeat-job";
import { runCalendarSyncJob } from "./calendar/worker";
import { sweepLiveUpdates } from "./live/outbox";
import { settleStoredFilesTotal } from "./storage/ceiling";
import { matchStoredFiles } from "./storage/match";
import { app, CRON_JOBS } from "./index";
import { publicApiRoutes } from "./routes/public-api";
import {
  failStuckOutboundSends,
  pruneWebhookEvents,
  pruneWidgetVerifications,
  reportUnreportedUsage,
  reportUnreportedVoiceUsage,
  sweepStaleCalls,
  sweepWebhookEvents,
} from "./messaging/crons";
import { sendWaitingEmails } from "./email/send";
import { runWebhookDisableEmails } from "./webhooks/disable-notice";
import { deliverStateTransitions } from "./analytics/state-transition-outbox";
import { deliverOutboundWebhooks, pruneWebhookDeliveries } from "./webhooks/outbound-deliver";
import { runReferralMonthsJob } from "./referrals/referrals";
import { composeRoutes } from "./routes/compose";
import { conversationsRoutes } from "./routes/conversations";
import { pollPortRequests } from "./telnyx/porting";
import { reconcileNumbers, sweepStuckProvisioning } from "./telnyx/provisioning";
import { reconcileTextEnablement } from "./telnyx/text-enablement";
import { reconcileVoiceEnablement } from "./telnyx/voice";
import {
  nudgeSoleProprietorOtp,
  pollRegistrations,
  retryCampaignAssignments,
} from "./telnyx/registration";
import { authorizeRoute, completeEnv, createTestAuth, jwksRoute, stubFetch } from "./test/support";
import type { CapturedRequest, TestAuth } from "./test/support";

const env = completeEnv();
const ORIGIN = env.APP_ORIGIN;
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";

let auth: TestAuth;

// Probe route registered behind the real /v1 chain so tests can observe the
// context the middleware attached. Module scope: Hono freezes its router on
// the first request.
app.get("/v1/__test__/context", (c) =>
  c.json({
    userId: c.get("userId"),
    companyId: c.get("companyId"),
    role: c.get("role"),
    memberId: c.get("memberId"),
  }),
);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("middleware order on /v1/* (CORS → JWT → company context)", () => {
  it("full chain: valid JWT + active membership reaches the handler with full context", async () => {
    const captured: CapturedRequest = {};
    stubFetch(jwksRoute(auth), authorizeRoute(env, { id: MEMBER_ID, role: "owner" }, { captured }));
    const res = await app.request(
      "/v1/__test__/context",
      {
        headers: {
          Authorization: `Bearer ${await auth.token()}`,
          "X-Company-Id": COMPANY_ID,
        },
      },
      env,
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      userId: auth.subject,
      companyId: COMPANY_ID,
      role: "owner",
      memberId: MEMBER_ID,
    });
    // The authorization probe carried the sub the JWT middleware verified —
    // proof that JWT ran before company context.
    await expect(captured.request!.json()).resolves.toMatchObject({
      p_user_id: auth.subject,
    });
  });

  it("JWT runs before company context: no token is 401 even with a valid X-Company-Id", async () => {
    stubFetch(); // neither JWKS nor PostgREST may be touched
    const res = await app.request(
      "/v1/__test__/context",
      { headers: { "X-Company-Id": COMPANY_ID } },
      env,
    );
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({
      error: { code: "unauthorized", message: expect.any(String) },
    });
  });

  it("company context runs after JWT: valid token without the header is 422", async () => {
    stubFetch(jwksRoute(auth));
    const res = await app.request(
      "/v1/__test__/context",
      { headers: { Authorization: `Bearer ${await auth.token()}` } },
      env,
    );
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: { code: "validation_failed", message: expect.any(String) },
    });
  });

  it("valid token but no membership is 403", async () => {
    stubFetch(jwksRoute(auth), authorizeRoute(env, null));
    const res = await app.request(
      "/v1/__test__/context",
      {
        headers: {
          Authorization: `Bearer ${await auth.token()}`,
          "X-Company-Id": COMPANY_ID,
        },
      },
      env,
    );
    expect(res.status).toBe(403);
  });

  it("/health stays outside the chain (no auth required)", async () => {
    stubFetch();
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      ok: true,
      capabilities: ["telnyx-partition-v1"],
    });
  });
});

describe("the address an AI app talks to, on the whole server", () => {
  // The real list holds no app that works there, so the real server has no such address, keys or no keys.
  const spelled = btoa(String.fromCharCode(...Uint8Array.from({ length: 32 }, (_, index) => (index * 7 + 31) % 256)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const withKeys = { ...env, APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": spelled }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };

  it.each([
    ["POST", "/mcp"],
    ["GET", "/mcp"],
    ["GET", "/.well-known/oauth-protected-resource/mcp"],
  ])("is not there yet: %s %s is any other missing route, and asks nothing of anything", async (method, path) => {
    const asked = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", asked);
    for (const settings of [env, withKeys]) {
      const res = await app.request(
        path,
        { method, headers: { Authorization: `Bearer lnx_app_${"a".repeat(43)}` } },
        settings,
      );
      expect(res.status).toBe(404);
      await expect(res.json()).resolves.toEqual({ error: { code: "not_found", message: "No such route." } });
      expect(res.headers.get("WWW-Authenticate")).toBeNull();
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("CORS (SPEC §7: exact origin, enumerated methods/headers, none on /webhooks/*)", () => {
  it("answers a preflight for the exact APP_ORIGIN without requiring auth", async () => {
    stubFetch(); // preflight must not hit JWT/JWKS at all
    const res = await app.request(
      "/v1/__test__/context",
      {
        method: "OPTIONS",
        headers: {
          Origin: ORIGIN,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,x-company-id",
        },
      },
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const methods = res.headers.get("access-control-allow-methods") ?? "";
    for (const method of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
      expect(methods).toContain(method);
    }
    const headers = res.headers.get("access-control-allow-headers") ?? "";
    for (const header of ["Authorization", "X-Company-Id", "Idempotency-Key", "Content-Type"]) {
      expect(headers).toContain(header);
    }
  });

  it("echoes the allowed origin on actual /v1 responses (even auth failures)", async () => {
    stubFetch();
    const res = await app.request("/v1/__test__/context", { headers: { Origin: ORIGIN } }, env);
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("refuses any other origin (no wildcard, no echo)", async () => {
    stubFetch();
    const preflight = await app.request(
      "/v1/__test__/context",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "POST",
        },
      },
      env,
    );
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();

    const actual = await app.request(
      "/v1/__test__/context",
      { headers: { Origin: "https://evil.example" } },
      env,
    );
    expect(actual.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("/webhooks/* authenticates by provider signature (not JWT) and carries no CORS headers", async () => {
    // Signature rejection is local crypto/header work: no JWKS, no PostgREST.
    stubFetch();
    for (const path of ["/webhooks/telnyx", "/webhooks/stripe"]) {
      // Unsigned POST → 400 from the route's own verify step. A 401 here
      // would mean the JWT chain leaked onto /webhooks/*; a 404 would mean
      // the route is not mounted.
      const post = await app.request(
        path,
        { method: "POST", headers: { Origin: ORIGIN }, body: "{}" },
        env,
      );
      expect(post.status).toBe(400);
      expect(post.headers.get("access-control-allow-origin")).toBeNull();

      // No CORS middleware on /webhooks/*: preflights find no handler and
      // never earn CORS headers (SPEC §7).
      const preflight = await app.request(
        path,
        {
          method: "OPTIONS",
          headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" },
        },
        env,
      );
      expect(preflight.status).toBe(404);
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
      expect(preflight.headers.get("access-control-allow-methods")).toBeNull();
    }
  });
});

describe("the public API's own path", () => {
  it("holds only the routes of its one router, so a bot is refused on every route nobody opened to it", () => {
    // routes/public-api-bot.test.ts asks every route of that router as a bot.
    // A second router under the same path would be a way round that walk.
    const own = new Set(publicApiRoutes.routes.map((route) => `${route.method} ${route.path}`));
    // Every route whose first part is "public", or could stand for it.
    const under = app.routes
      .filter((route) => /^\/?(?:public\b|[:*])/.test(route.path))
      .map((route) => `${route.method} ${route.path}`);
    expect(under.filter((route) => own.has(route)).length).toBeGreaterThanOrEqual(10);
    // The rest is what runs in front of every request, and nothing that answers one.
    expect([...new Set(under.filter((route) => !own.has(route)))]).toEqual(["ALL /*"]);
  });
});

describe("route inventory (SPEC §7: every built sub-app mounted under /v1)", () => {
  /** Registered (method, path) pairs, trailing slash normalized. */
  const registered = new Set(
    app.routes.map(
      (route) =>
        `${route.method} ${route.path !== "/" && route.path.endsWith("/") ? route.path.slice(0, -1) : route.path}`,
    ),
  );

  const EXPECTED: [string, string][] = [
    ["GET", "/health"],
    // me / companies
    ["GET", "/v1/me"],
    ["POST", "/v1/companies"],
    ["GET", "/v1/company"],
    ["PATCH", "/v1/company"],
    // billing
    ["POST", "/v1/billing/checkout"],
    ["POST", "/v1/billing/portal"],
    ["POST", "/v1/billing/change-plan"],
    ["GET", "/v1/usage"],
    // Lou (D267)
    ["POST", "/v1/lou/answers"],
    // calendar: member-owned management + public OAuth/provider callbacks
    ["GET", "/v1/calendar/connections"],
    ["POST", "/v1/calendar/connections/:provider/authorize"],
    ["POST", "/v1/calendar/connections/:provider/finish"],
    ["DELETE", "/v1/calendar/connections/:id"],
    ["GET", "/v1/calendar/attention"],
    ["GET", "/v1/calendar/attention/:id"],
    ["POST", "/v1/calendar/attention/:id/resolve"],
    ["GET", "/calendar/oauth/:provider/callback"],
    ["POST", "/calendar/webhooks/google"],
    ["POST", "/calendar/webhooks/microsoft"],
    // numbers
    ["GET", "/v1/numbers"],
    ["POST", "/v1/numbers/provision"],
    ["DELETE", "/v1/numbers/:id"],
    // registration
    ["GET", "/v1/registration"],
    ["PUT", "/v1/registration"],
    ["POST", "/v1/registration/submit"],
    ["POST", "/v1/registration/otp"],
    ["POST", "/v1/registration/otp/resend"],
    ["POST", "/v1/registration/enable-us"],
    // porting (port-in)
    ["POST", "/v1/port-requests/check"],
    ["POST", "/v1/port-requests"],
    ["GET", "/v1/port-requests"],
    ["GET", "/v1/port-requests/:id"],
    ["PUT", "/v1/port-requests/:id"],
    ["PUT", "/v1/port-requests/:id/documents"],
    ["POST", "/v1/port-requests/:id/resubmit"],
    ["POST", "/v1/port-requests/:id/cancel"],
    // keep-your-number text-enablement (hosted SMS)
    ["POST", "/v1/text-enablements"],
    ["GET", "/v1/text-enablements"],
    ["GET", "/v1/text-enablements/:id"],
    ["POST", "/v1/text-enablements/:id/cancel"],
    // conversations (compose owns the POST)
    ["POST", "/v1/conversations"],
    ["GET", "/v1/conversations"],
    ["GET", "/v1/conversations/:id"],
    ["PATCH", "/v1/conversations/:id"],
    ["GET", "/v1/conversations/:id/events"],
    ["POST", "/v1/conversations/:id/notes"],
    ["POST", "/v1/conversations/:id/read"],
    ["POST", "/v1/conversations/:id/tags"],
    ["DELETE", "/v1/conversations/:id/tags/:tag_id"],
    // #691: deletes and the Trash.
    ["DELETE", "/v1/messages/:id"],
    ["DELETE", "/v1/conversations/:id"],
    ["POST", "/v1/conversations/delete"],
    ["DELETE", "/v1/calls/:id"],
    ["DELETE", "/v1/calls/:id/voicemail"],
    ["GET", "/v1/trash"],
    ["POST", "/v1/trash/restore"],
    ["DELETE", "/v1/trash/:kind/:id"],
    // tasks (D17) — the checklist read shares the /conversations/:id space
    ["GET", "/v1/conversations/:id/tasks"],
    ["POST", "/v1/tasks"],
    ["GET", "/v1/tasks"],
    ["GET", "/v1/tasks/:id"],
    ["PATCH", "/v1/tasks/:id"],
    ["DELETE", "/v1/tasks/:id"],
    // attachments gallery (D21) — the union read shares /conversations/:id space
    ["GET", "/v1/conversations/:id/attachments"],
    // messages
    ["GET", "/v1/conversations/:id/messages"],
    ["POST", "/v1/messages/send"],
    ["POST", "/v1/messages/:id/retry"],
    // attachments (MMS signed-url + generic note/task upload/list/sign, D19)
    ["GET", "/v1/attachments/:id/url"],
    ["POST", "/v1/attachments"],
    ["GET", "/v1/attachments"],
    ["DELETE", "/v1/attachments/:id"],
    // contacts
    ["GET", "/v1/contacts"],
    ["GET", "/v1/contacts/export"],
    ["POST", "/v1/contacts"],
    ["GET", "/v1/contacts/:id"],
    ["PATCH", "/v1/contacts/:id"],
    ["DELETE", "/v1/contacts/:id"],
    ["POST", "/v1/contacts/import"],
    ["POST", "/v1/contacts/import-vcard"],
    ["POST", "/v1/contacts/:id/opt-out"],
    ["POST", "/v1/contacts/:id/opt-out/revoke"],
    // tags / templates / search
    ["GET", "/v1/tags"],
    ["PATCH", "/v1/tags/:id"],
    ["DELETE", "/v1/tags/:id"],
    ["GET", "/v1/templates"],
    ["POST", "/v1/templates"],
    ["PATCH", "/v1/templates/:id"],
    ["DELETE", "/v1/templates/:id"],
    ["GET", "/v1/search"],
    // team
    ["GET", "/v1/members"],
    ["PATCH", "/v1/members/:id"],
    ["DELETE", "/v1/members/:id"],
    ["GET", "/v1/invites"],
    ["POST", "/v1/invites"],
    ["DELETE", "/v1/invites/:id"],
    ["POST", "/v1/invites/accept"],
    // notifications
    ["GET", "/v1/notification-prefs"],
    ["PUT", "/v1/notification-prefs"],
    ["POST", "/v1/push-subscriptions"],
    ["DELETE", "/v1/push-subscriptions/:id"],
    // notifications read-model (D24) + for-you home (D23)
    ["GET", "/v1/notifications"],
    ["GET", "/v1/notifications/unread-count"],
    ["POST", "/v1/notifications/mark-all-read"],
    ["POST", "/v1/notifications/mark-read"],
    ["POST", "/v1/notifications/:id/read"],
    ["GET", "/v1/for-you"],
    // D142 ring beacons: every client drops a refused beacon silently, so an
    // unmounted route would lose all the evidence and say nothing
    ["POST", "/v1/ring-beacons"],
    // connected apps (D275): where an app gets its tokens, outside the /v1 chain
    ["GET", "/.well-known/oauth-authorization-server"],
    ["POST", "/oauth/token"],
    ["GET", "/oauth/authorize"],
    // where an AI app talks to us, and the document that says who issues its tokens
    ["GET", "/.well-known/oauth-protected-resource/mcp"],
    ["ALL", "/mcp"],
    // webhooks (unversioned, outside the /v1 chain)
    ["POST", "/webhooks/telnyx"],
    ["POST", "/webhooks/stripe"],
  ];

  it.each(EXPECTED)("%s %s is mounted", (method, path) => {
    expect(registered.has(`${method} ${path}`)).toBe(true);
  });

  it("POST /v1/conversations resolves to compose: the general router registers no competing handler", () => {
    // compose owns the outbound-first POST (SPEC §7) and is mounted first;
    // the general conversations router must not register the same route at
    // all, so there is no order-dependent shadowing to regress.
    const composeOwners = composeRoutes.routes.filter(
      (route) => route.method === "POST" && route.path === "/conversations",
    );
    const generalOwners = conversationsRoutes.routes.filter(
      (route) => route.method === "POST" && route.path === "/conversations",
    );
    expect(composeOwners.length).toBeGreaterThan(0);
    expect(generalOwners).toHaveLength(0);
    // And the mounted app carries exactly compose's registrations, nothing more.
    const appOwners = app.routes.filter(
      (route) => route.method === "POST" && route.path === "/v1/conversations",
    );
    expect(appOwners).toHaveLength(composeOwners.length);
  });
});

describe("scheduled jobs (SPEC §11: cron map ↔ wrangler.jsonc lockstep)", () => {
  /** The §11 schedule set, extracted from wrangler.jsonc's triggers block. */
  function wranglerCrons(): string[] {
    const raw = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const block = /"crons":\s*\[([\s\S]*?)\]/.exec(raw);
    if (!block) throw new Error("wrangler.jsonc has no crons block");
    return [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  }

  it("CRON_JOBS covers exactly the wrangler.jsonc schedule set", () => {
    expect(Object.keys(CRON_JOBS).toSorted()).toEqual(wranglerCrons().toSorted());
  });

  it("wrangler.jsonc carries exactly the §11 + porting schedules", () => {
    expect(wranglerCrons().toSorted()).toEqual(
      [
        "* * * * *", // #388 unanswered-lead escalation (2-min and 5-min rungs)
        "*/5 * * * *", // webhook sweeper
        "*/15 * * * *", // provisioning retry & reconcile
        "0 * * * *", // usage re-reporter (+ 80%/100% usage alerts)
        "30 * * * *", // sole-prop OTP nudge
        "20 * * * *", // contact geocoding backfill (D25)
        "40 * * * *", // task-address geocoding backfill (#214 Map fix)
        "25 * * * *", // #457 carrier daily-ceiling warning
        "0 13 * * *", // registration poller
        "10 13 * * *", // port reconcile & resume (PORTING.md §5.2)
        "0 14 * * *", // grace & release
        "0 15 * * *", // subscription reconcile
        "45 15 * * *", // opt-out reconciliation against the carrier (#331)
        "30 15 * * *", // webhook_events ledger retention
        "35 14 1-3 * *", // Monthly response-time recap, with two retry days
      ].toSorted(),
    );
  });

  /** The job functions on a schedule, in order. */
  const runs = (schedule: keyof typeof CRON_JOBS) => CRON_JOBS[schedule].map((entry) => entry.run);

  it("each schedule dispatches to the §11 job(s), by identity", () => {
    // #388: the only per-minute schedule in the product, and it carries one
    // job. The rungs are at two and five minutes, so a five-minute scan
    // cannot express the first one — rounding the reminder up to the deadline
    // it exists to beat would leave the feature named after a promise it no
    // longer keeps.
    // #233 joins it for the same reason: the feature sells a send at a named
    // wall-clock time, and on a five-minute scan "8:00am" would quietly mean
    // "some time before 8:05".
    //
    // ORDER: the ladder first. Both are cheap indexed lookups that usually
    // return nothing, so this is not the correctness constraint the
    // five-minute pair below is — but a scheduled send fans out to the CARRIER
    // while a chase only pushes to the crew's own phones, and putting the
    // slower, outward-facing job second keeps a Telnyx stall from eating into
    // the five-minute promise this schedule exists for.
    // #244 joins them, ordered before the scheduled send: it pushes only to
    // the crew's own phones, so a carrier stall must not eat into the grace
    // period an on-call member is being measured against.
    // #297 joins them between the two, for the same reason: it pushes only to
    // the crew's own phones, so the carrier-bound send goes last.
    expect(runs("* * * * *")).toEqual([
      sweepLiveUpdates,
      runLeadChaseJob,
      runEscalationSweep,
      notifyOnCallJob,
      runBatchFlush,
      runPendingInboundNotifications,
      runFrontDeskJob,
      runScheduledSendJob,
      doSupportWork,
    ]);
    // #411: the auto-retry runs BEFORE the fail-out, and the order is the
    // assertion — a row this declines must be failed out in the SAME tick
    // rather than waiting five minutes for the next one.
    // #243 runs last so a slow customer webhook cannot delay recovery jobs.
    expect(runs("*/5 * * * *")).toEqual([
      sweepWebhookEvents,
      retryInterruptedSends,
      failStuckOutboundSends,
      runQuoteReminderJob,
      sweepStuckProvisioning,
      runCalendarSyncJob,
      processCustomerErasures,
      runWebhookDisableEmails,
      sendWaitingEmails,
      sendSecondFactorNotices,
      sendAppNotices,
      closeEndedSessions,
      deliverStateTransitions,
      deliverOutboundWebhooks,
    ]);
    expect(runs("*/15 * * * *")).toEqual([
      buildDataExports,
      runDailySummary,
      notifyDueTasksJob,
      notifyOverdueTasksJob,
      notifyVisitsJob,
      runTaskRepeatsJob,
      reconcileNumbers,
      retryCampaignAssignments,
      sweepDeletedAttachments,
      // #583: finish a prepaid-year conversion whose credit never reached Stripe.
      // Money we took and have not given back, so it rides the reconcile trigger
      // rather than waiting for a daily one.
      sweepUncreditedConversions,
      reconcileTextEnablement,
      reconcileVoiceEnablement,
    ]);
    expect(runs("25 * * * *")).toContain(settleStoredFilesTotal);
    expect(runs("25 * * * *")).toEqual(
      expect.arrayContaining([sweepAppTokens, sweepStoppedWorkspaces, deleteDueAccounts]),
    );
    expect(runs("0 * * * *")).toEqual([
      sweepStaleCalls,
      reportUnreportedUsage,
      reportUnreportedVoiceUsage,
      runUsageAlertsJob,
      runOverageWarningJob,
      // #224: retires payment requests past their 14-day expiry, so a thread
      // stops showing "Waiting" for a link that no longer opens.
      expirePaymentRequests,
      startNextVisits,
      sendWorkspaceMfaNotices,
      reconcileOutboundReceipts,
      sendOpsSnapshot,
    ]);
    expect(runs("30 * * * *")).toEqual([nudgeSoleProprietorOtp]);
    expect(runs("20 * * * *")).toEqual([geocodeContactsJob]);
    expect(runs("40 * * * *")).toEqual([geocodeTasksJob]);
    expect(runs("0 13 * * *")).toEqual([
      pollRegistrations,
      // #235: per-number reputation, on the same daily trigger as the other
      // slow reconciles.
      runNumberHealthJob,
      // #303: each workspace's day of sending, day-scale by construction.
      runAupSignalsJob,
    ]);
    expect(runs("10 13 * * *")).toEqual([pollPortRequests]);
    expect(runs("0 14 * * *")).toEqual([runGraceJob]);
    expect(runs("0 15 * * *")).toEqual([runSubscriptionReconcileJob, runReferralMonthsJob]);
    // #331: our opt-out list against the carrier's.
    expect(runs("45 15 * * *")).toEqual([reconcileOptOuts]);
    // Both ledger retentions ride the same daily slot (#231).
    expect(runs("30 15 * * *")).toEqual([
      pruneWebhookEvents,
      matchStoredFiles,
      // #581: strangers' numbers and IPs from the website widget. Its prune
      // function shipped with the table, granted to service_role, and had no
      // caller anywhere — which is why this roster is asserted by identity
      // rather than by count.
      pruneWidgetVerifications,
      // #243: the outbound ledger, beside the inbound one for the same reason
      // #581 gave — the window is published, so a registered caller is what
      // makes it true rather than a claim.
      pruneWebhookDeliveries,
      pruneAuditLog,
      pruneUserSessions, // #236: dead and revoked device rows past 90 days
      pruneNotMeLinks,
      // #581: this existed, was granted and was documented, and was called by
      // nothing at all, while PERSONAL-DATA-INVENTORY.md published a 30-day
      // window for it. Registered here is what makes the published window true.
      prunePublicLinkAccess,
      // D275: what connected apps counted. Its tokens go hourly, see below.
      sweepAppCounts,
      // D267: what Lou proposed a month ago.
      sweepLouProposals,
      // #691: the Trash's 30 days, with the storage objects.
      purgeTrash,
      purgeClosedWorkspaces,
      pruneExpiredExports, // #378: expired exports are deleted, not just hidden
      // #381: SSN/SIN fragments from signups that never paid.
      runIdentityRetentionJob,
      // #340: marketing contact-form data, two windows.
      runContactRetentionJob,
      // #312: prospect consent records, also two windows. Beside #340 on purpose
      // because both are prospect data with no workspace behind them, and the
      // lesson of #340 was that such a table is easy to forget.
      runMarketingContactRetentionJob,
      // #284: the warning that precedes enforcement.
      runRetentionNoticeJob,
      // #284: and the enforcement, AFTER it. The SQL makes the notice a
      // precondition, so ordering them the other way would leave a workspace
      // eligible for a window it had not yet been told about.
      runRetentionEnforceJob,
    ]);
  });

  it("names every job distinctly, so an exception says which one failed", () => {
    const all = Object.values(CRON_JOBS).flatMap((entries) => entries.map((entry) => entry.key));
    expect(new Set(all).size, `duplicate job name among ${all.length} jobs`).toBe(all.length);
  });

  it("exports every Durable Object class wrangler binds, under its bound name", async () => {
    // wrangler resolves a DO class from `main`'s named exports, so a rename
    // here fails at deploy time, not in a build.
    const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const bound = [...wrangler.matchAll(/"class_name"\s*:\s*"(\w+)"/g)].map((match) => match[1]);
    expect(bound.length, "wrangler.jsonc binds no Durable Object at all").toBeGreaterThan(0);
    const worker = (await import("./index")) as Record<string, unknown>;
    for (const name of bound) {
      expect(
        worker[name],
        `wrangler binds "${name}" but the Worker exports no such name`,
      ).toBeTypeOf("function");
    }
  });

  it("exports nothing workerd refuses to boot with", async () => {
    // workerd reads every named export of the entry as a handler or a class;
    // a string or number there stops the Worker from starting at all.
    const worker = (await import("./index")) as Record<string, unknown>;
    for (const [name, value] of Object.entries(worker)) {
      expect(["function", "object"], name).toContain(typeof value);
      expect(value, name).not.toBeNull();
    }
  });

  it("keys CRON_JOBS by exactly the schedule list scheduled() accepts", () => {
    expect([...CRON_SCHEDULES].toSorted()).toEqual(wranglerCrons().toSorted());
    expect(Object.keys(CRON_JOBS).toSorted()).toEqual([...CRON_SCHEDULES].toSorted());
  });
});
