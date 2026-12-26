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

export type LouSourceKind = "conversation" | "task" | "contact" | "call" | "payment" | "quote" | "file";

/** One row under an answer. The apps draw it and open what it points at. */
export interface LouSource {
  kind: LouSourceKind;
  /** What to open: a call's session id, and otherwise the row's own id. */
  id: string;
  conversation_id: string | null;
  /** The text the row is about, so the conversation opens at it. */
  message_id: string | null;
  /** Who or what it is about, in the workspace's own words. */
  title: string;
  /** The words that matter, or empty. */
  text: string;
  at: string | null;
  /** Whether `at` is a day without a time. */
  all_day: boolean;
  amount_cents: number | null;
  currency: string | null;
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
      conversation_id: null, message_id: null, at: null, all_day: false, amount_cents: null, currency: null,
      ...source,
      // The apps have their own words for somebody unknown.
      title: source.title === NOBODY ? "" : source.title,
      text: clip(source.text, SOURCE_CHARS),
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

/** "Mon, Dec 28, 2026" */
export function dayText(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}

export function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);
}
