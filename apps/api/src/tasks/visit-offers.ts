import { MOST_OFFERED_TIMES } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { unwrap } from "../routes/core/http";
import { assignedPlan, crewTime } from "./dispatch";
import type { StoredPlan } from "./dispatch";
import { USUAL_MINUTES, withUsualHours } from "./fill-week";
import { instantAt, isWeekend, loosePlan, wallClock } from "./planner";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A time stops being offered this long before it starts. */
export const OFFER_LEAD_MS = 2 * 60 * MINUTE;
/** How long a customer has to answer. */
const OFFER_LASTS_MS = 3 * DAY;
const FURTHEST_MS = 60 * DAY;
const SHORTEST_VISIT = 5 * MINUTE;
const LONGEST_VISIT = 12 * 60 * MINUTE;
/** Every second time is looked for after lunch, so the choice isn't three early mornings. */
const AFTERNOON = "13:00";

const ms = Date.parse;

/** Dates and times are the workspace's own, like everywhere in the planner. */
export interface OfferedTime {
  date: string;
  start: string;
  end: string;
  /** Somebody who would go is already taken then. It says no more than that. */
  busy: boolean;
}

export interface BusyTime {
  assignee_id: string;
  starts_at: string;
  ends_at: string;
}

/** When people are taken, on every line, by visits and by times offered to other customers. */
export async function busyTimes(
  db: SupabaseClient, companyId: string, taskId: string, from: string, to: string,
): Promise<BusyTime[]> {
  return unwrap<BusyTime[]>(
    await db.rpc("api_busy_times", { p_company_id: companyId, p_from: from, p_to: to, p_task_id: taskId }),
    "busy times",
  );
}

interface Instants {
  starts_at: string;
  ends_at: string;
}

/** The instants of the times somebody chose, soonest first. Null when one of them can't be offered. */
export function offeredInstants(times: Omit<OfferedTime, "busy">[], timeZone: string, now: number): Instants[] | null {
  const instants = times.map(({ date, start, end }) => ({
    from: instantAt(date, start, timeZone) ?? Number.NaN, until: instantAt(date, end, timeZone) ?? Number.NaN,
  }));
  const fits = instants.every(({ from, until }) =>
    from >= now + OFFER_LEAD_MS && from <= now + FURTHEST_MS && until - from >= SHORTEST_VISIT && until - from <= LONGEST_VISIT);
  if (!fits || new Set(instants.map(({ from }) => from)).size < instants.length) return null;
  return instants.toSorted((a, b) => a.from - b.from)
    .map(({ from, until }) => ({ starts_at: new Date(from).toISOString(), ends_at: new Date(until).toISOString() }));
}

/** The last moment a number still answers it. */
export function offerExpiresAt(times: Instants[], now: number): string {
  const last = Math.max(...times.map((time) => ms(time.starts_at)));
  return new Date(Math.min(now + OFFER_LASTS_MS, last - OFFER_LEAD_MS)).toISOString();
}

export function shownTimes(times: Instants[], people: string[], busy: BusyTime[], timeZone: string): OfferedTime[] {
  return times.map((time) => {
    const { date, time: start } = wallClock(ms(time.starts_at), timeZone);
    return {
      date, start, end: wallClock(ms(time.ends_at), timeZone).time,
      busy: busy.some((taken) => people.includes(taken.assignee_id) &&
        ms(taken.starts_at) < ms(time.ends_at) && ms(taken.ends_at) > ms(time.starts_at)),
    };
  });
}

/**
 * Three times to start from, on different days from tomorrow on, when everybody
 * going is free. With nobody chosen yet, one person being free is enough.
 */
export function suggestedTimes(stored: StoredPlan, busy: BusyTime[], ask: {
  taskId: string;
  people: string[];
  minutes?: number;
}, now: number): Instants[] {
  const task = stored.tasks.find((entry) => entry.id === ask.taskId);
  if (!task) return [];
  const known = withUsualHours(loosePlan(assignedPlan(stored)));
  const plan = {
    ...known,
    blocks: [...known.blocks, ...busy.map((taken, index) => ({
      ...taken, id: `busy-${index}`, task_id: "", locked: false, visit: false, address_confirmed: false,
    }))],
  };
  const minutes = ask.minutes ?? task.dispatch_estimate ?? USUAL_MINUTES;
  const crews = ask.people.length > 0 ? [ask.people] : plan.members.map((member) => [member.id]);
  const { date: today } = wallClock(now, plan.timezone);
  const freeOn = (day: StoredPlan["days"][number], from: number) => {
    const times = crews.flatMap((crew) => crewTime(plan, day, { task, crew, minutes }, from) ?? []);
    return times.length > 0 ? Math.min(...times) : null;
  };
  const days = plan.days.filter((day) => day.date > today);
  const found: number[] = [];
  for (const day of days) {
    if (found.length === MOST_OFFERED_TIMES) break;
    const noon = found.length % 2 === 1 ? instantAt(day.date, AFTERNOON, plan.timezone) : null;
    const time = (noon === null ? null : freeOn(day, noon)) ?? freeOn(day, now + OFFER_LEAD_MS);
    if (time !== null) found.push(time);
  }
  // With no room at all there is still something to change, marked as taken.
  for (const day of days.filter((entry) => !entry.closed && !isWeekend(entry.date))) {
    if (found.length === MOST_OFFERED_TIMES) break;
    if (!day.opens_at || found.some((time) => wallClock(time, plan.timezone).date === day.date)) continue;
    found.push(ms(day.opens_at));
  }
  return found.toSorted((a, b) => a - b)
    .map((time) => ({ starts_at: new Date(time).toISOString(), ends_at: new Date(time + minutes * MINUTE).toISOString() }));
}
