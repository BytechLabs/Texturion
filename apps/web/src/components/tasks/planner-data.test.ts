import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import nextFree from "../../../../../packages/shared/vectors/planner-free.json";
import cases from "../../../../../packages/shared/vectors/planner-rows.json";
import { addMinutes, bookedMessage, changeFor, clashOf, hasWork, minutesBetween, nextWorkingDay, onCallWords, rowsOf, timesInPlan, usualTimes, visitOf, visitsLeft, withDaysOf, withVisits } from "./planner-data";
import type { PlannerBooking, PlannerPerson, PlannerTask, PlannerWeek } from "./planner-data";

const DAYS = ["2026-12-21", "2026-12-22", "2026-12-23"];

function person(id: string, days: Partial<PlannerPerson["days"]> = {}): PlannerPerson {
  const usual = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
  return { id, name: id, hours: {}, own_hours: false, time_off: [], days: { ...usual, ...days } as PlannerPerson["days"] };
}

function task(id: string, minutes: number | null = null): PlannerTask {
  return { id, title: id, due: null, done: false, booked: false, repeats: false, repeat: null, minutes, assignee_ids: [] };
}

function booking(id: string, fields: Partial<PlannerBooking> = {}): PlannerBooking {
  return { id, task_id: "paint", assignee_id: "sam", date: "2026-12-22", start: "09:00", end: "11:00", warning: null, ...fields };
}

function week(bookings: PlannerBooking[] = [], people = [person("sam"), person("mia")]): PlannerWeek {
  return { today: "2026-12-21", days: DAYS, people, tasks: [task("paint", 90), task("quote")], bookings, more_tasks: false };
}

const times = { start: "08:00", end: "17:00" };

describe("planner times", () => {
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

  it("begins when anybody at work is free when nobody is going yet", () => {
    const on = (off: boolean, free: string) => ({ "2026-12-22": { off, start: "08:00", end: "17:00", free } });
    const crew = week([], [person("sam", on(false, "13:00")), person("mia", on(false, "10:30")), person("ana", on(true, "08:00"))]);
    expect(usualTimes(crew, undefined, undefined, ["2026-12-22"])).toEqual({ start: "10:30", end: "12:30" });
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

  it("offers a weekend nobody said they work only when it is asked for", () => {
    const day = { off: false, start: "08:00", end: "17:00", free: "08:00" };
    const people = [person("sam", { "2026-12-26": { ...day, rest: true }, "2026-12-27": { ...day, rest: true }, "2026-12-28": day })];
    const saturday = { ...week([], people), today: "2026-12-26", days: ["2026-12-26", "2026-12-27", "2026-12-28"] };
    expect(nextWorkingDay(saturday, "sam")).toBe("2026-12-28");
    expect(nextWorkingDay(saturday, "sam", "2026-12-27")).toBe("2026-12-27");
  });
});

describe("who shares a row", () => {
  it.each(cases)("$name", ({ dates, people, visits, rows }) => {
    const crew = people.map(({ id, away, on_call }: { id: string; away?: string[]; on_call?: string }) =>
      ({ ...person(id, on_call ? { [on_call]: { off: false, start: "08:00", end: "17:00", free: "08:00", on_call: [{ from: "18:00", until: null }] } } : {}), time_off: away ? [{ id: "off", from: away[0], to: away[1] }] : [] }));
    const booked = visits.map(({ who, task: task_id, warning, ...at }: { who: string; task: string; warning?: { reason: string }; date: string; start: string; end: string }, index) =>
      booking(`b${index}`, { assignee_id: who, task_id, ...at, warning: warning ? { reason: "hours" } : null }));
    expect(rowsOf({ ...week(booked, crew), days: dates }, dates).map((row) => row.map(({ id }) => id))).toEqual(rows);
  });
});

describe("when somebody is on call", () => {
  const words = (locale: "en" | "fr-CA", ...on_call: { from: string | null; until: string | null }[]) => onCallWords(
    person("sam", { "2026-12-22": { off: true, start: "08:00", end: "17:00", free: "08:00", on_call } }), "2026-12-22", makeTranslate(locale),
  )?.replaceAll(/[\u00A0\u202F\u2009]/g, " ") ?? null;

  it("says when it starts or ends that day", () => {
    expect(words("en", { from: "18:00", until: null })).toBe("On call from 6 PM");
    expect(words("en", { from: null, until: "17:30" })).toBe("On call until 5:30 PM");
    expect(words("en", { from: null, until: null })).toBe("On call");
    expect(words("en", { from: "08:00", until: "12:00" }, { from: "18:00", until: null })).toBe("On call 8 AM – 12 PM\nOn call from 6 PM");
    expect(words("fr-CA", { from: "18:00", until: null })).toBe("De garde dès 18 h");
    expect(words("fr-CA", { from: null, until: "08:00" })).toBe("De garde jusqu'à 8 h");
  });

  it("leaves out the end of a night where the day before stands beside it", () => {
    const sam = person("sam", { "2026-12-22": {
      off: false, start: "08:00", end: "17:00", free: "08:00", on_call: [{ from: null, until: "08:00" }, { from: "18:00", until: null }],
    } });
    const said = (besideDayBefore: boolean) => onCallWords(sam, "2026-12-22", makeTranslate("en"), besideDayBefore)?.replaceAll("\u00A0", " ");
    expect(said(false)).toBe("On call until 8 AM\nOn call from 6 PM");
    expect(said(true)).toBe("On call from 6 PM");
  });

  it("says nothing on a day they aren't, or for a server that doesn't say", () => {
    expect(words("en")).toBeNull();
    expect(onCallWords(person("sam"), "2026-12-22", makeTranslate("en"))).toBeNull();
  });
});

describe("the next free time beside visits that are only planned", () => {
  it.each(nextFree)("$name", ({ free: from, booked, planned, next }) => {
    const sam = person("sam", { "2026-12-22": { off: false, start: "08:00", end: "17:00", free: from } });
    const stored = booked.map(([start, end], index) => booking(`b${index}`, { start, end }));
    const crew = withVisits(week(stored, [sam, person("mia")]), planned.map(([start, end]) =>
      ({ task_id: "quote", title: "Quote", date: "2026-12-22", start, end, assignee_ids: ["sam"] })));
    expect(crew.people.map(({ days }) => days["2026-12-22"].free)).toStrictEqual([next, "08:00"]);
    expect(crew.bookings).toHaveLength(booked.length + planned.length);
  });
});

describe("what is wrong with a booking while it is made", () => {
  const open = { mon: { open: "08:00", close: "17:00" } };
  const sam = { ...person("sam", { "2026-12-23": { off: true, start: "08:00", end: "17:00", free: "08:00" } }), hours: open };
  const busy = booking("b1", { task_id: "quote" });
  const crew = week([busy], [sam, person("mia")]);
  const at = (start: string, end: string, assigneeIds = ["sam"], dates = ["2026-12-22"]) => ({ taskId: "paint", assigneeIds, dates, start, end });

  it("says who is busy, off or outside their hours", () => {
    expect(clashOf(crew, at("10:30", "12:00"))).toEqual({ reason: "overlap", title: "quote" });
    expect(clashOf(crew, at("09:00", "11:00", ["mia", "sam"]))).toEqual({ reason: "overlap", title: "quote" });
    expect(clashOf(crew, at("11:00", "12:00", ["sam"], ["2026-12-22", "2026-12-23"]))).toEqual({ reason: "off" });
    expect(clashOf(crew, at("07:30", "08:30"))).toEqual({ reason: "hours" });
    expect(clashOf(crew, at("22:00", "02:00"))).toEqual({ reason: "hours" });
  });

  it("says nothing when there is nothing wrong", () => {
    expect(clashOf(crew, at("11:00", "13:00"))).toBeNull();
    expect(clashOf(crew, at("09:00", "11:00", []))).toBeNull();
    // Nobody set hours, and a day that has passed is nobody's problem.
    expect(clashOf(crew, at("06:00", "07:00", ["mia"]))).toBeNull();
    expect(clashOf({ ...crew, today: "2026-12-23" }, at("09:00", "11:00"))).toBeNull();
    expect(clashOf(crew, { ...at("10:00", "12:00"), taskId: "quote" })).toBeNull();
    // What is done is in nobody's way.
    expect(clashOf({ ...crew, tasks: [task("paint"), { ...task("quote"), done: true }] }, at("10:00", "12:00"))).toBeNull();
  });

  it("says that a visit comes after the day the task is due", () => {
    const paint = (fields: Partial<PlannerTask>, today = "2026-12-21") =>
      ({ ...crew, today, tasks: [{ ...task("paint"), due: "2026-12-22", ...fields }, task("quote")] });
    const next = at("11:00", "12:00", ["mia"], ["2026-12-22", "2026-12-23"]);
    expect(clashOf(paint({}), next)).toEqual({ reason: "due", due: "2026-12-22" });
    expect(clashOf(paint({}), at("11:00", "12:00", ["mia"]))).toBeNull();
    expect(clashOf(paint({}), at("07:30", "08:30", ["sam"]))).toEqual({ reason: "hours" });
    // It was late already, or the repeat made the date.
    expect(clashOf(paint({}, "2026-12-23"), next)).toBeNull();
    expect(clashOf(paint({ repeats: true }), next)).toBeNull();
  });

  it("says which time the customer picked when the visit goes to another one", () => {
    const picked = { date: "2026-12-22", start: "13:00", end: "14:00" };
    const answered = { ...task("paint"), offer: { picked_at: "2026-12-22T21:00:00Z", picked }, customer_text: { customer: "Maria" } };
    const waiting = { ...crew, tasks: [answered, task("quote")] };
    const says = { reason: "picked", picked: { at: "2026-12-22T21:00:00Z", name: "Maria" } };
    expect(clashOf(waiting, at("13:00", "15:00"))).toBeNull();
    expect(clashOf(waiting, at("14:00", "15:00"))).toEqual(says);
    expect(clashOf(waiting, at("13:00", "14:00", ["mia"], ["2026-12-22", "2026-12-23"]))).toEqual(says);
    // Who is busy comes first: nobody can go then.
    expect(clashOf(waiting, at("10:30", "12:00"))).toEqual({ reason: "overlap", title: "quote" });
  });

  it("says whose time it may become while a customer is choosing", () => {
    const held = [{ task_id: "fence", assignee_id: "sam", date: "2026-12-22", start: "13:00", end: "15:00", customer: "Maria" }];
    const out = { ...crew, held };
    const says = { reason: "offered", customer: "Maria" };
    expect(clashOf(out, at("14:30", "16:00"))).toEqual(says);
    expect(clashOf(out, at("15:00", "16:00"))).toBeNull();
    expect(clashOf(out, at("14:30", "16:00", ["mia"]))).toBeNull();
    // Their own visit, at one of the times they were offered.
    expect(clashOf(out, { ...at("13:00", "15:00"), taskId: "fence" })).toBeNull();
    expect(clashOf(out, at("10:30", "14:00"))).toEqual({ reason: "overlap", title: "quote" });
  });

  it("shows what the server found until the visit is changed", () => {
    const visit = { ...booking("b2", { start: "13:00", end: "14:00" }), warning: { reason: "travel" as const, minutes: 20 } };
    expect(clashOf(crew, at("13:00", "14:00"), [visit])).toEqual(visit.warning);
    expect(clashOf(crew, at("13:30", "14:30"), [visit])).toBeNull();
    expect(clashOf(crew, at("13:00", "14:00", []), [visit])).toBeNull();
  });
});

describe(bookedMessage, () => {
  const said = (choice: Partial<Parameters<typeof bookedMessage>[2]>, was?: PlannerBooking) =>
    bookedMessage(makeTranslate("en"), week(), { assigneeIds: ["sam"], dates: ["2026-12-22"], start: "09:00", end: "11:00", ...choice }, was)
      .replaceAll(/\s/gu, " ");

  it("says who is booked, and for a visit that moves where it went", () => {
    expect(said({})).toBe("Booked sam for Tue, Dec 22.");
    expect(said({ assigneeIds: ["sam", "mia"] }, booking("b"))).toBe("Booked sam and mia for Tue, Dec 22.");
    expect(said({ dates: ["2026-12-23"] }, booking("b"))).toBe("Moved to Wed, Dec 23, 9 – 11 AM.");
    expect(said({ start: "13:00", end: "15:00", assigneeIds: [] }, booking("b"))).toBe("Moved to Tue, Dec 22, 1 – 3 PM.");
    expect(said({ dates: ["2026-12-22", "2026-12-23"] }, booking("b"))).toBe("Booked sam for 2 days.");
  });

  it("doesn't name somebody who works alone", () => {
    const alone = { ...week(), people: [person("sam")] };
    const choice = { assigneeIds: ["sam"], dates: ["2026-12-22", "2026-12-23"], ...times };
    expect(bookedMessage(makeTranslate("en"), alone, choice)).toBe("Booked for 2 days.");
    expect(bookedMessage(makeTranslate("en"), alone, { ...choice, assigneeIds: [] })).toBe("Booked for 2 days. Nobody is going yet.");
    expect(bookedMessage(makeTranslate("en"), alone, { ...choice, assigneeIds: ["gone"] })).toContain("for 2 days.");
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

  it("fills a visit nobody has yet before adding another", () => {
    const { save, remove } = changeFor(week([booking("open", { assignee_id: null })]),
      { taskId: "paint", assigneeIds: ["sam", "mia"], dates: ["2026-12-22"], ...times });
    expect(save[0]).toMatchObject({ id: "open", assignee_id: "sam" });
    expect(save[1].id).not.toBe("open");
    expect(remove).toEqual([]);
  });

  it("frees a person's booking without losing the visit", () => {
    const editing = booking("b1");
    const { save, remove } = changeFor(week([editing]), { taskId: "paint", assigneeIds: [], dates: ["2026-12-22"], ...times }, [editing]);
    expect(save).toMatchObject([{ id: "b1", assignee_id: null }]);
    expect(remove).toEqual([]);
  });

  it("moves the booking being edited", () => {
    const editing = booking("b1");
    const choice = { taskId: "paint", assigneeIds: ["mia"], dates: ["2026-12-23"], ...times };
    expect(changeFor(week([editing]), choice, [editing])).toMatchObject({ save: [{ id: "b1", assignee_id: "mia", date: "2026-12-23" }], remove: [] });
  });

  it("moves a crew together, each keeping their own booking", () => {
    const crew = [booking("b1"), booking("b2", { assignee_id: "mia" }), booking("b3", { assignee_id: null })];
    const visit = visitOf(week(crew), crew[0]);
    expect(visit.map(({ id }) => id)).toEqual(["b1", "b2"]);
    const choice = { taskId: "paint", dates: ["2026-12-23"], ...times };
    expect(changeFor(week(crew), { ...choice, assigneeIds: ["mia", "sam"] }, visit)).toMatchObject({
      save: [{ id: "b2", assignee_id: "mia" }, { id: "b1", assignee_id: "sam" }], remove: [],
    });
    expect(changeFor(week(crew), { ...choice, assigneeIds: ["mia"] }, visit)).toMatchObject({ save: [{ id: "b2" }], remove: ["b1"] });
  });

  it("takes off a crew's visit as one, and leaves what is over", () => {
    const all = week([
      booking("over", { date: "2026-12-20" }), booking("b1"), booking("b2", { assignee_id: "mia" }), booking("b3", { date: "2026-12-23" }),
      booking("open", { assignee_id: null }), booking("other", { task_id: "quote" }),
    ]);
    const left = visitsLeft(all, visitOf(all, all.bookings[1]));
    expect(left.count).toBe(3);
    expect(left.bookings.map(({ id }) => id)).toEqual(["b1", "b2", "b3", "open"]);
    expect(visitsLeft(all, [all.bookings[0]]).count).toBe(4);
  });

  it("books days that were loaded later like any other", () => {
    const january = person("sam", { "2027-01-04": { off: false, start: "07:00", end: "15:00", free: "10:00" } });
    const later = { ...week([booking("b9", { date: "2027-01-04" })], [january]), days: ["2027-01-04"] };
    const all = withDaysOf(week([booking("b1")]), [later]);
    expect(all.days).toEqual([...DAYS, "2027-01-04"]);
    expect(usualTimes(all, undefined, "sam", ["2027-01-04"]).start).toBe("10:00");
    expect(changeFor(all, { taskId: "paint", assigneeIds: ["sam"], dates: ["2027-01-04"], ...times }).save).toMatchObject([{ id: "b9" }]);
  });

  it("keeps the time that was worked out when somebody goes along, and looks for another for somebody else", () => {
    const free = (from: string) => ({ off: false, start: "08:00", end: "17:00", free: from });
    const crew = week([], [person("sam", { "2026-12-22": free("08:00") }), person("mia", { "2026-12-22": free("11:00") })]);
    const planned = { dates: ["2026-12-22"], start: "13:00", end: "14:00", assigneeIds: ["sam"] };
    const when = (...people: string[]) => timesInPlan(crew, planned, people, planned.dates);
    expect([when("sam"), when("sam", "mia"), when()]).toEqual(Array.from({ length: 3 }, () => ({ start: "13:00", end: "14:00" })));
    expect(when("mia")).toEqual({ start: "11:00", end: "12:00" });
    expect(timesInPlan(crew, { ...planned, dates: ["2026-12-23"] }, ["sam"], planned.dates)).toEqual({ start: "08:00", end: "09:00" });
    // One that is booked keeps the time it has, unless somebody is busy then and another time is free.
    const moves = { ...planned, booking: booking("b1", { task_id: "quote", date: "2026-12-21", start: "10:00", end: "11:30" }) };
    expect(timesInPlan(crew, moves, ["mia"], planned.dates)).toEqual({ start: "10:00", end: "11:30" });
    const busy = { ...crew, bookings: [booking("b2", { assignee_id: "mia", start: "11:00", end: "12:00" })] };
    expect(timesInPlan(busy, moves, ["mia"], planned.dates)).toEqual({ start: "10:00", end: "11:30" });
    const later = { ...busy, people: [person("mia", { "2026-12-22": free("12:00") })] };
    expect(timesInPlan(later, moves, ["mia"], planned.dates)).toEqual({ start: "12:00", end: "13:00" });
    const full = { ...crew, people: [person("mia")], bookings: [booking("b2", { assignee_id: "mia", start: "08:00", end: "16:00" })] };
    expect(timesInPlan(full, moves, ["mia"], planned.dates)).toEqual({ start: "10:00", end: "11:30" });
  });

  it("has work on a day when one of those asked about is booked, or anybody when nobody is named", () => {
    const all = week([booking("b1")]);
    const [{ date }] = all.bookings;
    expect([["sam"], ["mia"], []].map((people) => hasWork(all, people, date))).toEqual([true, false, true]);
    expect(hasWork(all, [], "2026-01-01")).toBe(false);
    // Whoever is going to the task that is being booked, it has that day already.
    expect(hasWork(all, ["mia"], date, all.bookings.find((one) => one.date === date)?.task_id)).toBe(true);
  });

  it("removes the booking being edited when its new place was already taken", () => {
    const editing = booking("b1");
    const other = booking("b2", { date: "2026-12-23" });
    const choice = { taskId: "paint", assigneeIds: ["sam"], dates: ["2026-12-23"], ...times };
    expect(changeFor(week([editing, other]), choice, [editing])).toMatchObject({ save: [{ id: "b2" }], remove: ["b1"] });
  });
});
