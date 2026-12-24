import type { MessageKey } from "@/i18n/translate";
import type { Task } from "@/lib/api/types";

import { dayKey, mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
import type { TaskWhen } from "./task-when";

/** A due date on the reader's own clock. Without a time it's any time that day. */
export interface TaskDue {
  day: string;
  /** "09:30" */
  time: string | null;
}

/** The days people pick most, offered wherever a due date can change. */
export function quickDueDays(now: Date): { label: MessageKey; day: string }[] {
  const today = dayKey(now);
  return [
    { label: "tasks.today", day: today },
    { label: "tasks.tomorrow", day: shiftDay(today, 1) },
    { label: "tasks.nextWeek", day: shiftDay(mondayOf(today), WEEK_DAYS) },
  ];
}

/** Keeps the time, unless it has already passed on that day. */
export function dueOnDay(day: string, time: string | null, now: Date): TaskDue {
  return { day, time: time && new Date(`${day}T${time}`) > now ? time : null };
}

export function sameDue(a: TaskDue | null, b: TaskDue | null): boolean {
  return a?.day === b?.day && (a?.time ?? null) === (b?.time ?? null);
}

export function dueFromInstant(iso: string): TaskDue | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return { day: dayKey(at), time: `${pad(at.getHours())}:${pad(at.getMinutes())}` };
}

export function taskDue(task: Pick<Task, "due_on" | "due_at">): TaskDue | null {
  if (task.due_on) return { day: task.due_on, time: null };
  return task.due_at ? dueFromInstant(task.due_at) : null;
}

/** As the API takes it. A null `due_at` clears either kind. */
export function dueRequest(due: TaskDue | null): { due_on: string } | { due_at: string | null } {
  if (due && !due.time) return { due_on: due.day };
  return { due_at: due && new Date(dueText(due)).toISOString() };
}

/** "2026-12-24" or "2026-12-24T09:30", which is what a repeat counts from. */
export function dueText(due: TaskDue): string {
  return due.time ? `${due.day}T${due.time}` : due.day;
}

export function dueWhen(due: TaskDue): TaskWhen {
  return { day: due.day, at: due.time && new Date(dueText(due)).toISOString(), booked: false };
}
