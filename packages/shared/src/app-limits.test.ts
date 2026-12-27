import { describe, expect, it } from "vitest";

import rows from "../data/app-limits.json" with { type: "json" };
import { API_KEY_CAP, API_KEY_REQUESTS_PER_MINUTE } from "./api-keys";
import type { AppLimit } from "./app-limits";
import {
  APP_LIMITS,
  appLimit,
  appLimitProblems,
  EDGE_STEPS_PER_MINUTE,
  effectiveAppLimit,
} from "./app-limits";
import {
  WEBHOOK_AUTO_DISABLE_AFTER_CONSECUTIVE_FAILURES,
  WEBHOOK_ENDPOINT_CAP,
  WEBHOOK_RETRY_SCHEDULE_SECONDS,
  WEBHOOK_TIMEOUT_MS,
} from "./webhook-events";

const established = { inFirst14Days: false };
const early = { inFirst14Days: true };

const sample = (changes: Record<string, unknown> = {}) => ({
  id: "sample_limit",
  unit: "texts",
  per: "day",
  starts_at: 200,
  highest: 1000,
  counted_for: "app",
  counted_in: "database",
  ...changes,
});

describe("the list of limits", () => {
  it("keeps to the floor", () => {
    expect(appLimitProblems(rows)).toEqual([]);
    expect(APP_LIMITS).toHaveLength(rows.length);
  });

  it("agrees with the limits the product already has", () => {
    expect(appLimit("connection_requests").starts_at).toBe(API_KEY_REQUESTS_PER_MINUTE);
    expect(appLimit("company_apps").starts_at).toBe(API_KEY_CAP);
    expect(appLimit("company_webhook_addresses").starts_at).toBe(WEBHOOK_ENDPOINT_CAP);
    expect(appLimit("event_tries").starts_at).toBe(WEBHOOK_RETRY_SCHEDULE_SECONDS.length + 1);
    expect(appLimit("event_try_seconds").starts_at).toBe(WEBHOOK_TIMEOUT_MS / 1000);
    expect(appLimit("address_failures_in_a_row").starts_at).toBe(
      WEBHOOK_AUTO_DISABLE_AFTER_CONSECUTIVE_FAILURES,
    );
  });

  it("never lets one app text more than its company, or a new company more than an old one", () => {
    const app = appLimit("app_texts");
    const company = appLimit("company_app_texts");
    expect(app.starts_at).toBeLessThanOrEqual(company.starts_at);
    expect(app.first_14_days).toBeLessThanOrEqual(company.first_14_days!);
    expect(appLimit("app_text_burst").starts_at).toBeLessThanOrEqual(
      appLimit("company_text_burst").starts_at,
    );
  });

  it("throws for a limit that is not in the list, since none would mean unlimited", () => {
    expect(() => appLimit("no_such_limit")).toThrow(/no such limit/);
  });
});

describe("what the floor refuses in the list", () => {
  it.each([
    ["nothing at all", undefined, /empty or unreadable/],
    ["an empty list", [], /empty or unreadable/],
    ["a limit with no number", [sample({ starts_at: undefined })], /starts_at/],
    ["a limit of zero to start with", [sample({ starts_at: 0 })], /starts_at/],
    ["a limit with no highest value", [sample({ highest: undefined })], /highest/],
    ["no limit, spelled as null", [sample({ highest: null })], /highest/],
    ["a field nobody defined", [sample({ unlimited: true })], /not a limit/],
    ["a highest value below the start", [sample({ highest: 100 })], /starts above its highest/],
    ["more for a new company", [sample({ first_14_days: 500 })], /new company more/],
    ["the same limit twice", [sample(), sample()], /listed twice/],
    [
      "a bound in code that a row could change",
      [sample({ counted_in: "code" })],
      /no row can change it/,
    ],
    [
      "an edge limit off its steps",
      [sample({ counted_in: "edge", per: "minute", starts_at: 60, highest: 500 })],
      /must be a step/,
    ],
    [
      "an edge limit by the day that a row could change",
      [sample({ counted_in: "edge", per: "day", starts_at: 60, highest: 300 })],
      /only a limit by the minute has steps/,
    ],
    [
      "a fixed edge limit off the steps",
      [sample({ counted_in: "edge", per: "minute", starts_at: 45, highest: "fixed" })],
      /must be a step/,
    ],
    [
      "an edge limit whose number for a new company is off the steps",
      [sample({ counted_in: "edge", per: "minute", starts_at: 60, highest: 300, first_14_days: 30 })],
      /must be a step/,
    ],
  ])("%s", (_name, list, problem) => {
    expect(appLimitProblems(list).join("; ")).toMatch(problem);
  });
});

describe("the number a limit has, whatever a row says", () => {
  const hostile: unknown[] = [
    undefined,
    null,
    -1,
    0,
    -0,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 2,
    1e12,
    "600",
    "",
    true,
    {},
    [],
    { value: 5 },
  ];

  it("is always a whole number from zero to the highest value", () => {
    for (const limit of APP_LIMITS) {
      const top = limit.highest === "fixed" ? limit.starts_at : limit.highest;
      const tried = [...hostile, top, top + 1, limit.starts_at, ...EDGE_STEPS_PER_MINUTE];
      for (const row of tried) {
        for (const company of [established, early, undefined, null, {}]) {
          const { value } = effectiveAppLimit(limit.id, row, company as { inFirst14Days: boolean });
          expect(Number.isSafeInteger(value), `${limit.id} with ${String(row)}`).toBe(true);
          expect(Object.is(value, -0), `${limit.id} with ${String(row)}`).toBe(false);
          expect(value, `${limit.id} with ${String(row)}`).toBeGreaterThanOrEqual(0);
          expect(value, `${limit.id} with ${String(row)}`).toBeLessThanOrEqual(top);
        }
      }
    }
  });

  it("is the starting value with no row, and with a row that cannot be read", () => {
    const limit = appLimit("app_texts");
    expect(effectiveAppLimit(limit.id, undefined, established)).toEqual({ value: 200, row: "none" });
    expect(effectiveAppLimit(limit.id, null, established)).toEqual({ value: 200, row: "none" });
    for (const row of ["1000", Number.NaN, -5, 2.5, {}, true]) {
      expect(effectiveAppLimit(limit.id, row, established)).toEqual({ value: 200, row: "ignored" });
    }
  });

  it("is cut back to the highest value and says so", () => {
    expect(effectiveAppLimit("app_texts", 5000, established)).toEqual({ value: 1000, row: "cut_back" });
  });

  it("can be lowered, as far as nothing", () => {
    expect(effectiveAppLimit("app_texts", 40, established)).toEqual({ value: 40, row: "used" });
    expect(effectiveAppLimit("app_texts", 0, established)).toEqual({ value: 0, row: "used" });
    expect(Object.is(effectiveAppLimit("app_texts", -0, established).value, 0)).toBe(true);
  });

  it("does not move when it is fixed", () => {
    const fixed = APP_LIMITS.filter((limit) => limit.highest === "fixed");
    expect(fixed.length).toBeGreaterThan(0);
    for (const limit of fixed) {
      for (const row of [0, 1, limit.starts_at, limit.starts_at + 1, 1e6]) {
        expect(effectiveAppLimit(limit.id, row, established)).toEqual({ value: limit.starts_at, row: "ignored" });
      }
    }
  });

  it("takes only a step where it is counted at the edge", () => {
    const limit = appLimit("connection_requests");
    expect(effectiveAppLimit(limit.id, 300, established)).toEqual({ value: 300, row: "used" });
    expect(effectiveAppLimit(limit.id, 10, established)).toEqual({ value: 10, row: "used" });
    expect(effectiveAppLimit(limit.id, 600, established)).toEqual({ value: 300, row: "cut_back" });
    expect(effectiveAppLimit(limit.id, 120, established)).toEqual({ value: 60, row: "ignored" });
    expect(effectiveAppLimit(limit.id, 0, established)).toEqual({ value: 60, row: "ignored" });
  });

  it("gives a company in its first 14 days the lower number, and never more than a row allows", () => {
    const limit = appLimit("app_texts");
    expect(effectiveAppLimit(limit.id, undefined, early).value).toBe(50);
    expect(effectiveAppLimit(limit.id, 1000, early).value).toBe(50);
    expect(effectiveAppLimit(limit.id, 20, early).value).toBe(20);
    const without = APP_LIMITS.find((entry) => entry.first_14_days === undefined)!;
    expect(effectiveAppLimit(without.id, undefined, early).value).toBe(without.starts_at);
  });
});

describe("what the limit function does not take on trust", () => {
  it("counts a company as new unless it is told otherwise", () => {
    const limit = appLimit("company_app_texts");
    const unknown = [undefined, null, {}, { inFirst14Days: undefined }, { inFirst14Days: null }, { inFirst14Days: "false" }, { inFirst14Days: 0 }];
    for (const company of unknown) {
      expect(
        effectiveAppLimit(limit.id, undefined, company as unknown as { inFirst14Days: boolean }).value,
        JSON.stringify(company),
      ).toBe(100);
    }
    expect(effectiveAppLimit(limit.id, undefined, established).value).toBe(500);
  });

  it("reads the highest value from the list, never from the caller", () => {
    const list = APP_LIMITS as AppLimit[];
    const index = list.findIndex((limit) => limit.id === "app_texts");
    const real = list[index];
    const broken: Record<string, unknown>[] = [
      { highest: undefined },
      { highest: "unlimited" },
      { highest: null },
      { starts_at: undefined },
      { starts_at: Number.POSITIVE_INFINITY },
      { highest: 100 },
      { unlimited: true },
    ];
    for (const change of broken) {
      list[index] = { ...real, ...change };
      try {
        expect(() => effectiveAppLimit("app_texts", 999_999, established), JSON.stringify(change)).toThrow(/not a limit/);
      } finally {
        list[index] = real;
      }
    }
    expect(effectiveAppLimit("app_texts", 999_999, established)).toEqual({ value: 1000, row: "cut_back" });
    expect(() => effectiveAppLimit("no_such_limit", 5, established)).toThrow(/no such limit/);
    expect(() =>
      effectiveAppLimit({ ...real, highest: 9_000_000_000 } as never, 8_000_000_000, established),
    ).toThrow(/no such limit/);
  });
});
