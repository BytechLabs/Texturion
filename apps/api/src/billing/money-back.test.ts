import { describe, expect, it } from "vitest";

import { moneyBackOf } from "./money-back";

const STARTED = "2026-03-01T12:00:00+00:00";
const UNTIL = "2026-03-31T12:00:00.000Z";

function on(day: string, extra: Record<string, unknown> = {}) {
  return moneyBackOf(
    { subscription_started_at: STARTED, subscription_start_approximate: false, money_back_asked_at: null, ...extra },
    Date.parse(day),
  );
}

describe(moneyBackOf, () => {
  it("is open for 30 days from the first payment", () => {
    expect(on("2026-03-01T12:00:01Z")).toEqual({ until: UNTIL, asked_at: null });
    expect(on("2026-03-31T11:59:59Z")).toEqual({ until: UNTIL, asked_at: null });
    expect(on("2026-03-31T12:00:00Z")).toBeNull();
  });

  it("is not offered to somebody who never paid, or whose first payment we only guessed", () => {
    expect(on("2026-03-02T12:00:00Z", { subscription_started_at: null })).toBeNull();
    expect(on("2026-03-02T12:00:00Z", { subscription_start_approximate: true })).toBeNull();
  });

  it("keeps saying it was asked for after the 30 days, and then stops", () => {
    const asked = { money_back_asked_at: "2026-03-30T09:00:00+00:00" };
    expect(on("2026-04-05T12:00:00Z", asked)).toEqual({ until: UNTIL, asked_at: "2026-03-30T09:00:00.000Z" });
    expect(on("2026-04-29T09:00:00Z", asked)).toBeNull();
  });
});
