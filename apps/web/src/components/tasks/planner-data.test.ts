import { describe, expect, it } from "vitest";

import { addMinutes, changeFor, minutesBetween, mondayOf, nextWorkingDay, shiftDay, usualTimes } from "./planner-data";
import type { PlannerBooking, PlannerPerson, PlannerTask, PlannerWeek } from "./planner-data";

const DAYS = ["2026-12-21", "2026-12-22", "2026-12-23"];

function person(id: string, days: Partial<PlannerPerson["days"]> = {}): PlannerPerson {
  const usual = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
  return { id, name: id, hours: {}, own_hours: false, days: { ...usual, ...days } as PlannerPerson["days"] };
}

function task(id: string, minutes: number | null = null): PlannerTask {
  return { id, title: id, due: null, done: false, booked: false, minutes, assignee_ids: [] };
}

function booking(id: string, fields: Partial<PlannerBooking> = {}): PlannerBooking {
  return { id, task_id: "paint", assignee_id: "sam", date: "2026-12-22", start: "09:00", end: "11:00", warning: null, ...fields };
}

function week(bookings: PlannerBooking[] = [], people = [person("sam"), person("mia")]): PlannerWeek {
  return { today: "2026-12-21", days: DAYS, people, tasks: [task("paint", 90), task("quote")], bookings, more_tasks: false };
}

const times = { start: "08:00", end: "17:00" };

describe("planner dates", () => {
  it("starts every week on Monday, across a month and a clock change", () => {
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
    expect(shiftDay("2026-10-31", 7)).toBe("2026-11-07");
  });

  it("keeps the length of an overnight booking", () => {
    expect(minutesBetween("22:00", "02:00")).toBe(240);
    expect(addMinutes("23:00", 240)).toBe("03:00");
  });
});

describe("what a booking starts with", () => {
  it("begins when the person is next free, for as long as the task takes", () => {
    const busy = week([], [person("sam", { "2026-12-22": { off: false, start: "08:00", end: "17:00", free: "13:00" } })]);
    expect(usualTimes(busy, task("paint", 90), "sam", ["2026-12-22"])).toEqual({ start: "13:00", end: "14:30" });
    expect(usualTimes(busy, undefined, "sam", ["2026-12-22"])).toEqual({ start: "13:00", end: "15:00" });
  });

  it("takes whole working days once there are several", () => {
    expect(usualTimes(week(), task("paint", 90), "sam", ["2026-12-23", "2026-12-22"])).toEqual(times);
  });

  it("skips days off and a day that is already over", () => {
    const people = [person("sam", {
      "2026-12-21": { off: false, start: "08:00", end: "17:00", free: "17:30" },
      "2026-12-22": { off: true, start: "08:00", end: "17:00", free: "08:00" },
    })];
    expect(nextWorkingDay(week([], people), "sam", "2026-12-21")).toBe("2026-12-23");
  });
});

describe("what a save sends", () => {
  it("books everybody on every day", () => {
    const { save, remove } = changeFor(week(), { taskId: "paint", assigneeIds: ["sam", "mia"], dates: ["2026-12-22", "2026-12-23"], ...times });
    expect(save.map(({ assignee_id, date }) => `${assignee_id} ${date}`))
      .toEqual(["sam 2026-12-22", "mia 2026-12-22", "sam 2026-12-23", "mia 2026-12-23"]);
    expect(new Set(save.map(({ id }) => id)).size).toBe(4);
    expect(remove).toEqual([]);
  });

  it("changes a booking the person already has that day instead of adding another", () => {
    const { save } = changeFor(week([booking("b1")]), { taskId: "paint", assigneeIds: ["sam"], dates: ["2026-12-22"], ...times });
    expect(save).toMatchObject([{ id: "b1", ...times }]);
  });

  it("moves the booking being edited", () => {
    const editing = booking("b1");
    const choice = { taskId: "paint", assigneeIds: ["mia"], dates: ["2026-12-23"], ...times };
    expect(changeFor(week([editing]), choice, editing)).toMatchObject({ save: [{ id: "b1", assignee_id: "mia", date: "2026-12-23" }], remove: [] });
  });

  it("removes the booking being edited when its new place was already taken", () => {
    const editing = booking("b1");
    const other = booking("b2", { date: "2026-12-23" });
    const choice = { taskId: "paint", assigneeIds: ["sam"], dates: ["2026-12-23"], ...times };
    expect(changeFor(week([editing, other]), choice, editing)).toMatchObject({ save: [{ id: "b2" }], remove: ["b1"] });
  });
});
