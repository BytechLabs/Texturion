/**
 * Lou's `query` tool: look up rows of the workspace, for the person asking (D267).
 *
 * The model never writes SQL. It says which table, which columns and which conditions,
 * as data, and this file writes the one select: names are taken only from the list of
 * what Lou's role can read (`lou-readable.json`, generated from the database's own
 * grants), and every value travels as a value. The database then applies its own rules
 * a second time: one workspace, what this person may see, nothing in the Trash.
 *
 * So the worst a wrong or hostile request can do is ask for rows the person could have
 * opened in the app anyway.
 */
import type { LouTool } from "./lou-loop";
import { LouToolRefusalError } from "./lou-loop";
import { louName, LouReadError, louSql } from "./lou-reader";
import type { LouName, LouQuery, LouReader } from "./lou-reader";
import follows from "./lou-follows.json";
import readable from "./lou-readable.json";

/** Table, then column, then one word for what the column holds. */
export const LOU_READABLE: Readonly<Record<string, Readonly<Record<string, string>>>> = readable;

/**
 * Table, then a column that holds the id of one row elsewhere, then the `table.column` it
 * leads to. Generated with the list above from the database's own rules, so the model can
 * ask for a task with its customer's name and the database does the pairing. Two lists
 * matched up by a model is the one place a true value could land beside the wrong record.
 */
export const LOU_FOLLOWS: Readonly<Record<string, Readonly<Record<string, string>>>> = follows;
/** How many records away from its own table a column of a query may be. */
export const LOU_QUERY_FOLLOWS = 2;

/**
 * One fact the database keeps in two columns is one column to Lou. A task is due at a time
 * (`due_at`) or on a day with no time (`due_on`), never both, so a lookup that reads one of
 * them misses the tasks that use the other and would say "none" of something that is there.
 * The model is told of `due_at` alone, and every select, condition and order on it covers the day.
 */
const DAY_OF: Readonly<Record<string, Readonly<Record<string, string>>>> = { tasks: { due_at: "due_on" } };
/** Columns the model is not told of, with the one that stands for them. */
const STANDS_FOR: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  tasks: { due_on: "due_at", due_time_set: "due_at" },
};

/** Columns the server reads for its own rules. A model is not told of them and a lookup cannot name them: the app shows them to nobody. */
export const LOU_FOR_THE_SERVER: Readonly<Record<string, readonly string[]>> = {
  on_call_rota: ["written_twice"],
};

/** The most rows one query gives back. */
export const LOU_QUERY_ROWS = 50;
/**
 * What can happen to money after it came in, by the columns that say so: it went back, some of
 * it or all, or the customer's bank is asking about it. Read beside anything of such a record.
 */
export const LOU_SINCE_PAID: readonly string[] = ["amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome"];

/** How a dispute ended where the business kept the money: the one ending that leaves nothing to say of the payment. */
export const LOU_DISPUTE_WON = "won";
/** Rows given when the model does not say how many. */
export const LOU_QUERY_DEFAULT_ROWS = 20;
/** The most columns and the most conditions in one query. */
export const LOU_QUERY_COLUMNS = 12;
export const LOU_QUERY_CONDITIONS = 8;

/**
 * One line a table, in plain words, for Lou's instructions. A table Lou can read has to
 * be here (a test says so), so a new one cannot reach the model undescribed.
 */
export const LOU_TABLE_WORDS: Readonly<Record<string, string>> = {
  attachments: "files on a conversation, a task or a contact",
  calls: "phone calls",
  company_members: "the crew, each with their role",
  contact_addresses: "addresses of a contact",
  contact_phones: "a contact's extra numbers",
  contact_tags: "tags on a contact",
  contacts: "customers and other people the business texts or calls",
  conversation_events: "what happened in a conversation besides texts",
  conversation_summaries: "summaries of long conversations",
  conversations: "one thread of texts with a contact on one phone number",
  job_ratings: "a customer's rating of a done task",
  lead_sources: "where customers heard of the business",
  member_time_off: "days a crew member is off",
  message_attachments: "files in a text",
  messages: "texts in and out, and the crew's notes in a conversation",
  on_call_rota: "who is rung when on call; a later start covers an earlier one; no phone number means every number",
  opt_outs: "numbers that asked for no texts",
  payment_requests: "payment requests to customers",
  phone_numbers: "the business's phone numbers",
  profiles: "each crew member's name, by user id",
  quotes: "prices offered to customers",
  scheduled_messages: "texts set to go out later",
  tags: "the business's tags",
  task_assignees: "who is assigned to which task",
  task_comments: "the crew's comments on a task",
  task_events: "what changed on a task",
  task_schedule_blocks: "when a task is booked, and for whom",
  task_series: "how a task repeats",
  task_tags: "tags on a task",
  tasks: "work to do",
  templates: "texts the crew reuses",
};

const OPERATORS = ["=", "!=", "<", "<=", ">", ">=", "contains", "in", "empty"] as const;
type Operator = (typeof OPERATORS)[number];

/** What a record holds under a name of its own, and nothing it inherits. */
function own<T>(of: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return of !== undefined && Object.hasOwn(of, key) ? of[key] : undefined;
}

/** The columns of a table as the model is told them. */
function offered(table: string): string[] {
  return Object.keys(own(LOU_READABLE, table) ?? {}).filter(
    // The workspace is always the person's own, and the model has no use for it.
    (column) => column !== "company_id" && own(own(STANDS_FOR, table), column) === undefined && own(LOU_FOR_THE_SERVER, table)?.includes(column) !== true,
  );
}

/**
 * The tables and their columns as the model reads them in its instructions:
 * `tasks (work to do...): id id, title text, contact_id id of contacts, due_at time`.
 */
export function louSchemaText(): string {
  return Object.entries(LOU_READABLE)
    .map(([table, columns]) => {
      const list = offered(table)
        .map((column) => {
          if (own(own(DAY_OF, table), column) !== undefined) return `${column} time, or a day when no time is set`;
          const leads = own(own(LOU_FOLLOWS, table), column);
          return leads === undefined ? `${column} ${columns[column] ?? ""}` : `${column} id of ${leads.split(".")[0] ?? ""}`;
        })
        .join(", ");
      return `${table} (${LOU_TABLE_WORDS[table] ?? ""}): ${list}`;
    })
    .join("\n");
}

function refuse(words: string): never {
  throw new LouToolRefusalError(words);
}

/**
 * A lookup is run whole or not at all. A part of a request that this file does not read, or
 * reads as something else than was meant, would give the model rows it takes for the answer
 * to another question: a condition under a name of its own that narrows nothing, or "false"
 * in quotation marks read as yes. So whatever is not understood is refused, in words that say
 * what is.
 */
function only(given: object, allowed: readonly string[], words: string): void {
  if (Object.keys(given).some((key) => !allowed.includes(key))) refuse(words);
}

/** Yes or no, as a model writes them. Anything else is refused with `words`. */
function yesNo(value: unknown, words: string): boolean {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return refuse(words);
}

/** A list, or nothing when the request leaves it out. One thing that is not a list is refused. */
function listOf(value: unknown, words: string): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : refuse(words);
}

const QUERY_TAKES = "A query takes table, columns, where, order, limit, count and count_by, and nothing else. What it cannot read it does not run.";
const ONE_OF = "one of ";
const CONDITION_TAKES = "Each condition has a column, an op and a value, and nothing else.";
const NOTHING_THERE = new Set(["null", "none", "nil", "undefined", "empty"]);

function tableOf(table: unknown): string {
  if (typeof table !== "string" || own(LOU_READABLE, table) === undefined) {
    return refuse(`There is no such table. The tables are: ${Object.keys(LOU_READABLE).join(", ")}.`);
  }
  return table;
}

/**
 * A column's name as a model sometimes writes it in a list, with a stray bracket at
 * either end. What is left still has to be a name on the list.
 */
function tidy(column: unknown): unknown {
  // Written the way a condition names its column, {"column": "title"}, or as {"name": "title"}: one name and nothing else.
  const [inside] = typeof column === "object" && column !== null && !Array.isArray(column) && Object.keys(column).length === 1 ? Object.entries(column) : [];
  const name = inside !== undefined && (inside[0] === "column" || inside[0] === "name") ? inside[1] : column;
  return typeof name === "string" ? name.replaceAll(/^[\s[]+|[\s\]]+$/g, "") : name;
}

function known(table: string, column: unknown): string {
  if (typeof column !== "string") {
    return refuse(`A column is named by its name alone, in quotation marks, as in "${offered(table)[0] ?? "id"}". This table has: ${offered(table).join(", ")}.`);
  }
  if (own(own(LOU_READABLE, table), column) === undefined || own(LOU_FOR_THE_SERVER, table)?.includes(column) === true) {
    return refuse(`There is no such column. This table has: ${offered(table).join(", ")}.`);
  }
  return column;
}

/** One step from a row to the one row its column names. */
interface Link {
  readonly column: string;
  /** The table the column is in. */
  readonly holder: string;
  readonly table: string;
  readonly key: string;
}

/** A column as asked for: of the table itself, or of a record a row of it leads to. */
interface Path {
  readonly links: readonly Link[];
  /** The table the column is in, which is the last one led to. */
  readonly table: string;
  readonly column: string;
  readonly kind: string;
}

/**
 * `contact_id.name` is the name of the customer a row points at. Every step is a link the
 * database itself declares, taken from the generated list, and the last name is a column
 * Lou reads of the table arrived at. Anything else is refused before a query is written.
 */
function path(table: string, raw: unknown): Path {
  const steps: unknown[] = typeof raw === "string" ? raw.split(".") : [raw];
  const last = steps.pop();
  if (steps.length > LOU_QUERY_FOLLOWS) return refuse(`A column is followed at most ${LOU_QUERY_FOLLOWS} records away.`);
  const links: Link[] = [];
  let at = table;
  for (const step of steps) {
    const leads = typeof step === "string" ? own(own(LOU_FOLLOWS, at), step) : undefined;
    if (typeof step !== "string" || leads === undefined) {
      const can = Object.keys(own(LOU_FOLLOWS, at) ?? {});
      return refuse(`In ${at} no column of that name leads to another record. These do: ${can.length === 0 ? "none" : can.join(", ")}.`);
    }
    const [to = "", key = ""] = leads.split(".");
    links.push({ column: step, holder: at, table: to, key });
    at = to;
  }
  const column = known(at, last);
  return { links, table: at, column, kind: own(own(LOU_READABLE, at), column) ?? "" };
}

/** The name a row carries a column under: as it was asked for, with its steps. */
function keyOf({ links, column }: Path): string {
  return [...links.map((link) => link.column), column].join(".");
}

function scalar(value: unknown): string | number | boolean {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return refuse("A condition's value is one piece of text, one number or true or false.");
}

/** `%` and `_` mean themselves in what the model is looking for. */
function literalPattern(text: string): string {
  return `%${text.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;
}

/**
 * Whether a column is the customer of a record that is also in a conversation. A task made
 * from a text or a call keeps no customer of its own: its customer is its conversation's, and
 * the app shows it so. Read by its own link alone, such a task would be nobody's.
 */
function isCustomerOf(table: string, column: string): boolean {
  const leads = own(LOU_FOLLOWS, table);
  return column === "contact_id" && own(leads, "contact_id") === "contacts.id" && own(leads, "conversation_id") === "conversations.id";
}

/**
 * The customer such a row is for: its own, or else its conversation's. A row is read only when
 * its conversation is, so the conversation is never out of this person's reach. Without `from`
 * the row is the one of the select this is written in: conversations has no conversation_id of
 * its own, so the name means the row outside.
 */
function customerOfRow(from: LouName | null, as = "via"): LouQuery {
  const of = (column: string): LouQuery => (from === null ? louSql`${louName(column)}` : louSql`${from}.${louName(column)}`);
  const inner = louName(as);
  return louSql`coalesce(${of("contact_id")}, (select ${inner}.${louName("contact_id")} from ${louName("conversations")} as ${inner} where ${inner}.${louName("id")} = ${of("conversation_id")} limit 1))`;
}

/** A column of one table, read from the row `from` names. A time that may be a day alone comes back as either. */
function held(from: LouName, table: string, column: string): LouQuery {
  const day = own(own(DAY_OF, table), column);
  if (day === undefined) return louSql`${from}.${louName(column)}`;
  return louSql`coalesce(to_char(${from}.${louName(column)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ${from}.${louName(day)}::text)`;
}

/**
 * A column read through its links: one small select inside the other, each of one row.
 * Every table in it is read by Lou's role under the database's own rules, so a record
 * the person may not see comes back as nothing, exactly as if it were not there.
 */
function reading(from: LouName, { links, table, column, kind }: Path, depth = 1): LouQuery {
  const [link, ...rest] = links;
  if (link === undefined) return held(from, table, column);
  // The table inside goes by a name of its own, so that the row outside is still the one meant.
  const as = louName(`f${depth}`);
  const inner = reading(as, { links: rest, table, column, kind }, depth + 1);
  const leads = isCustomerOf(link.holder, link.column) ? customerOfRow(from, `v${depth}`) : louSql`${from}.${louName(link.column)}`;
  return louSql`(select ${inner} from ${louName(link.table)} as ${as} where ${as}.${louName(link.key)} = ${leads} limit 1)`;
}

const COMPARE: Readonly<Record<string, (left: LouQuery, right: LouQuery) => LouQuery>> = {
  "=": (left, right) => louSql`${left} = ${right}`,
  "!=": (left, right) => louSql`${left} is distinct from ${right}`,
  "<": (left, right) => louSql`${left} < ${right}`,
  "<=": (left, right) => louSql`${left} <= ${right}`,
  ">": (left, right) => louSql`${left} > ${right}`,
  ">=": (left, right) => louSql`${left} >= ${right}`,
};

const STANDS = "That is part of due_at here: use due_at, which holds the time, or the day when no time is set.";

const TIME_TAKES =
  "A time is written like 2027-03-15T09:00 and a day like 2027-03-15. With no offset it is read in the workspace's own time zone, and a day means that whole day.";
const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Midnight, or the last minute of a day, written in UTC. */
const UTC_DAY_EDGE = /[T ](?:00:00(?::00(?:\.0+)?)?|23:59(?::59(?:\.\d+)?)?)(?:Z|[+-]00:?00)$/i;
const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?$/;
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/** How far ahead of UTC a time zone's clocks are at one instant, in milliseconds. A zone nobody knows is UTC. */
function aheadAt(at: number, zone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at));
    const part = (type: string): number => Number(parts.find((one) => one.type === type)?.value ?? Number.NaN);
    const shown = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    return Number.isFinite(shown) ? shown - Math.floor(at / 1000) * 1000 : 0;
  } catch {
    return 0;
  }
}

/** The instant at which the clocks of a time zone show this day and time. */
function instantOf(clock: number, zone: string): number {
  const first = clock - aheadAt(clock, zone);
  return clock - aheadAt(first, zone);
}

/** The day an instant falls on in a time zone, as `2027-03-15`. */
function dayIn(at: number, zone: string): string {
  return new Date(at + aheadAt(at, zone)).toISOString().slice(0, 10);
}

/**
 * A time as the model wrote it, as the one thing it means: an instant, `2027-03-15T04:00:00.000Z`,
 * or a whole day, `2027-03-15`. A model writes "Monday" as a day or as midnight with no offset and
 * means the workspace's Monday, so a time with no offset is read in the workspace's time zone. Read
 * as UTC it would be the evening before, and a lookup would say "none" of a day that has tasks.
 */
function whenOf(value: unknown, zone: string): string {
  if (typeof value !== "string") return refuse(TIME_TAKES);
  const text = value.trim();
  const day = DAY_ONLY.exec(text);
  if (day !== null) {
    const at = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
    return new Date(at).toISOString().slice(0, 10) === text ? text : refuse(TIME_TAKES);
  }
  if (WITH_OFFSET.test(text)) {
    const at = new Date(text.replace(" ", "T")).getTime();
    if (!Number.isFinite(at)) return refuse(TIME_TAKES);
    // Midnight or the last minute in UTC is how a whole day gets written by habit. Here it is another hour, and the
    // day before or after for a task with no time, so it is not guessed at.
    if (UTC_DAY_EDGE.test(text) && aheadAt(at, zone) !== 0) {
      return refuse(`${text} is the edge of a day in UTC, which is another hour in this workspace. For a whole day write the day alone, as ${text.slice(0, 10)}. For a time write it with no offset.`);
    }
    return new Date(at).toISOString();
  }
  const local = LOCAL_TIME.exec(text);
  if (local === null) return refuse(TIME_TAKES);
  const [year, month, date, hour, minute, second] = local.slice(1).map((piece) => Number(piece ?? 0));
  const clock = Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, hour ?? 0, minute ?? 0, second ?? 0);
  // 2027-02-31 is no day, and 25:00 no time.
  if (!Number.isFinite(clock) || new Date(clock).toISOString().slice(0, 16) !== `${text.slice(0, 10)}T${text.slice(11, 16)}`) return refuse(TIME_TAKES);
  return new Date(instantOf(clock, zone)).toISOString();
}

/** Where a day begins in the workspace's time zone, and where the next one does. */
function dayBounds(day: string, zone: string): [string, string] {
  const start = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
  return [new Date(instantOf(start, zone)).toISOString(), new Date(instantOf(start + 86_400_000, zone)).toISOString()];
}

/** One condition as it is understood: where its column is, and its value as the one thing it means. */
interface Meant {
  readonly path: Path;
  readonly op: Operator;
  readonly value: unknown;
}

function meant(table: string, raw: unknown, zone: string): Meant {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse(CONDITION_TAKES);
  only(raw, ["column", "op", "value"], CONDITION_TAKES);
  const { column, op, value } = raw as { column?: unknown; op?: unknown; value?: unknown };
  const at = path(table, column);
  if (own(own(STANDS_FOR, at.table), at.column) !== undefined) return refuse(STANDS);
  if (typeof op !== "string" || !(OPERATORS as readonly string[]).includes(op)) {
    return refuse(`The ops are: ${OPERATORS.join(" ")}.`);
  }
  // "Is not" and "is empty" about a record a row leads to would also be true of a row that leads
  // nowhere, which is not what the words say. So they are asked of the table itself.
  if (at.links.length > 0 && (op === "!=" || op === "empty")) {
    return refuse("On a column of another record, use =, contains, in or a comparison. Ask != and empty of the table itself.");
  }
  const clock = at.kind === "time" || at.kind === "date" || own(own(DAY_OF, at.table), at.column) !== undefined;
  // A column that holds one of a few words is asked for by one of them, whole. Anything else could
  // never be true, and "nothing found" would then read as an answer.
  const choices = at.kind.startsWith(ONE_OF) ? at.kind.slice(ONE_OF.length).split("|") : undefined;
  const chosen = (given: unknown): void => {
    if (choices !== undefined && !choices.includes(String(given))) {
      refuse(`${at.column} holds one of: ${choices.join(", ")}. Ask for one of them with = or for several with in.`);
    }
  };
  if (op !== "empty" && value === undefined) {
    return refuse(`This condition has no value. A condition carries its own, as in {"column":"priority","op":"=","value":"urgent"}.`);
  }
  switch (op as Operator) {
    case "empty": {
      const nothing = value === undefined || yesNo(value, "empty takes true, for nothing there, or false, for something there.");
      return { path: at, op: "empty", value: nothing };
    }
    case "contains": {
      chosen(undefined);
      if (at.kind !== "text") return refuse("contains works on a text column.");
      if (typeof value !== "string" || value.length === 0) return refuse("contains takes some text.");
      return { path: at, op: "contains", value };
    }
    case "in": {
      if (clock) return refuse("Compare a time with =, <, <=, > or >=.");
      if (!Array.isArray(value) || value.length === 0 || value.length > LOU_QUERY_ROWS) {
        return refuse(`in takes a list of one to ${LOU_QUERY_ROWS} values.`);
      }
      for (const item of value) chosen(scalar(item));
      return { path: at, op: "in", value: value.map((item) => String(scalar(item))) };
    }
    default: {
      const given = scalar(value);
      if (typeof given === "string" && NOTHING_THERE.has(given.trim().toLowerCase()) && at.kind !== "text") {
        return refuse("To ask for rows with nothing there, use the op empty.");
      }
      chosen(given);
      if (!clock) return { path: at, op: op as Operator, value: given };
      const when = whenOf(given, zone);
      const whole = DAY_ONLY.test(when);
      // A column that holds days is compared by the day the time falls on here.
      if (at.kind === "date") return { path: at, op: op as Operator, value: whole ? when : dayIn(new Date(when).getTime(), zone) };
      if (whole && op === "!=") return refuse("To leave a whole day out, ask for what is before it and for what is after it.");
      return { path: at, op: op as Operator, value: when };
    }
  }
}

/** A day, some days on. */
function daysOn(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Two conditions on one column that no value could meet together, such as after the whole of
 * Monday and before Tuesday, are a slip in how a stretch was written. Run, they would find
 * nothing, and "nothing found" would read as an answer to what was meant. So they are sent back.
 */
function roomLeft(asked: readonly Meant[], zone: string): void {
  for (const low of asked) {
    if (low.op !== ">" && low.op !== ">=") continue;
    for (const high of asked) {
      if ((high.op !== "<" && high.op !== "<=") || keyOf(high.path) !== keyOf(low.path)) continue;
      const column = keyOf(low.path);
      const strict = low.op === ">" || high.op === "<";
      const [from, to] = [low.value, high.value];
      if (typeof from === "number" && typeof to === "number") {
        if (from > to || (from === to && strict)) refuse(`The conditions on ${column} leave no room: no number is ${low.op} ${from} and ${high.op} ${to}.`);
        continue;
      }
      const clock = low.path.kind === "time" || low.path.kind === "date" || own(own(DAY_OF, low.path.table), low.path.column) !== undefined;
      if (!clock || typeof from !== "string" || typeof to !== "string") continue;
      // The first day a value could fall on, and the last. A day written alone is the whole day.
      const first = DAY_ONLY.test(from) ? daysOn(from, low.op === ">" ? 1 : 0) : dayIn(Date.parse(from), zone);
      const last = DAY_ONLY.test(to) ? daysOn(to, high.op === "<" ? -1 : 0) : dayIn(Date.parse(to), zone);
      const times = !DAY_ONLY.test(from) && !DAY_ONLY.test(to);
      const crossed = times && (Date.parse(from) > Date.parse(to) || (Date.parse(from) === Date.parse(to) && strict));
      if (first > last || crossed) {
        const day = DAY_ONLY.test(from) ? from : first;
        refuse(
          `The conditions on ${column} leave no room: nothing is ${low.op} ${from} and ${high.op} ${to}. A day written alone means the whole day. ` +
            `For one day, use = with the day alone, as in {"column":"${column}","op":"=","value":"${day}"}. For several days, use >= the first and <= the last.`,
        );
      }
    }
  }
}

function condition(table: string, raw: unknown, zone: string): LouQuery {
  const { path: at, op, value } = meant(table, raw, zone);
  const col = isCustomerOf(at.table, at.column) ? customerOfRow(null) : louSql`${louName(at.column)}`;
  const dayColumn = own(own(DAY_OF, at.table), at.column);
  const day = dayColumn === undefined ? null : louName(dayColumn);
  let test: LouQuery;
  if (op === "empty") {
    if (day === null) test = value === true ? louSql`${col} is null` : louSql`${col} is not null`;
    else test = value === true ? louSql`(${col} is null and ${day} is null)` : louSql`(${col} is not null or ${day} is not null)`;
  } else if (op === "contains") {
    test = louSql`${col} ilike ${literalPattern(String(value))}`;
  } else if (op === "in") {
    test = louSql`${col} = any(${value})`;
  } else {
    const compare = COMPARE[op];
    if (compare === undefined) return refuse(`The ops are: ${OPERATORS.join(" ")}.`);
    const whole = typeof value === "string" && DAY_ONLY.test(value);
    if (at.kind === "date") {
      test = compare(louSql`${col}`, louSql`${value}::date`);
    } else if ((at.kind === "time" || day !== null) && whole) {
      // A whole day of a column that holds times: from where the day begins here to where the next one does.
      const [start, next] = dayBounds(value, zone);
      if (op === "=") test = louSql`(${col} >= ${start} and ${col} < ${next})`;
      else if (op === ">=") test = louSql`${col} >= ${start}`;
      else if (op === "<") test = louSql`${col} < ${start}`;
      else if (op === "<=") test = louSql`${col} < ${next}`;
      else test = louSql`${col} >= ${next}`;
      if (day !== null) test = louSql`(${test} or ${compare(louSql`${day}`, louSql`${value}::date`)})`;
    } else if (day === null) {
      test = compare(louSql`${col}`, louSql`${value}`);
    } else {
      // A task due on a day with no time is due by the end of that day. Which day the time falls on here is worked
      // out on the server, once, by the same clock that reads and shows every other time: the database's own list of
      // time zones can be older, and would start a day an hour apart.
      const timed = compare(louSql`${col}`, louSql`${value}`);
      const instant = new Date(String(value)).getTime();
      const on = dayIn(instant, zone);
      // "Up to 23:59" is the way a day through its end is written, so a time in the day's last minute takes that day
      // in, and "after 23:59" leaves it out. Any earlier time stands before the end of its day.
      const through = Date.parse(dayBounds(on, zone)[1]) - instant <= 60_000;
      const before = through ? louSql`${day} <= ${on}::date` : louSql`${day} < ${on}::date`;
      const after = through ? louSql`${day} > ${on}::date` : louSql`${day} >= ${on}::date`;
      if (op === "<" || op === "<=") test = louSql`(${timed} or ${before})`;
      else if (op === ">" || op === ">=") test = louSql`(${timed} or ${after})`;
      // No day is one instant, and every day is another than it.
      else test = timed;
    }
  }
  // From the innermost record outwards: rows whose link is among the records that pass.
  for (const link of at.links.toReversed()) {
    const leads = isCustomerOf(link.holder, link.column) ? customerOfRow(null) : louSql`${louName(link.column)}`;
    test = louSql`${leads} in (select ${louName(link.key)} from ${louName(link.table)} where ${test})`;
  }
  return test;
}

/**
 * A request as it is understood, in one plain form: yes and no as true and false, a time as
 * the instant or the whole day it means, every column by its full name. What is run and what
 * is kept as "what was looked for" are both made from this, so the words shown to a person
 * can never describe another lookup than the one that ran. Anything not understood is refused.
 */
export function louQueryUnderstood(given: Record<string, unknown>, zone = "UTC"): Record<string, unknown> {
  only(given, ["table", "columns", "where", "order", "limit", "count", "count_by"], QUERY_TAKES);
  const table = tableOf(given.table);
  const out: Record<string, unknown> = { table };
  const conditions = listOf(given.where, "where is a list of conditions.");
  if (conditions.length > LOU_QUERY_CONDITIONS) return refuse(`A query takes at most ${LOU_QUERY_CONDITIONS} conditions.`);

  if (given.count_by !== undefined && given.count_by !== null) {
    const by = path(table, given.count_by);
    if (own(own(STANDS_FOR, by.table), by.column) !== undefined) return refuse(STANDS);
    out.count_by = keyOf(by);
  } else if (given.count !== undefined && given.count !== null && yesNo(given.count, "count is true or false.")) {
    out.count = true;
  } else {
    const asked = Array.isArray(given.columns) ? given.columns : [];
    if (asked.length === 0 || asked.length > LOU_QUERY_COLUMNS) {
      return refuse(`Name one to ${LOU_QUERY_COLUMNS} columns. This table has: ${offered(table).join(", ")}.`);
    }
    const names = asked.map((column) => {
      const one = path(table, tidy(column));
      // A column that is part of another is read as that one.
      const stands = own(own(STANDS_FOR, one.table), one.column);
      return keyOf(stands === undefined ? one : { ...one, column: stands });
    });
    out.columns = [...new Set(names)];
  }

  if (conditions.length > 0) {
    const asked = conditions.map((raw) => meant(table, raw, zone));
    roomLeft(asked, zone);
    out.where = asked.map(({ path: at, op, value }) => ({ column: keyOf(at), op, value }));
  }

  const orders = listOf(given.order, "order is a list of columns to order by.");
  if (orders.length > 3) return refuse("Order by at most 3 columns.");
  if (orders.length > 0 && out.columns !== undefined) {
    out.order = orders.map((raw) => {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse("Each order has a column, and descending when it is.");
      only(raw, ["column", "descending"], "Each order has a column, and descending when it is, and nothing else.");
      const { column, descending } = raw as { column?: unknown; descending?: unknown };
      if (typeof column === "string" && column.includes(".")) return refuse("Order by a column of the table itself.");
      const name = known(table, column);
      if (own(own(STANDS_FOR, table), name) !== undefined) return refuse(STANDS);
      return { column: name, descending: descending !== undefined && descending !== null && yesNo(descending, "descending is true or false.") };
    });
  }

  if (out.columns !== undefined) {
    const limit = typeof given.limit === "string" && /^\d{1,4}$/.test(given.limit) ? Number(given.limit) : given.limit;
    // Anything else is the usual number of rows: the answer says when there are more, so nothing is taken for all of them.
    const rows = typeof limit === "number" && Number.isInteger(limit) ? limit : LOU_QUERY_DEFAULT_ROWS;
    out.limit = Math.min(Math.max(rows, 1), LOU_QUERY_ROWS);
  }
  return out;
}

function joined(pieces: readonly LouQuery[], between: LouQuery): LouQuery {
  let all = pieces[0] ?? louSql``;
  for (const piece of pieces.slice(1)) all = louSql`${all}${between}${piece}`;
  return all;
}

/**
 * The name a row's own id comes back under when the server keeps it. No column is called this,
 * and no row handed on holds it: by it the server tells that two lookups found the same record.
 */
export const LOU_QUERY_OWN_ID = "lou_own_id";

/** The column that is a row's own id, for the tables whose rows have one. */
export function louOwnIdColumn(table: string): string | null {
  if (own(own(LOU_READABLE, table), "id") !== undefined) return "id";
  return table === "profiles" ? "user_id" : null;
}

/** What {@link louQuerySql} gives: the select, how many rows were asked for, and the names of the columns read through a link. */
export interface LouSelect {
  readonly query: LouQuery;
  readonly limit: number | null;
  /** The name each such column comes back under, and the name its row should carry. */
  readonly names: Readonly<Record<string, string>>;
  /** Columns nobody asked for that say what happened to money since it came in, by the name their rows carry. */
  readonly since: readonly string[];
  /** The currency read only for an amount among them. */
  readonly sinceIn: readonly string[];
}

/**
 * The select for one request, or a refusal in words the model can act on. `zone` is the
 * workspace's time zone. With `kept`, each row is read with its own id beside what was asked.
 */
export function louQuerySql(given: Record<string, unknown>, zone = "UTC", kept = false): LouSelect {
  const input = louQueryUnderstood(given, zone);
  const table = String(input.table);
  const from = louName(table);

  const conditions = Array.isArray(input.where) ? input.where : [];
  const where =
    conditions.length === 0
      ? louSql``
      : louSql` where ${joined(
          conditions.map((raw) => condition(table, raw, zone)),
          louSql` and `,
        )}`;

  if (typeof input.count_by === "string") {
    const by = path(table, input.count_by);
    // A column of the table itself is counted by as it is. One that is led to, or that is a time or a day, is read first.
    const plain = by.links.length === 0 && own(own(DAY_OF, by.table), by.column) === undefined;
    const itself = isCustomerOf(table, by.column) ? customerOfRow(from) : louSql`${louName(by.column)}`;
    const value = plain ? itself : reading(from, by);
    return {
      // One more than is returned, so that values past the last one are said to be there.
      query: louSql`select ${value} as value, count(*)::int as count from ${from}${where} group by ${value} order by count(*) desc limit ${LOU_QUERY_ROWS + 1}`,
      limit: LOU_QUERY_ROWS,
      names: {},
      since: [],
      sinceIn: [],
    };
  }
  if (input.count === true) {
    return { query: louSql`select count(*)::int as count from ${from}${where}`, limit: null, names: {}, since: [], sinceIn: [] };
  }

  const wanted = new Map<string, Path>();
  const sinceOf = new Map<string, Path>();
  for (const column of Array.isArray(input.columns) ? input.columns : []) {
    const read = path(table, column);
    wanted.set(keyOf(read), read);
    // An amount is never read without its currency, so that none has to be guessed when it is shown.
    if (read.column.endsWith("_cents") && own(own(LOU_READABLE, read.table), "currency") !== undefined) {
      const currency = { ...read, column: "currency", kind: "text" };
      if (!wanted.has(keyOf(currency))) wanted.set(keyOf(currency), currency);
    }
    // Nor without how its record stands, where the table says: an amount asked for is not an amount that came in.
    if (read.column.endsWith("_cents") && own(own(LOU_READABLE, read.table), "status") !== undefined) {
      const status = { ...read, column: "status", kind: own(own(LOU_READABLE, read.table), "status") ?? "text" };
      if (!wanted.has(keyOf(status))) wanted.set(keyOf(status), status);
    }
    // Nor anything of a record that money came in for without what happened to that money since: "paid" beside a
    // payment that was refunded, or that the customer's bank is asking about, would read as money kept. That goes
    // for the record looked up and for each one on the way to the column, not only the one the column is in:
    // "who has paid" is asked for as a customer's name, and a name is the customer's, not the payment's.
    for (let upTo = 0; upTo <= read.links.length; upTo += 1) {
      const links = read.links.slice(0, upTo);
      const holder = links.at(-1)?.table ?? table;
      for (const what of LOU_SINCE_PAID) {
        const kind = own(own(LOU_READABLE, holder), what);
        if (kind === undefined) continue;
        const after = { links, table: holder, column: what, kind };
        sinceOf.set(keyOf(after), after);
      }
    }
    // Nor a customer's name without the link it was reached by, and the customer's number. An empty name alone
    // would not say which it is: no customer, a customer saved with no name, or one this person cannot read.
    const [last] = read.links.slice(-1);
    if (last !== undefined && read.table === "contacts" && read.column === "name") {
      const holder = read.links.at(-2)?.table ?? table;
      const link = { links: read.links.slice(0, -1), table: holder, column: last.column, kind: "id" };
      if (own(own(LOU_READABLE, holder), last.column) !== undefined && !wanted.has(keyOf(link))) wanted.set(keyOf(link), link);
      const number = { ...read, column: "phone_e164", kind: "text" };
      if (!wanted.has(keyOf(number))) wanted.set(keyOf(number), number);
    }
    // Nor a text without who wrote it: the customer, or the crew. Shown beside a customer's name, the crew's reply would read as the customer's.
    if (read.table === "messages" && read.column === "body") {
      const direction = { ...read, column: "direction", kind: own(own(LOU_READABLE, "messages"), "direction") ?? "text" };
      if (!wanted.has(keyOf(direction))) wanted.set(keyOf(direction), direction);
    }
  }
  // One that was asked for itself is the asker's, and stays whatever it holds.
  const since: string[] = [];
  const sinceIn: string[] = [];
  for (const [key, after] of sinceOf) {
    if (wanted.has(key)) continue;
    wanted.set(key, after);
    since.push(key);
    // An amount that went back is shown as money, so its currency is read with it.
    const currency = { ...after, column: "currency", kind: "text" };
    if (!after.column.endsWith("_cents") || own(own(LOU_READABLE, after.table), "currency") === undefined || wanted.has(keyOf(currency))) continue;
    wanted.set(keyOf(currency), currency);
    sinceIn.push(keyOf(currency));
  }
  // A task read in the order of a time is read with whether it is done: one finished early is not the next one.
  const [ordered] = Array.isArray(input.order) ? (input.order as { column: string }[]) : [];
  const byTime = ordered !== undefined && ["time", "date"].includes(path(table, ordered.column).kind);
  if (table === "tasks" && byTime && !wanted.has("done_at")) wanted.set("done_at", path(table, "done_at"));
  const names: Record<string, string> = {};
  const asked = joined(
    [...wanted.entries()].map(([key, one], index) => {
      if (one.links.length > 0) {
        const as = `followed_${index + 1}`;
        names[as] = key;
        return louSql`${reading(from, one)} as ${louName(as)}`;
      }
      if (own(own(DAY_OF, table), one.column) !== undefined) return louSql`${held(from, table, one.column)} as ${louName(one.column)}`;
      if (isCustomerOf(table, one.column)) return louSql`${customerOfRow(from)} as ${louName(one.column)}`;
      return louSql`${louName(one.column)}`;
    }),
    louSql`, `,
  );
  const key = kept ? louOwnIdColumn(table) : null;
  const select = key === null ? asked : louSql`${asked}, ${louName(key)} as ${louName(LOU_QUERY_OWN_ID)}`;

  const orders = Array.isArray(input.order) ? input.order : [];
  const order =
    orders.length === 0
      ? louSql``
      : louSql` order by ${joined(
          orders.map((raw) => {
            const { column, descending } = raw as { column: string; descending: boolean };
            const dayColumn = own(own(DAY_OF, table), column);
            const by =
              dayColumn === undefined
                ? louSql`${louName(column)}`
                : louSql`coalesce(${louName(column)}, ${louName(dayColumn)}::timestamp at time zone ${zone})`;
            return descending ? louSql`${by} desc nulls last` : louSql`${by} asc nulls last`;
          }),
          louSql`, `,
        )}`;

  const limit = typeof input.limit === "number" ? input.limit : LOU_QUERY_DEFAULT_ROWS;
  // One more than asked, to say whether there are more without counting them all.
  return { query: louSql`select ${select} from ${from}${where}${order} limit ${limit + 1}`, limit, names, since, sinceIn };
}

const value = { description: "Text, a number, true or false. For in: a list of them." };

/** What the query tool is handed for one request. */
export interface LouQueryContext {
  readonly reader: LouReader;
  /** The workspace's time zone, for a day that has no time. */
  readonly timezone?: string;
}

export const louQueryTool: LouTool<LouQueryContext> = {
  spec: {
    name: "query",
    description:
      "Look up rows in one table of this workspace. You see only what the person you work for may see. " +
      "Always name the columns you want. To count, set count or count_by and leave columns out. " +
      "A time is written like 2027-03-15T09:00 and is read in the workspace's own time zone unless it carries an offset. " +
      "A day alone, 2027-03-15, means that whole day: = finds what falls on it, < what is before it, <= what is on or before it. " +
      "A column that is the id of another table is followed with a dot: contact_id.name is the name of the customer a row " +
      "belongs to, conversation_id.contact_id.name the name of the customer a text is from. It works in columns, where and count_by.",
    parameters: {
      type: "object",
      properties: {
        table: { type: "string", enum: Object.keys(LOU_READABLE) },
        columns: {
          type: "array",
          description: `The columns to return, at most ${LOU_QUERY_COLUMNS}, each a column of the table or one followed with a dot. Needed unless you count.`,
          items: { type: "string" },
        },
        where: {
          type: "array",
          description: "Conditions, all of which must hold.",
          items: {
            type: "object",
            properties: {
              column: { type: "string" },
              op: { type: "string", enum: [...OPERATORS] },
              value,
            },
            required: ["column", "op"],
          },
        },
        order: {
          type: "array",
          items: {
            type: "object",
            properties: { column: { type: "string" }, descending: { type: "boolean" } },
            required: ["column"],
          },
        },
        limit: { type: "integer", description: `Rows to return, at most ${LOU_QUERY_ROWS}.` },
        count: { type: "boolean", description: "Return how many rows match, and no rows." },
        count_by: { type: "string", description: "Return how many rows match for each value of this column." },
      },
      required: ["table"],
    },
  },
  understood(input, { timezone }) {
    return louQueryUnderstood(input, timezone);
  },
  async run(input, { reader, timezone }) {
    const { query, limit, names, since, sinceIn } = louQuerySql(input, timezone, true);
    let rows;
    try {
      rows = await reader.read(query);
    } catch (error) {
      if (error instanceof LouReadError && error.code === "57014") {
        return refuse("That took too long. Ask for less: fewer rows, or a narrower condition.");
      }
      // 22: a value that does not fit its column, such as a word where a time belongs.
      if (error instanceof LouReadError && (error.code.startsWith("22") || error.code === "42883")) {
        return refuse("A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000, and a time like 2027-03-15T09:00.");
      }
      throw error;
    }
    if (limit === null) return { rows };
    const read = rows.slice(0, limit);
    // A column read through a link goes back under the name it was asked by. The row's own id stays here, beside the rows.
    const whole = read.map((row) =>
      Object.fromEntries(
        Object.entries(row)
          .filter(([name]) => name !== LOU_QUERY_OWN_ID)
          .map(([name, cell]) => [own(names, name) ?? name, cell]),
      ),
    );
    // What happened to money since it came in is handed on only where a row read holds it: nothing, for nearly every record.
    const empty = new Set(since.filter((name) => whole.every((row) => (row[name] ?? null) === null)));
    if (since.every((name) => !name.endsWith("_cents") || empty.has(name))) for (const name of sinceIn) empty.add(name);
    const named = empty.size === 0 ? whole : whole.map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => !empty.has(name))));
    const more = rows.length > limit;
    // Rows of a table that has no id of its own, and the values of a count by a column, are told by none.
    if (!read.some((row) => Object.hasOwn(row, LOU_QUERY_OWN_ID))) return { rows: named, more };
    return { rows: named, more, ids: read.map((row) => (typeof row[LOU_QUERY_OWN_ID] === "string" ? row[LOU_QUERY_OWN_ID] : null)) };
  },
};
