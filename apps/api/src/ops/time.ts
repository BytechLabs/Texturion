import { zonedToInstant } from "@loonext/shared";

/** "Jan 2, 2027, 2:10 PM", as the clock on the workspace's wall shows it. */
export const stamp = (instant: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone })
    .format(new Date(instant))
    .replaceAll("\u{202F}", " ");

/** An instant for a date and time field: 2027-01-02T14:10. */
export const forField = (instant: string, timeZone: string): string =>
  new Intl.DateTimeFormat("sv-SE", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone,
  }).format(new Date(instant)).replace(" ", "T");

/** What was picked in such a field, or null when it is no time. */
export function fromField(text: string, timeZone: string): string | null {
  const parts = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/u.exec(text);
  if (parts === null) return null;
  const [y, m, d, h, mi] = parts.slice(1).map(Number);
  const instant = new Date(zonedToInstant({ y, m, d }, { h, mi }, timeZone));
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}
