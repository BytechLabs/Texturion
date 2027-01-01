/**
 * #691: deleting messages, conversations, calls and voicemails, and the Trash.
 *
 * What is pinned here:
 *   - `records.delete` gates every route; a member and a read-only observer get 403
 *     and nothing is moved. A member's own note is the one exception.
 *   - the number deny-list (#106) rides every RPC, so a hidden number's items 404.
 *   - "Delete forever" removes the storage objects BEFORE it erases rows, and a
 *     failed removal leaves the rows alone for the next run.
 *   - a legal hold refuses the erasure.
 *   - an audit row and a webhook are written, and neither carries content.
 */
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
import { ATTACHMENT_SIGNED_URL_TTL_SECONDS } from "./core/attachments";
import { trashRoutes } from "./trash";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const MESSAGE_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const CONV_ID = "bbbbbbbb-1111-4222-8333-444444444444";
const CALL_ID = "cccccccc-1111-4222-8333-444444444444";
const FILE_ID = "ffffffff-1111-4222-8333-444444444444";
const HIDDEN_NUMBER = "eeeeeeee-1111-4222-8333-444444444444";

let auth: TestAuth;
const app = buildTestApp(trashRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type Rpc = Record<string, unknown>;

function world(
  role: string,
  rpc: Record<string, (args: Rpc) => unknown> = {},
  options: { removeFails?: boolean; onRemove?: (path: string) => void } = {},
) {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, role),
  );
  for (const [name, respond] of Object.entries(rpc)) {
    sb.on("POST", `/rest/v1/rpc/${name}`, (req) => respond(req.body as Rpc));
  }
  sb.on("POST", "/rest/v1/audit_log", () => new Response(null, { status: 201 }));
  sb.on("DELETE", /^\/storage\/v1\/object\//, (req) => {
    options.onRemove?.(req.path);
    return options.removeFails
      ? Response.json({ message: "boom" }, { status: 500 })
      : [];
  });
  return sb;
}

async function call(
  sb: ReturnType<typeof world>,
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
  session: Parameters<TestAuth["token"]>[0] = {},
) {
  stubFetch(jwksRoute(auth), sb.route);
  return apiRequest(app, env, await auth.token(session), `/v1${path}`, {
    method,
    companyId: COMPANY_ID,
    ...(body === undefined ? {} : { body }),
  });
}

const ROUTES: [string, "GET" | "POST" | "DELETE", string, unknown?][] = [
  ["delete a message", "DELETE", `/messages/${MESSAGE_ID}`],
  ["delete a conversation", "DELETE", `/conversations/${CONV_ID}`],
  ["bulk delete", "POST", "/conversations/delete", { ids: [CONV_ID] }],
  ["delete a call", "DELETE", `/calls/${CALL_ID}`],
  ["delete a voicemail", "DELETE", `/calls/${CALL_ID}/voicemail`],
  ["preview a linked job", "GET", `/trash/source-tasks/message/${MESSAGE_ID}`],
  ["list the trash", "GET", "/trash"],
  ["see a deleted photo", "GET", `/trash/file/${FILE_ID}/url`],
  ["restore", "POST", "/trash/restore", { kind: "message", id: MESSAGE_ID }],
  ["delete forever", "DELETE", `/trash/message/${MESSAGE_ID}`],
];

describe("#691 records.delete gates every route", () => {
  it.each(["member", "read_only", "bookkeeper"])(
    "refuses a %s on all of them and moves nothing",
    async (role) => {
      for (const [label, method, path, body] of ROUTES) {
        const sb = world(role);
        // Not a note of theirs.
        sb.on("GET", "/rest/v1/messages", () => []);
        const res = await call(sb, method, path, body);
        expect(res.status, `${role}: ${label}`).toBe(403);
        const rpcs = sb.calls.filter(
          (c) =>
            c.path.startsWith("/rest/v1/rpc/") &&
            !c.path.endsWith("api_authorize_request") &&
            !c.path.endsWith("member_number_levels"),
        );
        expect(rpcs, `${role}: ${label} reached the database`).toHaveLength(0);
      }
    },
  );

  it.each(["admin", "owner"])("lets an %s through", async (role) => {
    const sb = world(role, {
      api_trash_message: () => ({ outcome: "trashed", conversation_id: CONV_ID, direction: "outbound" }),
    });
    const res = await call(sb, "DELETE", `/messages/${MESSAGE_ID}`);
    expect(res.status).toBe(200);
  });
});

describe("a code before deleting for good, or a lot at once", () => {
  const forever = `/trash/message/${MESSAGE_ID}`;
  const demand = async (res: Response) =>
    (await res.json<{ error: { code: string; prove?: string } }>()).error;

  it("erases nothing until this sign-in has given its code", async () => {
    const asked: Rpc[] = [];
    const sb = world("owner", {
      api_sign_in_proved: (args) => {
        asked.push(args);
        return false;
      },
    });
    const res = await call(sb, "DELETE", forever);
    expect(res.status).toBe(403);
    await expect(demand(res)).resolves.toMatchObject({
      code: "confirmation_code_required",
      prove: "delete_records",
    });
    expect(asked).toEqual([expect.objectContaining({ p_session_id: auth.sessionId })]);
    expect(sb.find("POST", /purge|trash/)).toHaveLength(0);
  });

  it("asks somebody with an authenticator for that, and never settles for the email", async () => {
    const erased = vi.fn(() => []);
    const rpc = {
      user_has_verified_mfa: () => true,
      api_sign_in_proved: () => true,
      api_purge_trash_item: erased,
    };
    const old = await call(world("owner", rpc), "DELETE", forever, undefined, {
      aal: "aal2", factorProvedSecondsAgo: 11 * 60,
    });
    await expect(demand(old)).resolves.toMatchObject({
      code: "mfa_reprove_required",
      prove: "delete_records",
    });
    expect(erased).not.toHaveBeenCalled();
  });

  it("also wants the email from an authenticator added during this sign-in", async () => {
    const sb = world("owner", {
      user_has_verified_mfa: () => true,
      second_factor_timing: () => "during",
      api_sign_in_proved: () => false,
    });
    const res = await call(sb, "DELETE", forever, undefined, {
      aal: "aal2", factorProvedSecondsAgo: 5,
    });
    await expect(demand(res)).resolves.toMatchObject({ code: "confirmation_code_required" });
  });

  it("counts what goes to the Trash, and asks once it is a lot", async () => {
    const counted: Rpc[] = [];
    const moved = vi.fn(() => ({ trashed: [CONV_ID], calls: 0 }));
    let proved = false;
    const rpc = {
      api_count_deletes: (args: Rpc) => {
        counted.push(args);
        return args.p_proved;
      },
      api_sign_in_proved: () => proved,
      api_trash_conversations: moved,
    };
    const ids = [CONV_ID, MESSAGE_ID, CONV_ID];

    const refused = await call(world("admin", rpc), "POST", "/conversations/delete", { ids });
    await expect(demand(refused)).resolves.toMatchObject({ prove: "delete_records" });
    expect(moved).not.toHaveBeenCalled();
    // The same one twice is one.
    expect(counted).toEqual([
      expect.objectContaining({ p_count: 2, p_hour_limit: 50, p_day_limit: 150, p_proved: false }),
    ]);

    proved = true;
    await call(world("admin", rpc), "POST", "/conversations/delete", { ids });
    expect(moved).toHaveBeenCalledOnce();
    expect(counted.at(-1)).toMatchObject({ p_count: 2, p_proved: true });
  });

  it("counts the tasks that go along with a call or a message", async () => {
    const counted: unknown[] = [];
    const linked_tasks = [{ id: CONV_ID, title: "Quote" }, { id: MESSAGE_ID, title: "Visit" }];
    const sb = world("admin", {
      api_count_deletes: (args: Rpc) => {
        counted.push(args.p_count);
        return true;
      },
      api_trash_message: () => ({ outcome: "trashed", linked_tasks }),
    });
    await call(sb, "DELETE", `/messages/${MESSAGE_ID}`);
    expect(counted).toEqual([1]);
    await call(sb, "DELETE", `/messages/${MESSAGE_ID}?include_tasks=true`);
    expect(counted).toEqual([1, 1, 2]);
  });
});

describe("somebody's own note", () => {
  it("is theirs to delete and to put back, but its task stays", async () => {
    const asked: Rpc[] = [];
    const sb = world("member", {
      api_trash_message: (args) => {
        asked.push(args);
        return { outcome: "trashed", conversation_id: CONV_ID, direction: "note" };
      },
      api_restore_trash: () => ({ outcome: "restored" }),
    });
    const wanted: Record<string, string>[] = [];
    sb.on("GET", "/rest/v1/messages", (req) => {
      wanted.push(Object.fromEntries(req.url.searchParams));
      return [{ id: MESSAGE_ID }];
    });
    const gone = await call(sb, "DELETE", `/messages/${MESSAGE_ID}?include_tasks=true`);
    expect(gone.status).toBe(200);
    expect(asked[0]).toMatchObject({ p_include_tasks: false });
    const back = await call(sb, "POST", "/trash/restore", { kind: "message", id: MESSAGE_ID });
    expect(back.status).toBe(200);

    const theirs = { direction: "eq.note", sent_by_user_id: expect.stringMatching(/^eq\./) };
    expect(wanted[0]).toMatchObject({ ...theirs, deleted_at: "is.null" });
    // Somebody else's delete stays deleted.
    expect(wanted[1]).toMatchObject({ ...theirs, deleted_by_user_id: wanted[1].sent_by_user_id });
  });
});

describe("#691 delete", () => {
  it("trashes a message, audits it without content and tells subscribers by id", async () => {
    const sb = world("admin", {
      api_trash_message: () => ({
        outcome: "trashed",
        conversation_id: CONV_ID,
        direction: "outbound",
      }),
    });
    sb.on("GET", "/rest/v1/webhook_endpoints", () => [{ id: "e1" }]);
    sb.on("POST", "/rest/v1/webhook_deliveries", () => new Response(null, { status: 201 }));
    const res = await call(sb, "DELETE", `/messages/${MESSAGE_ID}`);
    expect(res.status).toBe(200);

    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_trash_message");
    expect(rpc.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_user_id: auth.subject,
      p_message_id: MESSAGE_ID,
      p_include_tasks: false,
    });

    const audit = sb.find("POST", "/rest/v1/audit_log")[0]?.body as Record<string, unknown>;
    expect(audit).toMatchObject({
      action: "record.deleted",
      target_type: "message",
      target_id: MESSAGE_ID,
      company_id: COMPANY_ID,
    });
    expect(JSON.stringify(audit)).not.toMatch(/"body"/);
  });

  it("is a 404 when the database finds nothing to trash", async () => {
    const sb = world("admin", { api_trash_message: () => ({ outcome: "not_found" }) });
    expect((await call(sb, "DELETE", `/messages/${MESSAGE_ID}`)).status).toBe(404);
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
  });

  it("passes a restricted member's hidden numbers into the SQL", async () => {
    const sb = world("admin", {
      api_trash_conversations: () => ({ trashed: [], calls: 0 }),
    });
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: HIDDEN_NUMBER, level: "none" },
    ]);
    const res = await call(sb, "DELETE", `/conversations/${CONV_ID}`);
    expect(res.status).toBe(404);
  });

  it("trashes a conversation, and a bulk selection one audit row each", async () => {
    const other = "dddddddd-1111-4222-8333-444444444444";
    const sb = world("admin", {
      api_trash_conversations: (args) => ({ trashed: args.p_ids, calls: 0 }),
    });
    const res = await call(sb, "POST", "/conversations/delete", {
      ids: [CONV_ID, other, CONV_ID],
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ deleted: [CONV_ID, other] });
    const [rpc] = sb.find("POST", "/rest/v1/rpc/api_trash_conversations");
    expect((rpc.body as { p_ids: string[] }).p_ids).toEqual([CONV_ID, other]);
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(2);
  });

  it("refuses a bulk delete of nothing or of too many", async () => {
    const sb = world("admin");
    expect((await call(sb, "POST", "/conversations/delete", { ids: [] })).status).toBe(422);
    const many = Array.from({ length: 101 }, (_, i) =>
      `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    expect((await call(sb, "POST", "/conversations/delete", { ids: many })).status).toBe(422);
  });

  it("deletes a call and a voicemail alone through the same function", async () => {
    const sb = world("admin", { api_trash_call: () => ({ outcome: "trashed" }) });
    expect((await call(sb, "DELETE", `/calls/${CALL_ID}`)).status).toBe(200);
    expect((await call(sb, "DELETE", `/calls/${CALL_ID}/voicemail`)).status).toBe(200);
    const bodies = sb
      .find("POST", "/rest/v1/rpc/api_trash_call")
      .map((c) => (c.body as { p_voicemail_only: boolean }).p_voicemail_only);
    expect(bodies).toEqual([false, true]);
  });

  it.each([
    ["message", "messages", MESSAGE_ID],
    ["call", "calls", CALL_ID],
  ])("previews the linked job and includes it only on request for a %s", async (kind, collection, id) => {
    const linked = { id: "aaaaaaaa-0000-4000-8000-000000000041", number: 123, title: "Fix upstairs tap", trashed: false };
    const sb = world("admin", {
      api_trash_source_tasks_preview: () => [linked],
      [`api_trash_${kind}`]: () => ({
        outcome: "trashed",
        linked_tasks: [{ ...linked, trashed: true }],
      }),
    });

    const preview = await call(sb, "GET", `/trash/source-tasks/${kind}/${id}`);
    expect(preview.status).toBe(200);
    await expect(preview.json()).resolves.toEqual({ linked_tasks: [linked] });
    expect(sb.find("POST", "/rest/v1/rpc/api_trash_source_tasks_preview")[0].body)
      .toMatchObject({ p_company_id: COMPANY_ID, p_kind: kind, p_id: id });

    const response = await call(sb, "DELETE", `/${collection}/${id}?include_tasks=true`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ kind, id, linked_tasks: [{ ...linked, trashed: true }] });
    expect(sb.find("POST", `/rest/v1/rpc/api_trash_${kind}`)[0].body)
      .toMatchObject({ p_company_id: COMPANY_ID, p_include_tasks: true });
  });
});

describe("#691 trash, restore, delete forever", () => {
  it("lists the trash as a page, each row's details under its kind", async () => {
    // The function's real shape: details flat beside the id.
    const rows = [
      {
        kind: "conversation",
        id: CONV_ID,
        deleted_at: "2026-11-10T10:00:00Z",
        deleted_by_user_id: null,
        purge_after: "2026-12-10T10:00:00Z",
        contact_name: "Sam",
        contact_phone: "+14165550100",
        message_count: 3,
      },
    ];
    const sb = world("admin", { api_list_trash: () => rows });
    const res = await call(sb, "GET", "/trash");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          kind: "conversation",
          id: CONV_ID,
          deleted_at: "2026-11-10T10:00:00Z",
          deleted_by_user_id: null,
          purge_after: "2026-12-10T10:00:00Z",
          conversation: { contact_name: "Sam", contact_phone: "+14165550100", message_count: 3 },
        },
      ],
      next_cursor: null,
    });
  });

  it("lists files only for an app that asks for them", async () => {
    const sb = world("admin", {
      api_list_trash: (args) =>
        args.p_include_files
          ? [{
              kind: "file",
              id: MESSAGE_ID,
              deleted_at: "2026-12-28T10:00:00Z",
              deleted_by_user_id: null,
              purge_after: "2027-01-27T10:00:00Z",
              file_name: "roof.jpg",
              contact_name: "Sam",
            }]
          : [],
    });
    await expect((await call(sb, "GET", "/trash")).json()).resolves.toEqual({ data: [], next_cursor: null });
    await expect((await call(sb, "GET", "/trash?include=files")).json()).resolves.toMatchObject({
      data: [{ kind: "file", file: { file_name: "roof.jpg", contact_name: "Sam" } }],
    });
  });

  it("lists tasks for an app that asks for them, beside its files", async () => {
    const sb = world("admin", {
      api_list_trash: (args) => (args.p_include_files && args.p_include_tasks
        ? [{
            kind: "task",
            id: MESSAGE_ID,
            deleted_at: "2026-12-28T10:00:00Z",
            deleted_by_user_id: null,
            purge_after: "2027-01-27T10:00:00Z",
            title: "Fix the sink",
            later: 0,
          }]
        : []),
    });
    await expect((await call(sb, "GET", "/trash?include=files")).json()).resolves.toMatchObject({ data: [] });
    await expect((await call(sb, "GET", "/trash?include=files,tasks")).json()).resolves.toMatchObject({
      data: [{ kind: "task", task: { title: "Fix the sink", later: 0 } }],
    });
  });

  it("restores a task, and offers the text its customer would get", async () => {
    const offer = textOffer({ body: "Your appointment is now Tue, Jan 5." });
    let offers = [offer];
    const sb = world("admin", { api_restore_trash: () => ({ outcome: "restored", offers }) });
    const target = { kind: "task", id: MESSAGE_ID };
    await expect((await call(sb, "POST", "/trash/restore", target)).json()).resolves.toMatchObject({ ...target, offers: [{ id: offer.id, body: offer.body }] });
    offers = [];
    await expect((await call(sb, "POST", "/trash/restore", target)).json()).resolves.toEqual(target);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "record.restored", target_type: "task", target_id: MESSAGE_ID,
    });
  });

  it("restores a file and deletes one forever", async () => {
    const sb = world("admin", {
      api_restore_trash: () => ({ outcome: "restored" }),
      api_trash_object_paths: () => [{ bucket: "attachments", path: "a/roof.jpg" }],
      api_purge_trash_item: () => ({ outcome: "purged", company_id: COMPANY_ID }),
    });
    const res = await call(sb, "POST", "/trash/restore", { kind: "file", id: MESSAGE_ID });
    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/api_restore_trash")[0].body).toMatchObject({ p_kind: "file" });
    expect((await call(sb, "DELETE", `/trash/file/${MESSAGE_ID}`)).status).toBe(204);
    expect(sb.find("DELETE", /^\/storage\/v1\/object\/attachments/)).toHaveLength(1);
  });

  it("restores, and says so when the conversation is still in the trash", async () => {
    let outcome = "restored";
    const sb = world("admin", { api_restore_trash: () => ({ outcome }) });
    expect(
      (await call(sb, "POST", "/trash/restore", { kind: "message", id: MESSAGE_ID })).status,
    ).toBe(200);
    expect(sb.find("POST", "/rest/v1/audit_log")[0].body).toMatchObject({
      action: "record.restored",
    });

    outcome = "conversation_trashed";
    expect(
      (await call(sb, "POST", "/trash/restore", { kind: "message", id: MESSAGE_ID })).status,
    ).toBe(409);

    outcome = "not_found";
    expect(
      (await call(sb, "POST", "/trash/restore", { kind: "call", id: CALL_ID })).status,
    ).toBe(404);
  });

  it("refuses an unknown kind", async () => {
    const sb = world("admin");
    expect(
      (await call(sb, "POST", "/trash/restore", { kind: "quote", id: MESSAGE_ID })).status,
    ).toBe(422);
    expect((await call(sb, "DELETE", `/trash/quote/${MESSAGE_ID}`)).status).toBe(422);
  });

  it("returns the scheduled text counts when a conversation is restored", async () => {
    const sb = world("admin", {
      api_restore_trash: () => ({ outcome: "restored", scheduled_restored: 2, scheduled_missed: 1 }),
    });
    const body = { kind: "conversation", id: CONV_ID };
    const response = await call(sb, "POST", "/trash/restore", body);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ...body, scheduled_restored: 2, scheduled_missed: 1 });
  });

  it("removes the objects first, then the rows, scoped to the caller", async () => {
    const order: string[] = [];
    const sb = world(
      "admin",
      {
        api_trash_object_paths: () => [
          { bucket: "mms-media", path: "co/msg/0" },
          { bucket: "attachments", path: "co/note/1-file.pdf" },
        ],
        api_purge_trash_item: () => {
          order.push("rows");
          return { outcome: "purged", company_id: COMPANY_ID };
        },
      },
      { onRemove: (path) => order.push(`remove ${path.split("/").pop()}`) },
    );
    const res = await call(sb, "DELETE", `/trash/conversation/${CONV_ID}`);
    expect(res.status).toBe(204);
    expect(order).toEqual(["remove mms-media", "remove attachments", "rows"]);
    const purge = sb.find("POST", "/rest/v1/rpc/api_purge_trash_item")[0].body;
    expect(purge).toMatchObject({
      p_kind: "conversation",
      p_id: CONV_ID,
      p_actor: auth.subject,
      p_company_id: COMPANY_ID,
    });
  });

  it("leaves the rows alone when an object will not go", async () => {
    const sb = world(
      "admin",
      {
        api_trash_object_paths: () => [{ bucket: "voicemails", path: "co/vm.mp3" }],
        api_purge_trash_item: () => ({ outcome: "purged", company_id: COMPANY_ID }),
      },
      { removeFails: true },
    );
    const res = await call(sb, "DELETE", `/trash/voicemail/${CALL_ID}`);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(sb.find("POST", "/rest/v1/rpc/api_purge_trash_item")).toHaveLength(0);
  });

  it("is a 409 under a legal hold and a 404 for something not in the trash", async () => {
    let outcome = "legal_hold";
    const sb = world("admin", {
      api_trash_object_paths: () => [],
      api_purge_trash_item: () => ({ outcome }),
    });
    expect((await call(sb, "DELETE", `/trash/call/${CALL_ID}`)).status).toBe(409);
    outcome = "not_found";
    expect((await call(sb, "DELETE", `/trash/call/${CALL_ID}`)).status).toBe(404);
  });
});

describe("a deleted photo, before it is restored", () => {
  const PHOTO = {
    storage_path: "co/note/roof.jpg",
    size_bytes: 4_000_000,
    preview_path: "co/note/roof-preview.jpg",
    preview_bytes: 90_000,
    content_type: "image/jpeg",
  };

  function photoWorld(photo: Partial<typeof PHOTO> | null, options: { capped?: boolean } = {}) {
    const sb = world("admin", {
      api_trashed_photo: () => (photo ? [{ ...PHOTO, ...photo }] : []),
      claim_signed_url_egress_objects: () => ({
        allowed: !options.capped,
        used_bytes: 0,
        claimed_bytes: 0,
      }),
    });
    sb.on("GET", "/rest/v1/companies", () => [{ plan: "starter", current_period_start: null }]);
    sb.on("POST", /^\/storage\/v1\/object\/sign\//, (req) =>
      (req.body as { paths: string[] }).paths.map((path) => ({
        error: null,
        path,
        signedURL: `/object/sign/${path}?token=sig`,
      })),
    );
    return sb;
  }
  const signed = (sb: ReturnType<typeof world>) =>
    sb.find("POST", /^\/storage\/v1\/object\/sign\//).map((c) => c.body);

  it("links to its preview for a short time, counted against the downloads", async () => {
    const sb = photoWorld({});
    const res = await call(sb, "GET", `/trash/file/${FILE_ID}/url`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      url: expect.stringContaining("roof-preview.jpg"),
      ttl_seconds: ATTACHMENT_SIGNED_URL_TTL_SECONDS,
    });
    expect(signed(sb)).toEqual([
      expect.objectContaining({
        expiresIn: ATTACHMENT_SIGNED_URL_TTL_SECONDS,
        paths: [PHOTO.preview_path],
      }),
    ]);
    expect(sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects")[0].body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_objects: [{ key: `attachments/${PHOTO.preview_path}`, bytes: PHOTO.preview_bytes }],
    });
  });

  it("links to the photo itself when it has no preview", async () => {
    const sb = photoWorld({ preview_path: undefined, preview_bytes: undefined });
    expect((await call(sb, "GET", `/trash/file/${FILE_ID}/url`)).status).toBe(200);
    expect(signed(sb)).toEqual([expect.objectContaining({ paths: [PHOTO.storage_path] })]);
  });

  it("is a 404 for whatever the database does not give, with nothing signed", async () => {
    const sb = photoWorld(null);
    expect((await call(sb, "GET", `/trash/file/${FILE_ID}/url`)).status).toBe(404);
    expect(signed(sb)).toHaveLength(0);
  });

  it("asks in this person's workspace, with the numbers hidden from them", async () => {
    const sb = photoWorld(null);
    await call(sb, "GET", `/trash/file/${FILE_ID}/url`);
    expect(sb.find("POST", "/rest/v1/rpc/api_trashed_photo")[0].body).toEqual({
      p_company_id: COMPANY_ID,
      p_id: FILE_ID,
      p_hidden_number_ids: null,
    });
  });

  it("signs nothing past the download limits", async () => {
    const capped = photoWorld({}, { capped: true });
    expect((await call(capped, "GET", `/trash/file/${FILE_ID}/url`)).status).toBe(402);
    expect(signed(capped)).toHaveLength(0);

    const tooMany = photoWorld({});
    stubFetch(jwksRoute(auth), tooMany.route);
    const res = await apiRequest(
      app,
      { ...env, ATTACHMENT_URL_RATE_LIMITER: { limit: async () => ({ success: false }) } },
      await auth.token(),
      `/v1/trash/file/${FILE_ID}/url`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(429);
    expect(signed(tooMany)).toHaveLength(0);
  });
});
