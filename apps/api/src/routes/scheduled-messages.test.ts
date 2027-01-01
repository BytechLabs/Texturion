/**
 * How long a scheduled text may stay held is the workspace's setting, with 24
 * hours as the default.
 */
import { SCHEDULED_HORIZON_DAYS } from "@loonext/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  apiRequest,
  buildTestApp,
  membershipResponder,
  supabaseStub,
} from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { textOffer } from "../test/text-offer";
import { scheduledMessageRoutes } from "./scheduled-messages";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const SCHEDULED_ID = "cccccccc-0000-4000-8000-00000000000c";

let auth: TestAuth;
const app = buildTestApp(scheduledMessageRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => vi.unstubAllGlobals());

async function schedule(settings: Record<string, unknown>) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("GET", "/rest/v1/conversations", () => [
    { contact_phone_e164: "+16135550142", contacts: { timezone: "America/Toronto" } },
  ]);
  sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID, ...settings }]);
  sb.on("POST", "/rest/v1/rpc/api_schedule_message", () => ({
    outcome: "scheduled",
    scheduled_message: { id: "x" },
  }));
  sb.on("GET", /\/rest\/v1\//, () => []);
  stubFetch(jwksRoute(auth), sb.route);

  // Mid-afternoon in Toronto, so the quiet-hours question does not interfere.
  const sendAt = new Date(Date.now() + 3 * 24 * 3_600_000);
  sendAt.setUTCHours(18, 0, 0, 0);
  const res = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages", {
    method: "POST",
    companyId: COMPANY_ID,
    body: { conversation_id: CONVERSATION_ID, body: "Checking in", send_at: sendAt.toISOString() },
  });
  expect(res.status).toBe(201);
  const call = sb.find("POST", "/rest/v1/rpc/api_schedule_message")[0].body as {
    p_expires_at: string;
  };
  return Date.parse(call.p_expires_at) - sendAt.getTime();
}

describe("POST /v1/scheduled-messages expiry", () => {
  it("expires a held text 24 hours after its send time by default", async () => {
    await expect(schedule({})).resolves.toBe(24 * 3_600_000);
  });

  it("uses the workspace's own number of hours", async () => {
    await expect(schedule({ scheduled_text_expiry_hours: 72 })).resolves.toBe(72 * 3_600_000);
  });
});

it("returns a scheduled text on replay even when the destination clock now asks for confirmation", async () => {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("GET", "/rest/v1/conversations", () => [
    { contact_phone_e164: "+16135550142", contacts: { timezone: "America/Toronto" } },
  ]);
  sb.on("POST", "/rest/v1/rpc/api_schedule_message", () => ({
    outcome: "replayed",
    scheduled_message: { id: SCHEDULED_ID },
  }));
  sb.on("GET", /\/rest\/v1\//, () => []);
  stubFetch(jwksRoute(auth), sb.route);

  const sendAt = new Date(Date.now() + 3 * 24 * 3_600_000);
  sendAt.setUTCHours(7, 0, 0, 0);
  const response = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages", {
    method: "POST",
    companyId: COMPANY_ID,
    headers: { "Idempotency-Key": "schedule-1" },
    body: { conversation_id: CONVERSATION_ID, body: "Checking in", send_at: sendAt.toISOString() },
  });

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ scheduled_message: { id: SCHEDULED_ID, media: [] } });
  expect(sb.find("POST", "/rest/v1/rpc/api_schedule_message")[0].body).toMatchObject({
    p_idempotency_key: "schedule-1",
    p_needs_quiet_confirmation: true,
  });
});

it("returns the same catalogue key when scheduling or rescheduling too far ahead", async () => {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("GET", "/rest/v1/conversations", () => [
    { contact_phone_e164: "+16135550142", contacts: { timezone: "America/Toronto" } },
  ]);
  sb.on("GET", "/rest/v1/scheduled_messages", () => ({
    status: "pending",
    conversation_id: CONVERSATION_ID,
    conversations: null,
  }));
  sb.on("POST", "/rest/v1/rpc/api_schedule_message", () => ({ outcome: "too_far_out", limit_days: 12 }));
  sb.on("GET", /\/rest\/v1\//, () => []);
  stubFetch(jwksRoute(auth), sb.route);

  const token = await auth.token();
  const sendAt = new Date(Date.now() + (SCHEDULED_HORIZON_DAYS + 2) * 86_400_000).toISOString();
  const scheduled = await apiRequest(app, env, token, "/v1/scheduled-messages", {
    method: "POST",
    companyId: COMPANY_ID,
    body: {
      conversation_id: CONVERSATION_ID,
      body: "Checking in",
      send_at: sendAt,
      quiet_hours_confirmed: true,
    },
  });
  const rescheduled = await apiRequest(app, env, token, `/v1/scheduled-messages/${SCHEDULED_ID}`, {
    method: "PATCH",
    companyId: COMPANY_ID,
    body: { send_at: sendAt },
  });

  for (const [response, days] of [[scheduled, 12], [rescheduled, SCHEDULED_HORIZON_DAYS]] as const) {
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: "validation_failed",
        message_key: "apiRefusals.scheduledTextHorizon",
        message_vars: { days: String(days) },
      },
    });
  }
});

it("reports the planned destination hour when scheduling or rescheduling a quiet-hours text", async () => {
  const sb = supabaseStub(env);
  const destination = { contact_phone_e164: "+16135550142", contacts: { timezone: "UTC" } };
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("GET", "/rest/v1/conversations", () => [destination]);
  sb.on("GET", "/rest/v1/scheduled_messages", () => ({
    status: "pending",
    conversation_id: CONVERSATION_ID,
    conversations: { ...destination, phone_number_id: null },
  }));
  sb.on("POST", "/rest/v1/rpc/api_schedule_message", () => ({ outcome: "quiet_confirmation" }));
  sb.on("GET", /\/rest\/v1\//, () => []);
  stubFetch(jwksRoute(auth), sb.route);

  const token = await auth.token();
  const sendAt = new Date(Date.now() + 3 * 86_400_000);
  sendAt.setUTCHours(3, 15, 0, 0);
  const create = {
    method: "POST",
    companyId: COMPANY_ID,
    body: { conversation_id: CONVERSATION_ID, body: "Checking in", send_at: sendAt.toISOString() },
  };
  const responses = [
    await apiRequest(app, env, token, "/v1/scheduled-messages", create),
    await apiRequest(app, env, token, "/v1/scheduled-messages", {
      ...create,
      headers: { "Idempotency-Key": "schedule-quiet-hour" },
    }),
    await apiRequest(app, env, token, `/v1/scheduled-messages/${SCHEDULED_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { send_at: sendAt.toISOString() },
    }),
  ];

  for (const response of responses) {
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: "quiet_hours_confirmation_required",
        message_key: "apiRefusals.scheduledTextQuietHours",
        message_vars: { hour: "03" },
      },
    });
  }
  expect(sb.find("POST", "/rest/v1/rpc/api_schedule_message")).toHaveLength(1);
  expect(sb.find("PATCH", "/rest/v1/scheduled_messages")).toHaveLength(0);
});

describe("GET /v1/scheduled-messages allowed actions (#722)", () => {
  async function listAs(role: string) {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
    sb.on("GET", "/rest/v1/scheduled_messages", () => [
      { id: "s1", status: "pending" },
      { id: "s2", status: "held" },
      { id: "s3", status: "sent" },
    ]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages?status=all", {
      companyId: COMPANY_ID,
    });
    expect(res.status).toBe(200);
    const body = await res.json<{
      scheduled_messages: { id: string; allowed_actions: string[] }[];
    }>();
    return Object.fromEntries(body.scheduled_messages.map((row) => [row.id, row.allowed_actions]));
  }

  it("lets a member edit and cancel a live text, and nothing on a sent one", async () => {
    await expect(listAs("member")).resolves.toEqual({ s1: ["edit", "cancel"], s2: ["edit", "cancel"], s3: [] });
  });

  it("a text nobody said yes to can only be dropped when they replied STOP", async () => {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("GET", "/rest/v1/scheduled_messages", () => ["+14155550142", "+14155550143"].map((contact_phone_e164) =>
      ({ id: contact_phone_e164, status: "held", needs_yes: true, conversations: { contact_phone_e164 } })));
    sb.on("GET", "/rest/v1/opt_outs", () => [{ phone_e164: "+14155550142" }]);
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages?status=all", { companyId: COMPANY_ID });
    const { scheduled_messages: rows } = await res.json<{ scheduled_messages: { allowed_actions: string[]; held_reason_key?: string }[] }>();
    expect(rows.map((row) => row.allowed_actions)).toEqual([["cancel"], ["edit", "cancel"]]);
    expect(rows.map((row) => row.held_reason_key)).toEqual(["domain.scheduledHoldNeedsYesOptedOut", undefined]);
  });

  it("offers a view-only member nothing", async () => {
    await expect(listAs("read_only")).resolves.toEqual({ s1: [], s2: [], s3: [] });
  });
});

describe("PATCH /v1/scheduled-messages/:id follows the machine (#722)", () => {
  async function patchRow(status: string) {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("GET", "/rest/v1/scheduled_messages", () => ({
      status,
      conversation_id: CONVERSATION_ID,
      conversations: null,
    }));
    sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: "s1", status, body: "New words" }]);
    stubFetch(jwksRoute(auth), sb.route);
    return apiRequest(app, env, await auth.token(), `/v1/scheduled-messages/${SCHEDULED_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { body: "New words" },
    });
  }

  it("edits a pending text", async () => {
    expect((await patchRow("pending")).status).toBe(200);
  });

  it("says who changed the words or the time, and nobody where neither changed", async () => {
    const waits = "2027-03-02T15:00:00.000Z";
    const later = "2027-03-02T16:00:00.000Z";
    vi.useFakeTimers({ now: new Date("2027-03-01T18:00:00Z"), toFake: ["Date"] });
    try {
      const cases: [Record<string, unknown>, boolean][] = [
        [{ body: "See you Tuesday, use the side gate." }, true],
        [{ send_at: later }, true],
        [{ send_now: true }, true],
        [{ body: "See you Tuesday, use the side gate.", send_at: later }, true],
        // An app that sends back what is there has changed nothing.
        [{ body: "See you Tuesday." }, false],
        [{ send_at: waits }, false],
        [{ send_at: "2027-03-02T15:00:00Z" }, false],
        [{ body: "See you Tuesday.", send_at: waits }, false],
      ];
      const author = auth.subject;
      const waiting = () => ({
        status: "pending",
        body: "See you Tuesday.",
        send_at: "2027-03-02T15:00:00+00:00",
        media: [],
        conversation_id: CONVERSATION_ID,
        created_by: author,
        conversations: null,
      });
      for (const [body, changed] of cases) {
        const sb = supabaseStub(env);
        sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
        sb.on("GET", "/rest/v1/scheduled_messages", waiting);
        sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID }]);
        sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: SCHEDULED_ID, status: "pending" }]);
        sb.on("GET", /\/rest\/v1\//, () => []);
        stubFetch(jwksRoute(auth), sb.route);
        const response = await apiRequest(app, env, await auth.token(), `/v1/scheduled-messages/${SCHEDULED_ID}`, {
          method: "PATCH",
          companyId: COMPANY_ID,
          body,
        });
        expect(response.status, JSON.stringify(body)).toBe(200);
        const written = sb.find("PATCH", "/rest/v1/scheduled_messages").map((call) => (call.body as Record<string, unknown>).edited_by);
        expect(written, JSON.stringify(body)).toEqual([changed ? author : undefined]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("reschedules a held text against the latest reply and releases the old claim", async () => {
    const sb = supabaseStub(env);
    const lastInbound = new Date().toISOString();
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("GET", "/rest/v1/scheduled_messages", () => ({
      status: "held",
      conversation_id: CONVERSATION_ID,
      created_by: auth.subject,
      conversations: null,
    }));
    sb.on("GET", "/rest/v1/messages", () => [{ created_at: lastInbound }]);
    sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID }]);
    sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: SCHEDULED_ID, status: "pending" }]);
    stubFetch(jwksRoute(auth), sb.route);

    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    const response = await apiRequest(app, env, await auth.token(), `/v1/scheduled-messages/${SCHEDULED_ID}`, {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { send_at: sendAt },
    });

    expect(response.status).toBe(200);
    expect(sb.find("PATCH", "/rest/v1/scheduled_messages")[0].body).toMatchObject({
      status: "pending",
      send_at: sendAt,
      inbound_watermark: lastInbound,
      claimed_at: null,
      held_reason_key: null,
      next_attempt_at: null,
    });
  });

  it("sends a held text now, by its own clock, once a quiet hour is confirmed", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T06:30:00Z"), toFake: ["Date"] });
    try {
      const sb = supabaseStub(env);
      sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
      sb.on("GET", "/rest/v1/scheduled_messages", () => ({
        status: "held",
        media: [],
        conversation_id: CONVERSATION_ID,
        created_by: auth.subject,
        conversations: { phone_number_id: null, contact_phone_e164: "+14155550123", contacts: { timezone: "America/Los_Angeles" } },
      }));
      sb.on("GET", "/rest/v1/messages", () => []);
      sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID }]);
      sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: SCHEDULED_ID, status: "pending" }]);
      stubFetch(jwksRoute(auth), sb.route);
      const token = await auth.token();
      const sendNow = (body: Record<string, unknown>) =>
        apiRequest(app, env, token, `/v1/scheduled-messages/${SCHEDULED_ID}`, {
          method: "PATCH", companyId: COMPANY_ID, body: { send_now: true, ...body },
        });

      const late = await sendNow({});
      const refused = await late.json<{ error: { code: string } }>();
      expect(refused.error.code).toBe("quiet_hours_confirmation_required");
      expect(sb.find("PATCH", "/rest/v1/scheduled_messages")).toHaveLength(0);

      expect((await sendNow({ quiet_hours_confirmed: true })).status).toBe(200);
      expect(sb.find("PATCH", "/rest/v1/scheduled_messages")[0].body).toMatchObject({
        status: "pending", send_at: "2026-12-28T06:30:00.000Z", held_reason_key: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands a rescheduled text to the person who picked the time only when its author can no longer text", async () => {
    const author = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
    for (const authorMayText of [true, false]) {
      const sb = supabaseStub(env);
      sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
      sb.on("GET", "/rest/v1/scheduled_messages", () => ({
        status: "held",
        conversation_id: CONVERSATION_ID,
        created_by: author,
        conversations: null,
      }));
      sb.on("GET", "/rest/v1/messages", () => []);
      sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID }]);
      sb.on("POST", "/rest/v1/rpc/member_may_text_from", () => authorMayText);
      sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: SCHEDULED_ID, status: "pending" }]);
      stubFetch(jwksRoute(auth), sb.route);
      const res = await apiRequest(app, env, await auth.token(), `/v1/scheduled-messages/${SCHEDULED_ID}`, {
        method: "PATCH",
        companyId: COMPANY_ID,
        body: { send_at: new Date(Date.now() + 3_600_000).toISOString() },
      });
      expect(res.status).toBe(200);
      expect(sb.find("POST", "/rest/v1/rpc/member_may_text_from")[0].body).toMatchObject({ p_user_id: author });
      const patch = sb.find("PATCH", "/rest/v1/scheduled_messages")[0].body as Record<string, unknown>;
      expect(patch.created_by).toBe(authorMayText ? undefined : auth.subject);
    }
  });

  it("refuses an edit on a text the machine allows no edit on", async () => {
    for (const status of ["sent", "canceled", "expired", "failed"]) {
      expect((await patchRow(status)).status, status).toBe(422);
    }
  });
});

it("returns a cancellation receipt and restores only the cancellation it identifies", async () => {
  const sb = supabaseStub(env);
  const canceledAt = new Date().toISOString();
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("GET", "/rest/v1/scheduled_messages", () => ({ conversations: null }));
  sb.on("POST", "/rest/v1/rpc/api_cancel_scheduled_message", () => ({
    outcome: "canceled",
    scheduled_message: { canceled_at: canceledAt },
  }));
  sb.on("POST", "/rest/v1/rpc/api_restore_scheduled_message", () => true);
  stubFetch(jwksRoute(auth), sb.route);

  const token = await auth.token();
  const path = `/v1/scheduled-messages/${SCHEDULED_ID}`;
  const canceled = await apiRequest(app, env, token, `${path}?undo_receipt=1`, {
    method: "DELETE",
    companyId: COMPANY_ID,
  });
  await expect(canceled.json()).resolves.toEqual({ canceled_at: canceledAt });

  const restored = await apiRequest(app, env, token, `${path}/restore`, {
    method: "POST",
    companyId: COMPANY_ID,
    body: { canceled_at: canceledAt },
  });
  expect(restored.status).toBe(200);
  expect(sb.find("POST", "/rest/v1/rpc/api_restore_scheduled_message")[0].body).toEqual({
    p_id: SCHEDULED_ID,
    p_company_id: COMPANY_ID,
    p_user_id: auth.subject,
    p_canceled_at: canceledAt,
  });
});

describe("a scheduled text or thread that is not here is a 404, not a failure", () => {
  function stubs() {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    // What PostgREST returns when no row matches.
    sb.on("GET", "/rest/v1/conversations", () => []);
    sb.on("GET", "/rest/v1/scheduled_messages", () => []);
    stubFetch(jwksRoute(auth), sb.route);
  }

  it("POST for a thread in another workspace", async () => {
    stubs();
    const res = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages", {
      method: "POST",
      companyId: COMPANY_ID,
      body: {
        conversation_id: CONVERSATION_ID,
        body: "Checking in",
        send_at: new Date(Date.now() + 3 * 24 * 3_600_000).toISOString(),
      },
    });
    expect(res.status).toBe(404);
  });

  it("PATCH for a text that does not exist", async () => {
    stubs();
    const res = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages/s1", {
      method: "PATCH",
      companyId: COMPANY_ID,
      body: { body: "New words" },
    });
    expect(res.status).toBe(404);
  });
});

describe("files on a scheduled text", () => {
  const PNG = btoa(String.fromCodePoint(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0));
  const media = [{ content_type: "image/png", base64: PNG }];

  async function scheduleWithPhoto(outcome: string) {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("GET", "/rest/v1/conversations", () => [
      { contact_phone_e164: "+16135550142", contacts: { timezone: "America/Toronto" } },
    ]);
    sb.on("POST", "/rest/v1/rpc/api_schedule_message", (call) => ({
      outcome,
      scheduled_message: { id: SCHEDULED_ID, media: (call.body as { p_media: unknown }).p_media },
    }));
    sb.on("GET", /\/rest\/v1\//, () => []);
    const files: string[] = [];
    stubFetch(jwksRoute(auth), async (url, request) => {
      if (!url.pathname.startsWith("/storage/v1/object/mms-media")) return undefined;
      files.push(request.method);
      return Response.json(request.method === "DELETE" ? [] : { Key: "x" });
    }, sb.route);
    const response = await apiRequest(app, env, await auth.token(), "/v1/scheduled-messages", {
      method: "POST",
      companyId: COMPANY_ID,
      headers: { "Idempotency-Key": "schedule-photo" },
      body: {
        conversation_id: CONVERSATION_ID,
        media,
        send_at: new Date(Date.now() + 86_400_000).toISOString(),
        quiet_hours_confirmed: true,
      },
    });
    return { response, files, sb };
  }

  it("stores the photo and schedules it with no words", async () => {
    const { response, files, sb } = await scheduleWithPhoto("scheduled");
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      scheduled_message: { id: SCHEDULED_ID, media: [{ content_type: "image/png", size_bytes: 9 }] },
    });
    expect(files).toEqual(["POST"]);
    expect(sb.find("POST", "/rest/v1/rpc/api_schedule_message")[0].body).toMatchObject({
      p_body: "",
      p_media: [{
        storage_path: expect.stringMatching(new RegExp(`^${COMPANY_ID}/[0-9a-f-]{36}/0$`)),
        content_type: "image/png",
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      }],
    });
  });

  it.each(["replayed", "thread_cap"])("keeps no second copy when the text was not written (%s)", async (outcome) => {
    const { files } = await scheduleWithPhoto(outcome);
    expect(files).toEqual(["POST", "DELETE"]);
  });
});

describe("a text that waits for a yes", () => {
  afterEach(() => vi.useRealTimers());

  async function answer(at: string, path: string, body: object, over: Parameters<typeof textOffer>[0] = {}) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    const offer = textOffer({ id: SCHEDULED_ID, contact_timezone: "America/Toronto", ...over });
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("POST", "/rest/v1/rpc/texts_offered", () => [offer]);
    sb.on("POST", "/rest/v1/rpc/api_send_offered_texts", () => [SCHEDULED_ID]);
    sb.on("POST", "/rest/v1/rpc/api_drop_offered_texts", () => null);
    stubFetch(jwksRoute(auth), sb.route);
    const response = await apiRequest(app, env, await auth.token(), path, { method: "POST", companyId: COMPANY_ID, body });
    return { response, sent: sb.find("POST", "/rest/v1/rpc/api_send_offered_texts"), dropped: sb.find("POST", "/rest/v1/rpc/api_drop_offered_texts") };
  }

  it("goes at once, in the words somebody changed it to", async () => {
    const { response, sent } = await answer("2027-01-05T17:00:00Z", "/v1/scheduled-messages/send", {
      texts: [{ id: SCHEDULED_ID, body: "We're coming at 10 instead" }],
    });
    expect(sent[0].body).toMatchObject({
      p_user_id: auth.subject,
      p_texts: [{ id: SCHEDULED_ID, body: "We're coming at 10 instead", send_at: "2027-01-05T17:00:00.000Z" }],
    });
    await expect(response.json()).resolves.toEqual({ sent: [{ id: SCHEDULED_ID, sends_at: null }] });
  });

  it("waits for the morning where the customer is, and says so", async () => {
    const { response, sent } = await answer("2027-01-06T03:00:00Z", "/v1/scheduled-messages/send", { texts: [{ id: SCHEDULED_ID }] });
    expect(sent[0].body).toMatchObject({ p_texts: [{ send_at: "2027-01-06T13:00:00.000Z" }] });
    await expect(response.json()).resolves.toEqual({ sent: [{ id: SCHEDULED_ID, sends_at: "2027-01-06T13:00:00.000Z" }] });
  });

  it("goes at night when the morning is too late", async () => {
    const { sent } = await answer("2027-01-06T03:00:00Z", "/v1/scheduled-messages/send", { texts: [{ id: SCHEDULED_ID }] },
      { expires_at: "2027-01-06T12:30:00Z" });
    expect(sent[0].body).toMatchObject({ p_texts: [{ send_at: "2027-01-06T03:00:00.000Z" }] });
  });

  it("is dropped with Don't send", async () => {
    const { response, dropped } = await answer("2027-01-05T17:00:00Z", "/v1/scheduled-messages/drop", { ids: [SCHEDULED_ID] });
    expect(response.status).toBe(204);
    expect(dropped[0].body).toEqual({ p_company_id: COMPANY_ID, p_user_id: auth.subject, p_ids: [SCHEDULED_ID] });
  });

  it("gets its yes from \"Send now\" in an app from before this", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime("2027-01-05T17:00:00Z");
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
    sb.on("GET", "/rest/v1/scheduled_messages", () => [{
      status: "held", media: [], conversation_id: CONVERSATION_ID, created_by: "someone", needs_yes: true,
      expires_at: "2027-01-20T14:00:00+00:00",
      conversations: { phone_number_id: null, contact_phone_e164: "+16135550142", contacts: { timezone: "America/Toronto" } },
    }]);
    sb.on("GET", "/rest/v1/companies", () => [{ id: COMPANY_ID }]);
    sb.on("PATCH", "/rest/v1/scheduled_messages", () => [{ id: SCHEDULED_ID, media: [] }]);
    sb.on("GET", /\/rest\/v1\//, () => []);
    stubFetch(jwksRoute(auth), sb.route);
    const patch = async (body: object) => {
      await apiRequest(app, env, await auth.token(), `/v1/scheduled-messages/${SCHEDULED_ID}`, { method: "PATCH", companyId: COMPANY_ID, body });
      return sb.find("PATCH", "/rest/v1/scheduled_messages").at(-1)?.body;
    };
    await expect(patch({ send_now: true })).resolves.toMatchObject({
      status: "pending", approved_by: auth.subject, created_by: auth.subject, expires_at: "2027-01-20T14:00:00+00:00",
    });
    // Better words alone are no yes. They say whose words they are.
    expect(Object.keys(await patch({ body: "See you at 10" }) as object).toSorted()).toEqual(["body", "claimed_at", "edited_by", "updated_at"]);
  });
});
