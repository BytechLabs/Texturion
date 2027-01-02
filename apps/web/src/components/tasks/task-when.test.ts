import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { Task } from "@/lib/api/types";

import { dueBeforeVisit, formatWhen, groupTasks, hasVisitAhead, taskWhen } from "./task-when";

/** Wednesday 23 December 2026, 10 in the morning on this device. */
const clock = { now: new Date(2026, 11, 23, 10) };
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const task = (id: string, fields: Partial<Task> = {}) => ({ id, title: id, done: false, ...fields }) as Task;

describe(taskWhen, () => {
  it("prefers a booking still to come, then the due date, then a visit that has passed", () => {
    const due = { due_on: "2026-12-30" };
    expect(taskWhen(task("a", { ...due, scheduled_at: at(24, 9) }), clock)).toMatchObject({ day: "2026-12-24", booked: true });
    expect(taskWhen(task("a", { ...due, scheduled_at: at(21, 9) }), clock)).toMatchObject({ day: "2026-12-30", booked: false });
    expect(taskWhen(task("a", { scheduled_at: at(21, 9) }), clock)).toMatchObject({ day: "2026-12-21", booked: true });
    expect(taskWhen(task("a"), clock)).toBeNull();
  });
});

describe(hasVisitAhead, () => {
  it("lasts until the day of the visit is over", () => {
    expect(hasVisitAhead(task("a", { scheduled_at: at(24, 9) }), clock)).toBe(true);
    expect(hasVisitAhead(task("a", { scheduled_at: at(23, 8) }), clock)).toBe(true);
    expect(hasVisitAhead(task("a", { scheduled_at: at(22, 9) }), clock)).toBe(false);
    expect(hasVisitAhead(task("a", { due_on: "2026-12-30" }), clock)).toBe(false);
  });
});

describe(dueBeforeVisit, () => {
  it("names the day a visit misses, while that day can still be met", () => {
    const visit = { scheduled_at: at(28, 9) };
    expect(dueBeforeVisit(task("a", { ...visit, due_on: "2026-12-24" }), clock)).toBe("2026-12-24");
    expect(dueBeforeVisit(task("a", { ...visit, due_at: at(23, 18) }), clock)).toBe("2026-12-23");
    expect(dueBeforeVisit(task("a", { ...visit, due_on: "2026-12-28" }), clock)).toBeNull();
    expect(dueBeforeVisit(task("a", { ...visit, due_on: "2026-12-22" }), clock)).toBeNull();
    expect(dueBeforeVisit(task("a", { ...visit, due_on: "2026-12-24", done: true }), clock)).toBeNull();
    expect(dueBeforeVisit(task("a", { ...visit, due_on: "2026-12-24", repeat: {} as Task["repeat"] }), clock)).toBeNull();
    expect(dueBeforeVisit(task("a", { due_on: "2026-12-24" }), clock)).toBeNull();
  });
});

describe(groupTasks, () => {
  it("puts each task under its day, soonest first and untimed last", () => {
    const groups = groupTasks([
      task("someday"),
      task("next month", { due_on: "2027-01-20" }),
      task("next week", { due_on: "2026-12-28" }),
      task("sunday", { due_on: "2026-12-27" }),
      task("tomorrow, any time", { due_on: "2026-12-24" }),
      task("tomorrow at 1", { scheduled_at: at(24, 13) }),
      task("tomorrow at 9", { scheduled_at: at(24, 9) }),
      task("this morning", { due_at: at(23, 8) }),
      task("tonight", { due_at: at(23, 18) }),
      task("last week", { due_on: "2026-12-15" }),
    ], clock);
    expect(groups.map(({ group, rows }) => [group, rows.map((row) => row.task.id)])).toEqual([
      ["overdue", ["last week", "this morning"]],
      ["today", ["tonight"]],
      ["tomorrow", ["tomorrow at 9", "tomorrow at 1", "tomorrow, any time"]],
      ["thisWeek", ["sunday"]],
      ["nextWeek", ["next week"]],
      ["later", ["next month"]],
      ["noDate", ["someday"]],
    ]);
  });

  it("keeps a booking earlier today under today, because it is not late", () => {
    expect(groupTasks([task("visit", { scheduled_at: at(23, 8) })], clock)[0]?.group).toBe("today");
  });
});

describe(formatWhen, () => {
  const t = makeTranslate("en");
  const say = (fields: Partial<Task>, underHeading = false, inItsWeek = false) => {
    const when = taskWhen(task("a", fields), clock);
    // Intl puts a narrow space before AM and PM.
    return when && formatWhen(when, clock, t, { underHeading, inItsWeek }).replaceAll("\u202F", " ");
  };

  it("is as short as it can be and still clear", () => {
    expect(say({ scheduled_at: at(24, 9) }, true)).toBe("9 AM");
    expect(say({ scheduled_at: at(24, 9) })).toBe("tomorrow 9 AM");
    expect(say({ due_at: at(23, 17, 30) })).toBe("today 5:30 PM");
    expect(say({ due_at: at(25, 15) })).toBe("Fri 3 PM");
    expect(say({ due_on: "2027-01-20" })).toBe("Jan 20");
    expect(say({ due_on: "2027-09-01" })).toBe("Sep 1, 2027");
    expect(say({ due_on: "2026-11-20" })).toBe("Nov 20");
  });

  it("says a weekday alone only for the one to come", () => {
    // It is Wednesday. "Wed" and "Fri" can't be next week's, unless the heading above says so.
    expect(say({ scheduled_at: at(29, 9) })).toBe("Tue 9 AM");
    expect(say({ scheduled_at: at(30, 9) })).toBe("Dec 30, 9 AM");
    expect(say({ due_on: "2027-01-01" })).toBe("Jan 1");
    expect(say({ due_on: "2027-01-01" }, false, true)).toBe("Fri");
    expect(say({ due_on: "2027-01-04" }, false, true)).toBe("Jan 4");
  });

  it("is on the business's clock, and says so on a device with another one", () => {
    const visit = { scheduled_at: "2026-12-23T23:00:00Z" };
    const tokyo = { now: new Date("2026-12-23T12:00:00Z"), timeZone: "Asia/Tokyo" };
    const when = taskWhen(task("a", visit), tokyo)!;
    expect(when.day).toBe("2026-12-24");
    expect(formatWhen(when, tokyo, t).replaceAll("\u202F", " ")).toBe("tomorrow 8 AM GMT+9");
    expect(formatWhen(when, tokyo, t, { signed: false }).replaceAll("\u202F", " ")).toBe("tomorrow 8 AM");
    expect(groupTasks([task("a", visit)], tokyo)[0]?.group).toBe("tomorrow");
  });

  it("says nothing for an untimed task under its own day", () => {
    expect(say({ due_on: "2026-12-24" }, true)).toBe("");
  });
});
