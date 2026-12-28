/**
 * Push-to-wake incoming-call alert (#135). Covers what incoming-call.ts OWNS on
 * top of the shared Web Push crypto (round-tripped in webpush.test.ts): the
 * push_enabled preference filter (#146), the dead-subscription prune, and the
 * error report on every non-OK outcome (#142). Real RFC 8291 crypto reaches a
 * stubbed push endpoint; capture is mocked to assert reporting.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { exceptionsCaptured, resetCaptures } from "../test/capture-mock";
import { fcmEnv, fcmService, makeServiceAccount } from "../test/fcm-account";
import { supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { encodeBase64Url } from "./webpush";
import { notifyIncomingCall } from "./incoming-call";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const env = completeEnv();
const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const USER_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const USER_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const PUSH_ORIGIN = "https://fcm.googleapis.com";

beforeEach(() => {
  resetCaptures();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A stored subscription row with a REAL P-256 key pair (so encryptPushPayload
 *  succeeds and the send reaches the stubbed endpoint). */
async function makeSubRow(userId: string, endpoint: string) {
  const uaKeys = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const uaPublic = new Uint8Array(
    (await crypto.subtle.exportKey("raw", uaKeys.publicKey)) as ArrayBuffer,
  );
  return {
    id: `sub-${userId}`,
    user_id: userId,
    endpoint,
    p256dh: encodeBase64Url(uaPublic),
    auth: encodeBase64Url(authSecret),
  };
}

/** Stubbed push endpoint: every POST resolves with the given HTTP status. */
function pushEndpoint(status: number): FetchRoute {
  return (url, request) =>
    url.origin === PUSH_ORIGIN && request.method === "POST"
      ? new Response(null, { status })
      : undefined;
}

const INPUT = {
  companyId: COMPANY_ID,
  caller: "+16135551000",
  callSessionId: "sess-1",
} as const;

describe("notifyIncomingCall — push_enabled filter (#146)", () => {
  it("skips a member who disabled push and never queries their subscription", async () => {
    const sb: SupabaseStub = supabaseStub(env);
    let subQueryFilter = "";
    // USER_A has no prefs row (default ON); USER_B explicitly disabled push.
    sb.on("GET", "/rest/v1/notification_prefs", () => [
      { user_id: USER_B, push_enabled: false },
    ]);
    sb.on("GET", "/rest/v1/push_subscriptions", (call) => {
      subQueryFilter = call.url.searchParams.get("user_id") ?? "";
      return []; // no subscriptions — we only assert the audience here
    });
    stubFetch(sb.route);

    await notifyIncomingCall(env, getDb(env), {
      ...INPUT,
      userIds: [USER_A, USER_B],
    });

    // Only the push-enabled member survives to the subscription query.
    expect(subQueryFilter).toContain(USER_A);
    expect(subQueryFilter).not.toContain(USER_B);
    // And only a device whose sign-in opens this workspace.
    expect(
      sb.find("GET", "/rest/v1/push_subscriptions")[0].url.searchParams.get("push_workspaces"),
    ).toBe(`cs.{${INPUT.companyId}}`);
  });

  it("does not even query subscriptions when everyone disabled push", async () => {
    const sb = supabaseStub(env);
    let subQueried = false;
    sb.on("GET", "/rest/v1/notification_prefs", () => [
      { user_id: USER_A, push_enabled: false },
    ]);
    sb.on("GET", "/rest/v1/push_subscriptions", () => {
      subQueried = true;
      return [];
    });
    stubFetch(sb.route);

    await notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] });
    expect(subQueried).toBe(false);
  });
});

describe("notifyIncomingCall — observability + prune (#142)", () => {
  it("prunes a gone (410) subscription as a LOG, not an error report", async () => {
    const sb = supabaseStub(env);
    const sub = await makeSubRow(USER_A, `${PUSH_ORIGIN}/send/abc`);
    let deletedId = "";
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", "/rest/v1/push_subscriptions", () => [sub]);
    // The reachability probe still finds a device token — user reachable.
    sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: "dt-1" },
    ]);
    sb.on("DELETE", "/rest/v1/push_subscriptions", (call) => {
      deletedId = call.url.searchParams.get("id") ?? "";
      return new Response(null, { status: 204 });
    });
    stubFetch(sb.route, pushEndpoint(410));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] });

    expect(deletedId).toBe(`eq.${sub.id}`);
    // Routine lifecycle: NO PostHog exception (founder: expected ≠ error) — the
    // prune is a log line, host only, never the per-device endpoint path.
    expect(exceptionsCaptured()).toEqual([]);
    const line = log.mock.calls.map((c) => String(c[0])).find((m) => m.includes("pruned"));
    expect(line).toBeDefined();
    // The HOST of the fixture endpoint, which #576 (2) made a real push
    // service. The assertion is that the log names the host and not the
    // per-device path, so it follows the fixture rather than pinning a
    // literal that moves whenever the fixture does.
    expect(line).toContain(new URL(PUSH_ORIGIN).hostname);
    expect(line).toContain("410");
    expect(line).not.toContain("/send/abc");
    log.mockRestore();
  });

  it("escalates ONLY when a prune leaves the member with zero push channels (#142)", async () => {
    const sb = supabaseStub(env);
    const sub = await makeSubRow(USER_A, `${PUSH_ORIGIN}/send/abc`);
    let dispatched = false;
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    // First read dispatches to the one (dying) subscription; the
    // post-prune reachability probe then finds nothing anywhere.
    sb.on("GET", "/rest/v1/push_subscriptions", () => {
      if (dispatched) return [];
      dispatched = true;
      return [sub];
    });
    sb.on("GET", "/rest/v1/device_push_tokens", () => []);
    sb.on("DELETE", "/rest/v1/push_subscriptions", () => new Response(null, { status: 204 }));
    stubFetch(sb.route, pushEndpoint(410));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] });

    // The documented push-to-wake outage lead: ring-when-closed is dead for
    // this member until a device re-registers.
    expect(exceptionsCaptured()).toHaveLength(1);
    const [{ error: msg, context }] = exceptionsCaptured();
    expect(context.level).toBe("warning");
    expect(msg).toContain("NO push channels");
    expect(msg).toContain(USER_A);
    log.mockRestore();
  });

  it("reports a non-OK delivery (403) as a warning WITHOUT pruning, never throws", async () => {
    const sb = supabaseStub(env);
    const sub = await makeSubRow(USER_A, `${PUSH_ORIGIN}/send/xyz`);
    let deleteCalled = false;
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", "/rest/v1/push_subscriptions", () => [sub]);
    sb.on("DELETE", "/rest/v1/push_subscriptions", () => {
      deleteCalled = true;
      return new Response(null, { status: 204 });
    });
    stubFetch(sb.route, pushEndpoint(403));

    await expect(
      notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] }),
    ).resolves.toMatchObject({ unreachableUserIds: expect.any(Array) });

    expect(deleteCalled).toBe(false);
    expect(exceptionsCaptured()).toHaveLength(1);
    const [{ error: msg, context }] = exceptionsCaptured();
    expect(context.level).toBe("warning");
    expect(msg).toContain("403");
  });

  it("stays silent (no error report) on a clean 201 delivery", async () => {
    const sb = supabaseStub(env);
    const sub = await makeSubRow(USER_A, `${PUSH_ORIGIN}/send/ok`);
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", "/rest/v1/push_subscriptions", () => [sub]);
    stubFetch(sb.route, pushEndpoint(201));

    await notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] });

    expect(exceptionsCaptured()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// #151 native device push: the call wake reaches registered Android/iOS
// devices as an FCM HIGH-priority, 45s-TTL send with the same kind:'call'
// payload. Shapes are covered in fcm.test.ts; this asserts the wiring, the
// prune, and that the token value never leaks into PostHog.
// ---------------------------------------------------------------------------

const DEVICE_ROW_ID = "50000000-aaaa-4000-8000-000000000001";
const DEVICE_TOKEN = "secret-device-token-abc";

function nativeWorld(tokens: unknown[]): {
  sb: SupabaseStub;
  deleted: string[];
} {
  const sb = supabaseStub(env);
  const deleted: string[] = [];
  sb.on("GET", "/rest/v1/notification_prefs", () => []);
  sb.on("GET", "/rest/v1/push_subscriptions", () => []);
  sb.on("GET", "/rest/v1/device_push_tokens", () => tokens);
  sb.on("DELETE", "/rest/v1/device_push_tokens", (call) => {
    deleted.push(call.url.searchParams.get("id") ?? "");
    return new Response(null, { status: 204 });
  });
  return { sb, deleted };
}

describe("notifyIncomingCall — native device push (#151)", () => {
  it("skips the token query entirely when FCM is not configured", async () => {
    const sb = supabaseStub(env);
    sb.on("GET", "/rest/v1/notification_prefs", () => []);
    sb.on("GET", "/rest/v1/push_subscriptions", () => []);
    stubFetch(sb.route); // an unstubbed device_push_tokens GET would throw

    await notifyIncomingCall(env, getDb(env), { ...INPUT, userIds: [USER_A] });
    expect(sb.find("GET", "/rest/v1/device_push_tokens")).toHaveLength(0);
  });

  it("delivers the kind:'call' wake payload at HIGH priority with the 45s ring TTL", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = nativeWorld([
      {
        id: DEVICE_ROW_ID,
        user_id: USER_A,
        platform: "android",
        token: DEVICE_TOKEN,
      },
    ]);
    stubFetch(world.sb.route, ...service.routes);
    const env2 = fcmEnv(account);

    await notifyIncomingCall(env2, getDb(env2), { ...INPUT, userIds: [USER_A] });

    expect(service.sends).toHaveLength(1);
    const message = service.sends[0].message as {
      token: string;
      data: Record<string, string>;
      android: { priority: string; ttl: string };
    };
    expect(message.token).toBe(DEVICE_TOKEN);
    expect(message.android).toEqual({ priority: "HIGH", ttl: "45s" });
    expect(message.data.kind).toBe("call");
    expect(message.data.title).toBe("Incoming call");
    expect(message.data.url).toBe("/calls?call=sess-1");
    expect(exceptionsCaptured()).toEqual([]);
  });

  it("uses each device or member's preferred language for the same ring", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const { sb } = nativeWorld([
      { id: DEVICE_ROW_ID, user_id: USER_A, platform: "android", token: DEVICE_TOKEN, locale: "en" },
      { id: "device-b", user_id: USER_B, platform: "ios", token: "token-b", locale: "en" },
    ]);
    sb.on("GET", "/rest/v1/companies", () => [{ locale: "fr-CA" }]);
    sb.on("GET", "/rest/v1/profiles", () => [{ user_id: USER_A, locale: "fr-CA" }]);
    stubFetch(sb.route, ...service.routes);
    const env2 = fcmEnv(account);

    await notifyIncomingCall(env2, getDb(env2), { ...INPUT, caller: null, userIds: [USER_A, USER_B] });

    const byToken = Object.fromEntries(service.sends.map(({ message }) => [String(message.token), message.data]));
    expect(byToken[DEVICE_TOKEN]).toMatchObject({
      title: "Appel entrant",
      body: "Quelqu’un appelle votre numéro professionnel",
      url: "/calls?call=sess-1",
    });
    expect(byToken["token-b"]).toMatchObject({ title: "Incoming call", url: "/calls?call=sess-1" });
  });

  it("names the caller in two parts, and leaves out what is unknown or hidden", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const { sb } = nativeWorld([
      { id: DEVICE_ROW_ID, user_id: USER_A, platform: "android", token: DEVICE_TOKEN, locale: "en" },
    ]);
    stubFetch(sb.route, ...service.routes);
    const env2 = fcmEnv(account);
    const ring = (caller: string | null, callerName: string | null) =>
      notifyIncomingCall(env2, getDb(env2), { ...INPUT, caller, callerName, userIds: [USER_A] });

    await ring("+16045550109", "Dana Smith");
    await ring("+16045550109", null);
    await ring(null, "Dana Smith");

    const [named, unnamed, hidden] = service.sends.map(({ message }) => message.data);
    expect(named).toMatchObject({ caller_name: "Dana Smith", caller_number: "+16045550109" });
    expect(unnamed).toMatchObject({ caller_number: "+16045550109" });
    expect(unnamed).not.toHaveProperty("caller_name");
    expect(hidden).not.toHaveProperty("caller_name");
    expect(hidden).not.toHaveProperty("caller_number");
  });

  it("leaves the ring to the iPhone's own calling system, but still announces a transfer", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const { sb } = nativeWorld([
      { id: DEVICE_ROW_ID, user_id: USER_A, platform: "ios", token: DEVICE_TOKEN, locale: "en" },
    ]);
    stubFetch(sb.route, ...service.routes);
    const env2 = fcmEnv(account);

    await notifyIncomingCall(env2, getDb(env2), { ...INPUT, userIds: [USER_A] });
    await notifyIncomingCall(env2, getDb(env2), {
      ...INPUT, userIds: [USER_A], transfer: { id: "transfer-one", senderUserId: USER_B },
    });

    const [ring, transfer] = service.sends.map(({ message }) => message);
    expect(ring).not.toHaveProperty("notification");
    expect(ring).toMatchObject({ apns: { payload: { aps: { "content-available": 1 } } } });
    expect(transfer).toHaveProperty("notification");
  });

  it("names the sender in the target's language and carries the transfer marker", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const { sb } = nativeWorld([
      { id: DEVICE_ROW_ID, user_id: USER_A, platform: "android", token: DEVICE_TOKEN, locale: "en" },
    ]);
    sb.on("GET", "/rest/v1/profiles", (call) =>
      call.url.searchParams.get("select") === "display_name"
        ? [{ display_name: " Caroline " }]
        : [{ user_id: USER_A, locale: "fr-CA" }]);
    stubFetch(sb.route, ...service.routes);
    const env2 = fcmEnv(account);

    await notifyIncomingCall(env2, getDb(env2), {
      ...INPUT, caller: null, userIds: [USER_A], transfer: { id: "transfer-one", senderUserId: USER_B },
    });

    const [deviceQuery] = sb.find("GET", "/rest/v1/device_push_tokens");
    expect(deviceQuery.url.searchParams.get("user_id")).toBe(`in.(${USER_A})`);
    expect(service.sends).toHaveLength(1);
    expect(service.sends[0].message.data).toMatchObject({
      kind: "call",
      title: "Appel transféré par Caroline",
      body: "Un membre de l’équipe vous transfère un appel",
      url: "/calls?call=sess-1&transfer=transfer-one",
    });
  });

  it("prunes an UNREGISTERED token as a LOG (no error report), never the token value", async () => {
    const account = await makeServiceAccount();
    const service = fcmService({
      sendStatus: 404,
      sendBody: JSON.stringify({
        error: { code: 404, details: [{ errorCode: "UNREGISTERED" }] },
      }),
    });
    const world = nativeWorld([
      {
        id: DEVICE_ROW_ID,
        user_id: USER_A,
        platform: "ios",
        token: DEVICE_TOKEN,
      },
    ]);
    stubFetch(world.sb.route, ...service.routes);
    const env2 = fcmEnv(account);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await notifyIncomingCall(env2, getDb(env2), { ...INPUT, userIds: [USER_A] });

    expect(world.deleted).toEqual([`eq.${DEVICE_ROW_ID}`]);
    // Routine token rotation (reinstall) is a log line, not an error issue
    // (founder: expected ≠ error). The stubbed world still lists the token
    // row on the reachability re-read, so no zero-channels escalation fires.
    expect(exceptionsCaptured()).toEqual([]);
    const line = log.mock.calls.map((c) => String(c[0])).find((m) => m.includes("pruned"));
    expect(line).toBeDefined();
    expect(line).toContain("ios");
    expect(line).toContain("404");
    // The token is a per-device push credential — never logged.
    expect(line).not.toContain(DEVICE_TOKEN);
    log.mockRestore();
  });

  it("reports a non-OK native delivery as a warning WITHOUT pruning, never throws", async () => {
    const account = await makeServiceAccount();
    const service = fcmService({ sendStatus: 429 });
    const world = nativeWorld([
      {
        id: DEVICE_ROW_ID,
        user_id: USER_A,
        platform: "android",
        token: DEVICE_TOKEN,
      },
    ]);
    stubFetch(world.sb.route, ...service.routes);
    const env2 = fcmEnv(account);

    await expect(
      notifyIncomingCall(env2, getDb(env2), { ...INPUT, userIds: [USER_A] }),
    ).resolves.toMatchObject({ unreachableUserIds: expect.any(Array) });

    expect(world.deleted).toEqual([]);
    expect(exceptionsCaptured()).toHaveLength(1);
    const [{ error: msg, context }] = exceptionsCaptured();
    expect(context.level).toBe("warning");
    expect(msg).toContain("429");
    expect(msg).not.toContain(DEVICE_TOKEN);
  });
});
