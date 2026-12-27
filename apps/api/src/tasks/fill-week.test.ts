import { describe, expect, it } from "vitest";

import type { DispatchTask, StoredPlan } from "./dispatch";
import { fillWeek } from "./fill-week";

type Block = StoredPlan["blocks"][number];

/** Monday to Sunday, 8 to 5 in Los Angeles, with the weekend off. It is Monday at 6. */
const DATES = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const NOW = Date.parse("2026-12-07T14:00:00Z");
const [MONDAY, TUESDAY, , THURSDAY] = DATES;
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T08:00:00Z`) + hour * 3_600_000).toISOString();

const visit = (task_id: string, assignee_id: string | null, date: string, from: number, to: number): Block => ({
  id: `${task_id}-${date}`, task_id, assignee_id, starts_at: at(date, from), ends_at: at(date, to), locked: false, visit: false,
  address_confirmed: false,
});

function plan(tasks: Record<string, Partial<DispatchTask>>, blocks: Block[] = [], opens: number | null = 8): StoredPlan {
  return {
    timezone: "America/Los_Angeles", revision: 0, queue_truncated: false, blocks,
    members: ["dana", "mia", "sam"].map((id) => ({ id, name: id })),
    days: DATES.map((date, index) => {
      const closed = index % 7 > 4;
      const hours = closed || opens === null ? null : { from: at(date, opens), to: at(date, 17) };
      return { date, start: at(date, 0), end: at(date, 24), closed, opens_at: hours?.from ?? null, closes_at: hours?.to ?? null };
    }),
    tasks: Object.entries(tasks).map(([id, fields]) => ({
      id, title: id, due_on: null, due_at: null, dispatch_estimate: null, windows: [], assigned_user_id: null, address: null,
      lat: null, lng: null, updated_at: "2026-12-01T00:00:00Z", done: false, scheduled_count: 0, ...fields,
    })),
  };
}

function filled(stored: StoredPlan, people?: string[], recent: Block[] = []) {
  const week = fillWeek(stored, recent, people, NOW);
  return week.visits.map(({ title, date, start, end, assignee_ids }) => [title, date, start, end, ...assignee_ids].join(" "));
}

const sam = { assignee_ids: ["sam"] };

describe(fillWeek, () => {
  it("gives everything still to book a time, one after the other, and leaves the rest alone", () => {
    const stored = plan({
      paint: sam, sink: { ...sam, dispatch_estimate: 60 }, done: { ...sam, done: true },
      roof: { ...sam, last_visit_ends: at(TUESDAY, 11) },
    }, [visit("roof", "sam", MONDAY, 8, 11)]);
    expect(filled(stored)).toEqual([`paint ${MONDAY} 11:00 13:00 sam`, `sink ${MONDAY} 13:00 14:00 sam`]);
    const { save } = fillWeek(stored, [], undefined, NOW);
    expect(save).toEqual([
      expect.objectContaining({ task_id: "paint", assignee_id: "sam", date: MONDAY, start: "11:00", end: "13:00" }),
      expect.objectContaining({ task_id: "sink", start: "13:00" }),
    ]);
  });

  it("keeps a task on the day and at the time it is due, and does late work first", () => {
    expect(filled(plan({
      someday: sam, thursday: { ...sam, due_on: THURSDAY }, two: { ...sam, due_at: at(TUESDAY, 14) }, late: { ...sam, due_on: "2026-12-01" },
    }))).toEqual([
      `late ${MONDAY} 08:00 10:00 sam`, `someday ${MONDAY} 10:00 12:00 sam`,
      `two ${TUESDAY} 14:00 16:00 sam`, `thursday ${THURSDAY} 08:00 10:00 sam`,
    ]);
  });

  it("goes earlier rather than late when the day it is due is full", () => {
    expect(filled(plan({ job: {}, quote: { ...sam, due_on: TUESDAY } }, [visit("job", "sam", TUESDAY, 8, 17)])))
      .toContain(`quote ${MONDAY} 08:00 10:00 sam`);
  });

  it("keeps weekends free until somebody sets hours", () => {
    const [saturday, nextMonday] = [DATES[5], DATES[7]];
    const stored = plan({ one: sam, two: { ...sam, dispatch_estimate: 480 } }, DATES.slice(0, 5).map((date) => visit("job", "sam", date, 8, 15)), null);
    const never = { ...stored, days: stored.days.map((day) => ({ ...day, closed: false })) };
    expect(filled(never)).toEqual([`one ${MONDAY} 15:00 17:00 sam`, `two ${nextMonday} 08:00 16:00 sam`]);
    const works = { [saturday]: { start: at(saturday, 8), end: at(saturday, 17), breaks: [] } };
    expect(filled({ ...never, members: [{ id: "sam", name: "Sam", availability: works }] })).toContain(`two ${saturday} 08:00 16:00 sam`);
  });

  it("finds a time when the whole crew is free", () => {
    expect(filled(plan(
      { crew: { assignee_ids: ["mia", "sam"] }, a: {}, b: {} },
      [visit("a", "mia", MONDAY, 8, 10), visit("b", "sam", MONDAY, 10, 12)],
    )).filter((line) => line.startsWith("crew"))).toEqual([`crew ${MONDAY} 12:00 14:00 mia sam`]);
  });

  it("shares tasks nobody is on between the people who go on visits, or whoever is chosen", () => {
    const stored = plan({ one: {}, two: {}, three: {} });
    const recent = [visit("old", "mia", "2026-12-01", 9, 10), visit("old", "sam", "2026-12-02", 9, 10)];
    expect(filled(stored, undefined, recent)).toEqual([
      `one ${MONDAY} 08:00 10:00 mia`, `two ${MONDAY} 08:00 10:00 sam`, `three ${MONDAY} 10:00 12:00 mia`,
    ]);
    expect(fillWeek(stored, recent, undefined, NOW).people).toEqual(["mia", "sam"]);
    expect(filled(stored, ["dana"], recent)).toEqual([
      `one ${MONDAY} 08:00 10:00 dana`, `two ${MONDAY} 10:00 12:00 dana`, `three ${MONDAY} 12:00 14:00 dana`,
    ]);
    expect(fillWeek(plan({ mine: sam }), [], undefined, NOW).people).toBeNull();
  });

  it("leaves time to drive from one address to the next", () => {
    const [here, there] = [{ address: "1 Elm St", lat: 34, lng: -118 }, { address: "9 Oak St", lat: 34.1, lng: -118 }];
    expect(filled(plan({ here: { ...sam, ...here }, there: { ...sam, ...there } })))
      .toEqual([`here ${MONDAY} 08:00 10:00 sam`, `there ${MONDAY} 10:30 12:30 sam`]);
  });

  it("works usual hours where none are set, and says what there was no room for", () => {
    expect(filled(plan({ paint: sam }, [], null))).toEqual([`paint ${MONDAY} 08:00 10:00 sam`]);
    const stored = plan({ paint: { ...sam, dispatch_estimate: 700 } });
    expect(fillWeek(stored, [], undefined, NOW)).toMatchObject({ visits: [], save: [], left: 1 });
  });

  it("tells the customers who get texts, when there is time to", () => {
    const customer_text = { customer: "Ana", on: true };
    const stored = plan({
      soon: { ...sam, customer_text }, later: { ...sam, customer_text, due_on: TUESDAY },
      quiet: { ...sam, customer_text: { ...customer_text, on: false }, due_on: TUESDAY },
    });
    expect(fillWeek(stored, [], undefined, NOW).texts).toEqual(["later"]);
  });
});
