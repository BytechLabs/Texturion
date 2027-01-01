import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LouLedger } from "./lou-facts";
import follows from "./lou-follows.json";
import { LOU_OPERATIONS } from "./lou-operations";
import {
  LOU_FIELD_TABLES,
  LOU_FIELDS_NOT_YET,
  LOU_FOLLOWS_AN_ANSWER,
  LOU_PATH_TABLES,
  LOU_PROPOSAL_REFUSALS,
  LOU_PROPOSALS_AT_ONCE,
  louChangeSize,
  louFollowOnce,
  louIsCustomerOf,
  louJoinProposals,
  louPathRows,
  louResolveChange,
} from "./lou-proposals";
import type { LouFollow } from "./lou-proposals";
import readable from "./lou-readable.json";

/** Sample ids, each plainly made up. */
const TASK_1 = "aaaaaaaa-0000-4000-8000-000000000001";
const TASK_2 = "aaaaaaaa-0000-4000-8000-000000000002";
const CONTACT_1 = "bbbbbbbb-0000-4000-8000-000000000001";
const MEMBER_1 = "cccccccc-0000-4000-8000-000000000001";
const USER_1 = "dddddddd-0000-4000-8000-000000000001";
const USER_ME = "dddddddd-0000-4000-8000-00000000000e";
const TAG_1 = "eeeeeeee-0000-4000-8000-000000000001";
const CONVERSATION_1 = "ffffffff-0000-4000-8000-000000000001";

const WHO = { role: "owner", userId: USER_ME } as const;

/** L1 two tasks, L2 one crew member, L3 one customer, L4 a count, L5 one tag, L6 a profile, L7 a conversation. */
function ledger(): LouLedger {
  const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
  made.record("query", { table: "tasks", columns: ["title", "description"] }, {
    rows: [{ title: "Change the filters", description: "Bring two" }, { title: "Check the pump", description: null }],
    more: false,
    ids: [TASK_1, TASK_2],
  });
  made.record("query", { table: "company_members", columns: ["role"] }, { rows: [{ role: "member" }], more: false, ids: [MEMBER_1] });
  made.record("query", { table: "contacts", columns: ["name"] }, { rows: [{ name: "Sam Example" }], more: false, ids: [CONTACT_1] });
  made.record("query", { table: "tasks", count: true }, { count: 2 });
  made.record("query", { table: "tags", columns: ["name"] }, { rows: [{ name: "Spring" }], more: false, ids: [TAG_1] });
  made.record("query", { table: "profiles", columns: ["display_name"] }, { rows: [{ display_name: "Alex" }], more: false, ids: [USER_1] });
  made.record("query", { table: "conversations", columns: ["status"] }, { rows: [{ status: "open" }], more: false, ids: [CONVERSATION_1] });
  return made;
}

/** What rows point at, as the database would say. Every read is noted. */
function following(reads: string[] = []): LouFollow {
  const held: Record<string, string | null> = {
    [`company_members ${MEMBER_1} user_id`]: USER_1,
    [`tasks ${TASK_1} contact_id`]: CONTACT_1,
    [`tasks ${TASK_2} contact_id`]: null,
  };
  return (table, id, column) => {
    const key = `${table} ${id} ${column}`;
    reads.push(key);
    return Promise.resolve(Object.hasOwn(held, key) ? (held[key] ?? null) : null);
  };
}

const resolve = (change: Parameters<typeof louResolveChange>[0], reads?: string[]) => louResolveChange(change, ledger(), WHO, following(reads));

describe("a record is named by the row it was looked up as", () => {
  it("fills in a task and the person it goes to", async () => {
    const reads: string[] = [];
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.2" }, body: { assigned_user_id: "L2.1" } }, reads);
    expect(made).toEqual({
      ok: true,
      proposals: [
        { op: "PATCH /v1/tasks/:id", ids: { id: TASK_2 }, body: { assigned_user_id: USER_1 }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false },
      ],
    });
    expect(reads).toEqual([`company_members ${MEMBER_1} user_id`]);
  });

  it("takes me for the person asking, and a profile for whose it is, with nothing read", async () => {
    const reads: string[] = [];
    const mine = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assignee_ids: ["me", "L6.1"] } }, reads);
    expect(mine).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1 }, body: { assignee_ids: [USER_ME, USER_1] } }] });
    expect(reads).toEqual([]);
  });

  it("me is a person and nothing else", async () => {
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "me" }, body: { title: "Check the pump" } })).resolves.toEqual({ ok: false, why: "not_a_row" });
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "me" } })).resolves.toEqual({ ok: false, why: "not_a_row" });
    // Where words go, it is a word.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "me" } })).resolves.toMatchObject({ ok: true, proposals: [{ body: { title: "me" } }] });
  });

  it("names the record a row points at, and the server reads which", async () => {
    const reads: string[] = [];
    const made = await resolve({ op: "POST /v1/tasks", body: { title: "Change the filters", contact_id: "L1.1.contact_id" } }, reads);
    expect(made).toMatchObject({ ok: true, proposals: [{ op: "POST /v1/tasks", ids: {}, body: { title: "Change the filters", contact_id: CONTACT_1 } }] });
    expect(reads).toEqual([`tasks ${TASK_1} contact_id`]);
  });

  it("copies a row's own value where words go", async () => {
    const made = await resolve({ op: "POST /v1/tasks", body: { title: "L1.2.title" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { title: "Check the pump" } }] });
  });

  it("makes one request for each row of a lookup, each from its own row", async () => {
    const reads: string[] = [];
    const made = await resolve(
      { op: "POST /v1/tasks", body: { title: "L1.*.title", description: "L1.*.description", contact_id: "L1.*.contact_id", assigned_user_id: "me" } },
      reads,
    );
    expect(made).toMatchObject({
      ok: true,
      proposals: [
        { body: { title: "Change the filters", description: "Bring two", contact_id: CONTACT_1, assigned_user_id: USER_ME } },
        { body: { title: "Check the pump", assigned_user_id: USER_ME } },
      ],
    });
    // What the second task does not have is not sent, so the new one has none either, and the request says which.
    const second = made.ok ? made.proposals[1] : undefined;
    expect(Object.keys(second?.body as object).toSorted()).toEqual(["assigned_user_id", "title"]);
    expect(second?.leftOut).toEqual(["contact_id", "description"]);
    expect(made.ok ? made.proposals[0]?.leftOut : null).toEqual([]);
    expect(reads).toEqual([`tasks ${TASK_1} contact_id`, `tasks ${TASK_2} contact_id`]);
  });

  it("one press each row for a path id too", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.1" } }, []);
    expect(made).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1 } }, { ids: { id: TASK_2 } }] });
  });

  it("reads who a crew member is once for a whole set", async () => {
    const reads: string[] = [];
    await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.1" } }, reads);
    expect(reads).toEqual([`company_members ${MEMBER_1} user_id`]);
  });

  it("a set of tasks is a list of rows of tasks", async () => {
    const made = await resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1", "L1.2"], assigned_user_id: "me" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { ids: [TASK_1, TASK_2] }, press: "careful" }] });
    await expect(resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1", "L3.1"], assigned_user_id: "me" } })).resolves.toEqual({
      ok: false,
      why: "wrong_kind_of_row",
    });
  });

  it("two ids of a path are each of their own table", async () => {
    const made = await resolve({ op: "DELETE /v1/conversations/:id/tags/:tag_id", ids: { id: "L7.1", tag_id: "L5.1" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ ids: { id: CONVERSATION_1, tag_id: TAG_1 }, body: null }] });
    await expect(resolve({ op: "DELETE /v1/conversations/:id/tags/:tag_id", ids: { id: "L5.1", tag_id: "L7.1" } })).resolves.toEqual({ ok: false, why: "wrong_kind_of_row" });
  });

  it("tells the press from what the request holds", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { due_at: "2026-03-12T14:00:00Z" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ reaches: ["visit_time"] }] });
  });
});

describe("what is refused", () => {
  it.each([
    ["an id typed into the path", { op: "PATCH /v1/tasks/:id", ids: { id: TASK_1 }, body: { title: "Check the pump" } }, "typed_an_id"],
    ["an id typed into the body", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: USER_1 } }, "typed_an_id"],
    ["an id typed among words", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: `see ${TASK_2}` } }, "typed_an_id"],
    ["an id typed in the query", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check" }, query: { at: TASK_2 } }, "typed_an_id"],
    ["an operation that is not in the list", { op: "DELETE /v1/company", ids: {}, body: null }, "no_such_operation"],
    ["an operation written another way", { op: "patch /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check" } }, "no_such_operation"],
    ["no operation", { ids: { id: "L1.1" } }, "no_such_operation"],
    ["a customer where a task goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L3.1" }, body: { title: "Check" } }, "wrong_kind_of_row"],
    ["a task where a customer goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.2" } }, "wrong_kind_of_row"],
    ["a customer where a person goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L3.1" } }, "wrong_kind_of_row"],
    ["a link that leads to another kind", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.1.conversation_id" } }, "wrong_kind_of_row"],
    ["a column that is no link", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.1.title" } }, "wrong_kind_of_row"],
    ["a row past the end", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.3" }, body: { title: "Check" } }, "not_a_row"],
    ["row nought", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.0" }, body: { title: "Check" } }, "not_a_row"],
    ["a lookup that was never made", { op: "PATCH /v1/tasks/:id", ids: { id: "L9.1" }, body: { title: "Check" } }, "not_a_row"],
    ["a count, which has no rows", { op: "PATCH /v1/tasks/:id", ids: { id: "L4.1" }, body: { title: "Check" } }, "not_a_row"],
    ["each row of a count", { op: "PATCH /v1/tasks/:id", ids: { id: "L4.*" }, body: { title: "Check" } }, "not_a_row"],
    ["a path id left out", { op: "PATCH /v1/tasks/:id", ids: {}, body: { title: "Check" } }, "not_a_row"],
    ["a path id the route does not take", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1", other: "L1.2" }, body: { title: "Check" } }, "not_a_row"],
    ["a list where one row goes", { op: "PATCH /v1/tasks/:id", ids: { id: ["L1.1"] }, body: { title: "Check" } }, "not_a_row"],
    ["a row where words go", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "L1.2" } }, "not_a_row"],
    ["a value the row does not hold", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "L1.2.priority" } }, "not_a_row"],
    ["the rows of two lookups", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.*" } }, "rows_of_two_lookups"],
    ["a path id Lou cannot name yet", { op: "DELETE /v1/tasks/:id/checklist/:lineId", ids: { id: "L1.1", lineId: "L1.2" } }, "cannot_name_that_yet"],
    ["what only the person can say", { op: "POST /v1/contacts", body: { name: "Sam Example", consent_attested: true } }, "not_lous"],
    ["what Lou may not set", { op: "POST /v1/tasks/bulk", body: { action: "mark_done", filter: { status: "open" } } }, "not_lous"],
  ] as const)("%s", async (_name, change, why) => {
    const reads: string[] = [];
    await expect(resolve(change, reads)).resolves.toEqual({ ok: false, why });
    expect(reads).toEqual([]);
  });

  it("what the route would not take, in the route's own words", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { priority: "soonish" } });
    expect(made).toMatchObject({ ok: false, why: "not_valid" });
    expect(made.ok ? [] : made.problems).not.toEqual([]);
  });

  it("a crew member the server cannot find is nobody", async () => {
    const made = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L2.1" } }, ledger(), WHO, () => Promise.resolve(null));
    expect(made).toEqual({ ok: false, why: "not_a_row" });
  });

  it("a path id that points at nothing is no record", async () => {
    // L1.2 has no customer, so nothing can be said about that customer.
    const made = await resolve({ op: "PATCH /v1/contacts/:id", ids: { id: "L1.2.contact_id" }, body: { name: "Sam Example" } });
    expect(made).toEqual({ ok: false, why: "not_a_row" });
  });

  it("a role that may not do it has no such operation", async () => {
    const made = await louResolveChange({ op: "PUT /v1/dispatch/shifts", body: {} }, ledger(), { role: "read_only", userId: USER_ME }, following());
    expect(made).toEqual({ ok: false, why: "no_such_operation" });
  });

  it("more rows than one answer may propose", async () => {
    const many = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    const count = LOU_PROPOSALS_AT_ONCE + 1;
    many.record("query", { table: "tasks", columns: ["title"] }, {
      rows: Array.from({ length: count }, (_none, at) => ({ title: `Task ${at}` })),
      more: false,
      ids: Array.from({ length: count }, (_none, at) => `aaaaaaaa-0000-4000-8000-${String(at).padStart(12, "0")}`),
    });
    const made = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "me" } }, many, WHO, following());
    expect(made).toEqual({ ok: false, why: "too_many" });
  });

  it("a search's rows name no record to change", async () => {
    const found = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    found.record("search", { query: "filters" }, { found: [{ kind: "task", words: "Change the filters" }] });
    const made = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check" } }, found, WHO, following());
    expect(made).toEqual({ ok: false, why: "not_a_row" });
  });

  it("a row is a record only where a query read rows of one table", async () => {
    const odd = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    // Neither of these names a record, even if an id came back beside it.
    odd.record("search", { query: "filters", table: "tasks" }, { found: [{ kind: "task", words: "Change the filters" }], ids: [TASK_1] });
    odd.record("query", { table: "tasks", count_by: "priority" }, { rows: [{ value: "high", count: 2 }], more: false, ids: [TASK_2] });
    for (const row of ["L1.1", "L2.1", "L1.*", "L2.*"]) {
      const made = louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: row }, body: { title: "Check" } }, odd, WHO, following());
      await expect(made, row).resolves.toEqual({ ok: false, why: "not_a_row" });
    }
  });

  it("keeps the request as the route read it, not as it was written", async () => {
    // The route trims a title and gives a snooze its kind. What is pressed later is what the route would act on.
    const titled = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "  Check the pump  " } });
    expect(titled.ok ? titled.proposals[0]?.body : null).toEqual({ title: "Check the pump" });
    const snoozed = await resolve({ op: "POST /v1/conversations/:id/snooze", ids: { id: "L7.1" }, body: { until: "2026-03-12T10:00:00-04:00" } });
    expect(snoozed.ok ? snoozed.proposals[0]?.body : null).toEqual({ until: "2026-03-12T10:00:00-04:00", kind: "snooze" });
    // And what the route would not take at all is refused, not dropped.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check the pump", not_a_field: 1 } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
  });

  it("says why in fixed words that hold nothing of the request", () => {
    for (const words of Object.values(LOU_PROPOSAL_REFUSALS)) {
      expect(words).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/u);
      expect(words.length).toBeLessThan(200);
    }
  });
});

describe("every id a request can hold is one the server fills in", () => {
  const tables = new Set(Object.keys(readable));
  const SETS = new Set(["tasks", "contacts", "conversations"]);

  /** Every field of a schema that takes an id, with the name it stands under. */
  function idFields(shape: unknown, name: string, into: Set<string>): void {
    if (Array.isArray(shape)) {
      for (const inner of shape) idFields(inner, name, into);
      return;
    }
    if (typeof shape !== "object" || shape === null) return;
    const one = shape as Record<string, unknown>;
    if (one.format === "uuid") into.add(name);
    for (const [key, inner] of Object.entries(one)) {
      if (key === "properties" && typeof inner === "object" && inner !== null) {
        for (const [field, sub] of Object.entries(inner)) idFields(sub, field, into);
      } else {
        idFields(inner, name, into);
      }
    }
  }

  it("every field that takes an id names its table, or is on the list of what Lou cannot fill yet", () => {
    const unknown: string[] = [];
    for (const operation of LOU_OPERATIONS) {
      const first = operation.op.split(" ")[1]?.split("/")[2] ?? "";
      const fields = new Set<string>();
      for (const schema of [operation.body, operation.query]) {
        if (schema !== null) idFields(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), "(the whole body)", fields);
      }
      for (const field of fields) {
        const known = Object.hasOwn(LOU_FIELD_TABLES, field) || (field === "ids" && SETS.has(first)) || LOU_FIELDS_NOT_YET.includes(field);
        if (!known) unknown.push(`${operation.op} ${field}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it("no field is on both lists", () => {
    expect(LOU_FIELDS_NOT_YET.filter((field) => Object.hasOwn(LOU_FIELD_TABLES, field))).toEqual([]);
  });

  it("every table named is one Lou reads, with an id of its own", () => {
    const named = [...Object.values(LOU_FIELD_TABLES), ...Object.values(LOU_PATH_TABLES).flatMap((ids) => Object.values(ids))].filter((table) => table !== "a person");
    for (const table of named) {
      expect(tables.has(table), table).toBe(true);
      expect(Object.hasOwn((readable as Record<string, Record<string, string>>)[table] ?? {}, "id"), table).toBe(true);
    }
  });

  it("a person is found through the links the database declares", () => {
    expect((follows as Record<string, Record<string, string>>).company_members?.user_id).toBe("profiles.user_id");
  });

  it("the routes whose path Lou cannot name yet are exactly these", () => {
    const cannot = LOU_OPERATIONS.filter((operation) => {
      const segments = (operation.op.split(" ")[1] ?? "").split("/").slice(2);
      const ids = LOU_PATH_TABLES[segments[0] ?? ""] ?? {};
      return segments.some((part) => part.startsWith(":") && !Object.hasOwn(ids, part.slice(1)));
    }).map((operation) => operation.op);
    expect(cannot).toEqual([
      "DELETE /v1/blocked-senders/:id",
      "PATCH /v1/tasks/:id/photos/:noteId",
      "PATCH /v1/tasks/:id/checklist/:lineId",
      "DELETE /v1/tasks/:id/checklist/:lineId",
    ]);
  });

  it("an id is never copied where words go, whatever the row holds", async () => {
    const held = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    held.record("query", { table: "tasks", columns: ["title", "contact_id", "contact_id.name"] }, {
      rows: [{ title: TASK_2, contact_id: CONTACT_1, "contact_id.name": "Sam Example" }],
      more: false,
      ids: [TASK_1],
    });
    const copy = (from: string) => louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: from } }, held, WHO, following());
    await expect(copy("L1.1.contact_id")).resolves.toEqual({ ok: false, why: "not_a_row" });
    await expect(copy("L1.1.title")).resolves.toEqual({ ok: false, why: "not_a_row" });
    await expect(copy("L1.1.contact_id.name")).resolves.toMatchObject({ ok: true, proposals: [{ body: { title: "Sam Example" } }] });
  });

  it("each id of each route's path is of exactly this table", () => {
    const told = Object.fromEntries(
      LOU_OPERATIONS.filter((operation) => operation.op.includes(":")).map((operation) => [
        operation.op,
        Object.entries(louPathRows(operation.op)).map(([name, row]) => `${name}=${"row_of" in row ? row.row_of : "?"}`).join(" "),
      ]),
    );
    expect(told).toEqual({
      "DELETE /v1/attachments/:id": "id=attachments",
      "DELETE /v1/blocked-senders/:id": "id=?",
      "DELETE /v1/calls/:id": "id=calls",
      "DELETE /v1/contacts/:id": "id=contacts",
      "DELETE /v1/contacts/:id/addresses/:addressId": "id=contacts addressId=contact_addresses",
      "DELETE /v1/contacts/:id/phones/:phoneId": "id=contacts phoneId=contact_phones",
      "DELETE /v1/contacts/:id/tags/:tag_id": "id=contacts tag_id=tags",
      "DELETE /v1/conversations/:id": "id=conversations",
      "DELETE /v1/conversations/:id/snooze": "id=conversations",
      "DELETE /v1/conversations/:id/tags/:tag_id": "id=conversations tag_id=tags",
      "DELETE /v1/messages/:id": "id=messages",
      "DELETE /v1/planner/time-off/:id": "id=member_time_off",
      "DELETE /v1/quotes/:id": "id=quotes",
      "DELETE /v1/scheduled-messages/:id": "id=scheduled_messages",
      "DELETE /v1/tags/:id": "id=tags",
      "DELETE /v1/tasks/:id": "id=tasks",
      "DELETE /v1/tasks/:id/checklist/:lineId": "id=tasks lineId=?",
      "DELETE /v1/tasks/:id/comments/:commentId": "id=tasks commentId=task_comments",
      "DELETE /v1/tasks/:id/links/:otherId": "id=tasks otherId=tasks",
      "DELETE /v1/tasks/:id/photos/share": "id=tasks",
      "DELETE /v1/tasks/:id/tags/:tag_id": "id=tasks tag_id=tags",
      "DELETE /v1/templates/:id": "id=templates",
      "PATCH /v1/contacts/:id": "id=contacts",
      "PATCH /v1/contacts/:id/addresses/:addressId": "id=contacts addressId=contact_addresses",
      "PATCH /v1/conversations/:id": "id=conversations",
      "PATCH /v1/lead-sources/:id": "id=lead_sources",
      "PATCH /v1/messages/:id": "id=messages",
      "PATCH /v1/quotes/:id": "id=quotes",
      "PATCH /v1/scheduled-messages/:id": "id=scheduled_messages",
      "PATCH /v1/tags/:id": "id=tags",
      "PATCH /v1/tasks/:id": "id=tasks",
      "PATCH /v1/tasks/:id/checklist/:lineId": "id=tasks lineId=?",
      "PATCH /v1/tasks/:id/comments/:commentId": "id=tasks commentId=task_comments",
      "PATCH /v1/tasks/:id/photos/:noteId": "id=tasks noteId=?",
      "PATCH /v1/templates/:id": "id=templates",
      "POST /v1/contacts/:id/addresses": "id=contacts",
      "POST /v1/contacts/:id/merge": "id=contacts",
      "POST /v1/contacts/:id/phones": "id=contacts",
      "POST /v1/contacts/:id/phones/:phoneId/make-primary": "id=contacts phoneId=contact_phones",
      "POST /v1/contacts/:id/tags": "id=contacts",
      "POST /v1/contacts/:id/unmerge": "id=contacts",
      "POST /v1/conversations/:id/notes": "id=conversations",
      "POST /v1/conversations/:id/payment-requests": "id=conversations",
      "POST /v1/conversations/:id/payments": "id=conversations",
      "POST /v1/conversations/:id/snooze": "id=conversations",
      "POST /v1/conversations/:id/tags": "id=conversations",
      "POST /v1/messages/:id/retry": "id=messages",
      "POST /v1/payment-requests/:id/cancel": "id=payment_requests",
      "POST /v1/payment-requests/:id/paid": "id=payment_requests",
      "POST /v1/payment-requests/:id/remind": "id=payment_requests",
      "POST /v1/payment-requests/:id/unpaid": "id=payment_requests",
      "POST /v1/quotes/:id/decline": "id=quotes",
      "POST /v1/quotes/:id/remind": "id=quotes",
      "POST /v1/quotes/:id/send": "id=quotes",
      "POST /v1/quotes/:id/undo-acceptance": "id=quotes",
      "POST /v1/quotes/:id/withdraw": "id=quotes",
      "POST /v1/scheduled-messages/:id/restore": "id=scheduled_messages",
      "POST /v1/tags/:id/merge": "id=tags",
      "POST /v1/tasks/:id/checklist": "id=tasks",
      "POST /v1/tasks/:id/comments": "id=tasks",
      "POST /v1/tasks/:id/links": "id=tasks",
      "POST /v1/tasks/:id/photos/send": "id=tasks",
      "POST /v1/tasks/:id/photos/share": "id=tasks",
      "POST /v1/tasks/:id/tags": "id=tasks",
      "PUT /v1/tasks/:id/confirmation": "id=tasks",
      "PUT /v1/tasks/:id/reminders": "id=tasks",
    });
  });

  it("a list whose rows all hold nothing is refused, for an empty list takes everybody off", async () => {
    // The second task points at no customer and at nobody, so the list would come out empty.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assignee_ids: ["L1.2.assigned_user_id"] } })).resolves.toEqual({
      ok: false,
      why: "list_came_to_nothing",
    });
    await expect(
      resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1"], assignee_ids: ["L1.2.assigned_user_id", "L1.1.assigned_user_id"] } }),
    ).resolves.toEqual({ ok: false, why: "list_came_to_nothing" });
  });

  it("a list of copied words that all came to nothing is refused too, before the route reads it", async () => {
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { words: ["L1.2.description"] } })).resolves.toEqual({
      ok: false,
      why: "list_came_to_nothing",
    });
  });

  it("what is left out inside a field is said by the field it stands in", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { address: { street: "L1.2.description", city: "L1.1.description" } } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { address: { city: "Bring two" } }, leftOut: ["address"] }] });
  });

  it("a list that keeps some of its rows says which field lost one", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assignee_ids: ["L2.1", "L1.2.assigned_user_id"] } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { assignee_ids: [USER_1] }, leftOut: ["assignee_ids"] }] });
  });

  it("an empty list a model wrote itself is sent, as null is", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assignee_ids: [] } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { assignee_ids: [] }, leftOut: [] }] });
  });

  it("says when the lookup a set runs over had more rows than were handed over", async () => {
    const cut = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    cut.record("query", { table: "tasks", columns: ["title"] }, { rows: [{ title: "Change the filters" }], more: true, ids: [TASK_1] });
    const made = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { priority: "high" } }, cut, WHO, following());
    expect(made).toMatchObject({ ok: true, proposals: [{ more: true }] });
    // One row named by itself is that row and no set.
    const one = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { priority: "high" } }, cut, WHO, following());
    expect(one).toMatchObject({ ok: true, proposals: [{ more: false }] });
  });

  it("to empty a field a model writes null itself, and that is sent", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: null } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { assigned_user_id: null } }] });
  });
});

describe("how much one answer reads", () => {
  it("how many requests a change stands for is told with nothing read", () => {
    expect(louChangeSize({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.1" } }, ledger())).toBe(2);
    expect(louChangeSize({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.2" }, body: { title: "L1.2.title" } }, ledger())).toBe(1);
    expect(louChangeSize({ op: "POST /v1/tasks", body: { title: "L1.*.title", contact_id: "L3.*" } }, ledger())).toBe("rows_of_two_lookups");
    expect(louChangeSize({ op: "POST /v1/tasks", body: { title: "L9.*.title" } }, ledger())).toBe("not_a_row");
  });

  it("a link is read once in an answer, however many changes name it", async () => {
    const reads: string[] = [];
    const once = louFollowOnce(following(reads));
    await expect(once("company_members", MEMBER_1, "user_id")).resolves.toBe(USER_1);
    await expect(once("company_members", MEMBER_1, "user_id")).resolves.toBe(USER_1);
    expect(reads).toEqual([`company_members ${MEMBER_1} user_id`]);
  });

  it("past the most an answer may read, the change is refused and nothing more is read", async () => {
    const reads: string[] = [];
    const once = louFollowOnce(following(reads), 1);
    const change = { op: "POST /v1/tasks", body: { title: "L1.*.title", contact_id: "L1.*.contact_id" } };
    await expect(louResolveChange(change, ledger(), WHO, once)).resolves.toEqual({ ok: false, why: "too_much_reading" });
    expect(reads).toEqual([`tasks ${TASK_1} contact_id`]);
    // What was read before is still answered.
    await expect(once("tasks", TASK_1, "contact_id")).resolves.toBe(CONTACT_1);
    expect(LOU_FOLLOWS_AN_ANSWER).toBe(100);
  });

  it("a task's customer is its own or its conversation's, and no other link is read that way", () => {
    expect(louIsCustomerOf("tasks", "contact_id")).toBe(true);
    expect(louIsCustomerOf("calls", "contact_id")).toBe(true);
    expect(louIsCustomerOf("tasks", "conversation_id")).toBe(false);
    expect(louIsCustomerOf("contact_addresses", "contact_id")).toBe(false);
    expect(louIsCustomerOf("conversations", "contact_id")).toBe(false);
    expect(louIsCustomerOf("nothing", "contact_id")).toBe(false);
  });
});

describe("two changes to one record as one request", () => {
  const change = async (body: Record<string, unknown>, op = "PATCH /v1/tasks/:id") => {
    const made = await resolve({ op, ids: { id: "L1.1" }, body });
    if (!made.ok || made.proposals[0] === undefined) throw new Error("the sample change was refused");
    return made.proposals[0];
  };

  it("what the later sets wins, what only the earlier set stays, and the route's schema reads it again", async () => {
    const joined = louJoinProposals(await change({ title: "Change the filters", priority: "high" }), await change({ priority: "low" }), "owner");
    expect(joined).toEqual({
      op: "PATCH /v1/tasks/:id",
      ids: { id: TASK_1 },
      body: { title: "Change the filters", priority: "low" },
      query: null,
      press: "crew_change",
      reaches: [],
      leftOut: [],
      more: false,
    });
  });

  it("tells the press from the one request", async () => {
    const joined = louJoinProposals(await change({ priority: "high" }), await change({ due_at: "2026-03-12T14:00:00Z" }), "owner");
    expect(joined).toMatchObject({ reaches: ["visit_time"] });
    // Whichever came first.
    const other = louJoinProposals(await change({ due_at: "2026-03-12T14:00:00Z" }), await change({ priority: "high" }), "owner");
    expect(other).toMatchObject({ body: { priority: "high", due_at: "2026-03-12T14:00:00Z" }, reaches: ["visit_time"] });
  });

  it("a field the later change wrote is no longer left out, and one it did not write still is", async () => {
    const earlier = { ...(await change({ priority: "high" })), leftOut: ["contact_id", "description"] };
    const later = { ...(await change({ description: "Bring two" })), leftOut: ["title"], more: true };
    expect(louJoinProposals(earlier, later, "owner")).toMatchObject({ leftOut: ["contact_id", "title"], more: true });
    expect(louJoinProposals({ ...earlier, more: true }, { ...later, more: false }, "owner")).toMatchObject({ more: true });
    expect(louJoinProposals(earlier, { ...later, more: false }, "owner")).toMatchObject({ more: false });
  });

  it("only a PATCH of the same route joins, and only for a role that may do it", async () => {
    const confirmed = await change({ confirmed: true }, "PUT /v1/tasks/:id/confirmation");
    expect(louJoinProposals(confirmed, confirmed, "owner")).toBeNull();
    const task = await change({ priority: "high" });
    expect(louJoinProposals({ ...task, op: "PATCH /v1/contacts/:id" }, task, "owner")).toBeNull();
    expect(louJoinProposals(task, task, "bookkeeper")).toBeNull();
    expect(louJoinProposals({ ...task, body: null }, task, "owner")).toBeNull();
  });

  it("is nothing where the route would not take both together", () => {
    // A checklist line is reworded or ticked, one at a time.
    const line = { op: "PATCH /v1/tasks/:id/checklist/:lineId", ids: { id: TASK_1, lineId: TASK_2 }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false } as const;
    expect(louJoinProposals({ ...line, body: { text: "Bring two" } }, { ...line, body: { done: true } }, "owner")).toBeNull();
    expect(louJoinProposals({ ...line, body: { done: false } }, { ...line, body: { done: true } }, "owner")).toMatchObject({ body: { done: true } });
  });
});
