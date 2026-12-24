import { describe, expect, it } from "vitest";

import { mondayOf, shiftDay, todayInZone } from "./day-keys";

describe("day keys", () => {
  it("finds the Monday of a week that ends on Sunday", () => {
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
  });

  it("moves across the end of daylight saving time", () => {
    expect(shiftDay("2026-10-31", 7)).toBe("2026-11-07");
  });

  it("today is the workspace's date, not the device's", () => {
    const lateEvening = new Date("2026-11-12T03:30:00Z");
    expect(todayInZone(lateEvening, "America/Toronto").getDate()).toBe(11);
    expect(todayInZone(lateEvening, "UTC").getDate()).toBe(12);
  });
});
