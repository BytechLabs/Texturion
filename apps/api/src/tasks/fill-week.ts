import { assignedPlan, crewTime } from "./dispatch";
import type { DispatchDay, DispatchPlan, DispatchTask, OpenOffer, StoredPlan } from "./dispatch";
import { goesOn, hearsAbout, hoursOn, instantAt, isWeekend, loosePlan, plannerWeek, USUAL_END, USUAL_START, wallClock, wallTime, withOfferedTimes } from "./planner";
import type { BookingToSave } from "./planner";

/** How long a visit is when nobody has said. */
export const USUAL_MINUTES = 120;
/** What one save takes. */
const MOST_BOOKINGS = 200;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ms = Date.parse;

export interface FilledWeek {
  /** Who the tasks nobody is on went to. Null when every task already has somebody. */
  people: string[] | null;
  visits: {
    task_id: string; title: string; date: string; start: string; end: string; assignee_ids: string[];
    /** The same weekday, hours and people as in the last week this job ran. */
    carried: boolean;
  }[];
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

interface Visit {
  date: string;
  time: number;
  minutes: number;
  crew: string[];
}

const daysLater = (date: string, days: number) => new Date(ms(date) + days * DAY).toISOString().slice(0, 10);

/** Somebody who works that day and has nothing else then. */
function isFree(plan: StoredPlan, day: DispatchDay, id: string, from: number, until: number): boolean {
  return !hoursOn(plan, day, id).off &&
    plan.blocks.every((block) => block.assignee_id !== id || ms(block.starts_at) >= until || ms(block.ends_at) <= from);
}

/**
 * The visit for a time the customer answered with. Whoever is on the task goes. With nobody on it, it is whoever they
 * were promised, or else the first of `pool` who is free then. Null when nobody is.
 */
function asPicked(plan: StoredPlan, offer: OpenOffer, onIt: string[], pool: string[]): Visit | null {
  const at = offer.picked === null ? undefined : offer.times[offer.picked - 1];
  const day = at && plan.days.find((candidate) => ms(candidate.start) <= ms(at.starts_at) && ms(at.starts_at) < ms(candidate.end));
  if (!at || !day) return null;
  const [time, until] = [ms(at.starts_at), ms(at.ends_at)];
  const promised = offer.assignee_ids.length > 0 ? [offer.assignee_ids] : [];
  const crew = (onIt.length > 0 ? [onIt] : [...promised, ...pool.map((id) => [id])])
    .find((going) => going.every((id) => isFree(plan, day, id, time, until)));
  return crew ? { date: day.date, time, minutes: (until - time) / MINUTE, crew } : null;
}

/**
 * A job that ran for several days comes again: every visit of the last seven days it ran, on the same weekday, at the
 * same hour, with the same people. Whoever is away or busy then stays out of it, and so does a day with nobody left.
 */
function lastWeekAgain(stored: StoredPlan, taskId: string, recent: StoredPlan["blocks"], now: number): Visit[] {
  const { timezone, days, members } = stored;
  const ran = recent.flatMap(({ task_id, assignee_id: id, starts_at, ends_at }) => {
    if (task_id !== taskId || !id || !members.some((member) => member.id === id)) return [];
    return [{ ...wallClock(ms(starts_at), timezone), id, minutes: (ms(ends_at) - ms(starts_at)) / MINUTE }];
  });
  const last = ran.map(({ date }) => date).toSorted().at(-1) ?? "";
  const week = ran.filter(({ date }) => date > daysLater(last, -7));
  if (new Set(week.map(({ date }) => date)).size < 2) return [];

  const visits = new Map<string, Visit>();
  for (const { id, minutes, ...was } of week) {
    let { date } = was;
    while (date < days[0].date) date = daysLater(date, 7);
    const day = days.find((candidate) => candidate.date === date);
    const time = instantAt(date, was.time, timezone);
    if (!day || time === null || time < now || !isFree(stored, day, id, time, time + minutes * MINUTE)) continue;
    const key = `${time} ${minutes}`;
    visits.set(key, { date, time, minutes, crew: [...(visits.get(key)?.crew ?? []), id] });
  }
  return [...visits.values()].toSorted((a, b) => a.time - b.time);
}

/**
 * Books every task that has no visit yet, except one whose customer is still picking a time. Whoever is on a task goes.
 * The others are shared between `people`: whoever has been going on visits, unless somebody chose. With `carriesOn`, a
 * job that ran for days goes on as it was.
 */
export function fillWeek(
  asRead: StoredPlan, recent: StoredPlan["blocks"], people: string[] | undefined, now: number, carriesOn = false,
): FilledWeek {
  const { today, tasks: listed } = plannerWeek(asRead, now);
  const offers = asRead.offers ?? [];
  const isPicking = new Set(offers.flatMap((offer) => offer.picked === null ? [offer.task_id] : []));
  const stored = withOfferedTimes({ ...asRead, offers: offers.filter((offer) => offer.picked === null) });
  const shown = new Map(listed.map((task) => [task.id, task]));
  const plan = withUsualHours(loosePlan(assignedPlan(stored)));
  const everybody = plan.members.map((member) => member.id);
  const onIt = (task: DispatchTask) => (task.assignee_ids ?? []).filter((id) => everybody.includes(id));
  const busy = new Set([...asRead.blocks, ...recent].map((block) => block.assignee_id));
  const usual = everybody.filter((id) => busy.has(id));
  const crewPool = people ?? (usual.length > 0 ? usual : everybody);

  const dueOf = (task: DispatchTask) => shown.get(task.id)?.due ?? null;
  const waiting = plan.tasks
    .filter((task) => !task.done && !isPicking.has(task.id) && (shown.get(task.id)?.booked === false || (carriesOn && goesOn(task, stored))))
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
  /** False when that is more than one save takes. */
  const book = (task: DispatchTask, visits: Visit[], carried: boolean): boolean => {
    if (filled.save.length + visits.flatMap(({ crew }) => crew).length > MOST_BOOKINGS) return false;
    for (const { date, time, minutes, crew } of visits) {
      const until = time + minutes * MINUTE;
      const { time: start } = wallClock(time, plan.timezone);
      const { time: end } = wallClock(until, plan.timezone);
      for (const assignee_id of crew) {
        const id = crypto.randomUUID();
        filled.save.push({ id, task_id: task.id, assignee_id, date, start, end });
        const visit = Boolean(task.address);
        plan.blocks.push({
          id, task_id: task.id, assignee_id, locked: false, visit, address_confirmed: visit,
          starts_at: new Date(time).toISOString(), ends_at: new Date(until).toISOString(),
        });
      }
      filled.visits.push({ task_id: task.id, title: task.title, date, start, end, assignee_ids: crew, carried });
    }
    const text = shown.get(task.id)?.customer_text;
    if (text && hearsAbout(text, wallTime(wallClock(visits[0].time, plan.timezone)))) filled.texts.push(task.id);
    return true;
  };

  // These keep their hours, so everything else goes in between. What a customer picked comes before anything else.
  const settled = new Set<string>();
  for (const offer of offers) {
    const task = waiting.find((candidate) => candidate.id === offer.task_id);
    if (!task) continue;
    settled.add(task.id);
    const visit = asPicked({ ...stored, blocks: plan.blocks }, offer, onIt(task), crewPool);
    if (onIt(task).length === 0 && visit?.crew !== offer.assignee_ids) filled.people = crewPool;
    if (!visit || !book(task, [visit], false)) filled.left += 1;
  }
  for (const task of carriesOn ? waiting : []) {
    if (settled.has(task.id)) continue;
    const visits = lastWeekAgain({ ...stored, blocks: plan.blocks }, task.id, recent, now);
    if (visits.length > 0 && book(task, visits, true)) settled.add(task.id);
  }
  for (const task of waiting) {
    if (settled.has(task.id)) continue;
    const minutes = task.dispatch_estimate ?? USUAL_MINUTES;
    const crew = onIt(task);
    if (crew.length === 0) filled.people = crewPool;
    const order = daysToTry(days, dueOf(task)).map((day) => day.date);
    const [best] = (crew.length > 0 ? [crew] : crewPool.map((id) => [id])).flatMap((going) => {
      const time = roomFor(task, going, minutes);
      if (time === null) return [];
      return [{ going, time, day: order.indexOf(wallClock(time, plan.timezone).date) }];
    }).toSorted((a, b) => a.day - b.day || a.time - b.time || bookedOn(a.going[0]) - bookedOn(b.going[0]));
    const visit = best && { date: wallClock(best.time, plan.timezone).date, time: best.time, minutes, crew: best.going };
    if (!visit || !book(task, [visit], false)) filled.left += 1;
  }
  filled.visits = filled.visits.toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return filled;
}
