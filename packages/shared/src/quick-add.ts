/**
 * #689 A: the quick-add line.
 *
 *   "Fix furnace @rehman tomorrow 9am #urgent"
 *
 * becomes a title, one person, a due time, a priority and labels. Nothing here
 * saves anything: it returns what it understood, and each client shows that as
 * a preview the member confirms.
 *
 * ## The rules, in the order they bind
 *
 * The line is split on spaces and read one word at a time, in English and in
 * French at once, ignoring case and accents. A word is either taken (and removed
 * from the title) or left alone, and a word the parser is not sure of is always
 * left alone, so a half-understood line still reads as the member typed it.
 *
 *   `@me` / `@moi` / `@name`   a teammate whose name (or first name) starts with
 *                 it. Two matches, or none, leave the word in the title. An "and"
 *                 between two of them goes with them.
 *   send Mike and Jose to ...   teammates named in full or by first name right
 *                 after "send" ("envoyer"). The words stay in the title.
 *   #urgent #high #low #normal   the priority, and its French. The first one wins.
 *   #label        a workspace label, matched whole. An unknown #word stays in the
 *                 title.
 *   #T-142, #contact-1a2b3c4d, #conv-1a2b3c4d   references (see references.ts):
 *                 never labels, always left in the title.
 *   dates         today, tomorrow, tmrw, "day after tomorrow", tonight, a weekday
 *                 (mon .. sunday, "this" / "next" in front), "next week", "in 3
 *                 days / 2 hours / 45 min / 1 week", 2026-11-12, "nov 12",
 *                 "12 nov 2026", "12th of nov", "friday nov 13".
 *                 aujourd'hui, demain, après-demain, ce soir, lundi .. dimanche
 *                 ("ce" in front, "prochain" behind), "la semaine prochaine",
 *                 "dans 3 jours", "le 12 novembre", "1er décembre". French
 *                 weekdays are not shortened: "sam" is a person, "mar" is March.
 *   part of a day   after a date or "this": morning, afternoon, evening, night,
 *                 matin, après-midi, soir.
 *   times         9am, "9 am", 9:30pm, 14:00, noon, midi, and "at 9" (1 to 6 read
 *                 as the afternoon, 7 to 11 as the morning, 12 as noon). "at 9 Elm
 *                 St" is an address. 9h, 9h30 and "14 h 30" are times after "à" or
 *                 beside a date, since "2h" alone is how long something takes.
 *
 * The small word in front ("on friday", "by 5pm", "pour vendredi", "vers 9h") goes
 * with the date or time. A line has one date, so a stretch of them stays in the
 * title: "Tuesday to Thursday" is due on the last day, and "9am to 11am" at the
 * first time.
 *
 * A bare weekday means the next one AFTER today. "next friday" means the Friday
 * of next week (the week starts on Monday). A date with no time is 9:00 in the
 * member's zone, or 17:00 when today's 9:00 has passed. A time with no date is
 * today, or tomorrow when it has passed. A morning is 9:00, an afternoon 13:00
 * and an evening 18:00.
 *
 * All wall-clock times are the MEMBER's zone, never the server's or the
 * customer's.
 *
 * ## Porting
 *
 * Android and iOS have ports of this file. There are no look-behinds and no
 * word-boundary escapes in it on purpose: `\b` is a backspace in a Kotlin
 * string and does not compile in Swift, so the words are split by hand and
 * matched with anchored patterns. The vectors in
 * `packages/shared/vectors/quick-add.json` are run by all three.
 */

export type QuickAddPriority = "low" | "normal" | "high" | "urgent";

export interface QuickAddMember {
  userId: string;
  name: string;
}

export interface QuickAddLabel {
  id: string;
  name: string;
}

export interface QuickAddContext {
  /** The instant the line is typed. */
  now: Date;
  /** IANA zone of the member who is typing. */
  timeZone: string;
  /** The member typing, for "@me". */
  selfUserId: string;
  members: QuickAddMember[];
  labels: QuickAddLabel[];
}

export interface QuickAddUnderstood {
  kind: "assignee" | "due" | "priority" | "label";
  /** The words as typed. */
  text: string;
}

export interface QuickAddResult {
  /** What is left once everything understood is taken out. Empty when nothing is. */
  title: string;
  /** In the order they were named. */
  assignees: QuickAddMember[];
  /** UTC instant, ISO 8601, or null. */
  dueAt: string | null;
  dueOn: string | null;
  /** True when the line named a time of day. */
  dueHasTime: boolean;
  priority: QuickAddPriority | null;
  labels: QuickAddLabel[];
  understood: QuickAddUnderstood[];
  /** Words that looked like a mention or a label and matched nothing; they stay in the title. */
  ignored: string[];
}

const PRIORITY_WORDS: Record<string, QuickAddPriority> = {
  urgent: "urgent", urgente: "urgent",
  high: "high", haute: "high", elevee: "high",
  low: "low", basse: "low", faible: "low",
  normal: "normal", normale: "normal",
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, dimanche: 0,
  monday: 1, mon: 1, lundi: 1,
  tuesday: 2, tue: 2, tues: 2, mardi: 2,
  wednesday: 3, wed: 3, mercredi: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, jeudi: 4,
  friday: 5, fri: 5, vendredi: 5,
  saturday: 6, sat: 6, samedi: 6,
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janvier: 1, feb: 2, february: 2, fevrier: 2,
  mar: 3, march: 3, mars: 3, apr: 4, april: 4, avril: 4, may: 5, mai: 5,
  jun: 6, june: 6, juin: 6, jul: 7, july: 7, juillet: 7, aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11, dec: 12, december: 12, decembre: 12,
};

type Part = "morning" | "afternoon" | "evening";

const PARTS: Record<string, Part> = {
  morning: "morning", matin: "morning",
  afternoon: "afternoon", "apres-midi": "afternoon",
  evening: "evening", night: "evening", soir: "evening",
};
const PART_HOURS: Record<Part, number> = { morning: 9, afternoon: 13, evening: 18 };

const TODAY = new Set(["today", "aujourd'hui", "aujourdhui"]);
const TOMORROW = new Set(["tomorrow", "tmrw", "tmr", "demain"]);
const THIS = new Set(["this", "ce", "cet"]);
const IN = new Set(["in", "dans"]);
const ONE = new Set(["a", "an", "un", "une"]);
const AND = new Set(["and", "et", "&"]);
const TO = new Set(["to", "through", "thru", "until", "till", "-", "–", "a", "au", "jusqu'a", "jusqu'au"]);
const BETWEEN = new Set(["between", "entre"]);
const ARTICLE = new Set(["the", "le"]);

/** Words that go with the date or the time they stand in front of. */
const DATE_LEADS = new Set(["by", "for", "before", "due", "pour", "avant", "d'ici"]);
/** The same, in front of a named day only: "turn the water on tomorrow". */
const NAMED_DATE_LEADS = new Set(["on", "the", "le"]);
const TIME_LEADS = new Set(["at", "by", "around", "before", "avant", "vers"]);
/** "Stop by friday" is a visit, not a deadline. */
const DROP_BY = new Set(["stop", "drop", "swing", "come", "pass", "go"]);
/** What can follow "at 9" when 9 is an hour and not a street number. */
const AFTER_HOUR = new Set([...TO, "for", "with", "and", "on", "sharp"]);

const SEND = new Set(["send", "envoyer", "envoie", "envoyez", "envoyons"]);
/** What follows a person who is sent somewhere, and not something sent to them. */
const AFTER_SENT = new Set(["to", "over", "out", "back", "home", "there", "for", "at", "on", "with", "chez", "au", "aux", "pour", "avec", "sur"]);

const DEFAULT_HOUR = 9;
const AFTERNOON_HOUR = 17;

interface Civil {
  y: number;
  m: number;
  d: number;
}

interface Clock {
  h: number;
  mi: number;
  /** Written with "am", so an afternoon or an evening leaves it alone. */
  am?: boolean;
}

/** The wall clock of an instant in a zone. */
function wallClock(instant: number, timeZone: string): Civil & Clock & { weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  }).formatToParts(new Date(instant));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "0";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    y: Number(get("year")),
    m: Number(get("month")),
    d: Number(get("day")),
    h: Number(get("hour")) % 24,
    mi: Number(get("minute")),
    weekday,
  };
}

function offsetAt(instant: number, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - Math.floor(instant / 60_000) * 60_000;
}

/** The instant at which a zone's wall clock reads this civil date and time. */
export function zonedToInstant(civil: Civil, clock: Clock, timeZone: string): number {
  const guess = Date.UTC(civil.y, civil.m - 1, civil.d, clock.h, clock.mi);
  let instant = guess - offsetAt(guess, timeZone);
  // Across a daylight-saving change the offset at the guess is not the offset
  // at the answer; one more step settles it.
  const corrected = guess - offsetAt(instant, timeZone);
  if (corrected !== instant) instant = corrected;
  return instant;
}

function addDays(civil: Civil, days: number): Civil {
  const t = new Date(Date.UTC(civil.y, civil.m - 1, civil.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function civilKey(c: Civil): number {
  return c.y * 10_000 + c.m * 100 + c.d;
}

interface Word {
  /** As typed, for the preview and for the title. */
  raw: string;
  /** Lower case, without accents or trailing sentence punctuation. */
  low: string;
}

function stripTail(text: string): string {
  let end = text.length;
  while (end > 0 && ",.;!?)".includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

function fold(text: string): string {
  return text.toLowerCase().replaceAll("’", "'").normalize("NFD").replaceAll(/[\u0300-\u036F]/g, "");
}

function toWords(line: string): Word[] {
  return line
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((raw) => ({ raw, low: fold(stripTail(raw)) }));
}

/** An hour alone, read the way a trade day is read. */
function parseBareHour(low: string): Clock | null {
  const m = /^(\d{1,2})$/.exec(low);
  if (!m) return null;
  const hour = Number(m[1]);
  if (hour < 1 || hour > 23) return null;
  return { h: hour <= 6 ? hour + 12 : hour, mi: 0 };
}

interface ClockHit {
  clock: Clock;
  words: number;
  /** "9h": a time only with something beside it that says so. */
  loose: boolean;
}

/** The time of day that starts at `i`: 9am, "9 am", 9:30pm, 14:00, noon, 9h30, "14 h 30". */
function clockAt(words: Word[], i: number): ClockHit | null {
  const low = words[i]?.low;
  if (low === undefined) return null;
  if (low === "noon" || low === "midi") return { clock: { h: 12, mi: 0 }, words: 1, loose: false };

  const next = words[i + 1]?.low ?? "";
  const half = /^(am|pm|a\.m|p\.m)$/.test(next) ? next : "";
  let m = /^(\d{1,2})(?::(\d{2}))?(am|pm|a\.m|p\.m)$/.exec(low + half);
  if (m) {
    const hour = Number(m[1]);
    const minute = m[2] === undefined ? 0 : Number(m[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const pm = m[3].startsWith("p");
    return { clock: { h: (hour % 12) + (pm ? 12 : 0), mi: minute, am: !pm }, words: half === "" ? 1 : 2, loose: false };
  }
  m = /^(\d{1,2}):(\d{2})$/.exec(low);
  if (m) {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour > 23 || minute > 59) return null;
    return { clock: { h: hour, mi: minute }, words: 1, loose: false };
  }

  const joined = /^(\d{1,2})h(\d{2})?$/.exec(low);
  const apart = /^\d{1,2}$/.test(low) && /^(h|heures?)$/.test(next);
  if (!joined && !apart) return null;
  const last = words[i + 2]?.low ?? "";
  const minutesApart = apart && /^\d{2}$/.test(last);
  const hour = joined ? joined[1] : low;
  const minute = joined ? joined[2] ?? "" : (minutesApart ? last : "");
  const count = joined ? 1 : (minutesApart ? 3 : 2);
  const mi = minute === "" ? 0 : Number(minute);
  const clock = hour.startsWith("0") ? { h: Number(hour), mi: 0 } : parseBareHour(hour);
  if (clock === null || mi > 59) return null;
  return { clock: { h: clock.h, mi }, words: count, loose: true };
}

function ordinalDay(low: string | undefined): number | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th|er)?$/.exec(low ?? "");
  if (!m) return null;
  const day = Number(m[1]);
  return day >= 1 && day <= 31 ? day : null;
}

/** Where the second half of "x to y" starts, when `j` is the word between them. */
function afterTo(words: Word[], first: number, j: number): number | null {
  const low = words[j]?.low;
  if (low === undefined) return null;
  const between = AND.has(low) && BETWEEN.has(words[first - 1]?.low ?? "");
  return TO.has(low) || between ? j + 1 : null;
}

interface DayHit {
  civil: Civil;
  words: number;
  /** A weekday or a date, and not "tomorrow" or "in 3 days". */
  named: boolean;
}

type Today = Civil & { weekday: number };

function onWeekday(civil: Civil): Today {
  return { ...civil, weekday: new Date(Date.UTC(civil.y, civil.m - 1, civil.d)).getUTCDay() };
}

function nextMonday(today: Today): number {
  return ((8 - today.weekday) % 7) || 7;
}

/** "nov 12", "12 nov", "12th of november 2026": without a year, the next one from `from` on. */
function monthDateAt(words: Word[], i: number, from: Civil): DayHit | null {
  let count = 2;
  let month = MONTHS[words[i]?.low ?? ""];
  let day = ordinalDay(words[i + 1]?.low);
  if (month === undefined || day === null) {
    day = ordinalDay(words[i]?.low);
    if (words[i + 1]?.low === "of") count = 3;
    month = MONTHS[words[i + count - 1]?.low ?? ""];
    if (month === undefined || day === null) return null;
  }
  const typed = /^(20\d{2})$/.exec(words[i + count]?.low ?? "");
  if (typed) {
    const civil = { y: Number(typed[1]), m: month, d: day };
    const real = day <= daysInMonth(civil.y, month) && civilKey(civil) >= civilKey(from);
    return real ? { civil, words: count + 1, named: true } : null;
  }
  const civil = nextOccurrence(month, day, from);
  return civil === null ? null : { civil, words: count, named: true };
}

/** The day that starts at `i`. A bare weekday or date is the next one after `from`. */
function dayAt(words: Word[], i: number, today: Today, from: Today): DayHit | null {
  const low = (offset: number): string => words[i + offset]?.low ?? "";
  const w = low(0);
  const relative = (days: number, count: number): DayHit => ({ civil: addDays(today, days), words: count, named: false });

  if (TODAY.has(w)) return relative(0, 1);
  if (TOMORROW.has(w)) return relative(1, 1);
  if (w === "apres-demain") return relative(2, 1);
  if (w === "apres" && low(1) === "demain") return relative(2, 2);
  if (w === "day" && low(1) === "after" && low(2) === "tomorrow") {
    const the = words[i - 1]?.low === "the";
    return { ...relative(2, 3), named: the };
  }
  if (w === "next" && low(1) === "week") return relative(nextMonday(today), 2);
  if (w === "semaine" && low(1) === "prochaine") return relative(nextMonday(today), 2);
  if (w === "la" && low(1) === "semaine" && low(2) === "prochaine") return relative(nextMonday(today), 3);

  const inNextWeek = (weekday: number): DayHit => ({
    civil: addDays(today, nextMonday(today) + ((weekday + 6) % 7)),
    words: 2,
    named: true,
  });
  const second = WEEKDAYS[low(1)];
  if (w === "next" && second !== undefined) return inNextWeek(second);
  const named = THIS.has(w) ? second : WEEKDAYS[w];
  if (named !== undefined) {
    const count = THIS.has(w) ? 2 : 1;
    if (low(count) === "prochain") return { ...inNextWeek(named), words: count + 1 };
    const the = ARTICLE.has(low(count)) ? 1 : 0;
    const date = monthDateAt(words, i + count + the, today);
    if (date !== null) return { ...date, words: count + the + date.words };
    const ahead = ((named - from.weekday + 7) % 7) || 7;
    return { civil: addDays(from, ahead), words: count, named: true };
  }

  if (IN.has(w)) {
    const n = amountOf(low(1));
    if (n !== null && /^(days?|jours?)$/.test(low(2))) return relative(n, 3);
    if (n !== null && /^(weeks?|semaines?)$/.test(low(2))) return relative(n * 7, 3);
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w);
  if (iso) {
    const civil = { y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]) };
    const real = civil.m >= 1 && civil.m <= 12 && civil.d >= 1 && civil.d <= daysInMonth(civil.y, civil.m);
    return real ? { civil, words: 1, named: true } : null;
  }
  return monthDateAt(words, i, from);
}

function amountOf(low: string): number | null {
  if (ONE.has(low)) return 1;
  const n = /^\d{1,3}$/.test(low) ? Number(low) : 0;
  return n >= 1 ? n : null;
}

function partAt(words: Word[], i: number): { part: Part; words: number } | null {
  const low = words[i]?.low ?? "";
  if (low === "apres" && words[i + 1]?.low === "midi") return { part: "afternoon", words: 2 };
  return PARTS[low] === undefined ? null : { part: PARTS[low], words: 1 };
}

type DateHit =
  | { kind: "day"; civil: Civil; part: Part | null; words: number; named: boolean }
  | { kind: "instant"; instant: number; words: number; named: false };

/** The date that starts at `i`, if any, with the part of the day after it. */
function dateAt(words: Word[], i: number, today: Today, now: number): DateHit | null {
  const low = words[i]?.low;
  if (low === undefined) return null;
  if (low === "tonight") return { kind: "day", civil: today, part: "evening", words: 1, named: false };
  if (THIS.has(low)) {
    const part = partAt(words, i + 1);
    if (part) return { kind: "day", civil: today, part: part.part, words: 1 + part.words, named: false };
  }
  if (IN.has(low)) {
    const n = amountOf(words[i + 1]?.low ?? "");
    const unit = words[i + 2]?.low ?? "";
    if (n !== null && /^(minutes?|mins?)$/.test(unit)) {
      return { kind: "instant", instant: now + n * 60_000, words: 3, named: false };
    }
    if (n !== null && /^(hours?|hrs?|heures?|h)$/.test(unit)) {
      return { kind: "instant", instant: now + n * 3_600_000, words: 3, named: false };
    }
  }
  const day = dayAt(words, i, today, today);
  if (day === null) return null;
  const part = partAt(words, i + day.words);
  return { kind: "day", civil: day.civil, part: part?.part ?? null, words: day.words + (part?.words ?? 0), named: day.named };
}

/** "tuesday to thursday", "nov 12 to 14", "du 12 au 14 novembre": the last day, and how many words. */
function dateRangeAt(words: Word[], i: number, today: Today): { civil: Civil; words: number } | null {
  const the = (j: number): number => (ARTICLE.has(words[j]?.low ?? "") ? j + 1 : j);
  const firstDay = ordinalDay(words[i].low);
  let j = afterTo(words, i, i + 1);
  if (firstDay !== null && j !== null) {
    const lastDay = ordinalDay(words[the(j)]?.low);
    const end = monthDateAt(words, the(j), today);
    if (end !== null && lastDay !== null && lastDay > firstDay) return { civil: end.civil, words: the(j) + end.words - i };
  }

  const start = dayAt(words, i, today, today);
  if (start === null) return null;
  const from = onWeekday(start.civil);
  j = afterTo(words, i, i + start.words);
  if (j === null) return null;
  const end = dayAt(words, the(j), today, from);
  if (end !== null) {
    return civilKey(end.civil) > civilKey(from) ? { civil: end.civil, words: the(j) + end.words - i } : null;
  }
  const lastDay = MONTHS[words[i].low] === undefined ? null : ordinalDay(words[j]?.low);
  if (lastDay === null || lastDay <= from.d || lastDay > daysInMonth(from.y, from.m)) return null;
  return { civil: { y: from.y, m: from.m, d: lastDay }, words: j + 1 - i };
}

/** "9am to 11am", "2 to 4pm", "de 9h à 11h": the first time, and how many words. */
function clockRangeAt(words: Word[], i: number, besideDate: boolean): { clock: Clock; words: number } | null {
  const start = clockAt(words, i);
  const bare = start === null ? parseBareHour(words[i].low) : null;
  if (start === null && bare === null) return null;
  const j = afterTo(words, i, i + (start?.words ?? 1));
  if (j === null) return null;
  const end = clockAt(words, j);
  if (start !== null) {
    if (end === null && parseBareHour(words[j]?.low ?? "") === null) return null;
    return { clock: start.clock, words: j + (end?.words ?? 1) - i };
  }
  if (end !== null) {
    const hour = Number(words[i].low);
    const sameHalf = hour < 12 && hour + 12 <= end.clock.h;
    return { clock: { h: sameHalf ? hour + 12 : hour, mi: 0 }, words: j + end.words - i };
  }
  const sure = besideDate || words[i - 1]?.low === "at";
  return sure && parseBareHour(words[j]?.low ?? "") !== null ? { clock: bare!, words: j + 1 - i } : null;
}

/** The next time this month and day come round, today included; null when no year has it. */
function nextOccurrence(month: number, day: number, today: Civil): Civil | null {
  for (let year = today.y; year <= today.y + 4; year += 1) {
    if (day > daysInMonth(year, month)) continue;
    const candidate: Civil = { y: year, m: month, d: day };
    if (civilKey(candidate) >= civilKey(today)) return candidate;
  }
  return null;
}

/** The teammates sent somewhere by the "send" at `i`, and how many words name them. */
function sentAt(words: Word[], i: number, members: QuickAddMember[], endsAt: (j: number) => boolean) {
  const found: QuickAddMember[] = [];
  let j = i + 1;
  for (;;) {
    const named = memberNamedAt(words, j, members);
    if (named === null) return null;
    found.push(named.member);
    j += named.words;
    if (AND.has(words[j]?.low ?? "")) j += 1;
    else if (!words[j - 1].raw.endsWith(",") || memberNamedAt(words, j, members) === null) break;
  }
  const after = words[j];
  const sent = after === undefined || AFTER_SENT.has(after.low) || after.raw.toLowerCase() === "à" || endsAt(j);
  return sent ? { found, words: j - i - 1 } : null;
}

/** A teammate written in full, or by a first name only one of them has. */
function memberNamedAt(words: Word[], i: number, members: QuickAddMember[]): { member: QuickAddMember; words: number } | null {
  for (const member of members) {
    const parts = nameParts(member);
    if (parts.length > 1 && parts.every((part, k) => words[i + k]?.low === part)) return { member, words: parts.length };
  }
  const first = members.filter((member) => nameParts(member)[0] === words[i]?.low);
  return first.length === 1 ? { member: first[0], words: 1 } : null;
}

export function parseQuickAdd(line: string, ctx: QuickAddContext): QuickAddResult {
  const words = toWords(line);
  const now = ctx.now.getTime();
  const today = wallClock(now, ctx.timeZone);

  const kept: (string | null)[] = words.map((w) => w.raw);
  const understood: QuickAddUnderstood[] = [];
  const ignored: string[] = [];
  const labels: QuickAddLabel[] = [];
  const assignees: QuickAddMember[] = [];
  let priority: QuickAddPriority | null = null;
  let mentionedAt = -2;

  let dateHit: DateHit | null = null;
  let dateText = "";
  let dateEnd = -1;
  let ranged = false;
  let clock: Clock | null = null;
  let clockText = "";
  let clockWords: number[] = [];

  const textOf = (from: number, count: number): string =>
    words
      .slice(from, from + count)
      .map((w) => w.raw)
      .join(" ");
  const take = (from: number, count: number): string => {
    for (let k = from; k < from + count; k += 1) kept[k] = null;
    return textOf(from, count);
  };
  const assign = (member: QuickAddMember): void => {
    if (!assignees.some((other) => other.userId === member.userId)) assignees.push(member);
  };
  /** Where the date or time at `at` starts, once the small words in front are counted in. */
  const withLeads = (at: number, leads: (low: string) => boolean): number => {
    let from = at;
    while (from > 0 && at - from < 2 && kept[from - 1] !== null && leads(words[from - 1].low)) {
      if (words[from - 1].low === "by" && DROP_BY.has(words[from - 2]?.low ?? "")) break;
      from -= 1;
    }
    return from;
  };
  const isDateLead = (named: boolean) => (low: string): boolean => DATE_LEADS.has(low) || (named && NAMED_DATE_LEADS.has(low));
  /** Whether a date starts at `at`, counting the small words in front of it. */
  const dateFollows = (at: number): boolean => {
    for (let j = at; j < at + 3; j += 1) {
      if (dateAt(words, j, today, now) !== null) return true;
      if (!isDateLead(true)(words[j]?.low ?? "")) return false;
    }
    return false;
  };

  let i = 0;
  while (i < words.length) {
    const word = words[i];
    const { low } = word;

    if (low.startsWith("@") && low.length > 1) {
      const query = low.slice(1);
      const self = query === "me" || query === "moi";
      const found = self ? ctx.members.find((m) => m.userId === ctx.selfUserId) ?? null : matchMember(ctx.members, query);
      if (found === null) {
        ignored.push(word.raw);
      } else {
        if (mentionedAt === i - 2 && AND.has(words[i - 1].low)) kept[i - 1] = null;
        mentionedAt = i;
        assign(found);
        understood.push({ kind: "assignee", text: take(i, 1) });
      }
      i += 1;
      continue;
    }

    if (low.startsWith("#") && low.length > 1) {
      const tag = low.slice(1);
      if (isReferenceTag(tag)) {
        i += 1;
        continue;
      }
      if (PRIORITY_WORDS[tag] !== undefined) {
        if (priority === null) {
          priority = PRIORITY_WORDS[tag];
          understood.push({ kind: "priority", text: take(i, 1) });
        }
        i += 1;
        continue;
      }
      const label = ctx.labels.find((l) => fold(l.name) === tag);
      if (label === undefined) {
        ignored.push(word.raw);
      } else if (labels.some((l) => l.id === label.id)) {
        take(i, 1);
      } else {
        labels.push(label);
        understood.push({ kind: "label", text: take(i, 1) });
      }
      i += 1;
      continue;
    }

    if (SEND.has(low)) {
      const sent = sentAt(words, i, ctx.members, (j) => dateFollows(j) || clockAt(words, j) !== null);
      if (sent !== null) {
        for (const member of sent.found) assign(member);
        understood.push({ kind: "assignee", text: textOf(i + 1, sent.words) });
        i += 1 + sent.words;
        continue;
      }
    }

    if (dateHit === null) {
      const range = dateRangeAt(words, i, today);
      if (range !== null) {
        dateHit = { kind: "day", civil: range.civil, part: null, words: range.words, named: true };
        dateText = textOf(i, range.words);
        // The times belong to every day of it, so they stay with it.
        for (const k of clockWords) kept[k] = words[k].raw;
        clock = null;
        clockText = "";
        ranged = true;
        i += range.words;
        continue;
      }
      const hit = dateAt(words, i, today, now);
      if (hit !== null) {
        const from = withLeads(i, isDateLead(hit.named));
        dateHit = hit;
        i += hit.words;
        dateText = take(from, i - from);
        dateEnd = i;
        continue;
      }
    }

    if (clock === null && !ranged) {
      const range = clockRangeAt(words, i, dateEnd === i);
      if (range !== null) {
        ({ clock } = range);
        clockText = textOf(i, range.words);
        i += range.words;
        continue;
      }
      const before = words[i - 1];
      const at = before !== undefined && kept[i - 1] !== null && before.low === "at";
      const hit = clockAt(words, i) ?? (at ? bareHourAt(words, i, dateFollows) : null);
      if (hit !== null) {
        const accented = before?.raw.toLowerCase() === "à";
        const from = withLeads(i, (lead) => TIME_LEADS.has(lead) || (lead === "a" && (accented || hit.loose)));
        if (!hit.loose || from < i || dateEnd === i || dateFollows(i + hit.words)) {
          ({ clock } = hit);
          i += hit.words;
          clockText = take(from, i - from);
          clockWords = Array.from({ length: i - from }, (_, k) => from + k);
          continue;
        }
      }
    }
    i += 1;
  }

  let dueAt: string | null = null;
  let dueOn: string | null = null;
  let dueHasTime = false;
  if (dateHit !== null || clock !== null) {
    let instant: number;
    if (dateHit?.kind === "instant") {
      ({ instant } = dateHit);
      dueHasTime = true;
      if (clock !== null) {
        const w = wallClock(instant, ctx.timeZone);
        instant = zonedToInstant(w, clock, ctx.timeZone);
      }
    } else if (dateHit === null) {
      const at = clock!;
      instant = zonedToInstant(today, at, ctx.timeZone);
      if (instant <= now) instant = zonedToInstant(addDays(today, 1), at, ctx.timeZone);
      dueHasTime = true;
    } else {
      const { civil, part } = dateHit;
      const isToday = civilKey(civil) === civilKey(today);
      let at = clock;
      if (at === null && part !== null) {
        const usual = { h: PART_HOURS[part], mi: 0 };
        // "this morning" typed after it is only today.
        if (!isToday || zonedToInstant(civil, usual, ctx.timeZone) > now) at = usual;
      } else if (at !== null && at.h < 12 && at.am !== true && part !== null && part !== "morning") {
        at = { h: at.h + 12, mi: at.mi };
      }
      if (at === null) {
        dueOn = String(civilKey(civil)).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
        instant = zonedToInstant(civil, { h: DEFAULT_HOUR, mi: 0 }, ctx.timeZone);
        if (isToday && instant <= now) instant = zonedToInstant(civil, { h: AFTERNOON_HOUR, mi: 0 }, ctx.timeZone);
      } else {
        instant = zonedToInstant(civil, at, ctx.timeZone);
        dueHasTime = true;
      }
    }
    dueAt = new Date(instant).toISOString();
    understood.push({
      kind: "due",
      text: [dateText, clockText].filter((t) => t.length > 0).join(" "),
    });
  }

  const title = kept.filter((w): w is string => w !== null).join(" ");
  return { title, assignees, dueAt, dueOn, dueHasTime, priority, labels, understood, ignored };
}

/** "at 9", unless a street name follows. */
function bareHourAt(words: Word[], i: number, dateFollows: (j: number) => boolean): ClockHit | null {
  const clock = parseBareHour(words[i].low);
  if (clock === null) return null;
  const after = words[i + 1];
  const alone =
    after === undefined || words[i].raw !== words[i].low || /^[@#]/.test(after.low) || AFTER_HOUR.has(after.low) || dateFollows(i + 1);
  return alone ? { clock, words: 1, loose: false } : null;
}

function isReferenceTag(tag: string): boolean {
  return /^t-\d{1,9}$/.test(tag) || /^contact-[0-9a-f]{8}$/.test(tag) || /^conv-[0-9a-f]{8}$/.test(tag);
}

function nameParts(member: QuickAddMember): string[] {
  return fold(member.name).split(/\s+/).filter((part) => part.length > 0);
}

/** The one member the query names, or null when it names none or several. */
function matchMember(members: QuickAddMember[], query: string): QuickAddMember | null {
  const exactFirst = members.filter((m) => nameParts(m)[0] === query);
  if (exactFirst.length === 1) return exactFirst[0];
  const starts = members.filter((m) => nameParts(m).some((part) => part.startsWith(query)));
  if (starts.length === 1) return starts[0];
  const whole = members.filter((m) => nameParts(m).join("").startsWith(query));
  return whole.length === 1 ? whole[0] : null;
}
