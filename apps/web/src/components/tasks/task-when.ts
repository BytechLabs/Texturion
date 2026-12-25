import type { Translate } from "@/i18n/translate";
import type { MessageKey } from "@/i18n/provider";
import type { Task } from "@/lib/api/types";
import { getFormatter } from "@/lib/format/time";

import { dayFromKey, dayKey, mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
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

/** The one day a task is listed under, on the device's clock. */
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
export function hasVisitAhead(task: Pick<DatedTask, "scheduled_at">, now: Date): boolean {
  if (!task.scheduled_at) return false;
  return dayKey(new Date(task.scheduled_at)) >= dayKey(now);
}

export function visitWhen(at: string): TaskWhen {
  return { day: dayKey(new Date(at)), at, booked: true };
}

/** A booking still to come wins over the due date, which wins over a visit that has passed. */
export function taskWhen(task: DatedTask, now: Date): TaskWhen | null {
  const booking = task.scheduled_at ? visitWhen(task.scheduled_at) : null;
  if (hasVisitAhead(task, now)) return booking;
  if (task.due_on) return { day: task.due_on, at: null, booked: false };
  if (task.due_at) return { day: dayKey(new Date(task.due_at)), at: task.due_at, booked: false };
  return booking;
}

export function taskGroup(task: Task, when: TaskWhen | null, now: Date): TaskGroup {
  if (!when) return "noDate";
  const today = dayKey(now);
  if (when.day < today || (!when.booked && isOverdue(task, now))) return "overdue";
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
export function groupTasks(tasks: readonly Task[], now: Date): GroupedTasks[] {
  const groups = new Map<TaskGroup, GroupedTasks["rows"]>(TASK_GROUPS.map((group) => [group, []]));
  for (const task of tasks) {
    const when = taskWhen(task, now);
    groups.get(taskGroup(task, when, now))?.push({ task, when });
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

/** "9 AM", "Fri 9 AM" or "Jan 8, 9 AM", worded to follow "Due" or "Booked". `underHeading` leaves out a day the heading already says. */
export function formatWhen(
  when: TaskWhen,
  now: Date,
  t: Translate,
  { underHeading = false }: { underHeading?: boolean } = {},
): string {
  const today = dayKey(now);
  const at = when.at ? new Date(when.at) : null;
  const day = dayFromKey(when.day);
  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    getFormatter(t.locale, undefined, options).format(date);
  const time = at && format(at, { hour: "numeric", ...(at.getMinutes() > 0 && { minute: "2-digit" }) });
  // Browsers disagree on the comma between a weekday and a time, so they are joined here.
  const say = (named: string, between = " ") => (time ? `${named}${between}${time}` : named);

  const named = when.day === today ? "tasks.onToday" : (when.day === shiftDay(today, 1) ? "tasks.onTomorrow" : null);
  if (named) return underHeading ? (time ?? "") : say(t(named));
  const nearby = when.day > today && when.day < shiftDay(mondayOf(today), 2 * WEEK_DAYS);
  if (nearby) return say(format(day, { weekday: "short" }));
  const farOff = Math.abs(day.getTime() - now.getTime()) > HALF_YEAR_MS;
  return say(format(day, { month: "short", day: "numeric", ...(farOff && { year: "numeric" }) }), ", ");
}
