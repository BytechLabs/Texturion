import { describe, expect, it } from "vitest";

import { assignedPlan } from "./dispatch";
import type { DispatchBlock, DispatchPlan, DispatchTask, StoredPlan } from "./dispatch";
import { bookingChanges, ownShifts, plannerWeek, undoBookings } from "./planner";

const ZONE = "America/Los_Angeles";
const MORNING = Date.parse("2026-12-21T14:00:00Z");
const day = (date: string, next: string, closed = false) => ({
  date, start: `${date}T08:00:00Z`, end: `${next}T08:00:00Z`, closed,
  opens_at: closed ? null : `${date}T16:00:00Z`, closes_at: closed ? null : `${next}T01:00:00Z`,
});

function task(id: string, fields: Partial<DispatchTask> = {}): DispatchTask {
  return {
    id, title: id, due_on: null, due_at: null, dispatch_estimate: null, windows: [], assigned_user_id: null,
    address: null, lat: null, lng: null, updated_at: "2026-12-01T00:00:00Z", done: false, scheduled_count: 0, ...fields,
  };
}

function block(id: string, taskId: string, starts_at: string, ends_at: string, fields: Partial<DispatchBlock> = {}): DispatchBlock {
  return { id, task_id: taskId, starts_at, ends_at, assignee_id: "sam", locked: false, visit: false, address_confirmed: false, ...fields };
}

function plan(tasks: DispatchTask[], blocks: DispatchBlock[] = [], members: DispatchPlan["members"] = [{ id: "sam", name: "Sam" }]): DispatchPlan {
  return { timezone: ZONE, revision: 0, members, tasks, blocks, queue_truncated: false,
    days: [day("2026-12-21", "2026-12-22"), day("2026-12-22", "2026-12-23"), day("2026-12-26", "2026-12-27", true)] };
}

describe("the Planner week", () => {
  it("says which customers are picking a time, and keeps the times free they can pick", () => {
    const times = [["2026-12-21T16:00:00Z", "2026-12-21T18:00:00Z"], ["2026-12-22T21:00:00Z", "2026-12-22T22:00:00Z"]]
      .map(([starts_at, ends_at]) => ({ starts_at, ends_at }));
    const week = (picked: number | null) => plannerWeek({
      ...plan([task("a"), task("b")]), offers: [{ task_id: "a", times, assignee_ids: ["sam"], picked }],
    }, MORNING);
    expect(week(null).tasks.map(({ offer }) => offer)).toEqual([{ picked_at: null, picked: null }, null]);
    expect(week(null).people[0].days["2026-12-21"].free).toBe("10:00");
    expect(week(2).tasks[0].offer).toEqual({
      picked_at: "2026-12-22T21:00:00Z", picked: { date: "2026-12-22", start: "13:00", end: "14:00" },
    });
    expect(week(2).people[0].days["2026-12-21"].free).toBe("08:00");
    expect(week(null).bookings).toEqual([]);
  });

  it("says which times are out with a customer, and which visits of others are booked over one", () => {
    const offer = {
      task_id: "a", assignee_ids: ["sam"], picked: null, times: [
        { starts_at: "2026-12-21T16:00:00Z", ends_at: "2026-12-21T18:00:00Z" }, { starts_at: "2026-12-22T21:00:00Z", ends_at: "2026-12-22T22:00:00Z" },
      ],
    };
    const booked = plan([task("a", { customer: "Maria" }), task("b"), task("done", { done: true })], [
      block("over", "b", "2026-12-21T17:00:00Z", "2026-12-21T19:00:00Z"),
      block("after", "b", "2026-12-22T22:00:00Z", "2026-12-22T23:00:00Z"), block("finished", "done", "2026-12-22T21:00:00Z", "2026-12-22T22:00:00Z"),
    ]);
    const week = plannerWeek({ ...booked, offers: [offer] }, MORNING);
    expect(week.held).toEqual([
      { task_id: "a", assignee_id: "sam", date: "2026-12-21", start: "08:00", end: "10:00", customer: "Maria" },
      { task_id: "a", assignee_id: "sam", date: "2026-12-22", start: "13:00", end: "14:00", customer: "Maria" },
    ]);
    expect(Object.fromEntries(week.bookings.map(({ id, warning }) => [id, warning]))).toEqual({
      over: { reason: "offered", customer: "Maria" }, after: null, finished: null,
    });
    // Once they have answered, the other times are free again.
    expect(plannerWeek({ ...booked, offers: [{ ...offer, picked: 2 }] }, MORNING).held).toEqual([]);
  });

  it("gives every date and time on the workspace's clock", () => {
    const week = plannerWeek(plan(
      [task("faucet", { due_at: "2026-12-23T04:00:00Z", last_visit_ends: "2026-12-21T23:00:00Z" })],
      [block("b", "faucet", "2026-12-21T21:00:00Z", "2026-12-21T23:00:00Z")],
    ), MORNING);
    expect(week).toMatchObject({
      today: "2026-12-21",
      tasks: [{ id: "faucet", due: "2026-12-22", booked: true }],
      bookings: [{ id: "b", date: "2026-12-21", start: "13:00", end: "15:00", warning: null }],
    });
  });

  it("says whose a task is and where, with whatever is known", () => {
    const { tasks } = plannerWeek(plan([
      task("a", { customer: "Maria Alvarez", street: "1214 Cypress Ave" }), task("b", { street: "5 Larkspur Landing" }), task("c"),
    ]), MORNING);
    expect(tasks.map(({ place }) => place)).toEqual([["Maria Alvarez", "1214 Cypress Ave"], ["5 Larkspur Landing"], []]);
  });

  it("says how a task repeats", () => {
    const series = {
      id: "s", kind: "schedule" as const, unit: "week" as const, every: 2, weekdays: [2], month_day: null, nth: null, nth_weekday: null,
      ends_kind: "never" as const, ends_on: null, ends_after: null, paused: false, stopped_at: null,
    };
    const { tasks } = plannerWeek(plan([task("a", { repeats: true, series }), task("b")]), MORNING);
    expect(tasks).toMatchObject([
      { repeats: true, repeat: { unit: "week", every: 2, weekdays: [2], ends: { kind: "never" }, stopped: false } },
      { repeats: false, repeat: null },
    ]);
  });

  it("puts a task back on the list the day after its last visit", () => {
    const booked = (last_visit_ends: string | null) => plannerWeek(plan([task("a", { last_visit_ends })]), MORNING).tasks[0].booked;
    // The workspace's day starts at 08:00 UTC.
    expect(booked("2026-12-21T08:30:00Z")).toBe(true);
    expect(booked("2026-12-21T08:00:00Z")).toBe(false);
    expect(booked("2027-02-01T18:00:00Z")).toBe(true);
    expect(booked(null)).toBe(false);
  });

  it("says which jobs ran for days and have nothing booked since", () => {
    // Asked on Monday about the days from Monday on. The workspace's day starts at 08:00 UTC.
    const saturday = { last_visit_ends: "2026-12-20T01:00:00Z", days_before: 2 };
    const { tasks } = plannerWeek(plan([
      task("goes", saturday), task("once", { ...saturday, days_before: 1 }), task("again", { ...saturday, repeats: true }),
      task("today", { ...saturday, last_visit_ends: "2026-12-21T20:00:00Z" }), task("over", { ...saturday, done: true }),
    ]), MORNING);
    expect(tasks.filter(({ goes_on }) => goes_on).map(({ id }) => id)).toEqual(["goes"]);
    expect(tasks.map(({ last_day }) => last_day)).toEqual(["2026-12-19", "2026-12-19", "2026-12-19", null, "2026-12-19"]);
  });

  it("says from when a visit is still news to its customer", () => {
    const customer_text = { customer: "Ana", on: true };
    const { tasks } = plannerWeek(plan([
      task("faucet", { customer_text }), task("order parts"), task("tiles", { customer_text, next_visit_starts: "2026-12-22T17:30:00Z" }),
    ]), MORNING);
    expect(tasks.map((shown) => shown.customer_text)).toEqual([
      { ...customer_text, from: "2026-12-21T06:00", next: null }, null, { ...customer_text, from: "2026-12-21T06:00", next: "2026-12-22T09:30" },
    ]);
  });

  it("opens on the next day with work in it, once today has none left", () => {
    const opensOn = (now: string, blocks: DispatchBlock[] = [], members?: DispatchPlan["members"]) =>
      plannerWeek(plan([task("a")], blocks, members), Date.parse(now)).opens_on;
    // Sam works until 5:00 PM, which is 01:00 UTC.
    expect(opensOn("2026-12-21T14:00:00Z")).toBe("2026-12-21");
    expect(opensOn("2026-12-22T00:59:00Z")).toBe("2026-12-21");
    expect(opensOn("2026-12-22T01:00:00Z")).toBe("2026-12-22");
    // An evening visit keeps it on today until it ends.
    const evening = [block("b", "a", "2026-12-22T02:00:00Z", "2026-12-22T04:00:00Z")];
    expect(opensOn("2026-12-22T03:00:00Z", evening)).toBe("2026-12-21");
    expect(opensOn("2026-12-22T04:00:00Z", evening)).toBe("2026-12-22");
    // Nobody works on the 26th, and somebody else being off changes nothing for the rest.
    expect(opensOn("2026-12-23T02:00:00Z")).toBe("2026-12-22");
    const off = { "2026-12-22": { start: null, end: null, breaks: [] } };
    expect(opensOn("2026-12-22T02:00:00Z", [], [{ id: "sam", name: "Sam", availability: off }])).toBe("2026-12-21");
    expect(opensOn("2026-12-22T02:00:00Z", [], [{ id: "sam", name: "Sam", availability: off }, { id: "ana", name: "Ana" }])).toBe("2026-12-22");
  });

  it("says who can still run late today", () => {
    const day1 = (id: string, task_id: string, from: string, to: string, fields: Partial<DispatchBlock> = {}) =>
      block(id, task_id, `2026-12-${from}:00Z`, `2026-12-${to}:00Z`, fields);
    const canRunLate = (now: string, ...blocks: DispatchBlock[]) =>
      plannerWeek(plan([task("a"), task("over", { done: true })], blocks), Date.parse(now)).can_run_late;
    // Noon to 2:00 PM.
    const visit = day1("b", "a", "21T20:00", "21T22:00");
    expect(canRunLate("2026-12-21T14:00:00Z", visit, { ...visit, id: "c" })).toEqual(["sam"]);
    // Ten minutes in they may still be driving there. After half an hour they are at work.
    expect(canRunLate("2026-12-21T20:10:00Z", visit)).toEqual(["sam"]);
    expect(canRunLate("2026-12-21T20:30:00Z", visit)).toEqual([]);
    expect(canRunLate("2026-12-21T14:00:00Z", { ...visit, task_id: "over" })).toEqual([]);
    expect(canRunLate("2026-12-21T14:00:00Z", day1("b", "a", "22T18:00", "22T19:00"))).toEqual([]);
  });

  it("opens on Monday from a weekend, also before anybody set hours", () => {
    const never = (date: string, next: string) => ({ ...day(date, next), opens_at: null, closes_at: null });
    const days = [never("2026-12-25", "2026-12-26"), never("2026-12-26", "2026-12-27"), never("2026-12-27", "2026-12-28"), never("2026-12-28", "2026-12-29")];
    const opensOn = (now: string, blocks: DispatchBlock[] = []) => plannerWeek({ ...plan([task("a")], blocks), days }, Date.parse(now)).opens_on;
    expect(opensOn("2026-12-25T20:00:00Z")).toBe("2026-12-25");
    expect(opensOn("2026-12-26T02:00:00Z")).toBe("2026-12-28");
    expect(opensOn("2026-12-27T20:00:00Z")).toBe("2026-12-28");
    expect(opensOn("2026-12-26T02:00:00Z", [block("b", "a", "2026-12-26T18:00:00Z", "2026-12-26T19:00:00Z")])).toBe("2026-12-26");
    // A form for a visit offers those days only when asked, unless somebody's own hours say they work then.
    const saturday = { "2026-12-26": { start: "2026-12-26T16:00:00Z", end: "2026-12-26T20:00:00Z", breaks: [] } };
    const members = [{ id: "sam", name: "Sam" }, { id: "ana", name: "Ana", availability: saturday }];
    const { people } = plannerWeek({ ...plan([], [], members), days }, MORNING);
    expect(people.map((person) => days.map(({ date }) => person.days[date].rest))).toEqual([[false, true, true, false], [false, false, true, false]]);
  });

  it("offers the next free time after what's already booked", () => {
    const week = plannerWeek(plan([task("a"), task("b")], [
      block("first", "a", "2026-12-22T16:00:00Z", "2026-12-22T18:00:00Z"),
      block("next", "b", "2026-12-22T18:30:00Z", "2026-12-22T19:00:00Z"),
    ]), MORNING);
    expect(week.people[0].days).toMatchObject({
      "2026-12-21": { off: false, free: "08:00" },
      "2026-12-22": { off: false, free: "11:00" },
      "2026-12-26": { off: true, free: "08:00" },
    });
  });

  it("never offers a time that has already passed today", () => {
    const week = plannerWeek(plan([]), Date.parse("2026-12-21T18:05:00Z"));
    expect(week.people[0].days["2026-12-21"].free).toBe("10:15");
    const evening = plannerWeek(plan([]), Date.parse("2026-12-22T01:20:00Z"));
    expect(evening.people[0].days).toMatchObject({ "2026-12-21": { free: "17:30", end: "17:00" }, "2026-12-22": { free: "08:00" } });
  });

  it("warns about double booking, days off and late finishes, and says nothing about breaks", () => {
    const lunch = [{ start: "2026-12-22T20:00:00Z", end: "2026-12-22T20:30:00Z" }];
    const week = plannerWeek(plan([task("a"), task("b")], [
      block("one", "a", "2026-12-21T16:00:00Z", "2026-12-21T18:00:00Z"),
      block("two", "b", "2026-12-21T17:00:00Z", "2026-12-21T19:00:00Z"),
      block("across", "a", "2026-12-22T16:00:00Z", "2026-12-23T01:00:00Z"),
      block("late", "a", "2026-12-23T00:00:00Z", "2026-12-23T03:00:00Z", { assignee_id: "dana" }),
      block("off", "a", "2026-12-26T18:00:00Z", "2026-12-26T19:00:00Z"),
    ], [
      { id: "sam", name: "Sam", availability: { "2026-12-22": {
        start: "2026-12-22T16:00:00Z", end: "2026-12-23T01:00:00Z", breaks: lunch } } },
      { id: "dana", name: "Dana" },
    ]), MORNING);
    expect(Object.fromEntries(week.bookings.map(({ id, warning }) => [id, warning]))).toMatchObject({
      one: { reason: "overlap", title: "b" }, two: { reason: "overlap", title: "a" },
      across: null, late: { reason: "hours" }, off: { reason: "off" },
    });
  });

  it("leaves finished work and past days alone", () => {
    const blocks = [
      block("one", "a", "2026-12-21T16:00:00Z", "2026-12-21T18:00:00Z"),
      block("two", "a", "2026-12-21T17:00:00Z", "2026-12-21T19:00:00Z"),
    ];
    expect(plannerWeek(plan([task("a", { done: true })], blocks), MORNING).bookings.every(({ warning }) => warning === null)).toBe(true);
    // Nor is it in the way of what is still to come.
    const next = [blocks[0], { ...blocks[1], task_id: "b" }];
    expect(plannerWeek(plan([task("a", { done: true }), task("b")], next), MORNING).bookings.every(({ warning }) => warning === null)).toBe(true);
    expect(plannerWeek(plan([task("a")], blocks), Date.parse("2026-12-22T09:00:00Z")).bookings
      .every(({ warning }) => warning === null)).toBe(true);
  });
});

describe("who is on call", () => {
  const members = [{ id: "sam", name: "Sam" }, { id: "mia", name: "Mia" }];
  const shift = (user_id: string, starts_at: string, ends_at: string, phone_number_id: string | null = null) => ({ user_id, starts_at, ends_at, phone_number_id });
  const onCall = (...on_call: ReturnType<typeof shift>[]) => {
    const week = plannerWeek({ ...plan([], [], members), on_call }, MORNING);
    return Object.fromEntries(week.people.map(({ id, days }) => [id, Object.fromEntries(
      Object.entries(days).flatMap(([date, { on_call: times }]) => times.length > 0 ? [[date, times.map(({ from, until }) => `${from} ${until}`)]] : []),
    )]));
  };

  it("says when a night starts, and when it ends the next morning", () => {
    expect(onCall(shift("sam", "2026-12-22T02:00:00Z", "2026-12-22T16:00:00Z"))).toEqual({ sam: { "2026-12-21": ["18:00 null"], "2026-12-22": ["null 08:00"] }, mia: {} });
  });

  it("says each day of a longer one, and when it ends", () => {
    expect(onCall(shift("sam", "2026-12-20T17:00:00Z", "2026-12-23T01:00:00Z"))).toEqual({
      sam: { "2026-12-21": ["null null"], "2026-12-22": ["null 17:00"] }, mia: {},
    });
  });

  it("says midnight where one hands over to another, and not for a whole day", () => {
    expect(onCall(
      shift("sam", "2026-12-22T02:00:00Z", "2026-12-22T08:00:00Z"), shift("mia", "2026-12-22T08:00:00Z", "2026-12-22T16:00:00Z"),
    )).toEqual({ sam: { "2026-12-21": ["18:00 00:00"] }, mia: { "2026-12-22": ["00:00 08:00"] } });
    expect(onCall(shift("sam", "2026-12-21T08:00:00Z", "2026-12-23T08:00:00Z"))).toEqual({
      sam: { "2026-12-21": ["null null"], "2026-12-22": ["null null"] }, mia: {},
    });
  });

  it("takes off what somebody else covers", () => {
    expect(onCall(
      shift("sam", "2026-12-21T16:00:00Z", "2026-12-23T08:00:00Z"), shift("mia", "2026-12-22T01:00:00Z", "2026-12-22T21:00:00Z"),
    )).toEqual({ sam: { "2026-12-21": ["08:00 17:00"], "2026-12-22": ["13:00 00:00"] }, mia: { "2026-12-21": ["17:00 null"], "2026-12-22": ["null 13:00"] } });
  });

  it("keeps somebody on call for the other numbers, and says two shifts that meet once", () => {
    expect(onCall(
      shift("sam", "2026-12-21T16:00:00Z", "2026-12-21T20:00:00Z"), shift("mia", "2026-12-21T18:00:00Z", "2026-12-21T19:00:00Z", "office"),
      shift("sam", "2026-12-21T20:00:00Z", "2026-12-21T22:00:00Z", "office"),
    )).toEqual({ sam: { "2026-12-21": ["08:00 14:00"] }, mia: { "2026-12-21": ["10:00 11:00"] } });
  });
});

describe("a visit nobody is going to yet", () => {
  const visit = block("open", "a", "2026-12-22T16:00:00Z", "2026-12-22T18:00:00Z");
  const stored: StoredPlan = {
    ...plan([task("a", { scheduled_count: 1, last_visit_ends: visit.ends_at })]),
    blocks: [{ ...visit, assignee_id: null }],
  };

  it("is in the week with no warning, and takes up nobody's time", () => {
    const week = plannerWeek(stored, MORNING);
    expect(week.bookings).toMatchObject([{ id: "open", assignee_id: null, start: "08:00", warning: null }]);
    expect(week.tasks[0].booked).toBe(true);
    expect(week.people[0].days["2026-12-22"].free).toBe("08:00");
  });

  it("goes back to nobody when giving it to somebody is undone", () => {
    const given = { id: "open", task_id: "a", assignee_id: "sam", date: "2026-12-22", start: "08:00", end: "10:00" };
    expect(undoBookings(stored, bookingChanges(stored, [given], []) ?? []).save).toEqual([{ ...given, assignee_id: null }]);
  });

  it("is left out for the phone apps that need a person on every booking", () => {
    const { blocks, tasks } = assignedPlan(stored);
    expect(blocks).toEqual([]);
    expect(tasks[0].scheduled_count).toBe(0);
  });
});

describe("saving bookings", () => {
  const booking = { task_id: "a", assignee_id: "sam", date: "2026-12-22", start: "08:00", end: "17:00" };

  it("turns the workspace's clock into the moment, and a task with an address into a visit", () => {
    const changes = bookingChanges(plan([task("a", { address: "9 Mill Rd" })]), [booking], []);
    expect(changes).toMatchObject([{
      task_id: "a", starts_at: "2026-12-22T16:00:00.000Z", ends_at: "2026-12-23T01:00:00.000Z",
      visit: true, confirm_address: true, remove: false,
    }]);
  });

  it("runs past midnight when the end is earlier than the start", () => {
    const night = bookingChanges(plan([task("a")]), [{ ...booking, start: "22:00", end: "02:00" }], []);
    expect(night).toMatchObject([{ starts_at: "2026-12-23T06:00:00.000Z", ends_at: "2026-12-23T10:00:00.000Z" }]);
    expect(bookingChanges(plan([task("a")]), [{ ...booking, start: "08:00", end: "21:00" }], [])).toBeNull();
    // The clocks change during these nights, and the visit still ends when it says.
    const ends = (date: string, end: string) =>
      (bookingChanges(plan([task("a")]), [{ ...booking, date, start: "22:00", end }], []) ?? []).map((change) => change.remove ? null : change.ends_at);
    expect(ends("2027-11-06", "06:00")).toEqual(["2027-11-07T14:00:00.000Z"]);
    expect(ends("2027-03-13", "06:00")).toEqual(["2027-03-14T13:00:00.000Z"]);
    expect(ends("2027-03-13", "02:30")).toEqual(["2027-03-14T10:30:00.000Z"]);
    expect(ends("2027-03-14", "02:30")).toEqual(["2027-03-15T09:30:00.000Z"]);
  });

  it("undoes a new booking, a move and a removal together", () => {
    const before = plan([task("a")], [
      block("moved", "a", "2026-12-21T16:00:00Z", "2026-12-21T18:00:00Z"),
      block("removed", "a", "2026-12-21T19:00:00Z", "2026-12-21T20:00:00Z", { locked: true }),
    ]);
    const changes = bookingChanges(before, [{ ...booking, id: "moved" }, { ...booking, id: "added" }], ["removed", "gone"]) ?? [];
    expect(changes.map(({ id, remove }) => [id, remove])).toEqual([["removed", true], ["moved", false], ["added", false]]);
    expect(undoBookings(before, changes)).toEqual({
      save: [
        { id: "removed", task_id: "a", assignee_id: "sam", date: "2026-12-21", start: "11:00", end: "12:00" },
        { id: "moved", task_id: "a", assignee_id: "sam", date: "2026-12-21", start: "08:00", end: "10:00" },
      ],
      remove: ["added"],
    });
  });
});

describe("one person's hours", () => {
  const workspace = { mon: { open: "08:00", close: "17:00" }, tue: { open: "08:00", close: "17:00" } };

  it("keeps only the days that differ, and an unchanged day keeps its breaks", () => {
    const saved = { 2: { start: "10:00", end: "15:00", breaks: [{ start: "12:00", end: "12:30" }] } };
    expect(ownShifts({ ...workspace, tue: { open: "10:00", close: "15:00" }, sun: { open: "09:00", close: "12:00" } }, workspace, saved))
      .toEqual({ 2: saved[2], 7: { start: "09:00", end: "12:00", breaks: [] } });
    expect(ownShifts({ tue: workspace.tue }, workspace, saved)).toEqual({ 1: { start: null, end: null, breaks: [] } });
  });

  it("keeps a day off when the workspace has never set its hours", () => {
    expect(ownShifts(workspace, {}, {})).toMatchObject({
      1: { start: "08:00", end: "17:00" }, 7: { start: null, end: null },
    });
  });

  it("shows the workspace's week until somebody has their own", () => {
    const shifts = { 1: { start: null, end: null, breaks: [] } };
    const { people } = plannerWeek({ ...plan([], [], [{ id: "sam", name: "Sam", shifts }, { id: "dana", name: "Dana" }]),
      business_hours: workspace }, MORNING);
    expect(people).toMatchObject([
      { own_hours: true, hours: { mon: null, tue: workspace.tue } },
      { own_hours: false, hours: workspace },
    ]);
  });
});
