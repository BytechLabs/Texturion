import { describe, expect, it } from "vitest";

import rows from "../data/app-limits.json" with { type: "json" };
import { API_KEY_CAP, API_KEY_REQUESTS_PER_MINUTE } from "./api-keys";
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
      /on a step/,
    ],
    [
      "an edge limit by the day that a row could change",
      [sample({ counted_in: "edge", per: "day", starts_at: 60, highest: 300 })],
      /only a limit by the minute has steps/,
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
        for (const inFirst14Days of [false, true]) {
          const { value } = effectiveAppLimit(limit, row, { inFirst14Days });
          expect(Number.isSafeInteger(value), `${limit.id} with ${String(row)}`).toBe(true);
          expect(value, `${limit.id} with ${String(row)}`).toBeGreaterThanOrEqual(0);
          expect(value, `${limit.id} with ${String(row)}`).toBeLessThanOrEqual(top);
        }
      }
    }
  });

  it("is the starting value with no row, and with a row that cannot be read", () => {
    const limit = appLimit("app_texts");
    expect(effectiveAppLimit(limit)).toEqual({ value: 200, row: "none" });
    expect(effectiveAppLimit(limit, null)).toEqual({ value: 200, row: "none" });
    for (const row of ["1000", Number.NaN, -5, 2.5, {}, true]) {
      expect(effectiveAppLimit(limit, row)).toEqual({ value: 200, row: "ignored" });
    }
  });

  it("is cut back to the highest value and says so", () => {
    expect(effectiveAppLimit(appLimit("app_texts"), 5000)).toEqual({ value: 1000, row: "cut_back" });
  });

  it("can be lowered, as far as nothing", () => {
    expect(effectiveAppLimit(appLimit("app_texts"), 40)).toEqual({ value: 40, row: "used" });
    expect(effectiveAppLimit(appLimit("app_texts"), 0)).toEqual({ value: 0, row: "used" });
  });

  it("does not move when it is fixed", () => {
    const fixed = APP_LIMITS.filter((limit) => limit.highest === "fixed");
    expect(fixed.length).toBeGreaterThan(0);
    for (const limit of fixed) {
      for (const row of [0, 1, limit.starts_at, limit.starts_at + 1, 1e6]) {
        expect(effectiveAppLimit(limit, row)).toEqual({ value: limit.starts_at, row: "ignored" });
      }
    }
  });

  it("takes only a step where it is counted at the edge", () => {
    const limit = appLimit("connection_requests");
    expect(effectiveAppLimit(limit, 300)).toEqual({ value: 300, row: "used" });
    expect(effectiveAppLimit(limit, 10)).toEqual({ value: 10, row: "used" });
    expect(effectiveAppLimit(limit, 600)).toEqual({ value: 300, row: "cut_back" });
    expect(effectiveAppLimit(limit, 120)).toEqual({ value: 60, row: "ignored" });
    expect(effectiveAppLimit(limit, 0)).toEqual({ value: 60, row: "ignored" });
  });

  it("gives a company in its first 14 days the lower number, and never more than a row allows", () => {
    const limit = appLimit("app_texts");
    const early = { inFirst14Days: true };
    expect(effectiveAppLimit(limit, undefined, early).value).toBe(50);
    expect(effectiveAppLimit(limit, 1000, early).value).toBe(50);
    expect(effectiveAppLimit(limit, 20, early).value).toBe(20);
    const without = APP_LIMITS.find((entry) => entry.first_14_days === undefined)!;
    expect(effectiveAppLimit(without, undefined, early).value).toBe(without.starts_at);
  });
});
