import { describe, expect, it } from "vitest";

import { LOU_AT_ONCE_PERSON, LOU_AT_ONCE_WORKSPACE, louBegin, louEnd, louHolding } from "./lou-asking";
import { LOU_CEILINGS, LOU_REQUEST_CENTS } from "./lou-spend";

type Db = Parameters<typeof louBegin>[0];

const COMPANY = "cccccccc-0000-4000-8000-00000000000c";
const SAM = "10000000-aaaa-4000-8000-000000000001";
const ID = "aaaaaaaa-0000-4000-8000-00000000000a";

function database(answer: () => unknown) {
  const calls: [string, unknown][] = [];
  const db = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return answer();
    },
  } as unknown as Db;
  return { db, calls };
}

describe("how many questions Lou answers at once", () => {
  it("asks the database with the two limits, and is let in with what to end it by", async () => {
    const { db, calls } = database(() => ({ data: ID, error: null }));
    await expect(louBegin(db, COMPANY, SAM)).resolves.toEqual({ allowed: true, id: ID });
    expect(calls).toEqual([
      ["api_lou_asking_begin", { p_company_id: COMPANY, p_user_id: SAM, p_person_limit: LOU_AT_ONCE_PERSON, p_workspace_limit: LOU_AT_ONCE_WORKSPACE }],
    ]);
  });

  it("is busy when the database lets nobody in, and unknown for anything it cannot read", async () => {
    await expect(louBegin(database(() => ({ data: null, error: null })).db, COMPANY, SAM)).resolves.toEqual({ allowed: false, why: "busy" });
    for (const answer of [{ data: null, error: { message: "down" } }, { data: ID, error: { message: "down" } }, { data: "yes", error: null }, { data: true, error: null }, { data: [ID], error: null }, { error: null }]) {
      await expect(louBegin(database(() => answer).db, COMPANY, SAM)).resolves.toEqual({ allowed: false, why: "unknown" });
    }
    const thrown = database(() => {
      throw new Error("no network");
    });
    await expect(louBegin(thrown.db, COMPANY, SAM)).resolves.toEqual({ allowed: false, why: "unknown" });
  });

  it("ends a question, and never fails for it", async () => {
    const { db, calls } = database(() => ({ data: null, error: null }));
    await expect(louEnd(db, ID)).resolves.toBe(true);
    // With nothing taken for it, nothing is settled.
    expect(calls).toEqual([["api_lou_asking_end", { p_id: ID, p_cents: null, p_day: null }]]);
    const thrown = database(() => {
      throw new Error("no network");
    });
    await expect(louEnd(thrown.db, ID)).resolves.toBe(false);
    await expect(louEnd(database(() => ({ data: null, error: { message: "down" } })).db, ID)).resolves.toBe(false);
  });

  const TAKEN = { takenCents: LOU_REQUEST_CENTS, day: "2026-12-27" };

  it("ends a question and tells the purse what it cost in the same step", async () => {
    const { db, calls } = database(() => ({ data: null, error: null }));
    await expect(louEnd(db, ID, { taken: TAKEN, spentCents: 0.4 })).resolves.toBe(true);
    expect(calls).toEqual([["api_lou_asking_end", { p_id: ID, p_cents: 0.4 - LOU_REQUEST_CENTS, p_day: "2026-12-27" }]]);
    // A cost nobody knows is all of what was taken: nothing goes back.
    for (const unknown of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const other = database(() => ({ data: null, error: null }));
      await louEnd(other.db, ID, { taken: TAKEN, spentCents: unknown });
      expect(other.calls).toEqual([["api_lou_asking_end", { p_id: ID, p_cents: 0, p_day: "2026-12-27" }]]);
    }
  });

  it("keeps on the question's row what was taken and the most it can have cost so far", async () => {
    const { db, calls } = database(() => ({ data: null, error: null }));
    const holding = louHolding(db, ID);
    await holding.holds(TAKEN, 0.9);
    // Never more than was taken, and all of it when the amount is none.
    await holding.holds(TAKEN, 50);
    await holding.holds(TAKEN, Number.NaN);
    await holding.holds(TAKEN, -1);
    expect(calls).toEqual(
      [0.9, LOU_REQUEST_CENTS, LOU_REQUEST_CENTS, LOU_REQUEST_CENTS].map((held) => [
        "api_lou_asking_holds",
        { p_id: ID, p_taken: LOU_REQUEST_CENTS, p_day: "2026-12-27", p_held: held },
      ]),
    );
    // It never fails the question.
    const thrown = database(() => {
      throw new Error("no network");
    });
    await expect(louHolding(thrown.db, ID).holds(TAKEN, 0.9)).resolves.toBeUndefined();
  });

  it("closes a question once, whatever became of it", async () => {
    // It took nothing: it is ended, with nothing to settle.
    const nothing = database(() => ({ data: null, error: null }));
    await louHolding(nothing.db, ID).close();
    expect(nothing.calls).toEqual([["api_lou_asking_end", { p_id: ID, p_cents: null, p_day: null }]]);

    // It ended and told the purse: closing does nothing more.
    const settled = database(() => ({ data: null, error: null }));
    const done = louHolding(settled.db, ID);
    await done.holds(TAKEN, 0.9);
    await expect(done.ended(TAKEN, 0.4)).resolves.toBe(true);
    await done.close();
    await done.close();
    expect(settled.calls.map(([name]) => name)).toEqual(["api_lou_asking_holds", "api_lou_asking_end"]);

    // The purse could not be told as it ended: closing tries once more, with the same cost.
    let down = true;
    const flaky = database(() => (down ? { data: null, error: { message: "down" } } : { data: null, error: null }));
    const retried = louHolding(flaky.db, ID);
    await expect(retried.ended(TAKEN, 0.4)).resolves.toBe(false);
    down = false;
    await retried.close();
    await retried.close();
    expect(flaky.calls).toEqual([
      ["api_lou_asking_end", { p_id: ID, p_cents: 0.4 - LOU_REQUEST_CENTS, p_day: "2026-12-27" }],
      ["api_lou_asking_end", { p_id: ID, p_cents: 0.4 - LOU_REQUEST_CENTS, p_day: "2026-12-27" }],
    ]);

    // Only a take is known of it: its row is left, to be cleared away and settled by what it held.
    const cut = database(() => ({ data: null, error: null }));
    const half = louHolding(cut.db, ID);
    await half.holds(TAKEN, 0.9);
    await half.close();
    expect(cut.calls.map(([name]) => name)).toEqual(["api_lou_asking_holds"]);
  });

  it("holds a small part of the smallest day's purse in questions that are still running", () => {
    expect(LOU_AT_ONCE_PERSON).toBeLessThanOrEqual(LOU_AT_ONCE_WORKSPACE);
    for (const ceiling of Object.values(LOU_CEILINGS)) {
      expect(LOU_AT_ONCE_WORKSPACE * LOU_REQUEST_CENTS).toBeLessThanOrEqual(ceiling.dayCents / 5);
    }
    // And fewer than the connections every workspace reads through together.
    expect(LOU_AT_ONCE_WORKSPACE).toBeLessThan(10);
  });
});
