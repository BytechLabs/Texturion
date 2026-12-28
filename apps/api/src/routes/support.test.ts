import { beforeAll, describe, expect, it } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { FetchRoute, TestAuth } from "../test/support";
import { SUPPORT_DAILY_CAP, supportRoutes } from "./support";
import { EMAIL_URL, sentEmail } from "../test/email-support";

const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";

const app = buildTestApp(supportRoutes);
let auth: TestAuth;

beforeAll(async () => {
  auth = await createTestAuth();
});

function world(options: { limited?: boolean; emailFails?: boolean; sentToday?: number } = {}) {
  const env = {
    ...completeEnv(),
    VERIFY_RATE_LIMITER: { limit: () => Promise.resolve({ success: !options.limited }) },
  };
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder("eeeeeeee-1111-4222-8333-444444444444", "member"));
  sb.on("GET", /^\/auth\/v1\/admin\/users\//, () => ({ id: auth.subject, email: "dana@crew.test" }));
  sb.on("GET", "/rest/v1/profiles", () => ({ display_name: "Dana Cole" }));
  sb.on("GET", "/rest/v1/companies", () => ({ name: "Ace Plumbing", plan: "starter" }));

  sb.on("HEAD", "/rest/v1/audit_log", () =>
    new Response(null, { status: 200, headers: { "content-range": `*/${options.sentToday ?? 0}` } }));
  sb.on("POST", "/rest/v1/audit_log", () => new Response(null, { status: 201 }));

  const mail: { to: string[]; reply_to: string; subject: string; text: string }[] = [];
  const emailRoute: FetchRoute = async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    mail.push(await sentEmail(request));
    return options.emailFails
      ? Response.json({ message: "boom" }, { status: 400 })
      : Response.json({ MessageId: "email_1" });
  };
  stubFetch(jwksRoute(auth), sb.route, emailRoute);

  const post = async (body: unknown) =>
    apiRequest(app, env, await auth.token(), "/v1/support", { method: "POST", companyId: COMPANY_ID, body });
  return { mail, post, sb };
}

describe("POST /v1/support", () => {
  it("sends the message with who wrote it, their workspace and what the app knows", async () => {
    const { mail, post } = world();
    const res = await post({
      message: "My texts to a customer stopped arriving.",
      platform: "android",
      app_version: "1.4.0",
      recent_errors: ["12:04 POST /v1/messages/send 500"],
    });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ reply_to: "dana@crew.test" });
    expect(mail).toHaveLength(1);
    expect(mail[0].to).toEqual(["support@loonext.com"]);
    expect(mail[0].reply_to).toBe("dana@crew.test");
    expect(mail[0].subject).toBe("Message from Ace Plumbing");
    const [{ text }] = mail;
    expect(text.startsWith("My texts to a customer stopped arriving.")).toBe(true);
    for (const line of [
      "From: Dana Cole <dana@crew.test>, member",
      `Workspace: Ace Plumbing (${COMPANY_ID})`,
      "Plan: starter",
      "App: android 1.4.0",
      "12:04 POST /v1/messages/send 500",
    ]) {
      expect(text).toContain(line);
    }
  });

  it("gives everybody who reports the same notice the same subject, with or without words", async () => {
    const { mail, post } = world();
    const res = await post({ message: "", about: "registration_suspended", platform: "web" });
    expect(res.status).toBe(201);
    expect(mail[0].subject).toBe("Problem: registration suspended");
    expect(mail[0].text).not.toContain("Recent errors");
  });

  it("keeps only the six newest errors", async () => {
    const { mail, post } = world();
    await post({
      message: "Help",
      platform: "ios",
      recent_errors: Array.from({ length: 12 }, (_, i) => `failure ${i}`),
    });
    expect(mail[0].text).toContain("failure 5");
    expect(mail[0].text).not.toContain("failure 6");
  });

  it("refuses an empty message that is about nothing", async () => {
    const { mail, post } = world();
    const res = await post({ message: "   ", platform: "web" });
    expect(res.status).toBe(422);
    expect(mail).toEqual([]);
  });

  it("answers with a failure when the email did not go out", async () => {
    const { post } = world({ emailFails: true });
    const res = await post({ message: "Help", platform: "web" });
    expect(res.status).toBe(500);
  });

  it("stops a workspace that has used up its day, and gives the address", async () => {
    const { mail, post, sb } = world({ sentToday: SUPPORT_DAILY_CAP });
    const res = await post({ message: "Help", platform: "web" });
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toMatchObject({
      error: { message_key: "apiRefusals.supportTooMany" },
    });
    expect(mail).toEqual([]);
    const [count] = sb.find("HEAD", "/rest/v1/audit_log");
    expect(count.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(count.url.searchParams.get("action")).toBe("eq.support.message_sent");
  });

  it("sends the last message of the day and counts it, without what was written", async () => {
    const { mail, post, sb } = world({ sentToday: SUPPORT_DAILY_CAP - 1, emailFails: true });
    await post({ message: "The gate code is 4412", platform: "web" });
    expect(mail).toHaveLength(1);
    const rows = sb.find("POST", "/rest/v1/audit_log");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0].body)).toContain("support.message_sent");
    expect(JSON.stringify(rows[0].body)).not.toContain("4412");
  });

  it("asks somebody sending too fast to wait", async () => {
    const { mail, post } = world({ limited: true });
    const res = await post({ message: "Help", platform: "web" });
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toMatchObject({
      error: { message_key: "apiRefusals.supportTooFast" },
    });
    expect(mail).toEqual([]);
  });
});
