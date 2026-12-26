import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import type { WorkersAi } from "../env";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { louRoutes } from "./lou";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";

let auth: TestAuth;
beforeAll(async () => { auth = await createTestAuth(env); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** The other routes, behind the same sign-in and capability checks as the real ones. */
const seen = vi.fn();
const others = new Hono<AppEnv>();
others.get("/company", (c) => c.json({ timezone: "America/Toronto" }));
others.get("/members", (c) => c.json({ data: [{ user_id: auth.subject, display_name: "Sam", role: "member", deactivated_at: null }] }));
others.get("/payment-requests", requireCapability("conversations.read"), (c) => {
  seen(c.get("companyId"), c.get("userId"), c.get("role"));
  return c.json({ data: [], total: 0, totals: [] });
});
others.get("/quotes", requireCapability("settings.manage"), (c) => c.json({ data: [{ secret: "only for the owner" }] }));

const app: Hono<AppEnv> = buildTestApp(louRoutes((request, bindings, ctx) => app.fetch(request, bindings, ctx)), others);

const MONEY = { response: { look: [{ tool: "money" }] } };

async function ask(
  { role = "member", settings = null, answers = [], body = { question: "Who owes us money?" }, bindings = {} }: {
    role?: string; settings?: object | null; answers?: unknown[]; body?: object; bindings?: object;
  },
) {
  const run = vi.fn(async (_model: string, _input: Record<string, unknown>) => answers.shift());
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  sb.on("GET", "/rest/v1/company_ai_settings", () => (settings ? [settings] : []));
  sb.on("GET", "/rest/v1/companies", () => [{ subscription_status: "active" }]);
  sb.on("GET", "/rest/v1/feature_flags", () => []);
  sb.on("POST", "/rest/v1/rpc/ai_usage_reserve", () => ({ count: 1, over_cap: false, reached_cap: false }));
  stubFetch(jwksRoute(auth), sb.route);
  const response = await apiRequest(app, { ...env, AI: { run } satisfies WorkersAi, ...bindings }, await auth.token(), "/v1/lou/ask", {
    method: "POST", companyId: COMPANY_ID, body,
  });
  return { response, run, sb };
}

describe("POST /v1/lou/ask", () => {
  it("reads as the person asking, and can't read what they can't", async () => {
    const { response, run } = await ask({ answers: [MONEY, { response: { answer: "Nobody owes you money.", sources: [] } }] });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ answer: "Nobody owes you money.", sources: [], reason: null });
    expect(seen).toHaveBeenCalledWith(COMPANY_ID, auth.subject, "member");
    expect(JSON.stringify(run.mock.calls[1][1])).not.toContain("only for the owner");
  });

  it("answers nothing and spends nothing when the workspace turned it off", async () => {
    const { response, run, sb } = await ask({ settings: { ask_lou: false } });
    await expect(response.json()).resolves.toEqual({ answer: null, sources: [], reason: "disabled" });
    expect(run).not.toHaveBeenCalled();
    expect(sb.calls.some((call) => call.path.endsWith("ai_usage_reserve"))).toBe(false);
  });

  it("holds back one person asking too fast", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const { response, run } = await ask({ bindings: { AI_MEMBER_RATE_LIMITER: { limit } } });
    await expect(response.json()).resolves.toMatchObject({ reason: "rate_limited" });
    expect(limit).toHaveBeenCalledWith({ key: `${COMPANY_ID}:${auth.subject}` });
    expect(run).not.toHaveBeenCalled();
  });

  it("is for whoever can open the conversations", async () => {
    await expect(ask({ role: "read_only" })).resolves.toMatchObject({ response: { status: 200 } });
    const { response, run } = await ask({ role: "bookkeeper" });
    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([["blanks", { question: "  " }], ["one that is too long", { question: "x".repeat(501) }], ["nothing", {}]])("refuses %s", async (_case, body) => {
    const { response } = await ask({ body });
    expect(response.status).toBe(422);
  });
});
