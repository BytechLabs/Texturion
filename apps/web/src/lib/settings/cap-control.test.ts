import { describe, expect, it } from "vitest";

import {
  capSegments,
  normalizeMultiplier,
} from "./cap-control";

describe(normalizeMultiplier, () => {
  it("passes numbers through and parses Postgres numeric strings", () => {
    expect(normalizeMultiplier(3)).toBe(3);
    expect(normalizeMultiplier("3.00")).toBe(3);
    expect(normalizeMultiplier("2.5")).toBe(2.5);
  });

  it("resolves null/undefined/garbage to the 10× ceiling, like the API clamp", () => {
    expect(normalizeMultiplier(null)).toBe(10);
    expect(normalizeMultiplier(undefined)).toBe(10);
    expect(normalizeMultiplier("not-a-number")).toBe(10);
    expect(normalizeMultiplier(-1)).toBe(10);
  });

  it("clamps anything above the DB CHECK ceiling down to 10", () => {
    expect(normalizeMultiplier(25)).toBe(10);
    expect(normalizeMultiplier("11")).toBe(10);
  });
});

describe(capSegments, () => {
  it("mirrors the API: round(included × multiplier)", () => {
    expect(capSegments(500, 3)).toBe(1500);
    expect(capSegments(500, 2.5)).toBe(1250);
    expect(capSegments(2500, 2)).toBe(5000);
  });

  it("resolves a legacy null to the 10× ceiling — never unlimited", () => {
    expect(capSegments(500, null)).toBe(5000);
    expect(capSegments(2500, null)).toBe(25_000);
  });
});
