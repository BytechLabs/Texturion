/** Giving a selection of tasks to people tells each of them once. */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { notifyAssigned } from "../notifications/assignment";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { tasksRoutes } from "./tasks";

vi.mock("../notifications/assignment", () => ({ notifyAssigned: vi.fn(() => Promise.resolve()) }));

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const SAM = "aaaaaaaa-1111-4222-8333-444444444444";
const KIM = "bbbbbbbb-1111-4222-8333-444444444444";
const TASKS = ["1", "2", "3"].map((n) => `cccccccc-1111-4222-8333-44444444444${n}`);

const app = buildTestApp(tasksRoutes);
let auth: TestAuth;

beforeAll(async () => {
  auth = await createTestAuth(env);
});
beforeEach(() => {
  vi.mocked(notifyAssigned).mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function give(body: Record<string, unknown>, had: string[][]) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, "member"));
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
  sb.on("POST", "/rest/v1/rpc/api_bulk_tasks", () => ({
    action: "assign",
    matched: had.length,
    applied: had.map((assignee_ids, n) => ({ id: TASKS[n], previous: { assignee_ids } })),
    failed: [],
    capped: false,
  }));
  stubFetch(jwksRoute(auth), sb.route);
  const res = await apiRequest(app, env, await auth.token(), "/v1/tasks/bulk", {
    method: "POST",
    companyId: COMPANY_ID,
    body: { action: "assign", ids: TASKS, ...body },
  });
  expect(res.status).toBe(200);
  return vi.mocked(notifyAssigned).mock.calls.map(([, input]) => input);
}

it("tells each person once, counting only the tasks that are new to them", async () => {
  const alerts = await give({ assignee_ids: [SAM, KIM] }, [[], [SAM], [SAM]]);
  expect(alerts).toEqual([
    expect.objectContaining({ kind: "task_bulk", assigneeUserId: SAM, count: 1 }),
    expect.objectContaining({ kind: "task_bulk", assigneeUserId: KIM, count: 3 }),
  ]);
});

it("tells the one person an older app names", async () => {
  const alerts = await give({ target_user_id: SAM }, [[], []]);
  expect(alerts).toEqual([expect.objectContaining({ assigneeUserId: SAM, count: 2 })]);
});

it("says nothing when they had them all, or when everybody is taken off", async () => {
  await expect(give({ assignee_ids: [SAM] }, [[SAM]])).resolves.toEqual([]);
  await expect(give({}, [[SAM], [KIM]])).resolves.toEqual([]);
});
