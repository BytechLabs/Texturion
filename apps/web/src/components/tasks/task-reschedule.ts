import type { MessageKey } from "@/i18n/translate";

/** For work that slipped. Any other date is set from the task itself. */
export const RESCHEDULE_MOVES: readonly {
  labelKey: MessageKey;
  days: number;
}[] = [
  { labelKey: "tasks.rescheduleDayEarlier", days: -1 },
  { labelKey: "tasks.rescheduleDayLater", days: 1 },
  { labelKey: "tasks.rescheduleWeekLater", days: 7 },
];

/** The new instant for a move, keeping the time of day. */
export function movedDueAt(dueAt: string | null, days: number, now: Date): string {
  const from = dueAt ? new Date(dueAt) : now;
  const next = new Date(from);
  next.setDate(next.getDate() + days);
  return next.toISOString();
}
