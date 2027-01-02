// @vitest-environment happy-dom

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ChecklistTask } from "@/lib/api/types";

import { useCallWork } from "./call-work";

const ME = "11111111-1111-4111-8111-111111111111";
const SAM = "22222222-2222-4222-8222-222222222222";

const state = vi.hoisted((): { tasks: unknown[]; offers: unknown[]; path: string; openTaskId: string | null } => ({ tasks: [], offers: [], path: "/for-you", openTaskId: null }));
const openTask = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => state.path }));
vi.mock("@/lib/use-now", () => ({ useNow: () => Date.parse("2027-01-04T18:00:00Z") }));
vi.mock("@/components/tasks/task-clock", () => ({ useTaskClock: (now: Date) => ({ now, timeZone: "America/Los_Angeles" }) }));
vi.mock("@/components/tasks/use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask, openTaskId: state.openTaskId }) }));
vi.mock("@/components/inbox/member-avatar", () => ({ useMemberNames: () => new Map([[ME, "Dana"], [SAM, "Sam"]]) }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ userId: ME }), useCompanyId: () => "co" }));
vi.mock("@/lib/api/tasks", () => ({ useConversationTasks: () => ({ data: { data: state.tasks } }) }));
vi.mock("@/lib/api/visit-offers", async (original) => ({
  ...(await original<object>()),
  useVisitOffers: () => state.offers,
}));

const task = (id: string, over: Partial<ChecklistTask> = {}) => ({
  id, title: id, done: false, due_at: null, due_on: null, scheduled_at: null, assignees: [], assigned_user_id: null, blocked_by: null, priority: "normal", ...over,
}) as unknown as ChecklistTask;
const by = (userId: string) => ({ assigned_user_id: userId, assignees: [{ user_id: userId }] }) as unknown as Partial<ChecklistTask>;
const work = () => renderHook(() => useCallWork("cv1")).result.current;
const plain = (words?: string) => words?.replaceAll(/[\u00A0\u202F]/gu, " ").replace(" PST", "");

beforeEach(() => { state.tasks = []; state.offers = []; state.path = "/for-you"; state.openTaskId = null; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("says when somebody is going and who, with what for after it", () => {
  state.tasks = [task("Install the dishwasher", { scheduled_at: "2027-01-04T21:00:00Z", ...by(SAM) })];
  const line = work();
  expect(plain(line?.words)).toBe("Booked today 1 PM, Sam");
  expect(line?.detail).toBe("Install the dishwasher");
  expect(line?.isVisit).toBe(true);
  line?.handleOpen();
  expect(openTask).toHaveBeenCalledWith("Install the dishwasher");
});

it("takes today's visit before one that was forgotten, and says how many more there are", () => {
  state.tasks = [
    task("Order the tiles", { due_at: "2026-12-28T20:00:00Z" }),
    task("Install the dishwasher", { scheduled_at: "2027-01-04T21:00:00Z", ...by(SAM) }),
    task("Seal the driveway"),
  ];
  const line = work();
  expect(plain(line?.words)).toBe("Booked today 1 PM, Sam");
  expect(line).toMatchObject({ detail: "Install the dishwasher", more: ", and 2 more" });
  // It names more than one, so it opens where they all are.
  line?.handleOpen();
  expect(push).toHaveBeenCalledWith("/inbox/cv1?panel=work");
  expect(openTask).not.toHaveBeenCalled();
});

it("says so in amber when the day has passed", () => {
  state.tasks = [task("Order the tiles", { scheduled_at: "2026-12-29T17:00:00Z" })];
  expect(work()?.isLate).toBe(true);
  expect(work()?.words).toMatch(/^Was booked/u);
});

it("names the work itself while it has no day, and then who has it", () => {
  state.tasks = [task("Seal the driveway", by(ME))];
  expect(work()).toMatchObject({ words: "Seal the driveway", detail: "You", isLate: false });
});

it("has no calendar for work that is only due, since nobody is booked to go", () => {
  state.tasks = [task("Order the tiles", { due_at: "2027-01-05T20:00:00Z" })];
  expect(plain(work()?.words)).toBe("Due tomorrow 12 PM");
  expect(work()?.isVisit).toBe(false);
});

it("says that they are picking a time", () => {
  state.tasks = [task("Seal the driveway")];
  state.offers = [{ task_id: "Seal the driveway", times: [], picked: null }];
  expect(work()).toMatchObject({ words: "Waiting for them to pick", detail: "Seal the driveway" });
});

it("isn't said twice while that task is open, unless there are more", () => {
  state.tasks = [task("Seal the driveway")];
  state.openTaskId = "Seal the driveway";
  expect(work()).toBeNull();
  state.tasks = [task("Seal the driveway"), task("Order the tiles")];
  expect(work()?.words).toBe("Seal the driveway, and 1 more");
});

it("is quiet when nothing is open, and in the conversation that already says it", () => {
  state.tasks = [task("Seal the driveway", { done: true })];
  expect(work()).toBeNull();
  state.tasks = [task("Seal the driveway")];
  state.path = "/inbox/cv1";
  expect(work()).toBeNull();
});
