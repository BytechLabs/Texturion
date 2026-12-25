/**
 * #341 / D48 / D206 — closing a workspace and reopening it.
 *
 * Closing makes the customer's experience of deletion complete and immediate:
 * everybody signed out and billing stopped, while the number is held and the
 * erasure waits for the window. What these pin is that no external failure can
 * leave the workspace open, that nothing is reported as done that wasn't, and
 * that the owner gets back what was there.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { workspaceClosureRoutes } from "./workspace-closure";


const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const NUMBER_ID = "77777777-1111-4222-8333-444444444444";
const PURGE_AFTER = "2026-08-25T00:00:00+00:00";

interface StripeCall {
  method: string;
  path: string;
  body: Record<string, string>;
}

let auth: TestAuth;
const app = buildTestApp(workspaceClosureRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function closed(overrides: Record<string, unknown> = {}) {
  return {
    outcome: "closed",
    purge_after: PURGE_AFTER,
    user_ids: [auth.subject],
    phone_number_ids: [NUMBER_ID],
    stripe_subscription_id: "sub_live",
    ...overrides,
  };
}

function world(
  options: {
    role?: string;
    close?: Record<string, unknown>;
    /** #537 audit: does this owner hold an authenticator? */
    enrolled?: boolean;
    /** #537 audit: does the code they presented work? */
    codeAccepted?: boolean;
    subscription?: Record<string, unknown>;
    /** The other workspaces its member belongs to. */
    otherWorkspaces?: { company_id: string }[];
    /** The caller's own membership, as the reopening route reads it. */
    membership?: Record<string, unknown>;
  } = {},
): {
  sb: SupabaseStub;
  routes: FetchRoute[];
  telnyx: string[];
  stripe: StripeCall[];
  emails: { to: string[]; subject: string; text: string }[];
} {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, options.role ?? "owner"),
  );
  sb.on("POST", "/rest/v1/rpc/close_workspace", () => options.close ?? closed());
  sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
    sessions: 2,
    devices: 0,
    // #581/C7: the ids the route deletes at Telnyx. Returned rather than
    // counted so a failure there can name the credential.
    voice_credentials: ["cred-gone"],
  }));
  // #537 audit. No authenticator, so the emailed code is the path — and by default
  // the code presented is the right one.
  sb.on(
    "POST",
    "/rest/v1/rpc/user_has_verified_mfa",
    () => options.enrolled ?? false,
  );
  sb.on(
    "POST",
    "/rest/v1/rpc/api_use_ownership_code",
    () => options.codeAccepted ?? true,
  );
  sb.on(
    "GET",
    "/rest/v1/company_members",
    () => options.membership ?? options.otherWorkspaces ?? [],
  );
  sb.on("DELETE", "/rest/v1/push_subscriptions", () => new Response(null, { status: 204 }));
  sb.on("DELETE", "/rest/v1/device_push_tokens", () => new Response(null, { status: 204 }));
  sb.on("POST", "/rest/v1/audit_log", () => []);
  // #371: the owner to mail, and the workspace row that carries the address
  // across the 30-day window to the erasure receipt.
  sb.on("GET", new RegExp(`^/auth/v1/admin/users/${auth.subject}$`), () => ({
    id: auth.subject,
    email: "owner@acme.test",
  }));
  sb.on("PATCH", "/rest/v1/companies", () => [
    { name: "Acme Plumbing", purge_after: PURGE_AFTER },
  ]);

  const telnyx: string[] = [];
  const stripe: StripeCall[] = [];
  const telnyxRoute: FetchRoute = (url, request) => {
    if (url.hostname !== "api.telnyx.com") return undefined;
    telnyx.push(`${request.method} ${url.pathname}`);
    return new Response(null, { status: 200 });
  };
  const stripeRoute: FetchRoute = async (url, request) => {
    if (!url.href.includes("stripe")) return undefined;
    const body = Object.fromEntries(new URLSearchParams(await request.clone().text()));
    stripe.push({ method: request.method, path: url.pathname, body });
    return Response.json({ id: "sub_live", status: "active", schedule: null, ...options.subscription });
  };
  const emails: { to: string[]; subject: string; text: string }[] = [];
  const resendRoute: FetchRoute = async (url, request) => {
    if (url.href !== "https://api.resend.com/emails") return undefined;
    emails.push(
      await request.clone().json<{
        to: string[];
        subject: string;
        text: string;
      }>(),
    );
    return Response.json({ id: `email_${emails.length}` });
  };
  return {
    sb,
    routes: [sb.route, telnyxRoute, stripeRoute, resendRoute],
    telnyx,
    stripe,
    emails,
  };
}

/**
 * #537 audit: the route now asks for proof of identity. These tests are about the
 * teardown, so they satisfy it the way most owners will — no authenticator, so an
 * emailed code — and the gate itself is pinned separately below.
 */
async function close(
  routes: FetchRoute[],
  // `null` means send NO body — an explicit `undefined` would take the default,
  // which is how the first version of this quietly sent a code it meant to omit.
  body?: Record<string, unknown> | null,
) {
  const payload = body === undefined ? { confirmation_code: "123456" } : body;
  stubFetch(jwksRoute(auth), ...routes);
  return apiRequest(app, env, await auth.token(), "/v1/company", {
    method: "DELETE",
    companyId: COMPANY_ID,
    body: payload ?? undefined,
  });
}

describe("DELETE /v1/company (#341 phase 1)", () => {
  it("closes the workspace, ends access, holds the number and stops billing", async () => {
    const { sb, routes, stripe, telnyx } = world();
    const res = await close(routes);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      already_closed: false,
      purge_after: PURGE_AFTER,
      receipt_emailed: true,
    });
    // Giving a number up can't be undone, so it waits for the erasure.
    expect(telnyx.filter((call) => call.includes("phone_numbers"))).toEqual([]);

    // One transaction decides everything; the external steps follow it.
    expect(sb.find("POST", "/rest/v1/rpc/close_workspace")[0].body).toEqual({
      p_company_id: COMPANY_ID,
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(1);
    // The month already paid for stays, and nothing is collected while it is closed.
    expect(stripe.find(({ path }) => path === "/v1/subscriptions/sub_live" )?.method).toBe("GET");
    expect(stripe.at(-1)).toMatchObject({
      method: "POST",
      path: "/v1/subscriptions/sub_live",
      body: { cancel_at_period_end: "true", "pause_collection[behavior]": "keep_as_draft" },
    });

    // #231: the end of a business's account is the most consequential thing
    // anyone does here.
    const audit = sb.find("POST", "/rest/v1/audit_log")[0].body as Record<
      string,
      unknown
    >;
    expect(audit).toMatchObject({
      company_id: COMPANY_ID,
      action: "workspace.closed",
      target_type: "company",
      after: {
        purge_after: PURGE_AFTER,
        sessions_ended: 2,
        numbers_held: 1,
        plan_stopped: true,
      },
    });
  });

  it("cancels at once a plan with an overdue bill, which has nothing paid ahead", async () => {
    const { routes, stripe } = world({ subscription: { status: "past_due" } });
    expect((await close(routes)).status).toBe(200);
    expect(stripe.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/v1/subscriptions/sub_live",
    });
  });

  it("drops a scheduled plan change first, because Stripe won't end the plan otherwise", async () => {
    const { routes, stripe } = world({ subscription: { schedule: "sub_sched_1" } });
    expect((await close(routes)).status).toBe(200);
    expect(stripe.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "GET /v1/subscriptions/sub_live",
      "POST /v1/subscription_schedules/sub_sched_1/release",
      "POST /v1/subscriptions/sub_live",
    ]);
  });

  it("stays closed when Telnyx or Stripe fails, and records what did not happen", async () => {
    // A failure there must never leave the account open — the customer asked to leave.
    const { sb } = world();
    const failing: FetchRoute[] = [
      sb.route,
      (url) =>
        url.hostname === "api.telnyx.com"
          ? new Response("nope", { status: 503 })
          : undefined,
      (url) =>
        url.href.includes("stripe")
          ? new Response("nope", { status: 500 })
          : undefined,
    ];
    const res = await close(failing);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ already_closed: false });
    expect(
      (sb.find("POST", "/rest/v1/audit_log")[0].body as { after: unknown }).after,
    ).toMatchObject({ plan_stopped: false });
  });

  it("is idempotent: closing twice does not extend the window or re-tear-down", async () => {
    const { sb, routes } = world({
      close: { outcome: "already", purge_after: PURGE_AFTER },
    });
    const res = await close(routes);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      already_closed: true,
      purge_after: PURGE_AFTER,
      receipt_emailed: false,
    });
    // Nothing external ran a second time.
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/phone_numbers")).toHaveLength(0);
  });

  it("the same close applied twice cancels billing and mails the receipt once", async () => {
    // The RPC answers the way the database does: the first call closes the
    // workspace, every later one finds it already closed.
    let asked = 0;
    const { routes, stripe, emails } = world({
      get close() {
        asked += 1;
        return asked === 1 ? closed() : { outcome: "already", purge_after: PURGE_AFTER };
      },
    });

    expect((await close(routes)).status).toBe(200);
    expect(stripe.length).toBeGreaterThan(0);
    expect(emails).toHaveLength(1);
    const cancelled = stripe.length;

    expect((await close(routes)).status).toBe(200);
    expect(stripe, "billing was cancelled again").toHaveLength(cancelled);
    expect(emails, "the receipt was mailed again").toHaveLength(1);
  });

  it("keeps push for a member who is still in another workspace", async () => {
    // Push registrations are per person, not per workspace. Closing one must
    // not silence another workspace's customer messages on the same phone.
    const { sb, routes } = world({ otherWorkspaces: [{ company_id: "another-workspace" }] });
    await close(routes);

    expect(sb.find("DELETE", "/rest/v1/push_subscriptions")).toHaveLength(0);
    expect(sb.find("DELETE", "/rest/v1/device_push_tokens")).toHaveLength(0);
  });

  it("is the owner's alone — an admin cannot end the business's account", async () => {
    const { sb, routes } = world({ role: "admin" });
    const res = await close(routes);

    expect(res.status).toBe(403);
    expect(sb.find("POST", "/rest/v1/rpc/close_workspace")).toHaveLength(0);
  });

  it("404s a workspace that is not there rather than reporting success", async () => {
    const { routes } = world({ close: { outcome: "not_found" } });
    const res = await close(routes);
    expect(res.status).toBe(404);
  });

  describe("the receipt (#371)", () => {
    it("emails the owner what ended now, when the erasure runs, and that it can still be undone", async () => {
      const { sb, routes, emails } = world();
      const res = await close(routes);

      await expect(res.json()).resolves.toMatchObject({ receipt_emailed: true });
      expect(emails).toHaveLength(1);
      expect(emails[0].to).toEqual(["owner@acme.test"]);
      expect(emails[0].subject).toBe("Acme Plumbing is closed");

      const body = emails[0].text;
      // The date, spelled out. "30 days" is not a date, and the whole reason
      // this email exists is that the person has navigated away from the
      // screen that said one.
      expect(body).toContain("August 25, 2026");
      expect(body).toContain("Everyone on the crew is signed out");
      expect(body).toContain("phone number is held for you until then");
      expect(body).toContain("will not be charged again unless you reopen it");
      // docs/DELETION.md's "what survives" — in the email as well as on the
      // page, because a customer who learns it later learns it from us badly.
      expect(body).toContain("do-not-text list");
      expect(body).toContain("three years");
      expect(body).toContain("Sign in before August 25, 2026 to reopen it");

      // The address is written to the workspace, because 30 days from now the
      // members table is one of the things the purge will have deleted.
      const [patch] = sb.find("PATCH", "/rest/v1/companies");
      expect(patch.body).toEqual({ purge_receipt_email: "owner@acme.test" });

      expect(
        (sb.find("POST", "/rest/v1/audit_log")[0].body as { after: unknown })
          .after,
      ).toMatchObject({ receipt_emailed: true });
    });

    it("still closes the workspace when the email cannot be sent", async () => {
      // The customer asked to leave. A deletion that reversed itself because
      // Resend was down would be the far worse bug.
      const { sb, routes } = world();
      const failing = routes.map((route): FetchRoute => (url, request) =>
        url.href === "https://api.resend.com/emails"
          ? new Response("nope", { status: 500 })
          : route(url, request),
      );
      const res = await close(failing);

      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toMatchObject({
        already_closed: false,
        receipt_emailed: false,
      });
      // Closed regardless — and the audit row says the customer does not have
      // it in writing, which is the bit we owe them.
      expect(sb.find("POST", "/rest/v1/rpc/close_workspace")).toHaveLength(1);
      expect(
        (sb.find("POST", "/rest/v1/audit_log")[0].body as { after: unknown })
          .after,
      ).toMatchObject({ receipt_emailed: false });
    });

    it("does not re-send on a repeated close", async () => {
      const { routes, emails } = world({
        close: { outcome: "already", purge_after: PURGE_AFTER },
      });
      await close(routes);
      expect(emails).toEqual([]);
    });
  });
  // -------------------------------------------------------------------------
  // #537 audit: proof of identity, not just proof of role
  // -------------------------------------------------------------------------
  describe("the confirmation in front of it (#537)", () => {
    it("will not close a workspace on a role check alone", async () => {
      // The whole point. Being the owner is what a stolen session already is.
      const { sb, routes } = world();
      const res = await close(routes, null);

      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "confirmation_code_required" },
      });
      // And nothing happened: no teardown, no released number, no cancelled
      // subscription, no audit row claiming otherwise.
      expect(sb.find("POST", "/rest/v1/rpc/close_workspace")).toHaveLength(0);
      expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
    });

    it("says the same thing for a code that does not work", async () => {
      const { sb, routes } = world({ codeAccepted: false });
      const res = await close(routes, { confirmation_code: "000000" });

      expect(res.status).toBe(403);
      // One message for wrong, expired, spent and out of attempts — naming which
      // would say whether the digits were right.
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "confirmation_code_required" },
      });
      expect(sb.find("POST", "/rest/v1/rpc/close_workspace")).toHaveLength(0);
    });

    it("asks an owner who has an authenticator for THAT, not for an email", async () => {
      // Somebody holding a factor must never be offered the weaker path, or the
      // weaker path is the effective one for everybody — including an attacker.
      const { sb, routes } = world({ enrolled: true });
      const res = await close(routes, { confirmation_code: "123456" });

      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({
      // #581/#7: the code changed, the property did not. `mfa_challenge_required`
      // is the wall in front of the whole workspace; `mfa_reprove_required` is
      // "tap your authenticator for THIS act". The old assertion also passed for
      // the wrong reason — the gate returned early on aal2, which
      // `companyContext` has already forced for anybody enrolled, so the real
      // caller was never asked for anything.
        error: { code: "mfa_reprove_required" },
      });
      // The emailed code was not even consulted.
      expect(sb.find("POST", "/rest/v1/rpc/api_use_ownership_code")).toHaveLength(0);
      expect(sb.find("POST", "/rest/v1/rpc/close_workspace")).toHaveLength(0);
    });
  });
});

describe("POST /v1/company/reopen", () => {
  const LATER = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

  function closedWorld(
    options: {
      role?: string;
      company?: Record<string, unknown>;
      subscription?: Record<string, unknown>;
      reopen?: () => unknown;
      drafts?: Record<string, unknown>[];
      enrolled?: boolean;
    } = {},
  ) {
    const base = world({
      enrolled: options.enrolled,
      subscription: options.subscription,
      membership: {
        role: options.role ?? "owner",
        companies: {
          name: "Acme Plumbing",
          deleted_at: "2026-07-26T00:00:00+00:00",
          purge_after: LATER,
          subscription_status: "canceled",
          stripe_subscription_id: "sub_live",
          plan_returns_on_reopen: true,
          ...options.company,
        },
      },
    });
    const { sb } = base;
    sb.on(
      "POST",
      "/rest/v1/rpc/reopen_workspace",
      options.reopen ?? (() => ({ outcome: "reopened" })),
    );
    sb.on("POST", "/rest/v1/rpc/claim_number_allowance", () => ({
      applied: true,
      plan_known: true,
      restored: [{ id: NUMBER_ID, number_e164: "+14155557501" }],
      held: [],
    }));
    const invoiceRoute: FetchRoute = (url, request) => {
      if (!url.pathname.startsWith("/v1/invoices")) return undefined;
      base.stripe.push({ method: request.method, path: url.pathname, body: {} });
      if (request.method === "GET") {
        return Response.json({ object: "list", data: options.drafts ?? [], has_more: false });
      }
      return Response.json(
        url.pathname.endsWith("/pay")
          ? { id: "in_1", status: "paid", amount_paid: 420, currency: "usd" }
          : { id: "in_1", status: "open" },
      );
    };
    return { ...base, routes: [invoiceRoute, ...base.routes] };
  }

  async function reopen(routes: FetchRoute[]) {
    stubFetch(jwksRoute(auth), ...routes);
    return apiRequest(app, env, await auth.token(), "/v1/company/reopen", {
      method: "POST",
      companyId: COMPANY_ID,
    });
  }

  const running = {
    status: "active",
    items: {
      data: [{ id: "si_1", quantity: 1, price: { id: env.STRIPE_STARTER_PRICE_ID } }],
    },
  };

  it("waits for the second sign-in step", async () => {
    const { sb, routes, stripe } = closedWorld({ subscription: running, enrolled: true });
    const res = await reopen(routes);

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "mfa_challenge_required" } });
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")).toHaveLength(0);
    expect(stripe).toHaveLength(0);
  });

  it("puts the plan and the numbers back, and tells the owner by email", async () => {
    const { sb, routes, stripe, emails } = closedWorld({ subscription: running });
    const res = await reopen(routes);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ plan_running: true });
    expect(stripe.find(({ method }) => method === "POST")).toMatchObject({
      path: "/v1/subscriptions/sub_live",
      body: { cancel_at_period_end: "false", pause_collection: "" },
    });
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_plan_running: true,
      p_plan_ended_at: null,
    });
    expect(sb.find("POST", "/rest/v1/rpc/claim_number_allowance")).toHaveLength(1);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "workspace.reopened",
      after: { plan_running: true },
    });
    expect(emails[0].subject).toBe("Acme Plumbing is open again");
    expect(emails[0].text).toContain("Your plan carries on");
  });

  it("leaves a plan the owner had set to end still ending", async () => {
    const { routes, stripe } = closedWorld({
      subscription: running,
      company: { plan_returns_on_reopen: false },
    });
    expect((await reopen(routes)).status).toBe(200);
    expect(stripe.find(({ method }) => method === "POST")?.body).toEqual({ pause_collection: "" });
  });

  it("opens it without a plan when the paid month ran out, and charges what was held back", async () => {
    const endedAt = Date.parse("2026-08-01T00:00:00Z");
    const { sb, routes, emails } = closedWorld({
      subscription: { status: "canceled", ended_at: endedAt / 1000 },
      drafts: [{ id: "in_1", status: "draft" }],
    });
    const res = await reopen(routes);

    await expect(res.json()).resolves.toEqual({ plan_running: false });
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")[0].body).toMatchObject({
      p_plan_running: false,
      p_plan_ended_at: new Date(endedAt).toISOString(),
    });
    // The number comes back with the next plan, not before it.
    expect(sb.find("POST", "/rest/v1/rpc/claim_number_allowance")).toHaveLength(0);
    expect(emails[0].text).toContain("Your plan ended while it was closed");
    expect(emails[0].text).toContain("We charged $4.20 for extra texts and calls");
  });

  it("opens a workspace that never had a plan", async () => {
    const { routes, stripe } = closedWorld({ company: { stripe_subscription_id: null } });
    await expect((await reopen(routes)).json()).resolves.toEqual({ plan_running: false });
    expect(stripe).toEqual([]);
  });

  it("stops the plan again when the workspace could not be opened", async () => {
    const { routes, stripe } = closedWorld({
      subscription: running,
      reopen: () => ({ outcome: "too_late" }),
    });
    const res = await reopen(routes);

    expect(res.status).toBe(409);
    expect(stripe.at(-1)?.body).toMatchObject({ cancel_at_period_end: "true" });
  });

  it("refuses once the erasure is due, and touches nothing", async () => {
    const { sb, routes, stripe } = closedWorld({
      company: { purge_after: "2026-08-25T00:00:00+00:00" },
    });
    const res = await reopen(routes);

    expect(res.status).toBe(409);
    expect(stripe).toEqual([]);
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")).toHaveLength(0);
  });

  it("is the owner's alone", async () => {
    const { sb, routes } = closedWorld({ role: "admin" });
    expect((await reopen(routes)).status).toBe(403);
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")).toHaveLength(0);
  });

  it("answers a second press as done, without emailing twice", async () => {
    const { sb, routes, emails } = closedWorld({
      company: { deleted_at: null, purge_after: null, subscription_status: "active" },
    });
    await expect((await reopen(routes)).json()).resolves.toEqual({ plan_running: true });
    expect(sb.find("POST", "/rest/v1/rpc/reopen_workspace")).toHaveLength(0);
    expect(emails).toEqual([]);
  });
});
