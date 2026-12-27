import { zonedWallClock } from "@/lib/format/time";

export const WEEK_DAYS = 7;

/** A day as "2026-12-24". The `Date` only carries the year, month and day. */
export function dayKey(day: Date): string {
  const pad = (n: number, width: number) => String(n).padStart(width, "0");
  return `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1, 2)}-${pad(day.getDate(), 2)}`;
}

export function dayFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** The calendar day an instant falls on, on that clock or the device's. */
export function dayInZone(at: Date, timeZone?: string): string {
  return (timeZone && zonedWallClock(at.toISOString(), timeZone)?.date) || dayKey(at);
}

/** Today's date on the workspace's clock. */
export function todayInZone(now: Date, timeZone: string): Date {
  const wall = zonedWallClock(now.toISOString(), timeZone);
  return wall ? dayFromKey(wall.date) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function shiftDay(date: string, days: number): string {
  const day = dayFromKey(date);
  day.setDate(day.getDate() + days);
  return dayKey(day);
}

export function mondayOf(date: string): string {
  return shiftDay(date, -((dayFromKey(date).getDay() + 6) % WEEK_DAYS));
}
