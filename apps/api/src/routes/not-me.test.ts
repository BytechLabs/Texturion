/** The page behind "This wasn't me". */
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { EMAIL_URL, sentEmail } from "../test/email-support";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { notMeRoutes } from "./not-me";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const PRESSER = "3c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const MATE = "4c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const MATES_PLACE = "5c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const LINK = {
  company_id: COMPANY_ID, user_id: PRESSER, company_name: "Harbour Plumbing", timezone: "America/Toronto",
  locale: "en", event: "many_deleted", stopped_until: null,
};
const STOPPED = {
  ...LINK, stopped_until: "2026-12-31T20:20:00+00:00", first: true, sign_out: true,
};

const app = new Hono<AppEnv>();
app.route("/", notMeRoutes);
app.onError((_, c) => c.json({}, 500));

afterEach(() => {
  vi.unstubAllGlobals();
});

function world(answers: { link?: object | null; pressed?: object | null; signOutFails?: boolean; ended?: object; olderKeys?: object[] }) {
  const sb = supabaseStub(env);
  const sent: Awaited<ReturnType<typeof sentEmail>>[] = [];
  sb.on("POST", "/rest/v1/rpc/api_read_not_me_link", () => Response.json(answers.link ?? null));
  sb.on("POST", "/rest/v1/rpc/api_stop_changes", () => Response.json(answers.pressed ?? null));
  sb.on("POST", "/rest/v1/rpc/api_revoke_sessions", () => ({ sessions: 2, devices: 1, voice_credentials: [] }));
  sb.on("POST", "/rest/v1/rpc/api_sign_member_out", () =>
    answers.signOutFails ? new Response("no", { status: 500 }) : { outcome: "signed_out", voice_credentials: [] });
  sb.on("POST", "/rest/v1/rpc/api_end_new_ways_in", () => answers.ended ?? { invites: 1, api_keys: 1, webhooks: 0, apps: 0, calendars: 2 });
  sb.on("GET", "/rest/v1/api_keys", () => answers.olderKeys ?? []);
  sb.on("GET", "/rest/v1/webhook_endpoints", () => []);
  sb.on("POST", "/rest/v1/audit_log", () => []);
  sb.on("GET", "/rest/v1/companies", () => [{ name: "Harbour Plumbing", timezone: "America/Toronto" }]);
  sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Dana Reyes" }]);
  sb.on("GET", "/rest/v1/company_members", () => [
    { id: "6c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f", user_id: PRESSER },
    { id: MATES_PLACE, user_id: MATE },
  ]);
  sb.on("POST", "/rest/v1/rpc/api_hear_of_a_stop", () => [
    { user_id: PRESSER, email: "dana@example.com", locale: "en" },
    { user_id: MATE, email: "camille@example.com", locale: "fr-CA" },
  ]);
  stubFetch(async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    sent.push(await sentEmail(request));
    return Response.json({ MessageId: "m" });
  }, sb.route);
  return { sb, sent };
}

const call = (method: string) => app.request("/not-me/secret", { method, headers: { Origin: env.APP_ORIGIN } }, env);

it("shows what the press does, and changes nothing", async () => {
  const { sb } = world({ link: LINK });
  const res = await call("GET");
  expect(res.headers.get("x-robots-tag")).toContain("noindex");
  await expect(res.json()).resolves.toEqual({
    locale: "en", company_name: "Harbour Plumbing", is_closed: false, stopped_until: null,
  });
  expect(sb.calls.map(({ path }) => path)).toEqual(["/rest/v1/rpc/api_read_not_me_link"]);
  // Only the link's hash leaves the Worker.
  expect(JSON.stringify(sb.calls[0].body)).not.toContain("secret");
});

it("stops changes, signs everybody out and tells the others", async () => {
  const { sb, sent } = world({ pressed: STOPPED });
  const res = await call("POST");
  expect(res.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
  await expect(res.json()).resolves.toMatchObject({ stopped_until: expect.stringMatching(/^December 31 at 3:20/) });

  expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions").map(({ body }) => body)).toEqual([
    expect.objectContaining({ p_user_id: PRESSER, p_session_ids: null, p_except: null }),
  ]);
  expect(sb.find("POST", "/rest/v1/rpc/api_sign_member_out").map(({ body }) => body)).toEqual([
    { p_company_id: COMPANY_ID, p_member_id: MATES_PLACE },
  ]);
  expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
    action: "workspace.changes_stopped", actor_user_id: PRESSER, after: { api_keys: 1 },
  });
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[0].text).toMatch(/Until December 31 at 3:20\sp\.m\., nobody can delete/);
  expect(sent[0].text).toContain("Open invites were canceled. Switched off, because they were added in the last 7 days: API keys, calendars.");
  expect(sent[0].text).not.toContain("there too");
  expect(sent[0].html).toContain(`href="${env.APP_ORIGIN}/reset-password"`);
  expect(sent[1].text).toMatch(/avant le 31 décembre à 15\sh\s20\./);
  expect(sent[1].subject).toBe("Harbour Plumbing : les changements sont bloqués pendant 72 heures");
});

it("answers with an error when somebody couldn't be signed out, so it is pressed again", async () => {
  const { sb, sent } = world({ pressed: STOPPED, signOutFails: true });
  expect((await call("POST")).status).toBe(500);
  expect(sb.find("POST", "/rest/v1/rpc/api_revoke_sessions")).toHaveLength(1);
  await vi.waitFor(() => expect(sent).toHaveLength(2));
});

it("does nothing twice", async () => {
  const { sb, sent } = world({ pressed: { ...STOPPED, first: false, sign_out: false } });
  expect((await call("POST")).status).toBe(200);
  expect(sb.calls.map(({ path }) => path)).toEqual(["/rest/v1/rpc/api_stop_changes"]);
  expect(sent).toEqual([]);
});

it("says the same for every link that does nothing", async () => {
  world({});
  expect((await call("GET")).status).toBe(404);
  expect((await call("POST")).status).toBe(404);
});

it("doesn't call a link old because too many were opened", async () => {
  world({ link: LINK });
  const busy = { ...env, PUBLIC_LINK_RATE_LIMITER: { limit: async () => ({ success: false }) } };
  const res = await app.request("/not-me/secret", {}, busy);
  expect(res.status).toBe(429);
  expect(res.headers.get("x-robots-tag")).toContain("noindex");
});

it("names only the keys and connections there are", async () => {
  const { sent } = world({
    pressed: STOPPED, olderKeys: [{ id: "k" }], ended: { invites: 0, api_keys: 0, webhooks: 0, apps: 0, calendars: 0 },
  });
  await call("POST");
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[0].text).not.toMatch(/Switched off|invites/);
  expect(sent[0].text).toContain("Check the API keys and webhooks there too.");
});
