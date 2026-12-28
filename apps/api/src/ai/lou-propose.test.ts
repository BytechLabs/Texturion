import { describe, expect, it } from "vitest";

import { LouLedger } from "./lou-facts";
import { LouToolRefusalError } from "./lou-loop";
import { LOU_PROPOSALS_AT_ONCE } from "./lou-proposals";
import { LOU_CHANGES_AT_ONCE, louFollowWith, louProposeTool, LouProposing } from "./lou-propose";
import type { LouQuery, LouReader } from "./lou-reader";

/** Sample ids, each plainly made up. */
const TASK = (at: number) => `aaaaaaaa-0000-4000-8000-${String(at).padStart(12, "0")}`;
const MEMBER_1 = "cccccccc-0000-4000-8000-000000000001";
const USER_1 = "dddddddd-0000-4000-8000-000000000001";
const USER_ME = "dddddddd-0000-4000-8000-00000000000e";

function ledgerOf(tasks: number): LouLedger {
  const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
  made.record("query", { table: "tasks", columns: ["title"] }, {
    rows: Array.from({ length: tasks }, (_none, at) => ({ title: `Task ${at + 1}` })),
    more: false,
    ids: Array.from({ length: tasks }, (_none, at) => TASK(at + 1)),
  });
  made.record("query", { table: "company_members", columns: ["role"] }, { rows: [{ role: "member" }], more: false, ids: [MEMBER_1] });
  return made;
}

/** A reader that says who the one crew member is, and notes every select. */
function reader(selects: LouQuery[] = []): LouReader {
  return {
    read(query) {
      selects.push(query);
      return Promise.resolve(query.values.includes(MEMBER_1) ? [{ found: USER_1 }] : []);
    },
  };
}

function setUp(tasks = 2, selects: LouQuery[] = []) {
  const proposing = new LouProposing();
  const tool = louProposeTool(ledgerOf(tasks), proposing);
  const context = { role: "owner", userId: USER_ME, reader: reader(selects) } as const;
  return { proposing, run: (input: Record<string, unknown>) => tool.run(input, context), tool };
}

const ASSIGN = { op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.1" } };

describe("the propose tool", () => {
  it("keeps what Lou proposes and tells it that nothing has changed", async () => {
    const { proposing, run } = setUp();
    const told = (await run({ changes: [ASSIGN] })) as { proposed: unknown[]; waiting: number; note: string };
    expect(told.proposed).toEqual([{ change: 1, requests: 2, press: "one press for all of these, and it can be undone" }]);
    expect(told.waiting).toBe(2);
    expect(told.note).toContain("Nothing has changed");
    expect(proposing.proposals).toEqual([
      { op: "PATCH /v1/tasks/:id", ids: { id: TASK(1) }, body: { assigned_user_id: USER_1 }, query: null, press: "crew_change", reaches: [] },
      { op: "PATCH /v1/tasks/:id", ids: { id: TASK(2) }, body: { assigned_user_id: USER_1 }, query: null, press: "crew_change", reaches: [] },
    ]);
  });

  it("hands no id back to the model", async () => {
    const { run } = setUp();
    expect(JSON.stringify(await run({ changes: [ASSIGN] }))).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/u);
  });

  it("says which press a change takes by what it holds", async () => {
    const { run } = setUp();
    const told = (await run({
      changes: [
        { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { due_at: "2026-03-12T14:00:00Z" } },
        { op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1"], assigned_user_id: "me" } },
        { op: "PATCH /v1/tasks/:id", ids: { id: "L1.2" }, body: { title: "Check the pump" } },
      ],
    })) as { proposed: { press: string }[] };
    expect(told.proposed.map((one) => one.press)).toEqual([
      // A new time can end in a text to the customer.
      "the person presses for each one, with the exact words in view",
      "the person presses for each one",
      "one press for all of these, and it can be undone",
    ]);
  });

  it("keeps none of a call when one of its changes is refused", async () => {
    const { proposing, run } = setUp();
    const asked = run({ changes: [ASSIGN, { op: "PATCH /v1/tasks/:id", ids: { id: "L1.9" }, body: { title: "Check" } }] });
    await expect(asked).rejects.toThrow(LouToolRefusalError);
    await expect(asked).rejects.toThrow(/^Change 2: A record is named by a row you looked up.* None of these changes was kept\.$/u);
    expect(proposing.proposals).toEqual([]);
  });

  it("says what the route would not take, in the route's words", async () => {
    const { run } = setUp();
    await expect(run({ changes: [{ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { priority: "soonish" } }] })).rejects.toThrow(/Change 1: The operation would not take this\..*priority/u);
  });

  it("does not keep the same request twice, so a second asking adds nothing", async () => {
    const { proposing, run } = setUp();
    await run({ changes: [ASSIGN] });
    const again = (await run({ changes: [ASSIGN] })) as { waiting: number };
    expect(again.waiting).toBe(2);
    expect(proposing.proposals).toHaveLength(2);
  });

  it("holds as many as one answer may propose and no more", async () => {
    const { proposing, run } = setUp(LOU_PROPOSALS_AT_ONCE);
    await run({ changes: [ASSIGN] });
    expect(proposing.proposals).toHaveLength(LOU_PROPOSALS_AT_ONCE);
    // The same again is nothing new, and one more is one too many.
    await run({ changes: [ASSIGN] });
    const more = run({ changes: [{ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check the pump" } }] });
    await expect(more).rejects.toThrow(/more changes than one answer may propose/u);
    expect(proposing.proposals).toHaveLength(LOU_PROPOSALS_AT_ONCE);
  });

  it("takes one to five changes a call", async () => {
    const { proposing, run } = setUp();
    await expect(run({ changes: [] })).rejects.toThrow(LouToolRefusalError);
    await expect(run({})).rejects.toThrow(LouToolRefusalError);
    await expect(run({ changes: Array.from({ length: LOU_CHANGES_AT_ONCE + 1 }, () => ASSIGN) })).rejects.toThrow(LouToolRefusalError);
    await expect(run({ changes: ["PATCH /v1/tasks/:id"] })).rejects.toThrow(/Change 1: There is no such operation/u);
    expect(proposing.proposals).toEqual([]);
  });

  it("tells Lou how rows are named, and never asks for an id", () => {
    const { tool } = setUp();
    expect(tool.spec.description).toContain("L1.2");
    expect(tool.spec.description).toContain("Nothing changes until they press");
    expect(JSON.stringify(tool.spec)).not.toContain("uuid");
    expect(tool.spec.description.length).toBeLessThan(900);
  });

  it("reads who a crew member is through the person's own reader", async () => {
    const selects: LouQuery[] = [];
    const { run } = setUp(2, selects);
    await run({ changes: [ASSIGN] });
    expect(selects.map((one) => [one.text, one.values])).toEqual([['select "user_id" as found from "company_members" where "id" = $1 limit 1', [MEMBER_1]]]);
  });
});

describe("which record a row points at", () => {
  it("is one select of one column of one row, the id travelling as a value", async () => {
    const selects: LouQuery[] = [];
    const follow = louFollowWith({
      read(query) {
        selects.push(query);
        return Promise.resolve([{ found: USER_1 }]);
      },
    });
    await expect(follow("tasks", TASK(1), "contact_id")).resolves.toBe(USER_1);
    await expect(follow("profiles", USER_1, "user_id")).resolves.toBe(USER_1);
    expect(selects.map((one) => [one.text, one.values])).toEqual([
      ['select "contact_id" as found from "tasks" where "id" = $1 limit 1', [TASK(1)]],
      ['select "user_id" as found from "profiles" where "user_id" = $1 limit 1', [USER_1]],
    ]);
  });

  it("is nothing where the row is not the person's to see or points at none", async () => {
    await expect(louFollowWith({ read: () => Promise.resolve([]) })("tasks", TASK(1), "contact_id")).resolves.toBeNull();
    await expect(louFollowWith({ read: () => Promise.resolve([{ found: null }]) })("tasks", TASK(1), "contact_id")).resolves.toBeNull();
  });

  it("takes only a plain name for a table or a column", async () => {
    const follow = louFollowWith({ read: () => Promise.resolve([]) });
    await expect(follow('tasks"; drop', TASK(1), "contact_id")).rejects.toThrow("louName needs a plain table or column name");
    await expect(follow("tasks", TASK(1), "contact_id from x")).rejects.toThrow("louName needs a plain table or column name");
  });
});
