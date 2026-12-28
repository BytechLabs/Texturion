/**
 * What Lou's records are called in front of a person, in English and in French (D267).
 *
 * The lookup tool knows a table, a link and a column by the database's name for it. A person
 * never reads that name: wherever the server writes what a value is, or what was looked for,
 * it writes the name from `lou-names.json`. The test beside this file fails when a table, a
 * link or a column Lou can read has no name in either language, so a new one cannot reach an
 * answer as `awaiting reply since`.
 *
 * The names are a written list and nothing here works one out. A value read through a link is
 * named with the link: "customer name" in English, "nom du client" in French, which is why a
 * link carries a third form for French.
 */

import names from "./lou-names.json";

export type LouNameLocale = "en" | "fr";

interface Names {
  /** Many of them: "tasks", "tâches". */
  readonly tables: Readonly<Record<string, readonly [string, string]>>;
  /** What a row leads to another by, and in French how something of that record is said: "du client". */
  readonly links: Readonly<Record<string, readonly [string, string, string]>>;
  readonly columns: Readonly<Record<string, readonly [string, string]>>;
  /** By table and column, what its rows are when the column holds something and when it does not, each in English then French. */
  readonly states: Readonly<Record<string, readonly [string, string, string, string]>>;
}

export const LOU_NAMES: Names = names as unknown as Names;

const AT: Readonly<Record<LouNameLocale, 0 | 1>> = { en: 0, fr: 1 };

function own<T>(of: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(of, key) ? of[key] : undefined;
}

/** The name the database gives, with its marks taken off: what is written when the list has nothing, so it is never empty. */
function spelled(name: string): string {
  return name
    .replace(/_(?:ids?|cents|e164)$/, "")
    .replaceAll("_", " ")
    .trim()
    .slice(0, 80);
}

/** A table's name, as many of them. */
export function louTableName(table: string, locale: LouNameLocale): string {
  return own(LOU_NAMES.tables, table)?.[AT[locale]] ?? spelled(table);
}

/** One step of a path: a column of the row, or a link it has. */
function stepName(step: string, locale: LouNameLocale): string {
  return (own(LOU_NAMES.columns, step) ?? own(LOU_NAMES.links, step))?.[AT[locale]] ?? spelled(step);
}

/**
 * A column's name. What a record a row leads to is called is named by the link alone:
 * `contact_id.name` is the customer and `assigned_user_id.display_name` who it is assigned
 * to. Any other value read through a link is named with it: "conversation status".
 */
export function louColumnName(column: string, locale: LouNameLocale): string {
  const steps = column.split(".").filter((step) => step !== "");
  const last = steps.pop() ?? "";
  if (steps.length === 0) return stepName(last, locale);
  const by = steps.at(-1) ?? "";
  // "User" alone says nothing of who a person is to the row, so their name is said in full: "crew member name".
  const person = (last === "display_name" || last === "name") && by !== "user_id";
  const tail = person ? [] : [stepName(last, locale)];
  const through = person ? steps.slice(0, -1) : steps;
  if (locale === "fr") {
    const head = person ? stepName(by, locale) : (tail[0] ?? "");
    return [head, ...through.toReversed().map((step) => own(LOU_NAMES.links, step)?.[2] ?? `de ${spelled(step)}`)].join(" ");
  }
  const led = [...through, ...(person ? [by] : [])].map((step) => stepName(step, locale)).join(" ");
  // A word the link already ends in is said once: the business number's number is the business number.
  return tail[0] === undefined || led === tail[0] || led.endsWith(` ${tail[0]}`) ? led : `${led} ${tail[0]}`;
}

/**
 * What a table's rows are called when a column of their own holds something, or holds
 * nothing, as words that follow the table's name: tasks with no time of finishing are tasks
 * "that are not finished". Null where the list has no such words, and the condition is then
 * said with the column's name.
 */
export function louStateName(table: string | null, column: string, holds: boolean, locale: LouNameLocale): string | null {
  if (table === null) return null;
  const state = own(LOU_NAMES.states, `${table}.${column}`);
  if (state === undefined) return null;
  return state[AT[locale] * 2 + (holds ? 0 : 1)] ?? null;
}
