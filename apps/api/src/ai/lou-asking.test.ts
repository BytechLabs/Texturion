import { describe, expect, it } from "vitest";

import { LOU_AT_ONCE_PERSON, LOU_AT_ONCE_WORKSPACE, louBegin, louEnd } from "./lou-asking";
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
    await louEnd(db, ID);
    expect(calls).toEqual([["api_lou_asking_end", { p_id: ID }]]);
    const thrown = database(() => {
      throw new Error("no network");
    });
    await expect(louEnd(thrown.db, ID)).resolves.toBeUndefined();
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
