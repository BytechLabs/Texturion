import { assignedPlan, crewTime } from "./dispatch";
import type { DispatchDay, DispatchPlan, DispatchTask, StoredPlan } from "./dispatch";
import { instantAt, isWeekend, loosePlan, plannerWeek, USUAL_END, USUAL_START, wallClock } from "./planner";
import type { BookingToSave } from "./planner";

/** How long a visit is when nobody has said. */
export const USUAL_MINUTES = 120;
/** What one save takes. */
const MOST_BOOKINGS = 200;
const MINUTE = 60_000;
const ms = Date.parse;

export interface FilledWeek {
  /** Who the tasks nobody is on went to. Null when every task already has somebody. */
  people: string[] | null;
  visits: { task_id: string; title: string; date: string; start: string; end: string; assignee_ids: string[] }[];
  /** What to send to save it. */
  save: (BookingToSave & { id: string })[];
  /** Tasks whose customer is told they are booked. */
  texts: string[];
  /** How many tasks there was no room for. */
  left: number;
}

/** A workspace that never set hours works the usual ones here, so nothing is booked at midnight or on a Sunday. */
export function withUsualHours(plan: DispatchPlan): DispatchPlan {
  const usual = (day: DispatchDay, time: string) => new Date(instantAt(day.date, time, plan.timezone) ?? ms(day.start)).toISOString();
  return {
    ...plan,
    days: plan.days.map((day) => day.closed || day.opens_at ? day : {
      ...day, closed: isWeekend(day.date), opens_at: usual(day, USUAL_START), closes_at: usual(day, USUAL_END),
    }),
  };
}

/** The day it is due, else the ones before it, else after. Late or without a day: as soon as there is room. */
function daysToTry(days: DispatchDay[], due: string | null): DispatchDay[] {
  if (due === null || !days.some((day) => day.date === due)) return days;
  const [before, after] = [days.filter((day) => day.date <= due), days.filter((day) => day.date > due)];
  return [...before.toReversed(), ...after];
}

/**
 * Books every task that has no visit yet. Whoever is on a task goes. The others are shared between `people`: whoever has
 * been going on visits, unless somebody chose.
 */
export function fillWeek(stored: StoredPlan, recent: StoredPlan["blocks"], people: string[] | undefined, now: number): FilledWeek {
  const { today, tasks: listed } = plannerWeek(stored, now);
  const shown = new Map(listed.map((task) => [task.id, task]));
  const plan = withUsualHours(loosePlan(assignedPlan(stored)));
  const everybody = plan.members.map((member) => member.id);
  const onIt = (task: DispatchTask) => (task.assignee_ids ?? []).filter((id) => everybody.includes(id));
  const busy = new Set([...stored.blocks, ...recent].map((block) => block.assignee_id));
  const usual = everybody.filter((id) => busy.has(id));
  const crewPool = people ?? (usual.length > 0 ? usual : everybody);

  const dueOf = (task: DispatchTask) => shown.get(task.id)?.due ?? null;
  const waiting = plan.tasks.filter((task) => !task.done && shown.get(task.id)?.booked === false)
    .toSorted((a, b) => (dueOf(a) ?? "9999").localeCompare(dueOf(b) ?? "9999") || (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const days = plan.days.filter((day) => day.date >= today);

  /** The first day with room for this crew, at the time the task is due when they are free then. */
  const roomFor = (task: DispatchTask, crew: string[], minutes: number): number | null => {
    for (const day of daysToTry(days, dueOf(task))) {
      const asked = task.due_at && dueOf(task) === day.date ? ms(task.due_at) : null;
      const visit = { task, crew, minutes };
      if (asked !== null && asked >= now && crewTime(plan, day, visit, asked) === asked) return asked;
      const time = crewTime(plan, day, visit, now);
      if (time !== null) return time;
    }
    return null;
  };
  const bookedOn = (id: string) => plan.blocks.filter((block) => block.assignee_id === id).length;

  const filled: FilledWeek = { people: null, visits: [], save: [], texts: [], left: 0 };
  for (const task of waiting) {
    const minutes = task.dispatch_estimate ?? USUAL_MINUTES;
    const crew = onIt(task);
    if (crew.length === 0) filled.people = crewPool;
    const order = daysToTry(days, dueOf(task)).map((day) => day.date);
    const [best] = (crew.length > 0 ? [crew] : crewPool.map((id) => [id])).flatMap((going) => {
      const time = roomFor(task, going, minutes);
      if (time === null) return [];
      return [{ going, time, day: order.indexOf(wallClock(time, plan.timezone).date) }];
    }).toSorted((a, b) => a.day - b.day || a.time - b.time || bookedOn(a.going[0]) - bookedOn(b.going[0]));
    if (!best || filled.save.length + best.going.length > MOST_BOOKINGS) {
      filled.left += 1;
      continue;
    }
    const until = best.time + minutes * MINUTE;
    const { date, time: start } = wallClock(best.time, plan.timezone);
    const { time: end } = wallClock(until, plan.timezone);
    for (const assignee_id of best.going) {
      const id = crypto.randomUUID();
      filled.save.push({ id, task_id: task.id, assignee_id, date, start, end });
      const visit = Boolean(task.address);
      plan.blocks.push({
        id, task_id: task.id, assignee_id, locked: false, visit, address_confirmed: visit,
        starts_at: new Date(best.time).toISOString(), ends_at: new Date(until).toISOString(),
      });
    }
    filled.visits.push({ task_id: task.id, title: task.title, date, start, end, assignee_ids: best.going });
    const text = shown.get(task.id)?.customer_text;
    if (text?.on && `${date}T${start}` > text.from) filled.texts.push(task.id);
  }
  filled.visits = filled.visits.toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return filled;
}
