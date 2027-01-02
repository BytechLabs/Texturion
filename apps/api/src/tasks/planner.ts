import { companySettingDefault, hasBusinessHours, instantForWallClock, wallClockInZone, WORK_UNDER_WAY_MINUTES } from "@loonext/shared";
import type { BusinessHours, Weekday } from "@loonext/shared";

import { assignedPlan, dispatchConflicts } from "./dispatch";
import type { DispatchChange, DispatchDay, DispatchPlan, DispatchTask, OnCallShift, StoredPlan, WorkerHours } from "./dispatch";
import { publicRepeat } from "./repeat";
import type { PublicRepeat } from "./repeat";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const QUARTER_HOUR = 15 * MINUTE;
/** When a day starts if nobody has set any hours. */
export const USUAL_START = "08:00";
export const USUAL_END = "17:00";
/** Until hours are set, nothing counts on somebody working a Saturday or a Sunday. */
export const isWeekend = (date: string) => [0, 6].includes(new Date(date).getUTCDay());
const FROM_MONDAY: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
/** A gap between two bookings shorter than this isn't offered. */
const SHORTEST_GAP = 60 * MINUTE;
const LONGEST_BOOKING = 12 * 60 * MINUTE;

export interface PlannerWarning {
  reason: "overlap" | "off" | "hours" | "travel" | "window" | "offered";
  /** For `travel`: how many minutes too short the gap is. */
  minutes?: number;
  /** For `overlap`: the other task. */
  title?: string;
  /** For `offered`: who may still pick this time, when they have a name. */
  customer?: string | null;
}

/** A time somebody going was offered at, while its customer hasn't answered. */
export interface HeldTime {
  task_id: string;
  assignee_id: string;
  date: string;
  start: string;
  end: string;
  customer: string | null;
}

/** Dates and times are the workspace's own: "2026-12-24", "13:00". */
export interface PlannerBooking {
  id: string;
  task_id: string;
  /** Null when nobody is going yet. */
  assignee_id: string | null;
  date: string;
  start: string;
  end: string;
  warning: PlannerWarning | null;
}

export interface PlannerWeek {
  today: string;
  /** The day to open on: today, or the next day with work in it once today has none left. */
  opens_on: string;
  days: string[];
  people: {
    id: string;
    name: string | null;
    /** The week they normally work, which is the workspace's unless they have their own. */
    hours: BusinessHours;
    own_hours: boolean;
    /** Days they are away, from today on. */
    time_off: { id: string; from: string; to: string }[];
    /**
     * By date: whether they're off, their working day, and when they're next free.
     * `rest` is a weekend nobody said they work, so it isn't offered unless asked for.
     * `on_call` is when they are rung that day. A null `from` or `until` is a side it has no end on: since before the day,
     * past it, or all of it.
     */
    days: Record<string, {
      off: boolean; rest: boolean; start: string; end: string; free: string; on_call: { from: string | null; until: string | null }[];
    }>;
  }[];
  tasks: {
    id: string;
    title: string;
    /** Whose it is and where, as far as is known: "Maria Alvarez" and "1214 Cypress Ave". */
    place: string[];
    due: string | null;
    done: boolean;
    /** It has a visit today or later. One that is over puts the task back on the list to book. */
    booked: boolean;
    /** It ran for several days in the week before the ones asked for, and has nothing booked since. */
    goes_on: boolean;
    /** The day of its last visit, for a task that is waiting for the next one. */
    last_day: string | null;
    /** It is booked again by itself each time it comes round. */
    repeats: boolean;
    /** How it repeats, or did before it was stopped. */
    repeat: PublicRepeat | null;
    minutes: number | null;
    assignee_ids: string[];
    /** Its customer was texted times and picks one. `picked_at` is the one they chose, when somebody has to look at it, and `picked` the visit that makes. */
    offer: { picked_at: string | null; picked: { date: string; start: string; end: string } | null } | null;
    /**
     * Null when there is no customer to text. A visit has to start after `from` for them to hear about it in time.
     * One after `next`, the visit they already expect, isn't told: it is another day of it.
     */
    customer_text: { customer: string | null; on: boolean; from: string; next: string | null } | null;
  }[];
  bookings: PlannerBooking[];
  /** Times that are out with a customer, so that nobody books over one without knowing. */
  held: HeldTime[];
  /** Whoever has a visit today they can still be late for. */
  can_run_late: string[];
  more_tasks: boolean;
}

/** Work that has gone on for a while is under way. Before that, nobody may have got there yet. */
export const canBeLateFor = (visit: { starts_at: string }, now: number) =>
  now - ms(visit.starts_at) < WORK_UNDER_WAY_MINUTES * MINUTE;

export type BookingToSave = Omit<PlannerBooking, "id" | "warning"> & { id?: string };

type BookingChange =
  | Extract<DispatchChange, { remove: true }>
  | (Omit<Extract<DispatchChange, { remove: false }>, "assignee_id"> & { assignee_id: string | null });

const ms = Date.parse;

const twoDigits = (value: number) => String(value).padStart(2, "0");

export function wallClock(instant: number, timeZone: string) {
  const at = new Date(instant);
  const wall = wallClockInZone(at, timeZone);
  if (!wall) return { date: at.toISOString().slice(0, 10), time: at.toISOString().slice(11, 16) };
  return {
    date: `${wall.year}-${twoDigits(wall.month)}-${twoDigits(wall.day)}`,
    time: `${twoDigits(wall.hour)}:${twoDigits(wall.minute)}`,
  };
}

export const wallTime = ({ date, time }: ReturnType<typeof wallClock>) => `${date}T${time}`;

/** Whether the customer hears about a visit that is new, or moved from `was`. Another day of the one they expect isn't told. */
export function hearsAbout({ from, next }: { from: string; next: string | null }, at: string, was?: string): boolean {
  return at > from && (next === null || next === was || at < next);
}

export function instantAt(date: string, time: string, timeZone: string): number | null {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return instantForWallClock({ year, month, day, hour, minute }, timeZone)?.getTime() ?? null;
}

function weekOf(shifts: Record<string, WorkerHours>, workspace: BusinessHours): BusinessHours {
  return Object.fromEntries(FROM_MONDAY.map((weekday, index) => {
    const own = shifts[index + 1];
    if (!own) return [weekday, workspace[weekday] ?? null];
    return [weekday, own.start && own.end ? { open: own.start, close: own.end } : null];
  }));
}

/** What to store for a week somebody typed: only the days that differ from the workspace's. */
export function ownShifts(
  hours: BusinessHours, workspace: BusinessHours, saved: Record<string, WorkerHours>,
): Record<string, WorkerHours> {
  return Object.fromEntries(FROM_MONDAY.flatMap((weekday, index) => {
    const key = String(index + 1);
    const start = hours[weekday]?.open ?? null;
    const end = hours[weekday]?.close ?? null;
    const before = saved[key];
    if (before?.start === start && before.end === end) return [[key, before]];
    const usual = workspace[weekday];
    // A workspace with no hours at all is open every day, so a day off has to be kept.
    if (hasBusinessHours(workspace) && start === (usual?.open ?? null) && end === (usual?.close ?? null)) return [];
    return [[key, { start, end, breaks: [] }]];
  }));
}

export function hoursOn(plan: StoredPlan, day: DispatchDay, assigneeId: string) {
  const own = plan.members.find((member) => member.id === assigneeId)?.availability?.[day.date];
  return own
    ? { off: own.start === null, opens: own.start, closes: own.end }
    : { off: day.closed, opens: day.opens_at, closes: day.closes_at };
}

function isRest(plan: StoredPlan, day: DispatchDay, assigneeId: string): boolean {
  const { off, closes } = hoursOn(plan, day, assigneeId);
  return !off && !closes && isWeekend(day.date);
}

function nextFree(plan: StoredPlan, day: DispatchDay, assigneeId: string, now: number): string {
  const { opens, closes } = hoursOn(plan, day, assigneeId);
  const opensAt = opens ? ms(opens) : instantAt(day.date, USUAL_START, plan.timezone) ?? ms(day.start);
  const lastStart = (closes ? ms(closes) : ms(day.end)) - SHORTEST_GAP;
  const isToday = now >= ms(day.start) && now < ms(day.end);
  const earliest = isToday ? Math.max(opensAt, Math.ceil(now / QUARTER_HOUR) * QUARTER_HOUR) : opensAt;
  let free = earliest;
  for (const block of plan.blocks) {
    if (block.assignee_id !== assigneeId || ms(block.ends_at) <= free || ms(block.starts_at) >= ms(day.end)) continue;
    if (ms(block.starts_at) - free >= SHORTEST_GAP) break;
    free = ms(block.ends_at);
  }
  return wallClock(free > lastStart ? earliest : free, plan.timezone).time;
}

/** The plan as it is checked: work carries on around a break, and a changed address is still a visit. */
export function loosePlan(plan: DispatchPlan): DispatchPlan {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  return {
    ...plan,
    members: plan.members.map((member) => ({
      ...member,
      availability: Object.fromEntries(Object.entries(member.availability ?? {})
        .map(([date, hours]) => [date, { ...hours, breaks: [] }])),
    })),
    blocks: plan.blocks.map((block) => {
      const visit = Boolean(tasks.get(block.task_id)?.address);
      return { ...block, visit, address_confirmed: visit };
    }),
  };
}

function warnings(plan: DispatchPlan, now: number): Map<string, PlannerWarning> {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  // What is done is in nobody's way, and needs no look itself.
  const blocks = plan.blocks.filter((block) => !tasks.get(block.task_id)?.done);
  const loose = loosePlan({ ...plan, blocks });
  const upcoming = new Set(blocks.flatMap((block) => ms(block.ends_at) > now ? [block.id] : []));
  const found = new Map<string, PlannerWarning>();
  for (const { id, reason, minutes } of dispatchConflicts(loose, upcoming)) {
    const block = blocks.find((candidate) => candidate.id === id);
    if (!block || reason === "address") continue;
    const overlapping = blocks.find((other) => other.id !== id && other.assignee_id === block.assignee_id &&
      ms(other.starts_at) < ms(block.ends_at) && ms(other.ends_at) > ms(block.starts_at));
    const day = plan.days.find((value) => ms(value.start) <= ms(block.starts_at) && ms(block.starts_at) < ms(value.end));
    if (overlapping) found.set(id, { reason: "overlap", title: tasks.get(overlapping.task_id)?.title });
    else if (reason === "hours" && day && hoursOn(plan, day, block.assignee_id).off) found.set(id, { reason: "off" });
    else found.set(id, { reason, minutes });
  }
  return found;
}

function savedBooking(block: StoredPlan["blocks"][number], timeZone: string): Omit<PlannerBooking, "warning"> {
  const from = wallClock(ms(block.starts_at), timeZone);
  return {
    id: block.id, task_id: block.task_id, assignee_id: block.assignee_id,
    date: from.date, start: from.time, end: wallClock(ms(block.ends_at), timeZone).time,
  };
}

/** A job that ran for several days before the ones asked for, with nothing booked since. It mostly isn't finished. */
export function goesOn(task: DispatchTask, plan: Pick<StoredPlan, "days">): boolean {
  return !task.done && !task.repeats && (task.days_before ?? 0) > 1 && Boolean(task.last_visit_ends) &&
    ms(task.last_visit_ends ?? "") <= ms(plan.days[0].start);
}

/** Somebody is still to work that day, or a visit is still to end. */
function hasWorkLeft(plan: StoredPlan, day: DispatchDay, now: number): boolean {
  const visits = plan.blocks.some((block) => ms(block.ends_at) > now &&
    ms(block.starts_at) >= ms(day.start) && ms(block.starts_at) < ms(day.end));
  return visits || plan.members.some(({ id }) => {
    const { off, closes } = hoursOn(plan, day, id);
    if (off || isRest(plan, day, id)) return false;
    return (closes ? ms(closes) : instantAt(day.date, USUAL_END, plan.timezone) ?? ms(day.end)) > now;
  });
}

/** The times customers can still pick, one for everybody who would go. */
function heldTimes({ offers = [], tasks, timezone }: StoredPlan): (HeldTime & { from: number; until: number })[] {
  return offers.flatMap(({ task_id, times, picked, assignee_ids }) => picked === null ? times.flatMap((time) => {
    const [from, until] = [ms(time.starts_at), ms(time.ends_at)];
    const { date, time: start } = wallClock(from, timezone);
    const customer = tasks.find((task) => task.id === task_id)?.customer ?? null;
    return assignee_ids.map((assignee_id) => ({
      task_id, assignee_id, date, start, end: wallClock(until, timezone).time, customer, from, until,
    }));
  }) : []);
}

/** The plan with every time a customer can still pick, so that whoever would go isn't promised twice. */
export function withOfferedTimes(plan: StoredPlan): StoredPlan {
  const held = (plan.offers ?? []).flatMap(({ task_id, times, picked, assignee_ids }, offer) =>
    (picked === null ? times : times.slice(picked - 1, picked)).flatMap((time, index) => assignee_ids.map((assignee_id) => ({
      id: `offer ${offer} ${index} ${assignee_id}`, task_id, assignee_id, starts_at: time.starts_at, ends_at: time.ends_at,
      locked: false, visit: false, address_confirmed: false,
    }))));
  return { ...plan, blocks: [...plan.blocks, ...held].toSorted((a, b) => ms(a.starts_at) - ms(b.starts_at)) };
}

/** Each person's time on call, without what a later shift for the same number covers, as `on_call_shift_at` picks. */
function timesOnCall(shifts: OnCallShift[]): Map<string, { from: number; until: number }[]> {
  const people = new Map<string, { from: number; until: number }[]>();
  const sorted = shifts.toSorted((a, b) => ms(a.starts_at) - ms(b.starts_at));
  for (const shift of sorted) {
    let from = ms(shift.starts_at);
    const until = ms(shift.ends_at);
    const mine = people.get(shift.user_id) ?? [];
    people.set(shift.user_id, mine);
    for (const other of sorted) {
      if (other.phone_number_id !== shift.phone_number_id || ms(other.starts_at) <= ms(shift.starts_at) || ms(other.starts_at) >= until) continue;
      if (ms(other.starts_at) > from) mine.push({ from, until: ms(other.starts_at) });
      from = Math.max(from, ms(other.ends_at));
    }
    if (from < until) mine.push({ from, until });
  }
  for (const [person, times] of people) {
    const joined: { from: number; until: number }[] = [];
    for (const time of times.toSorted((a, b) => a.from - b.from)) {
      const last = joined.at(-1);
      if (last && time.from <= last.until) last.until = Math.max(last.until, time.until);
      else joined.push({ ...time });
    }
    people.set(person, joined);
  }
  return people;
}

/**
 * When somebody is rung on a day. One that starts or ends at midnight says so, or a night that is somebody else's from
 * midnight would read as theirs.
 */
function onCallOn(day: DispatchDay, times: { from: number; until: number }[] | undefined, timeZone: string) {
  const [opens, closes] = [ms(day.start), ms(day.end)];
  return (times ?? []).flatMap(({ from, until }) => from >= closes || until <= opens ? [] : [{
    from: from < opens || (from === opens && until >= closes) ? null : wallClock(from, timeZone).time,
    until: until > closes || (until === closes && from <= opens) ? null : wallClock(until, timeZone).time,
  }]);
}

export function plannerWeek(plan: StoredPlan, now: number): PlannerWeek {
  const taken = withOfferedTimes(plan);
  const offers = new Map(plan.offers?.map((offer) => [offer.task_id, offer]));
  const offerOf = (taskId: string) => {
    const offer = offers.get(taskId);
    if (!offer) return null;
    if (offer.picked === null) return { picked_at: null, picked: null };
    const { starts_at, ends_at } = offer.times[offer.picked - 1];
    const { date, time: start } = wallClock(ms(starts_at), plan.timezone);
    return { picked_at: starts_at, picked: { date, start, end: wallClock(ms(ends_at), plan.timezone).time } };
  };
  const warned = warnings(assignedPlan(plan), now);
  const held = heldTimes(plan);
  const onCall = timesOnCall(plan.on_call ?? []);
  const mayBePicked = (block: StoredPlan["blocks"][number]): PlannerWarning | null => {
    if (done.has(block.task_id) || ms(block.ends_at) <= now) return null;
    const time = held.find((other) => other.assignee_id === block.assignee_id && other.task_id !== block.task_id &&
      other.from < ms(block.ends_at) && other.until > ms(block.starts_at));
    return time ? { reason: "offered", customer: time.customer } : null;
  };
  const today = wallClock(now, plan.timezone).date;
  const done = new Set(plan.tasks.flatMap((task) => (task.done ? [task.id] : [])));
  const late = plan.blocks.flatMap((block) => block.assignee_id && !done.has(block.task_id) && canBeLateFor(block, now)
    && wallClock(ms(block.starts_at), plan.timezone).date === today ? [block.assignee_id] : []);
  return {
    today,
    opens_on: plan.days.find((day) => day.date >= today && hasWorkLeft(plan, day, now))?.date ?? today,
    days: plan.days.map((day) => day.date),
    people: plan.members.map(({ id, name, shifts = {}, time_off = [] }) => ({
      id, name, time_off,
      hours: weekOf(shifts, plan.business_hours ?? companySettingDefault("business_hours")),
      own_hours: Object.keys(shifts).length > 0,
      days: Object.fromEntries(plan.days.map((day) => {
        const { off, opens, closes } = hoursOn(plan, day, id);
        return [day.date, {
          off,
          rest: isRest(plan, day, id),
          start: opens ? wallClock(ms(opens), plan.timezone).time : USUAL_START,
          end: closes ? wallClock(ms(closes), plan.timezone).time : USUAL_END,
          free: nextFree(taken, day, id, now),
          on_call: onCallOn(day, onCall.get(id), plan.timezone),
        }];
      })),
    })),
    tasks: plan.tasks.map((task) => {
      const lastDay = task.last_visit_ends ? wallClock(ms(task.last_visit_ends) - 1, plan.timezone).date : null;
      const booked = lastDay !== null && lastDay >= today;
      const goes_on = goesOn(task, plan);
      return {
        id: task.id, title: task.title, place: [task.customer, task.street].filter((part) => part !== null && part !== undefined),
        done: task.done, repeats: task.repeats ?? false,
        repeat: task.series ? publicRepeat(task.series) : null,
        booked, goes_on, last_day: booked && !goes_on ? null : lastDay,
        due: task.due_on ?? (task.due_at ? wallClock(ms(task.due_at), plan.timezone).date : null),
        minutes: task.dispatch_estimate, assignee_ids: task.assignee_ids ?? [], offer: offerOf(task.id),
        customer_text: task.customer_text ? {
          ...task.customer_text, from: wallTime(wallClock(now, plan.timezone)),
          next: task.next_visit_starts ? wallTime(wallClock(ms(task.next_visit_starts), plan.timezone)) : null,
        } : null,
      };
    }),
    bookings: plan.blocks.map((block) => ({
      ...savedBooking(block, plan.timezone), warning: warned.get(block.id) ?? mayBePicked(block),
    })),
    held: held.map(({ from: _from, until: _until, ...time }) => time),
    can_run_late: [...new Set(late)],
    more_tasks: plan.queue_truncated,
  };
}

/** When a visit is over: the next morning when it ends no later than it starts, also on the night the clocks change. */
function endOf({ date, start, end }: Pick<BookingToSave, "date" | "start" | "end">, timeZone: string): number | null {
  if (end > start) return instantAt(date, end, timeZone);
  return instantAt(new Date(ms(date) + DAY).toISOString().slice(0, 10), end, timeZone);
}

/** Null when a booking runs past 12 hours. */
export function bookingChanges(
  plan: StoredPlan, save: BookingToSave[], remove: string[],
): BookingChange[] | null {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  const blocks = new Map(plan.blocks.map((block) => [block.id, block]));
  const changes: BookingChange[] = remove.flatMap((id) => {
    const block = blocks.get(id);
    return block ? [{ id, task_id: block.task_id, updated_at: null, remove: true, reschedule: true }] : [];
  });
  for (const booking of save) {
    const from = instantAt(booking.date, booking.start, plan.timezone);
    const until = endOf(booking, plan.timezone);
    if (from === null || until === null || until - from > LONGEST_BOOKING) return null;
    const visit = Boolean(tasks.get(booking.task_id)?.address);
    const id = booking.id ?? crypto.randomUUID();
    changes.push({
      id, task_id: booking.task_id, assignee_id: booking.assignee_id,
      starts_at: new Date(from).toISOString(), ends_at: new Date(until).toISOString(),
      visit, confirm_address: visit, locked: blocks.get(id)?.locked ?? false,
      updated_at: null, remove: false, reschedule: true,
    });
  }
  return changes;
}

/** The first problem with a booking just saved, whichever plan its day is in. */
export function savedWarning(saved: ReadonlySet<string>, weeks: PlannerWeek[]): PlannerWarning | null {
  return weeks.flatMap((week) => week.bookings).find((booking) => saved.has(booking.id) && booking.warning)?.warning ?? null;
}

/** The request that puts every changed booking back. */
export function undoBookings(plan: Pick<StoredPlan, "blocks" | "timezone">, changes: Pick<BookingChange, "id">[]) {
  const before = new Map(plan.blocks.map((block) => [block.id, block]));
  return {
    save: changes.flatMap(({ id }) => {
      const block = before.get(id);
      return block ? [savedBooking(block, plan.timezone)] : [];
    }),
    remove: changes.flatMap(({ id }) => before.has(id) ? [] : [id]),
  };
}
