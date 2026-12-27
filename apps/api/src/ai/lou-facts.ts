/**
 * Facts in Lou's answers come from what was looked up, not from the model (D264).
 *
 * A model that restates records in its own words gets one wrong now and then:
 * it writes a name that is not there, or says "there are none" after looking
 * for something narrower than it was asked. No wording of its instructions
 * takes that to never. So the model does not state facts.
 *
 *   - Every lookup of a request is kept here with a short name, `L1`, and each
 *     of its rows with one, `L1.2`. The model is handed the rows with those.
 *   - In its answer the model puts a reference where a fact goes:
 *     `[[L1.2.title]]`, `[[rows L1: title, number]]`, `[[count L1]]`,
 *     `[[sum L1: amount_cents]]`, `[[none L1]]`, `[[now]]`. The server fills each in from
 *     the lookup itself, so a time is in the workspace's zone and an amount is
 *     written as money without the model doing either.
 *   - "None" is never the model's to say. `[[none L1]]` becomes what was looked
 *     for and how much there is otherwise, and only for a lookup that found
 *     nothing. An answer that follows an empty lookup has to carry one, or
 *     show something another lookup found.
 *   - Whatever else the model wrote is read for things that look like facts:
 *     a number, something in quotes, a name. Each has to be in a record that
 *     was read, or in what the person and the server said. One that is not
 *     means the answer is not shown, and the model is told to try again.
 *   - When it still cannot, the person is shown what was found as it is, with
 *     no words of the model's.
 *   - What was looked at goes out with every answer, in plain words.
 *
 * What this does not do: tell whether the model understood the question. It
 * can still answer a different question, truthfully. What was looked at is
 * shown so that a person can see that.
 */
import { LouToolRefusalError } from "./lou-loop";
import type { LouTool } from "./lou-loop";

/** The most lookups one request keeps. The loop allows fewer calls than this. */
export const LOU_FACTS_LOOKUPS = 40;
/** The longest list an answer shows from one lookup. The rest is said to be there. */
export const LOU_FACTS_ROWS_SHOWN = 25;
/** How many lookups, and rows of each, are shown when the model's words could not be. */
export const LOU_FOUND_LOOKUPS = 3;
export const LOU_FOUND_ROWS = 10;

type Row = Readonly<Record<string, unknown>>;
type Input = Readonly<Record<string, unknown>>;

export type LouLocale = "en" | "fr";

export interface LouShowing {
  /** The workspace's time zone, for times. */
  readonly timezone: string;
  readonly locale: LouLocale;
  /** The moment of the request, for `[[now]]`. */
  readonly now?: Date;
}

export interface LouLookup {
  /** `L1`, `L2`, in the order they were made. */
  readonly ref: string;
  readonly tool: string;
  /** What was asked for, as the tool took it. */
  readonly input: Input;
  readonly kind: "rows" | "count";
  readonly rows: readonly Row[];
  readonly count: number | null;
  /** There are more rows than were returned. */
  readonly more: boolean;
  /** For a lookup with conditions that found nothing: how many rows there are without them, when known. */
  readonly of: number | null;
}

/** What one lookup was, in plain words, for the person to check. */
export interface LouLookedAt {
  readonly ref: string;
  readonly words: string;
  readonly found: number;
  readonly more: boolean;
}

interface Words {
  readonly ops: Readonly<Record<string, string>>;
  readonly tables: Readonly<Record<string, string>>;
  readonly all: (table: string) => string;
  readonly where: (table: string, conditions: string) => string;
  readonly and: string;
  readonly search: (about: string, kinds: string) => string;
  readonly none: (looked: string) => string;
  readonly noneOf: (count: number) => string;
  readonly noneAtAll: string;
  readonly moreRows: (count: number) => string;
  readonly moreUnread: string;
  readonly moreThan: (count: number) => string;
  readonly nothing: string;
  readonly yes: string;
  readonly no: string;
  readonly records: string;
  readonly found: string;
  readonly failed: string;
}

const WORDS: Readonly<Record<LouLocale, Words>> = {
  en: {
    ops: {
      "=": "is",
      "!=": "is not",
      "<": "is below",
      "<=": "is at most",
      ">": "is above",
      ">=": "is at least",
      contains: "contains",
      in: "is one of",
      empty: "is empty",
      filled: "is not empty",
    },
    tables: {
      calls: "calls",
      contacts: "customers",
      conversations: "conversations",
      messages: "texts and notes",
      tasks: "tasks",
      task_comments: "task comments",
      profiles: "crew names",
      company_members: "crew",
      phone_numbers: "phone lines",
      payment_requests: "payment requests",
      quotes: "quotes",
      scheduled_messages: "scheduled texts",
      templates: "saved replies",
      tags: "tags",
    },
    all: (table) => `${table}, all of them`,
    where: (table, conditions) => `${table} where ${conditions}`,
    and: " and ",
    search: (about, kinds) => `a search by meaning for "${about}"${kinds === "" ? "" : ` in ${kinds}`}`,
    none: (looked) => `Nothing found for ${looked}.`,
    noneOf: (count) => `There are ${count} in all without that condition.`,
    noneAtAll: "There are none of any kind.",
    moreRows: (count) => `and ${count} more`,
    moreUnread: "and more that were not read",
    moreThan: (count) => `more than ${count}`,
    nothing: "nothing saved",
    yes: "yes",
    no: "no",
    records: "records",
    found: "I could not word this in a way I can stand behind, so here is exactly what I found.",
    failed: "One lookup did not work, so something may be missing here.",
  },
  fr: {
    ops: {
      "=": "est",
      "!=": "n'est pas",
      "<": "est inférieur à",
      "<=": "est au plus",
      ">": "est supérieur à",
      ">=": "est au moins",
      contains: "contient",
      in: "est parmi",
      empty: "est vide",
      filled: "n'est pas vide",
    },
    tables: {
      calls: "appels",
      contacts: "clients",
      conversations: "conversations",
      messages: "textos et notes",
      tasks: "tâches",
      task_comments: "commentaires de tâche",
      profiles: "noms de l'équipe",
      company_members: "équipe",
      phone_numbers: "lignes téléphoniques",
      payment_requests: "demandes de paiement",
      quotes: "devis",
      scheduled_messages: "textos programmés",
      templates: "réponses enregistrées",
      tags: "étiquettes",
    },
    all: (table) => `${table}, sans filtre`,
    where: (table, conditions) => `${table} où ${conditions}`,
    and: " et ",
    search: (about, kinds) => `une recherche par le sens de « ${about} »${kinds === "" ? "" : ` dans ${kinds}`}`,
    none: (looked) => `Rien trouvé pour : ${looked}.`,
    noneOf: (count) => `Il y en a ${count} au total sans cette condition.`,
    noneAtAll: "Il n'y en a aucun.",
    moreRows: (count) => `et ${count} de plus`,
    moreUnread: "et d'autres qui n'ont pas été lus",
    moreThan: (count) => `plus de ${count}`,
    nothing: "rien d'enregistré",
    yes: "oui",
    no: "non",
    records: "éléments",
    found: "Je n'ai pas pu formuler cela de façon sûre, alors voici exactement ce que j'ai trouvé.",
    failed: "Une recherche n'a pas fonctionné : il peut manquer quelque chose ici.",
  },
};

const LOCALES: Readonly<Record<LouLocale, string>> = { en: "en-CA", fr: "fr-CA" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A column's name the way a person would say it. */
function said(column: unknown): string {
  return String(column).replaceAll("_", " ").trim();
}

/** An id means nothing to a person, so it is never shown. */
function isId(column: string): boolean {
  return column === "id" || column.endsWith("_id") || column === "row";
}

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A value as a person reads it: a time in the workspace's zone, an amount as money,
 * yes and no. `column` and `row` say what kind of value it is.
 */
export function louShown(value: unknown, showing: LouShowing, column = "", row: Row = {}): string {
  const words = WORDS[showing.locale];
  const locale = LOCALES[showing.locale];
  if (value === null || value === undefined || value === "") return words.nothing;
  if (value instanceof Date || (typeof value === "string" && TIME.test(value))) {
    const at = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(at.getTime())) return String(value);
    return new Intl.DateTimeFormat(locale, {
      timeZone: showing.timezone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(at);
  }
  if (typeof value === "string" && DAY.test(value)) {
    const at = new Date(`${value}T12:00:00Z`);
    if (Number.isNaN(at.getTime())) return value;
    return new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(at);
  }
  if (typeof value === "number" && column.endsWith("_cents")) {
    const currency = typeof row.currency === "string" && /^[a-z]{3}$/i.test(row.currency) ? row.currency.toUpperCase() : "USD";
    return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(value / 100);
  }
  if (Array.isArray(value)) return value.map((one) => louShown(one, showing)).join(", ");
  if (typeof value === "boolean") return value ? words.yes : words.no;
  if (isRecord(value)) return JSON.stringify(value);
  return String(value);
}

/** What a lookup looked for, in words: `calls where outcome is voicemail`. */
export function louLookupWords(lookup: Pick<LouLookup, "tool" | "input">, showing: LouShowing): string {
  const words = WORDS[showing.locale];
  const { input } = lookup;
  if (lookup.tool === "search") {
    const kinds = Array.isArray(input.kinds) ? input.kinds.map((kind) => said(kind)).join(", ") : "";
    return words.search(String(input.about ?? "").slice(0, 120), kinds);
  }
  const table = typeof input.table === "string" ? (words.tables[input.table] ?? said(input.table)) : words.records;
  const conditions = (Array.isArray(input.where) ? input.where : []).filter(isRecord).map((condition) => {
    // "empty" with false is the lookup tool's way of asking for rows that have something there.
    if (condition.op === "empty") return `${said(condition.column)} ${condition.value === false ? words.ops.filled : words.ops.empty}`;
    const op = words.ops[String(condition.op)] ?? String(condition.op);
    return `${said(condition.column)} ${op} ${louShown(condition.value, showing).slice(0, 80)}`;
  });
  return conditions.length === 0 ? words.all(table) : words.where(table, conditions.join(words.and));
}

function narrowed(tool: string, input: Input): boolean {
  return tool === "search" || (Array.isArray(input.where) && input.where.length > 0);
}

function foundBy(lookup: LouLookup): number {
  return lookup.kind === "count" ? (lookup.count ?? 0) : lookup.rows.length;
}

/** Every lookup of one request, and what the model is handed for each. */
export class LouLedger {
  readonly lookups: LouLookup[] = [];
  /** Lookups that did not work, through no fault of how they were asked. */
  failed = 0;
  readonly showing: LouShowing;

  constructor(showing: LouShowing) {
    this.showing = showing;
  }

  /**
   * Keep a tool's result and return what the model reads: the same rows, each with its
   * reference. `of` is how many rows there are without the conditions, for a lookup
   * that found nothing.
   */
  record(tool: string, input: Input, result: unknown, of: number | null = null): unknown {
    if (this.lookups.length >= LOU_FACTS_LOOKUPS) {
      throw new LouToolRefusalError("That is as many lookups as one answer takes. Answer with what you have.");
    }
    const ref = `L${this.lookups.length + 1}`;
    const given = isRecord(result) ? result : {};
    const hits = Array.isArray(given.found) ? given.found : [];
    const rows = (Array.isArray(given.rows) ? given.rows : hits).filter((row) => isRecord(row));
    const counted = input.count === true && rows.length === 1 && typeof rows[0]?.count === "number" ? rows[0].count : null;
    if (counted !== null) {
      this.lookups.push({ ref, tool, input, kind: "count", rows: [], count: counted, more: false, of: null });
      return { lookup: ref, count: counted };
    }
    const more = given.more === true;
    const empty = rows.length === 0;
    this.lookups.push({ ref, tool, input, kind: "rows", rows, count: null, more, of: empty ? of : null });
    const handed: Record<string, unknown> = {
      lookup: ref,
      rows: rows.map((row, index) => ({ row: `${ref}.${index + 1}`, ...row })),
      more,
    };
    if (empty && narrowed(tool, input)) {
      const without = of === null ? "" : `There are ${of} rows here without your conditions. `;
      handed.note =
        `Nothing matched. ${without}That is not the same as there being none: look wider if your conditions may be too narrow. ` +
        `To tell the person, put [[none ${ref}]] in your answer, which says exactly what was looked for.`;
    }
    return handed;
  }

  get(ref: string): LouLookup | undefined {
    return this.lookups.find((lookup) => lookup.ref === ref);
  }

  lookedAt(): LouLookedAt[] {
    return this.lookups.map((lookup) => ({
      ref: lookup.ref,
      words: louLookupWords(lookup, this.showing),
      found: foundBy(lookup),
      more: lookup.more,
    }));
  }

  /** Every value that was read, for checking the model's own words against. */
  values(): unknown[] {
    const out: unknown[] = [];
    const walk = (value: unknown, depth: number): void => {
      if (depth > 6 || value === null || value === undefined) return;
      if (Array.isArray(value)) for (const one of value) walk(one, depth + 1);
      else if (isRecord(value)) for (const one of Object.values(value)) walk(one, depth + 1);
      else out.push(value);
    };
    for (const lookup of this.lookups) {
      walk(lookup.rows, 0);
      // How many it found is a fact of the lookup too.
      out.push(foundBy(lookup));
    }
    return out;
  }
}

/**
 * Wrap a tool so that what it returns is kept, and the model reads it with references.
 * `countAll` says how many rows there are without the conditions, for a lookup that
 * found nothing.
 */
export function louKept<C>(
  tool: LouTool<C>,
  ledger: LouLedger,
  countAll?: (input: Input, context: C) => Promise<number | null>,
): LouTool<C> {
  return {
    spec: tool.spec,
    async run(input, context) {
      let result: unknown;
      try {
        result = await tool.run(input, context);
      } catch (error) {
        if (!(error instanceof LouToolRefusalError)) ledger.failed += 1;
        throw error;
      }
      const rows = isRecord(result) && Array.isArray(result.rows) ? result.rows : null;
      let of: number | null = null;
      const nothing = rows !== null && rows.length === 0 && input.count !== true;
      if (countAll !== undefined && nothing && narrowed(tool.spec.name, input)) {
        // If that cannot be read, nothing is said of it.
        of = await countAll(input, context).catch(() => null);
      }
      return ledger.record(tool.spec.name, input, result, of);
    },
  };
}

export type LouRendered =
  | { readonly ok: true; readonly text: string; readonly used: readonly string[] }
  /** `problems` are words for the model, written here. They quote nothing from a record. */
  | { readonly ok: false; readonly problems: readonly string[] };

const REFERENCE = /\[\[([^\]\n]{1,200})\]\]/g;
const ROW_FIELD = /^(L\d{1,2})\.(\d{1,3})\.([a-z][a-z0-9_]{0,59})$/;
const ROWS_OF = /^rows (L\d{1,2})\s*:\s*([a-z0-9_, ]{1,200})$/;
const SUM_OF = /^sum (L\d{1,2})\s*:\s*([a-z][a-z0-9_]{0,59})$/;
const COUNT_OF = /^count (L\d{1,2})$/;
const NONE_OF = /^none (L\d{1,2})$/;

/** The columns a lookup's rows have, for telling the model which it may reference. Names of ours, never a record's words. */
function columnsOf(lookup: LouLookup | undefined): string {
  const names = Object.keys(lookup?.rows[0] ?? {}).filter((name) => /^[a-z][a-z0-9_]*$/.test(name) && !isId(name));
  return names.length === 0 ? "" : ` Its rows have: ${names.join(", ")}.`;
}

function noneWords(lookup: LouLookup, showing: LouShowing): string {
  const words = WORDS[showing.locale];
  const nothing = words.none(louLookupWords(lookup, showing));
  if (lookup.of === null) return nothing;
  return `${nothing} ${lookup.of === 0 ? words.noneAtAll : words.noneOf(lookup.of)}`;
}

/**
 * Fill the model's references in from the lookups. A reference to something that was not
 * looked up, or was not found, is a problem and nothing is shown.
 */
export function louRender(template: string, ledger: LouLedger): LouRendered {
  const { showing } = ledger;
  const words = WORDS[showing.locale];
  const problems: string[] = [];
  const used = new Set<string>();
  const problem = (told: string): string => {
    if (problems.length < 6) problems.push(told);
    return "";
  };
  const text = template.replaceAll(REFERENCE, (_whole, inside: string) => {
    const reference = inside.trim();
    const field = ROW_FIELD.exec(reference);
    if (field !== null) {
      const [, ref = "", index = "", column = ""] = field;
      const lookup = ledger.get(ref);
      const row = lookup?.rows[Number(index) - 1];
      if (row === undefined) return problem(`[[${reference}]] names a row that was not looked up.`);
      if (isId(column)) return problem(`[[${reference}]] is an id, which means nothing to a person. Show a name, a title or a time.`);
      if (!Object.hasOwn(row, column)) return problem(`[[${reference}]] names a column that ${ref} did not return.${columnsOf(lookup)}`);
      used.add(ref);
      return louShown(row[column], showing, column, row);
    }
    const list = ROWS_OF.exec(reference);
    if (list !== null) {
      const [, ref = "", named = ""] = list;
      const lookup = ledger.get(ref);
      if (lookup === undefined || lookup.kind !== "rows") return problem(`[[rows ${ref}: ...]] names a lookup that has no rows to list.`);
      if (lookup.rows.length === 0) return problem(`${ref} found nothing, so it has no rows to list. Use [[none ${ref}]].`);
      const columns = named
        .split(",")
        .map((column) => column.trim())
        .filter((column) => column.length > 0);
      const first = lookup.rows[0] ?? {};
      if (columns.length === 0 || columns.some((column) => !Object.hasOwn(first, column))) {
        return problem(`[[rows ${ref}: ...]] names a column that ${ref} did not return.${columnsOf(lookup)}`);
      }
      if (columns.some((column) => isId(column))) return problem(`[[rows ${ref}: ...]] lists an id, which means nothing to a person.`);
      used.add(ref);
      const lines = lookup.rows
        .slice(0, LOU_FACTS_ROWS_SHOWN)
        .map((row) => `- ${columns.map((column) => louShown(row[column], showing, column, row)).join(", ")}`);
      const left = lookup.rows.length - LOU_FACTS_ROWS_SHOWN;
      if (left > 0) lines.push(`- ${words.moreRows(left)}`);
      else if (lookup.more) lines.push(`- ${words.moreUnread}`);
      return `\n${lines.join("\n")}\n`;
    }
    const sum = SUM_OF.exec(reference);
    if (sum !== null) {
      const [, ref = "", column = ""] = sum;
      const lookup = ledger.get(ref);
      if (lookup === undefined || lookup.kind !== "rows" || lookup.rows.length === 0) {
        return problem(`[[sum ${ref}: ...]] names a lookup that has no rows to add up.`);
      }
      if (lookup.more) return problem(`${ref} did not read every row, so its sum would be short. Look it up so that all rows come back.`);
      let total = 0;
      for (const row of lookup.rows) {
        const value = row[column];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return problem(`[[sum ${ref}: ${column}]] names a column that is not a number in every row.`);
        }
        total += value;
      }
      used.add(ref);
      return louShown(total, showing, column, lookup.rows[0]);
    }
    const count = COUNT_OF.exec(reference);
    if (count !== null) {
      const lookup = ledger.get(count[1] ?? "");
      if (lookup === undefined) return problem(`[[${reference}]] names a lookup that was not made.`);
      used.add(lookup.ref);
      if (lookup.kind === "count") return String(lookup.count ?? 0);
      // Rows that were read can be counted only when all of them were read.
      return lookup.more ? words.moreThan(lookup.rows.length) : String(lookup.rows.length);
    }
    const none = NONE_OF.exec(reference);
    if (none !== null) {
      const lookup = ledger.get(none[1] ?? "");
      if (lookup === undefined) return problem(`[[${reference}]] names a lookup that was not made.`);
      if (foundBy(lookup) > 0) return problem(`${lookup.ref} found something, so [[none ${lookup.ref}]] would be wrong.`);
      used.add(lookup.ref);
      return noneWords(lookup, showing);
    }
    // The date and time now are the server's to say as well: typed, they would lend their digits to any count.
    if (reference === "now" && showing.now !== undefined) return louShown(showing.now, showing);
    return problem("A reference in double square brackets was not one of the six kinds.");
  });
  if (problems.length > 0) return { ok: false, problems };
  const tidy = text
    .replaceAll(/[ \t]+\n/g, "\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    // A value that ends in a full stop, such as "2:30 p.m.", at the end of the model's sentence.
    .replaceAll(/(?<!\.)\.\.(?!\.)/g, ".")
    .trim();
  return { ok: true, text: tidy, used: [...used] };
}

/** Words with a capital that are no fact about a workspace. Lower case here. */
const NOT_A_NAME = new Set(
  (
    "loonext lou trash inbox planner settings team tasks calls customers for you " +
    "monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april may june july august september october november december " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche " +
    "janvier février mars avril mai juin juillet août septembre octobre novembre décembre " +
    "i i'm i've i'll i'd ok english french français anglais sms"
  ).split(" "),
);

const NUMBER_WORDS: Readonly<Record<string, string>> = {
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  deux: "2",
  trois: "3",
  quatre: "4",
  cinq: "5",
  sept: "7",
  huit: "8",
  neuf: "9",
  dix: "10",
  onze: "11",
  douze: "12",
};

/** A phone number as people write one: digits with spaces, brackets and hyphens, on one line. */
const PHONE = /\+?\d[\d ()-]{6,}\d/g;
/** Any other number: digits, joined by one mark as in 2:30, 45.50, 1,200 and 2026-12-27. */
const NUMBER = /\d+(?:[.,:/-]\d+)*/g;
const POSSESSIVE = /['’]s$/;
/** When something was or will be, said in words. A record's time goes in by reference, so these are not typed either. */
const WHEN =
  /\b(?:today|tonight|yesterday|tomorrow|just now|this (?:morning|afternoon|evening|week|month)|last (?:night|week|month)|next (?:week|month)|aujourd['’]hui|hier|demain|ce (?:matin|soir)|cet après-midi|cette (?:semaine|nuit)|à l['’]instant)\b/giu;

function squeezed(text: string): string {
  return text.toLowerCase().replaceAll(/\s+/g, " ");
}

function digits(text: string): string {
  return text.replaceAll(/\D/g, "");
}

/** The numbers a piece of text holds: each one as written, and each run of digits within it. */
function numbersIn(text: string, into: Set<string>): void {
  for (const found of [...(text.match(PHONE) ?? []), ...(text.match(NUMBER) ?? [])]) into.add(digits(found));
  for (const run of text.match(/\d+/g) ?? []) into.add(run);
}

/**
 * What in the model's own words looks like a fact and is in nothing that was read.
 * `own` is the answer with every reference taken out. `known` is what else may be said:
 * what the person wrote, and the names and the date the server gave.
 *
 * A time or an id that was read supports nothing typed: a time is shown by reference, in
 * the workspace's zone, and an id is never shown.
 */
export function louUnsupported(own: string, ledger: LouLedger, known: readonly string[]): string[] {
  const texts: string[] = [...known];
  const numbers = new Set<string>();
  for (const value of ledger.values()) {
    if (typeof value === "number") numbers.add(digits(String(value)));
    if (typeof value !== "string" || TIME.test(value) || DAY.test(value) || UUID.test(value)) continue;
    texts.push(value);
  }
  for (const text of texts) numbersIn(text, numbers);
  const haystack = ` ${squeezed(texts.join(" \n "))} `;
  const has = (words: string): boolean => haystack.includes(squeezed(words).trim());
  const longNumbers = [...numbers].filter((number) => number.length >= 7);
  const wordsRead = new Set(haystack.match(/\p{L}+/gu));

  const out: string[] = [];
  const add = (kind: string): void => {
    if (!out.includes(kind) && out.length < 6) out.push(kind);
  };

  // A list's own numbering, "1." and "2." at the start of a line, is not a fact.
  const unnumbered = own.replaceAll(/(^|\n)[ \t]*\d{1,2}[.)](?=\s)/g, "$1");
  const phones = unnumbered.match(PHONE) ?? [];
  for (const found of [...phones, ...(unnumbered.replaceAll(PHONE, " ").match(NUMBER) ?? [])]) {
    const number = digits(found);
    // A phone number may be written without its country code.
    const supported = numbers.has(number) || (number.length >= 7 && longNumbers.some((long) => long.endsWith(number)));
    if (!supported) add("a number, a date or a time that is in no record you read");
  }
  for (const word of own.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const number = NUMBER_WORDS[word];
    // "Three" in a name that was read is the name's word, not a count.
    if (number !== undefined && !numbers.has(number) && !wordsRead.has(word)) add("a number written as a word that is in no record you read");
  }
  // With nothing looked up there is no record it could be about: a draft may say "sorry we were late today".
  for (const found of ledger.lookups.length > 0 ? (own.match(WHEN) ?? []) : []) {
    if (!has(found)) add("a day or a time said in words, such as today or this morning, that the person did not say");
  }
  for (const found of own.match(/"[^"\n]{3,300}"|“[^”\n]{3,300}”|«[^»\n]{3,300}»/g) ?? []) {
    if (!has(found.slice(1, -1))) add("words in quotes that are in no record you read (a draft you wrote yourself goes on its own lines, without quotation marks)");
  }
  // A word with a capital that does not open a sentence is a name, and so is a run of them.
  for (const match of own.matchAll(/\p{Lu}[\p{L}'’-]*(?:[ \t]+\p{Lu}[\p{L}'’-]*)*/gu)) {
    const opens = match.index === 0 || /(?:[.!?:\n]|^[-*•]|\n[-*•])\s*$/.test(own.slice(0, match.index));
    const all = match[0].split(/[ \t]+/);
    const name = (opens ? all.slice(1) : all).filter((word) => !NOT_A_NAME.has(word.toLowerCase().replace(POSSESSIVE, "")));
    if (name.length === 0) continue;
    const whole = name.join(" ").replace(POSSESSIVE, "");
    if (!has(whole) && !name.every((word) => has(word.replace(POSSESSIVE, "")))) add("a name that is in no record you read");
  }
  return out;
}

export type LouChecked =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Turn what the model wrote into what the person is shown, or say why it is not shown.
 * `known` is what the person wrote and what the server gave: things the model may repeat.
 */
export function louCheckAnswer(template: string, ledger: LouLedger, known: readonly string[]): LouChecked {
  const rendered = louRender(template, ledger);
  if (!rendered.ok) return rendered;
  const problems: string[] = [];
  const own = template.replaceAll(REFERENCE, " ");
  for (const kind of louUnsupported(own, ledger, known)) {
    problems.push(`Your own words hold ${kind}. Put a reference there instead, or leave it out.`);
  }
  // After a lookup that found nothing, "none" is the server's to say.
  const empty = ledger.lookups.filter((lookup) => foundBy(lookup) === 0);
  if (empty.length > 0 && rendered.used.length === 0) {
    const refs = empty.map((lookup) => lookup.ref).join(", ");
    problems.push(
      `A lookup found nothing (${refs}). Do not say in your own words that there is none: put [[none ${empty[0]?.ref}]] where you would say it, or show what another lookup found.`,
    );
  }
  if (problems.length > 0) return { ok: false, problems };
  if (ledger.failed === 0) return { ok: true, text: rendered.text };
  return { ok: true, text: `${rendered.text}\n\n${WORDS[ledger.showing.locale].failed}` };
}

/**
 * What was found, as it is, with no words of the model's: for when its answer could not
 * be shown. Null when nothing was looked up.
 */
export function louFoundText(ledger: LouLedger): string | null {
  const { showing } = ledger;
  const words = WORDS[showing.locale];
  const last = ledger.lookups.slice(-LOU_FOUND_LOOKUPS);
  if (last.length === 0) return null;
  const parts = last.map((lookup) => {
    const looked = louLookupWords(lookup, showing);
    if (foundBy(lookup) === 0) return noneWords(lookup, showing);
    if (lookup.kind === "count") return `${looked}: ${lookup.count ?? 0}`;
    const lines = lookup.rows.slice(0, LOU_FOUND_ROWS).map((row) => {
      const fields = Object.entries(row)
        .filter(([column, value]) => !isId(column) && value !== null && value !== "" && !(typeof value === "string" && UUID.test(value)))
        .map(([column, value]) => `${said(column)}: ${louShown(value, showing, column, row)}`);
      return `- ${fields.join(", ")}`;
    });
    const left = lookup.rows.length - LOU_FOUND_ROWS;
    if (left > 0) lines.push(`- ${words.moreRows(left)}`);
    else if (lookup.more) lines.push(`- ${words.moreUnread}`);
    return `${looked}:\n${lines.join("\n")}`;
  });
  const failed = ledger.failed > 0 ? [words.failed] : [];
  return [words.found, ...parts, ...failed].join("\n\n");
}
