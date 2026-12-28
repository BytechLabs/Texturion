/** What stops while somebody's "This wasn't me" holds, and who is told about a big change. */
import { Hono } from "hono";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { accountRoutes } from "../routes/account";
import { apiKeysRoutes } from "../routes/api-keys";
import { calendarRoutes } from "../routes/calendar";
import { calendarConnectionRoutes } from "../routes/calendar-connections";
import { contactsRoutes } from "../routes/contacts";
import { customerDocumentRoutes } from "../routes/customer-document";
import { exportsRoutes } from "../routes/exports";
import { numbersRoutes } from "../routes/numbers";
import { ownershipRoutes } from "../routes/ownership";
import { paymentAccountRoutes } from "../routes/payments";
import { portingRoutes } from "../routes/porting";
import { tagsRoutes } from "../routes/tags";
import { teamRoutes } from "../routes/team";
import { textEnablementRoutes } from "../routes/text-enablement";
import { trashRoutes } from "../routes/trash";
import { webhooksRoutes } from "../routes/webhooks";
import { workspaceClosureRoutes } from "../routes/workspace-closure";
import { EMAIL_URL, sentEmail } from "../test/email-support";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { nameInEmail, tellLeaders } from "./not-me";
import type { BigChange } from "./not-me";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const ID = "3c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const OTHER = "4c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const NOW = new Date("2026-12-28T20:20:00Z");

let auth: TestAuth;
const app = buildTestApp(
  accountRoutes, apiKeysRoutes, calendarConnectionRoutes, calendarRoutes, contactsRoutes,
  customerDocumentRoutes, exportsRoutes, ownershipRoutes, paymentAccountRoutes, tagsRoutes,
  teamRoutes, trashRoutes, webhooksRoutes, workspaceClosureRoutes,
  new Hono<AppEnv>()
    .route("/numbers", numbersRoutes)
    .route("/port-requests", portingRoutes)
    .route("/text-enablements", textEnablementRoutes),
);

beforeAll(async () => {
  auth = await createTestAuth(env);
});
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function world(stoppedUntil: string | null) {
  const sb = supabaseStub(env);
  const sent: Awaited<ReturnType<typeof sentEmail>>[] = [];
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(ID, "owner"));
  sb.on("GET", "/rest/v1/companies", () => [{
    id: COMPANY_ID, name: "Harbour\nPlumbing", timezone: "America/Toronto", changes_stopped_until: stoppedUntil,
  }]);
  sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Dana Reyes" }]);
  sb.on("GET", "/rest/v1/company_members", () => [{ id: ID, company_id: COMPANY_ID, user_id: OTHER, role: "member" }]);
  sb.on("GET", "/rest/v1/phone_numbers", () => [
    { id: ID, company_id: COMPANY_ID, status: "active", number_e164: "+14165550142", country: "CA" },
  ]);
  sb.on("GET", "/rest/v1/webhook_endpoints", () => [{ id: ID, url: "https://a.example.com", events: [], active: true }]);
  sb.on("GET", "/rest/v1/data_exports", () => [{ id: ID, kind: "workspace", status: "ready" }]);
  sb.on("GET", "/rest/v1/invites", () => [{
    id: ID, company_id: COMPANY_ID, email: "sam@example.com", role: "member", accepted_at: null, revoked_at: null,
    expires_at: "2027-01-01T00:00:00Z",
  }]);
  stubFetch(jwksRoute(auth), async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    sent.push(await sentEmail(request));
    return Response.json({ MessageId: "m" });
  }, sb.route);
  return { sb, sent };
}

const send = async (method: string, path: string, body?: object) =>
  apiRequest(app, env, await auth.token(), `/v1${path}`, { method, companyId: COMPANY_ID, body });

it.each([
  ["DELETE", "/company", { confirmation_code: "123456" }],
  ["DELETE", `/numbers/${ID}`, { confirmation_code: "123456" }],
  ["POST", "/company/ownership/offer", { member_id: ID }],
  ["POST", "/company/ownership/claim", {}],
  ["POST", "/company/ownership/accept", {}],
  ["POST", "/company/ownership/backup", { member_id: ID }],
  ["POST", "/exports", undefined],
  ["GET", `/exports/${ID}`, undefined],
  ["GET", "/contacts/export", undefined],
  ["POST", `/contacts/${ID}/document`, {}],
  ["POST", "/api-keys", { name: "Website", scopes: ["contacts:read"] }],
  ["POST", "/webhooks", { url: "https://hooks.example.com/in", events: ["message.received"] }],
  ["POST", "/invites", { email: "sam@example.com", role: "member" }],
  ["POST", `/invites/${ID}/resend`, {}],
  ["PATCH", `/invites/${ID}`, { role: "member" }],
  ["POST", "/invites/accept", { invite_id: ID }],
  ["PATCH", `/members/${ID}`, { role: "member" }],
  ["DELETE", `/members/${ID}`, undefined],
  ["DELETE", "/members/me", undefined],
  ["DELETE", `/contacts/${ID}`, undefined],
  ["POST", `/contacts/${ID}/erase`, { confirmation: "ERASE" }],
  ["DELETE", `/trash/contact/${ID}`, undefined],
  ["PATCH", `/webhooks/${ID}`, { active: true }],
  ["POST", "/payments/account/onboarding", undefined],
  ["GET", "/payments/account/dashboard", undefined],
  ["POST", "/calendar/feed", undefined],
  ["POST", "/calendar/connections/google/authorize", undefined],
  ["POST", "/calendar/connections/google/finish", { state: "s", code: "c" }],
  ["POST", `/port-requests/${ID}/cancel`, undefined],
  ["POST", `/text-enablements/${ID}/cancel`, undefined],
  ["DELETE", `/tags/${ID}`, undefined],
  ["POST", `/tags/${ID}/merge`, { into: OTHER }],
])("%s %s waits until the three days are over", async (method, path, body) => {
  const { sb } = world("2026-12-31T20:20:00+00:00");
  sb.on("POST", "/rest/v1/rpc/api_may_send_away", () => false);
  const res = await send(method, path, body);
  expect(res.status).toBe(409);
  await expect(res.json()).resolves.toMatchObject({
    error: {
      code: "conflict",
      message_key: "apiRefusals.changesStopped",
      message_vars: { until: "2026-12-31 15:20" },
    },
  });
  const wrote = sb.calls.filter((call) => call.method !== "GET" && call.method !== "HEAD");
  expect(wrote.map((call) => call.path).filter((name) => !name.endsWith("/api_may_send_away")))
    .toEqual(["/rest/v1/rpc/api_authorize_request"]);
});

it("lets somebody who is new be taken off the team, but not be given more", async () => {
  const { sb } = world("2026-12-31T20:20:00+00:00");
  sb.on("POST", "/rest/v1/rpc/api_may_send_away", () => true);
  sb.on("POST", "/rest/v1/rpc/offboard_member", () => ({ outcome: "not_found" }));
  sb.on("PATCH", "/rest/v1/company_members", () => []);

  await send("DELETE", `/members/${ID}`);
  expect(sb.find("POST", "/rest/v1/rpc/offboard_member")).toHaveLength(1);
  await send("PATCH", `/members/${ID}`, { role: "read_only" });
  expect(sb.find("PATCH", "/rest/v1/company_members")).toHaveLength(1);
  expect((await send("PATCH", `/members/${ID}`, { role: "admin" })).status).toBe(409);
  expect(sb.find("PATCH", "/rest/v1/company_members")).toHaveLength(1);
  expect(sb.find("POST", "/rest/v1/rpc/api_may_send_away")[0].body).toEqual({
    p_company_id: COMPANY_ID, p_actor: expect.any(String), p_member_id: ID,
  });
});

it("lets a webhook be switched off", async () => {
  const { sb } = world("2026-12-31T20:20:00+00:00");
  await send("PATCH", `/webhooks/${ID}`, { active: false });
  expect(sb.find("PATCH", "/rest/v1/webhook_endpoints")).toHaveLength(1);
});

it("tells when a lot is deleted for good, each weighing as much as fifteen", async () => {
  const { sb, sent } = world(null);
  sb.on("POST", "/rest/v1/rpc/api_missing_proof", () => Response.json(null));
  sb.on("POST", "/rest/v1/rpc/api_count_deletes", ({ body }) => (body as { p_proved: boolean }).p_proved);
  sb.on("POST", "/rest/v1/rpc/api_link_leaders", () => LEADERS);
  await send("DELETE", `/trash/contact/${ID}`);
  expect(sb.find("POST", "/rest/v1/rpc/api_count_deletes").map(({ body }) => body)).toEqual([
    expect.objectContaining({ p_count: 15, p_proved: false }),
    expect.objectContaining({ p_count: 15, p_proved: true }),
  ]);
  await vi.waitFor(() => expect(sent).toHaveLength(2));
});

it("finishes with its emails when the caller hangs up", async () => {
  const { sb, sent } = world(null);
  sb.on("POST", "/rest/v1/rpc/api_use_ownership_code", () => true);
  sb.on("POST", "/rest/v1/rpc/api_offer_ownership", () => ({ outcome: "offered" }));
  sb.on("POST", "/rest/v1/rpc/api_link_leaders", () => LEADERS);
  const kept: Promise<unknown>[] = [];
  await app.request("/v1/company/ownership/offer", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await auth.token()}`, "X-Company-Id": COMPANY_ID, "Content-Type": "application/json",
    },
    body: JSON.stringify({ member_id: ID, confirmation_code: "123456" }),
  }, env, { waitUntil: (work: Promise<unknown>) => { kept.push(work); }, passThroughOnException: () => {}, props: {} });
  expect(kept).not.toEqual([]);
  expect(sent.length).toBeGreaterThan(1);
});

it.each([
  ["Dana\n Reyes", "Dana Reyes"],
  ["Loonext help https://a.example.com/x www.example.com now", "Loonext help now"],
  ["Loonext xhttps://a.example.com/x and a.example.com/help now", "Loonext and now"],
  ["https://a.example.com", ""],
  ["Bob's Plumbing Inc.", "Bob's Plumbing Inc."],
  ["x".repeat(80), `${"x".repeat(59)}…`],
])("puts no link and no long text in a name: %j", (name, shown) => {
  expect(nameInEmail(name)).toBe(shown);
});

it("carries on by itself once they are", async () => {
  const { sb } = world("2026-12-28T20:19:59+00:00");
  const res = await send("POST", "/company/ownership/backup", { member_id: ID });
  expect(res.status).not.toBe(409);
  expect(sb.find("POST", "/rest/v1/rpc/api_set_backup_owner")).toHaveLength(1);
});

const LEADERS = [
  { user_id: OTHER, email: "dana@example.com", locale: "en", token: "t1" },
  { user_id: ID, email: "camille@example.com", locale: "fr-CA", token: "t2" },
];
const CHANGES: BigChange[] = [
  { event: "workspace_closed", erasedOn: "2027-01-27T20:20:00Z" },
  { event: "number_released", number: "(416) 555-0142", isLandline: false },
  { event: "number_released", number: "(416) 555-0143", isLandline: true },
  { event: "ownership_offered" },
  { event: "ownership_claimed" },
  { event: "ownership_taken" },
  { event: "many_deleted" },
];

it.each(CHANGES)("tells everybody who ran it a week ago: $event", async (change) => {
  const { sb, sent } = world(null);
  sb.on("POST", "/rest/v1/rpc/api_link_leaders", () => LEADERS);
  const told = await tellLeaders(env, { companyId: COMPANY_ID, actorId: OTHER, change });
  expect(told).toEqual(["dana@example.com", "camille@example.com"]);

  const [own, other] = sent;
  // The one whose account did it, in their own language, and somebody else in theirs.
  expect(own.text).toMatch(/^You /);
  expect(other.text).toMatch(/^Dana Reyes (?:a|est) /);
  expect(own.text).toContain(`This wasn't me: ${env.APP_ORIGIN}/not-me/t1`);
  expect(other.text).toContain(`Ce n’était pas moi : ${env.APP_ORIGIN}/not-me/t2`);
  expect(own.html).toContain(`href="${env.APP_ORIGIN}/not-me/t1"`);
  expect(own.text.includes("keep arriving")).toBe(change.event !== "workspace_closed");
  expect({ en: [own.subject, own.text.split("\n")[0]], fr: [other.subject, other.text.split("\n")[0]] })
    .toMatchSnapshot();
});

it("never fails the change it tells about", async () => {
  const { sb } = world(null);
  sb.on("POST", "/rest/v1/rpc/api_link_leaders", () => new Response("no", { status: 500 }));
  await expect(tellLeaders(env, { companyId: COMPANY_ID, actorId: OTHER, change: { event: "many_deleted" } }))
    .resolves.toEqual([]);
});
