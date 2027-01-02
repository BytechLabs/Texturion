import type { Locale } from "@loonext/shared";

/** "08 h 00" is not how French says it. Some runtimes write the zero and some don't. */
export function withoutLeadingZero(time: string): string {
  return time.replaceAll(/\b0(?=\d\sh)/g, "");
}

/** "Fri, Jan 8, 6:00 PM", where the workspace is, for a notice to the team. */
export function whenFor(at: string, timeZone: string, locale: Locale): string {
  return withoutLeadingZero(new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(at)));
}
