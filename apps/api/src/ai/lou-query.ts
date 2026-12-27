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
import type { LouQuery, LouReader } from "./lou-reader";
import readable from "./lou-readable.json";

/** Table, then column, then one word for what the column holds. */
export const LOU_READABLE: Readonly<Record<string, Readonly<Record<string, string>>>> = readable;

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

/**
 * The tables and their columns as the model reads them in its instructions:
 * `tasks (work to do...): id id, title text, due_at time`.
 */
export function louSchemaText(): string {
  return Object.entries(LOU_READABLE)
    .map(([table, columns]) => {
      const list = Object.entries(columns)
        // The workspace is always the person's own, and the model has no use for it.
        .filter(([column]) => column !== "company_id")
        .map(([column, kind]) => `${column} ${kind}`)
        .join(", ");
      return `${table} (${LOU_TABLE_WORDS[table] ?? ""}): ${list}`;
    })
    .join("\n");
}

function refuse(words: string): never {
  throw new LouToolRefusalError(words);
}

function columnsOf(table: unknown): { table: string; columns: Readonly<Record<string, string>> } {
  const columns = typeof table === "string" && Object.hasOwn(LOU_READABLE, table) ? LOU_READABLE[table] : undefined;
  if (typeof table !== "string" || columns === undefined) {
    return refuse(`There is no such table. The tables are: ${Object.keys(LOU_READABLE).join(", ")}.`);
  }
  return { table, columns };
}

/**
 * A column's name as a model sometimes writes it in a list, with a stray bracket at
 * either end. What is left still has to be a name on the list.
 */
function tidy(column: unknown): unknown {
  return typeof column === "string" ? column.replaceAll(/^[\s[]+|[\s\]]+$/g, "") : column;
}

function known(columns: Readonly<Record<string, string>>, column: unknown): string {
  if (typeof column !== "string" || !Object.hasOwn(columns, column)) {
    return refuse(`There is no such column. This table has: ${Object.keys(columns).join(", ")}.`);
  }
  return column;
}

function scalar(value: unknown): string | number | boolean {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return refuse("A condition's value is one piece of text, one number or true or false.");
}

/** `%` and `_` mean themselves in what the model is looking for. */
function literalPattern(text: string): string {
  return `%${text.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;
}

function condition(columns: Readonly<Record<string, string>>, raw: unknown): LouQuery {
  if (typeof raw !== "object" || raw === null) return refuse("Each condition has a column, an op and a value.");
  const { column, op, value } = raw as { column?: unknown; op?: unknown; value?: unknown };
  const name = known(columns, column);
  const kind = columns[name] ?? "";
  if (typeof op !== "string" || !(OPERATORS as readonly string[]).includes(op)) {
    return refuse(`The ops are: ${OPERATORS.join(" ")}.`);
  }
  const col = louName(name);
  switch (op as Operator) {
    case "empty": {
      return value === false ? louSql`${col} is not null` : louSql`${col} is null`;
    }
    case "contains": {
      if (kind !== "text") return refuse("contains works on a text column.");
      if (typeof value !== "string" || value.length === 0) return refuse("contains takes some text.");
      return louSql`${col} ilike ${literalPattern(value)}`;
    }
    case "in": {
      if (!Array.isArray(value) || value.length === 0 || value.length > LOU_QUERY_ROWS) {
        return refuse(`in takes a list of one to ${LOU_QUERY_ROWS} values.`);
      }
      return louSql`${col} = any(${value.map((item) => String(scalar(item)))})`;
    }
    case "=": {
      return louSql`${col} = ${scalar(value)}`;
    }
    case "!=": {
      return louSql`${col} is distinct from ${scalar(value)}`;
    }
    case "<": {
      return louSql`${col} < ${scalar(value)}`;
    }
    case "<=": {
      return louSql`${col} <= ${scalar(value)}`;
    }
    case ">": {
      return louSql`${col} > ${scalar(value)}`;
    }
    case ">=": {
      return louSql`${col} >= ${scalar(value)}`;
    }
  }
}

function joined(pieces: readonly LouQuery[], between: LouQuery): LouQuery {
  let all = pieces[0] ?? louSql``;
  for (const piece of pieces.slice(1)) all = louSql`${all}${between}${piece}`;
  return all;
}

/** The select for one request, or a refusal in words the model can act on. */
export function louQuerySql(input: Record<string, unknown>): { query: LouQuery; limit: number | null } {
  const { table, columns } = columnsOf(input.table);
  const from = louName(table);

  const conditions = Array.isArray(input.where) ? input.where : [];
  if (conditions.length > LOU_QUERY_CONDITIONS) {
    return refuse(`A query takes at most ${LOU_QUERY_CONDITIONS} conditions.`);
  }
  const where =
    conditions.length === 0
      ? louSql``
      : louSql` where ${joined(
          conditions.map((raw) => condition(columns, raw)),
          louSql` and `,
        )}`;

  if (input.count_by !== undefined) {
    const by = louName(known(columns, input.count_by));
    return {
      // One more than is returned, so that values past the last one are said to be there.
      query: louSql`select ${by} as value, count(*)::int as count from ${from}${where} group by ${by} order by count(*) desc limit ${LOU_QUERY_ROWS + 1}`,
      limit: LOU_QUERY_ROWS,
    };
  }
  if (input.count === true) {
    return { query: louSql`select count(*)::int as count from ${from}${where}`, limit: null };
  }

  const asked = Array.isArray(input.columns) ? input.columns : [];
  if (asked.length === 0 || asked.length > LOU_QUERY_COLUMNS) {
    return refuse(`Name one to ${LOU_QUERY_COLUMNS} columns. This table has: ${Object.keys(columns).join(", ")}.`);
  }
  const named = asked.map((column) => known(columns, tidy(column)));
  // An amount is never read without its currency, so that none has to be guessed when it is shown.
  if (named.some((column) => column.endsWith("_cents")) && Object.hasOwn(columns, "currency")) named.push("currency");
  const select = joined(
    [...new Set(named)].map((column) => louSql`${louName(column)}`),
    louSql`, `,
  );

  const orders = Array.isArray(input.order) ? input.order.slice(0, 3) : [];
  const order =
    orders.length === 0
      ? louSql``
      : louSql` order by ${joined(
          orders.map((raw) => {
            const { column, descending } = (raw ?? {}) as { column?: unknown; descending?: unknown };
            const by = louName(known(columns, column));
            return descending === true ? louSql`${by} desc nulls last` : louSql`${by} asc nulls last`;
          }),
          louSql`, `,
        )}`;

  const wanted = typeof input.limit === "number" && Number.isInteger(input.limit) ? input.limit : LOU_QUERY_DEFAULT_ROWS;
  const limit = Math.min(Math.max(wanted, 1), LOU_QUERY_ROWS);
  // One more than asked, to say whether there are more without counting them all.
  return { query: louSql`select ${select} from ${from}${where}${order} limit ${limit + 1}`, limit };
}

const value = { description: "Text, a number, true or false. For in: a list of them." };

export const louQueryTool: LouTool<{ readonly reader: LouReader }> = {
  spec: {
    name: "query",
    description:
      "Look up rows in one table of this workspace. You see only what the person you work for may see. " +
      "Always name the columns you want. Times are ISO 8601. To count, set count or count_by and leave columns out.",
    parameters: {
      type: "object",
      properties: {
        table: { type: "string", enum: Object.keys(LOU_READABLE) },
        columns: {
          type: "array",
          description: `The columns to return, at most ${LOU_QUERY_COLUMNS}. Needed unless you count.`,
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
  async run(input, { reader }) {
    const { query, limit } = louQuerySql(input);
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
    return { rows: rows.slice(0, limit), more: rows.length > limit };
  },
};
