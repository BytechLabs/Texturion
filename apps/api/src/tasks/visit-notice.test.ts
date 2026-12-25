import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deliverPush } from "../notifications/deliver";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { filterToTaskViewers } from "./notify";
import { notifyVisitsJob } from "./visit-notice";

vi.mock(import("../notifications/deliver"), () => ({ deliverPush: vi.fn(async () => undefined) }));
vi.mock("./notify", () => ({ filterToTaskViewers: vi.fn((_db, _company, _conversation, ids: string[]) => Promise.resolve(ids)) }));

const env = completeEnv();
const NOW = new Date("2026-12-28T16:30:00Z");
const notice = (user_id: string, fields: object = {}) => ({
  kind: "starting", company_id: "company", task_id: "paint", user_id, starts_at: "2026-12-28T17:00:00Z",
  title: "Paint the hall", address: "12 Main St, Sampletown", conversation_id: null, timezone: "America/Los_Angeles", ...fields,
});

async function run(claimed: object[]) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/claim_visit_notices", () => claimed);
  stubFetch(sb.route);
  await notifyVisitsJob(env, NOW);
  return vi.mocked(deliverPush).mock.calls.map((call) => call[2]);
}

describe("telling a crew about its visits", () => {
  beforeEach(() => vi.mocked(deliverPush).mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it("tells everybody on the visit when and where, in one alert", async () => {
    const sent = await run([notice("sam"), notice("mia")]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ userIds: ["sam", "mia"], category: "assignments", collapseKey: "task:paint" });
    expect(sent[0].web("en")).toEqual({
      title: "Paint the hall", body: "Starts at 9:00 AM\n12 Main St, Sampletown", url: "https://app.loonext.com/tasks/paint",
    });
  });

  it("asks about a visit that ended with the task still open", async () => {
    const [sent] = await run([notice("sam", { kind: "over" })]);
    expect(sent.category).toBe("tasks");
    expect(sent.web("en").body).toBe("The visit is over. Mark it done, or book it again.");
  });

  it("keeps the title and the address off lock screens when the workspace asks for that", async () => {
    const [sent] = await run([notice("sam")]);
    if (sent.content.written !== "people") throw new Error("A member wrote the title.");
    expect(sent.content.withheld("en")).toEqual({ title: "Your next visit starts soon", body: "Starts at 9:00 AM" });
  });

  it("says nothing to somebody who can't open the task", async () => {
    vi.mocked(filterToTaskViewers).mockResolvedValueOnce([]);
    await expect(run([notice("sam")])).resolves.toEqual([]);
  });
});
