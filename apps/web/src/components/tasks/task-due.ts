import type { MessageKey } from "@/i18n/translate";
import type { Task } from "@/lib/api/types";

import { zonedWallClock } from "@/lib/format/time";
import { instantForWallClock } from "@loonext/shared";

import { dayInZone, dayKey, mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
import type { TaskClock } from "./task-clock";
import type { TaskWhen } from "./task-when";

/** A due date on the business's clock. Without a time it's any time that day. */
export interface TaskDue {
  day: string;
  /** "09:30" */
  time: string | null;
}

/** The days people pick most, offered wherever a due date can change. */
export function quickDueDays({ now, timeZone }: TaskClock): { label: MessageKey; day: string }[] {
  const today = dayInZone(now, timeZone);
  return [
    { label: "tasks.today", day: today },
    { label: "tasks.tomorrow", day: shiftDay(today, 1) },
    { label: "tasks.nextWeek", day: shiftDay(mondayOf(today), WEEK_DAYS) },
  ];
}

/** Keeps the time, unless it has already passed on that day. */
export function dueOnDay(day: string, time: string | null, { now, timeZone }: TaskClock): TaskDue {
  return { day, time: time && instantOf(day, time, timeZone) > now ? time : null };
}

export function sameDue(a: TaskDue | null, b: TaskDue | null): boolean {
  return a?.day === b?.day && (a?.time ?? null) === (b?.time ?? null);
}

export function dueFromInstant(iso: string, timeZone?: string): TaskDue | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const wall = (timeZone && zonedWallClock(iso, timeZone)) || { date: dayKey(at), hour: at.getHours(), minute: at.getMinutes() };
  return { day: wall.date, time: `${pad(wall.hour)}:${pad(wall.minute)}` };
}

export function taskDue(task: Pick<Task, "due_on" | "due_at">, { timeZone }: Pick<TaskClock, "timeZone">): TaskDue | null {
  if (task.due_on) return { day: task.due_on, time: null };
  return task.due_at ? dueFromInstant(task.due_at, timeZone) : null;
}

/** The moment that clock says `time` on `day`. */
function instantOf(day: string, time: string, timeZone?: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const zoned = timeZone && instantForWallClock({ year, month, day: date, hour, minute }, timeZone);
  return zoned || new Date(year, month - 1, date, hour, minute);
}

/** As the API takes it. A null `due_at` clears either kind. */
export function dueRequest(due: TaskDue | null, { timeZone }: Pick<TaskClock, "timeZone">): { due_on: string } | { due_at: string | null } {
  if (due && !due.time) return { due_on: due.day };
  return { due_at: due?.time ? instantOf(due.day, due.time, timeZone).toISOString() : null };
}

/** "2026-12-24" or "2026-12-24T09:30", which is what a repeat counts from. */
export function dueText(due: TaskDue): string {
  return due.time ? `${due.day}T${due.time}` : due.day;
}

export function dueWhen(due: TaskDue, { timeZone }: Pick<TaskClock, "timeZone">): TaskWhen {
  return { day: due.day, at: due.time && instantOf(due.day, due.time, timeZone).toISOString(), booked: false };
}
