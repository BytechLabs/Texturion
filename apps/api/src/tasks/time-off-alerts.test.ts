import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { deliverPush } from "../notifications/deliver";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { tellTimeOff } from "./time-off-alerts";

vi.mock("../notifications/deliver", () => ({ deliverPush: vi.fn() }));

const env = completeEnv();

async function tell(actorId: string, to: string, visits: number | null, isStillThere = visits !== null) {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/member_time_off", () => (isStillThere ? [{ id: "off" }] : []));
  sb.on("GET", "/rest/v1/company_members", () => [{ user_id: "dana" }]);
  sb.on("GET", "/rest/v1/profiles", () => [{ display_name: "Sam" }]);
  stubFetch(sb.route);
  await tellTimeOff(env, getDb(env), { companyId: "company", actorId, assigneeId: "sam", from: "2027-01-07", to }, visits);
  return vi.mocked(deliverPush).mock.calls.map((call) => call[2]).map((alert) => ({ userIds: alert.userIds, ...alert.web("en") }));
}

describe("telling people about days off", () => {
  beforeEach(() => vi.mocked(deliverPush).mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it("tells whoever plans the work, with the visits still booked", async () => {
    await expect(tell("sam", "2027-01-07", 2)).resolves.toEqual([{
      userIds: ["dana"], title: "Sam is off Thu, Jan 7", body: "2 visits are still booked then",
      url: `${env.APP_ORIGIN}/tasks/planner?day=2027-01-07`,
    }]);
  });

  it("tells the person when somebody else put it in", async () => {
    await expect(tell("dana", "2027-01-11", 0)).resolves.toMatchObject([
      { userIds: ["sam"], title: "You're off Thu, Jan 7 to Mon, Jan 11", body: "Nothing is booked then" },
    ]);
  });

  it("says when the days are taken back", async () => {
    await expect(tell("sam", "2027-01-07", null)).resolves.toMatchObject([
      { userIds: ["dana"], title: "Sam is no longer off Thu, Jan 7" },
    ]);
  });

  it("says nothing when it was undone first", async () => {
    await expect(tell("sam", "2027-01-07", 2, false)).resolves.toEqual([]);
  });
});
