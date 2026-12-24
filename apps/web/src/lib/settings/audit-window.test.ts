import { describe, expect, it } from "vitest";

import { auditMonths, auditWindow } from "./audit-window";

const NOW = new Date(2027, 0, 5, 15, 30);

describe("the audit log's window", () => {
  it("offers every month the log can hold, across a new year", () => {
    const months = auditMonths(NOW);
    expect(months).toHaveLength(13);
    expect(months.slice(0, 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
    expect(months.at(-1)).toBe("2026-01");
  });

  it("covers a whole month on the reader's clock", () => {
    expect(auditWindow("2026-12", NOW)).toEqual({
      since: new Date(2026, 11, 1).toISOString(),
      until: new Date(2027, 0, 1).toISOString(),
    });
  });

  it("counts today as one of the last 7 days", () => {
    expect(auditWindow("7d", NOW)).toEqual({ since: new Date(2026, 11, 30).toISOString() });
  });

  it("shows everything for no choice, or one that makes no sense", () => {
    for (const when of [null, "2019-01", "2026-13", "yesterday"]) {
      expect(auditWindow(when, NOW)).toEqual({});
    }
  });
});
