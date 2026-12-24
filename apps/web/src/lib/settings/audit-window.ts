/** The audit log's "When" filter: any time, the last week, or one month. */

/** The log keeps a year, so older months are always empty. */
const MONTHS_KEPT = 12;
export const LAST_WEEK = "7d";

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** This month and the ones before it that can hold a change, newest first, as `2026-12`. */
export function auditMonths(now: Date): string[] {
  return Array.from({ length: MONTHS_KEPT + 1 }, (_, back) => {
    const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
    return monthKey(first.getFullYear(), first.getMonth() + 1);
  });
}

/** The first moment of a month key, on the reader's clock. */
export function monthStart(month: string): Date {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1);
}

/** The window to ask the server for. `until` is not included in it. */
export function auditWindow(when: string | null, now: Date): { since?: string; until?: string } {
  if (when === LAST_WEEK) {
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { since: since.toISOString() };
  }
  if (when === null || !auditMonths(now).includes(when)) return {};
  const since = monthStart(when);
  const until = new Date(since.getFullYear(), since.getMonth() + 1, 1);
  return { since: since.toISOString(), until: until.toISOString() };
}
