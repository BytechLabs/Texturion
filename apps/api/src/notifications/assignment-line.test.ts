/** D375: a phone shows one number at a time, so it is told which one a hand-over is on. */
import { afterEach, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";

import { notifyAssigned } from "./assignment";
import { deliverPush } from "./deliver";

vi.mock(import("./deliver"), () => ({ deliverPush: vi.fn(async () => {}) }));

const SAM = "11111111-1111-4111-8111-111111111111";
const LEO = "22222222-2222-4222-8222-222222222222";
const COMPANY = "33333333-3333-4333-8333-333333333333";
const LINE = "44444444-4444-4444-8444-444444444444";

afterEach(() => { vi.unstubAllGlobals(); vi.mocked(deliverPush).mockClear(); });

it.each([
  [{ kind: "conversation_bulk", count: 3 }, "/inbox?assignee=me", `/inbox?assignee=me&line=${LINE}`],
  [{ kind: "take_over", leaverName: "Ana", conversations: 2, tasks: 0 }, "/inbox?assignee=me", `/inbox?assignee=me&line=${LINE}`],
  [{ kind: "take_over", leaverName: "Ana", conversations: 2, tasks: 1 }, "/tasks?assignee=me", "/tasks?assignee=me"],
  [{ kind: "task_bulk", count: 2 }, "/tasks?assignee=me", "/tasks?assignee=me"],
] as const)("%o opens %s on the website and %s on a phone", async (what, web, phone) => {
  const env = completeEnv();
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/company_members", () => [{ user_id: LEO }]);
  sb.on("GET", "/rest/v1/notification_prefs", () => []);
  sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Sam Ortiz" }]);
  sb.on("GET", "/rest/v1/conversations", () => [{ phone_number_id: LINE }]);
  stubFetch(sb.route);

  await notifyAssigned(env, { companyId: COMPANY, actorUserId: SAM, assigneeUserId: LEO, ...what }, getDb(env));

  const sent = vi.mocked(deliverPush).mock.calls[0]?.[2];
  expect(sent?.web?.("en")).toMatchObject({ url: env.APP_ORIGIN + web });
  expect(sent?.native?.("en")).toMatchObject({ url: env.APP_ORIGIN + phone });
  const asked = sb.find("GET", "/rest/v1/conversations");
  expect(asked.every(({ url }) => url.searchParams.get("assigned_user_id") === `eq.${LEO}` && url.searchParams.get("company_id") === `eq.${COMPANY}`)).toBe(true);
});
