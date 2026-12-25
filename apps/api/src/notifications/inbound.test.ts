/**
 * §8 notification pipeline suite: audience resolution (assignee vs all active
 * members, deactivated-assignee fallback), per-user notification_prefs
 * filtering (missing rows read as the §6 defaults), one Resend email per
 * trigger, one Web Push per stored subscription, dead-endpoint cleanup on
 * 410, and never-silent failure aggregation. Only global fetch is stubbed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { fcmEnv, fcmService, makeServiceAccount } from "../test/fcm-account";
import { supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { notificationSnippet, notifyInboundMessage } from "./inbound";
import { deliverSavedInboundAlert } from "./pending-inbound";
import { resendAnswer, sentTogether } from "../test/resend-support";

const env = completeEnv();
const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const NUMBER_ID = "dddddddd-0000-4000-8000-00000000000d";
const OWNER = "10000000-aaaa-4000-8000-000000000001";
const MEMBER = "10000000-aaaa-4000-8000-000000000002";
const SUB_ID = "20000000-aaaa-4000-8000-000000000001";
const PUSH_ENDPOINT = "https://fcm.googleapis.com/fcm/send/";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface World {
  sb: SupabaseStub;
  resend: { calls: unknown[] };
  push: { calls: { url: string; status: number }[] };
  routes: FetchRoute[];
}

function pushedTo(world: World) {
  return world.sb.find("GET", "/rest/v1/push_subscriptions")
    .map((call) => call.url.searchParams.get("user_id"));
}

function buildWorld(options: {
  assignedUserId?: string | null;
  isSpam?: boolean;
  members?: string[];
  /** Role per user id; anything unmapped defaults to 'member' (OWNER→owner). */
  roles?: Record<string, string>;
  /**
   * #480: what the ONE resolver answers for NUMBER_ID — each active member and
   * their effective level. Default: every member at 'text', which is what an
   * un-ruled number means.
   *
   * The fixture names the OUTCOME now rather than the rules that produce it. The
   * precedence those rules go through is asserted where it is implemented,
   * supabase/tests/member_number_level.test.sql NL-1.
   */
  numberLevels?: { user_id: string; role: string; level: string }[];
  prefs?: { user_id: string; email_enabled: boolean; push_enabled: boolean }[];
  companyLocale?: "en" | "fr-CA";
  userLocales?: Record<string, "en" | "fr-CA">;
  /** #694: the mute lookup itself fails. */
  memberPrefsFail?: boolean;
  /** #694: per-conversation mute and follow rows. */
  memberPrefs?: {
    user_id: string;
    muted: boolean;
    muted_until: string | null;
    followed: boolean;
  }[];
  subscriptions?: {
    id: string;
    user_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }[];
  pushStatus?: number;
}): World {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/conversations", () => [
    {
      id: CONVERSATION_ID,
      assigned_user_id: options.assignedUserId ?? null,
      is_spam: options.isSpam ?? false,
      phone_number_id: NUMBER_ID,
      contacts: { name: "Dana Smith", phone_e164: "+16135551000" },
      companies: { locale: options.companyLocale ?? null },
    },
  ]);
  sb.on("GET", "/rest/v1/company_members", () =>
    (options.members ?? [OWNER, MEMBER]).map((user_id) => ({
      user_id,
      role: options.roles?.[user_id] ?? (user_id === OWNER ? "owner" : "member"),
    })),
  );
  sb.on("POST", "/rest/v1/rpc/number_member_levels", () => {
    if (options.numberLevels) return options.numberLevels;
    // An un-ruled number: everybody, full use.
    return (options.members ?? [OWNER, MEMBER]).map((user_id) => ({
      user_id,
      role: options.roles?.[user_id] ?? (user_id === OWNER ? "owner" : "member"),
      level: "text",
    }));
  });
  sb.on("GET", "/rest/v1/notification_prefs", () => options.prefs ?? []);
  sb.on("GET", "/rest/v1/profiles", () =>
    Object.entries(options.userLocales ?? {}).map(([user_id, locale]) => ({ user_id, locale })),
  );
  sb.on("GET", "/rest/v1/conversation_member_prefs", () =>
    options.memberPrefsFail
      ? Response.json({ message: "boom" }, { status: 500 })
      : (options.memberPrefs ?? []),
  );
  sb.on("GET", "/rest/v1/push_subscriptions", () => options.subscriptions ?? []);
  sb.on("DELETE", "/rest/v1/push_subscriptions", () => []);
  sb.on("GET", /^\/auth\/v1\/admin\/users\//, (call) => {
    const userId = call.path.split("/").pop();
    return { id: userId, email: `${userId}@team.example` };
  });

  const resendCalls: unknown[] = [];
  const resendRoute: FetchRoute = async (url, request) => {
    if (!url.href.startsWith("https://api.resend.com/emails")) return undefined;
    const body = await request.clone().json<{ to: string[] } | { to: string[] }[]>();
    resendCalls.push(sentTogether(body));
    return Response.json(resendAnswer(body));
  };

  const pushCalls: { url: string; status: number }[] = [];
  const pushRoute: FetchRoute = (url) => {
    if (!url.href.startsWith(PUSH_ENDPOINT)) return undefined;
    const status = options.pushStatus ?? 201;
    pushCalls.push({ url: url.href, status });
    return new Response(null, { status });
  };

  return {
    sb,
    resend: { calls: resendCalls },
    push: { calls: pushCalls },
    routes: [sb.route, resendRoute, pushRoute],
  };
}

/** A structurally valid (real) subscription for a user. */
async function subscriptionFor(userId: string, suffix: string) {
  const keys = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const raw = new Uint8Array(
    (await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer,
  );
  const b64u = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replaceAll('+', "-")
      .replaceAll('/', "_")
      .replace(/[=]+$/, "");
  return {
    id: SUB_ID,
    user_id: userId,
    endpoint: `${PUSH_ENDPOINT}${suffix}`,
    p256dh: b64u(raw),
    auth: b64u(crypto.getRandomValues(new Uint8Array(16))),
  };
}

const INPUT = {
  companyId: COMPANY_ID,
  conversationId: CONVERSATION_ID,
  body: "Hi, do you do gutters?",
  mediaCount: 0,
};

describe(notificationSnippet, () => {
  it("clips to 80 chars with an ellipsis and collapses whitespace", () => {
    const long = `${"a".repeat(60)} \n\t ${"b".repeat(60)}`;
    const snippet = notificationSnippet(long, 0, "en");
    expect(snippet).toHaveLength(80);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain(`${"a".repeat(60)} b`); // newline run collapsed
    expect(notificationSnippet("short", 0, "en")).toBe("short");
  });

  it("falls back for empty bodies (media vs plain)", () => {
    expect(notificationSnippet("  ", 2, "en")).toBe("Sent an attachment");
    expect(notificationSnippet("", 0, "en")).toBe("Sent a message");
  });

  it("#228: says the same two things to a reader in French", () => {
    // Only the fallbacks are ours. A customer's own words are not copy and
    // must come back byte-identical whatever language the reader is in —
    // translating an inbound text would be inventing one.
    expect(notificationSnippet("  ", 2, "fr-CA")).toBe(
      "A envoyé une pièce jointe",
    );
    expect(notificationSnippet("", 0, "fr-CA")).toBe("A envoyé un message");
    expect(notificationSnippet("Hi, do you do gutters?", 0, "fr-CA")).toBe(
      "Hi, do you do gutters?",
    );
  });
});

describe("notifyInboundMessage (§8)", () => {
  it("preserves the attempt on a failed preferences read and sends once on replay", async () => {
    const beforeSend = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const unavailable = buildWorld({ memberPrefsFail: true });
    stubFetch(...unavailable.routes);
    await expect(notifyInboundMessage(env, { ...INPUT, beforeSend }))
      .rejects.toThrow(/conversation prefs lookup/);
    expect(beforeSend).not.toHaveBeenCalled();

    const recovered = buildWorld({});
    stubFetch(...recovered.routes);
    await notifyInboundMessage(env, { ...INPUT, beforeSend });
    await notifyInboundMessage(env, { ...INPUT, beforeSend });

    expect(beforeSend).toHaveBeenCalledTimes(2);
    expect(recovered.resend.calls).toHaveLength(1);
  });

  it("unassigned: one email to every active member (defaults when prefs rows are missing)", async () => {
    const world = buildWorld({});
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect(world.resend.calls).toHaveLength(1);
    const email = world.resend.calls[0] as {
      to: string[];
      subject: string;
      text: string;
      html: string;
    };
    expect(email.to.toSorted()).toEqual(
      [`${OWNER}@team.example`, `${MEMBER}@team.example`].toSorted(),
    );
    expect(email.subject).toBe("New text from Dana Smith");
    expect(email.text).toContain("Hi, do you do gutters?");
    expect(email.text).toContain(
      `${env.APP_ORIGIN}/inbox/${CONVERSATION_ID}`,
    );
  });

  it("groups new-text emails by the member's language with a workspace fallback", async () => {
    const world = buildWorld({ companyLocale: "fr-CA", userLocales: { [MEMBER]: "en" } });
    stubFetch(...world.routes);
    const beforeSend = vi.fn().mockResolvedValue(true);

    await notifyInboundMessage(env, { ...INPUT, body: "", mediaCount: 1, beforeSend });

    expect(beforeSend).toHaveBeenCalledOnce();
    expect(world.resend.calls).toHaveLength(2);
    expect(world.resend.calls).toEqual(expect.arrayContaining([
      expect.objectContaining({
        to: [`${OWNER}@team.example`],
        subject: "Nouveau texto de Dana Smith",
        text: expect.stringContaining("A envoyé une pièce jointe"),
        html: expect.stringContaining('<html lang="fr-CA">'),
      }),
      expect.objectContaining({
        to: [`${MEMBER}@team.example`],
        subject: "New text from Dana Smith",
        text: expect.stringContaining("Sent an attachment"),
        html: expect.stringContaining('<html lang="en">'),
      }),
    ]));
  });

  it("carries the opt-out footer and List-Unsubscribe header (recurring alert)", async () => {
    const world = buildWorld({});
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as {
      text: string;
      html: string;
      headers?: Record<string, string>;
    };
    const settingsUrl = `${env.APP_ORIGIN}/settings/notifications`;
    expect(email.text).toContain(`Turn these alerts off: ${settingsUrl}`);
    // The opt-out link is present (styled by the #88 branded layout).
    expect(email.html).toContain(`href="${settingsUrl}"`);
    expect(email.html).toContain("Turn these alerts off");
    // The whole email is framed by the shared branded layout.
    expect(email.html).toContain("max-width:560px");
    expect(email.headers).toEqual({ "List-Unsubscribe": `<${settingsUrl}>` });
  });

  it("assigned: only the assignee is notified", async () => {
    const world = buildWorld({ assignedUserId: MEMBER });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to).toEqual([`${MEMBER}@team.example`]);
    // Push subscriptions were queried for the assignee only.
    const [subsCall] = world.sb.find("GET", "/rest/v1/push_subscriptions");
    expect(subsCall.url.searchParams.get("user_id")).toBe(`in.(${MEMBER})`);
  });

  it("#106: a member with no access to the number is dropped from the audience", async () => {
    // An admins-only rule: OWNER keeps full access (always), MEMBER resolves to
    // 'none' and must not receive the snippet/contact name.
    const world = buildWorld({
      numberLevels: [
        { user_id: OWNER, role: "owner", level: "text" },
        { user_id: MEMBER, role: "member", level: "none" },
      ],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to).toEqual([`${OWNER}@team.example`]);
  });

  it("#106: notes-only members still get notified (they can read the thread)", async () => {
    const world = buildWorld({
      members: [MEMBER],
      numberLevels: [{ user_id: MEMBER, role: "member", level: "note" }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to).toEqual([`${MEMBER}@team.example`]);
  });

  it("a deactivated assignee falls back to all active members", async () => {
    // Assignee not in the active-member set (deactivated_at filter).
    const world = buildWorld({
      assignedUserId: "10000000-aaaa-4000-8000-00000000dead",
      members: [OWNER, MEMBER],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);
    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to).toHaveLength(2);
  });

  it("honors per-user prefs: email off → no email; push off → no push", async () => {
    const world = buildWorld({
      members: [OWNER],
      prefs: [{ user_id: OWNER, email_enabled: false, push_enabled: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);
    expect(world.resend.calls).toHaveLength(0);
    expect(world.push.calls).toHaveLength(0);
    // With push disabled for the whole audience, subscriptions are not read.
    expect(world.sb.find("GET", "/rest/v1/push_subscriptions")).toHaveLength(0);
  });

  it("sends one Web Push per stored subscription", async () => {
    const world = buildWorld({
      members: [OWNER],
      subscriptions: [
        await subscriptionFor(OWNER, "device-1"),
        { ...(await subscriptionFor(OWNER, "device-2")), id: crypto.randomUUID() },
      ],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);
    expect(world.push.calls.map((call) => call.url).toSorted()).toEqual([
      `${PUSH_ENDPOINT}device-1`,
      `${PUSH_ENDPOINT}device-2`,
    ]);
  });

  it("deletes the subscription row when the push service says 410 Gone", async () => {
    const world = buildWorld({
      members: [OWNER],
      subscriptions: [await subscriptionFor(OWNER, "expired")],
      pushStatus: 410,
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT); // gone is cleanup, not a failure
    const deletes = world.sb.find("DELETE", "/rest/v1/push_subscriptions");
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url.searchParams.get("id")).toBe(`eq.${SUB_ID}`);
  });

  it("collects push failures and throws (never silent), after attempting email", async () => {
    const world = buildWorld({
      members: [OWNER],
      subscriptions: [await subscriptionFor(OWNER, "broken")],
      pushStatus: 500,
    });
    stubFetch(...world.routes);

    await expect(notifyInboundMessage(env, INPUT)).rejects.toThrow(/1 push and 0 email/);
    expect(world.resend.calls).toHaveLength(1); // email still went out
  });

  it("keeps the Chrome subscription and records no failure for the rig's transport and mail limits", async () => {
    const rigEnv = { ...env, DEPLOY_ENV: "rig" as const, RESEND_API_BASE: "https://edge.example.test/g/resend" };
    const world = buildWorld({ members: [OWNER], subscriptions: [await subscriptionFor(OWNER, "chrome")] });
    const budgetRefusal = vi.fn(async (url: URL) => url.href === `${rigEnv.RESEND_API_BASE}/emails`
      ? new Response(null, { status: 429, headers: { "x-rig-refused-by": "budget.resend_day" } })
      : undefined);
    stubFetch(...world.routes, budgetRefusal);

    await expect(notifyInboundMessage(rigEnv, INPUT)).resolves.toBeUndefined();
    expect(budgetRefusal).toHaveBeenCalledWith(new URL(`${rigEnv.RESEND_API_BASE}/emails`), expect.any(Request));
    expect(world.push.calls).toHaveLength(0);
    expect(world.sb.find("DELETE", "/rest/v1/push_subscriptions")).toHaveLength(0);
  });

  it("never notifies for a spam thread", async () => {
    const world = buildWorld({ isSpam: true });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);
    expect(world.resend.calls).toHaveLength(0);
    expect(world.push.calls).toHaveLength(0);
    expect(world.sb.find("GET", "/rest/v1/company_members")).toHaveLength(0);
  });

  it("tells nobody about a text to a closed workspace's number", async () => {
    const world = buildWorld({ members: [] });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const [members] = world.sb.find("GET", "/rest/v1/company_members");
    expect(members.url.searchParams.get("companies.deleted_at")).toBe("is.null");
    expect(world.resend.calls).toHaveLength(0);
    expect(world.push.calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// #151 native device push: the FCM branch rides the SAME audience/prefs as the
// Web Push branch. Message shapes/TTL/urgency are covered in fcm.test.ts; this
// asserts the WIRING — audience-scoped bounded token query, per-row sends of
// the same payload, the UNREGISTERED prune, and aggregate-throw on failure.
// ---------------------------------------------------------------------------

const DEVICE_ROW_ID = "30000000-aaaa-4000-8000-000000000001";

describe("notifyInboundMessage — native device push (#151)", () => {
  it.each([false, true])("keeps the saved message ID and opt-out state (%s) on native alerts", async (optedOut) => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
      { id: SUB_ID, user_id: OWNER, platform: "ios", token: "tok-i" },
    ]);
    world.sb.on("POST", "/rest/v1/rpc/api_unread_push_badges", () => [{ user_id: OWNER, unread_count: 3 }]);
    world.sb.on("POST", "/rest/v1/rpc/api_mark_inbound_notify_attempted", () => true);
    stubFetch(...world.routes, ...service.routes);
    const pushEnv = fcmEnv(account);
    const messageId = "eeeeeeee-0000-4000-8000-00000000000e";

    await deliverSavedInboundAlert(pushEnv, getDb(pushEnv), {
      ...INPUT,
      messageId,
      optedOut,
      requireUnread: true,
      verdict: { allow_email: false, allow_push: true, notify_reason: "append", emergency: false, media_count: 0 },
    });

    expect(service.sends).toHaveLength(2);
    for (const { message } of service.sends) {
      expect(message.data).toMatchObject({ action_message_id: messageId, can_reply: String(!optedOut) });
    }
    const ios = service.sends.find(({ message }) => message.token === "tok-i");
    expect(ios?.message.apns).toMatchObject({
      payload: { aps: { sound: "default", badge: 3, category: optedOut ? "MESSAGE_READ_ONLY" : "MESSAGE" } },
    });
  });

  it("uses one dedicated, private push for an opt-out hint", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), {
      ...INPUT,
      body: "Please stop texting me",
      optOutHint: true,
      allowEmail: false,
    });

    expect(service.sends).toHaveLength(1);
    expect(service.sends[0].message.data).toMatchObject({
      title: "Opt-out request to review",
      body: "Open the conversation to review the request.",
      url: `${env.APP_ORIGIN}/inbox/${CONVERSATION_ID}`,
    });
    expect(world.resend.calls).toHaveLength(0);
  });

  it("skips the token query entirely (no-op) when FCM is not configured", async () => {
    const world = buildWorld({ members: [OWNER] });
    stubFetch(...world.routes); // an unstubbed device_push_tokens GET would throw

    await notifyInboundMessage(env, INPUT);
    expect(world.sb.find("GET", "/rest/v1/device_push_tokens")).toHaveLength(0);
  });

  it("sends one FCM push per registered device with the same payload contract", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
      { id: crypto.randomUUID(), user_id: OWNER, platform: "ios", token: "tok-b" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), INPUT);

    // Audience-scoped, newest-first, #30-style bounded query. The bound is ten
    // devices PER recipient (#267), so a one-person audience asks for ten.
    const [lookup] = world.sb.find("GET", "/rest/v1/device_push_tokens");
    expect(lookup.url.searchParams.get("user_id")).toBe(`in.(${OWNER})`);
    expect(lookup.url.searchParams.get("order")).toBe("created_at.desc");
    expect(lookup.url.searchParams.get("limit")).toBe("10");

    // One send per row, carrying the §8 payload contract verbatim.
    expect(service.sends).toHaveLength(2);
    const data = service.sends[0].message.data as Record<string, string>;
    expect(data).toEqual({
      title: "Dana Smith",
      body: "Hi, do you do gutters?",
      url: `${env.APP_ORIGIN}/inbox/${CONVERSATION_ID}`,
      // #266: the one collapse identity, shared with web and iOS.
      tag: `conversation:${CONVERSATION_ID}`,
    });

    // #162 iOS coalescing: the iOS send tags apns-collapse-id per
    // conversation, so repeat texts in one thread replace, never stack.
    const iosSend = service.sends.find(
      (send) => (send.message as { token: string }).token === "tok-b",
    );
    expect(iosSend?.message).toMatchObject({
      apns: { headers: { "apns-collapse-id": `conversation:${CONVERSATION_ID}` } },
    });
  });

  it("prunes an UNREGISTERED token row (cleanup, not a failure)", async () => {
    const account = await makeServiceAccount();
    const service = fcmService({
      sendStatus: 404,
      sendBody: JSON.stringify({
        error: { code: 404, details: [{ errorCode: "UNREGISTERED" }] },
      }),
    });
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "dead" },
    ]);
    world.sb.on("DELETE", "/rest/v1/device_push_tokens", () => []);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), INPUT); // never throws for gone

    const deletes = world.sb.find("DELETE", "/rest/v1/device_push_tokens");
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url.searchParams.get("id")).toBe(`eq.${DEVICE_ROW_ID}`);
  });

  it("does not resend after dead-device cleanup fails", async () => {
    const account = await makeServiceAccount();
    const service = fcmService({
      sendStatus: 404,
      sendBody: JSON.stringify({
        error: { code: 404, details: [{ errorCode: "UNREGISTERED" }] },
      }),
    });
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "dead" },
    ]);
    world.sb.on("DELETE", "/rest/v1/device_push_tokens", () =>
      Response.json({ message: "cleanup failed" }, { status: 500 }),
    );
    stubFetch(...world.routes, ...service.routes);

    const beforeSend = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const input = { ...INPUT, beforeSend };
    await expect(notifyInboundMessage(fcmEnv(account), input)).rejects.toThrow(/delivery step\(s\) failed/);
    await notifyInboundMessage(fcmEnv(account), input);

    expect(service.sends).toHaveLength(1);
    expect(world.sb.find("DELETE", "/rest/v1/device_push_tokens")).toHaveLength(1);
    expect(world.resend.calls).toHaveLength(1);
  });

  it("collects native-push failures and throws (never silent), after email + web push", async () => {
    const account = await makeServiceAccount();
    const service = fcmService({ sendStatus: 500 });
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "ios", token: "tok-a" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await expect(notifyInboundMessage(fcmEnv(account), INPUT)).rejects.toThrow(
      /delivery step\(s\) failed/,
    );
    expect(world.resend.calls).toHaveLength(1); // email still went out
  });
});

describe("an emergency reply is escalated, not threaded (#414)", () => {
  // The default away message — on by default, kept by most owners — tells a
  // homeowner "for a no-heat or burst-pipe emergency, reply URGENT and we'll
  // call you". Until now that reply became an ordinary message: normal push
  // priority, deferred in Doze, on a phone face-down on a bedside table.
  const EMERGENCY = { ...INPUT, body: "URGENT no heat", emergency: true };

  it("wakes the WHOLE crew, not just the assignee", async () => {
    // Narrowing to one person is right for an ordinary message — it stops ten
    // people answering the same customer — and wrong for the one message where
    // the cost of that person being asleep is a family in a cold house.
    const world = buildWorld({ assignedUserId: MEMBER });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, EMERGENCY);

    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to.length).toBeGreaterThan(1);
    expect(pushedTo(world)).toEqual(expect.arrayContaining([`in.(${MEMBER})`, `in.(${OWNER})`]));
  });

  it("says what it is before it says who it is from", async () => {
    // A phone on a bedside table shows one line. Web Push bodies are
    // encrypted, so the payload is read through the FCM double — the same
    // string reaches both.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), EMERGENCY);

    const email = world.resend.calls[0] as { subject: string };
    expect(email.subject).toContain("EMERGENCY");
    const data = service.sends[0].message.data as Record<string, string>;
    expect(data.title).toContain("EMERGENCY");
  });

  it("wakes the phone, and keeps its own place on the lock screen", async () => {
    // HIGH is the whole mechanism — at NORMAL the alert is deferred in Doze,
    // which is precisely where this promise died. And coalescing it under
    // `conversation:<id>` would let the next ordinary text in the thread
    // replace it thirty seconds later.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), EMERGENCY);

    const sent = service.sends[0].message;
    expect((sent.data as Record<string, string>).tag).toBe(
      `emergency:${CONVERSATION_ID}`,
    );
    expect(JSON.stringify(sent)).toContain("HIGH");
  });

  it("sends the discriminator the phones route on (#564)", async () => {
    // Without it the phones had nothing to branch on, so an URGENT text posted
    // to the ordinary Messages channel at ordinary importance — silenced by the
    // same switch as "on my way?" — while the reply we send that customer says
    // the crew has been alerted. Every existing test here passed throughout,
    // because nothing looked for the field.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), EMERGENCY);

    const data = service.sends[0].message.data as Record<string, string>;
    expect(data.kind).toBe("emergency");
  });

  it("marks it time-sensitive on an iPhone, so a Focus lets it through (#564)", async () => {
    // apns-priority 10 only means "deliver now". The INTERRUPTION LEVEL is what
    // a Focus reads, and its default (`active`) is exactly what a Focus holds
    // back. Not `critical`: that overrides silent mode and needs an entitlement
    // Apple grants case by case, and a customer typing URGENT is not an
    // earthquake warning.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "ios", token: "tok-i" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), EMERGENCY);

    const sent = service.sends[0].message as {
      apns?: { payload?: { aps?: Record<string, unknown> } };
    };
    expect(sent.apns?.payload?.aps?.["interruption-level"]).toBe(
      "time-sensitive",
    );
  });

  it("leaves an ordinary text quiet — no discriminator, no interruption (#564)", async () => {
    // The other half of the pairing. A discriminator on every inbound text
    // would move every text onto the loud channel, which is the same failure
    // with the sign flipped: a channel everybody mutes tells nobody anything.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "ios", token: "tok-i" },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyInboundMessage(fcmEnv(account), INPUT);

    const sent = service.sends[0].message as {
      data: Record<string, string>;
      apns?: { payload?: { aps?: Record<string, unknown> } };
    };
    expect(sent.data.kind).toBeUndefined();
    expect(sent.apns?.payload?.aps?.["interruption-level"]).toBeUndefined();
  });

  it("leaves an ordinary message exactly as it was", async () => {
    const world = buildWorld({ assignedUserId: MEMBER });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as { to: string[]; subject: string };
    expect(email.to).toEqual([`${MEMBER}@team.example`]);
    expect(email.subject).not.toContain("EMERGENCY");
  });
});

describe("#391 — a lead has to wake a sleeping phone", () => {
  // `deliver.ts` said these alerts were "worth delivering late, unlike a
  // ring", which was fair when calls were the urgent thing. A NORMAL FCM
  // message is DEFERRED during Doze, and a phone face-down on a truck seat is
  // in Doze. The window Doze holds it for and the window that decides whether
  // the job is won are the same window.
  async function priorityFor(
    input: Parameters<typeof notifyInboundMessage>[1],
  ): Promise<{ android: string | undefined; apns: string | undefined }> {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld({ members: [OWNER] });
    // BOTH platforms: #391 ask 3 is that the split must land on each, or the
    // two disagree about what a lead is worth.
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: DEVICE_ROW_ID, user_id: OWNER, platform: "android", token: "tok-a" },
      { id: crypto.randomUUID(), user_id: OWNER, platform: "ios", token: "tok-b" },
    ]);
    stubFetch(...world.routes, ...service.routes);
    await notifyInboundMessage(fcmEnv(account), input);
    const messages = service.sends.map(
      (send) =>
        send.message as {
          android?: { priority?: string };
          apns?: { headers?: Record<string, string> };
        },
    );
    return {
      android: messages.find((m) => m.android)?.android?.priority,
      apns: messages.find((m) => m.apns)?.apns?.headers?.["apns-priority"],
    };
  }

  it("sends a first inbound on a NEW conversation at high priority", async () => {
    const { android, apns } = await priorityFor({ ...INPUT, lead: true });
    expect(android).toBe("HIGH");
    // #391 ask 3: the same split has to land on iOS, or the two platforms
    // disagree about what a lead is worth. 5 is the power-considerate tier
    // that carries the same deferral behaviour.
    expect(apns).toBe("10");
  });

  it("leaves an append to a live thread at normal priority", async () => {
    // The counterweight, and it is real: Google rate-limits apps that overuse
    // high priority, and a crew that notices the battery turns notifications
    // off — which is worse than late, because it is permanent. The tenth
    // message in a back-and-forth is not worth waking the device for.
    const { android, apns } = await priorityFor({ ...INPUT, lead: false });
    expect(android).toBe("NORMAL");
    expect(apns).toBe("5");
  });

  it("defaults to normal when the caller says nothing", async () => {
    // An older database returns no notify_reason, and the safe direction is
    // exactly today's behaviour rather than a fleet-wide jump to HIGH.
    const { android } = await priorityFor(INPUT);
    expect(android).toBe("NORMAL");
  });

  it("still wakes the phone for an emergency, lead or not", async () => {
    const { android } = await priorityFor({
      ...INPUT,
      emergency: true,
      lead: false,
    });
    expect(android).toBe("HIGH");
  });
});

describe("#694 mute and follow on the inbound audience", () => {
  const HOUR = 3_600_000;
  const future = () => new Date(Date.now() + HOUR).toISOString();
  const past = () => new Date(Date.now() - HOUR).toISOString();

  it("a muted member gets no email and no push", async () => {
    const world = buildWorld({
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: future(), followed: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    const email = world.resend.calls[0] as { to: string[] };
    expect(email.to).toEqual([`${OWNER}@team.example`]);
    expect(pushedTo(world)).toEqual([`in.(${OWNER})`]);
  });

  it("an indefinite mute (no deadline) still silences", async () => {
    const world = buildWorld({
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: null, followed: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect((world.resend.calls[0] as { to: string[] }).to).toEqual([
      `${OWNER}@team.example`,
    ]);
  });

  it("an expired mute stops applying", async () => {
    const world = buildWorld({
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: past(), followed: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect((world.resend.calls[0] as { to: string[] }).to.toSorted()).toEqual(
      [`${OWNER}@team.example`, `${MEMBER}@team.example`].toSorted(),
    );
  });

  it("muting the only assignee notifies nobody, and does not fall back to the crew", async () => {
    const world = buildWorld({
      assignedUserId: MEMBER,
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: null, followed: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect(world.resend.calls).toHaveLength(0);
  });

  it("a follower of an assigned thread is told as well as the assignee", async () => {
    const world = buildWorld({
      assignedUserId: MEMBER,
      memberPrefs: [{ user_id: OWNER, muted: false, muted_until: null, followed: true }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect((world.resend.calls[0] as { to: string[] }).to.toSorted()).toEqual(
      [`${OWNER}@team.example`, `${MEMBER}@team.example`].toSorted(),
    );
    expect(pushedTo(world)).toEqual(expect.arrayContaining([`in.(${MEMBER})`, `in.(${OWNER})`]));
  });

  it("mute wins over follow", async () => {
    const world = buildWorld({
      assignedUserId: MEMBER,
      memberPrefs: [{ user_id: OWNER, muted: true, muted_until: null, followed: true }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect((world.resend.calls[0] as { to: string[] }).to).toEqual([
      `${MEMBER}@team.example`,
    ]);
  });

  it("a follower who cannot see the number is not added back (#106)", async () => {
    const world = buildWorld({
      assignedUserId: OWNER,
      numberLevels: [
        { user_id: OWNER, role: "owner", level: "text" },
        { user_id: MEMBER, role: "member", level: "none" },
      ],
      memberPrefs: [{ user_id: MEMBER, muted: false, muted_until: null, followed: true }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, INPUT);

    expect((world.resend.calls[0] as { to: string[] }).to).toEqual([
      `${OWNER}@team.example`,
    ]);
  });

  it("an emergency reaches a member who muted the thread", async () => {
    const world = buildWorld({
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: null, followed: false }],
    });
    stubFetch(...world.routes);

    await notifyInboundMessage(env, { ...INPUT, body: "URGENT no heat", emergency: true });

    expect((world.resend.calls[0] as { to: string[] }).to.toSorted()).toEqual(
      [`${OWNER}@team.example`, `${MEMBER}@team.example`].toSorted(),
    );
  });

  it("a failed mute lookup throws instead of notifying a muted member", async () => {
    const world = buildWorld({ memberPrefsFail: true });
    stubFetch(...world.routes);

    await expect(notifyInboundMessage(env, INPUT)).rejects.toThrow("conversation prefs lookup failed: boom");
    expect(world.resend.calls).toHaveLength(0);
  });
});
