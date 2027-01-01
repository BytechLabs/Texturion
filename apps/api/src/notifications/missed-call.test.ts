/**
 * Missed-call crew alert suite. Audience resolution and per-user prefs are
 * shared §8 primitives covered in the inbound suite, so this focuses on what
 * missed-call.ts OWNS: push-only delivery (D45 — NO email for missed calls),
 * the #106 audience gate, and the truthful native/web push payloads.
 * Only global fetch is stubbed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { fcmEnv, fcmService, makeServiceAccount } from "../test/fcm-account";
import { supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { getDb } from "../db";
import { notifyMissedCall, notifyPrivateVoicemail, notifyVoicemail } from "./missed-call";
import { EMAIL_URL, sentEmail } from "../test/email-support";

const env = completeEnv();
const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const OWNER = "10000000-aaaa-4000-8000-000000000001";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface World {
  sb: SupabaseStub;
  resend: { calls: Record<string, unknown>[] };
  routes: FetchRoute[];
}

function buildWorld(
  options: {
    contactName?: string | null;
    phoneNumberId?: string | null;
    accessRules?: Record<string, unknown>[];
    members?: { user_id: string; role: string }[];
    notificationPrefs?: Record<string, unknown>[];
    assignedUserId?: string | null;
    /** Who has a phone or browser that alerts reach. */
    reached?: string[];
    includeContent?: boolean;
    openAlertUserId?: string;
    /** #694: per-conversation mute and follow rows. */
    memberPrefs?: {
      user_id: string;
      muted: boolean;
      muted_until: string | null;
      followed: boolean;
    }[];
  } = {},
): World {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/conversations", () => [
    {
      id: CONVERSATION_ID,
      assigned_user_id: options.assignedUserId ?? null,
      phone_number_id: options.phoneNumberId ?? null,
      contacts: {
        name: options.contactName === undefined ? "Dana Smith" : options.contactName,
        phone_e164: "+16135551000",
      },
    },
  ]);
  sb.on("GET", "/rest/v1/company_members", () =>
    options.members ?? [{ user_id: OWNER, role: "owner" }],
  );
  // #480: the audience path asks the INVERSE resolver — every member of this
  // number's company with their level.
  //
  // The default is DERIVED from the same member list this world stubs, at full
  // use, which is what an un-ruled number means. Deriving it rather than naming
  // names keeps a fixture from describing one crew to the member query and a
  // different one to the resolver — the two disagreeing is how a test asserts
  // something nobody intended.
  sb.on("POST", "/rest/v1/rpc/number_member_levels", () =>
    options.accessRules ??
    (options.members ?? [{ user_id: OWNER, role: "owner" }]).map((member) => ({
      ...member,
      level: "text",
    })),
  );
  sb.on("GET", "/rest/v1/notification_prefs", () => options.notificationPrefs ?? []);
  sb.on("GET", "/rest/v1/conversation_member_prefs", () => options.memberPrefs ?? []);
  sb.on("GET", "/rest/v1/alert_escalations", () => options.openAlertUserId
    ? [{ id: "alert-1", on_call_user_id: options.openAlertUserId }]
    : []);
  sb.on("GET", "/rest/v1/companies", (call) => call.url.searchParams.get("select")?.includes("push_include_content")
    ? [{ push_include_content: options.includeContent ?? true }]
    : undefined);
  sb.on("GET", "/rest/v1/push_subscriptions", ({ url }) =>
    url.searchParams.get("select") === "user_id"
      ? (options.reached ?? []).map((user_id) => ({ user_id }))
      : []);
  sb.on("GET", /^\/auth\/v1\/admin\/users\//, (call) => {
    const userId = call.path.split("/").pop();
    return { id: userId, email: `${userId}@team.example` };
  });

  const resendCalls: Record<string, unknown>[] = [];
  const resendRoute: FetchRoute = async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    resendCalls.push(await sentEmail(request));
    return Response.json({ MessageId: "email_1" });
  };

  return { sb, resend: { calls: resendCalls }, routes: [sb.route, resendRoute] };
}

const INPUT = {
  companyId: COMPANY_ID,
  conversationId: CONVERSATION_ID,
  callSessionId: "call-sess-1",
  callerE164: "+16135551000",
  textStatus: "sent",
} as const;

const VOICEMAIL = {
  companyId: COMPANY_ID,
  conversationId: CONVERSATION_ID,
  callSessionId: INPUT.callSessionId,
  seconds: 35,
  transcript: null,
  intake: null,
};

it("tells everybody who can see the line about a voicemail from a hidden number", async () => {
  const account = await makeServiceAccount();
  const service = fcmService();
  const { sb, routes } = buildWorld();
  sb.on("GET", "/rest/v1/device_push_tokens", () => [
    { id: "40000000-aaaa-4000-8000-000000000001", user_id: OWNER, platform: "android", token: "tok-a" },
  ]);
  stubFetch(...routes, ...service.routes);

  const { conversationId: _, ...voicemail } = VOICEMAIL;
  const withKey = fcmEnv(account);
  await notifyPrivateVoicemail(withKey, getDb(withKey), { ...voicemail, phoneNumberId: "90000000-aaaa-4000-8000-000000000001" });

  const data = service.sends[0].message.data as Record<string, string>;
  expect(data.title).toBe("Voicemail from a private number");
  expect(data.body).toBe("35 s");
  expect(data.url).toMatch(/\/calls\/call-sess-1$/);
});

it("uses the saved voicemail preference without sending a missed-call page", async () => {
  const { sb, routes } = buildWorld({
    notificationPrefs: [{
      user_id: OWNER,
      push_enabled: true,
      delivery: { missed_calls: "immediate", voicemails: "summary" },
    }],
  });
  sb.on("POST", "/rest/v1/pending_notifications", () => []);
  stubFetch(...routes);

  await notifyVoicemail(env, getDb(env), VOICEMAIL);

  expect(sb.find("GET", "/rest/v1/push_subscriptions")).toHaveLength(0);
  expect(sb.find("POST", "/rest/v1/pending_notifications")[0]?.body).toEqual([
    expect.objectContaining({ category: "voicemails", delivery_kind: "summary", conversation_id: CONVERSATION_ID }),
  ]);
});

describe(notifyVoicemail, () => {
  const onCall = "20000000-aaaa-4000-8000-000000000002";
  const members = [{ user_id: OWNER, role: "owner" }, { user_id: onCall, role: "member" }];
  const intake = { problem: "No heat", address: "42 Elm St", callback: null, name: null };

  it.each([
    { includeContent: true, locale: "en", title: "Voicemail from Dana Smith", body: "No heat, 42 Elm St" },
    { includeContent: false, locale: "fr-CA", title: "Message vocal de Dana Smith", body: "Ouvrez la conversation pour l’écouter." },
  ])("uses the $locale preview for the member already on call", async ({ includeContent, locale, title, body }) => {
    const { sb, routes } = buildWorld({ members, openAlertUserId: onCall, includeContent });
    sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: "vm-device", user_id: onCall, platform: "ios", token: "vm-token", locale },
    ]);
    const service = fcmService();
    const pushEnv = fcmEnv(await makeServiceAccount());
    stubFetch(...routes, ...service.routes);

    await notifyVoicemail(pushEnv, getDb(pushEnv), { ...VOICEMAIL, intake, transcript: "Call my home about the furnace." });

    expect(service.sends).toHaveLength(1);
    const [{ message }] = service.sends;
    expect(message).toMatchObject({
      data: { kind: "missed_call", alert_id: "alert-1", title, body },
      apns: { headers: { "apns-collapse-id": `conversation:${CONVERSATION_ID}` } },
    });
    expect(JSON.stringify(message).includes("42 Elm St")).toBe(includeContent);
    const [lookup] = sb.find("GET", "/rest/v1/alert_escalations");
    expect(lookup.url.searchParams.get("call_session_id")).toBe(`eq.${INPUT.callSessionId}`);
    expect(lookup.url.searchParams.get("acknowledged_at")).toBe("is.null");
    expect(sb.find("GET", "/rest/v1/device_push_tokens")[0].url.searchParams.get("user_id")).toBe(`in.(${onCall})`);
    expect(sb.find("POST", "/rest/v1/alert_escalations")).toHaveLength(0);
  });

  it("honors a mute on the existing on-call alert without paging the rest of the crew", async () => {
    const { sb, routes } = buildWorld({
      members,
      openAlertUserId: onCall,
      memberPrefs: [{ user_id: onCall, muted: true, muted_until: null, followed: false }],
    });
    stubFetch(...routes);
    await notifyVoicemail(env, getDb(env), VOICEMAIL);
    expect(sb.find("GET", "/rest/v1/push_subscriptions")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/alert_escalations")).toHaveLength(0);
  });

  it("falls back to the authorized audience if the on-call member loses number access", async () => {
    const { sb, routes } = buildWorld({
      members,
      openAlertUserId: onCall,
      phoneNumberId: "30000000-aaaa-4000-8000-000000000003",
      accessRules: [
        { user_id: OWNER, role: "owner", level: "text" },
        { user_id: onCall, role: "member", level: "none" },
      ],
    });
    stubFetch(...routes);

    await notifyVoicemail(env, getDb(env), VOICEMAIL);

    const [recipientLookup] = sb.find("GET", "/rest/v1/push_subscriptions");
    expect(recipientLookup.url.searchParams.get("user_id")).toBe(`in.(${OWNER})`);
    expect(sb.find("POST", "/rest/v1/alert_escalations")).toHaveLength(0);
  });

  it.each([
    [null, "35 s"],
    ["🧰".repeat(141), "🧰".repeat(140)],
  ])("falls back to the transcript or duration", async (transcript, body) => {
    const { sb, routes } = buildWorld();
    sb.on("GET", "/rest/v1/device_push_tokens", () => [
      { id: "vm-device", user_id: OWNER, platform: "android", token: "vm-token" },
    ]);
    const service = fcmService();
    const pushEnv = fcmEnv(await makeServiceAccount());
    stubFetch(...routes, ...service.routes);
    await notifyVoicemail(pushEnv, getDb(pushEnv), { ...VOICEMAIL, transcript });
    expect(service.sends[0].message).toMatchObject({ data: { body } });
  });
});

describe("notifyMissedCall — push-only (D45)", () => {
  it("sends NO email — the miss reaches the crew via push/bell/For You only", async () => {
    const world = buildWorld();
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    // D45 (founder call 2026-07-17): a per-miss email to every email-enabled
    // member was pure noise. The resend route stays stubbed to PROVE nothing
    // reaches it, and member emails are not even resolved anymore.
    expect(world.resend.calls).toHaveLength(0);
    expect(
      world.sb.calls.filter((call) => call.path.startsWith("/auth/v1/admin/users")),
    ).toHaveLength(0);
  });
});

/**
 * #106/#133: the alert audience honors number access exactly like the bell
 * arm reading the same event — a member with level 'none' on the number must
 * never receive the caller's name or the deep link by email/push.
 */
describe("notifyMissedCall — #106 number access", () => {
  const NUMBER_ID = "dddddddd-0000-4000-8000-00000000000d";
  const MEMBER = "20000000-aaaa-4000-8000-000000000002";
  const TRUSTED = "30000000-aaaa-4000-8000-000000000003";

  // A REAL deny configuration (#133 review: rules never store level 'none' —
  // deny is the RESOLVED level when rules exist and none match): the number
  // is scoped to one specific user, so every other plain member resolves to
  // 'none'.
  const scopedToTrusted = [
    // #480: the INVERSE resolver answers per MEMBER, so the fixture names the
    // whole crew and their outcome — which makes the owner's standing override
    // visible rather than implied. An owner is never denied a number they
    // administer (#106: no self-lockout), so they stay in the audience.
    { user_id: OWNER, role: "owner", level: "text" },
    { user_id: MEMBER, role: "member", level: "none" },
  ];

  it("drops unmatched members and keeps owners", async () => {
    const world = buildWorld({
      phoneNumberId: NUMBER_ID,
      members: [
        { user_id: OWNER, role: "owner" },
        { user_id: MEMBER, role: "member" },
      ],
      accessRules: scopedToTrusted,
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    // Audience observed at the push-subscription lookup (D45: no email leg).
    const lookup = world.sb.calls.find(
      (call) => call.path === "/rest/v1/push_subscriptions",
    );
    expect(lookup?.url.searchParams.get("user_id")).toBe(`in.(${OWNER})`);
  });

  it("keeps a notes-only member (they can read the thread)", async () => {
    const world = buildWorld({
      phoneNumberId: NUMBER_ID,
      members: [{ user_id: MEMBER, role: "member" }],
      accessRules: [
        { user_id: MEMBER, role: "member", level: "note" },
      ],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const lookup = world.sb.calls.find(
      (call) => call.path === "/rest/v1/push_subscriptions",
    );
    expect(lookup?.url.searchParams.get("user_id")).toBe(`in.(${MEMBER})`);
  });

  it("falls back to the team when the assignee lost access to the number", async () => {
    // Access is revoked AFTER a thread is assigned, so an assignee can outlive
    // their own ability to see it. Singling them out first and filtering
    // second left the alert with an empty audience: nobody on the crew learned
    // a customer had called. Access decides who is eligible, THEN the assignee
    // is picked from that set.
    const world = buildWorld({
      phoneNumberId: NUMBER_ID,
      assignedUserId: MEMBER,
      members: [
        { user_id: OWNER, role: "owner" },
        { user_id: MEMBER, role: "member" },
      ],
      accessRules: scopedToTrusted,
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const lookup = world.sb.calls.find(
      (call) => call.path === "/rest/v1/push_subscriptions",
    );
    expect(lookup?.url.searchParams.get("user_id")).toBe(`in.(${OWNER})`);
  });

  it("still alerts only the assignee when they can see the number", async () => {
    const world = buildWorld({
      phoneNumberId: NUMBER_ID,
      assignedUserId: TRUSTED,
      reached: [TRUSTED],
      members: [
        { user_id: OWNER, role: "owner" },
        { user_id: TRUSTED, role: "member" },
      ],
      // TRUSTED is the one member the number is scoped to; the owner is never
      // denied a number they administer.
      accessRules: [
        { user_id: OWNER, role: "owner", level: "text" },
        { user_id: TRUSTED, role: "member", level: "text" },
      ],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const lookup = world.sb.calls.find((call) =>
      call.path === "/rest/v1/push_subscriptions" && call.url.searchParams.get("select") !== "user_id",
    );
    expect(lookup?.url.searchParams.get("user_id")).toBe(`in.(${TRUSTED})`);
  });

  it("tells everybody when no alert reaches the person it is assigned to (D347)", async () => {
    const members = [{ user_id: OWNER, role: "owner" }, { user_id: TRUSTED, role: "member" }];
    const world = buildWorld({ assignedUserId: TRUSTED, members, reached: [OWNER] });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const delivered = world.sb.calls.find((call) =>
      call.path === "/rest/v1/push_subscriptions" && call.url.searchParams.get("select") !== "user_id",
    );
    expect(delivered?.url.searchParams.get("user_id")).toBe(`in.(${OWNER},${TRUSTED})`);
  });

  it("sends nothing when every eligible member is denied", async () => {
    const world = buildWorld({
      phoneNumberId: NUMBER_ID,
      members: [{ user_id: MEMBER, role: "member" }],
      // The only member of this crew is denied, so there is nobody to tell. Note
      // the resolver still ANSWERS — with one 'none' row — which is what
      // distinguishes "everybody is denied" from "the query broke".
      accessRules: [{ user_id: MEMBER, role: "member", level: "none" }],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    expect(world.resend.calls).toHaveLength(0);
    expect(
      world.sb.calls.some((call) => call.path === "/rest/v1/push_subscriptions"),
    ).toBe(false);
  });
});

/**
 * #151 native device push: the FCM branch rides the same audience as the Web
 * Push one. Shapes/TTL/urgency live in fcm.test.ts; this asserts the wiring —
 * the truthful missed-call payload reaches every registered device.
 */
describe("notifyMissedCall — native device push (#151)", () => {
  it("skips the token query entirely when FCM is not configured", async () => {
    const world = buildWorld();
    stubFetch(...world.routes); // an unstubbed device_push_tokens GET would throw

    await notifyMissedCall(env, INPUT);
    expect(world.sb.find("GET", "/rest/v1/device_push_tokens")).toHaveLength(0);
  });

  it("sends the truthful missed-call payload to each registered device", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld();
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      {
        id: "40000000-aaaa-4000-8000-000000000001",
        user_id: OWNER,
        platform: "android",
        token: "tok-a",
      },
      {
        id: "40000000-aaaa-4000-8000-000000000002",
        user_id: OWNER,
        platform: "ios",
        token: "tok-b",
      },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyMissedCall(fcmEnv(account), INPUT);

    // Audience-scoped, newest-first, #30-style bounded query. The bound is ten
    // devices PER recipient (#267), so a one-person audience asks for ten.
    const [lookup] = world.sb.find("GET", "/rest/v1/device_push_tokens");
    expect(lookup.url.searchParams.get("user_id")).toBe(`in.(${OWNER})`);
    expect(lookup.url.searchParams.get("limit")).toBe("10");

    expect(service.sends).toHaveLength(2);
    const data = service.sends[0].message.data as Record<string, string>;
    expect(data.title).toBe("Missed call from Dana Smith");
    expect(data.body).toBe("We texted them so they can book by reply.");
    expect(data.url).toBe(`${env.APP_ORIGIN}/inbox/${CONVERSATION_ID}`);
    // #165: the NATIVE payload carries the structural discriminator so the
    // Android client routes it to its dedicated missed-calls channel.
    expect(data.kind).toBe("missed_call");

    // #162 iOS coalescing: missed-call alerts tag per conversation too — the
    // client contract keys them on `conversation:<id>` (PushPayload parity).
    const iosSend = service.sends.find(
      (send) => (send.message as { token: string }).token === "tok-b",
    );
    expect(iosSend?.message).toMatchObject({
      apns: { headers: { "apns-collapse-id": `conversation:${CONVERSATION_ID}` } },
    });
  });

  it("#228: composes the alert in each device's own language", async () => {
    // The English assertions above are the default rung and prove nothing about
    // the wiring — a site that ignored its `locale` argument would still pass
    // them. This is the positive case: one crew, two phones, and the copy has
    // to differ on the wire. The contact's NAME must not: it is theirs, and it
    // rides through both payloads untranslated.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld();
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      {
        id: "40000000-aaaa-4000-8000-000000000003",
        user_id: OWNER,
        platform: "android",
        token: "tok-fr",
        locale: "fr-CA",
      },
      {
        id: "40000000-aaaa-4000-8000-000000000004",
        user_id: OWNER,
        platform: "android",
        token: "tok-en",
        locale: null,
      },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyMissedCall(fcmEnv(account), INPUT);

    const dataFor = (token: string) =>
      service.sends.find((send) => (send.message as { token: string }).token === token)
        ?.message.data as Record<string, string>;

    expect(dataFor("tok-fr").title).toBe("Appel manqué de Dana Smith");
    expect(dataFor("tok-fr").body).toBe(
      "Nous leur avons envoyé un texto pour qu'ils puissent réserver en répondant.",
    );
    expect(dataFor("tok-en").title).toBe("Missed call from Dana Smith");
    expect(dataFor("tok-en").body).toBe("We texted them so they can book by reply.");
  });

  it("#228: a text-back that failed says so in French too", async () => {
    // The three bodies are picked by `textStatus` at the site and the sentence
    // comes from the table, so the branch and the language have to meet. This
    // is the one a crew acts on — it is the body that tells them to phone back.
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld();
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      {
        id: "40000000-aaaa-4000-8000-000000000005",
        user_id: OWNER,
        platform: "android",
        token: "tok-fr",
        locale: "fr-CA",
      },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyMissedCall(fcmEnv(account), { ...INPUT, textStatus: "failed" });

    const data = service.sends[0].message.data as Record<string, string>;
    expect(data.body).toBe("Le texto de rappel a échoué. Rappelez-les.");
  });

  it("keeps the native missed-call payload scoped to the conversation", async () => {
    const account = await makeServiceAccount();
    const service = fcmService();
    const world = buildWorld();
    world.sb.on("GET", "/rest/v1/device_push_tokens", () => [
      {
        id: "40000000-aaaa-4000-8000-000000000001",
        user_id: OWNER,
        platform: "android",
        token: "tok-a",
      },
    ]);
    stubFetch(...world.routes, ...service.routes);

    await notifyMissedCall(fcmEnv(account), INPUT);

    const data = service.sends[0].message.data as Record<string, string>;
    expect(Object.keys(data).toSorted()).toEqual([
      "body",
      "kind",
      "tag",
      "title",
      "url",
    ]);
    expect(data.tag).toBe(`conversation:${INPUT.conversationId}`);
  });
});

/**
 * #244 — the issue's first acceptance criterion, end to end.
 *
 * "An after-hours missed call notifies the on-call member, not the whole crew."
 * The resolver has its own tests; what these two prove is that this fan-out is
 * actually WIRED to it, and that the wiring is inert during the working day.
 */
describe("notifyMissedCall — after-hours routing (#244)", () => {
  const TECH = "20000000-aaaa-4000-8000-000000000002";
  const THIRD = "30000000-aaaa-4000-8000-000000000003";
  const CREW = [
    { user_id: OWNER, role: "owner" },
    { user_id: TECH, role: "member" },
    { user_id: THIRD, role: "member" },
  ];
  const NINE_TO_FIVE = {
    mon: { open: "09:00", close: "17:00" },
    tue: { open: "09:00", close: "17:00" },
    wed: { open: "09:00", close: "17:00" },
    thu: { open: "09:00", close: "17:00" },
    fri: { open: "09:00", close: "17:00" },
  };

  function nightWorld(onCall: string | null, follower?: string) {
    const world = buildWorld({
      members: CREW,
      memberPrefs: follower
        ? [{ user_id: follower, muted: false, muted_until: null, followed: true }]
        : [],
    });
    world.sb.on("GET", "/rest/v1/companies", () => [
      {
        timezone: "America/Toronto",
        business_hours: NINE_TO_FIVE,
        business_hours_exceptions: null,
        on_call_escalate_after_minutes: 10,
      },
    ]);
    world.sb.on("POST", "/rest/v1/rpc/api_on_call_now", () => onCall);
    world.sb.on("POST", "/rest/v1/alert_escalations", () => [{ id: "alert-1" }]);
    world.sb.on("GET", "/rest/v1/device_push_tokens", (call) => {
      if (!onCall) return [];
      const audience = call.url.searchParams.get("user_id") ?? "";
      return [
        { id: "on-call-device", user_id: onCall, platform: "android", token: "on-call-token" },
        ...(follower ? [{ id: "follower-device", user_id: follower, platform: "android", token: "follower-token" }] : []),
      ].filter((device) => audience.includes(device.user_id));
    });
    return world;
  }

  it("wakes only the member holding the phone, and opens an escalation", async () => {
    const world = nightWorld(TECH);
    // 03:40Z on a Sunday = 23:40 Saturday in Toronto, which is the issue's own
    // example of the call that currently wakes four people.
    vi.setSystemTime(new Date("2026-08-02T03:40:00Z"));
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const lookups = world.sb.calls
      .filter((call) => call.path === "/rest/v1/push_subscriptions")
      .map((call) => call.url.searchParams.get("user_id"));
    // Once to see that a phone can ring at all, once to ring it. Nobody else's.
    expect(lookups).toEqual([`eq.${TECH}`, `in.(${TECH})`]);

    // And the responsibility is recorded, because narrowing is only safe when
    // something can widen it back.
    const opened = world.sb.calls.find(
      (call) => call.path === "/rest/v1/alert_escalations",
    );
    expect(opened?.body).toMatchObject({ on_call_user_id: TECH });

    vi.useRealTimers();
  });

  it("leaves a Wednesday-morning miss reaching the whole crew", async () => {
    const world = nightWorld(TECH);
    vi.setSystemTime(new Date("2026-08-05T15:00:00Z"));
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    const lookup = world.sb.calls.find(
      (call) => call.path === "/rest/v1/push_subscriptions",
    );
    const targeted = lookup?.url.searchParams.get("user_id") ?? "";
    expect(targeted).toContain(OWNER);
    expect(targeted).toContain(THIRD);
    expect(
      world.sb.calls.some((call) => call.path === "/rest/v1/alert_escalations"),
    ).toBe(false);

    vi.useRealTimers();
  });

  it("pages the on-call device at high priority and sends the follower an ordinary missed call", async () => {
    const world = nightWorld(TECH, OWNER);
    const account = await makeServiceAccount();
    const fcm = fcmService();
    vi.setSystemTime(new Date("2026-08-02T03:40:00Z"));
    stubFetch(...world.routes, ...fcm.routes);

    await notifyMissedCall(fcmEnv(account), INPUT);

    expect(fcm.sends).toHaveLength(2);
    const messages = fcm.sends.map(({ message }) => message);
    expect(messages.find((message) => message.token === "on-call-token")).toMatchObject({
      data: { kind: "missed_call", alert_id: "alert-1" },
      android: { priority: "HIGH" },
    });
    const followerMessage = messages.find((message) => message.token === "follower-token");
    expect(followerMessage).toMatchObject({
      data: { kind: "missed_call" },
      android: { priority: "NORMAL" },
    });
    expect(followerMessage?.data).not.toHaveProperty("alert_id");
    expect(world.sb.find("POST", "/rest/v1/rpc/claim_high_priority_push").map((call) => call.body)).toEqual([
      { p_company_id: COMPANY_ID, p_reason: "on_call_page", p_sends: 1, p_default_limit: 2000 },
    ]);
    vi.useRealTimers();
  });
});

describe("notifyMissedCall, #694 mute and follow", () => {
  const MEMBER = "20000000-aaaa-4000-8000-000000000002";
  const crew = [
    { user_id: OWNER, role: "owner" },
    { user_id: MEMBER, role: "member" },
  ];
  const pushedTo = (world: World) =>
    world.sb
      .find("GET", "/rest/v1/push_subscriptions")[0]
      ?.url.searchParams.get("user_id");

  it("a member who muted the thread is not alerted to a miss on it", async () => {
    const world = buildWorld({
      members: crew,
      memberPrefs: [{ user_id: MEMBER, muted: true, muted_until: null, followed: false }],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    expect(pushedTo(world)).toBe(`in.(${OWNER})`);
  });

  it("an expired mute no longer applies", async () => {
    const world = buildWorld({
      members: crew,
      memberPrefs: [
        {
          user_id: MEMBER,
          muted: true,
          muted_until: new Date(Date.now() - 1000).toISOString(),
          followed: false,
        },
      ],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    expect(pushedTo(world)).toContain(MEMBER);
  });

  it("a follower of an assigned thread is alerted as well as the assignee", async () => {
    const world = buildWorld({
      members: crew,
      assignedUserId: MEMBER,
      memberPrefs: [{ user_id: OWNER, muted: false, muted_until: null, followed: true }],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    expect(pushedTo(world)).toContain(OWNER);
    expect(pushedTo(world)).toContain(MEMBER);
  });

  it("mute wins over follow", async () => {
    const world = buildWorld({
      members: crew,
      assignedUserId: MEMBER,
      memberPrefs: [{ user_id: OWNER, muted: true, muted_until: null, followed: true }],
    });
    stubFetch(...world.routes);

    await notifyMissedCall(env, INPUT);

    expect(pushedTo(world)).toBe(`in.(${MEMBER})`);
  });
});
