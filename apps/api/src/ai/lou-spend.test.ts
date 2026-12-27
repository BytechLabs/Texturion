import { describe, expect, it, vi } from "vitest";

import { PLAN_IDS } from "../billing/plans";
import type { PlanId } from "../billing/plans";
import type { getDb } from "../db";
import { LOU_PRICE_LIMIT_CENTS } from "./lou-model";
import { LOU_CEILINGS, LOU_REQUEST_CENTS, louSettle, louTake } from "./lou-spend";

const COMPANY = "10000000-0000-4000-8000-0000000000a1";

interface Call {
  readonly name: string;
  readonly args: Record<string, unknown>;
}

/** A purse that answers every call with `answer`, or throws it when it is an Error. */
function purse(answer: { data: unknown; error: unknown } | Error) {
  const calls: Call[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { db: { rpc } as unknown as ReturnType<typeof getDb>, calls };
}

const took = (allowed: unknown, day: unknown = 3, month: unknown = 3) => ({
  data: [{ allowed, day_cents: day, month_cents: month, taken_on: "2026-12-27" }],
  error: null,
});

describe("the ceilings", () => {
  it("has one for every plan, and a month is more than a day and less than a month of full days", () => {
    expect(Object.keys(LOU_CEILINGS).toSorted()).toEqual([...PLAN_IDS].toSorted());
    for (const plan of PLAN_IDS) {
      const { dayCents, monthCents } = LOU_CEILINGS[plan];
      expect(dayCents).toBeGreaterThan(0);
      expect(monthCents).toBeGreaterThan(dayCents);
      expect(monthCents).toBeLessThan(dayCents * 31);
      // A day holds many requests, so the last one of a day is never most of it.
      expect(dayCents / LOU_REQUEST_CENTS).toBeGreaterThanOrEqual(20);
    }
  });

  it("promises a month of Lou for no more than fifteen dollars on the dearest plan", () => {
    expect(Math.max(...PLAN_IDS.map((plan) => LOU_CEILINGS[plan].monthCents))).toBeLessThanOrEqual(1500);
  });

  it("holds one request to a few cents, far under the price of a million tokens", () => {
    expect(LOU_REQUEST_CENTS).toBeGreaterThan(0);
    expect(LOU_REQUEST_CENTS).toBeLessThan(LOU_PRICE_LIMIT_CENTS / 10);
  });
});

describe("taking for a request", () => {
  it("asks the purse with the plan's ceilings and takes what it was told to", async () => {
    const { db, calls } = purse(took(true));
    await expect(louTake(db, COMPANY, "starter")).resolves.toEqual({ allowed: true, takenCents: LOU_REQUEST_CENTS, day: "2026-12-27" });
    expect(calls).toEqual([
      {
        name: "api_lou_spend_take",
        args: {
          p_company_id: COMPANY,
          p_cents: LOU_REQUEST_CENTS,
          p_day_limit: LOU_CEILINGS.starter.dayCents,
          p_month_limit: LOU_CEILINGS.starter.monthCents,
        },
      },
    ]);
    const pro = purse(took(true));
    await louTake(pro.db, COMPANY, "pro", 1.5);
    expect(pro.calls[0]?.args).toMatchObject({ p_cents: 1.5, p_day_limit: LOU_CEILINGS.pro.dayCents });
  });

  it("reads a purse that answers with one row and not a list", async () => {
    const { db } = purse({ data: { allowed: true, day_cents: 3, month_cents: 3, taken_on: "2026-12-27" }, error: null });
    await expect(louTake(db, COMPANY, "pro")).resolves.toMatchObject({ allowed: true, day: "2026-12-27" });
  });

  it.each([undefined, null, "", "yesterday", "2026-12-27T00:00:00Z", 20_261_227])(
    "does not go ahead when the purse took it and gave %s for the day",
    async (day) => {
      const { db } = purse({ data: [{ allowed: true, day_cents: 3, month_cents: 3, taken_on: day }], error: null });
      await expect(louTake(db, COMPANY, "pro")).resolves.toEqual({ allowed: false, why: "unknown" });
    },
  );

  it("says the day is used up when the month still has room", async () => {
    const { db } = purse(took(false, 74, 120));
    await expect(louTake(db, COMPANY, "starter")).resolves.toEqual({ allowed: false, why: "day" });
  });

  it("says the month is used up when that is what is in the way, numbers as text or not", async () => {
    const { db } = purse(took(false, 10, 499));
    await expect(louTake(db, COMPANY, "starter")).resolves.toEqual({ allowed: false, why: "month" });
    const text = purse(took(false, "10.000000", "498.500000"));
    await expect(louTake(text.db, COMPANY, "starter")).resolves.toEqual({ allowed: false, why: "month" });
  });

  it.each([
    ["an error from the purse", { data: null, error: { message: "busy" } }],
    ["a purse that throws", new Error("no connection")],
    ["no row", { data: [], error: null }],
    ["nothing at all", { data: null, error: null }],
    ["a row that does not say", { data: [{ day_cents: 0, month_cents: 0 }], error: null }],
    ["yes as a word", took("true")],
    ["yes as a number", took(1)],
  ])("says no on %s", async (_, answer) => {
    const { db } = purse(answer);
    await expect(louTake(db, COMPANY, "pro")).resolves.toEqual({ allowed: false, why: "unknown" });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("says no without asking when the amount is %s", async (cents) => {
    const { db, calls } = purse(took(true));
    await expect(louTake(db, COMPANY, "pro", cents)).resolves.toEqual({ allowed: false, why: "unknown" });
    expect(calls).toHaveLength(0);
  });

  it.each(["enterprise", "", "toString", "__proto__"])("says no without asking for a plan there is none of: %s", async (plan) => {
    const { db, calls } = purse(took(true));
    await expect(louTake(db, COMPANY, plan as PlanId)).resolves.toEqual({ allowed: false, why: "unknown" });
    expect(calls).toHaveLength(0);
  });
});

describe("settling after a request", () => {
  const TAKEN = { takenCents: 3, day: "2026-12-27" };

  it("puts back what was not spent", async () => {
    const { db, calls } = purse({ data: null, error: null });
    await expect(louSettle(db, COMPANY, TAKEN, 0.25)).resolves.toBe(true);
    expect(calls).toEqual([{ name: "api_lou_spend_settle", args: { p_company_id: COMPANY, p_cents: -2.75, p_day: "2026-12-27" } }]);
  });

  it("counts what a request cost beyond what was taken", async () => {
    const { db, calls } = purse({ data: null, error: null });
    await louSettle(db, COMPANY, TAKEN, 3.5);
    expect(calls[0]?.args).toEqual({ p_company_id: COMPANY, p_cents: 0.5, p_day: "2026-12-27" });
  });

  it("settles on the day the request was taken, whatever today is", async () => {
    const { db, calls } = purse({ data: null, error: null });
    await louSettle(db, COMPANY, { takenCents: 3, day: "2026-11-30" }, 1);
    expect(calls[0]?.args).toMatchObject({ p_day: "2026-11-30" });
  });

  it("asks nothing when the request cost exactly what was taken", async () => {
    const { db, calls } = purse({ data: null, error: null });
    await expect(louSettle(db, COMPANY, TAKEN, 3)).resolves.toBe(true);
    expect(calls).toHaveLength(0);
  });

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("puts nothing back when what was spent is %s", async (spent) => {
    const { db, calls } = purse({ data: null, error: null });
    await expect(louSettle(db, COMPANY, TAKEN, spent)).resolves.toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("says so when the purse could not be told, and does not throw", async () => {
    const failed = purse({ data: null, error: { message: "busy" } });
    await expect(louSettle(failed.db, COMPANY, TAKEN, 1)).resolves.toBe(false);
    const thrown = purse(new Error("no connection"));
    await expect(louSettle(thrown.db, COMPANY, TAKEN, 1)).resolves.toBe(false);
  });
});
