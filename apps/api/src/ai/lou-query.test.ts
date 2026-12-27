import { describe, expect, it } from "vitest";

import type { Env } from "../env";
import { completeEnv } from "../test/support";
import { LouToolRefusalError } from "./lou-loop";
import {
  LOU_QUERY_COLUMNS,
  LOU_QUERY_CONDITIONS,
  LOU_QUERY_ROWS,
  LOU_READABLE,
  LOU_TABLE_WORDS,
  louQuerySql,
  louQueryTool,
  louSchemaText,
} from "./lou-query";
import { louReader, LouReadError } from "./lou-reader";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";
import snapshot from "../test/schema-snapshot.json";

const COMPANY = "10000000-0000-4000-8000-0000000000a1";

function refusal(input: Record<string, unknown>): string {
  try {
    louQuerySql(input);
  } catch (error) {
    return error instanceof LouToolRefusalError ? error.message : `threw ${String(error)}`;
  }
  return "was not refused";
}

/** A reader that answers with `rows` and remembers what it was asked. */
function answering(rows: LouRow[] | Error) {
  const asked: LouQuery[] = [];
  const reader: LouReader = {
    async read(query) {
      asked.push(query);
      if (rows instanceof Error) throw rows;
      return rows;
    },
  };
  return { asked, reader };
}

describe("what Lou can read", () => {
  it("is described in plain words, table by table, and nothing else is", () => {
    expect(Object.keys(LOU_TABLE_WORDS).toSorted()).toEqual(Object.keys(LOU_READABLE).toSorted());
    expect(Object.keys(LOU_READABLE).length).toBeGreaterThan(20);
  });

  it("names only tables and columns the database has", () => {
    const tables = snapshot.tables as Record<string, { columns: string[] } | undefined>;
    const unknown = Object.entries(LOU_READABLE).flatMap(([table, columns]) =>
      Object.keys(columns)
        .filter((column) => tables[table]?.columns.includes(column) !== true)
        .map((column) => `${table}.${column}`),
    );
    expect(unknown).toEqual([]);
  });

  it("holds no column that looks like a key or a provider's reference", () => {
    const secretLike =
      /(token|secret|password|credential|signature|idempotency|call_control|call_session|call_leg|_hash$|_key$|_path$|_url$|^stripe_|^telnyx_|^provider_)/;
    const found = Object.entries(LOU_READABLE).flatMap(([table, columns]) =>
      Object.keys(columns)
        .filter((column) => secretLike.test(column))
        .map((column) => `${table}.${column}`),
    );
    expect(found).toEqual([]);
  });

  it("is told to the model without the workspace column, in a few thousand characters", () => {
    const text = louSchemaText();
    expect(text).toContain("tasks (tasks: work to do");
    expect(text).toContain("status one of new|open|waiting|closed");
    expect(text).not.toContain("company_id");
    expect(text.length).toBeLessThan(16_000);
  });
});

describe("the select Lou's query tool writes", () => {
  it("takes names from the list and sends every value as a value", () => {
    const { query, limit } = louQuerySql({
      table: "tasks",
      columns: ["title", "due_at"],
      where: [
        { column: "title", op: "contains", value: "50% off_now" },
        { column: "due_at", op: ">=", value: "2026-12-27T00:00:00Z" },
        { column: "assigned_user_id", op: "empty" },
      ],
      order: [{ column: "due_at", descending: true }],
      limit: 5,
    });
    expect(query.text).toBe(
      'select "title", "due_at" from "tasks" where "title" ilike $1 and "due_at" >= $2 and "assigned_user_id" is null' +
        ' order by "due_at" desc nulls last limit $3',
    );
    expect(query.values).toEqual([String.raw`%50\% off\_now%`, "2026-12-27T00:00:00Z", 6]);
    expect(limit).toBe(5);
  });

  it("keeps hostile text out of the query, wherever it is put", () => {
    const hostile = "x'; drop table tasks; --";
    const { query } = louQuerySql({
      table: "tasks",
      columns: ["title"],
      where: [
        { column: "title", op: "=", value: hostile },
        { column: "title", op: "in", value: [hostile, "y"] },
        { column: "title", op: "contains", value: hostile },
      ],
    });
    expect(query.text).toBe(
      'select "title" from "tasks" where "title" = $1 and "title" = any($2) and "title" ilike $3 limit $4',
    );
    expect(query.text).not.toContain("drop");
    expect(query.values[0]).toBe(hostile);
  });

  it("reads a column's name through a stray bracket, and still only a name on the list", () => {
    // The way a model sometimes writes a list: ["[title", "number]"].
    expect(louQuerySql({ table: "tasks", columns: ["[title", "number]"] }).query.text).toBe('select "title", "number" from "tasks" limit $1');
    expect(louQuerySql({ table: "tasks", columns: [" title ", "[ number ]"] }).query.text).toBe('select "title", "number" from "tasks" limit $1');
    expect(louQuerySql({ table: "tasks", columns: ["[title", "title]"] }).query.text).toBe('select "title" from "tasks" limit $1');
    const noColumn = /^There is no such column\./;
    for (const column of ['[title", (select 1)]', "[title]; drop table tasks", "title, number", "[[deleted_at]]", "[]", '"title"', "'title'", 7, null]) {
      expect(refusal({ table: "tasks", columns: [column] })).toMatch(noColumn);
    }
    // Only in the list of columns: a condition and an order take the name as written.
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "[title", op: "=", value: "x" }] })).toMatch(noColumn);
    expect(refusal({ table: "tasks", columns: ["title"], order: [{ column: "title]" }] })).toMatch(noColumn);
  });

  it("never reads an amount without its currency", () => {
    expect(louQuerySql({ table: "payment_requests", columns: ["description", "amount_cents"] }).query.text).toBe(
      'select "description", "amount_cents", "currency" from "payment_requests" limit $1',
    );
    // Asked for already, it is read once. And a table with no amounts is read as asked.
    expect(louQuerySql({ table: "quotes", columns: ["currency", "amount_cents"] }).query.text).toBe('select "currency", "amount_cents" from "quotes" limit $1');
    expect(louQuerySql({ table: "tasks", columns: ["title"] }).query.text).toBe('select "title" from "tasks" limit $1');
  });

  it("counts, and counts by a column", () => {
    expect(louQuerySql({ table: "tasks", count: true, where: [{ column: "done_at", op: "empty", value: false }] }).query.text).toBe(
      'select count(*)::int as count from "tasks" where "done_at" is not null',
    );
    const by = louQuerySql({ table: "conversations", count_by: "status" });
    expect(by.query.text).toBe(
      'select "status" as value, count(*)::int as count from "conversations" group by "status" order by count(*) desc limit $1',
    );
    // One more than is returned, so that values past the last one are said to be there.
    expect(by.query.values).toEqual([LOU_QUERY_ROWS + 1]);
    expect(by.limit).toBe(LOU_QUERY_ROWS);
  });

  it.each([
    [undefined, 20],
    [0, 1],
    [-5, 1],
    [7, 7],
    [100_000, LOU_QUERY_ROWS],
    ["all", 20],
    [2.5, 20],
  ])("turns a limit of %j into %i rows", (asked, rows) => {
    const { query, limit } = louQuerySql({ table: "tasks", columns: ["title"], limit: asked });
    expect(limit).toBe(rows);
    expect(query.values).toEqual([rows + 1]);
  });

  it.each([
    "companies",
    "api_keys",
    "user_sessions",
    "tasks; drop table tasks",
    'tasks"',
    "public.tasks",
    "TASKS",
    "__proto__",
    "constructor",
    "toString",
    "",
    7,
    null,
    undefined,
    ["tasks"],
  ])("refuses the table %j", (table) => {
    expect(refusal({ table, columns: ["id"] })).toMatch(/^There is no such table\. The tables are: attachments, /);
  });

  it.each([
    ["messages", "telnyx_message_id"],
    ["tasks", "title; drop table tasks"],
    ["tasks", 'title"'],
    ["tasks", "*"],
    ["tasks", "count(*)"],
    ["tasks", "__proto__"],
    ["tasks", "hasOwnProperty"],
    ["tasks", 7],
    ["tasks", null],
  ])("refuses the column %s.%j, to select, filter, sort or count by", (table, column) => {
    const noColumn = /^There is no such column\. This table has: id, /;
    expect(refusal({ table, columns: ["id", column] })).toMatch(noColumn);
    expect(refusal({ table, columns: ["id"], where: [{ column, op: "=", value: "x" }] })).toMatch(noColumn);
    expect(refusal({ table, columns: ["id"], order: [{ column }] })).toMatch(noColumn);
    expect(refusal({ table, count_by: column })).toMatch(noColumn);
  });

  it("gives a person's name and nothing else about them", () => {
    expect(Object.keys(LOU_READABLE.profiles ?? {})).toEqual(["user_id", "display_name"]);
    expect(refusal({ table: "profiles", columns: ["locale"] })).toBe(
      "There is no such column. This table has: user_id, display_name.",
    );
  });

  it.each(["like", "or", "= any", "; drop", "IS NULL", "", 3, undefined])("refuses the op %j", (op) => {
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "title", op, value: "x" }] })).toBe(
      "The ops are: = != < <= > >= contains in empty.",
    );
  });

  it("refuses a value that is not one plain thing", () => {
    for (const value of [{ $ne: null }, ["a"], null, undefined]) {
      expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "title", op: "=", value }] })).toBe(
        "A condition's value is one piece of text, one number or true or false.",
      );
    }
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "title", op: "in", value: [] }] })).toMatch(
      /^in takes a list/,
    );
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "due_at", op: "contains", value: "2026" }] })).toBe(
      "contains works on a text column.",
    );
  });

  it("refuses more columns or conditions than it allows, and no columns at all", () => {
    const many = Object.keys(LOU_READABLE.tasks ?? {});
    expect(many.length).toBeGreaterThan(LOU_QUERY_COLUMNS);
    expect(refusal({ table: "tasks", columns: many })).toMatch(/^Name one to 12 columns\./);
    expect(refusal({ table: "tasks" })).toMatch(/^Name one to 12 columns\./);
    const conditions = Array.from({ length: LOU_QUERY_CONDITIONS + 1 }, () => ({ column: "title", op: "=", value: "x" }));
    expect(refusal({ table: "tasks", columns: ["id"], where: conditions })).toBe(
      "A query takes at most 8 conditions.",
    );
  });
});

describe("Lou's query tool", () => {
  it("gives the rows asked for and says when there are more", async () => {
    const three = [{ title: "a" }, { title: "b" }, { title: "c" }];
    const some = answering(three);
    await expect(louQueryTool.run({ table: "tasks", columns: ["title"], limit: 2 }, some)).resolves.toEqual({
      rows: [{ title: "a" }, { title: "b" }],
      more: true,
    });
    const all = answering(three);
    await expect(louQueryTool.run({ table: "tasks", columns: ["title"], limit: 3 }, all)).resolves.toEqual({
      rows: three,
      more: false,
    });
  });

  it("writes a query the real reader accepts", async () => {
    const asked: LouQuery[] = [];
    const env: Env = {
      ...completeEnv(),
      LOU_DB: { connectionString: "postgres://lou_reader:sample@db.invalid:5432/postgres" },
      LOU_PASS_SIGNING_KEY: Buffer.alloc(32, 0x5A).toString("base64url"),
    };
    const reader = louReader(env, COMPANY, [], async (_connection, _pass, query) => {
      asked.push(query);
      return [];
    });
    for (const input of [
      { table: "tasks", columns: ["title"], where: [{ column: "title", op: "contains", value: "tap" }] },
      { table: "tasks", count: true },
      { table: "tasks", count_by: "assigned_user_id" },
    ]) {
      await louQueryTool.run(input, { reader });
    }
    expect(asked).toHaveLength(3);
  });

  it("asks the database nothing when the request is refused", async () => {
    const { asked, reader } = answering([]);
    await expect(louQueryTool.run({ table: "companies", columns: ["name"] }, { reader })).rejects.toBeInstanceOf(
      LouToolRefusalError,
    );
    expect(asked).toEqual([]);
  });

  it.each([
    ["57014", "That took too long. Ask for less: fewer rows, or a narrower condition."],
    ["22P02", "A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000 and times are ISO 8601."],
    ["22007", "A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000 and times are ISO 8601."],
  ])("says what to do differently when the database answers %s", async (code, words) => {
    const { reader } = answering(new LouReadError(code));
    await expect(louQueryTool.run({ table: "tasks", columns: ["title"] }, { reader })).rejects.toThrow(words);
  });

  it("passes on a failure it has no words for, for the loop to hide", async () => {
    const failure = new LouReadError("42501");
    const { reader } = answering(failure);
    await expect(louQueryTool.run({ table: "tasks", columns: ["title"] }, { reader })).rejects.toBe(failure);
  });
});
