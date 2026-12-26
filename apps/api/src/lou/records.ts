/**
 * What Lou has read for one question, as text for the model and as rows a
 * person can open.
 *
 * Every record gets a short mark, r1, r2 and so on. The model only ever sees
 * the mark, so it can't invent an id, and a mark it makes up opens nothing.
 */
import { formatMoney, formatPhone } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";

import { instantAt, wallClock } from "../tasks/planner";

export type LouSourceKind = "conversation" | "note" | "task" | "contact" | "call" | "payment" | "quote" | "file" | "photo";

/** What a row says beside its name. An open thing has nothing to say, unless it is late. */
const SIGNED = new Set(["done", "late", "paid", "refunded", "disputed", "cancelled", "accepted", "declined", "expired", "withdrawn"]);

/** One row under an answer. The apps draw it and open what it points at. */
export interface LouSource {
  kind: LouSourceKind;
  /** What to open: a call's session id, and otherwise the row's own id. */
  id: string;
  conversation_id: string | null;
  /** The text the row is about, so the conversation opens at it. */
  message_id: string | null;
  /** Who or what it is about, in the workspace's own words. Empty when there are none. */
  title: string;
  /** The words that matter, or empty. */
  text: string;
  /** Whether the crew wrote `text` to the customer, and not the other way round. */
  from_crew: boolean;
  at: string | null;
  /** Whether `at` is a day without a time. */
  all_day: boolean;
  /** Every row is on one day, which the answer says, so the rows show the hour alone. */
  hour_only: boolean;
  amount_cents: number | null;
  currency: string | null;
  /** late, done, paid, refunded, disputed, cancelled, accepted, declined, expired or withdrawn. Otherwise null. */
  state: string | null;
}

const LINE_CHARS = 320;
const SOURCE_CHARS = 140;

/** One line of somebody else's words, short enough to read many of them. */
export function clip(text: string | null | undefined, max = LINE_CHARS): string {
  const flat = (text ?? "").replaceAll(/<\/?b>/g, "").replaceAll(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

export function nameOf(contact: { name?: string | null; phone_e164?: string | null } | null | undefined): string {
  return contact?.name?.trim() || (contact?.phone_e164 ? formatPhone(contact.phone_e164) : NOBODY);
}

/** What the model reads for somebody without a name or a number. */
const NOBODY = "Unknown";

export function moneyText(cents: number, currency: string): string {
  const known = currency as BillingCurrency;
  // The records Lou reads are in English whatever language it answers in.
  return `${formatMoney(cents, known, known, "en")} ${currency.toUpperCase()}`;
}

export class LouRecords {
  readonly #sources = new Map<string, LouSource>();
  readonly #marks = new Map<string, string>();
  /** Everything the model was shown, which is what its amounts are checked against. */
  text = "";

  readonly timezone: string;
  readonly now: number;

  constructor(timezone: string, now: number) {
    this.timezone = timezone;
    this.now = now;
  }

  get count(): number {
    return this.#sources.size;
  }

  /** The record's mark. The same record read twice keeps the one it had. */
  mark(source: Pick<LouSource, "kind" | "id" | "title"> & Partial<LouSource>): string {
    const key = `${source.kind}:${source.id}:${source.message_id ?? ""}`;
    const known = this.#marks.get(key);
    if (known) return known;
    const mark = `r${this.#marks.size + 1}`;
    this.#marks.set(key, mark);
    this.#sources.set(mark, {
      conversation_id: null, message_id: null, from_crew: false, at: null, all_day: false, hour_only: false, amount_cents: null, currency: null,
      ...source,
      // The apps have their own words for somebody unknown.
      title: source.title === NOBODY ? "" : source.title,
      text: clip(source.text, SOURCE_CHARS),
      state: source.state && SIGNED.has(source.state) ? source.state : null,
    });
    return mark;
  }

  /** The rows behind an answer. Marks nobody handed out are dropped, and each thing is listed once. */
  sources(marks: readonly string[], max: number): LouSource[] {
    const rows = new Map<string, LouSource>();
    for (const mark of marks) {
      const source = this.#sources.get(mark);
      if (source) rows.set(`${source.kind}:${source.id}`, rows.get(`${source.kind}:${source.id}`) ?? source);
    }
    return [...rows.values()].slice(0, max);
  }

  allMarks(): string[] {
    return [...this.#sources.keys()];
  }

  get today(): string {
    return wallClock(this.now, this.timezone).date;
  }

  /** The first moment of a day, for filters that take an instant. */
  startOf(day: string): string {
    return new Date(instantAt(day, "00:00", this.timezone) ?? Date.parse(day)).toISOString();
  }

  dayOf(at: string): string {
    return wallClock(Date.parse(at), this.timezone).date;
  }

  /** "Mon, Dec 28, 2026, 9:00 AM" on the workspace's clock. */
  time(at: string | null | undefined): string {
    if (!at || Number.isNaN(Date.parse(at))) return "no date";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: this.timezone, weekday: "short", month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit",
    }).format(new Date(at)).replaceAll("\u202F", " ");
  }
}

/** An answer about one customer rests on a few things. Only a list of one kind of thing needs them all. */
const ROWS_ABOUT_ONE = 3;

/**
 * The rows somebody sees. When they are all about one customer there are only a
 * few, and once the answer has said the name, what each row is for leads instead.
 */
export function rowsUnder(answer: string, found: LouSource[], dayOf: (at: string) => string): LouSource[] {
  const isTimed = found.length > 1 && found.every((row) => row.kind === "task" && row.at !== null && !row.all_day);
  const isOneDay = isTimed && new Set(found.map((row) => dayOf(row.at ?? ""))).size === 1;
  const rows = isOneDay ? found.map((row) => ({ ...row, hour_only: true })) : found;
  const names = new Set(rows.flatMap((row) => {
    if (row.kind === "file" || row.kind === "photo") return [];
    return row.kind === "task" ? row.text : row.title;
  }));
  const [name] = names;
  if (rows.length < 2 || names.size !== 1 || !name) return rows;
  const isList = new Set(rows.map((row) => row.kind)).size === 1;
  const few = isList ? rows : rows.slice(0, ROWS_ABOUT_ONE);
  if (!answer.includes(name.split(" ")[0])) return few;
  return few.map((row) => {
    if (row.kind === "task") return { ...row, text: "" };
    const isMoney = row.kind === "payment" || row.kind === "quote";
    return isMoney && row.text ? { ...row, title: row.text, text: "" } : row;
  });
}

/** "Mon, Dec 28, 2026" */
export function dayText(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}

export function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);
}
