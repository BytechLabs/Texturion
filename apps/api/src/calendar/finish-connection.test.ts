import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../public-links/tokens";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import type { FetchRoute } from "../test/support";
import { sealCalendarCredential } from "./crypto";
import { finishCalendarConnection } from "./finish-connection";

const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const USER_ID = "6f0c2f0e-6a5a-4bfa-9b6e-2d6d1a6c9e01";
const CONNECTION_ID = "cccccccc-1111-4222-8333-444444444444";
const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const STATE = "S".repeat(43);
const VERIFIER = "V".repeat(43);
const ACCESS_TOKEN = "access-token-must-not-be-persisted";
const REFRESH_TOKEN = "refresh-token-must-be-encrypted";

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function oauthState(provider: "google" | "microsoft") {
  const sealed = await sealCalendarCredential(
    VERIFIER,
    {
      companyId: COMPANY_ID,
      userId: USER_ID,
      provider,
      purpose: "oauth_pkce_verifier",
    },
    { activeVersion: "v1", keys: { v1: KEY } },
  );
  return {
    company_id: COMPANY_ID,
    user_id: USER_ID,
    provider,
    verifier_ciphertext: sealed.ciphertext,
    verifier_iv: sealed.iv,
    verifier_key_version: sealed.keyVersion,
    redirect_uri: `https://api.loonext.com/calendar/oauth/${provider}/callback`,
  };
}

function finish(env: Env, provider: "google" | "microsoft") {
  return finishCalendarConnection({
    env,
    companyId: COMPANY_ID,
    userId: USER_ID,
    provider,
    state: STATE,
    code: "provider-code",
  });
}

describe(finishCalendarConnection, () => {
  it("consumes state once, encrypts the refresh token, and installs a hashed watch", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    const state = await oauthState("google");
    let consumeCount = 0;
    const tokenForms: URLSearchParams[] = [];
    const calendarAuth: (string | null)[] = [];
    sb.on("POST", "/rest/v1/rpc/api_take_calendar_oauth_state", () => {
      consumeCount += 1;
      return consumeCount === 1
        ? { outcome: "consumed", state }
        : { outcome: "invalid" };
    });
    sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Edmonton" }]);
    let tokenCalls = 0;
    let watchBody: Record<string, unknown> | null = null;
    sb.on("POST", "/rest/v1/rpc/api_complete_calendar_connection", () => {
      expect(watchBody).not.toBeNull();
      return {
        outcome: "connected",
        connection_id: CONNECTION_ID,
        webhook_subscription_id: "watch-row",
        ics_revoked: 1,
        creates_queued: 3,
      };
    });
    const providerRoute: FetchRoute = async (url, request) => {
      if (url.href === "https://oauth2.googleapis.com/token") {
        tokenCalls += 1;
        tokenForms.push(new URLSearchParams(await request.clone().text()));
        return Response.json({
          access_token: ACCESS_TOKEN,
          refresh_token: REFRESH_TOKEN,
          expires_in: 3600,
        });
      }
      if (
        url.href ===
        "https://www.googleapis.com/calendar/v3/calendars/primary"
      ) {
        calendarAuth.push(request.headers.get("Authorization"));
        return Response.json({
          id: "dana@example.com",
          summary: "Dana's jobs",
          timeZone: "America/Toronto",
        });
      }
      if (
        url.href ===
        "https://www.googleapis.com/calendar/v3/calendars/primary/events/watch"
      ) {
        watchBody = await request.clone().json<Record<string, unknown>>();
        return Response.json({
          id: watchBody.id,
          resourceId: "google-resource",
          expiration: String(Date.now() + 86_400_000),
        });
      }
      return undefined;
    };
    stubFetch(providerRoute, sb.route);

    const first = await finish(env, "google");
    expect(first).toBe("connected");
    expect(watchBody).toMatchObject({ address: "https://api.loonext.com/calendar/webhooks/google" });
    expect(tokenForms.map((form) => [form.get("code_verifier"), form.get("code")])).toEqual([[VERIFIER, "provider-code"]]);
    expect(calendarAuth).toEqual([`Bearer ${ACCESS_TOKEN}`]);

    const complete = sb.find(
      "POST",
      "/rest/v1/rpc/api_complete_calendar_connection",
    )[0].body as Record<string, unknown>;
    expect(complete.p_selected_calendar_id).toBe("primary");
    expect(complete.p_selected_calendar_timezone).toBe("America/Toronto");
    expect(complete.p_credential_ciphertext).not.toBe(REFRESH_TOKEN);
    expect(JSON.stringify(complete)).not.toContain(REFRESH_TOKEN);
    expect(JSON.stringify(complete)).not.toContain(ACCESS_TOKEN);

    const clientState = watchBody!.token as string;
    expect(clientState).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(complete.p_client_state_hash).toBe(await hashToken(clientState));
    expect(complete.p_provider_subscription_id).toBe(watchBody!.id);
    expect(complete.p_provider_resource_id).toBe("google-resource");
    expect(JSON.stringify(complete)).not.toContain(clientState);
    expect(
      sb.find(
        "POST",
        "/rest/v1/rpc/api_install_calendar_webhook_subscription",
      ),
    ).toHaveLength(0);

    const replay = await finish(env, "google");
    expect(replay).toBe("failed");
    expect(tokenCalls).toBe(1);
    expect(consumeCount).toBe(2);
  });

  it("refuses a state that was started for the other provider", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_take_calendar_oauth_state", () => ({
      outcome: "consumed",
      state: awaitableState,
    }));
    const awaitableState = await oauthState("google");
    // The responder closes over the settled object; no provider route is
    // registered, so any attempted code exchange fails this test loudly.
    stubFetch(sb.route);

    const response = await finish(env, "microsoft");
    expect(response).toBe("failed");
    expect(sb.find("POST", "/rest/v1/rpc/api_take_calendar_oauth_state")).toHaveLength(1);
    expect(sb.find("POST", "/rest/v1/rpc/api_complete_calendar_connection")).toHaveLength(0);
  });

  it("rejects a token response with no refresh token", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_take_calendar_oauth_state", () => ({
      outcome: "consumed",
      state: stateRow,
    }));
    const stateRow = await oauthState("google");
    const providerRoute: FetchRoute = (url) =>
      url.href === "https://oauth2.googleapis.com/token"
        ? Response.json({ access_token: ACCESS_TOKEN, expires_in: 3600 })
        : undefined;
    stubFetch(providerRoute, sb.route);

    const response = await finish(env, "google");
    expect(response).toBe("failed");
    expect(sb.find("GET", "/rest/v1/companies")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/api_complete_calendar_connection")).toHaveLength(0);
  });

  it("uses Graph's default calendar and the company timezone for Microsoft", async () => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    const stateRow = await oauthState("microsoft");
    sb.on("POST", "/rest/v1/rpc/api_take_calendar_oauth_state", () => ({
      outcome: "consumed",
      state: stateRow,
    }));
    sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Edmonton" }]);
    sb.on("POST", "/rest/v1/rpc/api_complete_calendar_connection", () => ({
      outcome: "connected",
      connection_id: CONNECTION_ID,
    }));
    let subscriptionBody: Record<string, unknown> | null = null;
    const tokenForms: URLSearchParams[] = [];
    const providerRoute: FetchRoute = async (url, request) => {
      if (
        url.href ===
        "https://login.microsoftonline.com/common/oauth2/v2.0/token"
      ) {
        tokenForms.push(new URLSearchParams(await request.clone().text()));
        return Response.json({
          access_token: ACCESS_TOKEN,
          refresh_token: REFRESH_TOKEN,
          expires_in: 3600,
        });
      }
      if (
        url.href ===
        "https://graph.microsoft.com/v1.0/me/calendar?$select=id,name,owner"
      ) {
        return Response.json({
          id: "calendar-id",
          name: "Field schedule",
          owner: { name: "Dana", address: "dana@example.com" },
        });
      }
      if (url.href === "https://graph.microsoft.com/v1.0/subscriptions") {
        subscriptionBody = await request.clone().json<Record<string, unknown>>();
        return Response.json({
          id: "graph-subscription",
          resource: "/me/events",
          expirationDateTime: subscriptionBody.expirationDateTime,
        });
      }
      return undefined;
    };
    stubFetch(providerRoute, sb.route);

    const response = await finish(env, "microsoft");
    expect(tokenForms.map((form) => form.get("code_verifier"))).toEqual([VERIFIER]);
    expect(response).toBe("connected");
    expect(subscriptionBody).toMatchObject({
      changeType: "created,updated,deleted",
      notificationUrl: "https://api.loonext.com/calendar/webhooks/microsoft",
      resource: "/me/events",
    });
    const complete = sb.find(
      "POST",
      "/rest/v1/rpc/api_complete_calendar_connection",
    )[0].body as Record<string, unknown>;
    expect(complete).toMatchObject({
      p_provider: "microsoft",
      p_provider_account_id: "dana@example.com",
      p_provider_account_label: "Dana",
      p_selected_calendar_id: "calendar-id",
      p_selected_calendar_name: "Field schedule",
      p_selected_calendar_timezone: "America/Edmonton",
      p_provider_subscription_id: "graph-subscription",
      p_provider_resource_id: "/me/events",
    });
    const clientState = subscriptionBody!.clientState as string;
    expect(complete.p_client_state_hash).toBe(await hashToken(clientState));
    expect(JSON.stringify(complete)).not.toContain(clientState);
  });

  it.each([
    "replacement_requires_disconnect",
    "disconnect_in_progress",
  ] as const)(
    "returns a safe %s result and stops the rejected provisional watch",
    async (outcome) => {
    const env = configuredEnv();
    const sb = supabaseStub(env);
    const stateRow = await oauthState("google");
    let watchStarted = false;
    sb.on("POST", "/rest/v1/rpc/api_take_calendar_oauth_state", () => ({
      outcome: "consumed",
      state: stateRow,
    }));
    sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Edmonton" }]);
    sb.on("POST", "/rest/v1/rpc/api_complete_calendar_connection", () => {
      expect(watchStarted).toBe(true);
      return {
        outcome,
        provider_account_id: "must-not-leak@example.com",
        selected_calendar_id: "must-not-leak-calendar",
      };
    });
    let stopBody: Record<string, unknown> | null = null;
    const providerRoute: FetchRoute = async (url, request) => {
      if (url.href === "https://oauth2.googleapis.com/token") {
        return Response.json({
          access_token: ACCESS_TOKEN,
          refresh_token: REFRESH_TOKEN,
          expires_in: 3600,
        });
      }
      if (
        url.href ===
        "https://www.googleapis.com/calendar/v3/calendars/primary"
      ) {
        return Response.json({
          id: "dana@example.com",
          summary: "Dana's jobs",
          timeZone: "America/Edmonton",
        });
      }
      if (
        url.href ===
        "https://www.googleapis.com/calendar/v3/calendars/primary/events/watch"
      ) {
        watchStarted = true;
        const body = await request.clone().json<Record<string, unknown>>();
        return Response.json({
          id: body.id,
          resourceId: "provisional-resource",
          expiration: String(Date.now() + 86_400_000),
        });
      }
      if (url.href === "https://www.googleapis.com/calendar/v3/channels/stop") {
        stopBody = await request.clone().json<Record<string, unknown>>();
        return new Response(null, { status: 204 });
      }
      return undefined;
    };
    stubFetch(providerRoute, sb.route);

    const response = await finish(env, "google");
    expect(response).toBe(outcome);
    expect(stopBody).toMatchObject({ resourceId: "provisional-resource" });
    expect(sb.find("PATCH", "/rest/v1/calendar_connections")).toHaveLength(0);
    expect(
      sb.find(
        "POST",
        "/rest/v1/rpc/api_install_calendar_webhook_subscription",
      ),
    ).toHaveLength(0);
    },
  );
});
