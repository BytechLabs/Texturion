import { describe, expect, it } from "vitest";
import { z } from "zod";

import snapshot from "../test/schema-snapshot.json";
import { louCardRefusal } from "./lou-card";
import { LouLedger } from "./lou-facts";
import follows from "./lou-follows.json";
import { LOU_OPERATIONS, louCheckRequest, louOperation, louRequestShape, louTyped } from "./lou-operations";
import type { LouOperation } from "./lou-operations";
import { louOwnIdColumn } from "./lou-query";
import {
  LOU_FIELD_TABLES,
  LOU_FIELDS_NOT_YET,
  LOU_FOLLOWS_AN_ANSWER,
  LOU_HELD_PARTS,
  LOU_NEVER_ONESELF,
  LOU_NOT_OVER,
  LOU_ONCE_ONLY,
  LOU_ONE_THING,
  LOU_ONLY_WHILE,
  LOU_OWN_OR_ROLE,
  LOU_PATCH_VALUES,
  LOU_PATH_TABLES,
  LOU_PROPOSAL_REFUSALS,
  LOU_PROPOSALS_AT_ONCE,
  LOU_REACH,
  LOU_STILL_ON_THE_TEAM,
  LOU_UP_TO_THE_PROPOSAL,
  louChangeSize,
  louDropped,
  louFollowOnce,
  louIsCustomerOf,
  louJoinProposals,
  louKeptAs,
  louNamedTwice,
  louPathRows,
  louPathTables,
  louResolveChange,
  louRowsShape,
  louSets,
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
      // The rows it named, each once and as Lou writes a row: they are on its card.
      used: ["L1.2", "L2.1"],
    });
    expect(reads).toEqual([`company_members ${MEMBER_1} user_id`]);
    // "me" and a typed value name no lookup.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.2" }, body: { assigned_user_id: "me", title: "New" } })).resolves.toMatchObject({ ok: true, used: ["L1.2"] });
  });

  it("takes me for the person asking, and a profile for whose it is, with nothing read", async () => {
    const reads: string[] = [];
    const mine = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assignee_ids: ["me", "L6.1"] } }, reads);
    expect(mine).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1 }, body: { assignee_ids: [USER_ME, USER_1] } }] });
    expect(reads).toEqual([]);
  });

  it("me is a person and nothing else", async () => {
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "me" }, body: { title: "Check the pump" } })).resolves.toMatchObject({ ok: false, why: "not_a_row" });
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "me" } })).resolves.toMatchObject({ ok: false, why: "not_a_row" });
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
    const made = await resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1", "L1.2"], target_user_id: "me" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ body: { ids: [TASK_1, TASK_2] }, press: "careful" }] });
    await expect(resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1", "L3.1"], target_user_id: "me" } })).resolves.toEqual({
      ok: false,
      why: "wrong_kind_of_row",
      at: "ids",
      takes: "It takes a row of tasks, such as L1.2.",
    });
  });

  it("refuses a request where the route would drop a field Lou wrote, and says which", async () => {
    // The bulk route is not strict: it reads what it knows and drops the rest, so nobody would be assigned.
    const made = await resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1"], assigned_user_id: "me" } });
    expect(made).toEqual({ ok: false, why: "not_valid", problems: ["body.assigned_user_id: this operation does not take it as written here"] });
    // What it names is a field's name, never a value.
    expect(JSON.stringify(made)).not.toContain(USER_ME);
    // Inside an object and inside a list too, by the path to it.
    expect(louDropped({ a: { b: 1, c: 2 }, list: [{ d: 1 }, { e: 2 }], kept: null }, { a: { b: 1 }, list: [{ d: 1 }, {}], kept: null, filled: true }, "body")).toEqual(["body.a.c", "body.list.1.e"]);
    expect(louDropped(null, null, "query")).toEqual([]);
    // And it never holds two names for who the tasks go to.
    const both = await resolve({ op: "POST /v1/tasks/bulk", body: { action: "assign", ids: ["L1.1"], assignee_ids: ["L2.1"], target_user_id: "me" } });
    expect(both).toMatchObject({ ok: false, why: "not_valid", problems: ["assignee_ids and target_user_id are two names for one thing. Give one of them"] });
  });

  it("two ids of a path are each of their own table", async () => {
    const made = await resolve({ op: "DELETE /v1/conversations/:id/tags/:tag_id", ids: { id: "L7.1", tag_id: "L5.1" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ ids: { id: CONVERSATION_1, tag_id: TAG_1 }, body: null }] });
    await expect(resolve({ op: "DELETE /v1/conversations/:id/tags/:tag_id", ids: { id: "L5.1", tag_id: "L7.1" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
  });

  it("tells the press from what the request holds", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { due_at: "2026-03-12T14:00:00Z" } });
    expect(made).toMatchObject({ ok: true, proposals: [{ reaches: ["visit_time"] }] });
  });
});

describe("a row's own id column names the row", () => {
  it("takes a profile by the column its own id is in, with nothing read", async () => {
    const reads: string[] = [];
    for (const row of ["L6.1", "L6.1.user_id", "L6.1.id"]) {
      const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1.id" }, body: { assigned_user_id: row } }, reads);
      expect(made, row).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1 }, body: { assigned_user_id: USER_1 } }] });
    }
    expect(reads).toEqual([]);
  });

  it("takes a crew row by its own id as the person the server reads, and by its link to that person", async () => {
    for (const row of ["L2.1", "L2.1.id", "L2.1.user_id"]) {
      const reads: string[] = [];
      const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: row } }, reads);
      expect(made, row).toMatchObject({ ok: true, proposals: [{ body: { assigned_user_id: USER_1 } }] });
      expect(reads, row).toEqual([`company_members ${MEMBER_1} user_id`]);
    }
  });

  it("takes the id the server kept for the row, never one the row shows", async () => {
    const SHOWN = "dddddddd-0000-4000-8000-0000000000ff";
    const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    made.record("query", { table: "tasks", columns: ["title"] }, { rows: [{ title: "Change the filters", id: SHOWN }], more: false, ids: [TASK_1] });
    made.record("query", { table: "profiles", columns: ["user_id", "display_name"] }, { rows: [{ user_id: SHOWN, display_name: "Alex" }], more: false, ids: [USER_1] });
    const given = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1.id" }, body: { assigned_user_id: "L2.1.user_id" } }, made, WHO, following());
    expect(given).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1 }, body: { assigned_user_id: USER_1 } }] });
    expect(JSON.stringify(given)).not.toContain(SHOWN);
  });

  it("is still held to the table the place takes", async () => {
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L3.1.id" }, body: { title: "Check" } })).resolves.toEqual({ ok: false, why: "wrong_kind_of_row", at: "ids.id", takes: A_TASK });
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L6.1.user_id" }, body: { title: "Check" } })).resolves.toEqual({ ok: false, why: "wrong_kind_of_row", at: "ids.id", takes: A_TASK });
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L1.1.id" } })).resolves.toEqual({ ok: false, why: "wrong_kind_of_row", at: "assigned_user_id", takes: A_PERSON });
    // Another table's id column after a row is no name for it.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1.user_id" }, body: { title: "Check" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
    // And the id itself, typed, is refused as ever, also when it is one that was shown.
    await expect(resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: USER_1 } })).resolves.toEqual({ ok: false, why: "typed_an_id" });
  });
});

describe("a true-or-false or a number written in quotes", () => {
  const task = (body: Record<string, unknown>) => resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body });

  it("is read as what it says where the route takes nothing else, and everything told from the request is the same", async () => {
    const quoted = await task({ done: "true" });
    expect(quoted).toMatchObject({ ok: true, proposals: [{ body: { done: true } }] });
    // The press, what it reaches and the kept request are those of the value itself.
    const plain = await task({ done: true });
    expect(quoted).toEqual(plain);
    const [no, plainNo] = [await task({ done: "false" }), await task({ done: false })];
    expect(no).toEqual(plainNo);
    expect(no).toMatchObject({ ok: true, proposals: [{ body: { done: false } }] });
    const days = louOperation("POST /v1/tasks/:id/photos/share");
    if (days === undefined) throw new Error("the operation is gone");
    expect(louTyped(days, { days: "14" })).toEqual({ body: { days: 14 }, query: null });
    expect(louCheckRequest(days, louTyped(days, { days: "14" }).body)).toMatchObject({ ok: true, body: { days: 14 } });
  });

  it("stays as written where words go", async () => {
    await expect(task({ title: "true" })).resolves.toMatchObject({ ok: true, proposals: [{ body: { title: "true" } }] });
    await expect(task({ description: "12" })).resolves.toMatchObject({ ok: true, proposals: [{ body: { description: "12" } }] });
    const note = louOperation("POST /v1/conversations/:id/notes");
    if (note === undefined) throw new Error("the operation is gone");
    expect(louTyped(note, { body: "false" })).toEqual({ body: { body: "false" }, query: null });
  });

  it("is only the two words and a plainly written number", async () => {
    for (const said of ["True", "TRUE", " true", "true ", "yes", "1", "on", ""]) {
      await expect(task({ done: said }), said).resolves.toMatchObject({ ok: false, why: "not_valid" });
    }
    const days = louOperation("POST /v1/tasks/:id/photos/share");
    if (days === undefined) throw new Error("the operation is gone");
    for (const said of ["14.0", "1e1", "014", "+14", " 14", "14 days", "0x0e", "", "1".repeat(17)]) expect(louTyped(days, { days: said }).body, said).toEqual({ days: said });
    expect(louTyped(days, { days: "-3" }).body).toEqual({ days: -3 });
    // What was no text is never touched, and neither is a field the route does not have.
    expect(louTyped(days, { days: 14, other: "true", deep: { days: "14" } }).body).toEqual({ days: 14, other: "true", deep: { days: "14" } });
    expect(louTyped(days, null, null)).toEqual({ body: null, query: null });
    expect(louTyped(days, "true").body).toBe("true");
  });

  it("reads a value that may also be nothing, and leaves one that may also be words", () => {
    const row = (op: string, body: z.ZodType): LouOperation => ({ op, press: "crew_change", capability: "conversations.note", says: "A sample.", body, query: null, reaches: null, withheld: [] });
    const made = row("PATCH /v1/sample/:id", z.object({ on: z.boolean().nullable(), count: z.number().nullable(), either: z.union([z.boolean(), z.string()]), list: z.array(z.object({ ok: z.boolean() })) }));
    expect(louTyped(made, { on: "true", count: "2.5", either: "true", list: [{ ok: "false" }, { ok: true }] }).body).toEqual({ on: true, count: 2.5, either: "true", list: [{ ok: false }, { ok: true }] });
    // A number with a point is written the one plain way too.
    for (const said of [" 2.5", "2.5 ", "1.2.3", ".5", "5.", "2,5", "2.5e3", "--2", "0.1234567"]) expect(louTyped(made, { count: said }).body, said).toEqual({ count: said });
    expect(louTyped(made, { count: "-0.25" }).body).toEqual({ count: -0.25 });
  });

  it("stands on no table keeping its own id in a column that is also a link", () => {
    // A row with its own id column after it is the row itself. Were that column a link too, which of the two was meant
    // would have to be decided: this fails then, and somebody decides.
    for (const [table, links] of Object.entries(follows as Record<string, Record<string, string>>)) {
      const own = louOwnIdColumn(table);
      expect(own === null ? [] : Object.keys(links), table).not.toContain(own);
      expect(Object.keys(links), table).not.toContain("id");
    }
  });
});

describe("a change that covers everything up to now", () => {
  const AT = "2026-03-10T15:00:00.000Z";

  it("is kept as the request that says up to when, with the time the server read when it was proposed", async () => {
    const all = await resolve({ op: "POST /v1/notifications/mark-all-read" });
    expect(all).toMatchObject({
      ok: true,
      proposals: [{ op: "POST /v1/notifications/mark-read", ids: {}, body: { before: AT }, query: null, press: "careful", reaches: [], leftOut: [], more: false }],
    });
    // A time Lou wrote itself is not read: not a later one, which would take in what has not come yet, and no other.
    for (const before of ["2099-01-01T00:00:00Z", "2020-01-01T00:00:00Z", AT]) {
      await expect(resolve({ op: "POST /v1/notifications/mark-read", body: { before } }), before).resolves.toEqual(all);
    }
    await expect(resolve({ op: "POST /v1/notifications/mark-all-read", body: { before: "2099-01-01T00:00:00Z" } })).resolves.toEqual(all);
    // The card can show it whole, with the time on it.
    const [kept] = all.ok ? all.proposals : [];
    expect(kept === undefined ? "none" : louCardRefusal(kept)).toBeNull();
  });

  it("is never kept as it was proposed, and names only routes that take the time and nothing else", () => {
    expect(Object.keys(LOU_UP_TO_THE_PROPOSAL).toSorted()).toEqual(["POST /v1/notifications/mark-all-read", "POST /v1/notifications/mark-read"]);
    for (const [op, { op: as, field }] of Object.entries(LOU_UP_TO_THE_PROPOSAL)) {
      expect(louKeptAs(op), op).toBe(as);
      expect(louKeptAs(as), op).toBe(as);
      const kept = louOperation(as);
      if (kept === undefined) throw new Error("the operation is gone");
      // What was read cannot be made unread, so it is pressed by itself.
      expect(kept.press, op).toBe("careful");
      expect(louCheckRequest(kept, { [field]: AT }), op).toMatchObject({ ok: true, press: "careful", reaches: [] });
      expect(louCheckRequest(kept, {}), op).toMatchObject({ ok: false });
      // Whatever else is sent never reaches the route: the time is all that is kept.
      expect(louCheckRequest(kept, { [field]: AT, other: true }), op).toMatchObject({ ok: true, body: { [field]: AT } });
      expect(Object.keys(z.toJSONSchema(kept.body ?? z.object({})).properties ?? {}), op).toEqual([field]);
    }
    // Everything else is kept as itself.
    const others = LOU_OPERATIONS.map((one) => one.op).filter((op) => !Object.hasOwn(LOU_UP_TO_THE_PROPOSAL, op));
    expect(others.map((op) => louKeptAs(op))).toEqual(others);
  });
});

const A_TASK = "It takes a row of tasks, such as L1.2.";
const A_CUSTOMER = "It takes a row of contacts, such as L1.2.";
const A_PERSON = "It takes a crew member: a row of company_members or profiles, such as L1.2, or me.";

describe("what is refused", () => {
  it.each([
    ["an id typed into the path", { op: "PATCH /v1/tasks/:id", ids: { id: TASK_1 }, body: { title: "Check the pump" } }, "typed_an_id", {}],
    ["an id typed into the body", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: USER_1 } }, "typed_an_id", {}],
    ["an id typed among words", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: `see ${TASK_2}` } }, "typed_an_id", {}],
    ["an id typed in the query", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check" }, query: { at: TASK_2 } }, "typed_an_id", {}],
    ["an operation that is not in the list", { op: "DELETE /v1/company", ids: {}, body: null }, "no_such_operation", {}],
    ["an operation written another way", { op: "patch /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "Check" } }, "no_such_operation", {}],
    ["no operation", { ids: { id: "L1.1" } }, "no_such_operation", {}],
    ["a customer where a task goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L3.1" }, body: { title: "Check" } }, "wrong_kind_of_row", { at: "ids.id", takes: A_TASK }],
    ["a task where a customer goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.2" } }, "wrong_kind_of_row", { at: "contact_id", takes: A_CUSTOMER }],
    ["a customer where a person goes", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L3.1" } }, "wrong_kind_of_row", { at: "assigned_user_id", takes: A_PERSON }],
    ["a link that leads to another kind", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.1.conversation_id" } }, "wrong_kind_of_row", { at: "contact_id", takes: A_CUSTOMER }],
    ["a column that is no link", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { contact_id: "L1.1.title" } }, "wrong_kind_of_row", { at: "contact_id", takes: A_CUSTOMER }],
    ["a row past the end", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.3" }, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["row nought", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.0" }, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["a lookup that was never made", { op: "PATCH /v1/tasks/:id", ids: { id: "L9.1" }, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["a count, which has no rows", { op: "PATCH /v1/tasks/:id", ids: { id: "L4.1" }, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["each row of a count", { op: "PATCH /v1/tasks/:id", ids: { id: "L4.*" }, body: { title: "Check" } }, "not_a_row", {}],
    ["a path id left out", { op: "PATCH /v1/tasks/:id", ids: {}, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["a path id the route does not take", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1", other: "L1.2" }, body: { title: "Check" } }, "not_a_row", {}],
    ["a list where one row goes", { op: "PATCH /v1/tasks/:id", ids: { id: ["L1.1"] }, body: { title: "Check" } }, "not_a_row", { at: "ids.id", takes: A_TASK }],
    ["a row where words go", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "L1.2" } }, "not_a_row", {}],
    ["a value the row does not hold", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: "L1.2.priority" } }, "not_a_row", {}],
    ["the rows of two lookups", { op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { assigned_user_id: "L2.*" } }, "rows_of_two_lookups", {}],
    ["a path id Lou cannot name yet", { op: "DELETE /v1/invites/:id", ids: { id: "L1.1" } }, "cannot_name_that_yet", {}],
    ["what only the person can say", { op: "POST /v1/contacts", body: { name: "Sam Example", consent_attested: true } }, "not_lous", {}],
    ["what Lou may not set", { op: "POST /v1/tasks/bulk", body: { action: "mark_done", filter: { status: "open" } } }, "not_lous", {}],
  ] as const)("%s", async (_name, change, why, where) => {
    const reads: string[] = [];
    // Where a record was wanted, the refusal says where and what goes there, in the server's words.
    await expect(resolve(change, reads)).resolves.toEqual({ ok: false, why, ...where });
    expect(reads).toEqual([]);
  });

  it("says where by the route's own name, and never repeats what was written", async () => {
    const odd = "L1.1'); drop table tasks; --";
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: odd }, body: { assigned_user_id: "Sam Example said so" } });
    expect(made).toEqual({ ok: false, why: "not_a_row", at: "ids.id", takes: A_TASK });
    const person = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "Sam Example said so" } });
    expect(person).toEqual({ ok: false, why: "not_a_row", at: "assigned_user_id", takes: A_PERSON });
    // A key the route does not know is never a place: what stands under it is words, and a row there is refused without a name.
    const unknown = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { "Sam Example's own key": "L1.2" } });
    expect(unknown).toEqual({ ok: false, why: "not_a_row" });
    for (const told of [made, person, unknown]) expect(JSON.stringify(told)).not.toMatch(/Sam Example|drop table/u);
  });

  it("what the route would not take, in the route's own words", async () => {
    const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { priority: "soonish" } });
    expect(made).toMatchObject({ ok: false, why: "not_valid" });
    expect(made.ok ? [] : made.problems).not.toEqual([]);
  });

  it("a crew member the server cannot find is nobody", async () => {
    const made = await louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L2.1" } }, ledger(), WHO, () => Promise.resolve(null));
    expect(made).toMatchObject({ ok: false, why: "not_a_row" });
  });

  it("a path id that points at nothing is no record", async () => {
    // L1.2 has no customer, so nothing can be said about that customer.
    const made = await resolve({ op: "PATCH /v1/contacts/:id", ids: { id: "L1.2.contact_id" }, body: { name: "Sam Example" } });
    expect(made).toMatchObject({ ok: false, why: "not_a_row" });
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

  it("a row is a record only where a query read rows of one table or a search found one thing", async () => {
    const odd = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    // None of these names a record, even if an id came back beside it: a found row with no id of its own, one of no
    // kind, one of a kind no table is read for, one whose id is no id, and a count for each value.
    odd.record("search", { about: "filters" }, { found: [{ kind: "task", words: "Change the filters" }], ids: [TASK_1] });
    odd.record("query", { table: "tasks", count_by: "priority" }, { rows: [{ value: "high", count: 2 }], more: false, ids: [TASK_2] });
    odd.record("search", { about: "filters" }, { found: [{ id: TASK_1, words: "Change the filters" }, { kind: "tasks", id: TASK_1, words: "Change the filters" }, { kind: "task", id: `${TASK_1} or so`, words: "Change the filters" }] });
    // A row of a query that kept no id beside it, and a row shaped like a found one that another tool handed over.
    odd.record("query", { table: "tasks", columns: ["title"] }, { rows: [{ title: "Change the filters" }], more: false });
    odd.record("actions", { about: "tasks" }, { rows: [{ kind: "task", id: TASK_1, words: "Change the filters" }] });
    for (const row of ["L1.1", "L2.1", "L2.*", "L3.1", "L3.2", "L3.3", "L3.4", "L3.0", "L4.1", "L5.1"]) {
      const made = louResolveChange({ op: "PATCH /v1/tasks/:id", ids: { id: row }, body: { title: "Check" } }, odd, WHO, following());
      await expect(made, row).resolves.toMatchObject({ ok: false, why: "not_a_row" });
    }
  });

  describe("what a search found", () => {
    const MESSAGE_1 = "99999999-0000-4000-8000-000000000001";
    const ELSEWHERE = "ffffffff-0000-4000-8000-00000000000f";
    /** L1 what a search found: a task, a customer and a customer's text. L2 a profile. */
    const found = (): LouLedger => {
      const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
      made.record("search", { about: "filters" }, {
        found: [
          // The row's own conversation_id is what the model reads. The server never takes it from here.
          { kind: "task", id: TASK_1, written_by: "unknown", words: "Change the filters\nBring two", conversation_id: ELSEWHERE },
          { kind: "contact", id: CONTACT_1, written_by: "unknown", words: "Sam Example" },
          { kind: "message", id: MESSAGE_1, written_by: "customer", words: "Please move my visit", conversation_id: CONVERSATION_1, customer_id: CONTACT_1 },
        ],
      });
      made.record("query", { table: "profiles", columns: ["display_name"] }, { rows: [{ display_name: "Alex" }], more: false, ids: [USER_1] });
      return made;
    };
    const links = (reads: string[] = []): LouFollow => (table, id, column) => {
      reads.push(`${table} ${id} ${column}`);
      return Promise.resolve(`${table} ${id} ${column}` === `tasks ${TASK_1} conversation_id` ? CONVERSATION_1 : null);
    };
    const made = (change: Parameters<typeof louResolveChange>[0], reads?: string[]) => louResolveChange(change, found(), WHO, links(reads));

    it("names its record, of the table its kind is read from", async () => {
      for (const row of ["L1.1", "L1.1.id"]) {
        const given = await made({ op: "PATCH /v1/tasks/:id", ids: { id: row }, body: { assigned_user_id: "L2.1" } });
        expect(given, row).toMatchObject({ ok: true, proposals: [{ op: "PATCH /v1/tasks/:id", ids: { id: TASK_1 }, body: { assigned_user_id: USER_1 } }] });
      }
      const customer = await made({ op: "PATCH /v1/contacts/:id", ids: { id: "L1.2" }, body: { notes: "Call before arriving" } });
      expect(customer).toMatchObject({ ok: true, proposals: [{ ids: { id: CONTACT_1 } }] });
    });

    it("is refused where another kind of record goes", async () => {
      // A customer where a task goes, and a task where a person goes.
      await expect(made({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.2" }, body: { title: "Check" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
      await expect(made({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.2.id" }, body: { title: "Check" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
      await expect(made({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L1.1" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
    });

    it("leads to another record only through a link the server reads itself", async () => {
      const reads: string[] = [];
      const note = await made({ op: "POST /v1/conversations/:id/notes", ids: { id: "L1.1.conversation_id" }, body: { body: "She prefers a call first" } }, reads);
      // The conversation is the one the task is in by the database, not the one the row showed.
      expect(note).toMatchObject({ ok: true, proposals: [{ ids: { id: CONVERSATION_1 } }] });
      expect(reads).toEqual([`tasks ${TASK_1} conversation_id`]);
      // What a found row only shows beside it is no link of its record.
      const beside = await made({ op: "PATCH /v1/contacts/:id", ids: { id: "L1.3.customer_id" }, body: { notes: "Call first" } });
      expect(beside).toMatchObject({ ok: false, why: "wrong_kind_of_row" });
    });

    it("hands over no words to copy, since it holds only the start of them under one name", async () => {
      for (const value of ["L1.1.words", "L1.3.words", "L1.2.customer"]) {
        const copied = await made({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { title: value } });
        expect(copied, value).toEqual({ ok: false, why: "copy_from_a_query" });
      }
      expect(LOU_PROPOSAL_REFUSALS.copy_from_a_query).toContain("read the record with query");
    });

    it("is no list to run a change over", async () => {
      const each = { op: "PATCH /v1/tasks/:id", ids: { id: "L1.*" }, body: { priority: "high" } };
      await expect(made(each)).resolves.toEqual({ ok: false, why: "search_is_no_list" });
      expect(louChangeSize(each, found())).toBe("search_is_no_list");
      expect(louChangeSize({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body: { assigned_user_id: "L2.*" } }, found())).toBe(1);
      expect(LOU_PROPOSAL_REFUSALS.search_is_no_list).toContain("one at a time");
    });

    it("still takes no id that was typed, though a found row shows one", async () => {
      const typed = await made({ op: "PATCH /v1/tasks/:id", ids: { id: TASK_1 }, body: { priority: "high" } });
      expect(typed).toEqual({ ok: false, why: "typed_an_id" });
    });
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
  const SETS = new Set(["tasks", "contacts", "conversations", "scheduled-messages"]);
  /** Routes whose `ids` are rows Lou cannot name yet. */
  const NO_SET_YET = new Set(["POST /v1/saved-views/reorder"]);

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
        // `ids` of a route that is no set of records Lou can name counts as not yet, as the code treats it.
        const known = Object.hasOwn(LOU_FIELD_TABLES, field) || (field === "ids" && (SETS.has(first) || NO_SET_YET.has(operation.op))) || LOU_FIELDS_NOT_YET.includes(field);
        if (!known) unknown.push(`${operation.op} ${field}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it("ids of a route whose rows Lou cannot name are told as such, and never as ids to type", () => {
    const reorder = louOperation("POST /v1/saved-views/reorder");
    const shape = louRowsShape(reorder === undefined ? null : louRequestShape(reorder).body, "POST /v1/saved-views/reorder") as { properties?: Record<string, unknown> } | null;
    expect(shape?.properties?.ids).toEqual({ cannot_name_yet: true });
    // Where the route is about rows Lou reads, they are rows of that table.
    const bulk = louOperation("POST /v1/conversations/delete");
    expect(JSON.stringify(louRowsShape(bulk === undefined ? null : louRequestShape(bulk).body, "POST /v1/conversations/delete"))).toContain("rows_of");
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
    // Neither a row of a table nor an entry of a list another record holds.
    const cannot = LOU_OPERATIONS.filter((operation) => louPathTables(operation.op).some((one) => one.table === null && one.held === null)).map((operation) => operation.op);
    expect(cannot).toEqual([
      "DELETE /v1/blocked-senders/:id",
      "POST /v1/calendar/attention/:id/resolve",
      "PATCH /v1/tasks/:id/photos/:noteId",
      "DELETE /v1/invites/:id",
      "POST /v1/notifications/:id/read",
      "PATCH /v1/saved-views/:id",
      "DELETE /v1/saved-views/:id",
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
    await expect(copy("L1.1.contact_id")).resolves.toMatchObject({ ok: false, why: "not_a_row" });
    await expect(copy("L1.1.title")).resolves.toMatchObject({ ok: false, why: "not_a_row" });
    await expect(copy("L1.1.contact_id.name")).resolves.toMatchObject({ ok: true, proposals: [{ body: { title: "Sam Example" } }] });
  });

  it("each id of each route's path is of exactly this table", () => {
    const told = Object.fromEntries(
      LOU_OPERATIONS.filter((operation) => operation.op.includes(":")).map((operation) => [
        operation.op,
        Object.entries(louPathRows(operation.op)).map(([name, row]) => `${name}=${"row_of" in row ? row.row_of : ("words_of_one_item_of" in row ? `words in ${row.words_of_one_item_of}` : "?")}`).join(" "),
      ]),
    );
    expect(told).toEqual({
      "DELETE /v1/attachments/:id": "id=attachments",
      "DELETE /v1/blocked-senders/:id": "id=?",
      "DELETE /v1/calls/:id": "id=calls",
      "DELETE /v1/calls/:id/voicemail": "id=calls",
      "DELETE /v1/contacts/:id": "id=contacts",
      "DELETE /v1/contacts/:id/addresses/:addressId": "id=contacts addressId=contact_addresses",
      "DELETE /v1/contacts/:id/phones/:phoneId": "id=contacts phoneId=contact_phones",
      "DELETE /v1/contacts/:id/tags/:tag_id": "id=contacts tag_id=tags",
      "DELETE /v1/conversations/:id": "id=conversations",
      "DELETE /v1/conversations/:id/follow": "id=conversations",
      "DELETE /v1/conversations/:id/mute": "id=conversations",
      "DELETE /v1/conversations/:id/read": "id=conversations",
      "DELETE /v1/conversations/:id/snooze": "id=conversations",
      "DELETE /v1/conversations/:id/tags/:tag_id": "id=conversations tag_id=tags",
      "DELETE /v1/invites/:id": "id=?",
      "DELETE /v1/members/:id": "id=company_members",
      "DELETE /v1/messages/:id": "id=messages",
      "DELETE /v1/on-call/:id": "id=on_call_rota",
      "DELETE /v1/planner/time-off/:id": "id=member_time_off",
      "DELETE /v1/quotes/:id": "id=quotes",
      "DELETE /v1/saved-views/:id": "id=?",
      "DELETE /v1/scheduled-messages/:id": "id=scheduled_messages",
      "DELETE /v1/tags/:id": "id=tags",
      "DELETE /v1/tasks/:id": "id=tasks",
      "DELETE /v1/tasks/:id/checklist/:lineId": "id=tasks lineId=words in checklist",
      "DELETE /v1/tasks/:id/comments/:commentId": "id=tasks commentId=task_comments",
      "DELETE /v1/tasks/:id/links/:otherId": "id=tasks otherId=tasks",
      "DELETE /v1/tasks/:id/photos/share": "id=tasks",
      "DELETE /v1/tasks/:id/subscription": "id=tasks",
      "DELETE /v1/tasks/:id/tags/:tag_id": "id=tasks tag_id=tags",
      "DELETE /v1/templates/:id": "id=templates",
      "PATCH /v1/contacts/:id": "id=contacts",
      "PATCH /v1/contacts/:id/addresses/:addressId": "id=contacts addressId=contact_addresses",
      "PATCH /v1/conversations/:id": "id=conversations",
      "PATCH /v1/lead-sources/:id": "id=lead_sources",
      "PATCH /v1/messages/:id": "id=messages",
      "PATCH /v1/quotes/:id": "id=quotes",
      "PATCH /v1/saved-views/:id": "id=?",
      "PATCH /v1/scheduled-messages/:id": "id=scheduled_messages",
      "PATCH /v1/tags/:id": "id=tags",
      "PATCH /v1/tasks/:id": "id=tasks",
      "PATCH /v1/tasks/:id/checklist/:lineId": "id=tasks lineId=words in checklist",
      "PATCH /v1/tasks/:id/comments/:commentId": "id=tasks commentId=task_comments",
      "PATCH /v1/tasks/:id/photos/:noteId": "id=tasks noteId=?",
      "PATCH /v1/templates/:id": "id=templates",
      "POST /v1/calendar/attention/:id/resolve": "id=?",
      "POST /v1/contacts/:id/addresses": "id=contacts",
      "POST /v1/contacts/:id/merge": "id=contacts",
      "POST /v1/contacts/:id/phones": "id=contacts",
      "POST /v1/contacts/:id/phones/:phoneId/make-primary": "id=contacts phoneId=contact_phones",
      "POST /v1/contacts/:id/tags": "id=contacts",
      "POST /v1/contacts/:id/unmerge": "id=contacts",
      "POST /v1/conversations/:id/notes": "id=conversations",
      "POST /v1/conversations/:id/payment-requests": "id=conversations",
      "POST /v1/conversations/:id/payments": "id=conversations",
      "POST /v1/conversations/:id/read": "id=conversations",
      "POST /v1/conversations/:id/snooze": "id=conversations",
      "POST /v1/conversations/:id/tags": "id=conversations",
      "POST /v1/messages/:id/retry": "id=messages",
      "POST /v1/notifications/:id/read": "id=?",
      "POST /v1/payment-requests/:id/cancel": "id=payment_requests",
      "POST /v1/payment-requests/:id/paid": "id=payment_requests",
      "POST /v1/payment-requests/:id/remind": "id=payment_requests",
      "POST /v1/payment-requests/:id/unpaid": "id=payment_requests",
      "POST /v1/quotes/:id/decline": "id=quotes",
      "POST /v1/quotes/:id/remind": "id=quotes",
      "POST /v1/quotes/:id/reminders": "id=quotes",
      "POST /v1/quotes/:id/send": "id=quotes",
      "POST /v1/quotes/:id/settled": "id=quotes",
      "POST /v1/quotes/:id/undo-acceptance": "id=quotes",
      "POST /v1/quotes/:id/withdraw": "id=quotes",
      "POST /v1/scheduled-messages/:id/restore": "id=scheduled_messages",
      "POST /v1/tags/:id/merge": "id=tags",
      "POST /v1/tasks/:id/checklist": "id=tasks",
      "POST /v1/tasks/:id/comments": "id=tasks",
      "POST /v1/tasks/:id/links": "id=tasks",
      "POST /v1/tasks/:id/photos/send": "id=tasks",
      "POST /v1/tasks/:id/photos/share": "id=tasks",
      "POST /v1/tasks/:id/subscription": "id=tasks",
      "POST /v1/tasks/:id/tags": "id=tasks",
      "PUT /v1/conversations/:id/follow": "id=conversations",
      "PUT /v1/conversations/:id/mute": "id=conversations",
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

/** Every field Lou may write in an operation's body, whichever way the route takes it. */
function fieldsOf(operation: LouOperation): string[] {
  const shape = (louRequestShape(operation).body ?? {}) as { properties?: Record<string, unknown>; anyOf?: { properties?: Record<string, unknown> }[] };
  return [...new Set([shape, ...(shape.anyOf ?? [])].flatMap((way) => Object.keys(way.properties ?? {})))];
}

describe("two changes to one record as one request", () => {
  const change = async (body: Record<string, unknown> | null, op = "PATCH /v1/tasks/:id", row = "L1.1") => {
    const made = await resolve(body === null ? { op, ids: { id: row } } : { op, ids: { id: row }, body });
    if (!made.ok || made.proposals[0] === undefined) throw new Error("the sample change was refused");
    return made.proposals[0];
  };
  const join = async (earlier: Record<string, unknown>, later: Record<string, unknown>) => louJoinProposals(await change(earlier), await change(later), "owner");

  it("what the later sets wins, what only the earlier set stays, and the route's schema reads it again", async () => {
    await expect(join({ title: "Change the filters", priority: "high" }, { priority: "low" })).resolves.toEqual({
      how: "one",
      proposal: {
        op: "PATCH /v1/tasks/:id",
        ids: { id: TASK_1 },
        body: { title: "Change the filters", priority: "low" },
        query: null,
        press: "crew_change",
        reaches: [],
        leftOut: [],
        more: false,
      },
    });
  });

  it("tells the press from the one request", async () => {
    await expect(join({ priority: "high" }, { due_at: "2026-03-12T14:00:00Z" })).resolves.toMatchObject({ proposal: { reaches: ["visit_time"] } });
    // Whichever came first.
    const other = await join({ due_at: "2026-03-12T14:00:00Z" }, { priority: "high" });
    expect(other).toMatchObject({ proposal: { body: { priority: "high", due_at: "2026-03-12T14:00:00Z" }, reaches: ["visit_time"] } });
    const single = await change({ priority: "high" });
    expect(other).toMatchObject({ how: "one" });
    expect(other.how === "one" ? other.proposal.press : single.press).not.toBe(single.press);
  });

  it("two changes that reach differently are two requests, so neither is widened or narrowed", async () => {
    // One request with both would write the title on every later visit too.
    await expect(join({ title: "Winter check" }, { priority: "high", scope: "future" })).resolves.toEqual({ how: "both" });
    await expect(join({ priority: "high", scope: "future" }, { title: "Winter check" })).resolves.toEqual({ how: "both" });
    await expect(join({ title: "Winter check", scope: "future" }, { title: "Spring check", scope: "this" })).resolves.toEqual({ how: "both" });
    // Nothing said is "this one", and the same reach is one request that keeps it.
    await expect(join({ title: "Winter check" }, { priority: "high", scope: "this" })).resolves.toMatchObject({ how: "one", proposal: { body: { title: "Winter check", priority: "high", scope: "this" } } });
    await expect(join({ title: "Winter check", scope: "future" }, { priority: "high", scope: "future" })).resolves.toMatchObject({
      how: "one",
      proposal: { body: { title: "Winter check", priority: "high", scope: "future" } },
    });
    expect(LOU_REACH).toEqual({ "PATCH /v1/tasks/:id": { scope: "this" } });
  });

  it("a thing with two names is set once: the later change's name for it stands alone", async () => {
    await expect(join({ assignee_ids: ["L2.1"], priority: "high" }, { assigned_user_id: "me" })).resolves.toMatchObject({
      how: "one",
      proposal: { body: { priority: "high", assigned_user_id: USER_ME } },
    });
    const crew = await join({ assigned_user_id: "me" }, { assignee_ids: ["L2.1"] });
    expect(crew).toMatchObject({ how: "one", proposal: { body: { assignee_ids: [USER_1] } } });
    // A day after a time is the day alone, which the route takes: it refuses the two together.
    const day = await join({ due_at: "2026-03-12T14:00:00Z" }, { due_on: "2026-03-14" });
    const time = await join({ due_on: "2026-03-14" }, { due_at: "2026-03-12T14:00:00Z" });
    for (const [one, body] of [
      [crew, { assignee_ids: [USER_1] }],
      [day, { due_on: "2026-03-14" }],
      [time, { due_at: "2026-03-12T14:00:00Z" }],
    ] as const) {
      expect(one.how === "one" ? one.proposal.body : null).toEqual(body);
    }
  });

  it("one request never holds two names for one thing", async () => {
    for (const body of [
      { assignee_ids: ["L2.1"], assigned_user_id: "me" },
      { due_at: "2026-03-12T14:00:00Z", due_on: "2026-03-14" },
      { due_at: null, due_on: "2026-03-14" },
    ]) {
      const made = await resolve({ op: "PATCH /v1/tasks/:id", ids: { id: "L1.1" }, body });
      expect(made).toMatchObject({ ok: false, why: "not_valid" });
      expect(made.ok ? [] : made.problems).toEqual([expect.stringMatching(/^\w+ and \w+ are two names for one thing\. Give one of them$/u)]);
    }
    const added = await resolve({ op: "POST /v1/tasks", body: { title: "One", assignee_ids: ["L2.1"], assigned_user_id: "me" } });
    expect(added).toMatchObject({ ok: false, why: "not_valid" });
    expect(louNamedTwice("PATCH /v1/tasks/:id", { due_at: null, title: "One" })).toBeNull();
    expect(louNamedTwice("PATCH /v1/tasks/:id", null)).toBeNull();
    expect(louNamedTwice("PATCH /v1/contacts/:id", { due_at: null, due_on: null })).toBeNull();
    expect(louNamedTwice("PATCH /v1/scheduled-messages/:id", { send_at: "2026-03-12T14:00:00Z", send_now: true })).toEqual(["send_at", "send_now"]);
    // Every name in the list is a field the operation takes.
    for (const [op, groups] of Object.entries(LOU_ONE_THING)) {
      const operation = LOU_OPERATIONS.find((one) => one.op === op);
      const takes = operation === undefined ? [] : fieldsOf(operation);
      expect(groups.flat().filter((field) => !takes.includes(field))).toEqual([]);
    }
  });

  it("what the later change's row did not hold takes the earlier value out, and stays said", async () => {
    const earlier = { ...(await change({ priority: "high", description: "Bring two" })), leftOut: ["contact_id"] };
    const later = { ...(await change({ title: "Check the pump" })), leftOut: ["description"], more: true };
    const joined = louJoinProposals(earlier, later, "owner");
    // The card never shows a value beside "not copied" for the same field.
    expect(joined).toMatchObject({ how: "one", proposal: { body: { priority: "high", title: "Check the pump" }, leftOut: ["contact_id", "description"], more: true } });
    expect(joined.how === "one" ? joined.proposal.body : null).not.toHaveProperty("description");
    // Under its other name too: the day that was not copied takes the time out.
    const due = louJoinProposals(await change({ due_at: "2026-03-12T14:00:00Z", priority: "high" }), { ...(await change({ title: "One" })), leftOut: ["due_on"] }, "owner");
    expect(due.how === "one" ? due.proposal.body : null).toEqual({ priority: "high", title: "One" });
  });

  it("a field the later change wrote is no longer left out, and one it did not write still is", async () => {
    const earlier = { ...(await change({ priority: "high" })), leftOut: ["contact_id", "description"] };
    const later = { ...(await change({ description: "Bring two" })), leftOut: ["title"], more: true };
    expect(louJoinProposals(earlier, later, "owner")).toMatchObject({ proposal: { leftOut: ["contact_id", "title"], more: true } });
    expect(louJoinProposals({ ...earlier, more: true }, { ...later, more: false }, "owner")).toMatchObject({ proposal: { more: true } });
    expect(louJoinProposals(earlier, { ...later, more: false }, "owner")).toMatchObject({ proposal: { more: false } });
  });

  it("a field both wrote joins only where the route writes it whole", async () => {
    const address = (street: string) => ({ address: { street } });
    await expect(join(address("1 Sample Street"), address("2 Sample Street"))).resolves.toEqual({ how: "both" });
    // Clearing it is whole, and so is a list of people.
    await expect(join(address("1 Sample Street"), { address: null })).resolves.toMatchObject({ how: "one", proposal: { body: { address: null } } });
    await expect(join({ assignee_ids: ["L2.1"] }, { assignee_ids: ["me"] })).resolves.toMatchObject({ how: "one", proposal: { body: { assignee_ids: [USER_ME] } } });
    // Written by one of them only, it stays as it was written.
    await expect(join(address("1 Sample Street"), { priority: "low" })).resolves.toMatchObject({ how: "one", proposal: { body: { address: { street: "1 Sample Street" }, priority: "low" } } });
  });

  it("only two PATCHes can be one request: anything else sets the whole state, and the later stands", async () => {
    const confirmed = await change({ confirmed: true }, "PUT /v1/tasks/:id/confirmation");
    expect(louJoinProposals(confirmed, confirmed, "owner")).toEqual({ how: "later" });
    const task = await change({ priority: "high" });
    const gone = await change(null, "DELETE /v1/tasks/:id");
    expect(louJoinProposals(task, gone, "owner")).toEqual({ how: "later" });
    expect(louJoinProposals(gone, task, "owner")).toEqual({ how: "later" });
    // Two PATCHes that cannot be one both wait: another route, a role that may not, no body.
    expect(louJoinProposals({ ...task, op: "PATCH /v1/contacts/:id" }, task, "owner")).toEqual({ how: "both" });
    const named = { ...task, body: { name: "Spring" } };
    expect(louJoinProposals({ ...named, op: "PATCH /v1/contacts/:id" }, { ...named, op: "PATCH /v1/tags/:id" }, "owner")).toEqual({ how: "both" });
    expect(louJoinProposals(task, task, "bookkeeper")).toEqual({ how: "both" });
    expect(louJoinProposals({ ...task, body: null }, task, "owner")).toEqual({ how: "both" });
    expect(louJoinProposals(task, { ...task, query: { all: true } }, "owner")).toEqual({ how: "both" });
  });

  it("both wait where the route would not take the two together", () => {
    // A checklist line is reworded or ticked, one at a time.
    const line = { op: "PATCH /v1/tasks/:id/checklist/:lineId", ids: { id: TASK_1, lineId: TASK_2 }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false } as const;
    expect(louJoinProposals({ ...line, body: { text: "Bring two" } }, { ...line, body: { done: true } }, "owner")).toEqual({ how: "both" });
    expect(louJoinProposals({ ...line, body: { done: false } }, { ...line, body: { done: true } }, "owner")).toMatchObject({ how: "one", proposal: { body: { done: true } } });
  });
});

describe("the state a request sets", () => {
  const sets = (op: string, ids?: Record<string, string>) => louSets({ op, ids: ids ?? { id: TASK_1 } });

  it("is the record its path names, whatever the method", () => {
    expect(sets("PATCH /v1/tasks/:id")).toBe(sets("DELETE /v1/tasks/:id"));
    expect(sets("PATCH /v1/tasks/:id")).not.toBe(sets("PATCH /v1/tasks/:id", { id: TASK_2 }));
    expect(sets("PUT /v1/tasks/:id/confirmation")).not.toBe(sets("PATCH /v1/tasks/:id"));
    expect(sets("PUT /v1/appointment-reminders", {})).toBeNull();
  });

  it("a POST adds, unless the very same path is also switched off, changed or put", () => {
    expect(sets("POST /v1/tasks/:id/tags")).toBeNull();
    expect(sets("POST /v1/tasks/:id/comments")).toBeNull();
    expect(sets("POST /v1/tasks", {})).toBeNull();
    expect(sets("POST /v1/conversations/:id/snooze")).toBe(sets("DELETE /v1/conversations/:id/snooze"));
    // Looked at one by one: a new one here is a state two changes must not both set.
    const states = LOU_OPERATIONS.filter((one) => one.op.startsWith("POST ") && louSets({ op: one.op, ids: { id: TASK_1 } }) !== null).map((one) => one.op);
    expect(states).toEqual(["POST /v1/conversations/:id/snooze", "POST /v1/conversations/:id/read", "POST /v1/tasks/:id/photos/share", "POST /v1/tasks/:id/subscription"]);
    // Read and unread, followed and not: the later of two in one answer is the one that waits.
    expect(sets("POST /v1/conversations/:id/read")).toBe(sets("DELETE /v1/conversations/:id/read"));
    expect(sets("PUT /v1/conversations/:id/mute")).toBe(sets("DELETE /v1/conversations/:id/mute"));
    expect(sets("PUT /v1/conversations/:id/follow")).not.toBe(sets("PUT /v1/conversations/:id/mute"));
  });
});

describe("a PATCH field that is no column of its record", () => {
  it("is a value written whole, a reach or one of two names, said in a list", () => {
    const { tables } = snapshot as { tables: Record<string, { columns: string[] }> };
    const unseen: string[] = [];
    const looked: string[] = [];
    for (const operation of LOU_OPERATIONS.filter((one) => one.op.startsWith("PATCH "))) {
      const segments = (operation.op.split(" ")[1] ?? "").split("/").slice(2);
      const last = segments.findLast((part) => part.startsWith(":"))?.slice(1) ?? "";
      const table = LOU_PATH_TABLES[segments[0] ?? ""]?.[last];
      // A route whose record Lou cannot name yet is not proposed at all.
      if (table === undefined) continue;
      looked.push(operation.op);
      const columns = new Set(tables[table]?.columns);
      const said = new Set([...(LOU_PATCH_VALUES[operation.op] ?? []), ...Object.keys(LOU_REACH[operation.op] ?? {}), ...(LOU_ONE_THING[operation.op] ?? []).flat()]);
      const fields = fieldsOf(operation);
      expect(fields.length).toBeGreaterThan(0);
      for (const field of fields) if (!columns.has(field) && !said.has(field)) unseen.push(`${operation.op} ${field}`);
      // And nothing is said of a field the route does not take.
      expect([...(LOU_PATCH_VALUES[operation.op] ?? []), ...Object.keys(LOU_REACH[operation.op] ?? {})].filter((field) => !fields.includes(field))).toEqual([]);
    }
    expect(unseen).toEqual([]);
    expect(looked).toHaveLength(11);
    for (const op of [...Object.keys(LOU_PATCH_VALUES), ...Object.keys(LOU_REACH)]) expect(looked).toContain(op);
  });
});

describe("what is only ever done to somebody else", () => {
  const OFF = "DELETE /v1/members/:id";
  const MEMBER_2 = "cccccccc-0000-4000-8000-000000000002";
  const MEMBER_ME = "cccccccc-0000-4000-8000-00000000000e";
  const MEMBER_UNREAD = "cccccccc-0000-4000-8000-000000000009";
  const USER_2 = "dddddddd-0000-4000-8000-000000000002";

  /** L1 four rows of the team: a colleague, another, the person asking, and one whose person cannot be read. L2 a profile. */
  const team = (): LouLedger => {
    const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") });
    made.record("query", { table: "company_members", columns: ["role"] }, {
      rows: [{ role: "member" }, { role: "admin" }, { role: "owner" }, { role: "member" }],
      more: false,
      ids: [MEMBER_1, MEMBER_2, MEMBER_ME, MEMBER_UNREAD],
    });
    made.record("query", { table: "profiles", columns: ["display_name"] }, { rows: [{ display_name: "Alex" }], more: false, ids: [USER_1] });
    return made;
  };
  const whose: LouFollow = (table, id, column) => {
    const held: Record<string, string> = {
      [`company_members ${MEMBER_1} user_id`]: USER_1,
      [`company_members ${MEMBER_2} user_id`]: USER_2,
      [`company_members ${MEMBER_ME} user_id`]: USER_ME,
    };
    return Promise.resolve(held[`${table} ${id} ${column}`] ?? null);
  };
  const off = (change: Parameters<typeof louResolveChange>[0]) => louResolveChange(change, team(), WHO, whose);

  it("takes a colleague off the team, with who gets their open work or nobody", async () => {
    const kept = { op: OFF, ids: { id: MEMBER_1 }, body: null, press: "careful", reaches: [], leftOut: [], more: false };
    await expect(off({ op: OFF, ids: { id: "L1.1" } })).resolves.toEqual({ ok: true, proposals: [{ ...kept, query: {} }], used: ["L1.1"] });
    // Who gets the work is a person: a row of the team, or me.
    await expect(off({ op: OFF, ids: { id: "L1.1" }, query: { reassign_to: "L1.2" } })).resolves.toEqual({ ok: true, proposals: [{ ...kept, query: { reassign_to: USER_2 } }], used: ["L1.1", "L1.2"] });
    await expect(off({ op: OFF, ids: { id: "L1.1" }, query: { reassign_to: "me" } })).resolves.toMatchObject({ ok: true, proposals: [{ query: { reassign_to: USER_ME } }] });
    // A query string cannot say null: nobody is kept as nothing written, which is what is sent.
    await expect(off({ op: OFF, ids: { id: "L1.1" }, query: { reassign_to: null } })).resolves.toEqual({ ok: true, proposals: [{ ...kept, query: {} }], used: ["L1.1"] });
  });

  it("never proposes it for the person asking, however their row is named", async () => {
    await expect(off({ op: OFF, ids: { id: "L1.3" } })).resolves.toEqual({ ok: false, why: "ones_own" });
    await expect(off({ op: OFF, ids: { id: "L1.3" }, query: { reassign_to: "L1.1" } })).resolves.toEqual({ ok: false, why: "ones_own" });
    await expect(off({ op: OFF, ids: { id: "L1.*" } })).resolves.toEqual({ ok: false, why: "ones_own" });
    // Me is a person, and the path takes a row of the team: it is refused as the wrong thing there.
    await expect(off({ op: OFF, ids: { id: "me" } })).resolves.toMatchObject({ ok: false, why: "not_a_row", at: "ids.id" });
    await expect(off({ op: OFF, ids: { id: "L2.1" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row", at: "ids.id" });
    // The words say whose it is to do and where to ask, and nothing of the request.
    expect(LOU_PROPOSAL_REFUSALS.ones_own).toBe(
      "That is the person asking, and this is only ever done to somebody else. Leaving the workspace is theirs to do: the actions tool says where.",
    );
  });

  it("proposes nothing for a row whose person the server cannot read", async () => {
    await expect(off({ op: OFF, ids: { id: "L1.4" } })).resolves.toMatchObject({ ok: false, why: "not_a_row", at: "ids.id" });
  });

  it("gives nobody their own work as they leave", async () => {
    await expect(off({ op: OFF, ids: { id: "L1.1" }, query: { reassign_to: "L1.1" } })).resolves.toEqual({
      ok: false,
      why: "not_valid",
      problems: ["reassign_to: it names the same person again. Name somebody else, or leave it out"],
    });
    await expect(off({ op: OFF, ids: { id: "L1.1" }, query: { reassign_to: "L2.1" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
  });

  it("names every such operation by a path id the server can read whose it is", () => {
    expect(Object.keys(LOU_NEVER_ONESELF)).toEqual([OFF]);
    for (const [op, never] of Object.entries(LOU_NEVER_ONESELF)) {
      expect(louPathTables(op).find((one) => one.name === never.param)?.table, op).toBe(never.table);
      expect((follows as Record<string, Record<string, string>>)[never.table]?.[never.user], op).toBe("profiles.user_id");
    }
  });
});

describe("time off", () => {
  const ADD = "POST /v1/planner/time-off";
  const GONE = "DELETE /v1/planner/time-off/:id";
  const USER_2 = "dddddddd-0000-4000-8000-000000000002";
  const OFF_THEIRS = "aaaaaaaa-0000-4000-8000-0000000000f1";
  const OFF_MINE = "aaaaaaaa-0000-4000-8000-0000000000f2";
  const OFF_UNREAD = "aaaaaaaa-0000-4000-8000-0000000000f3";
  const MARCH_10 = new Date("2026-03-10T15:00:00Z");

  /** L1 two of the crew. L2 three times off: a colleague's, the person's own, and one whose person cannot be read. */
  const away = (now = MARCH_10): LouLedger => {
    const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now });
    made.record("query", { table: "profiles", columns: ["display_name"] }, { rows: [{ display_name: "Alex" }, { display_name: "Robin" }], more: false, ids: [USER_1, USER_2] });
    made.record("query", { table: "member_time_off", columns: ["starts_on"] }, {
      rows: [{ starts_on: "2026-03-12" }, { starts_on: "2026-03-20" }, { starts_on: "2026-04-01" }],
      more: false,
      ids: [OFF_THEIRS, OFF_MINE, OFF_UNREAD],
    });
    return made;
  };
  const asked: string[] = [];
  const whose: LouFollow = (table, id, column) => {
    asked.push(`${table} ${id} ${column}`);
    const held: Record<string, string> = { [`member_time_off ${OFF_THEIRS} user_id`]: USER_1, [`member_time_off ${OFF_MINE} user_id`]: USER_ME };
    return Promise.resolve(held[`${table} ${id} ${column}`] ?? null);
  };
  const as = (role: "owner" | "admin" | "member" | "read_only", change: Parameters<typeof louResolveChange>[0], now = MARCH_10) => louResolveChange(change, away(now), { role, userId: USER_ME }, whose);
  const days = { from: "2026-03-12", to: "2026-03-14" };
  const kept = { press: "crew_change", reaches: [], leftOut: [], more: false };

  it("adds days off for somebody, and the server writes the week the answer shows and that it is no Undo", async () => {
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", ...days } })).resolves.toEqual({
      ok: true,
      proposals: [{ ...kept, op: ADD, ids: {}, body: { assignee_id: USER_1, ...days, day: "2026-03-12", days: 7, undo: false }, query: null }],
      used: ["L1.1"],
    });
    await expect(as("owner", { op: ADD, body: { assignee_id: "me", ...days } })).resolves.toMatchObject({ ok: true, proposals: [{ body: { assignee_id: USER_ME, undo: false } }] });
    // One day is a first and a last day that are the same.
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.2", from: "2026-03-12", to: "2026-03-12" } })).resolves.toMatchObject({ ok: true });
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.2", from: "2026-03-14", to: "2026-03-12" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
  });

  it("proposes no days that are over where the workspace is, and says what day it is", async () => {
    expect(LOU_NOT_OVER).toEqual({ [ADD]: "to", "POST /v1/on-call": "ends_at" });
    const over = { ok: false, why: "not_valid", problems: ["body.to: that day is over. It is 2026-03-10 today, so give days from today on"] };
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2020-01-06", to: "2020-01-07" } })).resolves.toEqual(over);
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2026-03-08", to: "2026-03-09" } })).resolves.toEqual(over);
    // Days that end today or later are to come, also where they began before today.
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2026-03-10", to: "2026-03-10" } })).resolves.toMatchObject({ ok: true });
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2026-03-08", to: "2026-03-10" } })).resolves.toMatchObject({ ok: true });
    // Today is the workspace's: late in the evening in Toronto, the ninth of March is over and the tenth is not.
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2026-03-10", to: "2026-03-10" } }, new Date("2026-03-11T03:30:00Z"))).resolves.toMatchObject({ ok: true });
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", from: "2026-03-10", to: "2026-03-10" } }, new Date("2026-03-11T05:30:00Z"))).resolves.toMatchObject({
      ok: false,
      problems: ["body.to: that day is over. It is 2026-03-11 today, so give days from today on"],
    });
    // Taking days back is for any days, also ones that are over.
    await expect(as("owner", { op: GONE, ids: { id: "L2.1" } })).resolves.toMatchObject({ ok: true });
  });

  it("tells Lou of a field it wrote wrong, and never of one the server writes from it", async () => {
    const missing = await as("owner", { op: ADD, body: { assignee_id: "L1.1", to: "2026-03-14" } });
    expect(missing).toMatchObject({ ok: false, why: "not_valid" });
    const problems = missing.ok ? [] : (missing.problems ?? []);
    expect(problems.some((problem) => problem.startsWith("body.from:"))).toBe(true);
    expect(problems.filter((problem) => /^body\.(day|days|task|undo):/u.test(problem))).toEqual([]);
  });

  it("removes days off, with the week of the day it is where the workspace is", async () => {
    await expect(as("owner", { op: GONE, ids: { id: "L2.1" } })).resolves.toEqual({
      ok: true,
      proposals: [{ ...kept, op: GONE, ids: { id: OFF_THEIRS }, body: null, query: { day: "2026-03-10", days: 7, undo: "false" } }],
      used: ["L2.1"],
    });
    // Late in the evening in Toronto it is already the next day in London: the day is the workspace's.
    await expect(as("owner", { op: GONE, ids: { id: "L2.1" } }, new Date("2026-03-11T03:30:00Z"))).resolves.toMatchObject({ proposals: [{ query: { day: "2026-03-10" } }] });
    await expect(as("owner", { op: GONE, ids: { id: "L2.*" } })).resolves.toMatchObject({ ok: true, proposals: [{ ids: { id: OFF_THEIRS } }, { ids: { id: OFF_MINE } }, { ids: { id: OFF_UNREAD } }] });
    // A time off is named by its row, and a person is not one.
    await expect(as("owner", { op: GONE, ids: { id: "L1.1" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row" });
  });

  it.each(["day", "days", "task", "undo"])("refuses Lou writing what the server writes: %s", async (name) => {
    const value = { day: "2026-03-12", days: 7, task: "L1.1", undo: false }[name];
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", ...days, [name]: value } })).resolves.toMatchObject({ ok: false });
    await expect(as("owner", { op: GONE, ids: { id: "L2.1" }, query: { [name]: name === "undo" ? "false" : value } })).resolves.toMatchObject({ ok: false });
    // The app's own Undo tells nobody: Lou never asks for it.
    await expect(as("owner", { op: ADD, body: { assignee_id: "L1.1", ...days, undo: true } })).resolves.toMatchObject({ ok: false });
    await expect(as("owner", { op: GONE, ids: { id: "L2.1" }, query: { undo: "true" } })).resolves.toMatchObject({ ok: false });
  });

  it("is anybody's for themselves, and an owner's or an admin's for a colleague, as the app keeps it", async () => {
    expect(LOU_OWN_OR_ROLE).toEqual({
      [ADD]: { roles: ["owner", "admin"], field: "assignee_id" },
      [GONE]: { roles: ["owner", "admin"], of: { param: "id", table: "member_time_off", user: "user_id" } },
    });
    for (const role of ["owner", "admin"] as const) {
      asked.length = 0;
      await expect(as(role, { op: ADD, body: { assignee_id: "L1.1", ...days } })).resolves.toMatchObject({ ok: true });
      await expect(as(role, { op: GONE, ids: { id: "L2.1" } })).resolves.toMatchObject({ ok: true });
      // Whose it is does not matter for them, so it is not read.
      expect(asked).toEqual([]);
    }
    await expect(as("member", { op: ADD, body: { assignee_id: "me", ...days } })).resolves.toMatchObject({ ok: true, proposals: [{ body: { assignee_id: USER_ME } }] });
    await expect(as("member", { op: ADD, body: { assignee_id: "L1.1", ...days } })).resolves.toEqual({ ok: false, why: "someone_elses" });
    await expect(as("member", { op: GONE, ids: { id: "L2.2" } })).resolves.toMatchObject({ ok: true, proposals: [{ ids: { id: OFF_MINE } }] });
    await expect(as("member", { op: GONE, ids: { id: "L2.1" } })).resolves.toEqual({ ok: false, why: "someone_elses" });
    // One of several that is a colleague's: none is kept.
    await expect(as("member", { op: GONE, ids: { id: "L2.*" } })).resolves.toMatchObject({ ok: false });
    // Whose it is cannot be read: it cannot be told from a colleague's.
    await expect(as("member", { op: GONE, ids: { id: "L2.3" } })).resolves.toMatchObject({ ok: false, why: "not_a_row", at: "ids.id" });
    // The words say who does it for somebody else, and nothing of the request.
    expect(LOU_PROPOSAL_REFUSALS.someone_elses).toBe("That is a colleague's, and the person asking may do this only for themselves: an owner or an admin does it for somebody else.");
  });
});

describe("on call", () => {
  const PUT = "POST /v1/on-call";
  const OFF = "DELETE /v1/on-call/:id";
  const USER_2 = "dddddddd-0000-4000-8000-000000000002";
  const SHIFT = "aaaaaaaa-0000-4000-8000-0000000000c1";
  const LINE = "aaaaaaaa-0000-4000-8000-0000000000c2";
  const NOON = new Date("2026-03-10T16:00:00Z");

  /** L1 two of the crew. L2 one shift. L3 one of the business's numbers. */
  const rota = (now: Date): LouLedger => {
    const made = new LouLedger({ timezone: "America/Toronto", locale: "en", now });
    made.record("query", { table: "profiles", columns: ["display_name"] }, { rows: [{ display_name: "Alex" }, { display_name: "Robin" }], more: false, ids: [USER_1, USER_2] });
    made.record("query", { table: "on_call_rota", columns: ["starts_at"] }, { rows: [{ starts_at: "2026-03-13T22:00:00Z" }], more: false, ids: [SHIFT] });
    made.record("query", { table: "phone_numbers", columns: ["label"] }, { rows: [{ label: "Main line" }], more: false, ids: [LINE] });
    return made;
  };
  const as = (role: "owner" | "admin" | "member" | "read_only", change: Parameters<typeof louResolveChange>[0], now = NOON) =>
    louResolveChange(change, rota(now), { role, userId: USER_ME }, () => Promise.resolve(null));
  const tonight = { starts_at: "2026-03-10T22:00:00Z", ends_at: "2026-03-11T12:00:00Z" };
  const kept = { press: "careful", reaches: [], leftOut: [], more: false };

  it("puts somebody on call from one time to another, and a press of its own", async () => {
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", ...tonight } })).resolves.toEqual({
      ok: true,
      proposals: [{ ...kept, op: PUT, ids: {}, body: { user_id: USER_1, ...tonight }, query: null }],
      used: ["L1.1"],
    });
    await expect(as("admin", { op: PUT, body: { user_id: "me", ...tonight } })).resolves.toMatchObject({ ok: true, proposals: [{ body: { user_id: USER_ME } }] });
    // Who it is has to be somebody Lou looked up: a name or an id written out is neither.
    await expect(as("owner", { op: PUT, body: { user_id: "Alex", ...tonight } })).resolves.toMatchObject({ ok: false });
    await expect(as("owner", { op: PUT, body: { user_id: USER_1, ...tonight } })).resolves.toMatchObject({ ok: false });
    await expect(as("owner", { op: PUT, body: { user_id: "L3.1", ...tonight } })).resolves.toEqual({
      ok: false,
      why: "wrong_kind_of_row",
      at: "user_id",
      takes: "It takes a crew member: a row of company_members or profiles, such as L1.2, or me.",
    });
  });

  it("is for every number: a shift for one number only is not Lou's to write", async () => {
    // The app puts somebody on call for all numbers and shows every shift as that.
    for (const phone_number_id of ["L3.1", null]) {
      await expect(as("owner", { op: PUT, body: { user_id: "L1.1", ...tonight, phone_number_id } }), String(phone_number_id)).resolves.toEqual({ ok: false, why: "not_lous" });
    }
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", ...tonight, phone_number_id: LINE } })).resolves.toEqual({ ok: false, why: "typed_an_id" });
  });

  it("proposes no shift that is over, and says what time it is", async () => {
    const over = { ok: false, why: "not_valid", problems: ["body.ends_at: that time has passed. It is 2026-03-10T16:00:00.000Z now, so give a time still to come"] };
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2025-03-10T22:00:00Z", ends_at: "2025-03-11T12:00:00Z" } })).resolves.toEqual(over);
    // Earlier today is over too: a time has passed once it has, whatever day it is on.
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T09:00:00Z", ends_at: "2026-03-10T15:59:00Z" } })).resolves.toEqual(over);
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T09:00:00Z", ends_at: "2026-03-10T16:00:00Z" } })).resolves.toEqual(over);
    // One that began before now and is still running is to come.
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T09:00:00Z", ends_at: "2026-03-10T16:01:00Z" } })).resolves.toMatchObject({ ok: true });
    // Taking a shift away is for any shift Lou can read.
    await expect(as("owner", { op: OFF, ids: { id: "L2.1" } }, new Date("2026-03-20T16:00:00Z"))).resolves.toMatchObject({ ok: true });
  });

  it("keeps the route's own rules: a shift ends after it starts and runs a month at most", async () => {
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-11T12:00:00Z", ends_at: "2026-03-10T22:00:00Z" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T22:00:00Z", ends_at: "2026-04-11T22:00:00Z" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T22:00:00Z", ends_at: "2026-04-10T21:00:00Z" } })).resolves.toMatchObject({ ok: true });
    // A time is written whole. A day alone, or a clock with no place it is counted from, is not one.
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10", ends_at: "2026-03-11" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", starts_at: "2026-03-10T22:00:00", ends_at: "2026-03-11T12:00:00" } })).resolves.toMatchObject({ ok: false, why: "not_valid" });
    await expect(as("owner", { op: PUT, body: { user_id: "L1.1", ...tonight, note: "x" } })).resolves.toMatchObject({ ok: false });
  });

  it("takes a shift away by the row Lou read it in", async () => {
    await expect(as("owner", { op: OFF, ids: { id: "L2.1" } })).resolves.toEqual({ ok: true, proposals: [{ ...kept, op: OFF, ids: { id: SHIFT }, body: null, query: null }], used: ["L2.1"] });
    await expect(as("owner", { op: OFF, ids: { id: "L1.1" } })).resolves.toMatchObject({ ok: false, why: "wrong_kind_of_row", at: "ids.id" });
    await expect(as("owner", { op: OFF, ids: { id: SHIFT } })).resolves.toMatchObject({ ok: false });
    await expect(as("owner", { op: OFF, ids: { id: "L2.1" }, body: { user_id: "L1.1" } })).resolves.toMatchObject({ ok: false });
  });

  it("is only an owner's or an admin's to propose, as in the app", async () => {
    for (const role of ["member", "read_only"] as const) {
      await expect(as(role, { op: PUT, body: { user_id: "L1.1", ...tonight } }), role).resolves.toEqual(await as(role, { op: "DELETE /v1/members/:id", ids: { id: "L1.1" } }));
      await expect(as(role, { op: OFF, ids: { id: "L2.1" } }), role).resolves.toMatchObject({ ok: false });
      await expect(as(role, { op: PUT, body: { user_id: "L1.1", ...tonight } }), role).resolves.toMatchObject({ ok: false });
    }
  });
});

describe("an item of a list is named by its words", () => {
  const TICK = "PATCH /v1/tasks/:id/checklist/:lineId";
  const OFF = "DELETE /v1/tasks/:id/checklist/:lineId";
  const VALVE = "aaaaaaaa-1111-4111-8111-000000000001";
  const PUMP = "aaaaaaaa-1111-4111-8111-000000000002";
  const list = [
    { id: VALVE, text: "Shut the valve", done: false },
    { id: PUMP, text: "Check the pump", done: true },
  ];
  /** The list a task holds, as the person reads it. Each read is noted. */
  const holding = (held: unknown, reads: string[] = []) => (at: { table: string; param: string; column: string }, id: string) => {
    reads.push(`${at.table} ${id} ${at.column}`);
    return Promise.resolve(held);
  };
  const named = (change: Parameters<typeof louResolveChange>[0], ...held: [unknown?, string[]?]) => louResolveChange(change, ledger(), WHO, following(), holding(held.length === 0 ? list : held[0], held[1]));

  it("is told to Lou as words to write, and is no row of any table", () => {
    expect(LOU_HELD_PARTS).toEqual({ tasks: { lineId: { under: "id", table: "tasks", column: "checklist", by: "id", words: "text" } } });
    expect(louPathRows(TICK)).toEqual({ id: { row_of: "tasks" }, lineId: { words_of_one_item_of: "checklist" } });
    expect(louPathTables(OFF)).toEqual([
      { name: "id", table: "tasks", held: null },
      { name: "lineId", table: null, held: LOU_HELD_PARTS.tasks?.lineId },
    ]);
    // The list it is an entry of is one Lou may read, on the record the path names first.
    for (const parts of Object.values(LOU_HELD_PARTS)) {
      for (const part of Object.values(parts)) expect(Object.keys((readable as Record<string, Record<string, string>>)[part.table] ?? {}), part.table).toContain(part.column);
    }
  });

  it("finds the item in the list the task holds, and keeps the id the list names it by", async () => {
    const reads: string[] = [];
    const made = await named({ op: TICK, ids: { id: "L1.1", lineId: "Shut the valve" }, body: { done: true } }, list, reads);
    expect(made).toEqual({
      ok: true,
      proposals: [{ op: TICK, ids: { id: TASK_1, lineId: VALVE }, body: { done: true }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false }],
      used: ["L1.1"],
    });
    // The list is read on the task the row names, once.
    expect(reads).toEqual([`tasks ${TASK_1} checklist`]);
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Check the pump" } })).resolves.toMatchObject({ ok: true, proposals: [{ op: OFF, ids: { id: TASK_1, lineId: PUMP }, body: null }] });
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Check the pump" }, body: { text: " Check the sump pump " } })).resolves.toMatchObject({
      ok: true,
      proposals: [{ ids: { lineId: PUMP }, body: { text: "Check the sump pump" } }],
    });
  });

  it("takes the words in another case or with other spaces, and nothing that only reads nearly the same", async () => {
    for (const words of ["shut the valve", "  Shut   the valve ", "SHUT THE VALVE"]) {
      await expect(named({ op: OFF, ids: { id: "L1.1", lineId: words } }), words).resolves.toMatchObject({ ok: true, proposals: [{ ids: { lineId: VALVE } }] });
    }
    for (const words of ["Shut the valve.", "Shut valve", "Shut the valves", "the valve", "Shut the valve Check the pump", "valve", "Shut the", "S"]) {
      await expect(named({ op: OFF, ids: { id: "L1.1", lineId: words } }), words).resolves.toEqual({ ok: false, why: "no_such_part", at: "ids.lineId" });
    }
    // The words as written win over the same words in another case.
    const cased = [{ id: VALVE, text: "Call Sam", done: false }, { id: PUMP, text: "call sam", done: false }];
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "call sam" } }, cased)).resolves.toMatchObject({ ok: true, proposals: [{ ids: { lineId: PUMP } }] });
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "CALL SAM" } }, cased)).resolves.toEqual({ ok: false, why: "parts_read_alike", at: "ids.lineId" });
  });

  it("names none where two items read the same", async () => {
    const twice = [...list, { id: "aaaaaaaa-1111-4111-8111-000000000003", text: "Shut the valve", done: true }];
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Shut the valve" }, body: { done: true } }, twice)).resolves.toEqual({ ok: false, why: "parts_read_alike", at: "ids.lineId" });
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Shut  the valve" } }, [...list, { id: "aaaaaaaa-1111-4111-8111-000000000003", text: "Shut the  valve", done: true }])).resolves.toEqual({
      ok: false,
      why: "parts_read_alike",
      at: "ids.lineId",
    });
    // The other item is still named.
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Check the pump" } }, twice)).resolves.toMatchObject({ ok: true });
  });

  it("names none where two items differ only in what nobody can see", async () => {
    const OTHER = "aaaaaaaa-1111-4111-8111-000000000003";
    const alike = { ok: false, why: "parts_read_alike", at: "ids.lineId" };
    // A character of no width, a soft hyphen, a mark that turns the line, a letter in its wide form, a blank braille cell,
    // a control character: each reads as the same words on a card.
    for (const unseen of ["Shut the valve\u200B", "Shut the val\u00ADve", "\u202EShut the valve", "\uFEFFShut the valve", "\uFF33hut the valve", "Shut\u2060 the valve\uFE0F", "Shut the valve\u2800", "Shut the\u0007 valve", "Shut\tthe\u0085 valve", "Shut \u200B the valve"]) {
      const both = [...list, { id: OTHER, text: unseen, done: true }];
      for (const op of [TICK, OFF]) {
        const body = op === TICK ? { done: true } : undefined;
        for (const lineId of ["Shut the valve", unseen, "shut the valve"]) {
          await expect(named({ op, ids: { id: "L1.1", lineId }, body }, both), `${JSON.stringify(unseen)} ${op} ${JSON.stringify(lineId)}`).resolves.toEqual(alike);
        }
      }
      // The other item is still named, and so is that one where it stands alone: by the words a person sees.
      await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Check the pump" } }, both)).resolves.toMatchObject({ ok: true });
      const alone = [{ id: OTHER, text: unseen, done: true }, list[1]];
      await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Shut the valve" } }, alone)).resolves.toMatchObject({ ok: true, proposals: [{ ids: { lineId: OTHER } }] });
    }
    // Case is seen, so the one written as it stands is still named beside one in capitals with such a character.
    const cased = [...list, { id: OTHER, text: "SHUT THE VALVE\u200B", done: true }];
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Shut the valve" } }, cased)).resolves.toMatchObject({ ok: true, proposals: [{ ids: { lineId: VALVE } }] });
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "shut the valve" } }, cased)).resolves.toEqual(alike);
    // A mark hidden between a letter and its accent changes nothing: it is the same letter.
    const accent = [{ id: VALVE, text: "Caf\u00E9 run", done: false }, { id: OTHER, text: "Cafe\u034F\u0301 run", done: false }];
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Caf\u00E9 run" } }, accent)).resolves.toEqual(alike);
    // Words that are only what nobody can see are no words.
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "\u200B\u2060" } })).resolves.toMatchObject({ ok: false, why: "not_the_words" });
  });

  it("takes words only: no row, no copied value, nothing at all", async () => {
    for (const lineId of ["L1.2", "L1.2.title", "L1.*", "", "   ", null, 5, ["Shut the valve"], undefined]) {
      const reads: string[] = [];
      await expect(named({ op: OFF, ids: { id: "L1.1", lineId } }, list, reads), JSON.stringify(lineId)).resolves.toEqual({ ok: false, why: "not_the_words", at: "ids.lineId" });
      expect(reads).toEqual([]);
    }
    // An id is never typed, here as anywhere.
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: VALVE } })).resolves.toEqual({ ok: false, why: "typed_an_id" });
    // The task is still a row.
    await expect(named({ op: OFF, ids: { id: "Change the filters", lineId: "Shut the valve" } })).resolves.toMatchObject({ ok: false, why: "not_a_row", at: "ids.id" });
  });

  it("names none in a list that cannot be read whole, or under an id the route would not find", async () => {
    const cannot = { ok: false, why: "cannot_name_that_yet" };
    const ask = { op: OFF, ids: { id: "L1.1", lineId: "Shut the valve" } };
    for (const held of [undefined, null, "Shut the valve", { id: VALVE, text: "Shut the valve" }, [...list, "Shut the valve"], [...list, { text: "Rinse" }], [{ id: 5, text: "Shut the valve" }], [{ id: VALVE, text: 5 }]]) {
      await expect(named(ask, held), JSON.stringify(held)).resolves.toEqual(cannot);
    }
    // Not an id, an id in capitals, or one that two items go by.
    await expect(named(ask, [{ id: "first", text: "Shut the valve", done: false }])).resolves.toEqual(cannot);
    await expect(named(ask, [{ id: VALVE.toUpperCase(), text: "Shut the valve", done: false }])).resolves.toEqual(cannot);
    await expect(named(ask, [list[0], { id: VALVE, text: "Rinse", done: false }])).resolves.toEqual(cannot);
    await expect(named(ask, [list[0], { id: VALVE.toUpperCase(), text: "Rinse", done: false }])).resolves.toEqual(cannot);
    // With nothing to read the list by, nothing is named.
    await expect(resolve(ask)).resolves.toEqual(cannot);
  });

  it("proposes nothing where the item holds already what the change would set", async () => {
    const asIs = (field: string) => ({ ok: false, why: "not_valid", problems: [`body.${field}: the item holds that already, so there is nothing to change`] });
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Check the pump" }, body: { done: true } })).resolves.toEqual(asIs("done"));
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Shut the valve" }, body: { done: false } })).resolves.toEqual(asIs("done"));
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "shut the valve" }, body: { text: "Shut the valve " } })).resolves.toEqual(asIs("text"));
    // Another case is another way to write it.
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Shut the valve" }, body: { text: "Shut the VALVE" } })).resolves.toMatchObject({ ok: true });
    await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Check the pump" }, body: { done: false } })).resolves.toMatchObject({ ok: true });
  });

  it("takes one of the two the route takes, and never both or neither", async () => {
    for (const body of [{}, null, undefined, { done: true, text: "Rinse" }, { text: "" }, { text: "   " }, { done: "yes" }, { done: true, at: 0 }, { text: "x".repeat(201) }]) {
      await expect(named({ op: TICK, ids: { id: "L1.1", lineId: "Shut the valve" }, body }), JSON.stringify(body)).resolves.toMatchObject({ ok: false, why: "not_valid" });
    }
    // Taking one off takes nothing with it.
    await expect(named({ op: OFF, ids: { id: "L1.1", lineId: "Shut the valve" }, body: { done: true } })).resolves.toMatchObject({ ok: false });
  });

  it("makes one change for each row of a lookup, each with the item of its own task", async () => {
    const reads: string[] = [];
    const made = await named({ op: TICK, ids: { id: "L1.*", lineId: "Shut the valve" }, body: { done: true } }, list, reads);
    expect(made).toMatchObject({ ok: true, proposals: [{ ids: { id: TASK_1, lineId: VALVE } }, { ids: { id: TASK_2, lineId: VALVE } }] });
    expect(reads).toEqual([`tasks ${TASK_1} checklist`, `tasks ${TASK_2} checklist`]);
  });
});

describe("what a record's own state rules out", () => {
  const SETTLED = "POST /v1/quotes/:id/settled";
  const UNPAID = "POST /v1/payment-requests/:id/unpaid";
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  /** Paid in cash, after it was texted to the customer. */
  const paid = { status: "paid", paid_at: "2027-03-01 10:00:00+00", paid_by: "cash", refunded_at: null, disputed_at: null, cancelled_by: null, quote_id: null, message_id: id(70), reminded_at: null };
  const asked = { ...paid, status: "requested", paid_at: null, paid_by: null };
  const dropped = { ...asked, status: "cancelled", cancelled_by: id(3) };
  const A_TIME = "2027-03-02 10:00:00+00";

  it("is asked of the changes the app decides by the record, with columns Lou may read", () => {
    expect(Object.keys(LOU_ONLY_WHILE).toSorted()).toEqual([UNPAID, SETTLED, "DELETE /v1/on-call/:id"].toSorted());
    for (const [op, only] of Object.entries(LOU_ONLY_WHILE)) {
      expect(louOperation(op), op).toBeDefined();
      expect(op).toContain(`:${only.param}`);
      expect(louPathTables(op), op).toEqual([{ name: only.param, table: only.table, held: null }]);
      const columns = Object.keys((readable as Record<string, Record<string, string>>)[only.table] ?? {});
      expect(only.reads.filter((column) => !columns.includes(column)), op).toEqual([]);
      expect(new Set(only.reads).size, op).toBe(only.reads.length);
    }
    // Whether another shift reads the same as this one is the list's to say, since the other may not be on it. Anything but a plain no keeps the card back.
    const off = LOU_ONLY_WHILE["DELETE /v1/on-call/:id"];
    expect(off).toMatchObject({ table: "on_call_rota", reads: ["written_twice"] });
    expect(off?.rules({ written_twice: "false" })).toBeNull();
    expect(off?.rules({ written_twice: "true" })).toBe("there_twice");
    for (const unread of [null, "", "f", "no", "FALSE"]) expect(off?.rules({ written_twice: unread }), String(unread)).toBe("unclear_state");
    expect(off?.rules({})).toBe("unclear_state");
  });

  it("asks of a new stretch of somebody's time whether they hold it already, by fields the request has and columns Lou may read", () => {
    expect(LOU_ONCE_ONLY).toEqual({ "POST /v1/on-call": { table: "on_call_rota", who: "user_id", first: "starts_at", last: "ends_at", all: "phone_number_id" } });
    for (const [op, once] of Object.entries(LOU_ONCE_ONLY)) {
      const columns = Object.keys((readable as Record<string, Record<string, string>>)[once.table] ?? {});
      expect([once.who, once.first, once.last, once.all].filter((column) => !columns.includes(column)), op).toEqual([]);
      const operation = louOperation(op);
      const shape = (operation === undefined ? {} : (louRequestShape(operation).body ?? {})) as { properties?: Record<string, unknown> };
      const fields = Object.keys(shape.properties ?? {});
      expect([once.who, once.first, once.last].filter((field) => !fields.includes(field)), op).toEqual([]);
      // It is said of the person, so the same operation has to be one that names who it is for.
      expect(LOU_STILL_ON_THE_TEAM[op], op).toBe(once.who);
    }
  });

  it.each([
    ["accepted", null],
    ["draft", "not_accepted"],
    ["sent", "not_accepted"],
    ["declined", "not_accepted"],
    ["expired", "not_accepted"],
    ["withdrawn", "not_accepted"],
    ["Accepted", "not_accepted"],
    [null, "not_accepted"],
  ])("says what is left to bill only of a quote the customer accepted: %s", (status, why) => {
    expect(LOU_ONLY_WHILE[SETTLED]?.rules({ status })).toBe(why);
  });

  it.each([
    ["paid in cash, and the customer was texted", paid, null],
    ["paid by cheque", { ...paid, paid_by: "cheque" }, null],
    ["paid by transfer", { ...paid, paid_by: "transfer" }, null],
    ["paid some other way", { ...paid, paid_by: "other" }, null],
    ["written down for nothing else and paid by hand", { ...paid, message_id: null }, null],
    ["written down for a quote, and the customer was reminded of it", { ...paid, quote_id: id(90), message_id: null, reminded_at: A_TIME }, null],
    ["for a quote, and texted", { ...paid, quote_id: id(90) }, null],
    ["called off by somebody", dropped, null],
    // The app may remove it: no text of it is kept, and the quote says by itself what is left to bill.
    ["only written down for a quote", { ...paid, quote_id: id(90), message_id: null }, "would_remove"],
    ["paid by card", { ...paid, paid_by: "card" }, "by_card"],
    ["paid by card and refunded", { ...paid, paid_by: "card", refunded_at: A_TIME }, "by_card"],
    ["paid by card and disputed", { ...paid, paid_by: "card", disputed_at: A_TIME }, "by_card"],
    ["still asked for", asked, "still_owed"],
    ["run out", { ...asked, status: "expired" }, "still_owed"],
    ["called off with nobody's name on it", { ...dropped, cancelled_by: null }, "called_off"],
    // Nothing the app writes: what a press would do to it is not known.
    ["paid with no word on how", { ...paid, paid_by: null }, "unclear_state"],
    ["paid in a way the app does not know", { ...paid, paid_by: "barter" }, "unclear_state"],
    ["paid by hand and refunded", { ...paid, refunded_at: A_TIME }, "unclear_state"],
    ["paid by hand and disputed", { ...paid, disputed_at: A_TIME }, "unclear_state"],
    ["asked for and with a day it was paid", { ...asked, paid_at: A_TIME }, "unclear_state"],
    ["asked for and refunded", { ...asked, refunded_at: A_TIME }, "unclear_state"],
    ["run out and disputed", { ...asked, status: "expired", disputed_at: A_TIME }, "unclear_state"],
    ["called off and with a day it was paid", { ...dropped, paid_at: A_TIME }, "unclear_state"],
    ["called off and refunded", { ...dropped, refunded_at: A_TIME }, "unclear_state"],
    ["in a state the app does not know", { ...paid, status: "settled" }, "unclear_state"],
    ["in no state", { ...paid, status: null }, "unclear_state"],
  ])("makes money owed again only where the app would take the payment back: %s", (_what, held, why) => {
    expect(LOU_ONLY_WHILE[UNPAID]?.rules(held)).toBe(why);
  });
});
