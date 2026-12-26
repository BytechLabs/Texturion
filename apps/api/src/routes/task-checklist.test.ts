/** A task's checklist: what each request asks the database for, and what it refuses. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { taskChecklistRoutes } from "./task-checklist";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const TASK_ID = "cccccccc-1111-4222-8333-444444444444";
const LINE_ID = "dddddddd-1111-4222-8333-444444444444";
const LIST = [{ id: LINE_ID, text: "Shut off the water", done: true }];
const PATH = `/v1/tasks/${TASK_ID}/checklist`;

const app = buildTestApp(taskChecklistRoutes);
let auth: TestAuth;

beforeAll(async () => {
  auth = await createTestAuth(env);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function send(method: string, path: string, body?: unknown, opts: { answer?: unknown; task?: unknown[]; role?: string } = {}) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(auth.subject, opts.role ?? "member"));
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
  sb.on("GET", "/rest/v1/tasks", () => opts.task ?? [{ id: TASK_ID, conversation_id: null }]);
  sb.on("POST", "/rest/v1/rpc/api_task_checklist", () => opts.answer ?? { outcome: "ok", checklist: LIST });
  stubFetch(jwksRoute(auth), sb.route);
  const res = await apiRequest(app, env, await auth.token(), path, { method, companyId: COMPANY_ID, body });
  const changes = sb.calls
    .filter((call) => call.url.pathname.endsWith("/api_task_checklist"))
    .map((call) => (call.body as { p_change: unknown }).p_change);
  return { status: res.status, json: await res.json<{ error?: { message: string } }>(), changes };
}

describe("a task's checklist", () => {
  it.each([
    { does: "adds lines", method: "POST", path: PATH, body: { items: [{ id: LINE_ID, text: " Shut off the water " }] },
      change: { add: [{ id: LINE_ID, text: "Shut off the water" }] } },
    { does: "puts one back where it was", method: "POST", path: PATH, body: { items: LIST, at: 2 }, change: { add: LIST, at: 2 } },
    { does: "ticks one", method: "PATCH", path: `${PATH}/${LINE_ID}`, body: { done: true }, change: { id: LINE_ID, done: true } },
    { does: "rewords one", method: "PATCH", path: `${PATH}/${LINE_ID}`, body: { text: "Drain it" }, change: { id: LINE_ID, text: "Drain it" } },
    { does: "removes one", method: "DELETE", path: `${PATH}/${LINE_ID}`, body: undefined, change: { remove: LINE_ID } },
  ])("$does and answers the whole list", async ({ method, path, body, change }) => {
    const res = await send(method, path, body);
    expect(res).toEqual({ status: 200, json: { checklist: LIST }, changes: [change] });
  });

  it.each([
    { body: { done: true, text: "Both" } },
    { body: { text: "   " } },
    { body: {} },
  ])("refuses $body", async ({ body }) => {
    const res = await send("PATCH", `${PATH}/${LINE_ID}`, body);
    expect(res.status).toBe(422);
    expect(res.changes).toEqual([]);
  });

  it("says when the line is gone, and when the list is full", async () => {
    const gone = await send("PATCH", `${PATH}/${LINE_ID}`, { done: true }, { answer: { outcome: "line_gone", checklist: [] } });
    expect([gone.status, gone.json.error?.message]).toEqual([404, "Somebody took that off the checklist."]);
    const full = await send("POST", PATH, { items: LIST }, { answer: { outcome: "full", checklist: LIST } });
    expect([full.status, full.json.error?.message]).toEqual([409, "A checklist can have up to 50 items."]);
  });

  it("answers 404 for a task the member can't see", async () => {
    const res = await send("POST", PATH, { items: LIST }, { task: [] });
    expect(res.status).toBe(404);
    expect(res.changes).toEqual([]);
  });
});
