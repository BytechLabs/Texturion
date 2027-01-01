import { dayFromKey, dayKey, shiftDay } from "@/components/tasks/day-keys";

export const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const today = (): string => dayKey(new Date());

/** The moment of a wall time on a day, on the visitor's clock. */
export const momentOf = (day: string, time: string): string => new Date(`${day}T${time}:00`).toISOString();

export const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

export const isWeekend = (day: string): boolean => [0, 6].includes(dayFromKey(day).getDay());

/** The next Thursday after today, for somebody who asks for it. */
export function nextThursday(): string {
  let day = shiftDay(today(), 1);
  while (dayFromKey(day).getDay() !== 4) day = shiftDay(day, 1);
  return day;
}

/** The working day `count` after today, or before it. 0 is today, and the Monday after on a weekend. */
export function workDay(count: number): string {
  const step = count < 0 ? -1 : 1;
  let day = today();
  let left = Math.abs(count);
  while (left > 0 || isWeekend(day)) {
    day = shiftDay(day, step);
    if (!isWeekend(day)) left -= 1;
  }
  return day;
}
