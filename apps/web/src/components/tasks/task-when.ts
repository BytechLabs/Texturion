import type { Translate } from "@/i18n/translate";
import type { MessageKey } from "@/i18n/provider";
import type { Task } from "@/lib/api/types";
import { browserTimezone, getFormatter, zonedWallClock } from "@/lib/format/time";

import { dayFromKey, dayInZone, mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
import type { TaskClock } from "./task-clock";
import { isOverdue } from "./task-format";

export type TaskGroup = "overdue" | "today" | "tomorrow" | "thisWeek" | "nextWeek" | "later" | "noDate";

export const TASK_GROUP_LABELS: Record<TaskGroup, MessageKey> = {
  overdue: "tasks.overdue",
  today: "tasks.today",
  tomorrow: "tasks.tomorrow",
  thisWeek: "tasks.thisWeek",
  nextWeek: "tasks.nextWeek",
  later: "tasks.later",
  noDate: "tasks.noDate",
};

/** A date this far off needs its year. */
const HALF_YEAR_MS = 183 * 86_400_000;

const TASK_GROUPS = Object.keys(TASK_GROUP_LABELS) as TaskGroup[];

/** The one day a task is listed under, on the business's clock. */
export interface TaskWhen {
  day: string;
  /** The instant, when a time was given. */
  at: string | null;
  booked: boolean;
}

interface DatedTask {
  scheduled_at?: string | null;
  due_on?: string | null;
  due_at?: string | null;
}

/** While a visit is still to come, it is the task's date. */
export function hasVisitAhead(task: Pick<DatedTask, "scheduled_at">, { now, timeZone }: TaskClock): boolean {
  if (!task.scheduled_at) return false;
  return dayInZone(new Date(task.scheduled_at), timeZone) >= dayInZone(now, timeZone);
}

/**
 * The day a task is due, when its visit comes later and that day can still be met. A task that
 * repeats breaks no promise: the repeat made its due date.
 */
export function dueBeforeVisit(task: DatedTask & Pick<Task, "done" | "repeat">, clock: TaskClock): string | null {
  if (!task.scheduled_at || task.done || task.repeat) return null;
  const due = taskWhen({ ...task, scheduled_at: null }, clock)?.day;
  if (!due || due < dayInZone(clock.now, clock.timeZone)) return null;
  return visitWhen(task.scheduled_at, clock).day > due ? due : null;
}

export function visitWhen(at: string, { timeZone }: Pick<TaskClock, "timeZone">): TaskWhen {
  return { day: dayInZone(new Date(at), timeZone), at, booked: true };
}

/** A booking still to come wins over the due date, which wins over a visit that has passed. */
export function taskWhen(task: DatedTask, clock: TaskClock): TaskWhen | null {
  const booking = task.scheduled_at ? visitWhen(task.scheduled_at, clock) : null;
  if (hasVisitAhead(task, clock)) return booking;
  if (task.due_on) return { day: task.due_on, at: null, booked: false };
  if (task.due_at) return { day: dayInZone(new Date(task.due_at), clock.timeZone), at: task.due_at, booked: false };
  return booking;
}

/** When a finished task was finished. A row says the day, its own page the time too. */
export function doneWhen({ done, done_at }: Pick<Task, "done" | "done_at">, { timeZone }: TaskClock): TaskWhen | null {
  return done && done_at ? { day: dayInZone(new Date(done_at), timeZone), at: done_at, booked: false } : null;
}

export function taskGroup(task: Task, when: TaskWhen | null, clock: TaskClock): TaskGroup {
  if (!when) return "noDate";
  const today = dayInZone(clock.now, clock.timeZone);
  if (when.day < today || (!when.booked && isOverdue(task, clock))) return "overdue";
  if (when.day === today) return "today";
  if (when.day === shiftDay(today, 1)) return "tomorrow";
  const nextMonday = shiftDay(mondayOf(today), WEEK_DAYS);
  if (when.day < nextMonday) return "thisWeek";
  return when.day < shiftDay(nextMonday, WEEK_DAYS) ? "nextWeek" : "later";
}

export interface GroupedTasks {
  group: TaskGroup;
  rows: { task: Task; when: TaskWhen | null }[];
}

/** Soonest first. A task with no time follows the timed ones on its day. */
export function groupTasks(tasks: readonly Task[], clock: TaskClock): GroupedTasks[] {
  const groups = new Map<TaskGroup, GroupedTasks["rows"]>(TASK_GROUPS.map((group) => [group, []]));
  for (const task of tasks) {
    const when = taskWhen(task, clock);
    groups.get(taskGroup(task, when, clock))?.push({ task, when });
  }
  const order = (when: TaskWhen | null) =>
    when ? `${when.day} ${when.at ? new Date(when.at).toISOString() : "any time"}` : "";
  return [...groups]
    .filter(([, rows]) => rows.length > 0)
    .map(([group, rows]) => ({
      group,
      rows: rows.toSorted((a, b) => order(a.when).localeCompare(order(b.when))),
    }));
}

/** "9 AM" or "5:30 PM", "9 h" or "17 h 30": the minutes show only when there are any. An hour alone is "09 h" in Intl's French. */
export function formatClock(at: Date, t: Translate, timeZone?: string): string {
  const minutes = timeZone ? zonedWallClock(at.toISOString(), timeZone)?.minute : at.getMinutes();
  return getFormatter(t.locale, timeZone, { hour: "numeric", ...(minutes && { minute: "2-digit" }) })
    .format(at)
    .replace(/^0(?=\d)/, "")
    // "13 h" and "17 h 30" stay on one line.
    .replace(/\sh(\s|$)/, (hour) => hour.replaceAll(/\s/g, "\u00A0"));
}

/** "EST", when that clock says something else than the device's at that moment. */
export function zoneSign(at: Date, locale: string, timeZone?: string): string | null {
  const here = browserTimezone();
  if (!timeZone || !here) return null;
  const wall = (zone: string) => JSON.stringify(zonedWallClock(at.toISOString(), zone));
  if (wall(timeZone) === wall(here)) return null;
  const parts = getFormatter(locale, timeZone, { hour: "numeric", timeZoneName: "short" }).formatToParts(at);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? null;
}

/** "9 AM", or "9 AM EST" on a device whose own clock says something else. */
export function formatTaskClock(at: Date, { timeZone }: Pick<TaskClock, "timeZone">, t: Translate): string {
  return [formatClock(at, t, timeZone), zoneSign(at, t.locale, timeZone)].filter(Boolean).join(" ");
}

/** "9 AM", "Fri 9 AM" or "Jan 8, 9 AM", worded to follow "Due" or "Booked". `underHeading` leaves out a day the heading already says. */
/** For a day that starts a line. */
export const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
export const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);

export function formatWhen(
  when: TaskWhen,
  { now, timeZone }: TaskClock,
  t: Translate,
  { underHeading = false, inItsWeek = false, signed = true }: {
    underHeading?: boolean;
    /** A heading above says which week. Anywhere else "Fri" is the Friday to come, and one after that has its date. */
    inItsWeek?: boolean;
    /** Whether a time on another clock than the device's says so. */
    signed?: boolean;
  } = {},
): string {
  const today = dayInZone(now, timeZone);
  const day = dayFromKey(when.day);
  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    getFormatter(t.locale, undefined, options).format(date);
  const at = when.at ? new Date(when.at) : null;
  const time = at && (signed ? formatTaskClock(at, { timeZone }, t) : formatClock(at, t, timeZone));
  // Browsers disagree on the comma between a weekday and a time, so they are joined here.
  const say = (named: string, between = " ") => (time ? `${named}${between}${time}` : named);

  const named = when.day === today ? "tasks.onToday" : (when.day === shiftDay(today, 1) ? "tasks.onTomorrow" : null);
  if (named) return underHeading ? (time || "") : say(t(named));
  const nearby = when.day > today && when.day < (inItsWeek ? shiftDay(mondayOf(today), 2 * WEEK_DAYS) : shiftDay(today, WEEK_DAYS));
  if (nearby) return say(format(day, { weekday: "short" }));
  const farOff = Math.abs(day.getTime() - now.getTime()) > HALF_YEAR_MS;
  return say(format(day, { month: "short", day: "numeric", ...(farOff && { year: "numeric" }) }), ", ");
}

/** "Booked Thu 9 AM, Sam", "Was due yesterday" or "Done Dec 24", or only who has it. */
export function taskLine(task: Task, crew: string, clock: TaskClock, t: Translate): string {
  if (task.done) {
    const done = doneWhen(task, clock);
    return done ? t("tasks.doneWhen", { when: formatWhen({ ...done, at: null }, clock, t) }) : "";
  }
  const when = taskWhen(task, clock);
  const isOver = taskGroup(task, when, clock) === "overdue";
  const [booked, due] = isOver ? ["thread.leadWasBooked", "thread.leadWasDue"] as const : ["tasks.bookedWhen", "tasks.dueWhen"] as const;
  const day = when && t(when.booked ? booked : due, { when: formatWhen(when, clock, t) });
  return upperFirst([day, crew].filter(Boolean).join(", "));
}

/** What was finished last comes first. */
export const byDone = (a: Task, b: Task) => (b.done_at ?? "").localeCompare(a.done_at ?? "");
