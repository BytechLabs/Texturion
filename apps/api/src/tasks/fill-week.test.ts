import { describe, expect, it } from "vitest";

import type { DispatchTask, StoredPlan } from "./dispatch";
import { fillWeek } from "./fill-week";

type Block = StoredPlan["blocks"][number];

/** Monday to Sunday, 8 to 5 in Los Angeles, with the weekend off. It is Monday at 6. */
const DATES = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const NOW = Date.parse("2026-12-07T14:00:00Z");
const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY] = DATES;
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
const shifted = (iso: string) => new Date(Date.parse(iso) + 7 * 86_400_000).toISOString().slice(0, 10);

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

  it("leaves work alone whose customer is picking a time, and keeps the times free they can pick", () => {
    const times = [8, 13].map((hour) => ({ starts_at: at(MONDAY, hour), ends_at: at(MONDAY, hour + 2) }));
    const offer = { task_id: "heater", times, assignee_ids: ["sam"], picked: null };
    const stored = plan({ heater: { ...sam, due_on: MONDAY }, paint: sam, sink: { ...sam, dispatch_estimate: 180 }, tap: { assignee_ids: ["mia"] } });
    expect(filled({ ...stored, offers: [offer] })).toEqual([
      `tap ${MONDAY} 08:00 10:00 mia`, `paint ${MONDAY} 10:00 12:00 sam`, `sink ${TUESDAY} 08:00 11:00 sam`,
    ]);
    expect(fillWeek({ ...stored, offers: [offer] }, [], undefined, NOW).left).toBe(0);
  });

  it("books what a customer picked at that time, with somebody who is free then", () => {
    const at13 = { starts_at: at(TUESDAY, 13), ends_at: at(TUESDAY, 16) };
    const offer = { task_id: "heater", times: [{ starts_at: at(MONDAY, 8), ends_at: at(MONDAY, 11) }, at13], assignee_ids: ["sam"], picked: 2 };
    const line = (stored: StoredPlan, people?: string[]) => filled({ ...stored, offers: [offer] }, people).find((visited) => visited.startsWith("heater"));
    expect(line(plan({ heater: {} }))).toBe(`heater ${TUESDAY} 13:00 16:00 sam`);
    const taken = [visit("roof", "sam", TUESDAY, 12, 14)];
    expect(line(plan({ heater: {}, roof: { done: true } }, taken), ["sam", "mia"])).toBe(`heater ${TUESDAY} 13:00 16:00 mia`);
    // Whoever is on it isn't taken off, so somebody has to look at it.
    const stuck = plan({ heater: sam, paint: sam }, taken);
    expect(line(stuck)).toBeUndefined();
    expect(fillWeek({ ...stuck, offers: [offer] }, [], undefined, NOW)).toMatchObject({ left: 1, visits: [{ task_id: "paint" }] });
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

  describe("a job that ran for days last week", () => {
    const [LAST_MONDAY, LAST_TUESDAY, LAST_THURSDAY] = ["2026-11-30", "2026-12-01", "2026-12-03"];
    const again = { last_visit_ends: at(LAST_THURSDAY, 12), days_before: 3 };
    const ran = [
      visit("house", "mia", LAST_MONDAY, 7, 16), { ...visit("house", "sam", LAST_MONDAY, 7, 16), id: "two" },
      visit("house", "sam", LAST_TUESDAY, 7, 16), visit("house", "sam", LAST_THURSDAY, 8, 12),
      visit("house", "sam", "2026-11-24", 8, 12), visit("sink", "sam", LAST_TUESDAY, 16, 17),
    ];
    const carry = (stored: StoredPlan, recent = ran) => fillWeek(stored, recent, undefined, NOW, true);
    const lines = ({ visits }: ReturnType<typeof fillWeek>) =>
      visits.map(({ title, date, start, end, assignee_ids, carried }) => [title, date, start, end, ...assignee_ids, ...(carried ? ["again"] : [])].join(" "));

    it("comes again on the same weekdays, at the same hours, with the same people", () => {
      const stored = plan({ house: again, sink: { ...sam, last_visit_ends: at(LAST_TUESDAY, 17), days_before: 1 } });
      expect(lines(carry(stored))).toEqual([
        `house ${MONDAY} 07:00 16:00 mia sam again`, `house ${TUESDAY} 07:00 16:00 sam again`,
        `sink ${WEDNESDAY} 08:00 10:00 sam`, `house ${THURSDAY} 08:00 12:00 sam again`,
      ]);
      expect(carry(stored).save).toHaveLength(5);
      expect(filled(stored, undefined, ran)).toContain(`house ${MONDAY} 08:00 10:00 mia`);
    });

    it("leaves out whoever is away or busy, and a day with nobody left", () => {
      const off = { [MONDAY]: { start: null, end: null, breaks: [] }, [TUESDAY]: { start: null, end: null, breaks: [] } };
      const stored = plan({ house: again, roof: { ...sam, last_visit_ends: at(THURSDAY, 9) } }, [visit("roof", "sam", THURSDAY, 8, 9)]);
      const away = { ...stored, members: stored.members.map((member) => member.id === "sam" ? { ...member, availability: off } : member) };
      expect(lines(carry(away))).toEqual([`house ${MONDAY} 07:00 16:00 mia again`]);
    });

    it("also goes on in a week that is planned before this one is over", () => {
      const nextWeek = plan({ house: { last_visit_ends: at(DATES[3], 12), days_before: 3 } });
      const ahead = { ...nextWeek, days: nextWeek.days.slice(7) };
      const now = ran.slice(0, 4).map((block) => ({ ...block, starts_at: at(shifted(block.starts_at), 8), ends_at: at(shifted(block.starts_at), 12) }));
      expect(lines(carry(ahead, now)).map((line) => line.split(" ")[1])).toEqual([DATES[7], DATES[8], DATES[10]]);
      expect(fillWeek(ahead, now, undefined, NOW).visits).toEqual([]);
    });

    it("tells the customer about the first day only when they don't expect one", () => {
      const customer_text = { customer: "Ana", on: true };
      const stored = plan({ house: { ...again, customer_text } }, [], 8);
      expect(carry({ ...stored, days: stored.days.slice(1) }).texts).toEqual(["house"]);
      const expects = plan({ house: { ...again, customer_text, next_visit_starts: at(MONDAY, 7) } });
      expect(carry({ ...expects, days: expects.days.slice(1) }).texts).toEqual([]);
    });
  });

  it("asks about every customer, also one whose reminders are off", () => {
    const customer_text = { customer: "Ana", on: true };
    const stored = plan({
      soon: { ...sam, customer_text }, later: { ...sam, customer_text, due_on: TUESDAY },
      quiet: { ...sam, customer_text: { ...customer_text, on: false }, due_on: TUESDAY },
    });
    expect(fillWeek(stored, [], undefined, NOW).texts).toEqual(["later", "quiet", "soon"]);
  });
});
