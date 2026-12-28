import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LouLedger } from "./lou-facts";
import follows from "./lou-follows.json";
import { LOU_OPERATIONS } from "./lou-operations";
import {
  LOU_FIELD_TABLES,
  LOU_FIELDS_NOT_YET,
  LOU_PATH_TABLES,
  LOU_PROPOSAL_REFUSALS,
  LOU_PROPOSALS_AT_ONCE,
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
      proposals: [{ op: "PATCH /v1/tasks/:id", ids: { id: TASK_2 }, body: { assigned_user_id: USER_1 }, query: null, press: "crew_change", reaches: [] }],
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
    // What the second task does not have is not sent, so the new one has none either.
    const second = made.ok ? made.proposals[1]?.body : null;
    expect(Object.keys(second as object).toSorted()).toEqual(["assigned_user_id", "title"]);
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

  it("to empty a field a model writes null itself, and that is sent", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: null } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { assigned_user_id: null } }] });
  });
});
