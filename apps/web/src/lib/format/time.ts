import {
  DEFAULT_LOCALE,
  resolveLocale,
  sameClock,
  timestampShape,
} from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { makeTranslate } from '@/i18n/translate';
import type { Translate } from '@/i18n/translate';

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One date formatter per locale, zone and options: building one costs far more than using it. */
export function getFormatter(
  locale: string | undefined,
  timeZone: string | undefined,
  options: Omit<Intl.DateTimeFormatOptions, "timeZone">,
): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    formatters.set(key, formatter);
  }
  return formatter;
}

let browserZone: { zone: string | undefined } | null = null;

// A laptop that moved zone while the tab was hidden reads the new one when shown.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    browserZone = null;
  });
}

/** The browser's display timezone can be a named zone or a fixed offset. */
export function browserTimezone(): string | undefined {
  browserZone ??= { zone: readBrowserTimezone() };
  return browserZone.zone;
}

function readBrowserTimezone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && zone.length > 0 ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** "Pacific Time" for "America/Vancouver", in the reader's language. */
export function timezoneName(timeZone: string, locale: string): string {
  return (
    getFormatter(locale, timeZone, { timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

/** Read back as numbers: a day key and the time on a zone's wall clock. */
const WALL_CLOCK_PARTS = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
} as const;

const WEEKDAY_AND_TIME = {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
} as const;

export type ZonedWallClockResult =
  | { ok: true; iso: string }
  | { ok: false; reason: "invalid" | "nonexistent" | "ambiguous" };

interface WallClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function zonedWallClockParts(
  formatter: Intl.DateTimeFormat,
  instant: number,
): WallClockParts | null {
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date(instant))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return [parts.year, parts.month, parts.day, parts.hour, parts.minute].every(
    Number.isInteger,
  )
    ? (parts as unknown as WallClockParts)
    : null;
}

function sameWallClock(
  left: WallClockParts | null,
  right: WallClockParts,
): boolean {
  return Boolean(
    left &&
      left.year === right.year &&
      left.month === right.month &&
      left.day === right.day &&
      left.hour === right.hour &&
      left.minute === right.minute,
  );
}

/**
 * Convert a `datetime-local` wall clock in an explicit IANA zone to an instant.
 * DST gaps and repeated clocks are refused: choosing either side silently
 * would invent information the dispatcher never supplied.
 */
export function instantFromZonedWallClock(
  value: string,
  timeZone: string,
): ZonedWallClockResult {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match || !timeZone) return { ok: false, reason: "invalid" };
  const target: WallClockParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
  const naive = new Date(0);
  naive.setUTCFullYear(target.year, target.month - 1, target.day);
  naive.setUTCHours(target.hour, target.minute, 0, 0);
  if (
    naive.getUTCFullYear() !== target.year ||
    naive.getUTCMonth() !== target.month - 1 ||
    naive.getUTCDate() !== target.day ||
    naive.getUTCHours() !== target.hour ||
    naive.getUTCMinutes() !== target.minute
  ) {
    return { ok: false, reason: "invalid" };
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = getFormatter("en-CA", timeZone, WALL_CLOCK_PARTS);
  } catch {
    return { ok: false, reason: "invalid" };
  }

  // Derive every offset in force around the requested day, then retain only
  // candidates that round-trip to the exact wall clock. Sampling both sides
  // of a transition captures half-hour DST zones as well as one-hour zones.
  const offsets = new Set<number>();
  for (let hours = -72; hours <= 72; hours += 6) {
    const sampledInstant = naive.getTime() + hours * 3_600_000;
    const sampledWall = zonedWallClockParts(formatter, sampledInstant);
    if (!sampledWall) return { ok: false, reason: "invalid" };
    const wallAsUtc = new Date(0);
    wallAsUtc.setUTCFullYear(
      sampledWall.year,
      sampledWall.month - 1,
      sampledWall.day,
    );
    wallAsUtc.setUTCHours(
      sampledWall.hour,
      sampledWall.minute,
      0,
      0,
    );
    offsets.add(wallAsUtc.getTime() - sampledInstant);
  }

  const matches = new Set<number>();
  for (const offset of offsets) {
    const candidate = naive.getTime() - offset;
    if (sameWallClock(zonedWallClockParts(formatter, candidate), target)) {
      matches.add(candidate);
    }
  }
  if (matches.size === 0) return { ok: false, reason: "nonexistent" };
  if (matches.size > 1) return { ok: false, reason: "ambiguous" };
  return { ok: true, iso: new Date([...matches][0]).toISOString() };
}

/**
 * Absolute datetime with zone abbreviation for timestamp tooltips (D15):
 * "Thu, Jul 2, 2026, 2:14 PM EDT" in the viewer's browser timezone.
 * `timeZone` is a parameter only so tests can pin a zone; product code omits
 * it.
 */
export function formatAbsoluteDateTime(
  iso: string,
  timeZone?: string,
  locale?: string,
): string {
  // Guard bad/absent input so a tooltip never shows "Invalid Date" or throws.
  const parsed = new Date(iso);
  if (!iso || Number.isNaN(parsed.getTime())) return "";
  // timeZoneName cannot combine with dateStyle/timeStyle — components only.
  return getFormatter(locale, timeZone || browserTimezone(), {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(parsed);
}

/**
 * #720: how wide a timestamp may be. `short` fits a list column ("Sat",
 * "Sep 9"); `long` adds the time wherever the row has room ("Sat 3:42 PM",
 * "Sep 9, 3:42 PM"). `clock` is `long` that never says an age, for a record
 * whose times are read against each other ("Started 3:42 PM, Ended 3:51 PM").
 * `timeOnly` leaves the day out, for a row under a heading that names the day.
 * `schedule` is for a planned time days away, inside a sentence: "until Sun 8 AM",
 * with the minutes only when there are some, the weekday where `long` says
 * "Tomorrow", and no year.
 */
export type TimestampStyle = "short" | "long" | "clock" | "timeOnly" | "schedule";

/**
 * #720: the label a date is shown with, from the shared rule
 * (`timestampShape`), in the reader's language and zone. A bad or absent
 * timestamp is blank, never "Invalid Date".
 */
export function formatTimestamp(
  iso: string,
  {
    style = "short",
    now = new Date(),
    t = makeTranslate(DEFAULT_LOCALE),
    timeZone,
  }: {
    style?: TimestampStyle;
    now?: Date;
    t?: Translate;
    /** Pinned by tests; product code reads the browser's own zone. */
    timeZone?: string;
  } = {},
): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return "";
  const zone = timeZone ?? browserTimezone() ?? "UTC";
  const draw = (options: Intl.DateTimeFormatOptions) =>
    getFormatter(t.locale, zone, options).format(at);
  const isBrief = style === "schedule" && zonedWallClock(iso, zone)?.minute === 0;
  const time: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    ...(!isBrief && { minute: "2-digit" }),
  };
  const clock = () => draw(time);
  if (style === "timeOnly") return clock();
  const long = style !== "short";
  const isExact = style === "clock" || style === "schedule";

  const shape = timestampShape(at.getTime(), now.getTime(), zone);
  switch (shape.bucket) {
    case "now": {
      return isExact ? clock() : t("misc.timeNow");
    }
    case "minutesAgo": {
      return isExact ? clock() : `${shape.minutes}m`;
    }
    case "today": {
      return clock();
    }
    case "yesterday": {
      return long
        ? t("misc.timeYesterdayAt", { time: clock() })
        : t("misc.timeYesterday");
    }
    case "tomorrow": {
      if (style === "schedule") return draw({ weekday: "short", ...time });
      return long
        ? t("misc.timeTomorrowAt", { time: clock() })
        : t("misc.timeTomorrow");
    }
    case "thisWeek": {
      return long
        ? draw({ weekday: "short", ...time })
        : draw({ weekday: "short" });
    }
    case "thisYear": {
      return long
        ? draw({ month: "short", day: "numeric", ...time })
        : draw({ month: "short", day: "numeric" });
    }
    case "older": {
      return long
        ? draw({
            ...(style !== "schedule" && { year: "numeric" }),
            month: "short",
            day: "numeric",
            ...time,
          })
        : draw({ year: "numeric", month: "short", day: "numeric" });
    }
  }
}

/** A time inside a sentence: "8 minutes ago" and "yesterday", where a list would say "8m" and "Yesterday". */
export function timeInWords(iso: string, t: Translate, style: TimestampStyle = "short"): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes === 0) return t("thread.agoJustNow");
  if (minutes === 1) return t("thread.agoOneMinute");
  if (minutes > 1 && minutes < 60) return t("thread.agoMinutes", { count: minutes });
  const label = formatTimestamp(iso, { style, t });
  const yesterday = t("misc.timeYesterday");
  return label.replace(yesterday, yesterday.toLowerCase());
}

/**
 * #539 — a future instant, saying whose clock it is on.
 *
 * ## The bug this closes
 *
 * A queued message showed "Tue 8:00 AM", formatted in the CUSTOMER's zone
 * because that is the time whoever scheduled it picked. Nothing said so. A
 * dispatcher in Toronto reading a send queued for a customer in Vancouver saw
 * "8:00 AM", read their own clock, and was three hours out — with nothing on the
 * screen to argue with.
 *
 * Equal wall clocks need no label, even when their zone names differ.
 *
 * `destinationZone` is the zone the time was CHOSEN in — `clock_timezone` on a
 * scheduled row, the resolved destination clock on a picker.
 *
 * `readerZone` defaults to the browser's own, which is what every product call
 * site wants. It is a parameter rather than read ambiently so a test can state
 * both sides: a helper whose answer depends on the machine it runs on is a helper
 * that passes here and fails in CI.
 */
export function twoClockLabel(
  iso: string,
  destinationZone: string,
  readerZone?: string,
  locale?: string,
): string {
  return formatTwoClocks("domain.twoClocksLine", iso, destinationZone, readerZone, locale);
}

/** The same two facts as a sentence, for an accessible name. */
export function twoClockSpoken(
  iso: string,
  destinationZone: string,
  readerZone?: string,
  locale?: string,
): string {
  return formatTwoClocks("domain.twoClocksSpoken", iso, destinationZone, readerZone, locale);
}

function formatTwoClocks(
  key: "domain.twoClocksLine" | "domain.twoClocksSpoken",
  iso: string,
  destinationZone: string,
  readerZone?: string,
  locale?: string,
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const here = wallClock(at, readerZone, undefined, locale).trim();
  const there = wallClock(at, destinationZone, here, locale).trim();
  if (sameClock(there, here) || !here) return there;
  return makeTranslate(resolveLocale(locale, null))(key, { there, here });
}

/**
 * One instant as a wall clock, in a zone or in the reader's own.
 *
 * Weekday plus time, no date: everything this is used for is inside the
 * scheduling horizon, where "Tue 8:00 AM" is what somebody would say out loud and
 * a full date is noise.
 *
 * A zone the runtime rejects falls back to `ifUnknown` — which callers pass as the
 * READER'S already-rendered clock, so the two read the same and the rule reports
 * one time. Falling back to the machine's own zone instead was subtly worse: on a
 * server or a laptop set to neither party's zone it invented a third clock and then
 * announced the difference, which is a label about nothing. A stored zone is
 * column-constrained and API-validated, so this only fires if tzdata drops a zone
 * underneath a live value — and a quiet single time is the right failure there.
 */
function wallClock(
  at: Date,
  timeZone?: string,
  ifUnknown?: string,
  locale?: string,
): string {
  try {
    const zone = timeZone ?? browserTimezone();
    return getFormatter(locale, zone, WEEKDAY_AND_TIME).format(at);
  } catch {
    return (
      ifUnknown ??
      getFormatter(locale, browserTimezone(), WEEKDAY_AND_TIME).format(at)
    );
  }
}

/** An instant as the clock on the wall reads in `timeZone`: a day key and the time. */
export function zonedWallClock(
  iso: string,
  timeZone: string,
): { date: string; hour: number; minute: number } | null {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return null;
  try {
    const formatter = getFormatter("en-CA", timeZone, WALL_CLOCK_PARTS);
    const wall = zonedWallClockParts(formatter, at.getTime());
    if (!wall) return null;
    const pad = (n: number, width: number) => String(n).padStart(width, "0");
    return {
      date: `${pad(wall.year, 4)}-${pad(wall.month, 2)}-${pad(wall.day, 2)}`,
      hour: wall.hour,
      minute: wall.minute,
    };
  } catch {
    return null;
  }
}

/**
 * An instant's calendar date, "Aug 8, 2026", in the reader's language and zone:
 * for a date inside a sentence ("chose this on Aug 8, 2026"), where a relative
 * label like "5m" or "Yesterday" would not read.
 */
export function formatCalendarDate(iso: string, locale?: string, timeZone?: string): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return "";
  return getFormatter(locale, timeZone || browserTimezone(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(at);
}

/** A `yyyy-MM-dd` day as "November 2026" or "Nov 12, 2026" in the reader's language. */
export function formatWallPeriod(date: string, mode: "month" | "week", locale: string): string {
  const at = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return date;
  return getFormatter(
    locale,
    "UTC",
    mode === "week"
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "long", year: "numeric" },
  ).format(at);
}

/** A `yyyy-MM-dd` day as "Thursday, November 12" in the reader's language. */
export function formatWallDay(date: string, locale: string): string {
  const at = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return date;
  return getFormatter(locale, "UTC", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(at);
}

/** An hour of the day as "9 AM" or "9 h", in the reader's language. */
export function formatWallHour(hour: number, locale: string): string {
  return getFormatter(locale, "UTC", { hour: "numeric" }).format(
    new Date(Date.UTC(2000, 0, 1, hour)),
  );
}

export function formatCompactWallHour(hour: number, locale: Locale): string {
  if (locale !== DEFAULT_LOCALE) return formatWallHour(hour, locale);
  const twelve = hour % 12 || 12;
  const suffix = hour < 12 ? "am" : "pm";
  return `${twelve}${suffix}`;
}

export function formatScheduledTime(iso: string, locale: string, timeZone?: string, withDay = false): string {
  return getFormatter(locale, timeZone, {
    hour: "numeric",
    minute: "2-digit",
    ...(withDay && { month: "short", day: "numeric" }),
  }).format(new Date(iso));
}

export function formatScheduledRange(start: string, end: string, locale: string, timeZone: string): string {
  return getFormatter(locale, timeZone, { timeStyle: "short" }).formatRange(new Date(start), new Date(end));
}

/** A `yyyy-MM-dd` day as "Nov 12", for a list. */
export function formatShortDay(date: string, locale: string): string {
  return getFormatter(locale, "UTC", { month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00Z`));
}

export function formatWallWeekday(date: string, locale: string): string {
  return getFormatter(locale, "UTC", { weekday: "long" }).format(new Date(`${date}T12:00:00Z`));
}

/** A `yyyy-MM-dd` day as "Thu". */
export function formatShortWeekday(date: string, locale: string): string {
  return getFormatter(locale, "UTC", { weekday: "short" }).format(new Date(date));
}

/** Two `yyyy-MM-dd` days as "Dec 21 – 27". */
export function formatWallDays(first: string, last: string, locale: string): string {
  return getFormatter(locale, "UTC", { month: "short", day: "numeric" }).formatRange(new Date(first), new Date(last));
}

/** Two `HH:mm` times as "1:30 – 3:00 PM", or "1 – 3 PM" on the hour. A range past midnight ends the next day. */
export function formatWallTimes(start: string, end: string, locale: string): string {
  const at = (time: string) => new Date(`2000-01-01T${time}:00Z`).getTime();
  const until = at(end) <= at(start) ? at(end) + 86_400_000 : at(end);
  const onTheHour = start.endsWith(":00") && end.endsWith(":00");
  const formatter = getFormatter(locale, "UTC", { hour: "numeric", ...(!onTheHour && { minute: "2-digit" }) });
  // A range over two days prints both dates, so an overnight one is joined by hand.
  if (until !== at(end)) return `${formatter.format(at(start))} – ${formatter.format(until)}`;
  return formatter.formatRange(at(start), until);
}

export function formatScheduleDay(date: string, locale: string): string {
  return getFormatter(locale, "UTC", { weekday: "short", month: "short", day: "numeric" }).format(new Date(date));
}
