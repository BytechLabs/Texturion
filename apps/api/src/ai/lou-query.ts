/**
 * Lou's `query` tool: look up rows of the workspace, for the person asking (D264).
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

/** The most rows one query gives back. */
export const LOU_QUERY_ROWS = 50;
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
  calls: "phone calls, with who called, the outcome and when",
  company_members: "the crew: one row for each person, with their role",
  contact_addresses: "the addresses of a contact",
  contact_phones: "the extra phone numbers of a contact",
  contact_tags: "which tags are on which contact",
  contacts: "customers and other people the business texts or calls",
  conversation_events: "what happened in a conversation besides texts: assigned, closed, tagged",
  conversation_summaries: "short summaries of long conversations",
  conversations: "one thread of texts with a contact on one phone number",
  job_ratings: "the rating a customer gave after a task was done",
  lead_sources: "where customers say they heard of the business",
  member_time_off: "days a crew member is off",
  message_attachments: "pictures and files sent or received in a text",
  messages: "texts in and out, and the crew's own notes in a conversation",
  opt_outs: "phone numbers that asked not to be texted",
  payment_requests: "payment requests sent to customers, and whether they were paid",
  phone_numbers: "the business's own phone numbers",
  profiles: "the name of each person on the crew, by their user id",
  quotes: "quotes sent to customers, and whether they were accepted",
  scheduled_messages: "texts set to go out later",
  tags: "the tags the business uses",
  task_assignees: "who is assigned to which task",
  task_comments: "comments the crew wrote on a task",
  task_events: "the history of a task: what changed and who changed it",
  task_schedule_blocks: "when a task is booked on the planner, and for whom",
  task_series: "the rule of a task that repeats",
  task_tags: "which tags are on which task",
  tasks: "tasks: work to do, with its due time, its address and whether it is done",
  templates: "saved texts the crew reuses",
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
    (column) => column !== "company_id" && own(own(STANDS_FOR, table), column) === undefined,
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
  // Written the way a condition names its column: {"column": "title"}.
  const name =
    typeof column === "object" && column !== null && Object.keys(column).length === 1 && "column" in column ? column.column : column;
  return typeof name === "string" ? name.replaceAll(/^[\s[]+|[\s\]]+$/g, "") : name;
}

function known(table: string, column: unknown): string {
  if (typeof column !== "string" || own(own(LOU_READABLE, table), column) === undefined) {
    return refuse(`There is no such column. This table has: ${offered(table).join(", ")}.`);
  }
  return column;
}

/** One step from a row to the one row its column names. */
interface Link {
  readonly column: string;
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
    links.push({ column: step, table: to, key });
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
  return louSql`(select ${inner} from ${louName(link.table)} as ${as} where ${as}.${louName(link.key)} = ${from}.${louName(link.column)} limit 1)`;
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

function condition(table: string, raw: unknown, zone: string): LouQuery {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse(CONDITION_TAKES);
  only(raw, ["column", "op", "value"], CONDITION_TAKES);
  const { column, op, value } = raw as { column?: unknown; op?: unknown; value?: unknown };
  const { links, table: at, column: name, kind } = path(table, column);
  if (own(own(STANDS_FOR, at), name) !== undefined) return refuse(STANDS);
  if (typeof op !== "string" || !(OPERATORS as readonly string[]).includes(op)) {
    return refuse(`The ops are: ${OPERATORS.join(" ")}.`);
  }
  // "Is not" and "is empty" about a record a row leads to would also be true of a row that leads
  // nowhere, which is not what the words say. So they are asked of the table itself.
  if (links.length > 0 && (op === "!=" || op === "empty")) {
    return refuse("On a column of another record, use =, contains, in or a comparison. Ask != and empty of the table itself.");
  }
  const col = louName(name);
  const dayColumn = own(own(DAY_OF, at), name);
  const day = dayColumn === undefined ? null : louName(dayColumn);
  let test: LouQuery;
  switch (op as Operator) {
    case "empty": {
      const nothing = value === undefined || yesNo(value, "empty takes true, for nothing there, or false, for something there.");
      if (day === null) test = nothing ? louSql`${col} is null` : louSql`${col} is not null`;
      else test = nothing ? louSql`(${col} is null and ${day} is null)` : louSql`(${col} is not null or ${day} is not null)`;
      break;
    }
    case "contains": {
      if (kind !== "text") return refuse("contains works on a text column.");
      if (typeof value !== "string" || value.length === 0) return refuse("contains takes some text.");
      test = louSql`${col} ilike ${literalPattern(value)}`;
      break;
    }
    case "in": {
      if (day !== null) return refuse("Compare a time with =, <, <=, > or >=.");
      if (!Array.isArray(value) || value.length === 0 || value.length > LOU_QUERY_ROWS) {
        return refuse(`in takes a list of one to ${LOU_QUERY_ROWS} values.`);
      }
      test = louSql`${col} = any(${value.map((item) => String(scalar(item)))})`;
      break;
    }
    default: {
      const compare = COMPARE[op];
      if (compare === undefined) return refuse(`The ops are: ${OPERATORS.join(" ")}.`);
      const given = scalar(value);
      if (typeof given === "string" && NOTHING_THERE.has(given.trim().toLowerCase()) && kind !== "text") {
        return refuse("To ask for rows with nothing there, use the op empty.");
      }
      if (day === null) {
        test = compare(louSql`${col}`, louSql`${given}`);
      } else {
        // A task due on a day with no time is compared by its day, in the workspace's own time zone.
        const timed = compare(louSql`${col}`, louSql`${given}`);
        const dated = compare(louSql`${day}`, louSql`(${given}::timestamptz at time zone ${zone})::date`);
        test = op === "!=" ? louSql`(${timed} and ${dated})` : louSql`(${timed} or ${dated})`;
      }
    }
  }
  // From the innermost record outwards: rows whose link is among the records that pass.
  for (const link of links.toReversed()) {
    test = louSql`${louName(link.column)} in (select ${louName(link.key)} from ${louName(link.table)} where ${test})`;
  }
  return test;
}

function joined(pieces: readonly LouQuery[], between: LouQuery): LouQuery {
  let all = pieces[0] ?? louSql``;
  for (const piece of pieces.slice(1)) all = louSql`${all}${between}${piece}`;
  return all;
}

/** What {@link louQuerySql} gives: the select, how many rows were asked for, and the names of the columns read through a link. */
export interface LouSelect {
  readonly query: LouQuery;
  readonly limit: number | null;
  /** The name each such column comes back under, and the name its row should carry. */
  readonly names: Readonly<Record<string, string>>;
}

/** The select for one request, or a refusal in words the model can act on. `zone` is the workspace's time zone. */
export function louQuerySql(input: Record<string, unknown>, zone = "UTC"): LouSelect {
  only(input, ["table", "columns", "where", "order", "limit", "count", "count_by"], QUERY_TAKES);
  const table = tableOf(input.table);
  const from = louName(table);

  const conditions = listOf(input.where, "where is a list of conditions.");
  if (conditions.length > LOU_QUERY_CONDITIONS) {
    return refuse(`A query takes at most ${LOU_QUERY_CONDITIONS} conditions.`);
  }
  const where =
    conditions.length === 0
      ? louSql``
      : louSql` where ${joined(
          conditions.map((raw) => condition(table, raw, zone)),
          louSql` and `,
        )}`;

  if (input.count_by !== undefined) {
    const by = path(table, input.count_by);
    if (own(own(STANDS_FOR, by.table), by.column) !== undefined) return refuse(STANDS);
    const value = by.links.length === 0 ? louSql`${louName(by.column)}` : reading(from, by);
    return {
      // One more than is returned, so that values past the last one are said to be there.
      query: louSql`select ${value} as value, count(*)::int as count from ${from}${where} group by ${value} order by count(*) desc limit ${LOU_QUERY_ROWS + 1}`,
      limit: LOU_QUERY_ROWS,
      names: {},
    };
  }
  if (input.count !== undefined && yesNo(input.count, "count is true or false.")) {
    return { query: louSql`select count(*)::int as count from ${from}${where}`, limit: null, names: {} };
  }

  const asked = Array.isArray(input.columns) ? input.columns : [];
  // One name alone is one column. Anything else that is not a list is no columns, and refused below.
  if (asked.length === 0 || asked.length > LOU_QUERY_COLUMNS) {
    return refuse(`Name one to ${LOU_QUERY_COLUMNS} columns. This table has: ${offered(table).join(", ")}.`);
  }
  const wanted = new Map<string, Path>();
  for (const column of asked) {
    const one = path(table, tidy(column));
    // A column that is part of another is read as that one.
    const stands = own(own(STANDS_FOR, one.table), one.column);
    const read = stands === undefined ? one : { ...one, column: stands, kind: own(own(LOU_READABLE, one.table), stands) ?? "" };
    wanted.set(keyOf(read), read);
    // An amount is never read without its currency, so that none has to be guessed when it is shown.
    if (read.column.endsWith("_cents") && own(own(LOU_READABLE, read.table), "currency") !== undefined) {
      const currency = { ...read, column: "currency", kind: "text" };
      if (!wanted.has(keyOf(currency))) wanted.set(keyOf(currency), currency);
    }
  }
  const names: Record<string, string> = {};
  const select = joined(
    [...wanted.entries()].map(([key, one], index) => {
      if (one.links.length > 0) {
        const as = `followed_${index + 1}`;
        names[as] = key;
        return louSql`${reading(from, one)} as ${louName(as)}`;
      }
      if (own(own(DAY_OF, table), one.column) !== undefined) return louSql`${held(from, table, one.column)} as ${louName(one.column)}`;
      return louSql`${louName(one.column)}`;
    }),
    louSql`, `,
  );

  const orders = listOf(input.order, "order is a list of columns to order by.");
  if (orders.length > 3) return refuse("Order by at most 3 columns.");
  const order =
    orders.length === 0
      ? louSql``
      : louSql` order by ${joined(
          orders.map((raw) => {
            if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse("Each order has a column, and descending when it is.");
            only(raw, ["column", "descending"], "Each order has a column, and descending when it is, and nothing else.");
            const { column, descending } = raw as { column?: unknown; descending?: unknown };
            const down = descending !== undefined && yesNo(descending, "descending is true or false.");
            if (typeof column === "string" && column.includes(".")) return refuse("Order by a column of the table itself.");
            const name = known(table, column);
            if (own(own(STANDS_FOR, table), name) !== undefined) return refuse(STANDS);
            const dayColumn = own(own(DAY_OF, table), name);
            const by =
              dayColumn === undefined
                ? louSql`${louName(name)}`
                : louSql`coalesce(${louName(name)}, ${louName(dayColumn)}::timestamp at time zone ${zone})`;
            return down ? louSql`${by} desc nulls last` : louSql`${by} asc nulls last`;
          }),
          louSql`, `,
        )}`;

  const given = typeof input.limit === "string" && /^\d{1,4}$/.test(input.limit) ? Number(input.limit) : input.limit;
  // Anything else is the usual number of rows: the answer says when there are more, so nothing is taken for all of them.
  const rows = typeof given === "number" && Number.isInteger(given) ? given : LOU_QUERY_DEFAULT_ROWS;
  const limit = Math.min(Math.max(rows, 1), LOU_QUERY_ROWS);
  // One more than asked, to say whether there are more without counting them all.
  return { query: louSql`select ${select} from ${from}${where}${order} limit ${limit + 1}`, limit, names };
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
      "Always name the columns you want. Times are ISO 8601. To count, set count or count_by and leave columns out. " +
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
  async run(input, { reader, timezone }) {
    const { query, limit, names } = louQuerySql(input, timezone);
    let rows;
    try {
      rows = await reader.read(query);
    } catch (error) {
      if (error instanceof LouReadError && error.code === "57014") {
        return refuse("That took too long. Ask for less: fewer rows, or a narrower condition.");
      }
      // 22: a value that does not fit its column, such as a word where a time belongs.
      if (error instanceof LouReadError && (error.code.startsWith("22") || error.code === "42883")) {
        return refuse("A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000 and times are ISO 8601.");
      }
      throw error;
    }
    if (limit === null) return { rows };
    // A column read through a link goes back under the name it was asked by.
    const named =
      Object.keys(names).length === 0
        ? rows
        : rows.map((row) => Object.fromEntries(Object.entries(row).map(([name, cell]) => [own(names, name) ?? name, cell])));
    return { rows: named.slice(0, limit), more: named.length > limit };
  },
};
