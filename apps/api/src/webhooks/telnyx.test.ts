/**
 * /webhooks/telnyx suite (SPEC §7, §5, §6): REAL Ed25519 signature
 * verification (via the verify contract), ledger dedupe, ack-then-waitUntil
 * dispatch, the inbound pipeline against a realistic message.received payload
 * (threading RPC args asserted at the PostgREST HTTP layer), STOP/START
 * keyword handling, inbound MMS download/store, and 10dlc.* forwarding.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PLAN_NOTIFY_LIMITS } from "../billing/plans";
import type { AppEnv } from "../context";
import type { Env } from "../env";
// Resolved to the contract double (vitest alias) until src/telnyx lands in
// the integrated tree; the double is a vi.fn so forwarding is assertable.
import { handle10dlcEvent } from "../telnyx/registration";
import { messageReceivedEvent, pgUniqueViolation, restMatch, rpcMatch, signedTelnyxRequest, storageUploadMatch, stubRoute, telnyxSigningKeys, testExecutionContext } from '../test/messaging-support';
import type { Stub } from '../test/messaging-support';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { eventsCaptured, exceptionsCaptured, resetCaptures } from "../test/capture-mock";
import { telnyxWebhookRoute } from "./telnyx";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const NUMBER_ID = "dddddddd-0000-4000-8000-00000000000d";
const MESSAGE_ID = "99999999-0000-4000-8000-000000000099";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";

let env: Env;
let privateKey: CryptoKey;

const app = new Hono<AppEnv>();
app.route("/webhooks/telnyx", telnyxWebhookRoute);

beforeEach(async () => {
  const keys = await telnyxSigningKeys();
  ({ privateKey } = keys);
  env = { ...completeEnv(), TELNYX_PUBLIC_KEY: keys.publicKeyB64 };
  resetCaptures();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/**
 * Away-settings lookup (FEATURE-GAPS Step 1). The inbound pipeline reads
 * companies away-settings on every first-delivery inbound; a company with
 * away_enabled=false short-circuits the away branch (no send), which is the
 * default for these threading/opt-out/MMS suites. A dedicated away-reply suite
 * exercises the enabled path.
 */
function awayDisabledStub() {
  return stubRoute(
    restMatch(
      env,
      "GET",
      "companies",
      (url) => url.searchParams.get("select")?.includes("away_enabled") ?? false,
    ),
    () => [
      {
        timezone: "America/Toronto",
        business_hours: {},
        away_enabled: false,
        away_message: null,
        name: "Test Co",
      },
    ],
  );
}

/** Ledger stubs: insert-once then conflict-empty on repeats. */
function ledgerStubs() {
  const seen = new Set<string>();
  const insert = stubRoute(restMatch(env, "POST", "webhook_events"), (call) => {
    const row = call.body as { event_id: string };
    if (seen.has(row.event_id)) return [];
    seen.add(row.event_id);
    return [{ event_id: row.event_id }];
  });
  const stamp = stubRoute(restMatch(env, "PATCH", "webhook_events"));
  return { insert, stamp };
}

function serve(...routes: (Stub | { route: FetchRoute })[]) {
  // #250: classification runs on every inbound now. Appended LAST so a test
  // that wants a blocked sender can still stub one ahead of this. Only the
  // block lookup is needed — these fixtures are ordinary customer texts, which
  // score no content signals and so never reach the relationship queries.
  const blockedSenders = stubRoute(restMatch(env, "GET", "blocked_senders"), () => []);
  // #307: the away-reply resolves the LINE's toggle, zone and hours, so it
  // reads the conversation alongside the company rather than after it — on
  // every inbound, not only after-hours ones. These fixtures are about
  // threading and opt-out, not away; an empty row set ends the away path
  // exactly where the old company-first short-circuit used to end it. LAST, so
  // a test that stubs conversations itself still wins.
  const awayConversation = stubRoute(
    restMatch(
      env,
      "GET",
      "conversations",
      (url) =>
        url.searchParams.get("select")?.includes("phone_numbers(number_e164") ?? false,
    ),
    () => [],
  );
  // #288: the activation stamp no longer depends on analytics being configured,
  // and this test env has no PostHog key — so what used to be an immediate return
  // now does real work on every inbound. These end that path where the early
  // return used to: no dispatched outbound on the thread means the customer
  // started it, which is not the activation loop closing. LAST, like the rest, so
  // a test that cares stubs them itself and wins.
  const replyPrecedent = stubRoute(restMatch(env, "GET", "messages"), () => []);
  const qualifyReferral = stubRoute(rpcMatch(env, "qualify_referral"), () => ({
    outcome: "noop",
  }));
  stubFetch(
    ...[
      ...routes,
      blockedSenders,
      awayConversation,
      replyPrecedent,
      qualifyReferral,
    ].map((stub) => stub.route),
  );
}

async function deliver(event: unknown, options?: { timestamp?: number; tamper?: boolean }) {
  const { ctx, flush } = testExecutionContext();
  const request = await signedTelnyxRequest(privateKey, event, options);
  const response = await app.fetch(request, env, ctx);
  return { response, flush };
}

describe("POST /webhooks/telnyx — verification", () => {
  it("rejects a tampered signature with 400 and never touches the ledger", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);

    const { response } = await deliver(messageReceivedEvent(), { tamper: true });
    expect(response.status).toBe(400);
    expect(ledger.insert.calls).toHaveLength(0);
  });

  it("rejects a stale timestamp (>5 min) even with a valid signature", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);

    const { response } = await deliver(messageReceivedEvent(), {
      timestamp: Math.floor(Date.now() / 1000) - 6 * 60,
    });
    expect(response.status).toBe(400);
    expect(ledger.insert.calls).toHaveLength(0);
  });

  it("acks an authentic but unusable envelope without processing", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);

    const { response, flush } = await deliver({ data: { payload: {} } });
    expect(response.status).toBe(200);
    await flush();
    expect(ledger.insert.calls).toHaveLength(0);
  });
});

describe("POST /webhooks/telnyx — ledger + dispatch", () => {
  it("threads an inbound SMS: ledger insert, 200 ack, RPC called with the right args, processed stamped", async () => {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      created: true,
      opted_out: false,
    }));
    serve(ledger.insert, ledger.stamp, numberLookup, threadRpc, awayDisabledStub());

    const event = messageReceivedEvent({
      eventId: "e1e1e1e1-0000-4000-8000-000000000001",
      telnyxMessageId: "40385f64-5717-4562-b3fc-2c963f66aaaa",
      from: "+16135551000",
      to: "+16135550100",
      text: "Hi, do you do gutters?",
    });
    const { response, flush } = await deliver(event);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });
    await flush();

    // Ledger row carried the full event.
    expect(ledger.insert.calls).toHaveLength(1);
    const inserted = ledger.insert.calls[0].body as Record<string, unknown>;
    expect(inserted.provider).toBe("telnyx");
    expect(inserted.event_id).toBe("e1e1e1e1-0000-4000-8000-000000000001");
    expect(inserted.event_type).toBe("message.received");

    // Receiving-number resolution hit PostgREST with the webhook's "to".
    const lookupUrl = numberLookup.calls[0].url;
    expect(lookupUrl.searchParams.get("number_e164")).toBe("eq.+16135550100");
    expect(lookupUrl.searchParams.get("status")).toBe("in.(active,suspended)");

    // The number lookup carries the company row along (#343), so the
    // notification budget costs no extra round trip on the inbound path.
    expect(lookupUrl.searchParams.get("select")).toContain("companies(");

    // The threading RPC got exactly the §6 transaction inputs, plus the #343
    // budget inputs. This stub returns no companies embed, so the timezone is
    // null (the RPC falls back to UTC — today's behaviour) and the ceilings
    // are the Starter defaults.
    expect(threadRpc.calls).toHaveLength(1);
    expect(threadRpc.calls[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_phone_number_id: NUMBER_ID,
      p_from_e164: "+16135551000",
      p_body: "Hi, do you do gutters?",
      p_telnyx_message_id: "40385f64-5717-4562-b3fc-2c963f66aaaa",
      p_timezone: null,
      p_email_limit: PLAN_NOTIFY_LIMITS.starter.email,
      p_push_limit: PLAN_NOTIFY_LIMITS.starter.push,
      p_notify_emergency: false,
      p_notify_media_count: 0,
      p_occurred_at: "2026-07-01T12:00:00.000Z",
    });

    // processed_at stamped.
    expect(ledger.stamp.calls).toHaveLength(1);
    expect(ledger.stamp.calls[0].body).toMatchObject({
      processed_at: expect.any(String),
    });
  });

  it("acks a duplicate delivery from the ledger without dispatching", async () => {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      created: true,
      opted_out: false,
    }));
    serve(ledger.insert, ledger.stamp, numberLookup, threadRpc, awayDisabledStub());

    const event = messageReceivedEvent();
    const first = await deliver(event);
    await first.flush();
    const second = await deliver(event);
    expect(second.response.status).toBe(200);
    await expect(second.response.json()).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    await second.flush();

    expect(threadRpc.calls).toHaveLength(1); // first delivery only
    expect(eventsCaptured("message_received")).toEqual([
      {
        event: "message_received",
        distinctId: COMPANY_ID,
        properties: { direction: "inbound", country: "CA", segments: 1, media_count: 0 },
      },
    ]);
  });

  it("sends no message_received for a replay of a text already threaded", async () => {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      created: false,
      opted_out: false,
    }));
    serve(ledger.insert, ledger.stamp, numberLookup, threadRpc, awayDisabledStub());

    await (await deliver(messageReceivedEvent())).flush();

    expect(threadRpc.calls).toHaveLength(1);
    expect(eventsCaptured("message_received")).toEqual([]);
  });

  it("leaves a call's events to its Durable Object, so none is counted twice", async () => {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(restMatch(env, "GET", "phone_numbers"), () => [
      { company_id: COMPANY_ID },
    ]);
    serve(ledger.insert, ledger.stamp, numberLookup);
    const initiated = (direction: string, id: string) => ({
      data: {
        event_type: "call.initiated",
        id,
        payload: {
          call_control_id: `cc-${id}`,
          call_session_id: `session-${id}`,
          direction,
          from: "+16135550142",
          to: "+16135550100",
        },
      },
    });

    await (await deliver(initiated("incoming", "e6e6e6e6-0000-4000-8000-000000000006"))).flush();
    await (await deliver(initiated("outgoing", "e7e7e7e7-0000-4000-8000-000000000007"))).flush();

    expect(eventsCaptured()).toEqual([]);
    expect(numberLookup.calls).toHaveLength(0);
  });

  it("stamps the member delivery leg of a call we dialed and sends it nowhere", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);
    const sessions: string[] = [];
    env.CALL_SESSIONS = {
      idFromName: (name: string) => name,
      get: (name: string) => {
        sessions.push(name);
        return { onTelnyxEvent: async () => true };
      },
    } as unknown as Env["CALL_SESSIONS"];
    const leg = (eventType: string, id: string, extra: Record<string, unknown> = {}) => ({
      data: {
        event_type: eventType,
        id,
        payload: {
          to: "gencredExampleUser",
          from: "+16135550100",
          client_state: null,
          call_control_id: "v3:delivery-leg",
          call_session_id: "fd924c46-dadc-11f1-980e-22f42f0310d9",
          flow_destination: "telnyx_sip_uri_cred_connection",
          ...extra,
        },
      },
    });

    const initiated = await deliver(
      leg("call.initiated", "e8e8e8e8-0000-4000-8000-000000000008", { direction: "incoming" }),
    );
    await expect(initiated.response.json()).resolves.toEqual({ received: true, ignored: true });
    await initiated.flush();
    await (await deliver(leg("call.hangup", "e9e9e9e9-0000-4000-8000-000000000009"))).flush();

    expect(ledger.insert.calls).toHaveLength(2);
    expect(ledger.stamp.calls).toHaveLength(2);
    expect(sessions).toEqual([]);
    expect(exceptionsCaptured()).toEqual([]);
  });

  it("warns once when an unattributed hangup is redelivered", async () => {
    const ledger = ledgerStubs();
    const processed = stubRoute(restMatch(env, "GET", "webhook_events"), () => [
      { processed_at: new Date().toISOString() },
    ]);
    const calls = stubRoute(restMatch(env, "GET", "calls"), () => []);
    serve(ledger.insert, ledger.stamp, processed, calls);
    const event = {
      data: {
        id: "e9e9e9e9-0000-4000-8000-000000000009",
        event_type: "call.hangup",
        payload: { call_session_id: "session-unknown", call_control_id: "cc-unknown" },
      },
    };

    await (await deliver(event)).flush();
    const repeated = await deliver(event);
    await repeated.flush();

    await expect(repeated.response.json()).resolves.toEqual({ received: true, duplicate: true });
    expect(ledger.stamp.calls).toHaveLength(1);
    expect(calls.calls).toHaveLength(1);
    expect(exceptionsCaptured().map(({ error }) => error)).toEqual([
      expect.stringContaining("#211 echo-drop tripwire"),
    ]);
  });

  it("acks unknown event types as no-ops and stamps them processed", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);

    const { response, flush } = await deliver({
      data: {
        event_type: "message.some_future_thing",
        id: "e2e2e2e2-0000-4000-8000-000000000002",
        payload: {},
      },
    });
    expect(response.status).toBe(200);
    await flush();
    expect(ledger.stamp.calls).toHaveLength(1);
  });

  it("#216 records a call.cost leg to provider_costs and never routes it to the DO", async () => {
    // base64 of "op|<sessionId>|<userId>" — the real prod client_state shape.
    const clientState =
      "b3B8NzI0ZTZjODgtYzk2Ny00NmM0LWEzM2QtMWFlMDU3MzM2NTg0fDQxMjFkNmViLWEyZmMtNDJlNS1hNWYzLThlNDE0YTM4MjRmMQ==";
    const ledger = ledgerStubs();
    const callsLookup = stubRoute(restMatch(env, "GET", "calls"), () => [
      { company_id: COMPANY_ID },
    ]);
    const costUpsert = stubRoute(restMatch(env, "POST", "provider_costs"));
    serve(ledger.insert, ledger.stamp, callsLookup, costUpsert);

    const { response, flush } = await deliver({
      data: {
        event_type: "call.cost",
        id: "e4e4e4e4-0000-4000-8000-000000000004",
        occurred_at: "2026-07-24T03:54:31Z",
        payload: {
          call_leg_id: "leg-cost-1",
          call_session_id: "telnyx-session-1",
          client_state: clientState,
          total_cost: "0.0180",
          status: "success",
        },
      },
    });
    expect(response.status).toBe(200);
    await flush();

    // Resolved company via the calls row, recorded to the ledger, stamped —
    // and no call-control/DO stub was needed because it was intercepted early.
    expect(callsLookup.calls).toHaveLength(1);
    expect(costUpsert.calls).toHaveLength(1);
    const body = costUpsert.calls[0].body as
      | Record<string, unknown>
      | Record<string, unknown>[];
    const row = Array.isArray(body) ? body[0] : body;
    expect(row.kind).toBe("voice");
    expect(row.ref).toBe("leg-cost-1");
    expect(row.company_id).toBe(COMPANY_ID);
    expect(Number(row.cost_usd)).toBeCloseTo(0.018, 6);
    expect(ledger.stamp.calls).toHaveLength(1);
  });

  it("forwards 10dlc.* events to the registration contract", async () => {
    const ledger = ledgerStubs();
    serve(ledger.insert, ledger.stamp);

    const event = {
      data: {
        event_type: "10dlc.campaign.update",
        id: "e3e3e3e3-0000-4000-8000-000000000003",
        payload: { campaignId: "cmp-1", status: "ACCEPTED" },
      },
    };
    const { response, flush } = await deliver(event);
    expect(response.status).toBe(200);
    await flush();

    expect(handle10dlcEvent).toHaveBeenCalledExactlyOnceWith(env, event);
    expect(ledger.stamp.calls).toHaveLength(1);
  });

  it("records the failure (attempts + last_error) when processing throws", async () => {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(
      rpcMatch(env, "thread_inbound_message"),
      () => Response.json({ message: "boom" }, { status: 500 }),
    );
    const attemptsLookup = stubRoute(
      restMatch(env, "GET", "webhook_events"),
      () => [{ attempts: 0 }],
    );
    serve(
      ledger.insert,
      ledger.stamp,
      numberLookup,
      threadRpc,
      attemptsLookup,
      awayDisabledStub(),
    );

    const { response, flush } = await deliver(messageReceivedEvent());
    expect(response.status).toBe(200); // still acked — sweeper owns retries
    await flush();

    const failurePatch = ledger.stamp.calls.find(
      (call) => (call.body as Record<string, unknown>).attempts === 1,
    );
    expect(failurePatch?.body).toMatchObject({
      last_error: expect.stringContaining("thread_inbound_message failed"),
    });
  });
});

describe("inbound pipeline — opt-out keywords (§5)", () => {
  async function deliverKeyword(
    text: string,
    threadResult: { created: boolean; opted_out: boolean },
    extraStubs: Stub[] = [],
  ) {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      ...threadResult,
    }));
    const optOutUpsert = stubRoute(restMatch(env, "POST", "opt_outs"), () =>
      Response.json([], { status: 201 }),
    );
    const optOutRevoke = stubRoute(restMatch(env, "PATCH", "opt_outs"), () => [
      { id: "0f0f0f0f-0000-4000-8000-000000000001" },
    ]);
    const events = stubRoute(restMatch(env, "POST", "conversation_events"), () =>
      Response.json([], { status: 201 }),
    );
    serve(
      ledger.insert,
      ledger.stamp,
      numberLookup,
      threadRpc,
      optOutUpsert,
      optOutRevoke,
      events,
      awayDisabledStub(),
      ...extraStubs,
    );
    const { response, flush } = await deliver(
      messageReceivedEvent({ text, eventId: crypto.randomUUID() }),
    );
    expect(response.status).toBe(200);
    await flush();
    return { optOutUpsert, optOutRevoke, events };
  }

  it("STOP writes the opt_outs row (stop_keyword) and an opted_out event", async () => {
    const { optOutUpsert, events } = await deliverKeyword("STOP", {
      created: true,
      opted_out: false,
    });
    expect(optOutUpsert.calls).toHaveLength(1);
    expect(optOutUpsert.calls[0].body).toMatchObject({
      company_id: COMPANY_ID,
      phone_e164: "+16135551000",
      source: "stop_keyword",
      revoked_at: null,
    });
    // Upsert (never a second row) on the (company, phone) unique.
    expect(optOutUpsert.calls[0].url.searchParams.get("on_conflict")).toBe(
      "company_id,phone_e164",
    );
    expect(events.calls).toHaveLength(1);
    expect(events.calls[0].body).toMatchObject({
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      actor_user_id: null,
      type: "opted_out",
    });
  });

  it("detects standalone keywords case-insensitively with surrounding whitespace", async () => {
    const { optOutUpsert } = await deliverKeyword("  unsubscribe  ", {
      created: true,
      opted_out: false,
    });
    expect(optOutUpsert.calls).toHaveLength(1);
  });

  it("does NOT opt out on a sentence containing stop", async () => {
    const { optOutUpsert, events } = await deliverKeyword(
      "please stop by tomorrow",
      { created: true, opted_out: false },
    );
    expect(optOutUpsert.calls).toHaveLength(0);
    expect(events.calls).toHaveLength(0);
  });

  it("START revokes an active opt-out and writes opt_out_revoked", async () => {
    const { optOutRevoke, events } = await deliverKeyword("START", {
      created: true,
      opted_out: true,
    });
    expect(optOutRevoke.calls).toHaveLength(1);
    const [{url}] = optOutRevoke.calls;
    expect(url.searchParams.get("phone_e164")).toBe("eq.+16135551000");
    expect(url.searchParams.get("revoked_at")).toBe("is.null");
    expect(events.calls).toHaveLength(1);
    expect(events.calls[0].body).toMatchObject({ type: "opt_out_revoked" });
  });

  it("on a replay (created=false) STILL mirrors the opt-out but skips the timeline event", async () => {
    // A first-delivery failure leaves processed_at NULL; the §11 sweeper replays
    // the event with created=false. The idempotent opt_outs upsert must re-run
    // (so a dropped STOP is recovered — the send gate reads this mirror), while
    // the non-idempotent conversation_events insert is skipped (no double-log).
    const { optOutUpsert, events } = await deliverKeyword("STOP", {
      created: false,
      opted_out: true,
    });
    expect(optOutUpsert.calls).toHaveLength(1);
    expect(events.calls).toHaveLength(0);
  });
});

describe("inbound pipeline — notification pipeline (§8)", () => {
  const MEMBER_USER = "10000000-aaaa-4000-8000-000000000001";

  function notificationStubs(notify: boolean) {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      created: true,
      opted_out: false,
      notify,
    }));
    const conversationLookup = stubRoute(
      restMatch(env, "GET", "conversations"),
      () => [
        {
          id: CONVERSATION_ID,
          assigned_user_id: null,
          is_spam: false,
          contacts: { name: "Dana Smith", phone_e164: "+16135551000" },
        },
      ],
    );
    // With `role`, because the audience filter asks the capability table whether
    // this member may read conversations (#581) and a roleless row fails closed.
    const membersLookup = stubRoute(
      restMatch(env, "GET", "company_members"),
      () => [{ user_id: MEMBER_USER, role: "member" }],
    );
    // Email on, push off: the email leg alone proves the pipeline ran.
    const prefsLookup = stubRoute(
      restMatch(env, "GET", "notification_prefs"),
      () => [
        { user_id: MEMBER_USER, email_enabled: true, push_enabled: false },
      ],
    );
    const adminUser = stubRoute(
      (url, request) =>
        request.method === "GET" &&
        url.pathname === `/auth/v1/admin/users/${MEMBER_USER}`,
      () => ({ id: MEMBER_USER, email: "owner@team.example" }),
    );
    const resend = stubRoute(
      (url, request) =>
        request.method === "POST" && url.href === "https://api.resend.com/emails",
      () => ({ id: "email_1" }),
    );
    return {
      ledger,
      stubs: [
        ledger.insert,
        ledger.stamp,
        numberLookup,
        threadRpc,
        awayDisabledStub(),
        conversationLookup,
        membersLookup,
        prefsLookup,
        stubRoute(restMatch(env, "GET", "conversation_member_prefs"), () => []),
        adminUser,
        resend,
      ],
      resend,
    };
  }

  it("notify=true from the threading RPC drives the §8 email with name + snippet + deep link", async () => {
    const world = notificationStubs(true);
    serve(...world.stubs);

    const { response, flush } = await deliver(
      messageReceivedEvent({ text: "Hi, do you do gutters?" }),
    );
    expect(response.status).toBe(200);
    await flush();

    expect(world.resend.calls).toHaveLength(1);
    const email = world.resend.calls[0].body as {
      to: string[];
      subject: string;
      text: string;
    };
    expect(email.to).toEqual(["owner@team.example"]);
    expect(email.subject).toBe("New text from Dana Smith");
    expect(email.text).toContain("Hi, do you do gutters?");
    expect(email.text).toContain(
      `${env.APP_ORIGIN}/inbox/${CONVERSATION_ID}`,
    );
    expect(world.ledger.stamp.calls).toHaveLength(1); // processed
  });

  it("notify=false (debounced) sends nothing", async () => {
    const world = notificationStubs(false);
    serve(...world.stubs);

    const { flush } = await deliver(
      messageReceivedEvent({ text: "Second message seconds later" }),
    );
    await flush();

    expect(world.resend.calls).toHaveLength(0);
    expect(world.ledger.stamp.calls).toHaveLength(1); // still processed
  });
});

describe("inbound pipeline — MMS media (§7)", () => {
  const MEDIA_URL = "https://media.telnyx.com/aaaa-bbbb-cccc";

  function mediaStubs(existingSourceUrls: string[] = []) {
    const ledger = ledgerStubs();
    const numberLookup = stubRoute(
      restMatch(env, "GET", "phone_numbers"),
      () => [{ id: NUMBER_ID, company_id: COMPANY_ID }],
    );
    const threadRpc = stubRoute(rpcMatch(env, "thread_inbound_message"), () => ({
      message_id: MESSAGE_ID,
      conversation_id: CONVERSATION_ID,
      created: true,
      opted_out: false,
    }));
    const attachmentLookup = stubRoute(
      restMatch(env, "GET", "message_attachments"),
      () => existingSourceUrls.map((source_url) => ({ source_url })),
    );
    const mediaDownload = stubRoute(
      (url, request) => request.method === "GET" && url.href.startsWith(MEDIA_URL),
      () =>
        new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]), {
          headers: { "content-type": "image/jpeg" },
        }),
    );
    const upload = stubRoute(storageUploadMatch(env), () => ({
      Key: "mms-media/x",
    }));
    const attachmentInsert = stubRoute(
      restMatch(env, "POST", "message_attachments"),
      () => Response.json([], { status: 201 }),
    );
    // #121: NO plan / storage-usage / company_modules stubs — storage is free
    // and the media path consults no budget input anymore (the old #12
    // cap-and-drop is gone). Any such read would fail loudly as unstubbed.
    return {
      ledger,
      numberLookup,
      threadRpc,
      away: awayDisabledStub(),
      attachmentLookup,
      mediaDownload,
      upload,
      attachmentInsert,
    };
  }

  it("downloads, stores, and records each media item", async () => {
    const stubs = mediaStubs();
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      stubs.mediaDownload,
      stubs.upload,
      stubs.attachmentInsert,
    );

    const { response, flush } = await deliver(
      messageReceivedEvent({
        media: [{ url: MEDIA_URL, content_type: "image/jpeg", size: 4 }],
      }),
    );
    expect(response.status).toBe(200);
    await flush();

    expect(stubs.mediaDownload.calls).toHaveLength(1);
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.upload.calls[0].url.pathname).toBe(
      `/storage/v1/object/mms-media/${COMPANY_ID}/${MESSAGE_ID}/0`,
    );
    expect(stubs.attachmentInsert.calls).toHaveLength(1);
    expect(stubs.attachmentInsert.calls[0].body).toMatchObject({
      message_id: MESSAGE_ID,
      company_id: COMPANY_ID,
      storage_path: `${COMPANY_ID}/${MESSAGE_ID}/0`,
      content_type: "image/jpeg",
      size_bytes: 4,
      source_url: MEDIA_URL, // inbound rows keep the Telnyx URL (§6)
    });
    expect(stubs.ledger.stamp.calls).toHaveLength(1); // processed
  });

  it("is idempotent: already-stored source URLs are never re-downloaded", async () => {
    const stubs = mediaStubs([MEDIA_URL]);
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      stubs.mediaDownload,
      stubs.upload,
      stubs.attachmentInsert,
    );

    const { flush } = await deliver(
      messageReceivedEvent({
        media: [{ url: MEDIA_URL, content_type: "image/jpeg", size: 4 }],
      }),
    );
    await flush();

    expect(stubs.mediaDownload.calls).toHaveLength(0);
    expect(stubs.upload.calls).toHaveLength(0);
    expect(stubs.attachmentInsert.calls).toHaveLength(0);
  });

  it("skips unsupported media types without failing the pipeline", async () => {
    const stubs = mediaStubs();
    const zipDownload = stubRoute(
      (url, request) =>
        request.method === "GET" && url.href.startsWith(MEDIA_URL),
      () =>
        new Response(new Uint8Array([0x50, 0x4B, 0x03, 0x04]), {
          headers: { "content-type": "application/zip" },
        }),
    );
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      zipDownload,
      stubs.upload,
      stubs.attachmentInsert,
    );

    const { flush } = await deliver(
      messageReceivedEvent({
        media: [{ url: MEDIA_URL, content_type: "application/zip" }],
      }),
    );
    await flush();

    expect(stubs.upload.calls).toHaveLength(0);
    expect(stubs.attachmentInsert.calls).toHaveLength(0);
    expect(stubs.ledger.stamp.calls).toHaveLength(1); // still processed
  });

  it("processes at most the first 10 media items per message, skipping the tail (D30)", async () => {
    const stubs = mediaStubs();
    // 13 distinct media URLs — the sender attached more than the D30 cap.
    const manyDownloads = stubRoute(
      (url, request) =>
        request.method === "GET" && url.href.startsWith(MEDIA_URL),
      () =>
        new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]), {
          headers: { "content-type": "image/jpeg" },
        }),
    );
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      manyDownloads,
      stubs.upload,
      stubs.attachmentInsert,
    );

    const { response, flush } = await deliver(
      messageReceivedEvent({
        media: Array.from({ length: 13 }, (_, i) => ({
          url: `${MEDIA_URL}-${i}`,
          content_type: "image/jpeg",
          size: 4,
        })),
      }),
    );
    expect(response.status).toBe(200);
    await flush();

    // Only the FIRST 10 items were fetched, stored, and recorded; the tail was
    // skipped with a warning (never a failure — the ledger row is processed).
    expect(manyDownloads.calls).toHaveLength(10);
    expect(stubs.upload.calls).toHaveLength(10);
    expect(stubs.attachmentInsert.calls).toHaveLength(10);
    expect(
      stubs.attachmentInsert.calls.map(
        (call) => (call.body as { source_url: string }).source_url,
      ),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `${MEDIA_URL}-${i}`));
    expect(stubs.ledger.stamp.calls).toHaveLength(1); // processed
  });

  it("insert conflicts on (message_id, source_url) are benign (concurrent replay)", async () => {
    const stubs = mediaStubs();
    const conflictInsert = stubRoute(
      restMatch(env, "POST", "message_attachments"),
      () => pgUniqueViolation(),
    );
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      stubs.mediaDownload,
      stubs.upload,
      conflictInsert,
    );

    const { flush } = await deliver(
      messageReceivedEvent({
        media: [{ url: MEDIA_URL, content_type: "image/jpeg" }],
      }),
    );
    await flush();
    expect(stubs.ledger.stamp.calls).toHaveLength(1); // processed, not failed
  });

  it("stores inbound media even with huge existing storage — the #12 cap-and-drop is gone (#121)", async () => {
    const stubs = mediaStubs();
    // #121: storage is free. A company already reporting terabytes stored
    // would have tripped the old at/over-budget drop; the canary below serves
    // that figure but the media path must never even ask for it — the picture
    // is fetched and stored unconditionally (abuse is the usage-alerts
    // storage_abuse arm's job, never a silent drop of a customer's photo).
    const hugeUsage = stubRoute(rpcMatch(env, "api_storage_usage"), () => ({
      attachments_bytes: 0,
      mms_bytes: 5 * 1024 ** 4, // 5 TB
    }));
    serve(
      stubs.ledger.insert,
      stubs.ledger.stamp,
      stubs.numberLookup,
      stubs.threadRpc,
      stubs.away,
      stubs.attachmentLookup,
      hugeUsage,
      stubs.mediaDownload,
      stubs.upload,
      stubs.attachmentInsert,
    );

    const { response, flush } = await deliver(
      messageReceivedEvent({
        media: [{ url: MEDIA_URL, content_type: "image/jpeg", size: 4 }],
      }),
    );
    expect(response.status).toBe(200);
    await flush();

    // Fetched, stored, recorded — and the ledger row processed.
    expect(stubs.mediaDownload.calls).toHaveLength(1);
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.attachmentInsert.calls).toHaveLength(1);
    expect(stubs.ledger.stamp.calls).toHaveLength(1);
    // No budget lookup happened at all — the canary was never consulted.
    expect(hugeUsage.calls).toHaveLength(0);
  });
});
