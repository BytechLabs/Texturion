import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { goByPersonsVisits } from "./person-visits";

const env = completeEnv();
const SAM = "sam";
const SATURDAY = "2027-01-02T16:00:00+00:00";
const SUNDAY = "2027-01-03T16:00:00+00:00";

/** What Sam goes to, and what the others go to, as the database would answer. */
function world(own: [string, string][], others: [string, string, string?][] = []) {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/task_schedule_blocks", ({ url }) =>
    url.searchParams.get("assignee_id") === `eq.${SAM}`
      ? own.map(([task_id, starts_at]) => ({ task_id, assignee_id: SAM, starts_at }))
      : others.map(([task_id, starts_at, assignee_id = "dana"]) => ({ task_id, assignee_id, starts_at })));
  sb.on("GET", "/rest/v1/profiles", () => [{ user_id: "dana", display_name: "Dana" }]);
  stubFetch(sb.route);
  return sb;
}

async function listed(task: { id: string; scheduled_at: string | null }) {
  const rows = [task];
  await goByPersonsVisits(getDb(env), "company", SAM, rows);
  return rows[0];
}

describe("one person's task list goes by their own visits", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says their own day, though a colleague is there a day before", async () => {
    world([["bath", SUNDAY], ["bath", "2027-01-05T16:00:00+00:00"]], [["bath", SATURDAY]]);
    await expect(listed({ id: "bath", scheduled_at: SATURDAY })).resolves.toEqual({ id: "bath", scheduled_at: SUNDAY });
  });

  it("says who goes when they have no visit there themselves", async () => {
    world([], [["bath", SATURDAY], ["bath", SUNDAY, "ana"]]);
    await expect(listed({ id: "bath", scheduled_at: SATURDAY })).resolves.toEqual({
      id: "bath", scheduled_at: SATURDAY, teammate_visit: { name: "Dana", starts_at: SATURDAY },
    });
  });

  it("names nobody for a visit that nobody is on yet", async () => {
    world([], [["bath", SUNDAY]]);
    await expect(listed({ id: "bath", scheduled_at: SATURDAY })).resolves.toEqual({ id: "bath", scheduled_at: SATURDAY });
  });

  it("leaves a visit that is over, and asks only about work that has one", async () => {
    const sb = world([]);
    await expect(listed({ id: "bath", scheduled_at: SATURDAY })).resolves.toEqual({ id: "bath", scheduled_at: SATURDAY });
    await listed({ id: "tiles", scheduled_at: null });
    const asked = sb.find("GET", "/rest/v1/task_schedule_blocks");
    expect(asked.map(({ url }) => url.searchParams.get("task_id"))).toEqual(["in.(bath)", "in.(bath)"]);
    expect(asked.every(({ url }) => url.searchParams.get("company_id") === "eq.company")).toBe(true);
    expect(sb.find("GET", "/rest/v1/profiles")).toEqual([]);
  });
});
