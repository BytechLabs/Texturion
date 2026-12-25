/**
 * GET /v1/contacts/:id/attachments: a customer's photos and files, from every
 * conversation the caller may see and from tasks that have no conversation.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { contactsRoutes } from "./contacts";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONTACT_ID = "dddddddd-1111-4222-8333-444444444444";
const OPEN_ID = "aaaaaaaa-1111-4222-8333-444444444444";
const CLOSED_ID = "bbbbbbbb-1111-4222-8333-444444444444";
const TASK_ID = "cccccccc-1111-4222-8333-444444444444";
const NUMBER_ID = "eeeeeeee-1111-4222-8333-444444444444";
const HIDDEN_NUMBER_ID = "ffffffff-1111-4222-8333-444444444444";

let auth: TestAuth;
const app = buildTestApp(contactsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stub(rows: {
  contact?: boolean;
  conversations?: { id: string; phone_number_id: string }[];
  tasks?: { id: string }[];
}) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
    { phone_number_id: HIDDEN_NUMBER_ID, level: "none" },
  ]);
  sb.on("GET", "/rest/v1/contacts", () =>
    rows.contact === false ? [] : [{ id: CONTACT_ID, merged_into: null }],
  );
  sb.on("GET", "/rest/v1/conversations", () => rows.conversations ?? []);
  sb.on("GET", "/rest/v1/tasks", () => rows.tasks ?? []);
  sb.on("GET", "/rest/v1/companies", () => [
    { plan: "starter", current_period_start: "2026-07-01T00:00:00+00:00" },
  ]);
  sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", () => ({
    allowed: true,
    used_bytes: 1,
    claimed_bytes: 1,
  }));
  sb.on("GET", "/rest/v1/message_attachments", () => [
    {
      id: "10000000-0000-4000-8000-000000000001",
      storage_path: `${COMPANY_ID}/msg-1/0`,
      content_type: "image/jpeg",
      size_bytes: 4096,
      created_at: "2026-07-02T09:00:00+00:00",
    },
  ]);
  sb.on("GET", "/rest/v1/attachments", () => [
    {
      id: "20000000-0000-4000-8000-000000000002",
      owner_type: "task",
      storage_path: `${COMPANY_ID}/task/t1/panel.jpg`,
      file_name: "panel.jpg",
      content_type: "image/jpeg",
      size_bytes: 8192,
      created_at: "2026-07-02T11:00:00+00:00",
    },
  ]);
  sb.on("POST", /^\/storage\/v1\/object\/sign\/[^/]+$/, (call) =>
    (call.body as { paths: string[] }).paths.map((path) => ({
      error: null,
      path,
      signedURL: `/object/sign/${path}?token=sig`,
    })),
  );
  stubFetch(jwksRoute(auth), sb.route);
  return sb;
}

async function read() {
  return apiRequest(app, env, await auth.token(), `/v1/contacts/${CONTACT_ID}/attachments`, {
    companyId: COMPANY_ID,
  });
}

describe("GET /v1/contacts/:id/attachments", () => {
  it("reads every conversation, and tasks that have none, newest first", async () => {
    const sb = stub({
      conversations: [
        { id: OPEN_ID, phone_number_id: NUMBER_ID },
        { id: CLOSED_ID, phone_number_id: NUMBER_ID },
      ],
      tasks: [{ id: TASK_ID }],
    });
    const res = await read();
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { file_name: string | null }[] }>();
    expect(body.data.map((item) => item.file_name)).toEqual(["panel.jpg", null]);
    const [mms] = sb.find("GET", "/rest/v1/message_attachments");
    expect(mms.url.searchParams.get("messages.conversation_id")).toBe(
      `in.(${OPEN_ID},${CLOSED_ID})`,
    );
    const [files] = sb.find("GET", "/rest/v1/attachments");
    expect(files.url.searchParams.get("or")).toBe(
      `(conversation_id.in.(${OPEN_ID},${CLOSED_ID}),and(owner_type.eq.task,owner_id.in.(${TASK_ID})))`,
    );
  });

  it("leaves out a conversation on a number the person can't see", async () => {
    const sb = stub({
      conversations: [
        { id: OPEN_ID, phone_number_id: NUMBER_ID },
        { id: CLOSED_ID, phone_number_id: HIDDEN_NUMBER_ID },
      ],
    });
    expect((await read()).status).toBe(200);
    const [mms] = sb.find("GET", "/rest/v1/message_attachments");
    expect(mms.url.searchParams.get("messages.conversation_id")).toBe(`in.(${OPEN_ID})`);
    const [files] = sb.find("GET", "/rest/v1/attachments");
    expect(files.url.searchParams.get("or")).toBe(`(conversation_id.in.(${OPEN_ID}),and(owner_type.eq.task,owner_id.in.()))`);
  });

  it("is an empty page, with nothing signed, for a customer with no history", async () => {
    const sb = stub({});
    const res = await read();
    await expect(res.json()).resolves.toEqual({ data: [], next_cursor: null });
    expect(sb.find("GET", "/rest/v1/attachments")).toHaveLength(0);
    expect(sb.find("POST", /^\/storage\//)).toHaveLength(0);
  });

  it("404s a contact outside the workspace before reading anything else", async () => {
    const sb = stub({ contact: false });
    expect((await read()).status).toBe(404);
    expect(sb.find("GET", "/rest/v1/conversations")).toHaveLength(0);
  });
});
