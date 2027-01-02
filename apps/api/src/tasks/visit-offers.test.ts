import { describe, expect, it } from "vitest";

import type { DispatchTask, StoredPlan } from "./dispatch";
import { offeredInstants, offerExpiresAt, shownTimes, suggestedTimes } from "./visit-offers";

/** Monday to Sunday twice, 8 to 5 in Los Angeles, weekends off. It is Monday at 6. */
const DATES = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const ZONE = "America/Los_Angeles";
const NOW = Date.parse("2026-12-07T14:00:00Z");
const [, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = DATES;
const NEXT_MONDAY = "2026-12-14";
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T08:00:00Z`) + hour * 3_600_000).toISOString();
const taken = (assignee_id: string, date: string, from: number, to: number) =>
  ({ assignee_id, starts_at: at(date, from), ends_at: at(date, to) });

function plan(fields: Partial<DispatchTask> = {}, hasHours = true): StoredPlan {
  return {
    timezone: ZONE, revision: 0, queue_truncated: false, blocks: [],
    members: ["mia", "sam"].map((id) => ({ id, name: id })),
    days: DATES.map((date, index) => {
      const closed = hasHours && index % 7 > 4;
      const hours = closed || !hasHours ? null : { from: at(date, 8), to: at(date, 17) };
      return { date, start: at(date, 0), end: at(date, 24), closed, opens_at: hours?.from ?? null, closes_at: hours?.to ?? null };
    }),
    tasks: [{
      id: "heater", title: "Water heater", due_on: null, due_at: null, dispatch_estimate: null, windows: [], assigned_user_id: null,
      address: null, lat: null, lng: null, updated_at: "2026-12-01T00:00:00Z", done: false, scheduled_count: 0, ...fields,
    }],
  };
}

function suggested(busy: ReturnType<typeof taken>[] = [], people = ["sam"], stored = plan(), minutes?: number) {
  const times = suggestedTimes(stored, busy, { taskId: "heater", people, minutes }, NOW);
  return shownTimes(times, people, busy, ZONE).map((time) => `${time.date} ${time.start}-${time.end}${time.busy ? " taken" : ""}`);
}

describe(suggestedTimes, () => {
  it("offers three different days from tomorrow on, one of them after lunch", () => {
    expect(suggested()).toEqual([`${TUESDAY} 08:00-10:00`, `${WEDNESDAY} 13:00-15:00`, `${THURSDAY} 08:00-10:00`]);
    expect(suggested([], ["sam"], plan({}, false))).toEqual(suggested());
  });

  it("keeps clear of everything the people going already have", () => {
    const busy = [taken("sam", TUESDAY, 8, 17), taken("mia", WEDNESDAY, 8, 12), taken("sam", THURSDAY, 13, 17)];
    expect(suggested(busy)).toEqual([`${WEDNESDAY} 08:00-10:00`, `${THURSDAY} 08:00-10:00`, `${FRIDAY} 08:00-10:00`]);
    expect(suggested(busy, ["mia", "sam"])[0]).toBe(`${WEDNESDAY} 12:00-14:00`);
    // Somebody is free, and nobody was chosen yet.
    expect(suggested(busy, [])[0]).toBe(`${TUESDAY} 08:00-10:00`);
  });

  it("is as long as the task takes, or as somebody says", () => {
    expect(suggested([], ["sam"], plan({ dispatch_estimate: 60 }))[0]).toBe(`${TUESDAY} 08:00-09:00`);
    expect(suggested([], ["sam"], plan(), 240)[1]).toBe(`${WEDNESDAY} 13:00-17:00`);
  });

  it("still has times to change when nobody has room, and says they are taken", () => {
    const full = DATES.map((date) => taken("sam", date, 0, 24));
    expect(suggested(full)).toEqual([TUESDAY, WEDNESDAY, THURSDAY].map((date) => `${date} 08:00-10:00 taken`));
  });
});

describe(offeredInstants, () => {
  const time = (date: string, start: string, end: string) => ({ date, start, end });
  const chosen = (...times: ReturnType<typeof time>[]) => offeredInstants(times, ZONE, NOW);

  it("puts the soonest first, so the numbers never surprise", () => {
    expect(chosen(time(FRIDAY, "09:00", "11:00"), time(TUESDAY, "13:00", "14:00")))
      .toEqual([{ starts_at: at(TUESDAY, 13), ends_at: at(TUESDAY, 14) }, { starts_at: at(FRIDAY, 9), ends_at: at(FRIDAY, 11) }]);
  });

  it.each([
    ["twice the same", time(TUESDAY, "09:00", "11:00"), time(TUESDAY, "09:00", "10:00")],
    ["too soon", time(DATES[0], "07:30", "09:00"), time(TUESDAY, "09:00", "10:00")],
    ["over", time("2026-12-01", "09:00", "10:00"), time(TUESDAY, "09:00", "10:00")],
    ["too far off", time("2027-06-01", "09:00", "10:00"), time(TUESDAY, "09:00", "10:00")],
    ["backwards", time(FRIDAY, "11:00", "09:00"), time(TUESDAY, "09:00", "10:00")],
    ["too long", time(FRIDAY, "06:00", "19:00"), time(TUESDAY, "09:00", "10:00")],
  ])("refuses times that are %s", (_, first, second) => {
    expect(chosen(first, second)).toBeNull();
  });

  it("ends after three days, or two hours before the last time", () => {
    const times = (date: string) => [{ starts_at: at(TUESDAY, 9), ends_at: at(TUESDAY, 10) }, { starts_at: at(date, 9), ends_at: at(date, 10) }];
    expect(offerExpiresAt(times(NEXT_MONDAY), NOW)).toBe(new Date(NOW + 3 * 86_400_000).toISOString());
    expect(offerExpiresAt(times(WEDNESDAY), NOW)).toBe(at(WEDNESDAY, 7));
  });
});
