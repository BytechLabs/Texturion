import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { takeVisit } from "./take-visit";

const env = completeEnv();
const SAM = "sam";
const NOW = new Date("2027-01-05T16:30:00Z");

/** 9 to 11 AM in Los Angeles, half an hour from now, and nobody is going. */
const visit = (over: Record<string, unknown> = {}) => ({
  id: "nine", task_id: "deck", assignee_id: null, starts_at: "2027-01-05T17:00:00+00:00", ends_at: "2027-01-05T19:00:00+00:00",
  locked: false, address_key: "key", member: null, ...over,
});

function world(visits: unknown[], outcome = "ok") {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/companies", () => [{ timezone: "America/Los_Angeles" }]);
  sb.on("GET", "/rest/v1/task_schedule_blocks", () => visits);
  sb.on("POST", "/rest/v1/rpc/api_planner_save", () => ({ outcome }));
  stubFetch(sb.route);
  return () => sb.find("POST", "/rest/v1/rpc/api_planner_save").map((call) => call.body);
}

const take = (now = NOW) => takeVisit(getDb(env), { companyId: "company", userId: SAM, conversationId: "thread", now });

describe("whoever is on their way goes to the visit nobody is on", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("puts them on it, and changes nothing else about it", async () => {
    const saved = world([visit()]);
    await expect(take()).resolves.toBe("deck");
    expect(saved()).toEqual([{
      p_company_id: "company", p_actor_id: SAM, p_crews: [],
      p_blocks: [{
        id: "nine", task_id: "deck", assignee_id: SAM, starts_at: "2027-01-05T17:00:00+00:00", ends_at: "2027-01-05T19:00:00+00:00",
        visit: true, confirm_address: true, locked: false, updated_at: null, remove: false, reschedule: true,
      }],
    }]);
  });

  it("leaves a visit alone that somebody is on", async () => {
    const saved = world([visit({ assignee_id: "dana" })]);
    await expect(take()).resolves.toBeNull();
    expect(saved()).toEqual([]);
  });

  it("doesn't take a second one when they go to another today, or guess between two", async () => {
    const saved = world([visit(), visit({ id: "one", task_id: "fence", assignee_id: SAM, starts_at: "2027-01-05T21:00:00+00:00" })]);
    await expect(take()).resolves.toBeNull();
    world([visit(), visit({ id: "one", task_id: "fence", starts_at: "2027-01-05T21:00:00+00:00" })]);
    await expect(take()).resolves.toBeNull();
    expect(saved()).toEqual([]);
  });

  it("knows today by the clock of the business, until the work has begun", async () => {
    world([visit()]);
    // It is still Monday evening in Los Angeles, though Tuesday in London.
    await expect(take(new Date("2027-01-05T06:00:00Z"))).resolves.toBeNull();
    await expect(take(new Date("2027-01-05T17:29:00Z"))).resolves.toBe("deck");
    await expect(take(new Date("2027-01-05T17:30:00Z"))).resolves.toBeNull();
  });

  it("takes the visit over from somebody who left, and says nothing when it is refused", async () => {
    const saved = world([visit({ assignee_id: "gone", member: { deactivated_at: "2027-01-01T00:00:00Z" } }), visit()]);
    await expect(take()).resolves.toBe("deck");
    expect(saved()).toHaveLength(1);
    world([visit()], "not_found");
    await expect(take()).resolves.toBeNull();
  });
});
