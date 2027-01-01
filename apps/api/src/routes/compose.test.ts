/**
 * POST /v1/conversations suite (SPEC §5, §7): consent attestation required,
 * quiet-hours confirm (409 without the flag; confirmed sends logged),
 * open-conversation conflict → append + 200, idempotent replay, contact
 * attestation writes (post-gate, paired with the audit event — #48), the
 * gate-rejection cleanup (reap of the just-created empty conversation, #48),
 * and the shared send path.
 */
import { API_KEY_PREFIX } from "@loonext/shared";
import { Hono } from "hono";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { companyContext } from "../auth/company";
import { jwtAuth } from "../auth/jwt";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import type { MessageRow } from "../messaging/types";
import { getSendGates } from "../telnyx/registration";
import { messageRow, pgUniqueViolation, restMatch, rpcMatch, storageSignMatch, storageUploadMatch, stubRoute } from '../test/messaging-support';
import type { Stub } from '../test/messaging-support';
import { authorizeRoute, completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { composeRoutes } from "./compose";
import { publicApiRoutes } from "./public-api";

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const CONTACT_ID = "eeeeeeee-0000-4000-8000-00000000000e";
const NUMBER_ID = "dddddddd-0000-4000-8000-00000000000d";
const MESSAGE_ID = "aaaaaaaa-0000-4000-8000-00000000000a";
const TELNYX_ID = "40385f64-5717-4562-b3fc-2c963f66eeee";
// 2026-07-01T16:00Z → 12:00 in America/Toronto (613): daytime.
const DAYTIME = new Date("2026-07-01T16:00:00.000Z");
// 2026-07-01T03:00Z → 23:00 (June 30) in America/Toronto: quiet hours.
const NIGHTTIME = new Date("2026-07-01T03:00:00.000Z");

// One keypair per file: jose's remote-JWKS resolver caches the key set per
// URL for the whole worker, so re-minting keys per test would 401.
const env: Env = completeEnv();
let auth: TestAuth;
beforeAll(async () => {
  auth = await createTestAuth(env);
});

const app = new Hono<AppEnv>();
app.use("/v1/*", jwtAuth());
app.use("/v1/*", companyContext());
app.route("/v1", composeRoutes);
app.route("/", publicApiRoutes);
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return errorResponse(c, error.code, error.message, error.reference);
  }
  return c.json(
    { error: { code: "internal_error", message: String(error) } },
    500,
  );
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(DAYTIME);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function contactRow(overrides: Partial<{
  consent_source: string | null;
  name: string | null;
  first_identification_sent_at: string | null;
  deleted_at: string | null;
  purged_at: string | null;
}> = {}) {
  return {
    id: CONTACT_ID,
    phone_e164: "+16135551000",
    name: overrides.name ?? null,
    consent_source: overrides.consent_source ?? null,
    // #393: null = never identified to, so a first message would carry the
    // suffix (when the company setting is on).
    first_identification_sent_at: overrides.first_identification_sent_at ?? null,
    deleted_at: overrides.deleted_at ?? null,
    purged_at: overrides.purged_at ?? null,
  };
}

function conversationRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: CONVERSATION_ID,
    company_id: COMPANY_ID,
    contact_id: CONTACT_ID,
    phone_number_id: NUMBER_ID,
    status: "open",
    is_spam: false,
    assigned_user_id: null,
    last_message_at: "2026-07-01T12:00:00.000Z",
    closed_at: null,
    created_at: "2026-07-01T12:00:00.000Z",
    updated_at: "2026-07-01T12:00:00.000Z",
    ...overrides,
  };
}

interface ComposeStubs {
  replayLookup: Stub;
  numberLookup: Stub;
  companyLookup: Stub;
  contactLookup: Stub;
  contactInsert: Stub;
  contactPatch: Stub;
  optOuts: Stub;
  conversationInsert: Stub;
  conversationDelete: Stub;
  openLookup: Stub;
  gateRpc: Stub;
  events: Stub;
  telnyx: Stub;
  persist: Stub;
  modulesLookup: Stub;
  attachmentsLookup: Stub;
  upload: Stub;
  attachmentInsert: Stub;
  attachmentCleanup: Stub;
  sign: Stub;
  all: FetchRoute[];
}

function composeStubs(options: {
  replay?: MessageRow[];
  /** Who sends. A crew member unless a test says otherwise. */
  role?: string;
  existingContact?: ReturnType<typeof contactRow> | null;
  numberOwnerId?: string;
  conversationConflict?: boolean;
  /** #48: gate_outbound_send rejects with this §7 error code. */
  gateError?: string;
  /** #48: the conversation DELETE (reap) answers with this response. */
  deleteResponse?: () => unknown;
  /** #97: the (retired) mms module's enablement. The compose no longer reads it;
   *  tests set false to prove picture composes are ungated regardless. */
  mmsEnabled?: boolean;
  /** Rows the message_attachments lookup returns (replay path). */
  attachments?: {
    id: string;
    message_id: string;
    content_type: string;
    size_bytes: number;
  }[];
  /** #393: companies.first_message_identification. Default false — D4. */
  identificationEnabled?: boolean;
  /**
   * #225 ask 5: companies.quiet_hours_confirm_enabled. Default undefined, which
   * the route must read as ON — a company row from before the migration, and the
   * direction a missing value has to fail in.
   */
  quietHoursConfirmEnabled?: boolean;
} = {}): ComposeStubs {
  const replayLookup = stubRoute(
    restMatch(env, "GET", "messages", (url) =>
      (url.searchParams.get("idempotency_key") ?? "").startsWith("eq."),
    ),
    () => options.replay ?? [],
  );
  const numberLookup = stubRoute(restMatch(env, "GET", "phone_numbers"), () => [
    { id: NUMBER_ID, number_e164: "+16135550100", status: "active" },
  ]);
  // GET companies — the route reads the company id/name for merge fields.
  const companyLookup = stubRoute(restMatch(env, "GET", "companies"), () => [
    {
      id: COMPANY_ID,
      name: "Acme Plumbing",
      plan: "starter",
      current_period_start: "2026-07-01T00:00:00.000Z",
      first_message_identification: options.identificationEnabled === true,
      // Spread, not a coerced boolean: the default case must leave the column
      // ABSENT from the row so the route's own "absent means on" reading is
      // what the tests exercise.
      ...(options.quietHoursConfirmEnabled === undefined
        ? {}
        : { quiet_hours_confirm_enabled: options.quietHoursConfirmEnabled }),
    },
  ]);
  const contactLookup = stubRoute(
    restMatch(env, "GET", "contacts"),
    () => (options.existingContact ? [options.existingContact] : []),
  );
  const contactNumberOwners = stubRoute(rpcMatch(env, "api_contact_number_owners"), (call) => {
    const { p_numbers } = call.body as { p_numbers: string[] };
    return options.existingContact ? [{
      ...options.existingContact,
      id: options.numberOwnerId ?? options.existingContact.id,
      requested_number: p_numbers[0],
    }] : [];
  });
  // #48: new contacts are created BARE (no consent columns) — attestation is
  // stamped post-gate by the PATCH below.
  const contactInsert = stubRoute(restMatch(env, "POST", "contacts"), () => [
    contactRow(),
  ]);
  const contactPatch = stubRoute(restMatch(env, "PATCH", "contacts"), () => [
    options.existingContact ?? contactRow(),
  ]);
  const optOuts = stubRoute(restMatch(env, "GET", "opt_outs"), () => []);
  const conversationInsert = stubRoute(
    restMatch(env, "POST", "conversations"),
    () =>
      options.conversationConflict
        ? pgUniqueViolation()
        : Response.json([conversationRow()], { status: 201 }),
  );
  const conversationDelete = stubRoute(
    restMatch(env, "DELETE", "conversations"),
    options.deleteResponse ?? (() => new Response(null, { status: 204 })),
  );
  const openLookup = stubRoute(restMatch(env, "GET", "conversations"), () => [
    conversationRow(),
  ]);
  const gateRpc = stubRoute(rpcMatch(env, "gate_outbound_send"), (call) => {
    if (options.gateError) return { error: options.gateError };
    const params = call.body as { p_body: string; p_segments_estimate: number };
    return {
      message: messageRow({
        id: MESSAGE_ID,
        company_id: COMPANY_ID,
        conversation_id: CONVERSATION_ID,
        body: params.p_body,
        segments: params.p_segments_estimate,
      }),
      existing: false,
    };
  });
  const events = stubRoute(restMatch(env, "POST", "conversation_events"), () =>
    Response.json([], { status: 201 }),
  );
  const telnyx = stubRoute(
    (url, request) =>
      request.method === "POST" &&
      url.href === "https://api.telnyx.com/v2/messages",
    () => ({ data: { id: TELNYX_ID } }),
  );
  const persist = stubRoute(restMatch(env, "PATCH", "messages"), (call) => [
    messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      ...(call.body as Partial<MessageRow>),
    }),
  ]);
  // #97: the mms module list is no longer consulted on the compose path; the
  // stub stays so `mmsEnabled: false` tests exercise a "module off" world and
  // prove picture composes still go through.
  const modulesLookup = stubRoute(
    restMatch(env, "GET", "company_modules"),
    () => (options.mmsEnabled === false ? [] : [{ module: "mms" }]),
  );
  // #106: no access rules → the member caller is unrestricted.
  const numberAccess = stubRoute(rpcMatch(env, "member_number_levels"), () => []);
  const attachmentsLookup = stubRoute(
    restMatch(env, "GET", "message_attachments"),
    () => options.attachments ?? [],
  );
  const upload = stubRoute(storageUploadMatch(env), () => ({ Key: "x" }));
  // #263: the insert is now ONE batched statement, so the body is an ARRAY and
  // the select asks for storage_path. Echoing back exactly what was sent (rather
  // than synthesising rows) is what makes the ordering and count assertions real
  // — a stub that invents its own rows would pass while the route dropped one.
  const attachmentInsert = stubRoute(
    restMatch(env, "POST", "message_attachments"),
    (call) => {
      const body = call.body as
        | { content_type: string; size_bytes: number; storage_path: string }
        | { content_type: string; size_bytes: number; storage_path: string }[];
      const items = Array.isArray(body) ? body : [body];
      return items.map((item) => ({
        id: crypto.randomUUID(),
        content_type: item.content_type,
        size_bytes: item.size_bytes,
        storage_path: item.storage_path,
      }));
    },
  );
  // #263: the all-or-nothing unwind deletes rows before objects.
  const attachmentCleanup = stubRoute(
    restMatch(env, "DELETE", "message_attachments"),
    () => [],
  );
  const sign = stubRoute(storageSignMatch(env), (call) => ({
    signedURL: `${call.url.pathname.replace("/storage/v1", "")}?token=test-token`,
  }));

  return {
    replayLookup,
    numberLookup,
    companyLookup,
    contactLookup,
    contactInsert,
    contactPatch,
    optOuts,
    conversationInsert,
    conversationDelete,
    openLookup,
    gateRpc,
    events,
    telnyx,
    persist,
    modulesLookup,
    attachmentsLookup,
    upload,
    attachmentInsert,
    attachmentCleanup,
    sign,
    all: [
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: options.role ?? "member",
      }),
      replayLookup.route,
      numberLookup.route,
      companyLookup.route,
      contactLookup.route,
      contactNumberOwners.route,
      contactInsert.route,
      contactPatch.route,
      optOuts.route,
      conversationInsert.route,
      conversationDelete.route,
      openLookup.route,
      gateRpc.route,
      events.route,
      telnyx.route,
      persist.route,
      modulesLookup.route,
      numberAccess.route,
      attachmentsLookup.route,
      upload.route,
      attachmentInsert.route,
      attachmentCleanup.route,
      sign.route,
    ],
  };
}

async function postCompose(
  body: Record<string, unknown>,
  options: { idempotencyKey?: string } = {},
): Promise<Response> {
  return app.fetch(
    new Request("https://api.loonext.com/v1/conversations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await auth.token()}`,
        "X-Company-Id": COMPANY_ID,
        "Idempotency-Key": options.idempotencyKey ?? crypto.randomUUID(),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

async function errorCode(response: Response): Promise<string> {
  const body = await response.json<{ error: { code: string } }>();
  return body.error.code;
}

const VALID_BODY = {
  phone_e164: "+16135551000",
  phone_number_id: NUMBER_ID,
  body: "Hi! Following up on your quote.",
};

describe("POST /public/v1/messages by phone", () => {
  it.each([true, undefined])("checks consent before composing a new conversation (%s)", async (consent) => {
    const stubs = composeStubs();
    const resolveKey = stubRoute(rpcMatch(env, "api_resolve_key"), () => [{
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      scopes: ["messages:send"],
      created_by: CONTACT_ID,
    }]);
    stubFetch(resolveKey.route, ...stubs.all);

    const response = await app.fetch(new Request("https://api.loonext.com/public/v1/messages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY_PREFIX}${"2".repeat(32)}`,
        "Idempotency-Key": "public-by-phone",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to: "(613) 555-1000",
        body: "Thanks for asking us to follow up.",
        consent_attested: consent,
      }),
    }), env);

    expect(response.status, await response.clone().text()).toBe(consent ? 201 : 422);
    const payload = await response.json<{ id?: string; conversation_id?: string }>();
    expect(payload.id).toBe(consent ? MESSAGE_ID : undefined);
    expect(payload.conversation_id).toBe(consent ? CONVERSATION_ID : undefined);
    expect(stubs.contactInsert.calls.map(({ body }) => body)).toMatchObject(consent ? [{
      phone_e164: "+16135551000",
      creation_origin: "api",
    }] : []);
    expect(stubs.telnyx.calls.map(({ body }) => body)).toMatchObject(consent ? [{ to: "+16135551000" }] : []);
    expect(stubs.contactPatch.calls.map(({ body }) => body)).toMatchObject(consent ? [{ consent_source: "attested" }] : []);
  });

  it("leaves a customer in the Trash when the key's maker may not restore them", async () => {
    const text = async (role: string) => {
      const stubs = composeStubs({ role, existingContact: contactRow({ deleted_at: DAYTIME.toISOString() }) });
      const resolveKey = stubRoute(rpcMatch(env, "api_resolve_key"), () => [
        { id: MESSAGE_ID, company_id: COMPANY_ID, scopes: ["messages:send"], created_by: CONTACT_ID },
      ]);
      stubFetch(resolveKey.route, ...stubs.all);
      const response = await app.fetch(new Request("https://api.loonext.com/public/v1/messages", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY_PREFIX}${"2".repeat(32)}`,
          "Idempotency-Key": `trash-${role}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ to: "+16135551000", body: "Thanks for calling.", consent_attested: true }),
      }), env);
      return { response, stubs };
    };

    const refused = await text("member");
    expect(refused.response.status).toBe(403);
    await expect(refused.response.json()).resolves.toMatchObject({
      error: { code: "forbidden", message_key: "apiRefusals.contactInTrash" },
    });
    expect(refused.stubs.contactPatch.calls).toHaveLength(0);
    expect(refused.stubs.telnyx.calls).toHaveLength(0);

    expect((await text("admin")).response.status).toBe(201);
  });
});

describe("POST /v1/conversations — consent attestation (§5, D4)", () => {
  it("threads a typed alternate number under its owner and sends to that number", async () => {
    const stubs = composeStubs({ existingContact: { ...contactRow(), phone_e164: "+16135551001" } });
    stubFetch(...stubs.all);
    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(201);
    expect(stubs.contactInsert.calls).toHaveLength(0);
    expect(stubs.conversationInsert.calls[0].body).toMatchObject({
      contact_id: CONTACT_ID,
      contact_phone_e164: "+16135551000",
    });
    expect(stubs.telnyx.calls[0].body).toMatchObject({ to: "+16135551000" });
  });

  it("uses a selected alternate belonging to the chosen contact", async () => {
    const stubs = composeStubs({ existingContact: { ...contactRow(), phone_e164: "+16135551001" } });
    stubFetch(...stubs.all);
    const response = await postCompose({
      ...VALID_BODY,
      phone_e164: undefined,
      contact_id: CONTACT_ID,
      contact_phone_e164: "+16135551000",
    });
    expect(response.status).toBe(201);
    expect(stubs.conversationInsert.calls[0].body).toMatchObject({
      contact_id: CONTACT_ID,
      contact_phone_e164: "+16135551000",
    });
    expect(stubs.telnyx.calls[0].body).toMatchObject({ to: "+16135551000" });
  });

  it("refuses a selected number owned by another contact before sending", async () => {
    const stubs = composeStubs({ existingContact: contactRow(), numberOwnerId: NUMBER_ID });
    stubFetch(...stubs.all);
    const response = await postCompose({
      ...VALID_BODY,
      phone_e164: undefined,
      contact_id: CONTACT_ID,
      contact_phone_e164: "+16135551000",
    });
    expect(response.status).toBe(422);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it.each(["+18765550123", "+442079460958"])("refuses to start a conversation with %s", async (phone_e164) => {
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose({ ...VALID_BODY, phone_e164 });
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "validation_failed", message_key: "apiRefusals.outboundDestination" },
    });
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  // The visible consent checkbox was removed; compose no longer requires a
  // consent flag and attests the contact implicitly (auto-attest), so the audit
  // trail (consent_source='attested' + the consent_attested event) still fills.
  it("creates the contact bare, then attests it WITH the consent_attested event post-gate (#48)", async () => {
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(201);

    // New contact created BARE — no consent claim before the gate passes —
    // and under the name of whoever texted them (D329).
    expect(stubs.contactInsert.calls).toHaveLength(1);
    expect(stubs.contactInsert.calls[0].body).toEqual({
      company_id: COMPANY_ID,
      phone_e164: "+16135551000",
      created_by_user_id: auth.subject,
      creation_origin: "app",
    });

    // consent_attested event attached to the new conversation.
    expect(stubs.events.calls).toHaveLength(1);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      actor_user_id: auth.subject,
      type: "consent_attested",
    });

    // The attestation columns are stamped post-gate, guarded so an inbound
    // that raced in (`inbound_sms`) is never downgraded.
    expect(stubs.contactPatch.calls).toHaveLength(1);
    expect(stubs.contactPatch.calls[0].body).toMatchObject({
      consent_source: "attested",
      consent_attested_by: auth.subject,
      consent_at: expect.any(String),
      updated_by_user_id: auth.subject,
    });
    expect(
      stubs.contactPatch.calls[0].url.searchParams.get("consent_source"),
    ).toBe("is.null");

    // Outbound-first: conversation created open, body sent verbatim (no footer).
    expect(stubs.conversationInsert.calls[0].body).toMatchObject({
      company_id: COMPANY_ID,
      contact_id: CONTACT_ID,
      phone_number_id: NUMBER_ID,
      status: "open",
    });
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_body: VALID_BODY.body,
    });
    expect(stubs.telnyx.calls).toHaveLength(1);

    const body = await response.json<{
      conversation: { id: string; status: string };
      message: { id: string };
    }>();
    expect(body.conversation.id).toBe(CONVERSATION_ID);
    expect(body.conversation.status).toBe("open");
    expect(body.message.id).toBe(MESSAGE_ID);
  });

  it("does not downgrade inbound_sms consent, but still records the event", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ consent_source: "inbound_sms" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(201);

    // Consent stands and the contact is here already, so nothing about them is written.
    expect(stubs.contactPatch.calls).toHaveLength(0);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events[0]).toMatchObject({ type: "consent_attested" });
  });
});

describe("POST /v1/conversations to a contact in the Trash", () => {
  it("is refused for a member, before anything is written", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ deleted_at: DAYTIME.toISOString() }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "forbidden", message_key: "apiRefusals.contactInTrash" },
    });
    expect(stubs.contactPatch.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("starts fresh when only the number of a contact deleted forever is left, and says who did", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({
        deleted_at: DAYTIME.toISOString(),
        purged_at: DAYTIME.toISOString(),
      }),
    });
    stubFetch(...stubs.all);
    expect((await postCompose(VALID_BODY)).status).toBe(201);
    expect(stubs.contactPatch.calls[0].body).toEqual({ deleted_at: null, updated_by_user_id: auth.subject });
  });
});

describe("POST /v1/conversations — quiet hours (§5)", () => {
  it("409s an unconfirmed compose at 23:00 destination time", async () => {
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("quiet_hours_confirmation_required");
    // Nothing was created.
    expect(stubs.contactInsert.calls).toHaveLength(0);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("proceeds with quiet_hours_confirmed=true and logs the event", async () => {
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      quiet_hours_confirmed: true,
    });
    expect(response.status).toBe(201);

    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      type: "quiet_hours_confirmed",
      payload: { destination_local_hour: 23 },
    });
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it("records that a confirmation actually happened", async () => {
    // The payload has to distinguish a confirmation from a send that was never
    // asked about — see the switched-off case below, which produces the same
    // event type.
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    await postCompose({ ...VALID_BODY, quiet_hours_confirmed: true });
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events[1]).toMatchObject({
      type: "quiet_hours_confirmed",
      payload: { confirmed: true },
    });
  });

  it("needs no confirmation during the daytime and logs no event", async () => {
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(201);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events).toHaveLength(1); // consent only
  });
});

describe("POST /v1/conversations — the quiet-hours confirmation switch (#225 ask 5)", () => {
  it("sends without a confirmation when an admin switched the step off", async () => {
    // The 24-hour emergency trade: a burst pipe at 11pm is a lawful new
    // conversation, and the prompt fires on every single one of them.
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs({ quietHoursConfirmEnabled: false });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(201);
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it("still records the send as landing inside the quiet window", async () => {
    // Switching off the PROMPT must not switch off the RECORD. The send did
    // happen at 23:00 the customer's time, and that is the fact an audit asks
    // about — with confirmed:false, because nobody was asked and a stored
    // attestation nobody gave is the one thing an audit trail must never hold.
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs({ quietHoursConfirmEnabled: false });
    stubFetch(...stubs.all);

    await postCompose(VALID_BODY);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      type: "quiet_hours_confirmed",
      payload: { destination_local_hour: 23, confirmed: false },
    });
  });

  it("keeps the confirmation when the switch is explicitly on", async () => {
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs({ quietHoursConfirmEnabled: true });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("quiet_hours_confirmation_required");
  });

  it("keeps the confirmation when the column is absent entirely", async () => {
    // A company row read before the migration lands, and the only safe
    // direction for a missing compliance flag: the prompt stays.
    vi.setSystemTime(NIGHTTIME);
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    expect((await postCompose(VALID_BODY)).status).toBe(409);
  });

  it("changes nothing during the daytime", async () => {
    // The switch governs the quiet-window prompt and must not become a
    // general-purpose send flag — a daytime send was never gated to begin with.
    const stubs = composeStubs({ quietHoursConfirmEnabled: false });
    stubFetch(...stubs.all);

    expect((await postCompose(VALID_BODY)).status).toBe(201);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events).toHaveLength(1); // consent only, no quiet-hours event
  });
});

describe("POST /v1/conversations — merge-fields (Step 0a)", () => {
  it("applies {first_name}/{business_name} server-side at send", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({
        name: "Dana Whitfield",
        consent_source: "attested",
      }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      contact_id: undefined,
      body: "Hi {first_name}, from {business_name}.",
    });
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_body: "Hi Dana, from Acme Plumbing.",
    });
  });
});

describe("POST /v1/conversations — first-message identification (#393, D4)", () => {
  it("sends bare by default — D4's reversal is still the shipped behaviour", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      contact_id: undefined,
      body: "On my way",
    });
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_body: "On my way" });
  });

  it("appends the suffix when the owner turned it on", async () => {
    const stubs = composeStubs({
      identificationEnabled: true,
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      contact_id: undefined,
      body: "On my way",
    });
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_body: "On my way - Acme Plumbing. Reply STOP to opt out",
    });
  });

  it("METERS the suffix it sends — the estimate covers the appended segments", async () => {
    // The reason the append happens before the estimate. A 150-char body is one
    // segment bare and two once the ~41-char suffix lands; billing the customer
    // for a footer the estimate never saw would be exactly the dishonest
    // metering this repo's cost rules forbid.
    const body = "x".repeat(150);
    const bare = composeStubs({
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...bare.all);
    expect(
      (await postCompose({ ...VALID_BODY, contact_id: undefined, body })).status,
    ).toBe(201);
    const bareSegments = (
      bare.gateRpc.calls[0].body as { p_segments_estimate: number }
    ).p_segments_estimate;

    const identified = composeStubs({
      identificationEnabled: true,
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...identified.all);
    expect(
      (await postCompose({ ...VALID_BODY, contact_id: undefined, body })).status,
    ).toBe(201);
    const params = identified.gateRpc.calls[0].body as {
      p_body: string;
      p_segments_estimate: number;
    };

    expect(params.p_body.length).toBeGreaterThan(body.length);
    expect(bareSegments).toBe(1);
    expect(params.p_segments_estimate).toBe(2);
  });

  it("identifies a stranger only once — an already-stamped contact stays bare", async () => {
    const stubs = composeStubs({
      identificationEnabled: true,
      existingContact: contactRow({
        consent_source: "attested",
        first_identification_sent_at: "2026-07-20T10:00:00.000Z",
      }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      contact_id: undefined,
      body: "Running late",
    });
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_body: "Running late",
    });
  });

  it("stamps the ledger after the send, so the next message stays bare", async () => {
    const stubs = composeStubs({
      identificationEnabled: true,
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    expect(
      (
        await postCompose({
          ...VALID_BODY,
          contact_id: undefined,
          body: "On my way",
        })
      ).status,
    ).toBe(201);

    const stamped = stubs.contactPatch.calls.some((call) =>
      Object.hasOwn(
        (call.body ?? {}),
        "first_identification_sent_at",
      ),
    );
    expect(stamped).toBe(true);
  });

  it("does not stamp when identification did not apply", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    expect(
      (
        await postCompose({
          ...VALID_BODY,
          contact_id: undefined,
          body: "On my way",
        })
      ).status,
    ).toBe(201);

    const stamped = stubs.contactPatch.calls.some((call) =>
      Object.hasOwn(
        (call.body ?? {}),
        "first_identification_sent_at",
      ),
    );
    expect(stamped).toBe(false);
  });
});

describe("POST /v1/conversations — conflict append + idempotency (§7)", () => {
  it("appends to the existing open conversation on the unique conflict → 200", async () => {
    const stubs = composeStubs({
      conversationConflict: true,
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(200); // appended, not created

    // Re-selected the open conversation for the triple.
    const lookup = stubs.openLookup.calls[0].url.searchParams;
    expect(lookup.get("contact_id")).toBe(`eq.${CONTACT_ID}`);
    expect(lookup.get("phone_number_id")).toBe(`eq.${NUMBER_ID}`);
    expect(lookup.get("closed_at")).toBe("is.null");

    // Gates + send still ran; attestation still recorded (§7).
    expect(stubs.gateRpc.calls).toHaveLength(1);
    expect(stubs.telnyx.calls).toHaveLength(1);
    const events = stubs.events.calls[0].body as Record<string, unknown>[];
    expect(events[0]).toMatchObject({ type: "consent_attested" });
  });

  it("replays an identical Idempotency-Key without re-running anything → 200", async () => {
    const replayed = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      telnyx_message_id: TELNYX_ID,
    });
    const stubs = composeStubs({ replay: [replayed] });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(200);

    const body = await response.json<{
      conversation: { id: string };
      message: { id: string };
    }>();
    expect(body.conversation.id).toBe(CONVERSATION_ID);
    expect(body.message.id).toBe(MESSAGE_ID);

    expect(getSendGates).not.toHaveBeenCalled();
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
    expect(stubs.events.calls).toHaveLength(0);
  });
});

describe("POST /v1/conversations — destination + gate failures", () => {
  it("422s a non-US/CA phone (Bahamas 242 — §10 layer 2)", async () => {
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      phone_e164: "+12425551234",
    });
    expect(response.status).toBe(422);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
  });

  it("blocks an opted-out destination before creating anything (403)", async () => {
    const stubs = composeStubs();
    const optedOut = stubRoute(restMatch(env, "GET", "opt_outs"), () => [
      { id: "op-1" },
    ]);
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      stubs.replayLookup.route,
      stubs.numberLookup.route,
      stubs.companyLookup.route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
      optedOut.route,
      stubs.contactLookup.route,
      stubs.contactInsert.route,
      stubs.conversationInsert.route,
      stubs.gateRpc.route,
      stubs.telnyx.route,
    );

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(403);
    await expect(errorCode(response)).resolves.toBe("recipient_opted_out");
    expect(stubs.contactInsert.calls).toHaveLength(0);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
  });

  it("a gate-rejected compose reaps the empty conversation it created (#48)", async () => {
    const stubs = composeStubs({ gateError: "rate_limited" });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(429);
    await expect(errorCode(response)).resolves.toBe("rate_limited");

    // The just-created empty conversation was deleted (scoped to the row).
    expect(stubs.conversationDelete.calls).toHaveLength(1);
    const query = stubs.conversationDelete.calls[0].url.searchParams;
    expect(query.get("id")).toBe(`eq.${CONVERSATION_ID}`);
    expect(query.get("company_id")).toBe(`eq.${COMPANY_ID}`);

    // No consent was attested: no audit event, no contact consent stamp.
    expect(stubs.events.calls).toHaveLength(0);
    expect(stubs.contactPatch.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("a gate-rejected compose that REUSED an open conversation never deletes it (#48)", async () => {
    const stubs = composeStubs({
      gateError: "usage_cap_reached",
      conversationConflict: true,
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(402);
    await expect(errorCode(response)).resolves.toBe("usage_cap_reached");

    // The open conversation predates this request — it must survive.
    expect(stubs.conversationDelete.calls).toHaveLength(0);
    expect(stubs.events.calls).toHaveLength(0);
  });

  it("a reap refused by the messages FK (concurrent append won) still surfaces the gate error (#48)", async () => {
    const stubs = composeStubs({
      gateError: "rate_limited",
      // Postgres 23503: a message landed in the row between the rejection and
      // the delete — the conversation is no longer empty and must survive.
      deleteResponse: () =>
        Response.json(
          {
            code: "23503",
            message:
              'update or delete on table "conversations" violates foreign key constraint',
            details: null,
            hint: null,
          },
          { status: 409 },
        ),
    });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(429);
    await expect(errorCode(response)).resolves.toBe("rate_limited");
    expect(stubs.conversationDelete.calls).toHaveLength(1);
  });

  it("402s when the subscription is inactive, before quiet hours or writes", async () => {
    vi.mocked(getSendGates).mockResolvedValueOnce({ aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: false,
      usApproved: true,
      caAllowed: true,
    });
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    expect(response.status).toBe(402);
    await expect(errorCode(response)).resolves.toBe("subscription_inactive");
    expect(stubs.conversationInsert.calls).toHaveLength(0);
  });
});

describe("POST /v1/conversations — MMS (§7, §8, #12)", () => {
  const PIXEL = btoa("\u00FF\u00D8\u00FF\u00E0 fake image bytes");

  it("uploads to Storage, records the attachment, sends signed media_urls", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ consent_source: "attested" }),
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      body: "photo attached",
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    expect(response.status).toBe(201);

    // MMS meters (and pre-checks) as 3 segments (§2).
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_segments_estimate: 3 });

    // Stored at mms-media/{company}/{message}/0.
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.upload.calls[0].url.pathname).toBe(
      `/storage/v1/object/mms-media/${COMPANY_ID}/${MESSAGE_ID}/0`,
    );

    // Outbound attachment rows carry source_url NULL (§6). #263: ONE batched
    // insert, so the body is an array — a partial row set is not representable.
    expect(stubs.attachmentInsert.calls).toHaveLength(1);
    expect(stubs.attachmentInsert.calls[0].body).toMatchObject([
      {
        message_id: MESSAGE_ID,
        company_id: COMPANY_ID,
        storage_path: `${COMPANY_ID}/${MESSAGE_ID}/0`,
        content_type: "image/jpeg",
        source_url: null,
      },
    ]);

    // Telnyx got a 24h signed URL.
    const telnyxBody = stubs.telnyx.calls[0].body as { media_urls: string[] };
    expect(telnyxBody.media_urls).toHaveLength(1);
    expect(telnyxBody.media_urls[0]).toContain(
      `/object/sign/mms-media/${COMPANY_ID}/${MESSAGE_ID}/0`,
    );
    expect(telnyxBody.media_urls[0]).toContain("token=test-token");
    expect(stubs.sign.calls[0].body).toMatchObject({ expiresIn: 86_400 });

    // The compose response carries the attachment summary.
    const body = await response.json<{
      message: { attachments: unknown[] };
    }>();
    expect(body.message.attachments).toHaveLength(1);
  });

  it("#97: a media compose sends even with the old add-on off (ungated)", async () => {
    const stubs = composeStubs({
      existingContact: contactRow({ consent_source: "attested" }),
      mmsEnabled: false,
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      body: "photo attached",
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    // Picture messages are ungated — the module state is irrelevant. The photo
    // uploads and sends, metered as 3 segments like any MMS.
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_segments_estimate: 3 });
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.telnyx.calls).toHaveLength(1);
    expect(
      (stubs.telnyx.calls[0].body as { media_urls?: unknown[] }).media_urls,
    ).toHaveLength(1);
  });

  it("a text-only compose is unaffected (#97)", async () => {
    const stubs = composeStubs({ mmsEnabled: false });
    stubFetch(...stubs.all);

    const response = await postCompose(VALID_BODY);
    // Text is unaffected by the mms add-on gate.
    expect(response.status).toBe(201);
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it.each([
    [
      "more than 3 items",
      {
        media: Array.from({ length: 4 }, () => ({
          content_type: "image/png",
          base64: PIXEL,
        })),
      },
    ],
    [
      "unsupported content type",
      { media: [{ content_type: "image/tiff", base64: PIXEL }] },
    ],
    [
      "invalid base64",
      { media: [{ content_type: "image/png", base64: "!!!not-base64!!!" }] },
    ],
    [
      "decoded item over 1 MB",
      {
        media: [
          {
            content_type: "image/png",
            base64: btoa("x".repeat(1024 * 1024 + 3)),
          },
        ],
      },
    ],
  ])("422 validation_failed: %s", async (_label, bodyOverrides) => {
    const stubs = composeStubs();
    stubFetch(...stubs.all);

    const response = await postCompose({ ...VALID_BODY, ...bodyOverrides });
    expect(response.status).toBe(422);
    await expect(errorCode(response)).resolves.toBe("validation_failed");
    // Rejected before any DB work or send.
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.conversationInsert.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("replays an idempotent media compose with its stored attachments → 200", async () => {
    const replayed = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      telnyx_message_id: TELNYX_ID,
    });
    const stubs = composeStubs({
      replay: [replayed],
      attachments: [
        {
          id: "att-1",
          message_id: MESSAGE_ID,
          content_type: "image/jpeg",
          size_bytes: 4,
        },
      ],
    });
    stubFetch(...stubs.all);

    const response = await postCompose({
      ...VALID_BODY,
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    expect(response.status).toBe(200);

    const body = await response.json<{
      message: { id: string; attachments: unknown[] };
    }>();
    expect(body.message.id).toBe(MESSAGE_ID);
    expect(body.message.attachments).toEqual([
      { id: "att-1", content_type: "image/jpeg", size_bytes: 4 },
    ]);

    // Pure replay — no re-run, no re-upload, no Telnyx call.
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.upload.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });
});

describe("a first text sent later", () => {
  const SEND_AT = "2026-07-03T16:00:00.000Z";

  function scheduleStub(outcome = "scheduled") {
    return stubRoute(rpcMatch(env, "api_schedule_message"), () => ({
      outcome,
      limit: 20,
      scheduled_message: { id: MESSAGE_ID, send_at: SEND_AT, media: [] },
    }));
  }

  it("opens the conversation with the text waiting in it and sends nothing", async () => {
    const stubs = composeStubs({ identificationEnabled: true });
    const schedule = scheduleStub();
    stubFetch(schedule.route, ...stubs.all);

    const response = await postCompose({ ...VALID_BODY, send_at: SEND_AT }, { idempotencyKey: "later-1" });

    expect(response.status, await response.clone().text()).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      conversation: { id: CONVERSATION_ID },
      scheduled_message: { id: MESSAGE_ID, send_at: SEND_AT },
    });
    const call = schedule.calls[0].body as { p_body: string };
    expect(call).toMatchObject({
      p_conversation_id: CONVERSATION_ID,
      p_send_at: SEND_AT,
      p_idempotency_key: "later-1",
    });
    expect(call.p_body).toContain("Acme Plumbing");
    expect(stubs.telnyx.calls).toHaveLength(0);
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.contactPatch.calls.map((patch) => patch.body)).toEqual([
      expect.objectContaining({ consent_source: "attested" }),
    ]);
  });

  it("asks about the hour it will arrive, not the hour it is written", async () => {
    const night = { ...VALID_BODY, send_at: "2026-07-03T03:00:00.000Z" };
    const stubs = composeStubs();
    const schedule = scheduleStub();
    stubFetch(schedule.route, ...stubs.all);

    const asked = await postCompose(night);
    expect(asked.status).toBe(409);
    await expect(errorCode(asked)).resolves.toBe("quiet_hours_confirmation_required");
    expect(stubs.conversationInsert.calls).toHaveLength(0);

    vi.setSystemTime(NIGHTTIME);
    expect((await postCompose({ ...VALID_BODY, send_at: SEND_AT })).status).toBe(201);
    expect((await postCompose({ ...night, quiet_hours_confirmed: true })).status).toBe(201);
  });

  it("leaves no empty conversation behind when it cannot be scheduled", async () => {
    const stubs = composeStubs();
    stubFetch(scheduleStub("company_cap").route, ...stubs.all);

    expect((await postCompose({ ...VALID_BODY, send_at: SEND_AT })).status).toBe(422);
    expect(stubs.conversationDelete.calls).toHaveLength(1);
    expect(stubs.events.calls).toHaveLength(0);
  });
});
