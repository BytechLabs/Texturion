import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import type { Env } from "../env";
import { hashToken } from "../public-links/tokens";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { calendarPublicRoutes } from "./calendar-oauth";

const CONNECTION_ID = "cccccccc-1111-4222-8333-444444444444";
const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const STATE = "S".repeat(43);

function configuredEnv(): Env {
  return {
    ...completeEnv(),
    GOOGLE_CALENDAR_CLIENT_ID: "google-client",
    GOOGLE_CALENDAR_CLIENT_SECRET: "google-secret",
    MICROSOFT_CALENDAR_CLIENT_ID: "microsoft-client",
    MICROSOFT_CALENDAR_CLIENT_SECRET: "microsoft-secret",
    MICROSOFT_CALENDAR_TENANT: "common",
    CALENDAR_TOKEN_ENCRYPTION_KEYS: JSON.stringify({ v1: KEY }),
    CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY: "v1",
  };
}

const app = new Hono<AppEnv>();
app.route("/", calendarPublicRoutes);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function callback(env: Env, provider: string, query: string) {
  return app.fetch(
    new Request(`https://api.loonext.com/calendar/oauth/${provider}/callback?${query}`),
    env,
  );
}

describe("calendar OAuth callback", () => {
  it("hands the result to the signed-in app without finishing anything itself", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    stubFetch(sb.route);

    const response = await callback(env, "google", `state=${STATE}&code=provider%2Fcode`);

    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const location = new URL(response.headers.get("location")!);
    expect(`${location.origin}${location.pathname}${location.search}`).toBe(
      "https://app.loonext.com/settings/profile?calendar=finish",
    );
    // After the "#", so it reaches no server log.
    expect(Object.fromEntries(new URLSearchParams(location.hash.slice(1)))).toEqual({
      calendar_provider: "google",
      calendar_state: STATE,
      calendar_code: "provider/code",
    });
    expect(sb.calls).toHaveLength(0);
  });

  it.each([
    ["the member said no", "google", `state=${STATE}&error=access_denied`],
    ["there is no code", "google", `state=${STATE}`],
    ["the state is not one of ours", "google", "state=short&code=provider-code"],
    ["the code is too long", "google", `state=${STATE}&code=${"c".repeat(4097)}`],
    ["the provider is unknown", "other", `state=${STATE}&code=provider-code`],
  ])("goes back to settings with a failure when %s", async (_why, provider, query) => {
    const response = await callback(configuredEnv(), provider, query);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://app.loonext.com/settings/profile?calendar=failed",
    );
  });
});

async function postPublic(env: Env, path: string, init: RequestInit) {
  return app.fetch(new Request(`https://api.loonext.com${path}`, init), env);
}

describe("calendar provider webhooks", () => {
  it("echoes Graph's decoded validation token exactly", async () => {
    const env = configuredEnv();
    const response = await postPublic(
      env,
      "/calendar/webhooks/microsoft?validationToken=hello%2Bthere%2F%3D",
      { method: "POST" },
    );
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("hello+there/=");
    expect(response.headers.get("content-type")).toContain("text/plain");
  });

  it("rejects Google header spoofing with the same response as an unknown watch", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_request_calendar_pull", () => ({
      outcome: "ignored",
    }));
    stubFetch(sb.route);

    const malformed = await postPublic(env, "/calendar/webhooks/google", {
      method: "POST",
      headers: {
        "X-Goog-Channel-ID": "watch-1",
        "X-Goog-Resource-ID": "resource-1",
        "X-Goog-Channel-Token": "too-short",
        "X-Goog-Resource-State": "exists",
        "X-Goog-Message-Number": "1",
      },
    });
    expect(malformed.status).toBe(404);
    await expect(malformed.text()).resolves.toBe("Not found");
    expect(sb.find("POST", "/rest/v1/rpc/api_request_calendar_pull")).toHaveLength(0);

    const unknown = await postPublic(env, "/calendar/webhooks/google", {
      method: "POST",
      headers: {
        "X-Goog-Channel-ID": "watch-1",
        "X-Goog-Resource-ID": "resource-1",
        "X-Goog-Channel-Token": "T".repeat(43),
        "X-Goog-Resource-State": "exists",
        "X-Goog-Message-Number": "2",
      },
    });
    expect(unknown.status).toBe(404);
    await expect(unknown.text()).resolves.toBe("Not found");
  });

  it("hashes Google client state and coalesces duplicate notifications through the RPC", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    let generation = 0;
    sb.on("POST", "/rest/v1/rpc/api_request_calendar_pull", () => {
      generation += 1;
      return { outcome: "queued", connection_id: CONNECTION_ID, generation };
    });
    stubFetch(sb.route);
    const token = "T".repeat(43);
    const init: RequestInit = {
      method: "POST",
      headers: {
        "X-Goog-Channel-ID": "watch-1",
        "X-Goog-Resource-ID": "resource-1",
        "X-Goog-Channel-Token": token,
        "X-Goog-Resource-State": "exists",
        "X-Goog-Message-Number": "42",
      },
    };

    expect((await postPublic(env, "/calendar/webhooks/google", init)).status).toBe(204);
    expect((await postPublic(env, "/calendar/webhooks/google", init)).status).toBe(204);
    const calls = sb.find("POST", "/rest/v1/rpc/api_request_calendar_pull");
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toEqual({
      p_provider: "google",
      p_subscription_id: "watch-1",
      p_resource_id: "resource-1",
      p_client_state_hash: await hashToken(token),
    });
    expect(JSON.stringify(calls)).not.toContain(token);
  });

  it("validates, hashes, and deduplicates Microsoft notification client state", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_request_calendar_pulls", () => ({ requested: 1, queued: 1 }));
    stubFetch(sb.route);
    const token = "M".repeat(43);

    const response = await postPublic(env, "/calendar/webhooks/microsoft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        value: [
          {
            subscriptionId: "graph-watch",
            clientState: token,
            resource: "Users/abc/Events/event-1",
          },
          {
            subscriptionId: "graph-watch",
            clientState: token,
            resource: "Users/abc/Events/event-1",
          },
        ],
      }),
    });
    expect(response.status).toBe(202);
    const calls = sb.find("POST", "/rest/v1/rpc/api_request_calendar_pulls");
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.body).toEqual({
      p_provider: "microsoft",
      p_requests: [{
        subscription_id: "graph-watch",
        resource_id: "Users/abc/Events/event-1",
        client_state_hash: await hashToken(token),
      }],
    });
    expect(JSON.stringify(call)).not.toContain(token);
  });

  it("rejects an oversized Microsoft webhook before calling the database", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    stubFetch(sb.route);

    const response = await postPublic(env, "/calendar/webhooks/microsoft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Deliberately no Content-Length header: the streaming cap must protect
      // chunked requests too, not only well-behaved provider deliveries.
      body: JSON.stringify({ value: [], padding: "x".repeat(140 * 1024) }),
    });

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe("Not found");
    expect(sb.calls).toHaveLength(0);
  });

  it("asks the database once for a large delivery, and refuses it if a notice is unknown", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    let queued = 24;
    sb.on("POST", "/rest/v1/rpc/api_request_calendar_pulls", () => ({ requested: 24, queued }));
    stubFetch(sb.route);
    const deliver = () => postPublic(env, "/calendar/webhooks/microsoft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        value: Array.from({ length: 24 }, (_, index) => ({
          subscriptionId: `graph-watch-${index}`,
          clientState: "B".repeat(43),
        })),
      }),
    });

    expect((await deliver()).status).toBe(202);
    expect(sb.calls).toHaveLength(1);
    queued = 23;
    expect((await deliver()).status).toBe(404);
  });

  it.each(["google", "microsoft"])(
    "turns away too many %s notices from one address before the database",
    async (provider) => {
      const limit = vi.fn(async () => ({ success: false }));
      const env = { ...configuredEnv(), CALENDAR_WEBHOOK_RATE_LIMITER: { limit } };
      const sb = supabaseStub(env);
      stubFetch(sb.route);

      const response = await postPublic(env, `/calendar/webhooks/${provider}`, {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.7" },
        body: "{}",
      });

      expect(response.status).toBe(503);
      expect(limit).toHaveBeenCalledWith({ key: "calendar-webhook:203.0.113.7" });
      expect(sb.calls).toHaveLength(0);
    },
  );
});
