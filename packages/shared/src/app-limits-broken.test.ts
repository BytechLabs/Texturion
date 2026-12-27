/**
 * The list of limits is checked in the build. This is the second line: what
 * the code answers if a broken list reached it anyway.
 */
import { describe, expect, it, vi } from "vitest";

import { APP_LIMITS, appLimit, appLimitProblems, effectiveAppLimit } from "./app-limits";

const sound = vi.hoisted(() => ({
  id: "app_texts",
  unit: "texts",
  per: "day",
  starts_at: 200,
  highest: 1000,
  counted_for: "app",
  counted_in: "database",
}));

vi.mock("../data/app-limits.json", () => ({
  default: [
    sound,
    { ...sound, id: "no_highest", highest: undefined },
    { ...sound, id: "unlimited_word", highest: "unlimited" },
    { ...sound, id: "null_highest", highest: null },
    { ...sound, id: "no_start", starts_at: undefined },
    { ...sound, id: "endless_start", starts_at: Number.POSITIVE_INFINITY },
    { ...sound, id: "upside_down", highest: 100 },
    { ...sound, id: "extra_field", unlimited: true },
    { ...sound, id: "huge", starts_at: 5_000_000.5, highest: "fixed" },
  ],
}));


const established = { inFirst14Days: false };

describe("a broken list of limits", () => {
  it("is what this file is reading", () => {
    expect(APP_LIMITS).toHaveLength(9);
    expect(appLimitProblems(APP_LIMITS).length).toBeGreaterThan(5);
  });

  it("throws for an entry that is not a limit instead of answering", () => {
    for (const { id } of APP_LIMITS.slice(1)) {
      expect(() => appLimit(id), id).toThrow(/not a limit/);
      expect(() => effectiveAppLimit(id, 999_999, established), id).toThrow(/not a limit/);
      expect(() => effectiveAppLimit(id, undefined, established), id).toThrow(/not a limit/);
    }
  });

  it("still answers for the one sound entry", () => {
    expect(effectiveAppLimit("app_texts", 999_999, established)).toEqual({ value: 1000, row: "cut_back" });
  });
});
