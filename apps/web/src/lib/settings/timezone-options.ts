import { NANP_TIMEZONES } from "@loonext/shared";

import { timezoneName } from "@/lib/format/time";

/** "Pacific Time" for "America/Los_Angeles", to start a line with. */
export function timezoneTitle(zone: string, locale: string): string {
  // Some browsers add their own bracket: "Central Time (Canada)" for Winnipeg.
  const name = timezoneName(zone, locale).replace(/ \(.*\)$/, "");
  // French writes these names in lower case.
  return `${name.charAt(0).toLocaleUpperCase(locale)}${name.slice(1)}`;
}

/** "Pacific Time (Los Angeles)" for "America/Los_Angeles". */
export function timezoneLabel(zone: string, locale: string): string {
  const city = zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ");
  return `${timezoneTitle(zone, locale)} (${city})`;
}

/**
 * Every time zone a US or Canadian number can be in, by name, plus the one
 * already stored if it is somewhere else. `stored` is empty until it loads.
 */
export function timezoneOptions(
  stored: string,
  locale: string,
): { value: string; label: string }[] {
  return [...new Set([...NANP_TIMEZONES, stored])]
    .filter(Boolean)
    .map((zone) => ({ value: zone, label: timezoneLabel(zone, locale) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, locale));
}
