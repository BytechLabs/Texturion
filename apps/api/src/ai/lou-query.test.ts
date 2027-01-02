import { describe, expect, it } from "vitest";

import type { Env } from "../env";
import { completeEnv } from "../test/support";
import { LouToolRefusalError } from "./lou-loop";
import {
  LOU_DISPUTE_WON,
  LOU_FOLLOWS,
  LOU_FOR_THE_SERVER,
  LOU_QUERY_COLUMNS,
  LOU_QUERY_CONDITIONS,
  LOU_QUERY_ROWS,
  LOU_READABLE,
  LOU_SINCE_PAID,
  LOU_TABLE_WORDS,
  louQuerySql,
  louQueryTool,
  louQueryUnderstood,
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
    expect(text).toContain("tasks (work to do");
    expect(text).toContain("status one of new|open|waiting|closed");
    expect(text).not.toContain("company_id");
    expect(text.length).toBeLessThan(16_000);
  });
});

describe("the select Lou's query tool writes", () => {
  it("takes names from the list and sends every value as a value", () => {
    const { query, limit } = louQuerySql({
      table: "tasks",
      columns: ["title", "number"],
      where: [
        { column: "title", op: "contains", value: "50% off_now" },
        { column: "created_at", op: ">=", value: "2026-12-27T00:00:00Z" },
        { column: "assigned_user_id", op: "empty" },
      ],
      order: [{ column: "created_at", descending: true }],
      limit: 5,
    });
    expect(query.text).toBe(
      'select "title", "number", "done_at" from "tasks" where "title" ilike $1 and "created_at" >= $2 and "assigned_user_id" is null' +
        ' order by "created_at" desc nulls last limit $3',
    );
    expect(query.values).toEqual([String.raw`%50\% off\_now%`, "2026-12-27T00:00:00.000Z", 6]);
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
    const noColumn = /^(?:There is no such column\.|A column is named by its name alone, in quotation marks, as in "id"\.)/;
    for (const column of ['[title", (select 1)]', "[title]; drop table tasks", "title, number", "[[deleted_at]]", "[]", '"title"', "'title'", 7, null]) {
      expect(refusal({ table: "tasks", columns: [column] })).toMatch(noColumn);
    }
    // Only in the list of columns: a condition and an order take the name as written.
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "[title", op: "=", value: "x" }] })).toMatch(noColumn);
    expect(refusal({ table: "tasks", columns: ["title"], order: [{ column: "title]" }] })).toMatch(noColumn);
  });

  it("never reads an amount without its currency", () => {
    expect(louQuerySql({ table: "payment_requests", columns: ["description", "amount_cents"] }).query.text).toBe(
      'select "description", "amount_cents", "currency", "status", "amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome" from "payment_requests" limit $1',
    );
    // An amount is read with how its record stands, so that it is never shown as money that came in.
    // Asked for already, each is read once. And a table with no amounts is read as asked.
    expect(louQuerySql({ table: "quotes", columns: ["currency", "amount_cents"] }).query.text).toBe('select "currency", "amount_cents", "status" from "quotes" limit $1');
    expect(louQuerySql({ table: "quotes", columns: ["status", "currency", "amount_cents"] }).query.text).toBe('select "status", "currency", "amount_cents" from "quotes" limit $1');
    expect(louQuerySql({ table: "tasks", columns: ["title"] }).query.text).toBe('select "title" from "tasks" limit $1');
  });

  it("reads what happened to money since it came in beside anything of its record", () => {
    // Whatever is asked of a payment request: how it stands, what it is for. The amount that went back comes with its currency.
    const stands = louQuerySql({ table: "payment_requests", columns: ["status"] });
    expect(stands.query.text).toBe('select "status", "amount_refunded_cents", "currency", "refunded_at", "disputed_at", "dispute_outcome" from "payment_requests" limit $1');
    expect(stands.since).toEqual(["amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome"]);
    expect(stands.sinceIn).toEqual(["currency"]);
    // One that was asked for is the asker's, and a currency asked for or read with an amount is nobody's extra.
    const asked = louQuerySql({ table: "payment_requests", columns: ["refunded_at", "amount_cents"] });
    expect(asked.query.text).toBe('select "refunded_at", "amount_cents", "currency", "status", "amount_refunded_cents", "disputed_at", "dispute_outcome" from "payment_requests" limit $1');
    expect(asked.since).toEqual(["amount_refunded_cents", "disputed_at", "dispute_outcome"]);
    expect(asked.sinceIn).toEqual([]);
    const late = louQuerySql({ table: "payment_requests", columns: ["status", "disputed_at", "currency"] });
    expect(late.query.text).toBe('select "status", "disputed_at", "currency", "amount_refunded_cents", "refunded_at", "dispute_outcome" from "payment_requests" limit $1');
    expect(late.since).toEqual(["amount_refunded_cents", "refunded_at", "dispute_outcome"]);
    expect(late.sinceIn).toEqual([]);
    // Asked for only by who it is from, the payment is still the record looked up: a customer's name says nothing of the money.
    const whose = louQuerySql({ table: "payment_requests", columns: ["contact_id.name"] });
    expect(whose.query.text).toMatch(/ as "followed_3", "amount_refunded_cents", "currency", "refunded_at", "disputed_at", "dispute_outcome" from "payment_requests" limit \$1$/u);
    expect(whose.since).toEqual(["amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome"]);
    expect(whose.sinceIn).toEqual(["currency"]);
    // The same by the quote it was written down for. A record that is not a payment and leads to none is read as asked.
    expect(louQuerySql({ table: "payment_requests", columns: ["quote_id.description"] }).since).toEqual(["amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome"]);
    expect(louQuerySql({ table: "quotes", columns: ["contact_id.name"] })).toMatchObject({ since: [], sinceIn: [] });
    expect(LOU_SINCE_PAID).toEqual(["amount_refunded_cents", "refunded_at", "disputed_at", "dispute_outcome"]);
    expect(Object.keys(LOU_READABLE).filter((table) => LOU_SINCE_PAID.some((column) => Object.hasOwn(LOU_READABLE[table] ?? {}, column)))).toEqual(["payment_requests"]);
    for (const column of LOU_SINCE_PAID) expect(LOU_READABLE.payment_requests).toHaveProperty(column);
    // Won is the one ending that leaves nothing to say. Another ending than these two would need its own words here.
    expect(LOU_READABLE.payment_requests?.dispute_outcome).toBe(`one of ${LOU_DISPUTE_WON}|lost`);
    // A count reads no rows, and a table without them is read as asked.
    expect(louQuerySql({ table: "payment_requests", count: true })).toMatchObject({ since: [], sinceIn: [] });
    expect(louQuerySql({ table: "payment_requests", count_by: "status" })).toMatchObject({ since: [], sinceIn: [] });
    expect(louQuerySql({ table: "quotes", columns: ["status"] })).toMatchObject({ since: [], sinceIn: [] });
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
    const noColumn = /^(?:There is no such column\.|A column is named by its name alone, in quotation marks, as in "id"\.) This table has: id, /;
    expect(refusal({ table, columns: ["id", column] })).toMatch(noColumn);
    expect(refusal({ table, columns: ["id"], where: [{ column, op: "=", value: "x" }] })).toMatch(noColumn);
    expect(refusal({ table, columns: ["id"], order: [{ column }] })).toMatch(noColumn);
    // Nothing at all where the column to count by goes is the same as leaving it out, so a name stands in for it here.
    expect(refusal({ table, count_by: column ?? "nothing" })).toMatch(noColumn);
  });

  it("gives a person's name and nothing else about them", () => {
    expect(Object.keys(LOU_READABLE.profiles ?? {})).toEqual(["user_id", "display_name"]);
    expect(refusal({ table: "profiles", columns: ["locale"] })).toBe(
      "There is no such column. This table has: user_id, display_name.",
    );
  });

  it("keeps what the server reads for its own rules from a model: it is not told of it and cannot name it", () => {
    expect(LOU_FOR_THE_SERVER).toEqual({ on_call_rota: ["written_twice"] });
    expect(LOU_READABLE.on_call_rota?.written_twice).toBe("yes/no");
    expect(louSchemaText()).not.toContain("written_twice");
    // What it is told of the list says how to read two shifts over one time: the app rings one person.
    expect(louSchemaText().split("\n")).toContain(
      "on_call_rota (who is rung when on call; a later start covers an earlier one; no phone number means every number): id id, user_id id of profiles, phone_number_id id of phone_numbers, starts_at time, ends_at time",
    );
    const none = "There is no such column. This table has: id, user_id, phone_number_id, starts_at, ends_at.";
    expect(refusal({ table: "on_call_rota", columns: ["written_twice"] })).toBe(none);
    expect(refusal({ table: "on_call_rota", columns: ["id"], where: [{ column: "written_twice", op: "=", value: true }] })).toBe(none);
    expect(refusal({ table: "on_call_rota", columns: ["id"], order: [{ column: "written_twice" }] })).toBe(none);
    expect(refusal({ table: "on_call_rota", count_by: "written_twice" })).toBe(none);
  });

  it.each(["like", "or", "= any", "; drop", "IS NULL", "", 3, undefined])("refuses the op %j", (op) => {
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "title", op, value: "x" }] })).toBe(
      "The ops are: = != < <= > >= contains in empty.",
    );
  });

  it("refuses a value that is not one plain thing", () => {
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "title", op: "=" }] })).toMatch(/^This condition has no value\./);
    for (const value of [{ $ne: null }, ["a"], null]) {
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

  it("asks a column that holds one of a few words only for one of them", () => {
    const holds = "priority holds one of: none, low, normal, high, urgent. Ask for one of them with = or for several with in.";
    const asked = (op: string, value: unknown): unknown => refusal({ table: "tasks", columns: ["id"], where: [{ column: "priority", op, value }] });
    expect(asked("=", "critical")).toBe(holds);
    expect(asked("=", "Urgent")).toBe(holds);
    expect(asked("!=", "")).toBe(holds);
    expect(asked("in", ["urgent", "high"])).toBe("was not refused");
    expect(asked("contains", "urg")).toBe(holds);
    expect(asked("in", ["urgent", "asap"])).toBe(holds);
    expect(asked("=", "urgent")).toBe("was not refused");
    expect(asked("empty", undefined)).toBe("was not refused");
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "conversation_id.status", op: "=", value: "late" }] })).toBe(
      "status holds one of: new, open, waiting, closed. Ask for one of them with = or for several with in.",
    );
  });

  it("refuses a stretch that leaves no room, and says how one day is asked for", () => {
    const stretch = (column: string, low: [string, unknown], high: [string, unknown]): string =>
      refusal({ table: "tasks", columns: ["id"], where: [{ column, op: high[0], value: high[1] }, { column, op: low[0], value: low[1] }] });
    // After the whole of Monday and before Tuesday is no time at all.
    expect(stretch("due_at", [">", "2027-03-15"], ["<", "2027-03-16"])).toBe(
      "The conditions on due_at leave no room: nothing is > 2027-03-15 and < 2027-03-16. A day written alone means the whole day. " +
        'For one day, use = with the day alone, as in {"column":"due_at","op":"=","value":"2027-03-15"}. For several days, use >= the first and <= the last.',
    );
    expect(stretch("due_at", [">", "2027-03-15"], ["<=", "2027-03-15"])).toMatch(/leave no room/);
    expect(stretch("due_at", [">=", "2027-03-16"], ["<", "2027-03-16"])).toMatch(/leave no room/);
    expect(stretch("created_at", [">", "2027-03-15T10:00"], ["<", "2027-03-15T09:00"])).toMatch(/leave no room/);
    expect(stretch("created_at", [">", "2027-03-15T10:00"], ["<", "2027-03-15T10:00"])).toMatch(/leave no room/);
    expect(stretch("occurrence_on", [">", "2027-03-15"], ["<", "2027-03-16"])).toMatch(/leave no room/);
    expect(stretch("number", [">", 5], ["<", 3])).toBe("The conditions on number leave no room: no number is > 5 and < 3.");
    expect(stretch("number", [">=", 5], ["<", 5])).toMatch(/leave no room/);
    // A stretch with room in it is run as it is.
    for (const [low, high] of [
      [[">=", "2027-03-15"], ["<", "2027-03-16"]],
      [[">=", "2027-03-15"], ["<=", "2027-03-15"]],
      [[">", "2027-03-15"], ["<", "2027-03-17"]],
      [[">", "2027-03-15"], ["<", "2027-03-16T09:00"]],
      [[">", "2027-03-15T09:00"], ["<", "2027-03-15T17:00"]],
      [[">=", "2027-03-15T09:00"], ["<=", "2027-03-15T09:00"]],
    ] as const) {
      expect(stretch("due_at", [...low], [...high])).toBe("was not refused");
    }
    expect(stretch("number", [">=", 5], ["<=", 5])).toBe("was not refused");
    // Bounds on two columns have nothing to do with each other.
    expect(
      refusal({ table: "tasks", columns: ["id"], where: [{ column: "due_at", op: ">", value: "2027-03-15" }, { column: "created_at", op: "<", value: "2027-03-01" }] }),
    ).toBe("was not refused");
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
  it("reads each row's own id and keeps it beside the rows, in none of them", async () => {
    const first = "10000000-0000-4000-8000-000000000001";
    const second = "10000000-0000-4000-8000-000000000002";
    const some = answering([
      { title: "a", lou_own_id: first },
      { title: "b", lou_own_id: second },
      { title: "c", lou_own_id: "10000000-0000-4000-8000-000000000003" },
    ]);
    await expect(louQueryTool.run({ table: "tasks", columns: ["title"], limit: 2 }, some)).resolves.toEqual({
      rows: [{ title: "a" }, { title: "b" }],
      more: true,
      ids: [first, second],
    });
    expect(some.asked[0]?.text).toBe('select "title", "id" as "lou_own_id" from "tasks" limit $1');
    // An id the model asked for is in the row as well, under its own name.
    expect(louQuerySql({ table: "tasks", columns: ["id", "title"] }, "UTC", true).query.text).toBe('select "id", "title", "id" as "lou_own_id" from "tasks" limit $1');
    // A crew member is told by the user, and a row that only joins two records has no id of its own.
    expect(louQuerySql({ table: "profiles", columns: ["display_name"] }, "UTC", true).query.text).toBe('select "display_name", "user_id" as "lou_own_id" from "profiles" limit $1');
    expect(louQuerySql({ table: "task_tags", columns: ["tag_id"] }, "UTC", true).query.text).toBe('select "tag_id" from "task_tags" limit $1');
    // A count is of no one row.
    expect(louQuerySql({ table: "tasks", count: true }, "UTC", true).query.text).toBe('select count(*)::int as count from "tasks"');
    expect(louQuerySql({ table: "tasks", count_by: "priority" }, "UTC", true).query.text).not.toContain("lou_own_id");
  });

  it("hands on what happened to money since only where a row read holds it", async () => {
    const nothing = { amount_refunded_cents: null, refunded_at: null, disputed_at: null, dispute_outcome: null };
    // Nearly always nothing happened: the rows go back as they were asked for.
    const quiet = answering([
      { status: "paid", ...nothing, currency: "cad" },
      { status: "requested", ...nothing, currency: "cad" },
    ]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["status"] }, quiet)).resolves.toEqual({ rows: [{ status: "paid" }, { status: "requested" }], more: false });
    // One row that holds one keeps that column in every row, so that all rows of a lookup read alike. No amount, no currency.
    const disputed = answering([
      { status: "paid", ...nothing, currency: "cad" },
      { status: "paid", ...nothing, disputed_at: "2027-03-02T15:00:00.000Z", currency: "cad" },
    ]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["status"] }, disputed)).resolves.toEqual({
      rows: [
        { status: "paid", disputed_at: null },
        { status: "paid", disputed_at: "2027-03-02T15:00:00.000Z" },
      ],
      more: false,
    });
    // An amount that went back goes on with its currency, and with when.
    const refunded = answering([{ status: "paid", ...nothing, amount_refunded_cents: 0, refunded_at: "2027-03-01T15:00:00.000Z", currency: "cad" }]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["status"] }, refunded)).resolves.toEqual({
      rows: [{ status: "paid", amount_refunded_cents: 0, refunded_at: "2027-03-01T15:00:00.000Z", currency: "cad" }],
      more: false,
    });
    // How a dispute ended goes on beside the day it began, also where the business won: the day alone would read as one still open.
    const ended = answering([{ status: "paid", ...nothing, disputed_at: "2027-03-02T15:00:00.000Z", dispute_outcome: "won", currency: "cad" }]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["status"] }, ended)).resolves.toEqual({
      rows: [{ status: "paid", disputed_at: "2027-03-02T15:00:00.000Z", dispute_outcome: "won" }],
      more: false,
    });
    const past = answering([
      { status: "paid", ...nothing, currency: "cad" },
      { status: "paid", ...nothing, disputed_at: "2027-03-02T15:00:00.000Z", currency: "cad" },
    ]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["status"], limit: 1 }, past)).resolves.toEqual({ rows: [{ status: "paid" }], more: true });
    // What was asked for stays, whatever it holds, and so does a currency that was asked for or belongs to an amount asked for.
    const asked = answering([{ refunded_at: null, amount_cents: 500, currency: "cad", status: "paid", amount_refunded_cents: null, disputed_at: null }]);
    await expect(louQueryTool.run({ table: "payment_requests", columns: ["refunded_at", "amount_cents"] }, asked)).resolves.toEqual({
      rows: [{ refunded_at: null, amount_cents: 500, currency: "cad", status: "paid" }],
      more: false,
    });
  });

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
    ["22P02", "A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000, and a time like 2027-03-15T09:00."],
    ["22007", "A value did not fit its column. Ids look like 10000000-0000-4000-8000-000000000000, and a time like 2027-03-15T09:00."],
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

describe("a column of the record a row leads to", () => {
  it("is led to only by links the database declares, to tables and columns Lou reads", () => {
    for (const [table, links] of Object.entries(LOU_FOLLOWS)) {
      for (const [column, leads] of Object.entries(links)) {
        const [to = "", key = ""] = leads.split(".");
        expect(LOU_READABLE[table]?.[column], `${table}.${column}`).toBe("id");
        expect(LOU_READABLE[to]?.[key], leads).toBe("id");
        expect(column).not.toBe("company_id");
      }
    }
    expect(LOU_FOLLOWS.tasks?.contact_id).toBe("contacts.id");
    // A person's id leads to their name, the one thing Lou reads about them.
    expect(LOU_FOLLOWS.tasks?.assigned_user_id).toBe("profiles.user_id");
  });

  it("is read by the database in the same select, one record away or two", () => {
    const { query, names } = louQuerySql({ table: "tasks", columns: ["title", "contact_id.name", "assigned_user_id.display_name"] });
    // A task made from a text keeps no customer of its own: its customer is its own, or else its conversation's.
    const theirs = (from: string, as: string): string =>
      `coalesce(${from}"contact_id", (select "${as}"."contact_id" from "conversations" as "${as}" where "${as}"."id" = ${from}"conversation_id" limit 1))`;
    expect(query.text).toBe(
      // A customer's name is read with the link it was reached by and the customer's number: an empty name alone does not say whether there is a customer.
      `select "title", (select "f1"."name" from "contacts" as "f1" where "f1"."id" = ${theirs('"tasks".', "v1")} limit 1) as "followed_2", ${theirs('"tasks".', "via")} as "contact_id",` +
        ` (select "f1"."phone_e164" from "contacts" as "f1" where "f1"."id" = ${theirs('"tasks".', "v1")} limit 1) as "followed_4",` +
        ' (select "f1"."display_name" from "profiles" as "f1" where "f1"."user_id" = "tasks"."assigned_user_id" limit 1) as "followed_5"' +
        ' from "tasks" limit $1',
    );
    expect(names).toEqual({ followed_2: "contact_id.name", followed_4: "contact_id.phone_e164", followed_5: "assigned_user_id.display_name" });
    const far = louQuerySql({ table: "messages", columns: ["conversation_id.contact_id.name"] });
    expect(far.query.text).toBe(
      'select (select (select "f2"."name" from "contacts" as "f2" where "f2"."id" = "f1"."contact_id" limit 1)' +
        ' from "conversations" as "f1" where "f1"."id" = "messages"."conversation_id" limit 1) as "followed_1",' +
        ' (select "f1"."contact_id" from "conversations" as "f1" where "f1"."id" = "messages"."conversation_id" limit 1) as "followed_2",' +
        ' (select (select "f2"."phone_e164" from "contacts" as "f2" where "f2"."id" = "f1"."contact_id" limit 1)' +
        ' from "conversations" as "f1" where "f1"."id" = "messages"."conversation_id" limit 1) as "followed_3" from "messages" limit $1',
    );
    expect(far.names).toEqual({ followed_1: "conversation_id.contact_id.name", followed_2: "conversation_id.contact_id", followed_3: "conversation_id.contact_id.phone_e164" });
    // The same wherever the customer is filtered, counted or asked for by: no task from a text is left out or called nobody's.
    expect(louQuerySql({ table: "tasks", count: true, where: [{ column: "contact_id.name", op: "=", value: "Avery Stone" }] }).query.text).toBe(
      `select count(*)::int as count from "tasks" where ${theirs("", "via")} in (select "id" from "contacts" where "name" = $1)`,
    );
    expect(louQuerySql({ table: "tasks", count: true, where: [{ column: "contact_id", op: "empty", value: true }] }).query.text).toBe(
      `select count(*)::int as count from "tasks" where ${theirs("", "via")} is null`,
    );
    expect(louQuerySql({ table: "task_comments", count: true, where: [{ column: "task_id.contact_id.name", op: "=", value: "Avery Stone" }] }).query.text).toBe(
      `select count(*)::int as count from "task_comments" where "task_id" in (select "id" from "tasks" where ${theirs("", "via")} in (select "id" from "contacts" where "name" = $1))`,
    );
    expect(louQuerySql({ table: "tasks", count_by: "contact_id" }).query.text).toBe(
      `select ${theirs('"tasks".', "via")} as value, count(*)::int as count from "tasks" group by ${theirs('"tasks".', "via")} order by count(*) desc limit $1`,
    );
    expect(louQuerySql({ table: "calls", count_by: "contact_id.name" }).query.text).toContain(`where "f1"."id" = ${theirs('"calls".', "v1")} limit 1) as value`);
    expect(louQuerySql({ table: "task_comments", columns: ["task_id.contact_id.name"] }).query.text).toContain(`where "f2"."id" = ${theirs('"f1".', "v2")} limit 1)`);
    // A conversation's customer is its own, and the name inside the select means the row outside only while conversations has no such column.
    expect(louQuerySql({ table: "conversations", columns: ["contact_id"] }).query.text).toBe('select "contact_id" from "conversations" limit $1');
    expect(Object.keys(LOU_READABLE.conversations ?? {})).not.toContain("conversation_id");
    // A table that leads to itself: the row outside is still the one meant.
    expect(louQuerySql({ table: "quotes", columns: ["replaces_quote_id.status"] }).query.text).toBe(
      'select (select "f1"."status" from "quotes" as "f1" where "f1"."id" = "quotes"."replaces_quote_id" limit 1) as "followed_1" from "quotes" limit $1',
    );
  });

  it("narrows a lookup by the records that pass, with the value still a value", () => {
    const hostile = "Jordan'; drop table contacts; --";
    const { query } = louQuerySql({
      table: "messages",
      columns: ["body"],
      where: [
        { column: "conversation_id.contact_id.name", op: "contains", value: hostile },
        { column: "sent_by_user_id.display_name", op: "=", value: "Alex Chen" },
      ],
    });
    expect(query.text).toBe(
      'select "body", "direction" from "messages" where "conversation_id" in (select "id" from "conversations" where "contact_id" in' +
        ' (select "id" from "contacts" where "name" ilike $1)) and "sent_by_user_id" in (select "user_id" from "profiles" where "display_name" = $2) limit $3',
    );
    expect(query.values.slice(1)).toEqual(["Alex Chen", 21]);
    expect(query.text).not.toContain("drop");
  });

  it("counts by it, and reads an amount there with that record's currency", () => {
    expect(louQuerySql({ table: "tasks", count_by: "assigned_user_id.display_name" }).query.text).toBe(
      'select (select "f1"."display_name" from "profiles" as "f1" where "f1"."user_id" = "tasks"."assigned_user_id" limit 1) as value,' +
        ' count(*)::int as count from "tasks" group by (select "f1"."display_name" from "profiles" as "f1" where "f1"."user_id" = "tasks"."assigned_user_id" limit 1)' +
        " order by count(*) desc limit $1",
    );
    expect(louQuerySql({ table: "quotes", columns: ["replaces_quote_id.amount_cents"] }).names).toEqual({
      followed_1: "replaces_quote_id.amount_cents",
      followed_2: "replaces_quote_id.currency",
      followed_3: "replaces_quote_id.status",
    });
  });

  it("refuses a link the database does not declare, a third step, and anything that is not a name", () => {
    const noLink = /^In \w+ no column of that name leads to another record\. These do: /;
    for (const column of ["title.name", "contact_id.created_by_user_id.user_id.display_name", "owner_id.name", "company_id.name", "constructor.name", "tasks.title", '"contact_id".name', "contact_id .name"]) {
      const said = refusal({ table: "tasks", columns: [column] });
      expect(said === "A column is followed at most 2 records away." || noLink.test(said), `${column}: ${said}`).toBe(true);
    }
    for (const column of ["contact_id.", "contact_id.deleted_at", "contact_id.name; drop table tasks", "contact_id.(select 1)", ".name"]) {
      expect(refusal({ table: "tasks", columns: [column] }), column).toMatch(/^(There is no such column|In tasks no column of that name leads)/);
    }
    // Every step of this one is a real link, and it is one too many.
    expect(refusal({ table: "tasks", columns: ["message_id.conversation_id.contact_id.name"] })).toBe("A column is followed at most 2 records away.");
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "message_id.conversation_id.contact_id.name", op: "=", value: "x" }] })).toBe(
      "A column is followed at most 2 records away.",
    );
    // What is said back never repeats what was asked.
    expect(refusal({ table: "tasks", columns: ["zzz_planted.name"] })).not.toContain("zzz_planted");
    expect(refusal({ table: "tasks", columns: ["id"], order: [{ column: "contact_id.name" }] })).toBe("Order by a column of the table itself.");
  });

  it("asks is-not and is-empty of the table itself, where a row that leads nowhere cannot be miscounted", () => {
    const own = "On a column of another record, use =, contains, in or a comparison. Ask != and empty of the table itself.";
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "contact_id.name", op: "!=", value: "x" }] })).toBe(own);
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "contact_id.name", op: "empty" }] })).toBe(own);
  });

  it("goes back to the model under the name it was asked by", async () => {
    const some = answering([{ title: "a", followed_2: "Avery Stone" }]);
    await expect(louQueryTool.run({ table: "tasks", columns: ["title", "contact_id.name"] }, some)).resolves.toEqual({
      rows: [{ title: "a", "contact_id.name": "Avery Stone" }],
      more: false,
    });
  });
});

describe("when a task is due", () => {
  it("is one column to the model, though the database keeps a time or a day", () => {
    const tasks = louSchemaText()
      .split("\n")
      .find((line) => line.startsWith("tasks ("));
    expect(tasks).toContain("due_at time, or a day when no time is set");
    expect(tasks).not.toContain("due_on");
    expect(tasks).not.toContain("due_time_set");
    expect(tasks).toContain("contact_id id of contacts");
    expect(tasks).toContain("assigned_user_id id of profiles");
  });

  it("is read as the time or else the day, whichever the task has", () => {
    const due = `coalesce(to_char("tasks"."due_at" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), "tasks"."due_on"::text) as "due_at"`;
    expect(louQuerySql({ table: "tasks", columns: ["title", "due_at"] }).query.text).toBe(`select "title", ${due} from "tasks" limit $1`);
    // Asked for by the day's own name, it is the same one column.
    expect(louQuerySql({ table: "tasks", columns: ["due_on", "due_at", "due_time_set"] }).query.text).toBe(`select ${due} from "tasks" limit $1`);
    expect(louQuerySql({ table: "task_comments", columns: ["task_id.due_at"] }).query.text).toBe(
      `select (select coalesce(to_char("f1"."due_at" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), "f1"."due_on"::text)` +
        ' from "tasks" as "f1" where "f1"."id" = "task_comments"."task_id" limit 1) as "followed_1" from "task_comments" limit $1',
    );
  });

  it("is compared by the day as well, in the workspace's time zone, so that no task is missed", () => {
    const { query } = louQuerySql(
      {
        table: "tasks",
        columns: ["title"],
        where: [
          { column: "due_at", op: ">=", value: "2027-03-10T05:00:00Z" },
          { column: "due_at", op: "!=", value: "2027-03-11T05:00:00Z" },
          { column: "due_at", op: "empty" },
          { column: "due_at", op: "empty", value: false },
        ],
        order: [{ column: "due_at" }],
      },
      "America/Toronto",
    );
    // The day a time falls on here is worked out on the server and sent as a day: the database's own list of time zones is not asked.
    expect(query.text).toBe(
      'select "title", "done_at" from "tasks" where ("due_at" >= $1 or "due_on" >= $2::date)' +
        ' and "due_at" is distinct from $3' +
        ' and ("due_at" is null and "due_on" is null) and ("due_at" is not null or "due_on" is not null)' +
        ' order by coalesce("due_at", "due_on"::timestamp at time zone $4) asc nulls last limit $5',
    );
    expect(query.values).toEqual(["2027-03-10T05:00:00.000Z", "2027-03-10", "2027-03-11T05:00:00.000Z", "America/Toronto", 21]);
    // A task due on a day with no time is due by the end of that day: it is not before a time of that day, and is still to come after one.
    const at = (op: string, value: string) => louQuerySql({ table: "tasks", columns: ["title"], where: [{ column: "due_at", op, value }] }, "America/Toronto").query;
    expect([at("<", "2027-05-28T00:00").text, at("<", "2027-05-28T00:00").values.slice(0, 2)]).toEqual(['select "title" from "tasks" where ("due_at" < $1 or "due_on" < $2::date) limit $3', ["2027-05-28T04:00:00.000Z", "2027-05-28"]]);
    expect(at("<=", "2027-05-28T00:00").text).toContain('("due_at" <= $1 or "due_on" < $2::date)');
    expect(at(">", "2027-05-28T09:00").text).toContain('("due_at" > $1 or "due_on" >= $2::date)');
    // A day written through its last minute takes that day's tasks in, however the minute is spelled.
    for (const end of ["2027-05-27T23:59:59", "2027-05-27T23:59", "2027-05-27T23:59:59-04:00", "2027-05-28T03:59:59Z", "2027-05-27T23:59:59.999"]) {
      expect([end, at("<=", end).text, at("<=", end).values[1]]).toEqual([end, 'select "title" from "tasks" where ("due_at" <= $1 or "due_on" <= $2::date) limit $3', "2027-05-27"]);
      expect(at(">", end).text).toContain('("due_at" > $1 or "due_on" > $2::date)');
    }
    expect(at("<=", "2027-05-27T23:58:59").text).toContain('"due_on" < $2::date');
    // A day's edge in UTC is another hour here, and the day before for a task with no time: it is sent back, not guessed at.
    for (const edge of ["2027-05-27T00:00:00Z", "2027-05-27T23:59:59Z", "2027-05-27T00:00Z", "2027-05-27T23:59:59.999+00:00", "2027-05-27 00:00:00z"]) {
      expect(() => at(">=", edge), edge).toThrow(/edge of a day in UTC.*write the day alone, as 2027-05-27/);
    }
    expect(at(">=", "2027-05-27T04:00:00Z").values[0]).toBe("2027-05-27T04:00:00.000Z");
    // Where the workspace keeps UTC, the edge is its own.
    expect(louQuerySql({ table: "tasks", columns: ["title"], where: [{ column: "due_at", op: ">=", value: "2027-05-27T00:00:00Z" }] }, "UTC").query.values[0]).toBe("2027-05-27T00:00:00.000Z");
    expect(at("=", "2027-05-28T09:00").text).toBe('select "title" from "tasks" where "due_at" = $1 limit $2');
    // Half past eleven at night in UTC is still the day before in Toronto.
    expect(at("<", "2027-05-28T03:30:00Z").values[1]).toBe("2027-05-27");
  });

  it("is not asked about by the day's own column, which would miss every task with a time", () => {
    const stands = "That is part of due_at here: use due_at, which holds the time, or the day when no time is set.";
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "due_on", op: "=", value: "2027-03-15" }] })).toBe(stands);
    expect(refusal({ table: "tasks", columns: ["id"], order: [{ column: "due_on" }] })).toBe(stands);
    expect(refusal({ table: "tasks", count_by: "due_time_set" })).toBe(stands);
    expect(refusal({ table: "tasks", columns: ["id"], where: [{ column: "due_at", op: "in", value: ["2027-03-15"] }] })).toBe(
      "Compare a time with =, <, <=, > or >=.",
    );
  });
});

describe("a request the query tool does not understand whole", () => {
  const takes = "A query takes table, columns, where, order, limit, count and count_by, and nothing else. What it cannot read it does not run.";

  it("is refused for a part under a name of its own, which would have narrowed nothing", () => {
    for (const extra of ["filter", "filters", "conditions", "sort", "order_by", "orderBy", "group_by", "offset", "join", "select"]) {
      expect(refusal({ table: "tasks", columns: ["title"], [extra]: [{ column: "done_at", op: "empty" }] }), extra).toBe(takes);
    }
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "title", operator: "=", value: "x" }] })).toBe(
      "Each condition has a column, an op and a value, and nothing else.",
    );
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "title", op: "=", value: "x", or: [] }] })).toBe(
      "Each condition has a column, an op and a value, and nothing else.",
    );
    expect(refusal({ table: "tasks", columns: ["title"], order: [{ column: "title", direction: "desc" }] })).toBe(
      "Each order has a column, and descending when it is, and nothing else.",
    );
  });

  it("is refused for a list that is not a list, and never read as no conditions", () => {
    expect(refusal({ table: "tasks", columns: ["title"], where: { column: "done_at", op: "empty" } })).toBe("where is a list of conditions.");
    expect(refusal({ table: "tasks", columns: ["title"], where: "done_at is null" })).toBe("where is a list of conditions.");
    expect(refusal({ table: "tasks", columns: ["title"], order: "title" })).toBe("order is a list of columns to order by.");
    expect(refusal({ table: "tasks", columns: ["title"], order: ["title"] })).toBe("Each order has a column, and descending when it is.");
    expect(refusal({ table: "tasks", columns: ["title"], order: [1, 2, 3, 4].map(() => ({ column: "title" })) })).toBe("Order by at most 3 columns.");
  });

  it("reads yes and no however a model writes them, and refuses what is neither", () => {
    const where = (value: unknown) => louQuerySql({ table: "tasks", columns: ["title"], where: [{ column: "done_at", op: "empty", value }] }).query.text;
    expect(where(false)).toContain('"done_at" is not null');
    expect(where("false")).toContain('"done_at" is not null');
    expect(where(true)).toContain('"done_at" is null');
    expect(where("true")).toContain('"done_at" is null');
    for (const value of ["no", "not", 0, 1, null, "", []]) {
      expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "done_at", op: "empty", value }] }), JSON.stringify(value)).toBe(
        "empty takes true, for nothing there, or false, for something there.",
      );
    }
    const order = (descending: unknown) => louQuerySql({ table: "tasks", columns: ["title"], order: [{ column: "created_at", descending }] }).query.text;
    expect(order("true")).toContain('"created_at" desc nulls last');
    expect(order(true)).toContain('"created_at" desc nulls last');
    expect(order("false")).toContain('"created_at" asc nulls last');
    expect(refusal({ table: "tasks", columns: ["title"], order: [{ column: "created_at", descending: "desc" }] })).toBe("descending is true or false.");
    expect(louQuerySql({ table: "tasks", count: "true" }).query.text).toBe('select count(*)::int as count from "tasks"');
    expect(refusal({ table: "tasks", count: "yes" })).toBe("count is true or false.");
  });

  it("takes a whole number of rows however it is written", () => {
    expect(louQuerySql({ table: "tasks", columns: ["title"], limit: "1" }).limit).toBe(1);
    expect(louQuerySql({ table: "tasks", columns: ["title"], limit: 500 }).limit).toBe(LOU_QUERY_ROWS);
  });

  it("does not compare a time, an id or a number with the word for nothing", () => {
    for (const value of ["null", "NULL", "none", " undefined "]) {
      expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "done_at", op: "=", value }] }), value).toBe(
        "To ask for rows with nothing there, use the op empty.",
      );
      expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "assigned_user_id", op: "!=", value }] }), value).toBe(
        "To ask for rows with nothing there, use the op empty.",
      );
    }
    // A text may be that word.
    expect(louQuerySql({ table: "tasks", columns: ["title"], where: [{ column: "title", op: "=", value: "none" }] }).query.values[0]).toBe("none");
  });

  it("reads a column named the way a condition names one", () => {
    expect(louQuerySql({ table: "tasks", columns: [{ column: "title" }, { column: "contact_id.name" }] }).names).toEqual({ followed_2: "contact_id.name", followed_4: "contact_id.phone_e164" });
    expect(refusal({ table: "tasks", columns: [{ column: "title", as: "x" }] })).toMatch(/^A column is named by its name alone/);
    // Or as its name, which is as plain. Whatever is inside is still a name on the list, and one name only.
    expect(louQuerySql({ table: "tasks", columns: [{ name: "title" }] }).query.text).toBe('select "title" from "tasks" limit $1');
    expect(refusal({ table: "tasks", columns: [{ name: "deleted_at" }] })).toMatch(/^There is no such column\./);
    expect(refusal({ table: "tasks", columns: [{ name: ["title"] }] })).toMatch(/^A column is named by its name alone/);
    expect(refusal({ table: "tasks", columns: [{ title: "title" }] })).toMatch(/^A column is named by its name alone/);
  });
});

describe("a day or a time the model wrote", () => {
  const where = (op: string, value: unknown, column = "created_at", zone = "America/Toronto") =>
    louQuerySql({ table: "tasks", columns: ["title"], where: [{ column, op, value }] }, zone).query;

  it("is read in the workspace's own time zone when it carries no offset", () => {
    // Nine in the morning in Toronto on a summer day is 13:00 in UTC, and on a winter day 14:00.
    expect(where(">=", "2027-05-27T09:00").values[0]).toBe("2027-05-27T13:00:00.000Z");
    expect(where(">=", "2027-01-27 09:00:00").values[0]).toBe("2027-01-27T14:00:00.000Z");
    expect(where(">=", "2027-05-27T09:00", "created_at", "Asia/Kolkata").values[0]).toBe("2027-05-27T03:30:00.000Z");
    // With an offset it is the instant it says, whatever the workspace's zone.
    expect(where(">=", "2027-05-27T09:00:00-04:00").values[0]).toBe("2027-05-27T13:00:00.000Z");
    expect(where(">=", "2027-05-27T13:00:00Z").values[0]).toBe("2027-05-27T13:00:00.000Z");
    // The night the clocks go forward has no 2:30. It is still read as one instant of that night.
    expect(where(">=", "2027-03-14T02:30").values[0]).toBe("2027-03-14T06:30:00.000Z");
  });

  it("means the whole day when it is a day alone, from where that day begins here", () => {
    const start = "2027-05-27T04:00:00.000Z";
    const next = "2027-05-28T04:00:00.000Z";
    expect(where("=", "2027-05-27").text).toContain('("created_at" >= $1 and "created_at" < $2)');
    expect(where("=", "2027-05-27").values.slice(0, 2)).toEqual([start, next]);
    expect([where(">=", "2027-05-27").text, where(">=", "2027-05-27").values[0]]).toEqual(['select "title" from "tasks" where "created_at" >= $1 limit $2', start]);
    expect([where("<", "2027-05-27").text, where("<", "2027-05-27").values[0]]).toEqual(['select "title" from "tasks" where "created_at" < $1 limit $2', start]);
    // On or before a day takes the whole of that day, and after a day starts with the next one.
    expect([where("<=", "2027-05-27").text, where("<=", "2027-05-27").values[0]]).toEqual(['select "title" from "tasks" where "created_at" < $1 limit $2', next]);
    expect([where(">", "2027-05-27").text, where(">", "2027-05-27").values[0]]).toEqual(['select "title" from "tasks" where "created_at" >= $1 limit $2', next]);
    // The day the clocks change is an hour short, and still one day.
    expect(where("=", "2027-03-14").values.slice(0, 2)).toEqual(["2027-03-14T05:00:00.000Z", "2027-03-15T04:00:00.000Z"]);
  });

  it("finds a task due on that day, with a time or without one", () => {
    const due = where("=", "2027-05-27", "due_at");
    expect(due.text).toContain('(("due_at" >= $1 and "due_at" < $2) or "due_on" = $3::date)');
    expect(due.values.slice(0, 3)).toEqual(["2027-05-27T04:00:00.000Z", "2027-05-28T04:00:00.000Z", "2027-05-27"]);
    expect(where("<", "2027-05-28", "due_at").text).toContain('("due_at" < $1 or "due_on" < $2::date)');
    expect(where("<=", "2027-05-27", "due_at").text).toContain('("due_at" < $1 or "due_on" <= $2::date)');
    expect(where(">", "2027-05-27", "due_at").text).toContain('("due_at" >= $1 or "due_on" > $2::date)');
  });

  it("is compared as a day with a column that holds days", () => {
    expect(where("=", "2027-05-27", "occurrence_on").text).toContain('"occurrence_on" = $1::date');
    // Half past eleven at night in UTC is still the 26th in Toronto.
    expect(where("=", "2027-05-27T03:30:00Z", "occurrence_on").values[0]).toBe("2027-05-26");
    expect(where("=", "2027-05-27T09:00", "occurrence_on").values[0]).toBe("2027-05-27");
  });

  it("is refused when it is neither, and is never guessed at", () => {
    const takes = /^A time is written like 2027-03-15T09:00 and a day like 2027-03-15\./;
    for (const value of ["next week", "tomorrow", "2027-02-31", "2027-13-01", "2027-05-27T25:00", "27/05/2027", "May 27", 1_800_000_000, true, ""]) {
      expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "created_at", op: ">=", value }] }), JSON.stringify(value)).toMatch(takes);
    }
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "created_at", op: "!=", value: "2027-05-27" }] })).toBe(
      "To leave a whole day out, ask for what is before it and for what is after it.",
    );
    expect(refusal({ table: "tasks", columns: ["title"], where: [{ column: "created_at", op: "in", value: ["2027-05-27"] }] })).toBe(
      "Compare a time with =, <, <=, > or >=.",
    );
  });
});

describe("a request as it is understood", () => {
  it("is one plain form, however it was written", () => {
    expect(
      louQueryUnderstood(
        {
          table: "tasks",
          columns: [" title ", { column: "due_on" }, "[contact_id.name]"],
          where: [
            { column: "done_at", op: "empty", value: "false" },
            { column: "due_at", op: "<", value: "2027-05-28" },
            { column: "created_at", op: ">=", value: "2027-05-27T09:00" },
            { column: "priority", op: "in", value: ["high", "urgent"] },
          ],
          order: [{ column: "created_at", descending: "true" }],
          limit: "5",
          count: null,
          count_by: null,
        },
        "America/Toronto",
      ),
    ).toEqual({
      table: "tasks",
      columns: ["title", "due_at", "contact_id.name"],
      where: [
        { column: "done_at", op: "empty", value: false },
        { column: "due_at", op: "<", value: "2027-05-28" },
        { column: "created_at", op: ">=", value: "2027-05-27T13:00:00.000Z" },
        { column: "priority", op: "in", value: ["high", "urgent"] },
      ],
      order: [{ column: "created_at", descending: true }],
      limit: 5,
    });
    expect(louQueryUnderstood({ table: "tasks", count: "true", columns: ["title"] })).toEqual({ table: "tasks", count: true });
    expect(louQueryUnderstood({ table: "tasks", count_by: "priority", count: true })).toEqual({ table: "tasks", count_by: "priority" });
  });

  it("is understood the same when it is read a second time, and writes the same select", () => {
    const asked = {
      table: "tasks",
      columns: ["title", "due_on"],
      where: [{ column: "due_at", op: "=", value: "2027-05-27" }, { column: "done_at", op: "empty" }],
      order: [{ column: "due_at", descending: "false" }],
    };
    const once = louQueryUnderstood(asked, "America/Toronto");
    expect(louQueryUnderstood(once, "America/Toronto")).toEqual(once);
    expect(louQuerySql(once, "America/Toronto")).toEqual(louQuerySql(asked, "America/Toronto"));
  });

  it("is what the tool hands back as understood, so what is kept is what ran", () => {
    expect(louQueryTool.understood?.({ table: "tasks", count: "true" }, { reader: answering([]).reader, timezone: "America/Toronto" })).toEqual({
      table: "tasks",
      count: true,
    });
  });
});
