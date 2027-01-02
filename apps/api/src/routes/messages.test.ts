/**
 * POST /v1/messages/send + retry + GET /v1/conversations/:id/messages suite
 * (SPEC §5, §7, §8, §10): the full gate-order matrix (each gate returns its
 * §7 code, in order), idempotent send (same key twice → one Telnyx call),
 * the MMS validation matrix + storage upload flow, and the §7 retry rules.
 * Real middleware chain (JWT + company context), real
 * product code, fetch-edge stubs only.
 */
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { companyContext } from "../auth/company";
import { makeExecutionContext } from "../test/billing-support";
import { jwtAuth } from "../auth/jwt";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import type { MessageRow } from "../messaging/types";
// Resolved to the contract double (vitest alias): a vi.fn defaulting to
// all-gates-open, overridable per test.
import { getSendGates } from "../telnyx/registration";
import { messageRow, restMatch, rpcMatch, storageSignMatch, storageUploadMatch, stubRoute } from '../test/messaging-support';
import type { Stub } from '../test/messaging-support';
import { authorizeRoute, completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { notifyPromotedMessageDone } from "../tasks/notify";
import type * as TaskNotifications from "../tasks/notify";
import { messageRoutes } from "./messages";

// The alert has its own suite (tasks/notify.test.ts); here the route is only
// asked whether it raised it, and for whom.
vi.mock(import("../tasks/notify"), async (importOriginal) => ({
  ...(await importOriginal<typeof TaskNotifications>()),
  notifyPromotedMessageDone: vi.fn(async () => undefined),
}));

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
/** #475: the saved reply a send can say it came from. */
const TEMPLATE_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONTACT_ID = "eeeeeeee-0000-4000-8000-00000000000e";
const NUMBER_ID = "dddddddd-0000-4000-8000-00000000000d";
const MESSAGE_ID = "aaaaaaaa-0000-4000-8000-00000000000a";
const TELNYX_ID = "40385f64-5717-4562-b3fc-2c963f66dddd";

let auth: TestAuth;

const app = new Hono<AppEnv>();
app.use("/v1/*", jwtAuth());
app.use("/v1/*", companyContext());
app.route("/v1", messageRoutes);
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return errorResponse(c, error.code, error.message, error.reference);
  }
  return c.json(
    { error: { code: "internal_error", message: String(error) } },
    500,
  );
});

// One keypair per file: jose's remote-JWKS resolver caches the key set per
// URL for the whole worker, so re-minting keys per test would 401.
const env: Env = completeEnv();
beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function sendView(overrides: Partial<{
  phone_e164: string;
  number_status: string;
  contact_name: string | null;
  /** #274: the service address behind {address}. */
  contactAddress: string | null;
}> = {}) {
  return {
    id: CONVERSATION_ID,
    contact_id: CONTACT_ID,
    phone_number_id: NUMBER_ID,
    // #291: the number this THREAD is with, which is where a send goes. Same
    // value as the contact's primary in every one of these fixtures — the
    // point is that the send reads THIS one.
    contact_phone_e164: overrides.phone_e164 ?? "+16135551000",
    contacts: {
      id: CONTACT_ID,
      phone_e164: overrides.phone_e164 ?? "+16135551000",
      name: overrides.contact_name ?? null,
      address:
        "contactAddress" in overrides
          ? overrides.contactAddress
          : "18 Rosewood Ave",
      timezone: "America/Toronto",
    },
    phone_numbers: {
      id: NUMBER_ID,
      number_e164: "+16135550100",
      status: overrides.number_status ?? "active",
    },
    companies: {
      id: COMPANY_ID,
      name: "Acme Plumbing",
    },
  };
}

interface SendStubs {
  conversationView: Stub;
  gateRpc: Stub;
  telnyx: Stub;
  persist: Stub;
  attachmentsLookup: Stub;
  upload: Stub;
  attachmentInsert: Stub;
  attachmentCleanup: Stub;
  sign: Stub;
  companyPlan: Stub;
  optOuts: Stub;
  /** #475: the template-use ledger RPC. */
  templateUse: Stub;
  /** #274: the member read behind {my_name}. */
  memberLookup: Stub;
  /** #274: the next-visit read behind {job_day}/{job_time}. */
  taskLookup: Stub;
  all: FetchRoute[];
}

function sendStubs(options: {
  view?: ReturnType<typeof sendView>;
  gate?: (call: { body: unknown }) => unknown;
  /** #97: the (retired) mms module's enablement. The send no longer reads it;
   *  tests set false to prove picture sends are ungated regardless. */
  mmsEnabled?: boolean;
} = {}): SendStubs {
  const view = options.view ?? sendView();
  const conversationView = stubRoute(
    restMatch(env, "GET", "conversations"),
    () => [view],
  );
  const gateRpc = stubRoute(
    rpcMatch(env, "gate_outbound_send"),
    options.gate ??
      ((call) => {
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
      }),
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
  const attachmentsLookup = stubRoute(
    restMatch(env, "GET", "message_attachments"),
    () => [],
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
  // #97: the mms module list is no longer consulted on the send path; the stub
  // stays so `mmsEnabled: false` tests exercise a "module off" world and prove
  // picture sends still go through.
  const modulesLookup = stubRoute(
    restMatch(env, "GET", "company_modules"),
    () => (options.mmsEnabled === false ? [] : [{ module: "mms" }]),
  );
  const companyPlan = stubRoute(restMatch(env, "GET", "companies"), () => [
    { plan: "starter", current_period_start: "2026-07-01T00:00:00.000Z" },
  ]);
  // #106: no access rules → the member caller is unrestricted.
  const numberAccess = stubRoute(rpcMatch(env, "member_number_levels"), () => []);
  // The pre-send gates end with the opt-out check; these fixtures are opted in.
  const optOuts = stubRoute(restMatch(env, "GET", "opt_outs"), () => []);
  // #475: the template-use ledger. Stubbed for every send so the assertions
  // below can count calls rather than infer them from an absence.
  const templateUse = stubRoute(rpcMatch(env, "api_record_template_use"), () => null);
  // #274: the two reads {my_name} and {job_day}/{job_time} need. Counted, so a
  // test can assert they DID NOT happen for an ordinary message.
  const memberLookup = stubRoute(
    // `profiles`, not `company_members`: the name lives on the profile, and the
    // old fixture invented a `company_members.display_name` the database does
    // not have (#750).
    restMatch(env, "GET", "profiles"),
    () => [{ display_name: "Sam Okafor" }],
  );
  const taskLookup = stubRoute(restMatch(env, "GET", "tasks"), () => [
    { appointment_at: "2026-08-04T18:00:00.000Z" },
  ]);

  return {
    templateUse,
    memberLookup,
    taskLookup,
    conversationView,
    gateRpc,
    telnyx,
    persist,
    attachmentsLookup,
    upload,
    attachmentInsert,
    attachmentCleanup,
    sign,
    companyPlan,
    optOuts,
    all: [
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      conversationView.route,
      gateRpc.route,
      telnyx.route,
      persist.route,
      attachmentsLookup.route,
      upload.route,
      attachmentInsert.route,
      attachmentCleanup.route,
      sign.route,
      modulesLookup.route,
      companyPlan.route,
      numberAccess.route,
      optOuts.route,
      templateUse.route,
      memberLookup.route,
      taskLookup.route,
    ],
  };
}

async function postSend(
  body: unknown,
  options: { idempotencyKey?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${await auth.token()}`,
    "X-Company-Id": COMPANY_ID,
    "content-type": "application/json",
  };
  if (options.idempotencyKey !== null) {
    headers["Idempotency-Key"] = options.idempotencyKey ?? crypto.randomUUID();
  }
  return app.fetch(
    new Request("https://api.loonext.com/v1/messages/send", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    env,
  );
}

async function errorCode(response: Response): Promise<string> {
  const body = await response.json<{ error: { code: string } }>();
  return body.error.code;
}

describe("POST /v1/messages/send — gate order (§7)", () => {
  it("requires an Idempotency-Key (422)", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);
    const response = await postSend(
      { conversation_id: CONVERSATION_ID, body: "hi" },
      { idempotencyKey: null },
    );
    expect(response.status).toBe(422);
    await expect(errorCode(response)).resolves.toBe("validation_failed");
  });

  it("gate 1 — subscription_inactive (402) before any other gate", async () => {
    vi.mocked(getSendGates).mockResolvedValueOnce({ aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: false,
      usApproved: false, // also unregistered — subscription must win
      caAllowed: true,
    });
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(402);
    await expect(errorCode(response)).resolves.toBe("subscription_inactive");
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("gate 2 — non-US/CA NANP destination is 422 (pumping defense, §10)", async () => {
    // 242 = Bahamas: +1 but NOT a US/CA area code.
    const stubs = sendStubs({ view: sendView({ phone_e164: "+12425551234" }) });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "validation_failed", message_key: "apiRefusals.outboundDestination" },
    });
    expect(stubs.gateRpc.calls).toHaveLength(0);
  });

  it("gate 3 — US destination without an approved campaign is 403 registration_pending", async () => {
    vi.mocked(getSendGates).mockResolvedValueOnce({ aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: true,
      usApproved: false,
      caAllowed: true,
    });
    // 212 = New York.
    const stubs = sendStubs({ view: sendView({ phone_e164: "+12125551234" }) });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(403);
    await expect(errorCode(response)).resolves.toBe("registration_pending");
    expect(stubs.gateRpc.calls).toHaveLength(0);
  });

  it("CA destinations send while US approval is pending (per-destination gating, §4.2)", async () => {
    vi.mocked(getSendGates).mockResolvedValueOnce({ aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: true,
      usApproved: false,
      caAllowed: true,
    });
    // 613 = Ottawa, CA.
    const stubs = sendStubs({ view: sendView({ phone_e164: "+16135551000" }) });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(201);
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it.each([
    ["recipient_opted_out", 403],
    ["rate_limited", 429],
    ["usage_cap_reached", 402],
  ] as const)(
    "gates 4–6 — RPC rejection %s maps to %d",
    async (code, status) => {
      const stubs = sendStubs({ gate: () => ({ error: code }) });
      stubFetch(...stubs.all);

      const response = await postSend({
        conversation_id: CONVERSATION_ID,
        body: "hi",
      });
      expect(response.status).toBe(status);
      await expect(errorCode(response)).resolves.toBe(code);
      expect(stubs.telnyx.calls).toHaveLength(0); // rejected before Telnyx
    },
  );

  it("refuses a send to someone who texted STOP, before Telnyx (§5)", async () => {
    // The opt-out check used to live only in the RETRY route, so a FIRST send
    // to someone who had opted out was handed to the carrier, rejected 40300,
    // and landed in the thread as a failed message. That is a delivery attempt
    // we should never make. It now runs in the shared pre-send gate.
    const stubs = sendStubs();
    stubFetch(
      ...stubs.all.filter((route) => route !== stubs.optOuts.route),
      stubRoute(restMatch(env, "GET", "opt_outs"), () => [
        { id: "0abc0abc-1111-4222-8333-444444444444" },
      ]).route,
    );

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(403);
    await expect(errorCode(response)).resolves.toBe("recipient_opted_out");
    // Never reached the provider, and never wrote a message row to fail out.
    expect(stubs.telnyx.calls).toHaveLength(0);
    expect(stubs.gateRpc.calls).toHaveLength(0);
  });

  it("409s when the conversation's number is not active (#46)", async () => {
    // Released numbers keep their e164 forever and old threads still
    // reference them — status is the real gate, exactly as compose enforces.
    const stubs = sendStubs({ view: sendView({ number_status: "released" }) });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("conflict");
    expect(stubs.gateRpc.calls).toHaveLength(0);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("404s a conversation outside the company", async () => {
    const stubs = sendStubs();
    const emptyView = stubRoute(restMatch(env, "GET", "conversations"), () => []);
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      emptyView.route,
      ...stubs.all,
    );

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(404);
  });
});

describe("POST /v1/messages/send — happy path + idempotency (§7, §8)", () => {
  it("queues, calls Telnyx with from/to/text, persists the telnyx id", async () => {
    const stubs = sendStubs({
      view: sendView(),
    });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way!",
    });
    expect(response.status).toBe(201);

    // Insert-before-call happened via the RPC with the estimator's count.
    expect(stubs.gateRpc.calls).toHaveLength(1);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_conversation_id: CONVERSATION_ID,
      p_sender_user_id: auth.subject,
      p_body: "On our way!",
      p_segments_estimate: 1,
    });

    // Telnyx got the §8 shape.
    expect(stubs.telnyx.calls).toHaveLength(1);
    expect(stubs.telnyx.calls[0].body).toEqual({
      from: "+16135550100",
      to: "+16135551000",
      text: "On our way!",
    });
    expect(
      stubs.telnyx.calls[0].headers.get("authorization"),
    ).toBe(`Bearer ${env.TELNYX_API_KEY}`);

    // telnyx_message_id persisted on the row.
    expect(stubs.persist.calls[0].body).toEqual({
      telnyx_message_id: TELNYX_ID,
    });
    const body = await response.json<MessageRow & {
      attachments: unknown[];
    }>();
    expect(body.telnyx_message_id).toBe(TELNYX_ID);
    expect(body.status).toBe("queued");
    expect(body.attachments).toEqual([]);
  });

  it("puts whoever says they are on their way on today's visit, when nobody was", async () => {
    const send = async (words: string, save: () => unknown = () => ({ outcome: "ok" })) => {
      const now = Date.now();
      const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
      const stubs = sendStubs({ view: sendView() });
      const sent = stubRoute(restMatch(env, "PATCH", "messages"), () => [messageRow({
        id: MESSAGE_ID, company_id: COMPANY_ID, conversation_id: CONVERSATION_ID, telnyx_message_id: TELNYX_ID,
        body: words, created_at: at(0), sent_by_user_id: auth.subject,
      })]);
      const visits = stubRoute(restMatch(env, "GET", "task_schedule_blocks"), () => [{
        id: "block", task_id: "deck", assignee_id: null, starts_at: at(0), ends_at: at(90), locked: false, address_key: null, member: null,
      }]);
      const saved = stubRoute(rpcMatch(env, "api_planner_save"), save);
      stubFetch(sent.route, visits.route, saved.route, ...stubs.all);
      const { status } = await postSend({ conversation_id: CONVERSATION_ID, body: words });
      return { status, read: visits.calls.length, took: saved.calls.map(({ body }) => (body as { p_blocks: { assignee_id: string }[] }).p_blocks[0]?.assignee_id) };
    };
    await expect(send("On my way - about 20 minutes.")).resolves.toEqual({ status: 201, read: 1, took: [auth.subject] });
    // Any other text asks nothing, and the text went out whatever becomes of the visit.
    await expect(send("See you tomorrow.")).resolves.toEqual({ status: 201, read: 0, took: [] });
    await expect(send("On my way - about 20 minutes.", () => new Response("{}", { status: 500 }))).resolves.toMatchObject({ status: 201 });
  });

  it("#696: a number on the block list can still be texted — a block is not an opt-out", async () => {
    const stubs = sendStubs({ view: sendView() });
    const blockList = stubRoute(restMatch(env, "GET", "blocked_senders"), () => [
      { id: "b-1", phone_e164: "+16135551000" },
    ]);
    stubFetch(...stubs.all, blockList.route);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "Sorry, wrong number blocked by mistake - are you still coming Friday?",
    });

    expect(response.status).toBe(201);
    expect(stubs.telnyx.calls).toHaveLength(1);
    expect(stubs.telnyx.calls[0].body).toMatchObject({ to: "+16135551000" });
    expect(blockList.calls).toHaveLength(0);
  });

  it("same Idempotency-Key twice → one Telnyx call, second response 200", async () => {
    const key = crypto.randomUUID();
    let calls = 0;
    const stubs = sendStubs({
      view: sendView(),
      gate: (call) => {
        calls += 1;
        const params = call.body as { p_body: string };
        return {
          message: messageRow({
            id: MESSAGE_ID,
            company_id: COMPANY_ID,
            conversation_id: CONVERSATION_ID,
            body: params.p_body,
            ...(calls > 1 ? { telnyx_message_id: TELNYX_ID } : {}),
          }),
          existing: calls > 1,
        };
      },
    });
    stubFetch(...stubs.all);

    const first = await postSend(
      { conversation_id: CONVERSATION_ID, body: "hi" },
      { idempotencyKey: key },
    );
    const second = await postSend(
      { conversation_id: CONVERSATION_ID, body: "hi" },
      { idempotencyKey: key },
    );
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(stubs.telnyx.calls).toHaveLength(1); // exactly one send
  });

  it("a key reused against a different conversation is 409 conflict", async () => {
    const stubs = sendStubs({
      gate: () => ({
        message: messageRow({
          conversation_id: "f0f0f0f0-0000-4000-8000-0000000000f0",
        }),
        existing: true,
      }),
    });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(409);
    expect(stubs.telnyx.calls).toHaveLength(0);
  });

  it("surfaces a Telnyx API failure on the row: status failed + detail (§8)", async () => {
    const stubs = sendStubs({
      view: sendView(),
    });
    const failingTelnyx = stubRoute(
      (url, request) =>
        request.method === "POST" &&
        url.href === "https://api.telnyx.com/v2/messages",
      () =>
        Response.json(
          { errors: [{ code: "40310", detail: "Unreachable destination" }] },
          { status: 400 },
        ),
    );
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      stubs.conversationView.route,
      stubs.gateRpc.route,
      failingTelnyx.route,
      stubs.persist.route,
      stubs.attachmentsLookup.route,
      stubs.optOuts.route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
    );

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "hi",
    });
    expect(response.status).toBe(201);
    expect(stubs.persist.calls[0].body).toMatchObject({
      status: "failed",
      error_code: "40310",
      error_detail: "Unreachable destination",
    });
    const body = await response.json<MessageRow>();
    expect(body.status).toBe("failed");
    expect(body.error_code).toBe("40310");
  });
});

describe("POST /v1/messages/send — no identification footer", () => {
  // The enforced first-message identification/opt-out auto-append
  // ("— {Business}. Reply STOP to opt out") was removed: the platform no
  // longer decorates any outbound. Inbound STOP handling (gate_outbound_send /
  // recipient_opted_out) is separate and unaffected — see the gate-order suite.
  it("sends the body verbatim — never appends a business/STOP line", async () => {
    const stubs = sendStubs(); // brand-new contact — nothing to decorate
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way!",
    });
    expect(response.status).toBe(201);

    // The exact body reaches the gate and Telnyx — no footer, no contact stamp.
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_body: "On our way!" });
    expect(stubs.telnyx.calls[0].body).toMatchObject({ text: "On our way!" });
  });
});

describe("POST /v1/messages/send — merge-fields (Step 0a)", () => {
  it("substitutes {first_name}/{business_name} server-side at send time", async () => {
    const stubs = sendStubs({
      view: sendView({ contact_name: "Dana Whitfield" }),
    });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "Hi {first_name}, thanks for choosing {business_name}!",
    });
    expect(response.status).toBe(201);
    const expected = "Hi Dana, thanks for choosing Acme Plumbing!";
    // The MERGED text is what the gate stores and what Telnyx sends.
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_body: expected });
    expect(stubs.telnyx.calls[0].body).toMatchObject({ text: expected });
  });

  it("drops an unknown/empty token cleanly (no literal braces on the wire)", async () => {
    // No contact name → {first_name} degrades gracefully.
    const stubs = sendStubs({ view: sendView({ contact_name: null }) });
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "Hi {first_name}, on our way.",
    });
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_body: "Hi, on our way.",
    });
  });
});

describe("POST /v1/messages/send — MMS (§7, §8)", () => {
  // Real JPEG magic (FF D8 FF): decodeOutboundMedia sniffs the decoded bytes
  // and 422s a byte/declaration mismatch, so fixtures must carry the magic of
  // the type they declare.
  const PIXEL = btoa("\u00FF\u00D8\u00FF\u00E0 fake image bytes");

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
    ["empty body and no media", { body: "   " }],
  ])("422 validation_failed: %s", async (_label, bodyOverrides) => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "",
      ...bodyOverrides,
    });
    expect(response.status).toBe(422);
    await expect(errorCode(response)).resolves.toBe("validation_failed");
    expect(stubs.gateRpc.calls).toHaveLength(0);
  });

  it("uploads to Storage, records attachments, and sends signed media_urls", async () => {
    const stubs = sendStubs({
      view: sendView(),
    });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "photo attached",
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    expect(response.status).toBe(201);

    // MMS pre-checks as 3 segments (§2).
    expect(stubs.gateRpc.calls[0].body).toMatchObject({
      p_segments_estimate: 3,
    });

    // Stored at mms-media/{company}/{message}/{n}.
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.upload.calls[0].url.pathname).toBe(
      `/storage/v1/object/mms-media/${COMPANY_ID}/${MESSAGE_ID}/0`,
    );

    // Attachment rows: outbound rows carry source_url NULL (§6). #263: ONE
    // batched insert, so the body is an array — a partial row set is no longer
    // representable, which is what stopped a retry re-sending 2 of 3 photos.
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

    const body = await response.json<{ attachments: unknown[] }>();
    expect(body.attachments).toHaveLength(1);
  });

  it("a media-upload failure fails the queued row out instead of leaving it stuck (#20)", async () => {
    const stubs = sendStubs();
    const failingUpload = stubRoute(storageUploadMatch(env), () =>
      Response.json({ message: "storage down" }, { status: 500 }),
    );
    // failingUpload listed first so it wins over the base's happy upload stub.
    stubFetch(failingUpload.route, ...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "photo attached",
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    // The request still surfaces the failure...
    expect(response.status).toBe(500);
    // ...but the gate-inserted row was failed out as retryable — never left
    // 'queued' forever (undeliverable + unretryable + counting against the cap).
    // #263: two PATCHes now — media_count is recorded BEFORE the upload so a
    // retry can tell this was meant to carry a photo, then the fail-out. The
    // order matters: the count has to survive the failure to be worth anything.
    expect(stubs.persist.calls).toHaveLength(2);
    expect(stubs.persist.calls[0].body).toMatchObject({ media_count: 1 });
    expect(stubs.persist.calls[1].body).toMatchObject({
      status: "failed",
      error_code: "send_interrupted",
    });
    expect(stubs.telnyx.calls).toHaveLength(0);
    // ...and the unwind removed the row it may have written, rows before
    // objects, so no row survives pointing at a deleted object.
    expect(stubs.attachmentCleanup.calls).toHaveLength(1);
  });

  it("#97: a media send goes out even with the old add-on off (ungated)", async () => {
    const stubs = sendStubs({ mmsEnabled: false });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "photo attached",
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    // Picture messages are ungated — the module state is irrelevant; the photo
    // uploads and sends, metered as 3 segments like any MMS.
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_segments_estimate: 3 });
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it("#97: a media-only send (no body) goes out ungated", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      media: [{ content_type: "image/jpeg", base64: PIXEL }],
    });
    // Photo-only is a valid send and no longer capped — it uploads and sends,
    // metered as 3 segments.
    expect(response.status).toBe(201);
    expect(stubs.gateRpc.calls[0].body).toMatchObject({ p_segments_estimate: 3 });
    expect(stubs.upload.calls).toHaveLength(1);
    expect(stubs.telnyx.calls).toHaveLength(1);
  });

  it("a text-only send is unaffected (#97)", async () => {
    const stubs = sendStubs({ mmsEnabled: false });
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "just text, no picture",
    });
    // Text is unaffected by the mms add-on gate.
    expect(response.status).toBe(201);
  });
});

describe("POST /v1/messages/:id/retry (§7)", () => {
  function retryStubs(
    row: Partial<MessageRow>,
    options: {
      mmsEnabled?: boolean;
      withAttachment?: boolean;
      view?: ReturnType<typeof sendView>;
      /** claim_message_retry outcome — defaults to the successful requeue. */
      claim?: (call: { body: unknown }) => unknown;
    } = {},
  ) {
    const message = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      ...row,
    });
    const lookup = stubRoute(
      restMatch(
        env,
        "GET",
        "messages",
        (url) => url.searchParams.get("id") === `eq.${MESSAGE_ID}`,
      ),
      () => [message],
    );
    const base = sendStubs({
      view: options.view ?? sendView(),
      mmsEnabled: options.mmsEnabled,
    });
    const optOuts = stubRoute(restMatch(env, "GET", "opt_outs"), () => []);
    // #19/#20/#47: the atomic claim RPC — the requeue arbiter. The default
    // respond mirrors its success shape: the SAME row back to queued with
    // the error columns cleared.
    const claim = stubRoute(
      rpcMatch(env, "claim_message_retry"),
      options.claim ??
        (() => ({
          message: {
            ...message,
            status: "queued",
            error_code: null,
            error_detail: null,
          },
        })),
    );
    // A stored-media retry: message_attachments returns one row (wins over the
    // base's empty attachments stub because it's listed first).
    const attachments = options.withAttachment
      ? stubRoute(restMatch(env, "GET", "message_attachments"), () => [
          {
            id: "att-retry-1",
            content_type: "image/jpeg",
            size_bytes: 4,
            storage_path: `${COMPANY_ID}/${MESSAGE_ID}/0`,
          },
        ])
      : null;
    const reminded = stubRoute((url, request) =>
      request.method === "PATCH" && ["/rest/v1/quotes", "/rest/v1/payment_requests"].includes(url.pathname)
    );
    return {
      base,
      lookup,
      optOuts,
      claim,
      reminded,
      all: [
        ...(attachments ? [attachments.route] : []),
        lookup.route,
        reminded.route,
        optOuts.route,
        claim.route,
        ...base.all,
      ],
    };
  }

  async function postRetry(): Promise<Response> {
    return app.fetch(
      new Request(
        `https://api.loonext.com/v1/messages/${MESSAGE_ID}/retry`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${await auth.token()}`,
            "X-Company-Id": COMPANY_ID,
          },
        },
      ),
      env,
    );
  }

  // #263: the defect the customer actually experienced. A retry rebuilt its
  // media set from whatever message_attachments rows survived, dispatched them,
  // and returned 200 — so a send whose third photo never persisted went out as a
  // two-photo message with a clean-looking thread, and nothing anywhere said a
  // photo had been dropped. `media_count` is the send's own record of what it was
  // created with, so the retry can compare and refuse.

  it("refuses a retry that would drop attachments, and never reaches the carrier", async () => {
    const stubs = retryStubs(
      {
        status: "failed",
        telnyx_message_id: null,
        error_code: "send_interrupted",
        media_count: 3, // three photos were attached...
      },
      { withAttachment: true }, // ...and exactly one row survives
    );
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    const body = await response.json<{ error: { message: string } }>();
    expect(body.error.message).toContain("1 of 3");
    // The refusal must come BEFORE the claim: a requeued row with no send is
    // the stuck state #20 exists to prevent.
    expect(stubs.claim.calls).toHaveLength(0);
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it("refuses with re-attach wording when every attachment is gone", async () => {
    // The common shape: the all-or-nothing unwind removed the whole set, so the
    // retry would have silently become a text-only send. The API never keeps the
    // original bytes, so the only honest answer is to say so.
    const stubs = retryStubs({
      status: "failed",
      telnyx_message_id: null,
      error_code: "send_interrupted",
      media_count: 2,
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    const body = await response.json<{ error: { message: string } }>();
    expect(body.error.message).toMatch(/photos.*weren't saved/i);
    expect(body.error.message).toMatch(/re-attach/i);
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it("retries normally when every attachment is still there", async () => {
    // The gate must not block a healthy media retry — one attached, one stored.
    const stubs = retryStubs(
      {
        status: "failed",
        telnyx_message_id: null,
        error_code: "send_interrupted",
        media_count: 1,
      },
      { withAttachment: true },
    );
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(200);
    const telnyxBody = stubs.base.telnyx.calls[0].body as { media_urls: string[] };
    expect(telnyxBody.media_urls).toHaveLength(1);
  });

  it("leaves text-only retries alone (null media_count skips the check)", async () => {
    // Null is every text message AND every row written before the column, so no
    // historical message may become un-retryable.
    const stubs = retryStubs({
      status: "failed",
      telnyx_message_id: null,
      error_code: "send_interrupted",
      media_count: null,
    });
    stubFetch(...stubs.all);

    expect((await postRetry()).status).toBe(200);
    expect(stubs.base.telnyx.calls).toHaveLength(1);
  });

  it("does not refuse when MORE rows exist than the count", async () => {
    // Only a SHORTFALL is a dropped attachment. A surplus cannot come from the
    // send path, and refusing on it would make a message permanently
    // un-retryable for no benefit to anybody.
    const stubs = retryStubs(
      {
        status: "failed",
        telnyx_message_id: null,
        error_code: "send_interrupted",
        media_count: 0,
      },
      { withAttachment: true },
    );
    stubFetch(...stubs.all);

    expect((await postRetry()).status).toBe(200);
  });

  it("retries an API-failure row: atomic claim → new Telnyx call → persist", async () => {
    const stubs = retryStubs({
      status: "failed",
      telnyx_message_id: null,
      error_detail: "network error",
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(200);

    // Requeued via the ATOMIC claim RPC (#19) with the shared #20 stuck
    // threshold — never a bare status UPDATE.
    expect(stubs.claim.calls).toHaveLength(1);
    expect(stubs.claim.calls[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_message_id: MESSAGE_ID,
      p_stuck_after_seconds: 15 * 60,
    });
    expect(stubs.base.telnyx.calls).toHaveLength(1);
    const persisted = stubs.base.persist.calls.find(
      (call) =>
        (call.body as Record<string, unknown>).telnyx_message_id === TELNYX_ID,
    );
    expect(persisted).toBeDefined();
    // A reminder that left after all counts from now.
    expect(stubs.reminded.calls.map((call) => [call.url.pathname, call.url.searchParams.get("reminder_message_id"), call.body])).toEqual(
      ["quotes", "payment_requests"].map((table) => [
        `/rest/v1/${table}`,
        `eq.${MESSAGE_ID}`,
        expect.objectContaining({ reminder_message_id: MESSAGE_ID, reminded_at: expect.any(String) }),
      ]),
    );
  });

  it("retries a stuck queued row past the safety window (#20)", async () => {
    // updated_at is the messageRow default (2026-07-01) — far older than the
    // 15-minute stuck threshold, so the crash-orphaned row is retryable.
    const stubs = retryStubs({
      status: "queued",
      telnyx_message_id: null,
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(200);
    expect(stubs.claim.calls).toHaveLength(1);
    expect(stubs.base.telnyx.calls).toHaveLength(1);
  });

  it("#722: a delivered message is outside the machine's retry action and is refused", async () => {
    const stubs = retryStubs({ status: "delivered", telnyx_message_id: null });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    expect(stubs.claim.calls).toHaveLength(0);
  });

  it("409s a fresh queued row — an in-flight send is never double-dispatched", async () => {
    const stubs = retryStubs({
      status: "queued",
      telnyx_message_id: null,
      updated_at: new Date().toISOString(),
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("conflict");
    expect(stubs.claim.calls).toHaveLength(0);
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it("a concurrent duplicate retry loses the atomic claim: 409, no Telnyx call (#19)", async () => {
    const stubs = retryStubs(
      { status: "failed", telnyx_message_id: null },
      { claim: () => ({ error: "conflict" }) },
    );
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("conflict");
    // The loser never reaches Telnyx — exactly one send, ever.
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it.each([
    ["rate_limited", 429],
    ["usage_cap_reached", 402],
  ] as const)(
    "re-runs the SQL rate/cap gates on retry: %s maps to %d (#47)",
    async (code, status) => {
      const stubs = retryStubs(
        { status: "failed", telnyx_message_id: null },
        { claim: () => ({ error: code }) },
      );
      stubFetch(...stubs.all);

      const response = await postRetry();
      expect(response.status).toBe(status);
      await expect(errorCode(response)).resolves.toBe(code);
      expect(stubs.base.telnyx.calls).toHaveLength(0);
    },
  );

  it("409s when the conversation's number is no longer active (#46)", async () => {
    const stubs = retryStubs(
      { status: "failed", telnyx_message_id: null },
      { view: sendView({ number_status: "released" }) },
    );
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("conflict");
    expect(stubs.claim.calls).toHaveLength(0);
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it("#97: a picture retry goes through even with the old add-on off", async () => {
    const stubs = retryStubs(
      { status: "failed", telnyx_message_id: null, error_detail: "boom" },
      { withAttachment: true, mmsEnabled: false },
    );
    stubFetch(...stubs.all);

    const response = await postRetry();
    // Ungated — the stored photo re-sends: the atomic claim + Telnyx both run.
    expect(response.status).toBe(200);
    expect(stubs.claim.calls).toHaveLength(1);
    expect(stubs.base.telnyx.calls).toHaveLength(1);
  });

  describe("a text with a private link that the carrier gave up on", () => {
    const NEW_ID = "00000000-0000-4000-8000-0000000000f7";
    const LINK_ID = "00000000-0000-4000-8000-0000000000f8";
    const failed: Partial<MessageRow> = {
      status: "failed",
      telnyx_message_id: "gone-already",
      error_reason: "content_blocked",
      error_code: "40002",
      body: `Your quote: ${env.APP_ORIGIN}/q/[private link]`,
      public_link_ids: [LINK_ID],
    };

    function resendStubs(row: Partial<MessageRow>, existing = false) {
      const stubs = retryStubs(row);
      const remint = stubRoute(rpcMatch(env, "api_remint_outbound_link"), () => true);
      const gate = stubRoute(rpcMatch(env, "api_gate_public_link_send"), () => ({
        message: messageRow({ id: NEW_ID, company_id: COMPANY_ID, conversation_id: CONVERSATION_ID }),
        existing,
      }));
      const quotes = stubRoute(restMatch(env, "PATCH", "quotes"), () => [{ id: "quote-1" }]);
      const requests = stubRoute(restMatch(env, "PATCH", "payment_requests"), () => []);
      stubFetch(remint.route, gate.route, quotes.route, requests.route, ...stubs.all);
      return { ...stubs, remint, gate, quotes, requests };
    }

    it("goes out as a new text with a link that works, and the quote follows it", async () => {
      const stubs = resendStubs(failed);
      const response = await postRetry();
      expect(response.status).toBe(200);
      expect(stubs.claim.calls).toHaveLength(0);
      expect(stubs.gate.calls[0].body).toMatchObject({
        p_body: failed.body,
        // Two presses are one new text.
        p_idempotency_key: MESSAGE_ID,
      });
      expect((stubs.base.telnyx.calls[0].body as { text: string }).text).toMatch(/\/q\/[A-Za-z0-9_-]{40,64}$/);
      for (const moved of [stubs.quotes, stubs.requests]) {
        const [carried, reminded] = moved.calls;
        expect(carried.url.searchParams.get("message_id")).toBe(`eq.${MESSAGE_ID}`);
        expect(carried.body).toMatchObject({ message_id: NEW_ID });
        expect(reminded.url.searchParams.get("reminder_message_id")).toBe(`eq.${MESSAGE_ID}`);
        expect(reminded.body).toMatchObject({ reminder_message_id: NEW_ID, reminded_at: expect.any(String) });
      }
    });

    it("isn't texted a second time by a second press", async () => {
      const stubs = resendStubs(failed, true);
      expect((await postRetry()).status).toBe(200);
      expect(stubs.base.telnyx.calls).toHaveLength(0);
    });

    it("stays refused for somebody who asked for no more texts", async () => {
      const stubs = resendStubs({ ...failed, error_reason: "opt_out" });
      expect((await postRetry()).status).toBe(409);
      expect(stubs.gate.calls).toHaveLength(0);
    });
  });

  it("409s a failed row that already has a carrier id (40300-style)", async () => {
    const stubs = retryStubs({
      status: "failed",
      telnyx_message_id: TELNYX_ID,
      error_code: "40300",
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
    await expect(errorCode(response)).resolves.toBe("conflict");
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });

  it("409s a delivered row (nothing to retry)", async () => {
    const stubs = retryStubs({
      status: "delivered",
      telnyx_message_id: TELNYX_ID,
    });
    stubFetch(...stubs.all);

    const response = await postRetry();
    expect(response.status).toBe(409);
  });

  it("403s when the recipient opted out since the failure", async () => {
    const stubs = retryStubs({ status: "failed", telnyx_message_id: null });
    const optedOut = stubRoute(restMatch(env, "GET", "opt_outs"), () => [
      { id: "op-1" },
    ]);
    stubFetch(stubs.lookup.route, optedOut.route, ...stubs.base.all);

    const response = await postRetry();
    expect(response.status).toBe(403);
    await expect(errorCode(response)).resolves.toBe("recipient_opted_out");
    expect(stubs.base.telnyx.calls).toHaveLength(0);
  });
});

describe("PATCH /v1/messages/:id — done state (D14)", () => {
  const DONE_AT = "2026-07-02T14:14:00.000Z";

  function doneStubs(row: Partial<MessageRow>, options: { found?: boolean } = {}) {
    const message = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      ...row,
    });
    const lookup = stubRoute(
      restMatch(
        env,
        "GET",
        "messages",
        (url) => url.searchParams.get("id") === `eq.${MESSAGE_ID}`,
      ),
      () => (options.found === false ? [] : [message]),
    );
    // D14/D22: the done flip AND its audit event are ONE atomic transaction via
    // the set_message_done security-definer RPC (never a separate PATCH +
    // conversation_events INSERT). The stub mirrors the RPC's real semantics:
    // company-scoped not_found, idempotent no-op ('unchanged', no write, no
    // event), and a real transition ('updated', flip + one audit row in the
    // same txn — modelled here as a single call).
    const rpc = stubRoute(rpcMatch(env, "set_message_done"), (call) => {
      const args = call.body as {
        p_company_id: string;
        p_message_id: string;
        p_done: boolean;
        p_actor_user_id: string;
      };
      if (options.found === false || args.p_company_id !== COMPANY_ID) {
        return { outcome: "not_found", message: null };
      }
      const alreadyDone = message.done_at !== null;
      if (args.p_done === alreadyDone) {
        return { outcome: "unchanged", message };
      }
      const flipped = args.p_done
        ? {
            ...message,
            done_at: DONE_AT,
            done_by_user_id: args.p_actor_user_id,
          }
        : { ...message, done_at: null, done_by_user_id: null };
      return { outcome: "updated", message: flipped };
    });
    const attachmentsLookup = stubRoute(
      restMatch(env, "GET", "message_attachments"),
      () => [],
    );
    return {
      lookup,
      rpc,
      attachmentsLookup,
      all: [
        jwksRoute(auth),
        authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
        lookup.route,
        rpc.route,
        attachmentsLookup.route,
        // #106: no access rules → the member caller is unrestricted.
        stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
        // #313/#526: marking a message done queues the rating ask on
        // `waitUntil`, and it starts by asking which job this message became.
        // Answered ("none") rather than left unstubbed, because the work is
        // real and these are the tests that trigger it — see patchDone.
        stubRoute(restMatch(env, "GET", "tasks"), () => []).route,
      ],
    };
  }

  /**
   * #526: the execution context is passed AND drained, and both halves matter.
   *
   * Marking a message done queues the #313 rating ask on `waitUntil`. Without a
   * context to hand it to, `executionCtxOf(c)?.waitUntil(work)` drops the
   * reference — but the work is already running, so it outlives the test,
   * lands on whatever `stubFetch` the NEXT test has installed, and is counted
   * there. That is not hypothetical: it is why "reads the next visit ONLY when
   * the text asks when we are coming" saw two task lookups, and why "reads the
   * member ONLY when the text signs off with {my_name}" saw one where it
   * expects none — twice in ten full runs of apps/api, on tests that have
   * nothing to do with marking anything done.
   *
   * Draining is what a Worker does with `waitUntil` for real, so this is the
   * harness catching up with production rather than a workaround.
   */
  async function patchDone(body: unknown): Promise<Response> {
    const { ctx, drain } = makeExecutionContext();
    const response = await app.fetch(
      new Request(`https://api.loonext.com/v1/messages/${MESSAGE_ID}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${await auth.token()}`,
          "X-Company-Id": COMPANY_ID,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      env,
      ctx,
    );
    await drain();
    return response;
  }

  it("marks done: flips done_at + done_by_user_id via the atomic RPC", async () => {
    const stubs = doneStubs({ done_at: null, done_by_user_id: null });
    stubFetch(...stubs.all);

    const response = await patchDone({ done: true });
    expect(response.status).toBe(200);

    // Company-scoped everywhere (§10) — the pre-RPC lookup AND the RPC args.
    expect(stubs.lookup.calls[0].url.searchParams.get("company_id")).toBe(
      `eq.${COMPANY_ID}`,
    );
    // The flip + audit happen in ONE set_message_done transaction (D22 §5.1) —
    // never a separate PATCH + conversation_events round-trip.
    expect(stubs.rpc.calls).toHaveLength(1);
    expect(stubs.rpc.calls[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_message_id: MESSAGE_ID,
      p_done: true,
      p_actor_user_id: auth.subject,
    });

    const body = await response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      id: MESSAGE_ID,
      done_at: expect.any(String),
      done_by_user_id: auth.subject,
      attachments: [],
    });
    expect(body).not.toHaveProperty("body_tsv");
  });

  it("emits task completion for a promoted note without starting a rating ask", async () => {
    const stubs = doneStubs({ direction: "note", done_at: null });
    const task = stubRoute(restMatch(env, "GET", "tasks"), () => [
      {
        id: "5e3f1a2b-7c4d-4e6f-8a9b-0c1d2e3f4a5b",
        title: "Order the part",
        due_at: null,
        conversation_id: CONVERSATION_ID,
        reminders_off: true,
        companies: { locale: null, name: "Ace Plumbing", timezone: "America/Toronto" },
      },
    ]);
    const endpoints = stubRoute(restMatch(env, "GET", "webhook_endpoints"), () => [
      { id: "aed2c911-06bc-4a44-a94d-3283c7c2441a" },
    ]);
    const deliveries = stubRoute(restMatch(env, "POST", "webhook_deliveries"));
    const reminderRules = stubRoute(restMatch(env, "GET", "appointment_reminder_rules"), () => []);
    const settings = stubRoute(restMatch(env, "GET", "companies"), () => []);
    const reminderSync = stubRoute(rpcMatch(env, "api_sync_task_reminders"), () => ({ outcome: "synced" }));
    stubFetch(
      task.route, endpoints.route, deliveries.route, reminderRules.route,
      settings.route, reminderSync.route, ...stubs.all,
    );

    const response = await patchDone({ done: true });

    expect(response.status).toBe(200);
    expect(deliveries.calls[0].body).toMatchObject([{ event_type: "task.completed" }]);
    expect(reminderSync.calls[0].body).toMatchObject({ p_reminders: [] });
    expect(task.calls.some((call) =>
      call.url.searchParams.get("select")?.includes("assigned_user_id"),
    )).toBe(false);
  });

  it("tells the followers of the job a done text belongs to, on a tick and an untick (#689 D)", async () => {
    const alerts = vi.mocked(notifyPromotedMessageDone);
    alerts.mockClear();

    stubFetch(...doneStubs({ done_at: null, done_by_user_id: null }).all);
    await patchDone({ done: true });
    stubFetch(...doneStubs({ done_at: DONE_AT, done_by_user_id: auth.subject }).all);
    await patchDone({ done: false });
    // A second tick on an already-done text is the RPC's `unchanged`.
    stubFetch(...doneStubs({ done_at: DONE_AT, done_by_user_id: auth.subject }).all);
    await patchDone({ done: true });

    expect(alerts.mock.calls.map((call) => call[1])).toEqual([
      { companyId: COMPANY_ID, messageId: MESSAGE_ID, actorUserId: auth.subject, done: true },
      { companyId: COMPANY_ID, messageId: MESSAGE_ID, actorUserId: auth.subject, done: false },
    ]);
  });

  it("clears done: nulls both columns via the atomic RPC", async () => {
    const stubs = doneStubs({
      done_at: DONE_AT,
      done_by_user_id: auth.subject,
    });
    stubFetch(...stubs.all);

    const response = await patchDone({ done: false });
    expect(response.status).toBe(200);
    expect(stubs.rpc.calls[0].body).toMatchObject({
      p_done: false,
      p_message_id: MESSAGE_ID,
    });
    await expect(response.json()).resolves.toMatchObject({
      done_at: null,
      done_by_user_id: null,
    });
  });

  it("is idempotent: re-marking done returns the row unchanged (RPC no-op)", async () => {
    const stubs = doneStubs({
      done_at: DONE_AT,
      done_by_user_id: auth.subject,
    });
    stubFetch(...stubs.all);

    const response = await patchDone({ done: true });
    expect(response.status).toBe(200);
    // The route delegates idempotency to the RPC: a redundant mark-done returns
    // 'unchanged' — no flip, no audit event (the RPC writes nothing).
    expect(stubs.rpc.calls).toHaveLength(1);
    await expect(response.json()).resolves.toMatchObject({
      done_at: DONE_AT,
      done_by_user_id: auth.subject,
    });
  });

  it("is idempotent for not-done too: clearing a clear row is a no-op", async () => {
    const stubs = doneStubs({ done_at: null, done_by_user_id: null });
    stubFetch(...stubs.all);

    const response = await patchDone({ done: false });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      done_at: null,
      done_by_user_id: null,
    });
  });

  it("404s a message outside the caller's company (tenant isolation, §10)", async () => {
    const stubs = doneStubs({}, { found: false });
    stubFetch(...stubs.all);

    const response = await patchDone({ done: true });
    expect(response.status).toBe(404);
    await expect(errorCode(response)).resolves.toBe("not_found");
    // The pre-RPC company-scoped lookup 404s before any write RPC.
    expect(stubs.rpc.calls).toHaveLength(0);
  });

  it("422s a body without a boolean done", async () => {
    const stubs = doneStubs({});
    stubFetch(...stubs.all);
    for (const body of [{}, { done: "yes" }, { done: 1 }]) {
      const response = await patchDone(body);
      expect(response.status, JSON.stringify(body)).toBe(422);
    }
    expect(stubs.rpc.calls).toHaveLength(0);
  });

  it("works on notes and inbound rows alike (D14: any message is the task)", async () => {
    for (const row of [
      { direction: "note", status: null } as const,
      { direction: "inbound", status: "received" } as const,
    ]) {
      const stubs = doneStubs({ ...row, done_at: null, done_by_user_id: null });
      stubFetch(...stubs.all);
      const response = await patchDone({ done: true });
      expect(response.status, row.direction).toBe(200);
      expect(stubs.rpc.calls).toHaveLength(1);
      vi.unstubAllGlobals();
    }
  });
});

async function patchMessage(body: unknown): Promise<Response> {
  return app.fetch(
    new Request(`https://api.loonext.com/v1/messages/${MESSAGE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${await auth.token()}`,
        "X-Company-Id": COMPANY_ID,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

describe("PATCH /v1/messages/:id with new words for a note", () => {
  function noteStubs(row: Partial<MessageRow>, files: unknown[] = []) {
    const note = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      direction: "note",
      sent_by_user_id: auth.subject,
      ...row,
    });
    const update = stubRoute(restMatch(env, "PATCH", "messages"), (call) => [
      { ...note, ...(call.body as Partial<MessageRow>) },
    ]);
    const references = stubRoute(rpcMatch(env, "api_sync_references"), () => null);
    return {
      update,
      references,
      all: [
        jwksRoute(auth),
        authorizeRoute(env, { id: "11111111-0000-4000-8000-000000000011", role: "member" }),
        stubRoute(restMatch(env, "GET", "messages"), () => [note]).route,
        stubRoute(restMatch(env, "GET", "attachments"), () => files).route,
        update.route,
        references.route,
        stubRoute(restMatch(env, "GET", "number_access_rules"), () => []).route,
        stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
      ],
    };
  }

  it("saves what its author wrote, says when, and reads it for tasks again", async () => {
    const stubs = noteStubs({ body: "Gate code 1234" });
    stubFetch(...stubs.all);
    const response = await patchMessage({ body: " Gate code 4321, see #T-14 " });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ body: "Gate code 4321, see #T-14", attachments: [] });
    expect(stubs.update.calls[0].body).toMatchObject({
      body: "Gate code 4321, see #T-14",
      edited_at: expect.any(String),
    });
    expect(stubs.references.calls[0].body).toMatchObject({ p_source_kind: "note", p_source_id: MESSAGE_ID });
  });

  it.each([
    ["somebody else's note", { sent_by_user_id: "99999999-0000-4000-8000-000000000099" }],
    ["a text to the customer", { direction: "outbound" as const, status: "sent" as const }],
  ])("refuses %s", async (_what, row) => {
    const stubs = noteStubs(row);
    stubFetch(...stubs.all);
    const response = await patchMessage({ body: "Something else" });
    expect(response.status).toBe(403);
    expect(stubs.update.calls).toHaveLength(0);
  });

  it("can lose its words only when it has a file", async () => {
    stubFetch(...noteStubs({}).all);
    expect((await patchMessage({ body: "" })).status).toBe(422);
    const file = { id: MESSAGE_ID, owner_id: MESSAGE_ID, file_name: "a.jpg", content_type: "image/jpeg", size_bytes: 9 };
    stubFetch(...noteStubs({}, [file]).all);
    expect((await patchMessage({ body: "" })).status).toBe(200);
  });
});

describe("PATCH /v1/messages/:id — pin state (#3)", () => {
  const PINNED_AT = "2026-07-04T09:00:00.000Z";

  function pinStubs(row: Partial<MessageRow>, options: { found?: boolean } = {}) {
    const message = messageRow({
      id: MESSAGE_ID,
      company_id: COMPANY_ID,
      conversation_id: CONVERSATION_ID,
      ...row,
    });
    const lookup = stubRoute(
      restMatch(
        env,
        "GET",
        "messages",
        (url) => url.searchParams.get("id") === `eq.${MESSAGE_ID}`,
      ),
      () => (options.found === false ? [] : [message]),
    );
    // #3: the pin flip routes through the set_message_pinned security-definer
    // RPC (company-scoped, idempotent no-op, NO audit event — a pin is
    // organizational, not an audited transition like done). The stub mirrors
    // its real outcomes: not_found / unchanged / updated.
    const rpc = stubRoute(rpcMatch(env, "set_message_pinned"), (call) => {
      const args = call.body as {
        p_company_id: string;
        p_message_id: string;
        p_pinned: boolean;
        p_actor_user_id: string;
      };
      if (options.found === false || args.p_company_id !== COMPANY_ID) {
        return { outcome: "not_found", message: null };
      }
      const alreadyPinned = message.pinned_at !== null;
      if (args.p_pinned === alreadyPinned) {
        return { outcome: "unchanged", message };
      }
      const flipped = args.p_pinned
        ? {
            ...message,
            pinned_at: PINNED_AT,
            pinned_by_user_id: args.p_actor_user_id,
          }
        : { ...message, pinned_at: null, pinned_by_user_id: null };
      return { outcome: "updated", message: flipped };
    });
    const attachmentsLookup = stubRoute(
      restMatch(env, "GET", "message_attachments"),
      () => [],
    );
    return {
      lookup,
      rpc,
      attachmentsLookup,
      all: [
        jwksRoute(auth),
        authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
        lookup.route,
        rpc.route,
        attachmentsLookup.route,
        // #106: no access rules → the member caller is unrestricted.
        stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
      ],
    };
  }

  it("pins: stamps pinned_at + pinned_by_user_id via the atomic RPC", async () => {
    const stubs = pinStubs({ pinned_at: null, pinned_by_user_id: null });
    stubFetch(...stubs.all);

    const response = await patchMessage({ pinned: true });
    expect(response.status).toBe(200);
    // Company-scoped everywhere (§10) — the pre-RPC lookup AND the RPC args.
    expect(stubs.lookup.calls[0].url.searchParams.get("company_id")).toBe(
      `eq.${COMPANY_ID}`,
    );
    expect(stubs.rpc.calls).toHaveLength(1);
    expect(stubs.rpc.calls[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_message_id: MESSAGE_ID,
      p_pinned: true,
      p_actor_user_id: auth.subject,
    });

    const body = await response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      id: MESSAGE_ID,
      pinned_at: expect.any(String),
      pinned_by_user_id: auth.subject,
      attachments: [],
    });
    expect(body).not.toHaveProperty("body_tsv");
  });

  it("answers with who else got the text by name, as the lists do", async () => {
    const stubs = pinStubs({ direction: "inbound", also_to: ["+14155550101"] });
    stubFetch(
      ...stubs.all,
      stubRoute(restMatch(env, "GET", "contacts"), () => [{ id: "c9", name: "Dana Sample", phone_e164: "+14155550101" }]).route,
      stubRoute(restMatch(env, "GET", "contact_phones"), () => []).route,
      stubRoute(restMatch(env, "GET", "phone_numbers"), () => []).route,
    );
    const response = await patchMessage({ pinned: true });
    await expect(response.json()).resolves.toMatchObject({
      also_to: [{ phone_e164: "+14155550101", contact_id: "c9", name: "Dana Sample" }],
    });
  });

  it("unpins: nulls both columns via the atomic RPC", async () => {
    const stubs = pinStubs({
      pinned_at: PINNED_AT,
      pinned_by_user_id: auth.subject,
    });
    stubFetch(...stubs.all);

    const response = await patchMessage({ pinned: false });
    expect(response.status).toBe(200);
    expect(stubs.rpc.calls[0].body).toMatchObject({
      p_pinned: false,
      p_message_id: MESSAGE_ID,
    });
    await expect(response.json()).resolves.toMatchObject({
      pinned_at: null,
      pinned_by_user_id: null,
    });
  });

  it("is idempotent: re-pinning returns the row unchanged (RPC no-op)", async () => {
    const stubs = pinStubs({
      pinned_at: PINNED_AT,
      pinned_by_user_id: auth.subject,
    });
    stubFetch(...stubs.all);

    const response = await patchMessage({ pinned: true });
    expect(response.status).toBe(200);
    expect(stubs.rpc.calls).toHaveLength(1);
    await expect(response.json()).resolves.toMatchObject({ pinned_at: PINNED_AT });
  });

  it("404s a message outside the caller's company (tenant isolation, §10)", async () => {
    const stubs = pinStubs({}, { found: false });
    stubFetch(...stubs.all);

    const response = await patchMessage({ pinned: true });
    expect(response.status).toBe(404);
    await expect(errorCode(response)).resolves.toBe("not_found");
    expect(stubs.rpc.calls).toHaveLength(0);
  });

  it("422s a body that sets neither or both facets, or a non-boolean", async () => {
    const stubs = pinStubs({});
    stubFetch(...stubs.all);
    for (const body of [
      {},
      { pinned: "yes" },
      { pinned: 1 },
      { done: true, pinned: true },
    ]) {
      const response = await patchMessage(body);
      expect(response.status, JSON.stringify(body)).toBe(422);
    }
    expect(stubs.rpc.calls).toHaveLength(0);
  });

  it("pins notes and inbound rows alike (any message can be pinned)", async () => {
    for (const row of [
      { direction: "note", status: null } as const,
      { direction: "inbound", status: "received" } as const,
    ]) {
      const stubs = pinStubs({
        ...row,
        pinned_at: null,
        pinned_by_user_id: null,
      });
      stubFetch(...stubs.all);
      const response = await patchMessage({ pinned: true });
      expect(response.status, row.direction).toBe(200);
      expect(stubs.rpc.calls).toHaveLength(1);
      vi.unstubAllGlobals();
    }
  });
});

describe("GET /v1/conversations/:id/messages (§7)", () => {
  it("pages newest-first with attachments summarized", async () => {
    const conversationCheck = stubRoute(
      restMatch(env, "GET", "conversations"),
      () => [{ id: CONVERSATION_ID }],
    );
    const rows = [3, 2, 1].map((n) => ({
      id: `00000000-0000-4000-8000-00000000000${n}`,
      conversation_id: CONVERSATION_ID,
      direction: "inbound",
      body: `m${n}`,
      status: "received",
      created_at: `2026-07-01T0${n}:00:00.000Z`,
      message_attachments:
        n === 3
          ? [{ id: "at-1", content_type: "image/jpeg", size_bytes: 4 }]
          : [],
    }));
    const list = stubRoute(restMatch(env, "GET", "messages"), () => rows);
    // T5.1: the list annotates has_task from a batch tasks lookup. Promote the
    // newest message (m3) so the response flags exactly it.
    const tasks = stubRoute(restMatch(env, "GET", "tasks"), () => [
      {
        id: "cccccccc-0000-4000-8000-000000000003",
        title: "Follow up on the quote",
        message_id: "00000000-0000-4000-8000-000000000003",
      },
    ]);
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      conversationCheck.route,
      list.route,
      tasks.route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
    );

    const response = await app.fetch(
      new Request(
        `https://api.loonext.com/v1/conversations/${CONVERSATION_ID}/messages?limit=2`,
        {
          headers: {
            Authorization: `Bearer ${await auth.token()}`,
            "X-Company-Id": COMPANY_ID,
          },
        },
      ),
      env,
    );
    expect(response.status).toBe(200);

    // (created_at, id) DESC keyset, limit+1 probe.
    const query = list.calls[0].url.searchParams;
    expect(query.get("order")).toBe("created_at.desc,id.desc");
    expect(query.get("limit")).toBe("3");
    // D14: every message payload carries the done fields.
    expect(query.get("select")).toContain("done_at");
    expect(query.get("select")).toContain("done_by_user_id");

    const body = await response.json<{
      data: {
        id: string;
        attachments: unknown[];
        has_task: boolean;
        promoted_task: { id: string; title: string } | null;
      }[];
      next_cursor: string | null;
    }>();
    expect(body.data).toHaveLength(2);
    expect(body.data[0].attachments).toEqual([
      { id: "at-1", content_type: "image/jpeg", size_bytes: 4 },
    ]);
    // T5.1: the promoted newest message is flagged with its task; the other is not.
    expect(body.data[0].has_task).toBe(true);
    expect(body.data[0].promoted_task).toEqual({
      id: "cccccccc-0000-4000-8000-000000000003",
      title: "Follow up on the quote",
    });
    expect(body.data[1].has_task).toBe(false);
    expect(body.data[1].promoted_task).toBeNull();
    // The tasks lookup was company-scoped, live-only, and keyed to the page ids.
    const taskQuery = tasks.calls[0].url.searchParams;
    expect(taskQuery.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(taskQuery.get("deleted_at")).toBe("is.null");
    expect(body.next_cursor).not.toBeNull();
  });

  it("lists each note's files on the note, and leaves out files still uploading", async () => {
    const noteId = "00000000-0000-4000-8000-000000000002";
    const files = stubRoute(restMatch(env, "GET", "attachments"), () => [
      { id: "f1", owner_id: noteId, file_name: "gauge.jpg", content_type: "image/jpeg", size_bytes: 9 },
      { id: "f2", owner_id: noteId, file_name: "spec", content_type: null, size_bytes: 3, quarantined_at: "2026-07-01T03:00:00.000Z" },
    ]);
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      stubRoute(restMatch(env, "GET", "conversations"), () => [{ id: CONVERSATION_ID }]).route,
      stubRoute(restMatch(env, "GET", "messages"), () => [
        { id: noteId, direction: "note", created_at: "2026-07-01T02:00:00.000Z", message_attachments: [] },
        { id: MESSAGE_ID, direction: "inbound", created_at: "2026-07-01T01:00:00.000Z", message_attachments: [] },
      ]).route,
      stubRoute(restMatch(env, "GET", "tasks"), () => []).route,
      files.route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
    );

    const response = await app.fetch(
      new Request(`https://api.loonext.com/v1/conversations/${CONVERSATION_ID}/messages`, {
        headers: {
          Authorization: `Bearer ${await auth.token()}`,
          "X-Company-Id": COMPANY_ID,
        },
      }),
      env,
    );
    expect(response.status).toBe(200);

    const { data } = await response.json<{ data: { attachments: unknown[] }[] }>();
    expect(data.map((message) => message.attachments)).toEqual([
      [
        { id: "f1", file_name: "gauge.jpg", content_type: "image/jpeg", size_bytes: 9 },
        {
          id: "f2",
          file_name: "spec",
          content_type: "application/octet-stream",
          size_bytes: 3,
          quarantined_at: "2026-07-01T03:00:00.000Z",
        },
      ],
      [],
    ]);
    const query = files.calls[0].url.searchParams;
    expect(query.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(query.get("owner_type")).toBe("eq.note");
    expect(query.get("owner_id")).toBe(`in.(${noteId})`);
    expect(query.get("deleted_at")).toBe("is.null");
    // D349: a reported file is listed as on hold, never left out.
    expect(query.get("quarantined_at")).toBeNull();
    expect(query.get("or")).toMatch(/^\(content_sha256\.not\.is\.null,created_at\.lt\./);
  });

  it("404s an unknown conversation before listing", async () => {
    const conversationCheck = stubRoute(
      restMatch(env, "GET", "conversations"),
      () => [],
    );
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      conversationCheck.route,
    );

    const response = await app.fetch(
      new Request(
        `https://api.loonext.com/v1/conversations/${CONVERSATION_ID}/messages`,
        {
          headers: {
            Authorization: `Bearer ${await auth.token()}`,
            "X-Company-Id": COMPANY_ID,
          },
        },
      ),
      env,
    );
    expect(response.status).toBe(404);
  });
});

/** #718: anchored loading. Message n sits at 2026-07-01T<n>:00 so ids order with time. */
describe("GET /v1/conversations/:id/messages?only=notes", () => {
  async function list(query: string) {
    const messages = stubRoute(restMatch(env, "GET", "messages"), () => []);
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, { id: "11111111-0000-4000-8000-000000000011", role: "member" }),
      stubRoute(restMatch(env, "GET", "conversations"), () => [{ id: CONVERSATION_ID }]).route,
      messages.route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
    );
    const response = await app.fetch(
      new Request(`https://api.loonext.com/v1/conversations/${CONVERSATION_ID}/messages${query}`, {
        headers: { Authorization: `Bearer ${await auth.token()}`, "X-Company-Id": COMPANY_ID },
      }),
      env,
    );
    return { response, messages };
  }

  it("reads the crew's notes alone", async () => {
    const { response, messages } = await list("?only=notes");
    expect(response.status).toBe(200);
    expect(messages.calls[0].url.searchParams.get("direction")).toBe("eq.note");
  });

  it("reads everything without it, and refuses another word", async () => {
    const { messages } = await list("");
    expect(messages.calls[0].url.searchParams.get("direction")).toBeNull();
    expect((await list("?only=calls")).response.status).toBe(422);
  });
});

describe("GET /v1/conversations/:id/messages — anchored (#718)", () => {
  const mid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const row = (n: number) => ({
    id: mid(n),
    conversation_id: CONVERSATION_ID,
    direction: "inbound",
    body: `m${n}`,
    status: "received",
    created_at: `2026-07-01T${String(n).padStart(2, "0")}:00:00.000Z`,
    message_attachments: [],
  });
  const cursorTs = (cursor: string | null): { ts: string; id: string } =>
    JSON.parse(
      atob(
        (cursor ?? "").replaceAll("-", "+").replaceAll("_", "/"),
      ),
    );

  interface Window {
    ids: string[];
    next_cursor: string | null;
    newer_cursor: string | null;
    anchor_id: string | null;
    anchor_missing?: boolean;
  }

  /** The 20 messages of the thread; serves the stubs like PostgREST would. */
  async function get(query: string, anchorExists = true) {
    const all = Array.from({ length: 20 }, (_, i) => row(i + 1));
    const listCalls: URL[] = [];
    const messages = stubRoute(restMatch(env, "GET", "messages"), (call) => {
      const q = call.url.searchParams;
      listCalls.push(call.url);
      const idEq = q.get("id");
      if (idEq?.startsWith("eq.")) {
        return anchorExists ? all.filter((r) => r.id === idEq.slice(3)) : [];
      }
      const limit = Number(q.get("limit"));
      const or = q.get("or") ?? "";
      const asc = q.get("order") === "created_at.asc,id.asc";
      const pivot = /created_at.(?:lt|gt).([^,]+)/.exec(or)?.[1];
      let pool = asc ? [...all] : [...all].toReversed();
      if (pivot) {
        pool = pool.filter((r) =>
          or.includes("created_at.gt.")
            ? r.created_at > pivot
            : r.created_at < pivot,
        );
      }
      return pool.slice(0, limit);
    });
    stubFetch(
      jwksRoute(auth),
      authorizeRoute(env, {
        id: "11111111-0000-4000-8000-000000000011",
        role: "member",
      }),
      stubRoute(restMatch(env, "GET", "conversations"), () => [
        { id: CONVERSATION_ID },
      ]).route,
      stubRoute(restMatch(env, "GET", "tasks"), () => []).route,
      stubRoute(rpcMatch(env, "member_number_levels"), () => []).route,
      messages.route,
    );
    const response = await app.fetch(
      new Request(
        `https://api.loonext.com/v1/conversations/${CONVERSATION_ID}/messages?${query}`,
        {
          headers: {
            Authorization: `Bearer ${await auth.token()}`,
            "X-Company-Id": COMPANY_ID,
          },
        },
      ),
      env,
    );
    const json = await response.json<{
      data?: { id: string }[];
      next_cursor?: string | null;
      newer_cursor?: string | null;
      anchor_id?: string | null;
      anchor_missing?: boolean;
    }>();
    return {
      status: response.status,
      listCalls,
      body: {
        ids: (json.data ?? []).map((m) => m.id),
        next_cursor: json.next_cursor ?? null,
        newer_cursor: json.newer_cursor ?? null,
        anchor_id: json.anchor_id ?? null,
        anchor_missing: json.anchor_missing,
      } as Window,
    };
  }

  it("returns half older, half newer and the anchor, newest-first, with both cursors", async () => {
    const { status, body, listCalls } = await get(
      `around=${mid(10)}&limit=5`,
    );
    expect(status).toBe(200);
    expect(body.ids).toEqual([12, 11, 10, 9, 8].map(mid));
    expect(body.anchor_id).toBe(mid(10));
    expect(cursorTs(body.next_cursor).id).toBe(mid(8));
    expect(cursorTs(body.newer_cursor).id).toBe(mid(12));
    // Nothing outside the window is asked for: anchor + two bounded probes.
    expect(listCalls).toHaveLength(3);
    const limits = listCalls
      .map((u) => u.searchParams.get("limit"))
      .filter((l) => l !== "1")
      .toSorted((a, b) => String(a) < String(b) ? -1 : Number(String(a) > String(b)));
    expect(limits).toEqual(["3", "3"]);
  });

  it("an anchor at the newest end has no newer cursor", async () => {
    const { body } = await get(`around=${mid(20)}&limit=5`);
    expect(body.ids).toEqual([20, 19, 18].map(mid));
    expect(body.newer_cursor).toBeNull();
    expect(body.next_cursor).not.toBeNull();
  });

  it("an anchor at the oldest end has no older cursor", async () => {
    const { body } = await get(`around=${mid(1)}&limit=5`);
    expect(body.ids).toEqual([3, 2, 1].map(mid));
    expect(body.next_cursor).toBeNull();
    expect(body.newer_cursor).not.toBeNull();
  });

  it("a missing anchor falls back to the newest page and says so", async () => {
    const { status, body } = await get(
      `around=${mid(10)}&limit=3`,
      false,
    );
    expect(status).toBe(200);
    expect(body.anchor_missing).toBe(true);
    expect(body.anchor_id).toBeNull();
    expect(body.ids).toEqual([20, 19, 18].map(mid));
    expect(body.newer_cursor).toBeNull();
    expect(body.next_cursor).not.toBeNull();
  });

  it("scopes the anchor lookup to this company and conversation", async () => {
    const { listCalls } = await get(`around=${mid(10)}&limit=3`);
    const q = listCalls[0].searchParams;
    expect(q.get("id")).toBe(`eq.${mid(10)}`);
    expect(q.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(q.get("conversation_id")).toBe(`eq.${CONVERSATION_ID}`);
    expect(q.get("deleted_at")).toBe("is.null");
  });

  it("422s a malformed anchor id", async () => {
    const { status } = await get("around=not-a-uuid");
    expect(status).toBe(422);
  });

  it("422s direction=newer without a cursor and an unknown direction", async () => {
    expect((await get("direction=newer")).status).toBe(422);
    expect((await get("direction=sideways")).status).toBe(422);
  });

  it("direction=newer pages toward the newest, newest-first, with its own cursor", async () => {
    const first = await get(`around=${mid(5)}&limit=3`);
    expect(first.body.ids).toEqual([6, 5, 4].map(mid));
    const next = await get(
      `cursor=${first.body.newer_cursor}&direction=newer&limit=3`,
    );
    expect(next.status).toBe(200);
    expect(next.body.ids).toEqual([9, 8, 7].map(mid));
    expect(cursorTs(next.body.newer_cursor).id).toBe(mid(9));
    expect(cursorTs(next.body.next_cursor).id).toBe(mid(7));
    expect(next.listCalls).toHaveLength(1);
    expect(next.listCalls[0].searchParams.get("limit")).toBe("4");

    const last = await get(
      `cursor=${next.body.newer_cursor}&direction=newer&limit=50`,
    );
    expect(last.body.ids).toEqual(
      [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10].map(mid),
    );
    expect(last.body.newer_cursor).toBeNull();
  });
});

describe("POST /v1/messages/send — #475 which saved reply produced this", () => {
  it("records the use when the send names a template", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way!",
      template_id: TEMPLATE_ID,
    });
    expect(response.status).toBe(201);
    expect(stubs.templateUse.calls[0].body).toMatchObject({
      p_template_id: TEMPLATE_ID,
      p_edited: false,
    });
  });

  it("carries whether the words were changed before sending", async () => {
    // The more valuable half of the signal: a template edited every single
    // time is a defect report nobody filed.
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way, about 25 minutes",
      template_id: TEMPLATE_ID,
      template_edited: true,
    });
    expect(stubs.templateUse.calls[0].body).toMatchObject({ p_edited: true });
  });

  it("writes nothing for an ordinary typed message", async () => {
    // The common path, and it must cost nothing: no template, no ledger row,
    // no round trip.
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({ conversation_id: CONVERSATION_ID, body: "typed by hand" });
    expect(stubs.templateUse.calls).toHaveLength(0);
  });

  it("reports a failed usage write and still returns 201 for the sent text", async () => {
    const stubs = sendStubs();
    stubFetch(
      ...stubs.all.filter((route) => route !== stubs.templateUse.route),
      stubRoute(rpcMatch(env, "api_record_template_use"), () =>
        Response.json({ message: "ledger down" }, { status: 500 }),
      ).route,
    );

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await postSend({
        conversation_id: CONVERSATION_ID,
        body: "On our way!",
        template_id: TEMPLATE_ID,
      });
      expect(response.status).toBe(201);
      expect(stubs.telnyx.calls).toHaveLength(1);
      expect(log).toHaveBeenCalledWith(
        "outbound-template-use-record:",
        expect.stringContaining("ledger down"),
        expect.stringContaining(TEMPLATE_ID),
      );
    } finally {
      log.mockRestore();
    }
  });

  it("records only after the carrier accepted it", async () => {
    // A use recorded for a message that never went would inflate the count of
    // a template that is failing, which is exactly backwards.
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way!",
      template_id: TEMPLATE_ID,
    });
    expect(stubs.telnyx.calls).toHaveLength(1);
    expect(stubs.templateUse.calls).toHaveLength(1);
  });
});

describe("POST /v1/messages/send — #274 the tokens that do real work", () => {
  it("resolves the address and the reply-to number from what is already loaded", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On my way to {address}. Reply here or call {our_number}.",
    });

    // The substituted text is what reaches the gate, the meter and the carrier.
    const sent = stubs.telnyx.calls[0].body as { text: string };
    expect(sent.text).toContain("18 Rosewood Ave");
    // The fixture number, through the ONE shared formatter both the
    // preview and the wire use.
    expect(sent.text).toContain("(613) 555-0100");
    expect(sent.text).not.toContain("{");
  });

  it("costs nothing extra for a message with no tokens", async () => {
    // The whole design of resolveSendMergeFields. Three of the new tokens need
    // a read, and the overwhelming majority of sends carry no tokens at all —
    // paying for them on every send would tax the common path for a minority
    // feature.
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({ conversation_id: CONVERSATION_ID, body: "On our way!" });
    expect(stubs.memberLookup.calls).toHaveLength(0);
    expect(stubs.taskLookup.calls).toHaveLength(0);
  });

  it("reads the member ONLY when the text signs off with {my_name}", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way - {my_name}",
    });
    expect(stubs.memberLookup.calls).toHaveLength(1);
    // Still no visit lookup: that token was not asked for.
    expect(stubs.taskLookup.calls).toHaveLength(0);
    expect((stubs.telnyx.calls[0].body as { text: string }).text).toBe(
      "On our way - Sam",
    );
  });

  it("reads the next visit ONLY when the text asks when we are coming", async () => {
    const stubs = sendStubs();
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "Confirming {job_day} at {job_time}",
    });
    expect(stubs.taskLookup.calls).toHaveLength(2);
    const filters = stubs.taskLookup.calls.map((call) => call.url.searchParams);
    for (const query of filters) {
      expect(query.get("deleted_at")).toBe("is.null");
      expect(query.get("task_done_at")).toBe("is.null");
    }
    expect(filters.some((query) => query.get("task_appointment_at")?.startsWith("gte."))).toBe(true);
    expect(filters.some((query) => query.get("task_appointment_on")?.startsWith("gte."))).toBe(true);
    const sent = (stubs.telnyx.calls[0].body as { text: string }).text;
    expect(sent).not.toContain("{");
    expect(sent.startsWith("Confirming ")).toBe(true);
  });

  it("sends the message even when a token lookup fails", async () => {
    // A merge field that cannot be resolved drops cleanly by design, so a
    // failed read must cost a token and never a send.
    const stubs = sendStubs();
    // A 500 from PostgREST rather than a thrown stub: that is what the failure
    // actually looks like from the Worker's side, and it is the path `unwrap`
    // turns into the error resolveSendMergeFields swallows.
    stubFetch(
      ...stubs.all.filter((route) => route !== stubs.memberLookup.route),
      stubRoute(
        restMatch(env, "GET", "profiles"),
        () => new Response("members down", { status: 500 }),
      ).route,
    );

    const response = await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On our way - {my_name}",
    });
    expect(response.status).toBe(201);
    // The token dropped, and the punctuation closed up behind it.
    expect((stubs.telnyx.calls[0].body as { text: string }).text).toBe(
      "On our way -",
    );
  });

  it("drops a token whose value the workspace simply does not have", async () => {
    // A contact with no address on file. The customer must never see a literal
    // brace, and the sentence has to still read.
    const stubs = sendStubs({ view: sendView({ contactAddress: null }) });
    stubFetch(...stubs.all);

    await postSend({
      conversation_id: CONVERSATION_ID,
      body: "On my way to {address}.",
    });
    expect((stubs.telnyx.calls[0].body as { text: string }).text).toBe(
      "On my way to.",
    );
  });
});
