import { describe, expect, it } from "vitest";

import type { DispatchTask, StoredPlan } from "./dispatch";
import { dayLater, dayMove, mayExpectThem } from "./move-day";
import type { Promised } from "./move-day";

type Block = StoredPlan["blocks"][number];

/** Monday to Sunday, 8 to 5 in Los Angeles, with the weekend off. */
const DATES = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const NOW = Date.parse("2026-12-07T14:00:00Z");
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T08:00:00Z`) + hour * 3_600_000).toISOString();

const visit = (id: string, task_id: string, assignee_id: string | null, date: string, from: number, to: number): Block => ({
  id, task_id, assignee_id, starts_at: at(date, from), ends_at: at(date, to), locked: false, visit: false, address_confirmed: false,
});

function plan(blocks: Block[], fields: Record<string, Partial<DispatchTask>> = {}): StoredPlan {
  return {
    timezone: "America/Los_Angeles", revision: 0, queue_truncated: false, blocks,
    members: ["dana", "mia", "sam"].map((id) => ({ id, name: id })),
    days: DATES.map((date, index) => {
      const closed = index % 7 > 4;
      return { date, start: at(date, 0), end: at(date, 24), closed, opens_at: closed ? null : at(date, 8), closes_at: closed ? null : at(date, 17) };
    }),
    tasks: [...new Set(blocks.map((block) => block.task_id))].map((id) => ({
      id, title: id, due_on: null, due_at: null, dispatch_estimate: null, windows: [], assigned_user_id: null, address: null,
      lat: null, lng: null, updated_at: "2026-12-01T00:00:00Z", done: false, scheduled_count: 0, ...fields[id],
    })),
  };
}

const [, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = DATES;
const landing = (stored: StoredPlan, ask: Parameters<typeof dayMove>[1]) => dayMove(stored, ask, NOW).visits
  .map(({ title, date, start, end, assignee_ids }) => [title, date, start, end, ...assignee_ids].join(" "));

describe("moving a day", () => {
  it("goes to the next working day with every visit at its own time, crew included", () => {
    const stored = plan([
      visit("1", "paint", "sam", FRIDAY, 9, 12), visit("2", "paint", "mia", FRIDAY, 9, 12), visit("3", "quote", null, FRIDAY, 13, 14),
    ]);
    const move = dayMove(stored, { from: FRIDAY }, NOW);
    expect(move.to).toBe("2026-12-14");
    expect(move.visits.map(({ title, assignee_ids }) => [title, ...assignee_ids])).toEqual([["paint", "sam", "mia"], ["quote"]]);
    expect(move.save).toEqual([
      { id: "1", task_id: "paint", assignee_id: "sam", date: "2026-12-14", start: "09:00", end: "12:00" },
      { id: "2", task_id: "paint", assignee_id: "mia", date: "2026-12-14", start: "09:00", end: "12:00" },
      { id: "3", task_id: "quote", assignee_id: null, date: "2026-12-14", start: "13:00", end: "14:00" },
    ]);
  });

  it("uses the next gap when the time is taken, without taking the time of a visit that fits", () => {
    expect(landing(plan([
      visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "sink", "sam", TUESDAY, 11, 13), visit("3", "roof", "sam", WEDNESDAY, 8, 11),
    ]), { from: TUESDAY })).toEqual([
      `sink ${WEDNESDAY} 11:00 13:00 sam`, `paint ${WEDNESDAY} 13:00 15:00 sam`,
    ]);
  });

  it("goes a day further when there is no room, or the same task is already there", () => {
    expect(landing(plan([
      visit("1", "sink", "sam", TUESDAY, 9, 11), visit("2", "paint", "sam", TUESDAY, 13, 17),
      visit("3", "paint", "sam", WEDNESDAY, 8, 17), visit("4", "paint", "sam", THURSDAY, 13, 17),
    ]), { from: TUESDAY })).toEqual([`sink ${THURSDAY} 09:00 11:00 sam`, `paint ${FRIDAY} 13:00 17:00 sam`]);
  });

  it("leaves the visits that stay where they are, and gives their place on the new day to the others", () => {
    const stored = plan([
      visit("1", "fence", "sam", TUESDAY, 8, 12), visit("2", "fence", "mia", TUESDAY, 8, 12), visit("3", "sink", "sam", TUESDAY, 13, 17),
      visit("4", "roof", "sam", WEDNESDAY, 8, 12), visit("5", "attic", "mia", WEDNESDAY, 13, 17),
    ]);
    expect(landing(stored, { from: TUESDAY })).toEqual([`sink ${WEDNESDAY} 13:00 17:00 sam`, `fence ${THURSDAY} 08:00 12:00 sam mia`]);
    // One of a crew is enough: the whole visit stays.
    const move = dayMove(stored, { from: TUESDAY, keep: ["2"] }, NOW);
    expect(move.visits).toMatchObject([{ ids: ["3"], title: "sink", date: WEDNESDAY }]);
    expect(move.save.map(({ id }) => id)).toEqual(["3"]);
    expect(dayMove(stored, { from: TUESDAY, keep: ["1", "3"] }, NOW)).toMatchObject({ visits: [], save: [], remove: [], texts: [], full: [] });
    const two = plan([visit("1", "paint", "sam", TUESDAY, 9, 12), visit("2", "sink", "sam", TUESDAY, 12, 17), visit("3", "roof", "sam", WEDNESDAY, 8, 12)]);
    expect(landing(two, { from: TUESDAY })).toEqual([`sink ${WEDNESDAY} 12:00 17:00 sam`, `paint ${THURSDAY} 09:00 12:00 sam`]);
    expect(landing(two, { from: TUESDAY, keep: ["2"] })).toEqual([`paint ${WEDNESDAY} 12:00 15:00 sam`]);
  });

  it("names the day a crew's visit really lands on, when they are on the same task all week", () => {
    const week = [DATES[0], TUESDAY, WEDNESDAY, THURSDAY, FRIDAY].flatMap((date) =>
      ["sam", "mia"].map((id) => visit(`${id}/${date}`, "paint", id, date, 8, 16)));
    const move = dayMove(plan(week), { from: TUESDAY, person: "sam" }, NOW);
    expect(move.to).toBe("2026-12-14");
    expect(move.visits).toMatchObject([{ date: "2026-12-14", start: "08:00", assignee_ids: ["sam", "mia"], warning: null }]);
    // The rest of this week can't be chosen. Its weekend can, and so can the week after.
    expect(move.full).toEqual([DATES[0], WEDNESDAY, THURSDAY, FRIDAY]);
    expect(dayMove(plan(week), { from: TUESDAY, to: WEDNESDAY, person: "sam" }, NOW))
      .toMatchObject({ to: WEDNESDAY, visits: [{ date: "2026-12-14" }], full: [DATES[0], THURSDAY, FRIDAY] });
  });

  it("marks the day most of the visits go to, and the first of those", () => {
    const stored = plan([
      visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "quote", "mia", TUESDAY, 9, 11), visit("3", "sink", "mia", TUESDAY, 13, 15),
      visit("4", "gate", "mia", WEDNESDAY, 8, 17),
    ]);
    const move = dayMove(stored, { from: TUESDAY }, NOW);
    expect(move.visits.map(({ date }) => date)).toEqual([WEDNESDAY, THURSDAY, THURSDAY]);
    expect(move.to).toBe(THURSDAY);
    expect(dayMove(stored, { from: TUESDAY, keep: ["3"] }, NOW).to).toBe(WEDNESDAY);
  });

  it("leaves a day open while there is room for one of the visits", () => {
    const stored = plan([
      visit("1", "paint", "sam", TUESDAY, 8, 16), visit("2", "sink", "sam", TUESDAY, 16, 17), visit("3", "roof", "sam", WEDNESDAY, 9, 17),
      visit("4", "gate", "sam", THURSDAY, 8, 17),
    ]);
    expect(dayMove(stored, { from: TUESDAY }, NOW).full).toEqual([THURSDAY]);
  });

  it("with no day asked for, gives nobody work on their day off", () => {
    const stored = plan([visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "sink", "dana", TUESDAY, 9, 11)]);
    const [dana, mia, sam] = stored.members;
    const away = { ...stored, members: [dana, mia, { ...sam, availability: { [WEDNESDAY]: { start: null, end: null, breaks: [] } } }] };
    expect(landing(away, { from: TUESDAY })).toEqual([`sink ${WEDNESDAY} 09:00 11:00 dana`, `paint ${THURSDAY} 09:00 11:00 sam`]);
    expect(landing(away, { from: TUESDAY, to: WEDNESDAY })).toHaveLength(2);
    expect(dayMove(away, { from: TUESDAY, to: WEDNESDAY }, NOW).visits.map(({ warning }) => warning?.reason)).toContain("off");
  });

  it("goes where it is asked to, even on a day off, and says so", () => {
    const { visits } = dayMove(plan([visit("1", "paint", "sam", TUESDAY, 9, 11)]), { from: TUESDAY, to: "2026-12-12" }, NOW);
    expect(visits).toMatchObject([{ date: "2026-12-12", start: "09:00" }]);
  });

  it("leaves out finished tasks and visits that are over", () => {
    const stored = plan([
      visit("1", "paint", "sam", DATES[0], 1, 3), visit("2", "sink", "sam", DATES[0], 9, 11), visit("3", "roof", "sam", DATES[0], 12, 13),
    ], { roof: { done: true } });
    expect(landing(stored, { from: DATES[0] })).toEqual([`sink ${TUESDAY} 09:00 11:00 sam`]);
  });

  it("asks about every customer, also one whose reminders are off", () => {
    const customer_text = { customer: "Ana", on: true };
    const stored = plan([visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "sink", "sam", TUESDAY, 13, 14)],
      { paint: { customer_text }, sink: { customer_text: { ...customer_text, on: false } } });
    expect(dayMove(stored, { from: TUESDAY }, NOW).texts).toEqual(["paint", "sink"]);
    expect(dayMove(stored, { from: TUESDAY, person: "sam", giveTo: "mia" }, NOW).texts).toEqual([]);
    // Another day of a visit they expect before it.
    const longer = plan([visit("1", "paint", "sam", TUESDAY, 9, 11)], { paint: { customer_text, next_visit_starts: at(DATES[0], 17) } });
    expect(dayMove(longer, { from: TUESDAY }, NOW).texts).toEqual([]);
  });
});

describe("giving somebody's day away", () => {
  it("keeps the day and the times, and leaves the rest of the crew", () => {
    const stored = plan([
      visit("1", "paint", "sam", TUESDAY, 9, 12), visit("2", "paint", "dana", TUESDAY, 9, 12), visit("3", "roof", "dana", TUESDAY, 13, 15),
    ]);
    const move = dayMove(stored, { from: TUESDAY, person: "sam", giveTo: "mia" }, NOW);
    expect(move.to).toBe(TUESDAY);
    expect(move.save).toEqual([{ id: "1", task_id: "paint", assignee_id: "mia", date: TUESDAY, start: "09:00", end: "12:00" }]);
    expect(move.visits).toMatchObject([{ assignee_ids: ["mia", "dana"] }]);
  });

  it("only takes the person off when the other one is going already", () => {
    const stored = plan([visit("1", "paint", "sam", TUESDAY, 9, 12), visit("2", "paint", "mia", TUESDAY, 9, 12)]);
    expect(dayMove(stored, { from: TUESDAY, person: "sam", giveTo: "mia" }, NOW)).toMatchObject({ save: [], remove: ["1"] });
  });

  it("finds a gap around what the other person has", () => {
    expect(landing(plan([visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "roof", "mia", TUESDAY, 8, 10)]),
      { from: TUESDAY, person: "sam", giveTo: "mia" })).toEqual([`paint ${TUESDAY} 10:00 12:00 mia`]);
  });
});

describe("sharing the day of somebody who can't come", () => {
  const share = ["dana", "mia"];
  const ask = { from: TUESDAY, person: "sam", share };

  it("gives each visit to whoever is free at its time, so no customer hears about it", () => {
    const stored = plan([
      visit("1", "paint", "sam", TUESDAY, 8, 10), visit("2", "sink", "sam", TUESDAY, 10, 12), visit("3", "roof", "sam", TUESDAY, 13, 16),
      visit("4", "fence", "dana", TUESDAY, 9, 11), visit("5", "gate", "mia", TUESDAY, 13, 15),
    ]);
    const move = dayMove(stored, ask, NOW);
    expect(move.visits.map(({ title, start, was, assignee_ids }) => [title, start, was, ...assignee_ids])).toEqual([
      ["paint", "08:00", null, "mia"], ["sink", "10:00", null, "mia"], ["roof", "13:00", null, "dana"],
    ]);
    expect(move).toMatchObject({ to: TUESDAY, remove: [], texts: [], save: [{ id: "1", assignee_id: "mia" }, { id: "2", assignee_id: "mia" }, { id: "3", assignee_id: "dana" }] });
  });

  it("keeps a job with one person, whoever is on it already, and then shares the work", () => {
    const twice = [visit("1", "paint", "sam", TUESDAY, 8, 10), visit("2", "sink", "sam", TUESDAY, 10, 11), visit("3", "paint", "sam", TUESDAY, 13, 16)];
    expect(landing(plan(twice), ask)).toEqual([
      `paint ${TUESDAY} 08:00 10:00 dana`, `sink ${TUESDAY} 10:00 11:00 mia`, `paint ${TUESDAY} 13:00 16:00 dana`,
    ]);
    expect(landing(plan(twice, { paint: { assignee_ids: ["sam", "mia"] } }), ask)).toEqual([
      `paint ${TUESDAY} 08:00 10:00 mia`, `sink ${TUESDAY} 10:00 11:00 dana`, `paint ${TUESDAY} 13:00 16:00 mia`,
    ]);
  });

  it("looks for a gap that day when nobody is free then, and for a later day after that, with the same person", () => {
    const stored = plan([
      visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "sink", "sam", TUESDAY, 8, 14),
      visit("3", "fence", "dana", TUESDAY, 8, 12), visit("4", "gate", "mia", TUESDAY, 8, 13),
    ]);
    const move = dayMove(stored, ask, NOW);
    expect(move.visits).toMatchObject([
      { title: "paint", date: TUESDAY, start: "12:00", was: { start: "09:00" }, assignee_ids: ["dana"] },
      { title: "sink", date: WEDNESDAY, start: "08:00", was: null, assignee_ids: ["sam"] },
    ]);
    expect(move.remove).toEqual([]);
  });

  it("replaces only them in a crew, and with nobody whose time is out with a customer, who is off, or whose day is over", () => {
    const crew = [visit("1", "paint", "sam", TUESDAY, 9, 12), visit("2", "paint", "dana", TUESDAY, 9, 12)];
    expect(landing(plan(crew), ask)).toEqual([`paint ${TUESDAY} 09:00 12:00 mia dana`]);
    const alone = plan([visit("1", "paint", "sam", TUESDAY, 15, 17)]);
    const offers = [{ task_id: "x", times: [{ starts_at: at(TUESDAY, 15), ends_at: at(TUESDAY, 16) }], assignee_ids: ["dana"], picked: null }];
    expect(landing({ ...alone, offers }, ask)).toEqual([`paint ${TUESDAY} 15:00 17:00 mia`]);
    const hours = (start: string | null, end: string | null) => ({ availability: { [TUESDAY]: { start, end, breaks: [] } } });
    const members = [
      { id: "dana", name: "dana", ...hours(null, null) }, { id: "mia", name: "mia", ...hours(at(TUESDAY, 8), at(TUESDAY, 16)) }, { id: "sam", name: "sam" },
    ];
    expect(landing({ ...alone, members }, ask)).toEqual([`paint ${TUESDAY} 08:00 10:00 mia`]);
  });

  it("goes to the day that is picked, by themselves when they can", () => {
    const stored = plan([visit("1", "paint", "sam", TUESDAY, 9, 11), visit("2", "sink", "sam", TUESDAY, 13, 14), visit("3", "roof", "sam", WEDNESDAY, 8, 12)]);
    expect(landing(stored, { ...ask, to: WEDNESDAY })).toEqual([
      `paint ${WEDNESDAY} 09:00 11:00 dana`, `sink ${WEDNESDAY} 13:00 14:00 sam`,
    ]);
  });
});

describe("running late", () => {
  const noon = Date.parse(at(TUESDAY, 12));
  const later = (blocks: Block[], minutes: number, now = noon, fields: Record<string, Partial<DispatchTask>> = {}, told?: Promised) =>
    dayLater(plan(blocks, fields), {
      date: TUESDAY, person: "sam", minutes, promised: new Map(told ? [["their texts", told]] : []),
    }, now);
  const times = (move: ReturnType<typeof dayLater>) =>
    move.visits.map(({ title, start, end, was }) => [title, start, end, was ? `was ${was.start}` : "stays"].join(" "));

  it("pushes the next visit back, and the ones after it only as far as they are in the way", () => {
    // The roof keeps its time, so it isn't among them.
    const move = later([
      visit("1", "sink", "sam", TUESDAY, 13, 14), visit("2", "tap", "sam", TUESDAY, 14.75, 15.5), visit("3", "roof", "sam", TUESDAY, 18, 19),
    ], 60);
    expect(times(move)).toEqual(["sink 14:00 15:00 was 13:00", "tap 15:30 16:15 was 14:45"]);
    expect(move.save.map(({ id, start }) => [id, start])).toEqual([["1", "14:00"], ["2", "15:30"]]);
    expect(move).toMatchObject({ to: TUESDAY, remove: [], full: [] });
  });

  it("counts from when the customer was told they'd be there, when that is later than the visit", () => {
    const blocks = [visit("1", "sink", "sam", TUESDAY, 12.25, 13), visit("2", "tap", "sam", TUESDAY, 13.5, 14.5)];
    const told = { at: Date.parse(at(TUESDAY, 12.5)) + 5 * 60_000, driving: true };
    const sink = { sink: { conversation_id: "their texts" } };
    // The next customer knows the time it is booked for, and waits for all of it.
    expect(times(later(blocks, 30, noon, sink, told))).toEqual(["sink 13:05 13:50 was 12:35", "tap 14:20 15:20 was 13:30"]);
    expect(later(blocks, 30, noon, sink, told).save).toMatchObject([{ id: "1", start: "13:05" }, { id: "2", start: "14:20" }]);
    // Told that they'd be early, they are late for the visit all the same.
    expect(times(later(blocks, 30, noon, sink, { at: noon, driving: true }))).toEqual(["sink 12:45 13:30 was 12:15", "tap 14:00 15:00 was 13:30"]);
  });

  it("can still be late for a visit that should have begun, while somebody is driving there", () => {
    const blocks = [visit("1", "sink", "sam", TUESDAY, 11, 12.5), visit("2", "tap", "sam", TUESDAY, 13.5, 14.5)];
    const told = { at: Date.parse(at(TUESDAY, 12.25)), driving: true };
    const sink = { sink: { conversation_id: "their texts" } };
    expect(mayExpectThem(plan(blocks, { ...sink, tap: { conversation_id: "others" } }), { date: TUESDAY, person: "sam" }, noon)).toEqual(["their texts", "others"]);
    expect(times(later(blocks, 30, noon, sink, told))).toEqual(["sink 12:45 14:15 was 12:15", "tap 14:45 15:45 was 13:30"]);
    // Once they are there the work is under way, and only the next one gets later.
    expect(times(later(blocks, 30, noon, sink, { ...told, driving: false }))).toEqual(["tap 14:00 15:00 was 13:30"]);
    // They drive to the same customer again in the afternoon.
    expect(times(later(blocks, 30, noon, { ...sink, tap: { conversation_id: "their texts" } }, told))).toEqual(["tap 14:00 15:00 was 13:30"]);
  });

  it("moves two at the same time by the same", () => {
    expect(times(later([visit("1", "sink", "sam", TUESDAY, 13, 15), visit("2", "tap", "sam", TUESDAY, 14, 14.5), visit("3", "roof", "sam", TUESDAY, 15.5, 16)], 30)))
      .toEqual(["sink 13:30 15:30 was 13:00", "tap 14:30 15:00 was 14:00", "roof 16:00 16:30 was 15:30"]);
  });

  it("leaves work that is under way, finished work, other people and other days alone", () => {
    const blocks = [
      visit("1", "paint", "sam", TUESDAY, 11, 14), visit("2", "sink", "sam", TUESDAY, 11.75, 13), visit("3", "done", "sam", TUESDAY, 14, 15),
      visit("4", "roof", "mia", TUESDAY, 14, 15), visit("5", "tap", "sam", WEDNESDAY, 8, 9),
    ];
    // Somebody not there yet, a quarter of an hour in, is who this is for.
    expect(times(later(blocks, 30, noon, { done: { done: true } }))).toEqual(["sink 12:15 13:30 was 11:45"]);
  });

  it("takes the whole crew along, says what is wrong with the new time, and who is told", () => {
    const texted = { customer_text: { customer: "Ana", on: true, from: `${TUESDAY}T12:00`, next: `${TUESDAY}T16:00` } };
    const move = later([
      visit("1", "roof", "sam", TUESDAY, 16, 17), visit("2", "roof", "mia", TUESDAY, 16, 17),
    ], 120, noon, { roof: texted });
    expect(move.visits).toMatchObject([{ assignee_ids: ["sam", "mia"], start: "18:00", warning: { reason: "hours" } }]);
    expect(move.save.map(({ assignee_id, start, end }) => [assignee_id, start, end])).toEqual([["sam", "18:00", "19:00"], ["mia", "18:00", "19:00"]]);
    expect(move.texts).toEqual(["roof"]);
  });

  it("offers a text to everybody it can reach, and says whom it can't", () => {
    const reached = { customer: "Ana", customer_text: { customer: "Ana", on: true, from: `${TUESDAY}T12:00`, next: `${TUESDAY}T13:00` } };
    const move = later([
      visit("1", "roof", "sam", TUESDAY, 13, 14), visit("2", "sink", "sam", TUESDAY, 14, 15), visit("3", "tap", "sam", TUESDAY, 15, 16),
      visit("4", "own", "sam", TUESDAY, 16, 17), visit("5", "gate", "sam", TUESDAY, 17, 18), visit("6", "paint", "sam", TUESDAY, 18, 19),
      visit("7", "far", "sam", TUESDAY, 23, 23.5),
    ], 60, noon, {
      roof: reached, sink: { customer: "Bo", customer_text: { customer: "Bo", on: false } }, tap: { customer_text: { customer: null, on: false } },
      own: { customer: "Di" }, far: { customer: "Cy" }, gate: { conversation_id: "thread" },
    });
    expect(move.texts).toEqual(["roof", "sink", "tap"]);
    expect(move.visits.map(({ customer, untold }) => [customer, untold]))
      .toEqual([["Ana", false], ["Bo", false], [null, false], ["Di", true], [null, true], [null, false]]);
  });
});
