/**
 * Team routes (SPEC §7, §10): members list, role changes (owner immutable),
 * deactivation, invites with the seat formula enforced at creation AND
 * acceptance, email-match rule on accept.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SELF_DOWNGRADE_REQUIRED_MESSAGE_KEY } from "@loonext/shared";

import { hashToken } from "../public-links/tokens";
import { apiRequest, buildTestApp, countResponse, membershipResponder, pgError, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, requireString, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { publicInviteRoutes, teamRoutes } from "./team";
import { EMAIL_URL, sentEmail } from "../test/email-support";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const TARGET_MEMBER_ID = "eeeeeeee-1111-4222-8333-444444444444";
/** #332: the workspace owner, who is asked to name a backup. */
const OWNER_USER_ID = "aaaaaaaa-1111-4222-8333-444444444401";
/** #276: where a leaver's open work is handed. */
const REASSIGN_TO = "cccccccc-1111-4222-8333-444444444444";
const INVITE_ID = "ffffffff-1111-4222-8333-444444444444";
const CREATE_INVITE_RPC = "/rest/v1/rpc/api_create_invite";
const FUTURE = new Date(Date.now() + 30 * 86_400_000).toISOString();

let auth: TestAuth;
const app = buildTestApp(teamRoutes);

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
  // #231: every membership change writes one audit row.
  sb.on("POST", "/rest/v1/audit_log", () => []);
  return sb;
}

/** The one #231 row a privileged action wrote, or a failure naming the count. */
function auditRow(sb: SupabaseStub): Record<string, unknown> {
  const writes = sb.find("POST", "/rest/v1/audit_log");
  expect(writes).toHaveLength(1);
  return writes[0].body as Record<string, unknown>;
}

/** Register plan + seat-count responders (HEAD count queries). */
function seatStub(
  sb: SupabaseStub,
  plan: string | null,
  activeMembers: number,
  pendingInvites: number,
  status = "active",
): void {
  sb.on("GET", "/rest/v1/companies", () => [{ plan, subscription_status: status }]);
  sb.on("HEAD", "/rest/v1/company_members", () => countResponse(activeMembers));
  sb.on("HEAD", "/rest/v1/invites", () => countResponse(pendingInvites));
}

function pendingInvite(overrides: Record<string, unknown> = {}) {
  return {
    id: INVITE_ID,
    company_id: COMPANY_ID,
    email: "new@crew.example",
    role: "member",
    invited_by: auth.subject,
    expires_at: FUTURE,
    accepted_at: null,
    revoked_at: null,
    created_at: "2026-07-01T00:00:00+00:00",
    ...overrides,
  };
}

function stubInviteCreation(sb: SupabaseStub, previousExpiration: string | null = null) {
  sb.on("POST", CREATE_INVITE_RPC, ({ body }) => {
    const args = body as Record<string, unknown>;
    return {
      outcome: "created",
      invite: pendingInvite({ email: args.p_email, role: args.p_role, note: args.p_note }),
      previous_invite: previousExpiration
        ? { expires_at: previousExpiration, invited_by: auth.subject, role: "member", note: null, last_resent_at: null }
        : null,
    };
  });
}

function authUser(overrides: Record<string, unknown> = {}) {
  return {
    id: auth.subject,
    aud: "authenticated",
    email: "new@crew.example",
    email_confirmed_at: "2026-07-01T00:00:00+00:00",
    created_at: "2026-07-01T00:00:00+00:00",
    ...overrides,
  };
}

function stubNewAuthInvite(sb: SupabaseStub) {
  sb.on("POST", "/auth/v1/admin/generate_link", () => ({
    ...authUser(),
    hashed_token: "invite-hash-for-test",
    verification_type: "invite",
  }));
}

describe("GET /v1/members", () => {
  it("merges profiles into the member list for any member", async () => {
    const sb = stubWithRole("member");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("select")?.includes("deactivated_at")
        ? [
            {
              id: MEMBER_ID,
              user_id: auth.subject,
              role: "owner",
              deactivated_at: null,
              created_at: "2026-06-01T00:00:00+00:00",
            },
          ]
        : undefined,
    );
    sb.on("GET", "/rest/v1/profiles", () => [
      { user_id: auth.subject, display_name: "Casey" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/members", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const responseBody = await res.json();
    expect(responseBody).toEqual({
      data: [
        expect.objectContaining({
          id: MEMBER_ID,
          user_id: auth.subject,
          role: "owner",
          display_name: "Casey",
        }),
      ],
      next_cursor: null,
    });
  });
});

describe("POST /v1/invites (O/A + seat formula)", () => {
  it("403s a plain member", async () => {
    const sb = stubWithRole("member");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });
    expect(res.status).toBe(403);
  });

  it.each(["workspace", "inviter"])("refuses a burst from the %s before sending mail", async (exhausted) => {
    const sb = stubWithRole("owner");
    const limit = vi.fn(async ({ key }: { key: string }) => ({ success: !key.startsWith(`${exhausted}:`) }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, { ...env, INVITE_RATE_LIMITER: { limit } }, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });

    expect(res.status).toBe(429);
    expect(limit.mock.calls.map(([input]) => input.key)).toEqual([
      `workspace:${COMPANY_ID}`,
      `inviter:${auth.subject}`,
    ]);
    expect(sb.find("POST", CREATE_INVITE_RPC)).toEqual([]);
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toEqual([]);
  });

  it.each(["daily_limit", "revoke_cooldown"])("returns 429 for the %s without sending mail", async (outcome) => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 2, 0);
    sb.on("POST", CREATE_INVITE_RPC, () => ({ outcome }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });

    expect(res.status).toBe(429);
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toEqual([]);
  });

  it("doesn't email anybody for a workspace without an active plan", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, null, 1, 0, "incomplete");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });

    await expect(res.json()).resolves.toMatchObject({
      error: { code: "subscription_inactive", message_key: "apiRefusals.teamInviteNeedsPlan" },
    });
    expect(sb.find("POST", CREATE_INVITE_RPC)).toEqual([]);
  });

  it("409s when active members + pending invites would exceed plan seats", async () => {
    // Starter = 3 seats; 2 active + 1 pending = full (a 4th would exceed).
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 2, 1);
    sb.on("POST", CREATE_INVITE_RPC, () => ({ outcome: "seat_limit", active: 2, pending: 1 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "fourth@crew.example", role: "member" },
    });
    expect(res.status).toBe(409);
    const responseBody = await res.json();
    expect(responseBody).toEqual({
      error: {
        code: "conflict",
        message: expect.stringContaining("Seat limit"),
        message_key: "apiRefusals.teamInviteSeatLimit",
        message_vars: { active: "2", pending: "1", plan: "Starter", seats: "3" },
      },
    });
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toHaveLength(0);
  });

  it("409s at the Pro seat cap (15); unlimited is the Enterprise tier, not Pro", async () => {
    // Pro = 15 seats; 14 active + 1 pending = full (a 16th would exceed).
    const sb = stubWithRole("owner");
    seatStub(sb, "pro", 14, 1);
    sb.on("POST", CREATE_INVITE_RPC, () => ({ outcome: "seat_limit", active: 14, pending: 1 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "sixteenth@crew.example", role: "member" },
    });
    expect(res.status).toBe(409);
    const responseBody = await res.json();
    expect(responseBody).toEqual({
      error: {
        code: "conflict",
        message: expect.stringContaining("15 seats"),
        message_key: "apiRefusals.teamInviteSeatLimit",
        message_vars: { active: "14", pending: "1", plan: "Pro", seats: "15" },
      },
    });
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toHaveLength(0);
  });

  it("sends one branded invite with the Supabase token hash and workspace language", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/companies", () => [
      { plan: "starter", subscription_status: "active", name: "Pine Plumbing", locale: "fr-CA" },
    ]);
    sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Ana" }]);
    seatStub(sb, "starter", 2, 0);
    stubInviteCreation(sb);
    stubNewAuthInvite(sb);
    const mail = emailCapture();
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member", note: "Bienvenue <Ana>!" },
    });
    expect(res.status).toBe(201);
    // The email went out — the UI shows the plain "Invite sent" confirmation.
    await expect(res.json()).resolves.toMatchObject({ email_sent: true });

    const [insert] = sb.find("POST", CREATE_INVITE_RPC);
    expect(insert.body).toEqual({
      p_company_id: COMPANY_ID,
      p_email: "new@crew.example",
      p_role: "member",
      p_note: "Bienvenue <Ana>!",
      p_invited_by: auth.subject,
      p_plan: "starter",
      p_seats: 3,
      p_token_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      p_name: null,
    });
    const generated = sb.find("POST", "/auth/v1/admin/generate_link");
    expect(generated.map((call) => call.body)).toEqual([
      { type: "invite", email: "new@crew.example", data: { locale: "fr-CA" } },
    ]);
    expect(mail.calls).toHaveLength(1);
    expect(mail.calls[0]).toMatchObject({
      to: ["new@crew.example"],
      subject: "Ana vous invite à rejoindre Pine Plumbing sur Loonext",
      text: expect.stringContaining("Vous avez 7 jours pour rejoindre l’espace de travail."),
      html: expect.stringContaining("Bienvenue &lt;Ana&gt;!"),
    });
    expect(mail.calls[0].html).toContain('<html lang="fr-CA">');
    expect(mail.calls[0].text).toContain("Si le lien expire");
    expect(mail.calls[0].text).toContain("Ce message de service concerne votre compte Loonext.");
    const href = /https?:\/\/[^\s]+/.exec(String(mail.calls[0].text))?.[0];
    expect(href).toBeDefined();
    const link = new URL(href!);
    expect(link.pathname).toBe("/auth/confirm");
    expect(Object.fromEntries(link.searchParams)).toEqual({
      token_hash: "invite-hash-for-test",
      type: "invite",
      next: `/invite/${INVITE_ID}`,
    });
  });

  it("makes a link to pass on when there is no email, and keeps only its hash", async () => {
    const sb = stubWithRole("admin");
    seatStub(sb, "starter", 2, 0);
    stubInviteCreation(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { role: "member", name: " Jake " },
    });

    expect(res.status).toBe(201);
    const body = await res.json<{ link: string; email: string; kind: string }>();
    expect(body).toMatchObject({ email: "", kind: "link", email_sent: false });
    const token = new URL(body.link).pathname.replace("/invite/", "");
    const [insert] = sb.find("POST", CREATE_INVITE_RPC);
    expect(insert.body).toMatchObject({ p_email: null, p_name: "Jake", p_token_hash: await hashToken(token) });
    expect(JSON.stringify(sb.calls.map((call) => call.body))).not.toContain(token);
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toEqual([]);
  });

  it("keeps the numbers chosen for somebody, and lets them be changed until they join", async () => {
    const numbers = { "3b000000-0000-4000-8000-0000000000f1": "none" };
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 2, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/invites", () => [{ email: null, name: "Jake", role: "member" }]);
    sb.on("PATCH", "/rest/v1/invites", ({ body }) => [pendingInvite({ email: null, ...(body as object) })]);
    stubFetch(jwksRoute(auth), sb.route);

    const made = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST", companyId: COMPANY_ID, body: { role: "member", name: "Jake", numbers },
    });
    await expect(made.json()).resolves.toMatchObject({ numbers });
    const changed = await apiRequest(app, env, await auth.token(), `/v1/invites/${INVITE_ID}`, {
      method: "PATCH", companyId: COMPANY_ID, body: { numbers: {} },
    });
    await expect(changed.json()).resolves.toMatchObject({ role: "member", numbers: {} });
    expect(sb.find("PATCH", "/rest/v1/invites").map((call) => call.body)).toEqual([{ numbers }, { numbers: {} }]);
    expect(sb.find("POST", "/rest/v1/audit_log").map((call) => call.body)).toMatchObject([
      { action: "member.invite_link_made" }, { action: "member.invite_numbers_changed", after: { name: "Jake" } },
    ]);

    const nothing = await apiRequest(app, env, await auth.token(), `/v1/invites/${INVITE_ID}`, {
      method: "PATCH", companyId: COMPANY_ID, body: {},
    });
    expect(nothing.status).toBe(422);
  });

  it("makes no link without a name to tell it by", async () => {
    const sb = stubWithRole("owner");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST", companyId: COMPANY_ID, body: { role: "member" },
    });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ error: { message_key: "apiRefusals.teamLinkNeedsName" } });
    expect(sb.find("POST", CREATE_INVITE_RPC)).toEqual([]);
  });

  it("gives an admin's invite no link", async () => {
    const sb = stubWithRole("owner");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { role: "admin" },
    });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({
      error: { message_key: "apiRefusals.teamAdminInviteNeedsEmail" },
    });
    expect(sb.find("POST", CREATE_INVITE_RPC)).toEqual([]);
  });

  it("#521 carries the inviter's note onto the invite row", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "pro", 2, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/profiles", () => []);
    stubNewAuthInvite(sb);
    stubFetch(jwksRoute(auth), sb.route, emailCapture().route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: {
        email: "dave@crew.example",
        role: "member",
        note: "Dave covers the north side while Priya is on leave.",
      },
    });
    expect(res.status).toBe(201);
    expect(
      (sb.find("POST", CREATE_INVITE_RPC)[0].body as Record<string, unknown>).p_note,
    ).toBe("Dave covers the north side while Priya is on leave.");
  });

  it("#521 treats a blank note as no note at all", async () => {
    // "Left blank" and "typed spaces" have to be the same thing downstream:
    // the email decides whether to render a paragraph by asking whether there
    // IS a note, and an empty string would answer yes and print an empty quote.
    for (const note of ["", "   ", null]) {
      const sb = stubWithRole("owner");
      seatStub(sb, "pro", 2, 0);
      stubInviteCreation(sb);
      sb.on("GET", "/rest/v1/profiles", () => []);
      stubNewAuthInvite(sb);
      stubFetch(jwksRoute(auth), sb.route, emailCapture().route);
      const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
        method: "POST",
        companyId: COMPANY_ID,
        body: { email: "blank@crew.example", role: "member", note },
      });
      expect(res.status, JSON.stringify(note)).toBe(201);
      expect(
        (sb.find("POST", CREATE_INVITE_RPC)[0].body as Record<string, unknown>).p_note,
        JSON.stringify(note),
      ).toBeNull();
    }
  });

  it("#521 422s a note past the column's cap", async () => {
    // The check constraint would refuse it anyway, but as a 500 nobody can act
    // on. 422 names the field while the owner still has what they typed.
    const sb = stubWithRole("owner");
    seatStub(sb, "pro", 2, 0);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "long@crew.example", role: "member", note: "x".repeat(501) },
    });
    expect(res.status).toBe(422);
    expect(sb.find("POST", CREATE_INVITE_RPC)).toHaveLength(0);
  });

  /** Capture route for the direct send (#109 existing-account branch). */
  function emailCapture(status = 200) {
    const calls: Record<string, unknown>[] = [];
    const route: FetchRoute = async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      calls.push(await sentEmail(request));
      return Response.json(
        status === 200 ? { MessageId: "email_1" } : { message: "smtp down" },
        { status },
      );
    };
    return { route, calls };
  }

  it("#109: an already-registered email gets a DIRECT email invite (email_sent:true)", async () => {
    const sb = stubWithRole("owner");
    // The companies responder carries `name` for the email copy; it also serves
    // the plan read (registered before seatStub's, so it wins).
    sb.on("GET", "/rest/v1/companies", () => [
      { plan: "pro", subscription_status: "active", name: "Acme Plumbing" },
    ]);
    seatStub(sb, "pro", 4, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("POST", "/auth/v1/admin/generate_link", () =>
      Response.json(
        {
          code: 422,
          error_code: "email_exists",
          msg: "A user with this email address has already been registered",
        },
        { status: 422 },
      ),
    );
    const mail = emailCapture();
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "admin" },
    });
    expect(res.status).toBe(201);
    // GoTrue 422s an existing account and emails NOTHING — the route now sends
    // the invite itself instead of telling the inviter to hand-deliver a link.
    await expect(res.json()).resolves.toMatchObject({ email_sent: true });
    expect(sb.find("DELETE", "/rest/v1/invites")).toHaveLength(0);

    expect(mail.calls).toHaveLength(1);
    const email = mail.calls[0] as {
      to: string[];
      subject: string;
      text: string;
      html: string;
    };
    expect(email.to).toEqual(["new@crew.example"]);
    expect(email.subject).toBe(
      "You've been invited to join Acme Plumbing on Loonext",
    );
    // The in-app accept link — the same page the Copy-link button shares.
    expect(email.text).toContain(`${env.APP_ORIGIN}/invite/${INVITE_ID}`);
    expect(email.html).toContain(`${env.APP_ORIGIN}/invite/${INVITE_ID}`);
    expect(email.text).toContain("You have 7 days to join the workspace.");
  });

  it("#109: the direct send failing degrades to email_sent:false — invite kept (Copy link covers it)", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "pro", 4, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("POST", "/auth/v1/admin/generate_link", () =>
      Response.json(
        { code: 422, error_code: "email_exists", msg: "already registered" },
        { status: 422 },
      ),
    );
    const mail = emailCapture(400);
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "admin" },
    });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ email_sent: false });
    // NO rollback: unlike the new-user failure, the invite stays actionable
    // via Copy link.
    expect(sb.find("DELETE", "/rest/v1/invites")).toHaveLength(0);
  });

  it("rolls the invite row back when the email send fails outright", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 1, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/profiles", () => []);
    stubNewAuthInvite(sb);
    sb.on("DELETE", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route, emailCapture(400).route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });
    expect(res.status).toBe(500);
    const [rollback] = sb.find("DELETE", "/rest/v1/invites");
    expect(rollback.url.searchParams.get("id")).toBe(`eq.${INVITE_ID}`);
  });

  it("releases the reserved seat when Supabase rejects a new invite with a validation error", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 1, 0);
    stubInviteCreation(sb);
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("POST", "/auth/v1/admin/generate_link", () =>
      Response.json(
        { code: 422, error_code: "validation_failed", msg: "Email is invalid" },
        { status: 422 },
      ),
    );
    sb.on("DELETE", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    const mail = emailCapture();
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const response = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });

    expect(response.status).toBe(500);
    expect(mail.calls).toHaveLength(0);
    expect(sb.find("DELETE", "/rest/v1/invites")).toHaveLength(1);
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
  });

  it("409s a duplicate pending invite; 422s owner role and bad email", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 1, 0);
    sb.on("POST", CREATE_INVITE_RPC, () => ({ outcome: "duplicate" }));
    stubFetch(jwksRoute(auth), sb.route);

    const dup = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "member" },
    });
    expect(dup.status).toBe(409);
    await expect(dup.json()).resolves.toMatchObject({
      error: { message_key: "apiRefusals.inviteAlreadyPending" },
    });
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toEqual([]);

    for (const body of [
      { email: "new@crew.example", role: "owner" },
      { email: "not-an-email", role: "member" },
    ]) {
      const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
        method: "POST",
        companyId: COMPANY_ID,
        body,
      });
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
  });

  it("refreshes an expired invite in place and delivers a new confirmation link", async () => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 1, 0);
    stubInviteCreation(sb, "2020-01-01T00:00:00Z");
    sb.on("GET", "/rest/v1/profiles", () => []);
    // The first invite's choice of numbers does not outlive it.
    sb.on("PATCH", "/rest/v1/invites", ({ body }) => {
      expect(body).toEqual({ numbers: {} });
      return new Response(null, { status: 204 });
    });
    stubNewAuthInvite(sb);
    const mail = emailCapture();
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      method: "POST",
      companyId: COMPANY_ID,
      body: { email: "new@crew.example", role: "bookkeeper" },
    });

    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ id: INVITE_ID, role: "bookkeeper", email_sent: true });
    expect(mail.calls).toHaveLength(1);
    expect(mail.calls[0].text).toContain(`%2Finvite%2F${INVITE_ID}`);
  });

  it.each([200, 400])("resends an invite and handles provider status %s", async (status) => {
    const sb = stubWithRole("owner");
    seatStub(sb, "starter", 1, 2);
    const original = {
      expires_at: "2020-01-01T00:00:00Z",
      invited_by: auth.subject,
      role: "bookkeeper",
      note: "Welcome to the crew.",
      last_resent_at: null,
    };
    sb.on("POST", CREATE_INVITE_RPC, ({ body }) => {
      expect(body).toMatchObject({ p_resend_invite_id: INVITE_ID, p_email: null, p_role: null });
      return {
        outcome: "created",
        invite: pendingInvite({ role: original.role, note: original.note }),
        previous_invite: original,
      };
    });
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    stubNewAuthInvite(sb);
    const mail = emailCapture(status);
    stubFetch(jwksRoute(auth), sb.route, mail.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/invites/${INVITE_ID}/resend`, {
      method: "POST",
      companyId: COMPANY_ID,
    });
    expect(mail.calls[0].text).toContain(original.note);
    const resent = status === 200;
    expect(response.status).toBe(resent ? 200 : 500);
    const body = await response.json<{ id?: string; email_sent?: boolean }>();
    expect(body.id).toBe(resent ? INVITE_ID : undefined);
    expect(body.email_sent).toBe(resent ? true : undefined);
    const rollback = sb.find("PATCH", "/rest/v1/invites");
    expect(rollback.map((call) => call.body)).toEqual(resent ? [] : [original]);
    expect(rollback.map((call) => call.url.searchParams.get("expires_at"))).toEqual(resent ? [] : [`eq.${FUTURE}`]);
    expect(sb.find("POST", "/rest/v1/audit_log").map((call) => call.body)).toMatchObject(
      resent ? [{ action: "member.invite_resent", target_id: INVITE_ID }] : [],
    );
  });

  it.each([["member", 403], ["owner", 429]])("blocks a resend from %s before emailing", async (role, status) => {
    const sb = stubWithRole(role);
    seatStub(sb, "starter", 1, 1);
    sb.on("POST", CREATE_INVITE_RPC, () => ({ outcome: "resend_limit" }));
    stubFetch(jwksRoute(auth), sb.route);

    const response = await apiRequest(app, env, await auth.token(), `/v1/invites/${INVITE_ID}/resend`, {
      method: "POST",
      companyId: COMPANY_ID,
    });
    expect(response.status).toBe(status);
    expect(sb.find("POST", "/auth/v1/admin/generate_link")).toHaveLength(0);
  });
});

describe("GET /v1/invites/mine (company-exempt, #109)", () => {
  function mineStub(
    user: Record<string, unknown>,
    invites: Record<string, unknown>[],
  ): SupabaseStub {
    const sb = supabaseStub(env);
    sb.on(
      "GET",
      new RegExp(`^/auth/v1/admin/users/${auth.subject}$`),
      () => user,
    );
    sb.on("GET", "/rest/v1/invites", () => invites);
    return sb;
  }

  it("lists the caller's pending invites, matched on the confirmed email, with the company name", async () => {
    const sb = mineStub(authUser(), [
      { ...pendingInvite(), companies: { name: "Acme Plumbing" } },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    // Company-exempt: no X-Company-Id header.
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites/mine", {
      companyId: null,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { id: string; company_name: string | null; companies?: unknown }[];
    }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: INVITE_ID,
      company_id: COMPANY_ID,
      company_name: "Acme Plumbing",
    });
    // The embed is flattened — the raw join artifact never leaks.
    expect(body.data[0].companies).toBeUndefined();

    // PENDING-only + the caller's email, matched at the DB (citext).
    const q = sb.find("GET", "/rest/v1/invites")[0].url.searchParams;
    expect(q.get("email")).toBe("eq.new@crew.example");
    expect(q.get("accepted_at")).toBe("is.null");
    expect(q.get("revoked_at")).toBe("is.null");
    expect(q.get("expires_at")).toMatch(/^gt\./);
    expect(q.get("select")).toContain("companies(name)");
  });

  it("an UNCONFIRMED email matches nothing — no invites query at all", async () => {
    const sb = mineStub(authUser({ email_confirmed_at: null }), [
      { ...pendingInvite(), companies: { name: "Acme Plumbing" } },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/invites/mine", {
      companyId: null,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [] });
    expect(sb.find("GET", "/rest/v1/invites")).toHaveLength(0);
  });
});

describe("POST /v1/invites/accept (company-exempt)", () => {
  function acceptStub(
    invite: Record<string, unknown> | null,
    user: Record<string, unknown>,
    seats: { plan: string | null; active: number; pending: number },
  ): SupabaseStub {
    const sb = supabaseStub(env);
    sb.on("GET", "/rest/v1/invites", () => (invite ? [invite] : []));
    sb.on(
      "GET",
      new RegExp(`^/auth/v1/admin/users/${auth.subject}$`),
      () => user,
    );
    sb.on("GET", "/rest/v1/companies", () => [{ plan: seats.plan }]);
    sb.on("HEAD", "/rest/v1/company_members", () => countResponse(seats.active));
    sb.on("HEAD", "/rest/v1/invites", () => countResponse(seats.pending));
    return sb;
  }

  it("creates the membership + notification_prefs, stamps accepted_at", async () => {
    const sb = acceptStub(pendingInvite(), authUser(), {
      plan: "starter",
      active: 2,
      pending: 1, // this invite itself
    });
    sb.on("POST", "/rest/v1/company_members", (call) => [
      {
        id: TARGET_MEMBER_ID,
        ...(call.body as Record<string, unknown>),
        deactivated_at: null,
        created_at: "2026-07-01T00:00:00+00:00",
      },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(201);
    const responseBody = await res.json();
    expect(responseBody).toMatchObject({
      company_id: COMPANY_ID,
      user_id: auth.subject,
      role: "member",
    });

    expect(sb.find("POST", "/rest/v1/company_members")[0].body).toEqual({
      company_id: COMPANY_ID,
      user_id: auth.subject,
      role: "member",
      // #521: explicit null, not absent. An invite with no note produces the
      // same membership shape as one with a note, so orientation asks the
      // column rather than asking whether the column is there.
      joining_note: null,
    });
    // notification_prefs row, defaults true/true (SPEC §7).
    expect(sb.find("POST", "/rest/v1/notification_prefs")[0].body).toEqual({
      user_id: auth.subject,
      company_id: COMPANY_ID,
      email_enabled: true,
      push_enabled: true,
    });
    const [stamp] = sb.find("PATCH", "/rest/v1/invites");
    expect((stamp.body as Record<string, unknown>).accepted_at).toBeTypeOf("string");
  });

  const LINK_TOKEN = "A".repeat(43);

  async function acceptLink(sb: SupabaseStub) {
    sb.on("POST", "/rest/v1/company_members", (call) => [
      { id: TARGET_MEMBER_ID, ...(call.body as Record<string, unknown>), deactivated_at: null },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    stubFetch(jwksRoute(auth), sb.route);
    return apiRequest(app, env, await auth.token(), "/v1/invites/accept", {
      method: "POST",
      companyId: null,
      body: { token: LINK_TOKEN },
    });
  }

  it("lets whoever holds the link join with their own address, and takes the link for them", async () => {
    const sb = acceptStub(pendingInvite({ email: null }), authUser({ email: "sam@example.test" }), {
      plan: "starter", active: 2, pending: 1,
    });
    sb.on("GET", "/rest/v1/company_members", () => []);
    sb.on("PATCH", "/rest/v1/invites", () => [{ id: INVITE_ID }]);

    expect((await acceptLink(sb)).status).toBe(201);
    expect(sb.find("GET", "/rest/v1/invites")[0].url.searchParams.get("token_hash"))
      .toBe(`eq.${await hashToken(LINK_TOKEN)}`);
    const [claim, stamp] = sb.find("PATCH", "/rest/v1/invites");
    expect(claim.body).toEqual({ email: "sam@example.test" });
    expect(claim.url.searchParams.get("email")).toBe("is.null");
    expect((stamp.body as Record<string, unknown>).accepted_at).toBeTypeOf("string");
  });

  it("gives them the numbers the inviter chose before they can open anything", async () => {
    const sb = acceptStub(pendingInvite({ email: null, numbers: { n1: "none" } }), authUser(), {
      plan: "starter", active: 2, pending: 1,
    });
    sb.on("GET", "/rest/v1/company_members", () => []);
    sb.on("PATCH", "/rest/v1/invites", () => [{ id: INVITE_ID }]);
    sb.on("POST", "/rest/v1/rpc/api_apply_invite_numbers", () => new Response(null, { status: 204 }));

    expect((await acceptLink(sb)).status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_apply_invite_numbers").map((call) => call.body))
      .toEqual([{ p_invite_id: INVITE_ID, p_user_id: auth.subject }]);
  });

  it("gives one seat when two people open the same link at once", async () => {
    const sb = acceptStub(pendingInvite({ email: null }), authUser(), {
      plan: "starter", active: 2, pending: 1,
    });
    sb.on("GET", "/rest/v1/company_members", () => []);
    sb.on("PATCH", "/rest/v1/invites", () => []);

    expect((await acceptLink(sb)).status).toBe(409);
    expect(sb.find("POST", "/rest/v1/company_members")).toEqual([]);
  });

  it("keeps the link good when somebody on the team opens it", async () => {
    const sb = acceptStub(pendingInvite({ email: null }), authUser(), {
      plan: "starter", active: 2, pending: 1,
    });
    sb.on("GET", "/rest/v1/company_members", () => [{ id: MEMBER_ID }]);

    expect((await acceptLink(sb)).status).toBe(409);
    expect(sb.find("PATCH", "/rest/v1/invites")).toEqual([]);
  });

  it("does not let the id of a link invite stand in for the link", async () => {
    const sb = acceptStub(pendingInvite({ email: null }), authUser(), {
      plan: "starter", active: 2, pending: 1,
    });
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites/accept", {
      method: "POST",
      companyId: null,
      body: { invite_id: INVITE_ID },
    });
    expect(res.status).toBe(404);
  });

  it("the same acceptance applied twice creates one membership and sends one note", async () => {
    const mails: Record<string, unknown>[] = [];
    const emailRoute: FetchRoute = async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      mails.push(await sentEmail(request));
      return Response.json({ MessageId: "email_1" });
    };
    // The invite row the route reads is the one the accept stamp updates.
    const invite: Record<string, unknown> = pendingInvite({
      role: "admin",
      note: "You are covering the north side.",
    });
    const sb = acceptStub(invite, authUser(), { plan: "pro", active: 2, pending: 1 });
    sb.on("POST", "/rest/v1/company_members", (call) => [
      { ...(call.body as Record<string, unknown>), id: "m-1" },
    ]);
    sb.on("GET", "/rest/v1/company_members", () =>
      invite.accepted_at ? [{ id: "m-1", user_id: auth.subject, role: "admin", deactivated_at: null }] : []);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", (call) => {
      invite.accepted_at = (call.body as { accepted_at: string }).accepted_at;
      return new Response(null, { status: 204 });
    });
    sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => []);
    sb.on("GET", "/rest/v1/companies", () => [{ plan: "pro", name: "Ace Plumbing" }]);
    stubFetch(jwksRoute(auth), emailRoute, sb.route);
    const accept = async () =>
      apiRequest(app, env, await auth.token(), "/v1/invites/accept", {
        method: "POST",
        companyId: null,
        body: { invite_id: INVITE_ID },
      });

    expect((await accept()).status).toBe(201);
    expect(sb.find("POST", "/rest/v1/company_members")).toHaveLength(1);
    expect(mails.length).toBeGreaterThan(0);
    const mailed = mails.length;

    // The first answer may have been lost on the way: they're in, so say so.
    const again = await accept();
    expect(again.status).toBe(200);
    await expect(again.json()).resolves.toMatchObject({ id: "m-1", company_id: COMPANY_ID });
    expect(sb.find("POST", "/rest/v1/company_members"), "a second membership was created").toHaveLength(1);
    expect(mails, "the note was mailed again").toHaveLength(mailed);
  });

  it("#521 emails the note to a role the orientation will never show it to", async () => {
    // An admin holds settings.manage, so `shouldShowOrientation` refuses them
    // deliberately: the four screens are about answering customers. Without
    // this the note on an Admin invite was written to the membership row and
    // read by nobody - not in the app, and not in the invite mail either,
    // because a brand-new address is emailed by Supabase Auth from a template
    // this repo does not control.
    const mails: Record<string, unknown>[] = [];
    const emailRoute: FetchRoute = async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      mails.push(await sentEmail(request));
      return Response.json({ MessageId: "email_1" });
    };
    const sb = acceptStub(
      pendingInvite({ role: "admin", note: "You are covering the north side." }),
      authUser(),
      { plan: "pro", active: 2, pending: 1 },
    );
    sb.on("POST", "/rest/v1/company_members", (call) => [
      { ...(call.body as Record<string, unknown>), id: "m-1" },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => []);
    sb.on("GET", "/rest/v1/companies", () => [{ plan: "pro", name: "Ace Plumbing" }]);
    stubFetch(jwksRoute(auth), emailRoute, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(201);
    const note = mails.find((mail) =>
      requireString(mail.text ?? "").includes("covering the north side"),
    );
    expect(Boolean(note), "the admin was never sent the note").toBe(true);
  });

  it("#521 does NOT email a member, who reads it on screen one instead", async () => {
    // The whole point of the narrowing. A member IS shown the note by the
    // orientation, so mailing it too would be the same words twice.
    const mails: Record<string, unknown>[] = [];
    const emailRoute: FetchRoute = async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      mails.push(await sentEmail(request));
      return Response.json({ MessageId: "email_1" });
    };
    const sb = acceptStub(
      pendingInvite({ role: "member", note: "You are covering the north side." }),
      authUser(),
      { plan: "pro", active: 2, pending: 1 },
    );
    sb.on("POST", "/rest/v1/company_members", (call) => [
      { ...(call.body as Record<string, unknown>), id: "m-1" },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => []);
    sb.on("GET", "/rest/v1/companies", () => [{ plan: "pro", name: "Ace Plumbing" }]);
    stubFetch(jwksRoute(auth), emailRoute, sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(201);
    expect(
      mails.filter((mail) =>
        requireString(mail.text ?? "").includes("covering the north side"),
      ),
    ).toHaveLength(0);
  });

  it("#521 carries the inviter's note onto the membership", async () => {
    // Copied at accept rather than read back off the invite later. The invite
    // records a message that was sent; this records what THIS member was told,
    // and it has to stay true after the invite is revoked, re-sent to the same
    // address, or tidied away.
    const sb = acceptStub(
      pendingInvite({ note: "Dave covers the north side while Priya is away." }),
      authUser(),
      { plan: "pro", active: 2, pending: 1 },
    );
    sb.on("POST", "/rest/v1/company_members", (call) => [
      { ...(call.body as Record<string, unknown>), id: "m-1" },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(201);
    expect(
      (sb.find("POST", "/rest/v1/company_members")[0].body as Record<string, unknown>)
        .joining_note,
    ).toBe("Dave covers the north side while Priya is away.");
  });

  // #332: the moment the workspace stops being a one-person operation is the
  // only one where "name a backup owner" is both warranted and unmissable.
  describe("the backup-owner prompt", () => {
    const OWNER_LOOKUP = /^\/auth\/v1\/admin\/users\/aaaaaaaa-1111-4222-8333-444444444401$/;

    function joinStub(): SupabaseStub {
      const sb = acceptStub(pendingInvite(), authUser(), {
        plan: "starter",
        active: 2,
        pending: 1,
      });
      sb.on("POST", "/rest/v1/company_members", () => [
        {
          id: TARGET_MEMBER_ID,
          company_id: COMPANY_ID,
          user_id: auth.subject,
          role: "member",
          deactivated_at: null,
          created_at: "2026-07-01T00:00:00+00:00",
        },
      ]);
      sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
      sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
      return sb;
    }

    async function join(sb: SupabaseStub, emails: unknown[]) {
      const mail = async (url: URL, request: Request) => {
        if (url.href !== EMAIL_URL) return undefined;
        emails.push(await sentEmail(request));
        return Response.json({ MessageId: "email_1" });
      };
      stubFetch(jwksRoute(auth), mail, sb.route);
      return apiRequest(app, env, await auth.token(), "/v1/invites/accept", {
        method: "POST",
        companyId: null,
        body: { invite_id: INVITE_ID },
      });
    }

    it("asks the owner to name one when the SQL says the ask is warranted", async () => {
      const sb = joinStub();
      // The claim returns the owner exactly once per workspace.
      sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => OWNER_USER_ID);
      sb.on("GET", OWNER_LOOKUP, () => ({
        id: OWNER_USER_ID,
        email: "owner@crew.example",
      }));
      sb.on("GET", "/rest/v1/companies", (call) =>
        call.url.searchParams.get("select") === "name"
          ? [{ name: "Founder Plumbing" }]
          : undefined,
      );

      const emails: unknown[] = [];
      const res = await join(sb, emails);
      expect(res.status).toBe(201);
      expect(emails).toHaveLength(1);
      const sent = emails[0] as { to: string[]; subject: string; text: string };
      expect(sent.to).toEqual(["owner@crew.example"]);
      expect(sent.subject).toContain("backup owner");
      // The ask has to say what it costs to skip, or it reads as housekeeping.
      expect(sent.text).toContain("nobody else can do any of it");
    });

    it("says nothing when the SQL has already asked, or there is nobody to name", async () => {
      const sb = joinStub();
      sb.on("POST", "/rest/v1/rpc/api_claim_backup_owner_prompt", () => null);
      const emails: unknown[] = [];
      const res = await join(sb, emails);
      expect(res.status).toBe(201);
      // Once, and never a nag: a reminder about a thing an owner has decided
      // not to do teaches people to filter our mail.
      expect(emails).toHaveLength(0);
    });

    it("still lets somebody join when the prompt cannot be sent", async () => {
      const sb = joinStub();
      sb.on(
        "POST",
        "/rest/v1/rpc/api_claim_backup_owner_prompt",
        () => new Response("boom", { status: 500 }),
      );
      const res = await join(sb, []);
      // An email or Postgres blip must not turn accepting an invite into a
      // failure the person has to retry.
      expect(res.status).toBe(201);
    });
  });

  it("re-checks the seat formula at acceptance (409 when members grew meanwhile)", async () => {
    // Starter = 3 seats. 3 active + this pending invite → 4 > 3 → 409.
    const sb = acceptStub(pendingInvite(), authUser(), {
      plan: "starter",
      active: 3,
      pending: 1,
    });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(409);
    expect(sb.find("POST", "/rest/v1/company_members")).toHaveLength(0);
  });

  it("403s when the JWT's verified email does not match the invite", async () => {
    const cases = [
      authUser({ email: "someone-else@crew.example" }),
      authUser({ email_confirmed_at: null }),
    ];
    for (const user of cases) {
      const sb = acceptStub(pendingInvite(), user, {
        plan: "starter",
        active: 1,
        pending: 1,
      });
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        "/v1/invites/accept",
        { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
      );
      expect(res.status).toBe(403);
      vi.unstubAllGlobals();
    }
  });

  it("matches emails case-insensitively", async () => {
    const sb = acceptStub(
      pendingInvite({ email: "New@Crew.example" }),
      authUser({ email: "new@crew.EXAMPLE" }),
      { plan: "starter", active: 1, pending: 1 },
    );
    sb.on("POST", "/rest/v1/company_members", () => [
      { id: TARGET_MEMBER_ID, user_id: auth.subject, role: "member" },
    ]);
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(201);
  });

  it("409s revoked, expired, and already-accepted invites; 404s unknown; 409s an existing membership", async () => {
    const cases: [Record<string, unknown> | null, number][] = [
      [pendingInvite({ revoked_at: "2026-07-02T00:00:00+00:00" }), 409],
      [pendingInvite({ accepted_at: "2026-07-02T00:00:00+00:00" }), 409],
      [pendingInvite({ expires_at: "2026-01-01T00:00:00+00:00" }), 409],
      [null, 404],
    ];
    for (const [invite, expected] of cases) {
      const sb = acceptStub(invite, authUser(), {
        plan: "starter",
        active: 1,
        pending: 1,
      });
      sb.on("GET", "/rest/v1/company_members", () => []);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(
        app,
        env,
        await auth.token(),
        "/v1/invites/accept",
        { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
      );
      expect(res.status, JSON.stringify(invite)).toBe(expected);
      vi.unstubAllGlobals();
    }

    const sb = acceptStub(pendingInvite(), authUser(), {
      plan: "starter",
      active: 1,
      pending: 1,
    });
    sb.on("POST", "/rest/v1/company_members", () =>
      pgError("23505", "company_members_company_id_user_id_key"),
    );
    // An ACTIVE membership — deactivated_at null. This is the case the 409 is
    // for, and #383 is what happened when it was the only case considered.
    sb.on("GET", "/rest/v1/company_members", () => [
      { id: TARGET_MEMBER_ID, user_id: auth.subject, role: "member", deactivated_at: null },
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );
    expect(res.status).toBe(409);
  });

  it("#383: someone who was offboarded can accept a new invite and rejoin", async () => {
    // Offboarding (#276) stamps deactivated_at rather than deleting the row,
    // so the insert still collides. Refusing on the collision alone told a
    // returning crew member they were "already a member" of a workspace they
    // could not open — the bug a real user hit.
    const sb = acceptStub(pendingInvite({ role: "member" }), authUser(), {
      plan: "starter",
      active: 1,
      pending: 1,
    });
    sb.on("POST", "/rest/v1/company_members", () =>
      pgError("23505", "company_members_company_id_user_id_key"),
    );
    sb.on("GET", "/rest/v1/company_members", () => [
      {
        id: TARGET_MEMBER_ID,
        user_id: auth.subject,
        role: "admin", // what they held BEFORE they left
        deactivated_at: "2026-07-01T00:00:00+00:00",
      },
    ]);
    let patched: Record<string, unknown> | null = null;
    sb.on("PATCH", "/rest/v1/company_members", (call) => {
      patched = call.body as Record<string, unknown>;
      return [
        {
          id: TARGET_MEMBER_ID,
          user_id: auth.subject,
          role: "member",
          deactivated_at: null,
          created_at: "2026-07-01T00:00:00+00:00",
        },
      ];
    });
    sb.on("POST", "/rest/v1/notification_prefs", () => new Response(null, { status: 201 }));
    sb.on("PATCH", "/rest/v1/invites", () => new Response(null, { status: 204 }));
    sb.on("POST", "/rest/v1/rpc/api_forget_member_numbers", () => null);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      "/v1/invites/accept",
      { method: "POST", companyId: null, body: { invite_id: INVITE_ID } },
    );

    expect(res.status).toBe(201);
    expect(sb.find("POST", "/rest/v1/rpc/api_forget_member_numbers").map((call) => call.body))
      .toEqual([{ p_company_id: COMPANY_ID, p_user_id: auth.subject }]);
    // The mark is cleared, and the role comes from THIS invite — a returning
    // admin does not silently regain admin because they once had it.
    expect(patched).toMatchObject({ deactivated_at: null, role: "member" });
    await expect(res.json()).resolves.toMatchObject({ deactivated_at: null });
  });
});

describe("PATCH /v1/members/:id (O/A; owner immutable)", () => {
  it("403s a plain member; changes a role as admin", async () => {
    const forbidden = stubWithRole("member");
    stubFetch(jwksRoute(auth), forbidden.route);
    const denied = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "admin" } },
    );
    expect(denied.status).toBe(403);
    vi.unstubAllGlobals();

    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}`
        ? [{ id: TARGET_MEMBER_ID, role: "member" }]
        : undefined,
    );
    sb.on("PATCH", "/rest/v1/company_members", (call) => [
      { id: TARGET_MEMBER_ID, ...(call.body as Record<string, unknown>) },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "admin" } },
    );
    expect(res.status).toBe(200);
    expect(sb.find("PATCH", "/rest/v1/company_members")[0].body).toEqual({
      role: "admin",
    });
    // #231: who can do what is the first thing reconstructed after an incident,
    // so the row carries both sides of the change.
    expect(auditRow(sb)).toMatchObject({
      action: "member.role_changed",
      target_type: "member",
      target_id: TARGET_MEMBER_ID,
      before: { role: "member" },
      after: { role: "admin" },
    });
  });

  it("asks for a code before it gives somebody admin, and only then", async () => {
    let current: Record<string, unknown> = { id: TARGET_MEMBER_ID, role: "member" };
    const sb = stubWithRole("admin");
    sb.on("POST", "/rest/v1/rpc/api_missing_proof", () => "email");
    sb.on("GET", "/rest/v1/company_members", () => [current]);
    sb.on("PATCH", "/rest/v1/company_members", ({ body }) => [{ ...current, ...(body as object) }]);
    sb.on("GET", "/rest/v1/invites", () => [{ email: "new@crew.example", role: "member" }]);
    sb.on("PATCH", "/rest/v1/invites", () => [pendingInvite({ role: "bookkeeper" })]);
    stubFetch(jwksRoute(auth), sb.route);
    const send = async (method: string, path: string, body: object) =>
      apiRequest(app, env, await auth.token(), path, { method, companyId: COMPANY_ID, body });

    for (const refused of [
      await send("PATCH", `/v1/members/${TARGET_MEMBER_ID}`, { role: "admin" }),
      await send("POST", "/v1/invites", { email: "new@crew.example", role: "admin" }),
      await send("PATCH", `/v1/invites/${INVITE_ID}`, { role: "admin" }),
    ]) {
      expect(refused.status).toBe(403);
      await expect(refused.json()).resolves.toMatchObject({
        error: { code: "confirmation_code_required", prove: "make_admin" },
      });
    }
    expect(sb.find("PATCH", /company_members|invites/)).toEqual([]);
    expect(sb.find("POST", CREATE_INVITE_RPC)).toEqual([]);

    const smaller = await send("PATCH", `/v1/invites/${INVITE_ID}`, { role: "bookkeeper" });
    expect(smaller.status).toBe(200);
    current = { id: TARGET_MEMBER_ID, role: "admin" };
    const down = await send("PATCH", `/v1/members/${TARGET_MEMBER_ID}`, { role: "member" });
    expect(down.status).toBe(200);
  });

  it("hands the open work on with a role that can't answer customers (D348)", async () => {
    const taker = "77777777-7777-4777-8777-777777777777";
    let outcome = "done";
    let role = "member";
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}`
        ? [{ id: TARGET_MEMBER_ID, role, user_id: "88888888-8888-4888-8888-888888888888" }] : [{ user_id: taker }]);
    sb.on("PATCH", "/rest/v1/company_members", ({ body }) => [{ id: TARGET_MEMBER_ID, ...(body as object) }]);
    sb.on("GET", "/rest/v1/member_telephony_credentials", () => []);
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("GET", "/rest/v1/notification_prefs", () => [{ user_id: taker, push_enabled: false }]);
    sb.on("POST", "/rest/v1/rpc/change_role_and_hand_over", ({ body }) => {
      if (outcome === "done") role = (body as { p_role: string }).p_role;
      return { outcome, conversations: 2, tasks: 1, bookings: 1 };
    });
    sb.on("POST", "/rest/v1/audit_log", () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const change = async (body: object) => {
      role = "member";
      return apiRequest(app, env, await auth.token(), `/v1/members/${TARGET_MEMBER_ID}`, { method: "PATCH", companyId: COMPANY_ID, body });
    };

    const done = await change({ role: "read_only", reassign_to: taker });
    expect(done.status).toBe(200);
    await expect(done.json()).resolves.toMatchObject({ id: TARGET_MEMBER_ID, role: "read_only" });
    expect(sb.find("POST", "/rest/v1/rpc/change_role_and_hand_over")[0].body).toEqual({
      p_company_id: COMPANY_ID, p_member_id: TARGET_MEMBER_ID, p_was: "member", p_role: "read_only", p_reassign_to: taker,
    });
    expect(auditRow(sb)).toMatchObject({
      action: "member.role_changed",
      after: { role: "read_only", reassigned_to: taker, conversations_moved: 2, tasks_moved: 1, bookings_moved: 1 },
    });

    outcome = "bad_destination";
    expect((await change({ role: "bookkeeper", reassign_to: taker })).status).toBe(422);
    outcome = "changed";
    expect((await change({ role: "bookkeeper", reassign_to: null })).status).toBe(409);

    // An app that doesn't ask, and a role that still answers customers, leave the work where it is.
    const asked = sb.find("POST", "/rest/v1/rpc/change_role_and_hand_over").length;
    expect((await change({ role: "read_only" })).status).toBe(200);
    expect((await change({ role: "admin", reassign_to: taker })).status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/change_role_and_hand_over")).toHaveLength(asked);
  });

  it("changes nothing when the role moved after it was read", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}`
        ? [{ id: TARGET_MEMBER_ID, role: "admin" }]
        : undefined,
    );
    sb.on("PATCH", "/rest/v1/company_members", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "member" } },
    );
    expect(res.status).toBe(409);
    const [update] = sb.find("PATCH", "/rest/v1/company_members");
    expect(update.url.searchParams.get("role")).toBe("eq.admin");
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
  });

  it("refuses to take my own access away until I say I understand (#538)", async () => {
    // THE TRAP. An admin who sets their own role to member loses `team.manage` in
    // the same stroke — the capability that would let them change it back — and
    // nothing asked. Enforced at the edge rather than only in a dialog, because a
    // warning that lives in one client is a warning the other two skip.
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${MEMBER_ID}`
        ? [{ id: MEMBER_ID, role: "admin", user_id: auth.subject }]
        : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "member" } },
    );
    expect(res.status).toBe(422);
    const responseBody = await res.json();
    expect(responseBody).toMatchObject({
      error: {
        code: "validation_failed",
        message_key: SELF_DOWNGRADE_REQUIRED_MESSAGE_KEY,
      },
    });
    // And nothing was written. A refusal that still changed the row would be the
    // worst of both.
    expect(sb.find("PATCH", "/rest/v1/company_members")).toHaveLength(0);
  });

  it("goes through once I have acknowledged it, and says so in the log (#538)", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${MEMBER_ID}`
        ? [{ id: MEMBER_ID, role: "admin", user_id: auth.subject }]
        : undefined,
    );
    sb.on("PATCH", "/rest/v1/company_members", (call) => [
      { id: MEMBER_ID, ...(call.body as Record<string, unknown>) },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${MEMBER_ID}`,
      {
        method: "PATCH",
        companyId: COMPANY_ID,
        body: { role: "member", confirm_losing_access: true },
      },
    );
    expect(res.status).toBe(200);
    // The acknowledgement is not a column. Only the role is written.
    expect(sb.find("PATCH", "/rest/v1/company_members")[0].body).toEqual({
      role: "member",
    });
    // A DISTINCT action. "Who took this admin's access away" is the first
    // question after an incident, and an entry that reads the same whether
    // somebody was demoted or demoted themselves cannot answer it.
    expect(auditRow(sb)).toMatchObject({
      action: "member.self_downgraded",
      before: { role: "admin" },
      after: { role: "member" },
    });
  });

  it("asks nothing when I am PROMOTING myself, or changing somebody else", async () => {
    // Ticking a box about losing access you are not losing would be a lie, and a
    // confirmation that fires on everything is one people learn to dismiss.
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${MEMBER_ID}`
        ? [{ id: MEMBER_ID, role: "member", user_id: auth.subject }]
        : undefined,
    );
    sb.on("PATCH", "/rest/v1/company_members", (call) => [
      { id: MEMBER_ID, ...(call.body as Record<string, unknown>) },
    ]);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "admin" } },
    );
    expect(res.status).toBe(200);
    expect(auditRow(sb)).toMatchObject({ action: "member.role_changed" });
  });

  it("409s any change to the owner row; 422s role 'owner' in the body", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}`
        ? [{ id: TARGET_MEMBER_ID, role: "owner" }]
        : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const immutable = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "member" } },
    );
    expect(immutable.status).toBe(409);

    const assignOwner = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role: "owner" } },
    );
    expect(assignOwner.status).toBe(422);
  });
});

describe("DELETE /v1/members/:id (offboard, not delete)", () => {
  /** The stubs an offboarding needs: the RPC, the softphone, and the cleanups. */
  function offboardStub(outcome?: Record<string, unknown>): SupabaseStub {
    const response = outcome ?? { outcome: "deactivated", user_id: "u-target", conversations: 2, tasks: 3, bookings: 1 };
    const sb = stubWithRole("owner");
    sb.on("POST", "/rest/v1/rpc/offboard_member", () => response);
    // D43 (#135): deactivation revokes the softphone — no credential row here.
    sb.on("GET", "/rest/v1/member_telephony_credentials", () => []);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
    sessions: 2,
    devices: 0,
    // #581/C7: the ids the route deletes at Telnyx. Returned rather than
    // counted so a failure there can name the credential.
    voice_credentials: ["cred-gone"],
  }));
    sb.on("DELETE", "/rest/v1/push_subscriptions", () => [{ id: "s-1" }]);
    sb.on("DELETE", "/rest/v1/device_push_tokens", () => [
      { id: "d-1" },
      { id: "d-2" },
    ]);
    sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Sam Rivera" }]);
    sb.on("GET", "/rest/v1/company_members", () => [{ user_id: REASSIGN_TO }]);
    sb.on("GET", "/rest/v1/notification_prefs", () => [{ user_id: REASSIGN_TO, push_enabled: false }]);
    return sb;
  }

  it("hands the work on, ends access, and never row-deletes the member", async () => {
    const sb = offboardStub();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}?reassign_to=${REASSIGN_TO}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      conversations_moved: 2,
      tasks_moved: 3,
      sessions_ended: 2,
      push_devices_removed: 3,
    });

    // #276: deactivate + reassign are ONE transaction. A crash between them is
    // exactly how work ended up pointing at people who had gone.
    const [rpc] = sb.find("POST", "/rest/v1/rpc/offboard_member");
    expect(rpc.body).toEqual({
      p_company_id: COMPANY_ID,
      p_member_id: TARGET_MEMBER_ID,
      p_reassign_to: REASSIGN_TO,
    });
    // The membership row is never deleted — history keeps its attribution.
    expect(sb.find("DELETE", "/rest/v1/company_members")).toHaveLength(0);

    // #236: removing someone means their access is over, not that they are
    // hidden from a list. Sessions end and push stops reaching their devices.
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")[0].body).toEqual({
      p_user_id: "u-target",
      p_session_ids: null,
      p_except: null,
      p_actor: null,
      p_reason: "member_removed",
    });
    expect(sb.find("DELETE", "/rest/v1/push_subscriptions")).toHaveLength(1);
    expect(sb.find("DELETE", "/rest/v1/device_push_tokens")).toHaveLength(1);

    // Whoever takes over is told, unless their alerts are off as they are here.
    expect(sb.find("GET", "/rest/v1/notification_prefs")[0].url.searchParams.get("user_id"))
      .toBe(`eq.${REASSIGN_TO}`);

    // #231: the offboarding and everything it moved, on the record.
    expect(auditRow(sb)).toMatchObject({
      company_id: COMPANY_ID,
      action: "member.deactivated",
      target_type: "member",
      target_id: TARGET_MEMBER_ID,
      after: {
        active: false,
        reassigned_to: REASSIGN_TO,
        conversations_moved: 2,
        tasks_moved: 3,
        bookings_moved: 1,
        sessions_ended: 2,
        push_devices_removed: 3,
      },
    });
  });

  it("releases the work to the crew when no destination is named", async () => {
    // Releasing is a real choice — the crew picks it up from the shared inbox.
    // What is gone is leaving it pointing at someone who will never look.
    const sb = offboardStub();
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );

    expect(sb.find("POST", "/rest/v1/rpc/offboard_member")[0].body).toMatchObject(
      { p_reassign_to: null },
    );
    expect(auditRow(sb)).toMatchObject({ after: { reassigned_to: null } });
  });

  it("refuses a destination who is not on the team any more", async () => {
    // Handing a leaver's work to another leaver is the same hole twice.
    const sb = offboardStub({ outcome: "bad_destination" });
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}?reassign_to=${REASSIGN_TO}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(422);
    // Nothing was touched: no sessions ended, no push removed.
    expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
  });

  it("409s the owner and 404s a stranger", async () => {
    const ownerStub = offboardStub({ outcome: "owner" });
    stubFetch(jwksRoute(auth), ownerStub.route);
    const owner = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(owner.status).toBe(409);

    vi.unstubAllGlobals();
    const missing = offboardStub({ outcome: "not_found" });
    stubFetch(jwksRoute(auth), missing.route);
    const gone = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(gone.status).toBe(404);
  });

  it("still completes when session or push cleanup fails", async () => {
    // The member IS deactivated by the time these run. Failing the request
    // would tell the owner the removal did not happen when it did, and every
    // step here is safely repeatable.
    const sb = stubWithRole("owner");
    sb.on("POST", "/rest/v1/rpc/offboard_member", () => ({
      outcome: "deactivated",
      user_id: "u-target",
      conversations: 0,
      tasks: 0,
    }));
    sb.on("GET", "/rest/v1/member_telephony_credentials", () => []);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_revoke_sessions",
      () => Response.json({ message: "boom" }, { status: 500 }),
    );
    sb.on(
      "DELETE",
      "/rest/v1/push_subscriptions",
      () => Response.json({ message: "boom" }, { status: 500 }),
    );
    sb.on("DELETE", "/rest/v1/device_push_tokens", () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      sessions_ended: 0,
      push_devices_removed: 0,
    });
    // And the audit row says honestly that nothing was ended.
    expect(auditRow(sb)).toMatchObject({
      after: { sessions_ended: 0, push_devices_removed: 0 },
    });
  });
});

describe("GET /v1/members/:id/holdings (#276)", () => {
  it("reports the open work a member is holding", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}`
        ? [{ user_id: "u-target" }]
        : undefined,
    );
    sb.on("POST", "/rest/v1/rpc/api_member_holdings", () => ({
      conversations: 4,
      tasks: 7,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}/holdings`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ conversations: 4, tasks: 7 });
    expect(sb.find("POST", "/rest/v1/rpc/api_member_holdings")[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_user_id: "u-target",
    });
  });

  it("404s a member of another workspace", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/company_members", (call) =>
      call.url.searchParams.get("id") === `eq.${TARGET_MEMBER_ID}` ? [] : undefined,
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/members/${TARGET_MEMBER_ID}/holdings`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });
});

describe("GET /v1/invites + DELETE /v1/invites/:id (O/A)", () => {
  it("403s members on both; lists and revokes for admins", async () => {
    const denied = stubWithRole("member");
    stubFetch(jwksRoute(auth), denied.route);
    expect(
      (
        await apiRequest(app, env, await auth.token(), "/v1/invites", {
          companyId: COMPANY_ID,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await apiRequest(
          app,
          env,
          await auth.token(),
          `/v1/invites/${INVITE_ID}`,
          { method: "DELETE", companyId: COMPANY_ID },
        )
      ).status,
    ).toBe(403);
    vi.unstubAllGlobals();

    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/invites", () => [pendingInvite()]);
    sb.on("PATCH", "/rest/v1/invites", () => [{ id: INVITE_ID }]);
    stubFetch(jwksRoute(auth), sb.route);

    const list = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      companyId: COMPANY_ID,
    });
    expect(list.status).toBe(200);

    const revoke = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/invites/${INVITE_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(revoke.status).toBe(204);
    const [patch] = sb.find("PATCH", "/rest/v1/invites");
    expect((patch.body as Record<string, unknown>).revoked_at).toBeTypeOf("string");
    // Revoke only touches pending invites.
    expect(patch.url.searchParams.get("accepted_at")).toBe("is.null");
  });

  it("lists allowed_actions from the invite state", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/invites", () => [
      pendingInvite(),
      pendingInvite({ id: "x2", expires_at: "2020-01-01T00:00:00+00:00" }),
      pendingInvite({ id: "x3", accepted_at: "2026-07-02T00:00:00+00:00" }),
      pendingInvite({ id: "x4", revoked_at: "2026-07-02T00:00:00+00:00" }),
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/invites", {
      companyId: COMPANY_ID,
    });
    const body = await res.json<{ data: { allowed_actions: string[] }[] }>();
    expect(body.data.map((r) => r.allowed_actions)).toEqual([
      ["revoke", "resend"],
      ["revoke", "resend"],
      [],
      [],
    ]);
  });

  it("changes the role somebody will join with, but makes no admin of a link", async () => {
    const sb = stubWithRole("admin");
    sb.on("GET", "/rest/v1/invites", () => [{ email: null, role: "member" }]);
    sb.on("PATCH", "/rest/v1/invites", () => [pendingInvite({ email: null, role: "bookkeeper" })]);
    stubFetch(jwksRoute(auth), sb.route);
    const change = async (role: string) => apiRequest(
      app, env, await auth.token(), `/v1/invites/${INVITE_ID}`,
      { method: "PATCH", companyId: COMPANY_ID, body: { role } },
    );

    const changed = await change("bookkeeper");
    expect(changed.status).toBe(200);
    await expect(changed.json()).resolves.toMatchObject({
      role: "bookkeeper", email: "", kind: "link", allowed_actions: ["revoke", "resend"],
    });
    const [patch] = sb.find("PATCH", "/rest/v1/invites");
    expect(patch.body).toEqual({ role: "bookkeeper" });
    expect(patch.url.searchParams.get("accepted_at")).toBe("is.null");

    expect((await change("admin")).status).toBe(422);
    expect(sb.find("PATCH", "/rest/v1/invites")).toHaveLength(1);
  });

  it("tells whoever opens a link who is asking, and nothing once it is used", async () => {
    const sb = supabaseStub(env);
    let rows: unknown[] = [{ name: "Jake", invited_by: auth.subject, companies: { name: "Pine Plumbing" } }];
    sb.on("GET", "/rest/v1/invites", () => rows);
    sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Ana" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const path = `/invite/${"A".repeat(43)}`;
    const open = await publicInviteRoutes.request(path, { headers: { Origin: env.APP_ORIGIN } }, env);
    expect(open.status).toBe(200);
    expect(open.headers.get("Access-Control-Allow-Origin")).toBe(env.APP_ORIGIN);
    expect(open.headers.get("X-Robots-Tag")).toContain("noindex");
    await expect(open.json()).resolves.toEqual({ company_name: "Pine Plumbing", invited_by: "Ana", name: "Jake" });

    rows = [];
    expect((await publicInviteRoutes.request(path, {}, env)).status).toBe(404);
  });

  it("refuses to revoke an invite that is already accepted or revoked", async () => {
    const sb = stubWithRole("admin");
    sb.on("PATCH", "/rest/v1/invites", () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/invites/${INVITE_ID}`,
      { method: "DELETE", companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
  });
});

describe("DELETE /v1/members/me (#406 — leaving on your own)", () => {
  function leaveStub(role: string, opts: { deactivated?: boolean; work?: Record<string, number> } = {}) {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, role),
    );
    sb.on("GET", "/rest/v1/company_members", (call) => {
      // The owner-notification recipient lookup asks by ROLE, not user.
      if (call.url.searchParams.get("role")?.startsWith("in.")) {
        return [{ user_id: auth.subject }];
      }
      if (
        call.url.searchParams.get("user_id") === `eq.${auth.subject}` &&
        !opts.deactivated
      ) {
        return [{ id: TARGET_MEMBER_ID, role }];
      }
      return [];
    });
    sb.on("GET", "/rest/v1/profiles", () => []);
    sb.on("POST", "/rest/v1/rpc/offboard_member", () => ({
      outcome: "deactivated",
      user_id: auth.subject,
      conversations: 2,
      tasks: 1,
      bookings: 2,
      ...opts.work,
    }));
    // The same cleanup surface an owner-initiated removal touches — leaving
    // has to mean the access is over, not that a name left a list (#236).
    sb.on("GET", "/rest/v1/member_telephony_credentials", () => []);
    sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({
    sessions: 2,
    devices: 0,
    // #581/C7: the ids the route deletes at Telnyx. Returned rather than
    // counted so a failure there can name the credential.
    voice_credentials: ["cred-gone"],
  }));
    sb.on("DELETE", "/rest/v1/push_subscriptions", () => [{ id: "s-1" }]);
    sb.on("DELETE", "/rest/v1/device_push_tokens", () => [{ id: "d-1" }]);
    sb.on("GET", /\/auth\/v1\/admin\/users\//, () => ({
      id: auth.subject,
      email: "tech@crew.example",
    }));
    sb.on("POST", "/rest/v1/audit_log", () => new Response(null, { status: 201 }));
    sb.on("GET", "/rest/v1/companies", () => [{ name: "Acme Plumbing" }]);
    return sb;
  }

  it("lets a member remove themselves and releases their work", async () => {
    // The whole point: the person with the strongest reason to sever the
    // connection was the only one who could not.
    const sb = leaveStub("member");
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/members/me", {
      method: "DELETE",
      companyId: COMPANY_ID,
    });

    expect(res.status).toBe(200);
    // Released to UNASSIGNED, not handed to a name: the person leaving should
    // not be choosing who inherits, and unassigned shows up in triage rather
    // than pointing at somebody who has gone.
    const [rpc] = sb.find("POST", "/rest/v1/rpc/offboard_member");
    expect((rpc.body as { p_reassign_to: string | null }).p_reassign_to).toBeNull();
    await expect(res.json()).resolves.toMatchObject({
      conversations_released: 2,
      tasks_released: 1,
    });
  });

  it("tells the owner only about tasks that nobody has now, and not one a crewmate is still on", async () => {
    const sb = leaveStub("member", { work: { conversations: 0, tasks: 3, tasks_nobody_has: 2, bookings: 0 } });
    const mails: Record<string, unknown>[] = [];
    stubFetch(jwksRoute(auth), async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      mails.push(await sentEmail(request));
      return Response.json({ MessageId: "email_1" });
    }, sb.route);

    const res = await apiRequest(app, env, await auth.token(), "/v1/members/me", { method: "DELETE", companyId: COMPANY_ID });
    await expect(res.json()).resolves.toMatchObject({ tasks_released: 3 });
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain("nobody has them now: 2 tasks.");
    expect(mails[0].text).toContain("/tasks?unassigned=1");
  });

  it("routes /me ahead of /:id rather than reading it as a member id", async () => {
    // The failure this guards is silent: with the routes the other way round,
    // "me" reaches the :id handler, fails to parse as a UUID, and a member
    // gets a validation error instead of leaving.
    const sb = leaveStub("member");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/members/me", {
      method: "DELETE",
      companyId: COMPANY_ID,
    });
    expect(res.status).not.toBe(422);
    expect(sb.find("POST", "/rest/v1/rpc/offboard_member")).toHaveLength(1);
  });

  it("refuses the owner, who would strand the workspace", async () => {
    // #332's problem, not this one: an owner who left would leave a workspace
    // nobody can administer.
    const sb = leaveStub("owner");
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/members/me", {
      method: "DELETE",
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(409);
    expect(sb.find("POST", "/rest/v1/rpc/offboard_member")).toHaveLength(0);
  });

  it("tells the owner somebody left", async () => {
    // A seat just freed and work just landed in triage. The owner should not
    // find that out by noticing threads going unanswered.
    const sb = leaveStub("member");
    const sent: unknown[] = [];
    const emailRoute: FetchRoute = async (url, request) => {
      if (url.href !== EMAIL_URL) return undefined;
      sent.push(await sentEmail(request));
      return Response.json({ MessageId: "email_1" });
    };
    stubFetch(jwksRoute(auth), sb.route, emailRoute);

    await apiRequest(app, env, await auth.token(), "/v1/members/me", {
      method: "DELETE",
      companyId: COMPANY_ID,
    });

    expect(sent).toHaveLength(1);
    const mail = sent[0] as { subject: string; text: string };
    expect(mail.subject).toContain("has left");
    // Says what actually happened to the work, so the owner knows whether
    // anything needs picking up.
    expect(mail.text).toContain("For the team to pick up");
    expect(mail.text).toContain("Nobody is going to 2 coming visits any more.");
  });
});
