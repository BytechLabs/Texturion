import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LOU_ALWAYS_SAID, LOU_CARD_NOT_YET, LOU_CARD_WORDS, LOU_SENDS_THE_SERVERS_WORDS, LOU_SHOWN_WITH, louCard, louCardFields, louCardRefusal, louCardShape, louCardUnshown, louMarked, louProposable, louReadsAs } from "./lou-card";
import type { LouNames, LouSeen } from "./lou-card";
import type { LouShowing } from "./lou-facts";
import { LOU_OPERATIONS, LOU_REACHES, louCheckRequest, louOperation, louRequestShape } from "./lou-operations";
import type { LouOperation } from "./lou-operations";
import { louSeenAs } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";

/** Sample ids, each plainly made up. */
const TASK_1 = "aaaaaaaa-0000-4000-8000-000000000001";
const USER_1 = "dddddddd-0000-4000-8000-000000000001";
const USER_2 = "dddddddd-0000-4000-8000-000000000002";
const CONVERSATION_1 = "ffffffff-0000-4000-8000-000000000001";
const TAG_1 = "eeeeeeee-0000-4000-8000-000000000001";
const TAG_2 = "eeeeeeee-0000-4000-8000-000000000002";
const QUOTE_1 = "bbbbbbbb-0000-4000-8000-000000000001";
const SCHEDULED_1 = "cccccccc-0000-4000-8000-000000000001";
const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/iu;

const EN: LouShowing = { timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") };
const FR: LouShowing = { ...EN, locale: "fr" };

/** A value on a card that is no record, or a record that has nothing beside its name. */
const t = (text: string, which: string | null = null, quoted = false) => ({ text, which, quoted });
/** Names as they are read for a card, from a plain list: nothing says which, and none is a quotation. */
const called = (names: ReadonlyMap<string, string>): LouNames => ({
  get(id) {
    const name = names.get(id);
    return name === undefined ? undefined : { name, which: null, quoted: false };
  },
});

const NAMES = new Map([
  [TASK_1, "Change the filters"],
  [USER_1, "Alex"],
  [USER_2, "Robin"],
  [CONVERSATION_1, "Sam Example"],
  [TAG_1, "Spring"],
  [TAG_2, "Summer"],
  [QUOTE_1, "Quote for Sam Example"],
  [SCHEDULED_1, "Text to Sam Example"],
]);
const SEEN: LouSeen = { names: called(NAMES), before: null, currency: null };

function proposal(op: string, ids: Record<string, string>, body: unknown, more: Partial<LouProposal> = {}): LouProposal {
  return { op, ids, body, query: null, press: "crew_change", reaches: [], leftOut: [], more: false, ...more };
}

function operationOf(op: string): LouOperation {
  const found = louOperation(op);
  if (found === undefined) throw new Error(`no such operation: ${op}`);
  return found;
}

/** Every field an operation's body or query takes, whichever way the route takes it. */
function takes(operation: LouOperation): string[] {
  const shape = louRequestShape(operation);
  const ways = [shape.body, shape.query].flatMap((part) => {
    const one = (part ?? {}) as { properties?: Record<string, unknown>; anyOf?: { properties?: Record<string, unknown> }[] };
    return [one, ...(one.anyOf ?? [])];
  });
  return [...new Set(ways.flatMap((way) => Object.keys(way.properties ?? {})))];
}

describe("the words of a card", () => {
  const pairs: [string, unknown][] = [];
  const walk = (value: unknown, at: string): void => {
    if (Array.isArray(value)) pairs.push([at, value]);
    else if (typeof value === "object" && value !== null) for (const [key, inner] of Object.entries(value)) walk(inner, `${at} > ${key}`);
  };
  walk(LOU_CARD_WORDS, "words");

  it("are English and French, each said and neither long", () => {
    expect(pairs.length).toBeGreaterThan(200);
    for (const [at, pair] of pairs) {
      expect(pair, at).toHaveLength(2);
      for (const said of pair as unknown[]) {
        expect(typeof said === "string" && said.trim() === said && said.length > 0 && said.length <= 200, at).toBe(true);
      }
    }
  });

  it("say task and never job, with no middle dot and no long dash", () => {
    for (const [at, pair] of pairs) {
      const [english, french] = pair as [string, string];
      expect(`${english} ${french}`, at).not.toMatch(/[·—–]/u);
      expect(english, at).not.toMatch(/\bjobs?\b/iu);
    }
  });

  it("name every operation, and no operation that is not there", () => {
    expect(Object.keys(LOU_CARD_WORDS.operations).toSorted()).toEqual(LOU_OPERATIONS.map((one) => one.op).toSorted());
    // Two operations never share a name in either language: a person tells them apart by it.
    for (const at of [0, 1] as const) {
      const said = Object.values(LOU_CARD_WORDS.operations).map((pair) => pair[at]);
      expect(said.filter((name, index) => said.indexOf(name) !== index)).toEqual([]);
    }
  });

  it("hold no word for a field, a value or an id that no operation has", () => {
    const fields = new Set(LOU_OPERATIONS.flatMap((operation) => takes(operation)));
    expect(Object.keys(LOU_CARD_WORDS.fields).filter((field) => !fields.has(field))).toEqual([]);
    expect(Object.keys(LOU_CARD_WORDS.values).filter((field) => !fields.has(field))).toEqual([]);
    for (const key of [...Object.keys(LOU_CARD_WORDS.fieldsOf), ...Object.keys(LOU_CARD_WORDS.valuesOf)]) {
      const cut = key.lastIndexOf(" ");
      const operation = louOperation(key.slice(0, cut));
      expect(operation === undefined ? [] : takes(operation), key).toContain(key.slice(cut + 1));
    }
    // A choice said for one operation has a word for each value its route takes, and for no other.
    for (const [key, said] of Object.entries(LOU_CARD_WORDS.valuesOf)) {
      const cut = key.lastIndexOf(" ");
      type Way = { properties?: Record<string, { enum?: unknown[]; type?: string }> };
      const shape = louRequestShape(operationOf(key.slice(0, cut))).body as (Way & { anyOf?: Way[] }) | null;
      // A yes or no takes the two of them.
      const values = (node: { enum?: unknown[]; type?: string } | undefined) => (node?.type === "boolean" ? [true, false] : (node?.enum ?? []));
      const taken = [shape ?? {}, ...(shape?.anyOf ?? [])].flatMap((way) => values(way.properties?.[key.slice(cut + 1)])).filter((value) => value !== null);
      expect(Object.keys(said).toSorted(), key).toEqual(taken.map(String).toSorted());
    }
    const params = new Set(LOU_OPERATIONS.flatMap((one) => [...one.op.matchAll(/:(\w+)/gu)].map((found) => found[1])));
    expect(Object.keys(LOU_CARD_WORDS.ids).filter((name) => !params.has(name))).toEqual([]);
    expect(Object.keys(LOU_CARD_WORDS.reaches).toSorted()).toEqual([...LOU_REACHES].toSorted());
  });
});

describe("what a card can show", () => {
  it("leaves out the operations it cannot show whole, listed here so that the list only shrinks on purpose", () => {
    const servers = [...LOU_SENDS_THE_SERVERS_WORDS];
    // A set of records in one request: what it does to each depends on fields a card would have to explain. Lou
    // writes one request a record instead, each with its own card.
    const sets = ["POST /v1/contacts/bulk", "POST /v1/conversations/bulk", "POST /v1/tasks/bulk", "POST /v1/scheduled-messages/drop"];
    const richer = [
      "PUT /v1/appointment-reminders",
      "DELETE /v1/blocked-senders/:id",
      "PUT /v1/contact-fields",
      "PUT /v1/dispatch/shifts",
      "POST /v1/dispatch/publish",
      "PATCH /v1/tasks/:id/photos/:noteId",
      "POST /v1/conversations/:id/payments",
      "PUT /v1/planner/bookings",
      "PUT /v1/planner/hours",
      "POST /v1/scheduled-messages/:id/restore",
      "POST /v1/trash/restore",
    ];
    // What moved over with D324 and still waits for its card: a record Lou cannot name yet (a view, an
    // invitation, a notification), or a field with no word. A PUT that may leave a field out waits
    // until the server fills in what is stored, whatever words it has.
    const moved = [
      "POST /v1/calendar/attention/:id/resolve",
      "PUT /v1/me/dashboard",
      "PUT /v1/me/dashboard-layout",
      "DELETE /v1/invites/:id",
      "PUT /v1/notification-prefs",
      "POST /v1/notifications/:id/read",
      "POST /v1/saved-views",
      "PATCH /v1/saved-views/:id",
      "DELETE /v1/saved-views/:id",
      "POST /v1/saved-views/reorder",
      "PUT /v1/saved-views/default",
    ];
    const left = LOU_OPERATIONS.filter((one) => !louCardFields(one).offered).map((one) => one.op);
    expect(left.toSorted()).toEqual([...servers, ...sets, ...richer, ...moved].toSorted());
    expect(servers).toEqual([
      "POST /v1/tasks/:id/photos/send",
      "POST /v1/messages/:id/retry",
      "POST /v1/payment-requests/:id/remind",
      "POST /v1/conversations/:id/payment-requests",
      "POST /v1/quotes/:id/send",
      "POST /v1/quotes/:id/remind",
      "POST /v1/quotes/:id/reminders",
      "POST /v1/scheduled-messages/send",
    ]);
    expect(servers.every((op) => louOperation(op) !== undefined)).toBe(true);
    // One more could be shown whole and is kept back until the server can read all its card needs.
    expect(LOU_CARD_NOT_YET).toEqual(["PATCH /v1/scheduled-messages/:id"]);
    expect(LOU_CARD_NOT_YET.every((op) => !left.includes(op))).toBe(true);
    expect(louProposable("owner").map((one) => one.op)).not.toContain("PATCH /v1/scheduled-messages/:id");
    expect(louProposable("owner")).toHaveLength(LOU_OPERATIONS.length - 35);
    expect(louProposable("owner")).toHaveLength(81);
    // Somebody who keeps the books reads no conversation. Theirs is only what is anybody's own.
    expect(louProposable("bookkeeper").map((one) => one.op)).toEqual(["POST /v1/notifications/mark-all-read", "POST /v1/notifications/mark-read"]);
  });

  it("offers a PUT only where nothing can be left out, since what a PUT leaves out is cleared", () => {
    const puts = LOU_OPERATIONS.filter((one) => one.op.startsWith("PUT ") && louCardFields(one).offered).map((one) => one.op);
    expect(puts).toEqual(["PUT /v1/conversations/:id/mute", "PUT /v1/conversations/:id/follow", "PUT /v1/tasks/:id/confirmation", "PUT /v1/tasks/:id/reminders"]);
    for (const op of puts) {
      const shape = louRequestShape(operationOf(op)).body as { properties?: object; required?: string[]; anyOf?: { properties?: object; required?: string[] }[] } | null;
      for (const way of shape === null ? [] : [shape, ...(shape.anyOf ?? [])]) {
        if (op.endsWith("/mute") && way.properties !== undefined && Object.keys(way.properties).length === 0) continue;
        expect(Object.keys(way.properties ?? {}).toSorted(), op).toEqual([...(way.required ?? [])].toSorted());
      }
    }
    // Every word in place is not enough for one that may leave a field out: the same body is shown whole
    // as a PATCH, which leaves alone what it does not name, and not offered as a PUT.
    const loose = z.object({ off: z.boolean(), title: z.string().optional() });
    expect(louCardFields({ ...operationOf("PATCH /v1/tasks/:id"), body: loose })).toMatchObject({ offered: true, unshown: [] });
    expect(louCardFields({ ...operationOf("PUT /v1/tasks/:id/reminders"), body: loose })).toMatchObject({ offered: false, unshown: [] });
    expect(louCardFields({ ...operationOf("PUT /v1/tasks/:id/reminders"), body: z.object({ off: z.boolean(), title: z.string() }) }).offered).toBe(true);
    expect(louCardFields(operationOf("PUT /v1/notification-prefs")).offered).toBe(false);
  });

  it("shows a change to what is only a person's own with its record and nothing made up", () => {
    const card = (op: string, body: unknown = null) => louCard(proposal(op, { id: CONVERSATION_1 }, body), SEEN, EN);
    expect(card("POST /v1/conversations/:id/read")).toMatchObject({ title: "Mark a conversation as read", about: { text: "Sam Example" }, lines: [], hears: [] });
    expect(card("PUT /v1/conversations/:id/follow")).toMatchObject({ title: "Follow a conversation", lines: [] });
    expect(card("PUT /v1/conversations/:id/mute", { duration: "8h" })?.lines).toEqual([{ label: "For", now: [t("Eight hours")], was: null, words: false, kept: false }]);
    expect(louCard(proposal("PUT /v1/conversations/:id/mute", { id: CONVERSATION_1 }, { duration: "forever" }), SEEN, FR)?.lines[0]).toMatchObject({ label: "Pendant", now: [t("Jusqu'à ce que vous la réactiviez")] });
    // A mute's end as a time is not Lou's: no time at all means for good, and a card would say "Nothing".
    const mute = operationOf("PUT /v1/conversations/:id/mute");
    expect(louCheckRequest(mute, { until: null })).toMatchObject({ ok: false, why: "not_lous", fields: ["until"] });
    expect(JSON.stringify(louRequestShape(mute))).not.toContain("until");
    expect(louCheckRequest(mute, { duration: "1w" })).toMatchObject({ ok: true, press: "crew_change", reaches: [] });
    // A voicemail goes to the Trash with a press of its own, and it is only the recording: no customer hears of it.
    expect(louCheckRequest(operationOf("DELETE /v1/calls/:id/voicemail"), null)).toMatchObject({ ok: true, press: "careful", reaches: [] });
    expect(louCard(proposal("POST /v1/notifications/mark-all-read", {}, null, { press: "careful" }), SEEN, EN)).toMatchObject({ title: "Mark all your notifications as read", about: null, press: "careful" });
    // Kept with the time it was proposed at, and the card says up to when, in the person's own time.
    const upTo = (showing: typeof EN) => louCard(proposal("POST /v1/notifications/mark-read", {}, { before: "2026-03-10T15:00:00.000Z" }, { press: "careful" }), SEEN, showing);
    expect(upTo(EN)).toMatchObject({ title: "Mark your notifications as read", about: null, press: "careful", lines: [{ label: "Up to", now: [t("Tuesday, March 10, 2026 at 11:00 a.m.")], was: null }] });
    expect(upTo(FR)).toMatchObject({ title: "Marquer vos notifications comme lues", lines: [{ label: "Jusqu'au", now: [t("mardi 10 mars 2026 à 11 h 00")] }] });
  });

  it("leaves out the fields it cannot show, listed here too", () => {
    const unshown = LOU_OPERATIONS.filter((one) => louCardFields(one).offered).flatMap((one) => louCardFields(one).unshown.map((field) => `${one.op} ${field}`));
    expect(unshown).toEqual([
      "POST /v1/conversations media",
      "POST /v1/conversations template_edited",
      "PATCH /v1/contacts/:id custom_fields",
      // What a text was written over (D330) is for an app with the field open.
      "PATCH /v1/contacts/:id notes_was",
      "PATCH /v1/conversations/:id emergency_at",
      "PATCH /v1/conversations/:id spam_reviewed",
      "PATCH /v1/conversations/:id spam_suspected",
      "POST /v1/messages/send media",
      "POST /v1/messages/send template_edited",
      // Reminders a quote sends by itself are texts the server writes: see the list of those.
      "PATCH /v1/quotes/:id auto_remind",
      // Several prices on one quote: a card shows one amount.
      "PATCH /v1/quotes/:id options",
      "POST /v1/quotes auto_remind",
      "POST /v1/quotes options",
      "POST /v1/scheduled-messages media",
      "POST /v1/tasks address",
      "POST /v1/tasks independent_source",
      "POST /v1/tasks repeat",
      "PATCH /v1/tasks/:id address",
      "PATCH /v1/tasks/:id description_was",
      "PATCH /v1/tasks/:id repeat",
    ]);
  });

  it("shows every field a route fills in by itself, or a card could never be made", () => {
    const filled: string[] = [];
    for (const operation of LOU_OPERATIONS.filter((one) => louCardFields(one).offered)) {
      const shape = louRequestShape(operation);
      for (const part of [shape.body, shape.query]) {
        const one = (part ?? {}) as { properties?: Record<string, { default?: unknown }>; anyOf?: { properties?: Record<string, { default?: unknown }> }[] };
        for (const way of [one, ...(one.anyOf ?? [])]) {
          for (const [field, inner] of Object.entries(way.properties ?? {})) {
            if (inner.default === undefined) continue;
            filled.push(`${operation.op} ${field}`);
            expect(louCardFields(operation).shown.has(field), `${operation.op} ${field}`).toBe(true);
          }
        }
      }
    }
    expect(filled).toEqual(["POST /v1/conversations/:id/snooze kind", "POST /v1/messages/send body", "POST /v1/scheduled-messages body"]);
    // As the route's own schema reads them, nothing is left that a card cannot show.
    for (const [op, body] of [
      ["POST /v1/conversations/:id/snooze", { until: "2026-03-12T14:00:00Z" }],
      ["POST /v1/messages/send", { conversation_id: CONVERSATION_1, body: "See you at ten." }],
      ["POST /v1/scheduled-messages", { conversation_id: CONVERSATION_1, body: "See you at ten.", send_at: "2026-03-12T14:00:00Z" }],
      ["PATCH /v1/tasks/:id", { title: "Winter check", scope: "future" }],
      ["POST /v1/tasks", { title: "Winter check" }],
    ] as const) {
      const checked = louCheckRequest(operationOf(op), body);
      expect(checked.ok, op).toBe(true);
      expect(checked.ok ? louCardRefusal({ ...proposal(op, op.includes(":id") ? { id: TASK_1 } : {}, checked.body), query: checked.query }) : "refused", op).toBeNull();
    }
  });

  it("says how each kind of field is shown", () => {
    const task = louCardFields(operationOf("PATCH /v1/tasks/:id")).shown;
    expect(Object.fromEntries(task)).toEqual({
      done: "yes_no",
      title: "words",
      description: "words",
      assignee_ids: "records",
      assigned_user_id: "record",
      due_at: "time",
      due_on: "day",
      contact_id: "record",
      conversation_id: "record",
      priority: "choice",
      scope: "choice",
    });
    expect(louCardFields(operationOf("PATCH /v1/quotes/:id")).shown.get("amount_cents")).toBe("amount");
    expect(louCardFields(operationOf("POST /v1/tasks/:id/photos/share")).shown.get("days")).toBe("number");
    expect(louCardFields(operationOf("POST /v1/tasks/bulk")).shown.get("ids")).toBe("records");
  });

  it("shows a field only where the route's schema says one thing a card has a way to write", () => {
    // The same operation with another body, as a route might come to take one day.
    const withBody = (body: z.ZodType, op = "PATCH /v1/tasks/:id") => louCardFields({ ...operationOf(op), body });
    const fields = withBody(
      z.object({
        title: z.union([z.string(), z.object({ text: z.string() })]),
        description: z.uuid(),
        priority: z.enum(["low", "soonish"]),
        due_on: z.enum(["today", "tomorrow"]),
        assignee_ids: z.array(z.string()),
        label_ids: z.array(z.uuid()),
        done: z.array(z.string()),
        scope: z.object({ all: z.boolean() }),
        made_up: z.string(),
        contact_id: z.uuid().nullable(),
        // Words or a number, and either or nothing: two things, so no one way to write it.
        due_at: z.union([z.string(), z.number()]),
        conversation_id: z.union([z.string(), z.number()]).nullable(),
        // A choice or nothing is that choice.
        relation: z.enum(["blocks", "parent"]).nullable(),
      }),
    );
    expect(Object.fromEntries(fields.shown)).toEqual({ label_ids: "records", contact_id: "record", relation: "choice" });
    expect(fields.unshown).toEqual(["assignee_ids", "conversation_id", "description", "done", "due_at", "due_on", "made_up", "priority", "scope", "title"]);
    expect(fields.offered).toBe(false);
    // Shown one way and not another is not shown, and an operation that needs it is not offered.
    const either = withBody(z.union([z.object({ title: z.string() }), z.object({ title: z.object({ text: z.string() }) })]));
    expect([either.shown.has("title"), either.unshown, either.offered]).toEqual([false, ["title"], false]);
    // One way that needs only what can be shown is enough.
    const one = withBody(z.union([z.object({ title: z.string() }), z.object({ made_up: z.string() })]));
    expect([one.shown.has("title"), one.unshown, one.offered]).toEqual([true, ["made_up"], true]);
    // An operation with no name of its own is not offered, whatever it takes.
    expect(louCardFields({ ...operationOf("POST /v1/tags/:id/merge"), op: "POST /v1/tags/:id/made-up" }).offered).toBe(false);
    expect(louCardFields(operationOf("POST /v1/tags/:id/merge")).offered).toBe(true);
  });

  it("tells the model only of fields a card can show", () => {
    const operation = operationOf("PATCH /v1/tasks/:id");
    const shape = louCardShape(louRequestShape(operation).body, operation) as { properties: Record<string, unknown> };
    expect(Object.keys(shape.properties)).toContain("title");
    expect(Object.keys(shape.properties)).not.toContain("address");
    expect(Object.keys(shape.properties)).not.toContain("repeat");
    expect(louCardShape(null, operation)).toBeNull();
    expect(louCardUnshown(operation, { title: "One", address: { street: "1 Sample Street" }, repeat: null })).toEqual(["address", "repeat"]);
    expect(louCardUnshown(operation, { title: "One" }, { made_up: true })).toEqual(["made_up"]);
    expect(louCardUnshown(operation, null)).toEqual([]);
  });

  it("says why a request is not proposed, by the names of fields and no value", () => {
    expect(louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One" }))).toBeNull();
    const why = louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One", address: { street: "1 Sample Street" } }));
    expect(why).toBe("Loonext cannot show these fields to the person yet, so leave them out or leave the change to the person: address.");
    const whole = "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.";
    expect(louCardRefusal(proposal("PUT /v1/planner/hours", {}, {}))).toBe(whole);
    expect(louCardRefusal(proposal("POST /v1/made-up", {}, {}))).toBe(whole);
    expect(louCardRefusal(proposal("POST /v1/quotes/:id/send", { id: QUOTE_1 }, null))).toBe(whole);
    expect(louCardRefusal(proposal("POST /v1/tasks/bulk", {}, { action: "assign", ids: [TASK_1] }))).toBe(whole);
    // What was left out is on the card too, so it needs a label as much as what is set.
    const left = louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One" }, { leftOut: ["timezone", "description"] }));
    expect(left).toBe("Loonext cannot show these fields to the person yet, so leave them out or leave the change to the person: timezone.");
    expect(louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One" }, { leftOut: ["description"] }))).toBeNull();
    // Nothing is kept that no card could be made of: a value the card has no way to write.
    const written = "Loonext cannot show this change to the person as it is written, so it was not kept. Ask actions what the operation takes.";
    expect(louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { priority: "soonish" }))).toBe(written);
    expect(louCardRefusal(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: 7 }))).toBe(written);
    // A change whose card cannot be read whole yet is refused when it is proposed, however it is written.
    expect(louCardRefusal(proposal("PATCH /v1/scheduled-messages/:id", { id: SCHEDULED_1 }, { send_now: true }))).toMatch(/in full yet, so it is theirs to do in the app/u);
    // Two records of one request are tried under two names, so a merge is kept.
    expect(louCardRefusal(proposal("POST /v1/tags/:id/merge", { id: TAG_1 }, { into_tag_id: TAG_2 }))).toBeNull();
  });
});

describe("a card", () => {
  it("says what changes in the server's words, with what it was", () => {
    const made = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "Winter check", assigned_user_id: USER_1, priority: "high", due_at: "2026-03-12T14:00:00Z", done: true, scope: "future" });
    const before = { title: "Change the filters", priority: "normal", assignee_ids: [], due_at: "2026-03-11T14:00:00Z", due_on: null, id: TASK_1 };
    const card = louCard(made, { ...SEEN, before }, EN);
    expect(card).toEqual({
      title: "Change a task",
      about: t("Change the filters"),
      lines: [
        { label: "Title", now: [t("Winter check")], was: [t("Change the filters")], words: true, kept: false },
        { label: "Assigned to", now: [t("Alex")], was: [t("Nobody")], words: false, kept: false },
        { label: "Priority", now: [t("High")], was: [t("Normal")], words: false, kept: false },
        { label: "Due", now: [t("Thursday, March 12, 2026 at 10:00 a.m.")], was: [t("Wednesday, March 11, 2026 at 10:00 a.m.")], words: false, kept: false },
        { label: "Done", now: [t("Yes")], was: null, words: false, kept: false },
        { label: "Applies to", now: [t("This and future")], was: null, words: false, kept: false },
      ],
      hears: [],
      notes: [],
      written: "Written by Lou",
      press: "crew_change",
    });
    expect(JSON.stringify(card)).not.toMatch(AN_ID);
  });

  it("is in French for somebody who reads French, and the words Lou wrote stay as written", () => {
    const made = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "Winter check", assigned_user_id: null, due_on: "2026-03-14", done: false });
    expect(louCard(made, SEEN, FR)).toEqual({
      title: "Modifier une tâche",
      about: t("Change the filters"),
      lines: [
        { label: "Titre", now: [t("Winter check")], was: null, words: true, kept: false },
        { label: "Assigné à", now: [t("Personne")], was: null, words: false, kept: false },
        { label: "Échéance", now: [t("samedi 14 mars 2026")], was: null, words: false, kept: false },
        { label: "Terminé", now: [t("Non")], was: null, words: false, kept: false },
      ],
      hears: [],
      notes: [],
      written: "Rédigé par Lou",
      press: "crew_change",
    });
  });

  it("shows the words of a text exactly, and says that Lou wrote them", () => {
    // Nothing checks what Lou typed: an amount, a number. The person reads all of it before they press.
    const text = "You have paid $180. Call 555-0100 with questions.\n  Thanks";
    const card = louCard(proposal("POST /v1/messages/send", {}, { conversation_id: CONVERSATION_1, body: text }, { press: "customer_or_money" }), SEEN, EN);
    expect(card).toMatchObject({
      title: "Send a text",
      about: null,
      lines: [
        { label: "Conversation", now: [t("Sam Example")], words: false },
        { label: "Text", now: [t(text)], words: true },
      ],
      written: "Written by Lou",
      press: "customer_or_money",
    });
    // A card with no words of Lou's does not say so.
    expect(louCard(proposal("DELETE /v1/tasks/:id", { id: TASK_1 }, null), SEEN, EN)).toMatchObject({ title: "Move a task to the Trash", about: t("Change the filters"), lines: [], written: null });
  });

  it("says which of the two a yes or no sets, under a title that is true for both", () => {
    const SETTLED = "POST /v1/quotes/:id/settled";
    const card = (settled: unknown, showing = EN) => louCard(proposal(SETTLED, { id: QUOTE_1 }, { settled }, { press: "customer_or_money" }), SEEN, showing);
    const line = (label: string, text: string) => [{ label, now: [t(text)], was: null, words: false, kept: false }];
    expect(card(true)).toMatchObject({ title: "Say whether anything is left to bill", about: t("Quote for Sam Example"), lines: line("Left to bill", "Nothing more"), press: "customer_or_money" });
    // Taken back, the same title still holds and the line says the other of the two. Nothing reads as its opposite.
    expect(card(false)).toMatchObject({ title: "Say whether anything is left to bill", lines: line("Left to bill", "Still something") });
    expect(card(true, FR)).toMatchObject({ title: "Indiquer s'il reste quelque chose à facturer", lines: line("Reste à facturer", "Plus rien") });
    expect(card(false, FR)).toMatchObject({ lines: line("Reste à facturer", "Encore quelque chose") });
    // The words "true" and "false" are not the values, and get no card. Neither of the two names is the word for "nothing said".
    for (const other of ["true", "false", 1, 0]) expect(card(other), String(other)).toBeNull();
    expect(Object.values(LOU_CARD_WORDS.valuesOf["POST /v1/quotes/:id/settled settled"] ?? {}).flat()).not.toContain(LOU_CARD_WORDS.says.nothing[0]);
    // One named and the other not would leave a value with no words: such a field is on no card.
    expect(louCardFields(operationOf(SETTLED)).shown.get("settled")).toBe("choice");
    expect(louCardFields(operationOf("PUT /v1/tasks/:id/confirmation")).shown.get("confirmed")).toBe("yes_no");
    // "Send now" has a name for yes alone, which is all its own route takes. A route that took both would have no words for no.
    const both = louCardFields({ ...operationOf("PUT /v1/tasks/:id/reminders"), body: z.object({ send_now: z.boolean() }) });
    expect(both.shown.has("send_now")).toBe(false);
    expect(both.offered).toBe(false);
  });

  it("lists the changes that are one yes or no, so that one joins with a title that is true for both answers", () => {
    const one = louProposable("owner").filter((operation) => {
      const shape = louRequestShape(operation).body as { properties?: Record<string, { type?: string }> } | null;
      const fields = Object.values(shape?.properties ?? {});
      return fields.length === 1 && fields[0]?.type === "boolean";
    });
    // A title such as "Nothing left to bill" would stand over the request that takes it back. Each of these says
    // "whether" or names both, and its line says which.
    expect(one.map((operation) => [operation.op, LOU_CARD_WORDS.operations[operation.op]?.[0]])).toEqual([
      ["POST /v1/quotes/:id/settled", "Say whether anything is left to bill"],
      ["PUT /v1/tasks/:id/confirmation", "Record whether a visit is confirmed"],
      ["PUT /v1/tasks/:id/reminders", "Stop or restart the texts about a task"],
    ]);
  });

  it("shows each new checklist item in its own words, and says they are Lou's", () => {
    const LINES = "POST /v1/tasks/:id/checklist";
    const item = (n: number, text: string) => ({ id: `bbbbbbbb-0000-8000-8000-00000000000${n}`, text });
    const card = (items: unknown, showing = EN) => louCard(proposal(LINES, { id: TASK_1 }, { items }), SEEN, showing);
    expect(card([item(1, "Shut the valve"), item(2, "Check the pump")])).toEqual({
      title: "Add to a checklist",
      about: t("Change the filters"),
      lines: [{ label: "Items", now: [t("Shut the valve"), t("Check the pump")], was: null, words: true, kept: false }],
      hears: [],
      notes: ["On a task that repeats, the later ones get these items too."],
      written: "Written by Lou",
      press: "crew_change",
    });
    expect(card([item(1, "Fermer la vanne")], FR)).toMatchObject({
      title: "Ajouter à une liste de contrôle",
      lines: [{ label: "Éléments", now: [t("Fermer la vanne")] }],
      notes: ["Pour une tâche qui se répète, les suivantes reçoivent aussi ces éléments."],
    });
    // The same words twice are two items, and each is shown.
    expect(card([item(1, "Rinse"), item(2, "Rinse")])?.lines[0]?.now).toEqual([t("Rinse"), t("Rinse")]);
    // No id is on the card, and what cannot be seen in an item's words is shown by its code.
    expect(JSON.stringify(card([item(1, "Shut the valve")]))).not.toMatch(AN_ID);
    const unseen = card([item(1, "Shut\u202E the valve")]);
    expect(unseen?.lines[0]?.now).toEqual([t("Shut[U+202E] the valve")]);
    expect(unseen?.notes).toHaveLength(2);
    // A list of none, an item with no words, and anything that is no list of items are no card.
    for (const items of [[], [{ id: item(1, "").id, text: "  " }], [item(1, "Rinse"), "Rinse"], [{ id: item(1, "").id }], "Rinse", null, [{ id: item(1, "").id, text: 5 }]]) {
      expect(card(items), JSON.stringify(items)).toBeNull();
    }
    expect(louCardFields(operationOf(LINES))).toMatchObject({ offered: true, unshown: [] });
    expect(louCardFields(operationOf(LINES)).shown.get("items")).toBe("word_list");
    // A list whose entries hold more than their words is not one: nothing of an entry may go unshown.
    const more = { ...operationOf("PATCH /v1/tasks/:id"), op: LINES, body: z.object({ items: z.array(z.object({ text: z.string(), note: z.string() })) }) };
    expect(louCardFields(more).shown.has("items")).toBe(false);
    const choice = { ...operationOf("PATCH /v1/tasks/:id"), op: LINES, body: z.object({ items: z.array(z.object({ text: z.enum(["a", "b"]) })) }) };
    expect(louCardFields(choice).shown.has("items")).toBe(false);
  });

  it("shows one checklist item by its own words as the list holds them, with what the change sets", () => {
    const CHANGE = "PATCH /v1/tasks/:id/checklist/:lineId";
    const OFF = "DELETE /v1/tasks/:id/checklist/:lineId";
    const LINE_1 = "bbbbbbbb-0000-8000-8000-0000000000a1";
    const names: LouNames = {
      get(id) {
        if (id === TASK_1) return { name: "Change the filters", which: "#7", quoted: false };
        return id === LINE_1 ? { name: "Shut the valve", which: null, quoted: true } : undefined;
      },
    };
    const seen: LouSeen = { names, before: null, currency: null };
    const item = { label: "Item", now: [t("Shut the valve", null, true)], was: null, words: false, kept: false };
    const card = (op: string, body: unknown, showing = EN, seenAs = seen) => louCard(proposal(op, { id: TASK_1, lineId: LINE_1 }, body), seenAs, showing);
    // A tick and its taking back stand under one title, and the line says which.
    expect(card(CHANGE, { done: true })).toEqual({
      title: "Change a checklist item",
      about: t("Change the filters", "#7"),
      lines: [item, { label: "Done", now: [t("Yes")], was: null, words: false, kept: false }],
      hears: [],
      notes: [],
      written: null,
      press: "crew_change",
    });
    expect(card(CHANGE, { done: false })?.lines[1]?.now).toEqual([t("No")]);
    // New words are Lou's, beside the item's own, and on a task that repeats they reach further: the card says so.
    expect(card(CHANGE, { text: "Shut both valves" })).toEqual({
      title: "Change a checklist item",
      about: t("Change the filters", "#7"),
      lines: [item, { label: "New words", now: [t("Shut both valves")], was: null, words: true, kept: false }],
      hears: [],
      notes: ["On a task that repeats, the later ones get the new words too."],
      written: "Written by Lou",
      press: "crew_change",
    });
    expect(card(OFF, null)).toEqual({
      title: "Remove a checklist item",
      about: t("Change the filters", "#7"),
      lines: [item],
      hears: [],
      notes: ["On a task that repeats, the item comes off the later ones too."],
      written: null,
      press: "crew_change",
    });
    expect(card(CHANGE, { done: true }, FR)).toMatchObject({
      title: "Modifier un élément de liste de contrôle",
      lines: [{ label: "Élément" }, { label: "Fait", now: [t("Oui")] }],
      notes: [],
    });
    expect(card(CHANGE, { text: "Fermer les deux vannes" }, FR)).toMatchObject({
      lines: [{ label: "Élément" }, { label: "Nouveau texte" }],
      notes: ["Pour une tâche qui se répète, les suivantes reçoivent aussi le nouveau texte."],
    });
    expect(card(OFF, null, FR)).toMatchObject({ title: "Retirer un élément de liste de contrôle", notes: ["Pour une tâche qui se répète, l'élément est aussi retiré des suivantes."] });
    // No id is on the card.
    for (const made of [card(CHANGE, { done: true }), card(OFF, null)]) expect(JSON.stringify(made)).not.toMatch(AN_ID);
    // An item that was not read has no name, and then there is no card: not for the words Lou wrote either.
    const gone: LouSeen = { ...seen, names: called(new Map([[TASK_1, "Change the filters"]])) };
    for (const [op, body] of [[CHANGE, { done: true }], [CHANGE, { text: "Shut both valves" }], [OFF, null]] as const) expect(card(op, body, EN, gone), op).toBeNull();
    // What cannot be seen in an item's words is shown by its code, and the card says that it holds such.
    const unseen = card(OFF, null, EN, { ...seen, names: { get: (id) => (id === LINE_1 ? { name: "Shut\u202E the valve", which: null, quoted: true } : names.get(id)) } });
    expect(unseen?.lines[0]?.now).toEqual([t("Shut[U+202E] the valve", null, true)]);
    expect(unseen?.notes).toHaveLength(2);
    // A field the route does not take, or a value of another kind, is no card.
    for (const body of [{ done: "true" }, { done: 1 }, { text: 5 }, { note: "Rinse" }, { done: true, at: 2 }]) expect(card(CHANGE, body), JSON.stringify(body)).toBeNull();
    for (const op of [CHANGE, OFF]) expect(louCardFields(operationOf(op))).toMatchObject({ offered: true, unshown: [] });
    expect(louCardFields(operationOf(CHANGE)).shown).toEqual(new Map([["text", "words"], ["done", "yes_no"]]));
  });

  it("says that the customer's link to pay works again where money is owed after all", () => {
    const UNPAID = "POST /v1/payment-requests/:id/unpaid";
    const REQUEST_1 = "bbbbbbbb-0000-4000-8000-0000000000c1";
    const seen = { ...SEEN, names: called(new Map([[REQUEST_1, "Payment from Sam Example"]])) };
    const card = (showing = EN) => louCard(proposal(UNPAID, { id: REQUEST_1 }, null, { press: "customer_or_money" }), seen, showing);
    expect(card()).toMatchObject({ title: "Mark money as still owed", about: t("Payment from Sam Example"), lines: [], notes: ["If the customer was sent a link to pay this, it works again, unless it has run out."], press: "customer_or_money" });
    expect(card(FR)?.notes).toEqual(["Si le client a reçu un lien pour payer ce montant, il fonctionne de nouveau, sauf s'il a expiré."]);
  });

  it("writes an amount in the workspace's currency, and is no card without one", () => {
    const made = proposal("PATCH /v1/quotes/:id", { id: QUOTE_1 }, { amount_cents: 18_000, description: "Filter change" }, { press: "customer_or_money" });
    expect(louCard(made, { ...SEEN, currency: "cad" }, EN)?.lines[0]).toEqual({ label: "Amount", now: [t("$180.00")], was: null, words: false, kept: false });
    expect(louCard(made, { ...SEEN, currency: "cad" }, FR)?.lines[0]).toMatchObject({ label: "Montant", now: [{ text: expect.stringMatching(/^180,00\s\$$/u), which: null, quoted: false }] });
    expect(louCard(made, SEEN, EN)).toBeNull();
    expect(louCard(made, { ...SEEN, currency: "dollars" }, EN)).toBeNull();
    // The record's own currency comes before the workspace's.
    expect(louCard(made, { ...SEEN, before: { currency: "eur" }, currency: "cad" }, EN)?.lines[0]?.now).toEqual([t("€180.00")]);
    // The request's own currency comes first.
    const quote = proposal("PATCH /v1/quotes/:id", { id: QUOTE_1 }, { amount_cents: 18_000, currency: "usd" });
    expect(louCard(quote, { ...SEEN, before: { currency: "eur" }, currency: "gbp" }, EN)?.lines[0]?.now).toEqual([t("$180.00")]);
  });

  it("says what an amount was in the currency it was in, and nothing where that is not known", () => {
    const quote = proposal("PATCH /v1/quotes/:id", { id: QUOTE_1 }, { amount_cents: 20_000, currency: "cad" });
    const lines = (before: Record<string, unknown>) => louCard(quote, { ...SEEN, before, currency: "eur" }, EN)?.lines.map((line) => [line.now.map((one) => one.text), line.was?.map((one) => one.text) ?? null]);
    // It was US dollars and becomes Canadian ones: each amount in its own, and the line under it says which.
    expect(lines({ amount_cents: 15_000, currency: "usd" })).toEqual([
      [["$200.00"], ["$150.00"]],
      [["Canadian dollars"], ["US dollars"]],
    ]);
    // A currency with a sign of its own shows that the old amount is not written in the new one.
    expect(lines({ amount_cents: 15_000, currency: "gbp" })).toEqual([
      [["$200.00"], ["£150.00"]],
      [["Canadian dollars"], null],
    ]);
    // The old currency was not read: the workspace's is no stand-in for a record that names its own.
    expect(lines({ amount_cents: 15_000 })).toEqual([
      [["$200.00"], null],
      [["Canadian dollars"], null],
    ]);
  });

  it("says what a thing with two names was, whichever name held it", () => {
    const task = (body: unknown, before: Record<string, unknown>) => louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, body), { ...SEEN, before }, EN)?.lines.map((line) => line.was?.map((one) => one.text) ?? null);
    // Due on a day becomes due at a time, and the other way: what it was is what the app showed.
    expect(task({ due_at: "2026-03-12T14:00:00Z" }, { due_at: null, due_on: "2026-03-14" })).toEqual([["Saturday, March 14, 2026"]]);
    expect(task({ due_on: "2026-03-14" }, { due_at: "2026-03-11T14:00:00Z", due_on: null })).toEqual([["Wednesday, March 11, 2026 at 10:00 a.m."]]);
    expect(task({ due_on: "2026-03-14" }, { due_at: null, due_on: null })).toEqual([["Nothing"]]);
    // One of the two was not read, or both hold something: nothing is said.
    expect(task({ due_at: "2026-03-12T14:00:00Z" }, { due_at: null })).toEqual([null]);
    expect(task({ due_on: "2026-03-14" }, { due_on: null })).toEqual([null]);
    expect(task({ due_on: "2026-03-14" }, { due_at: "2026-03-11T14:00:00Z", due_on: "2026-03-11" })).toEqual([null]);
    // Who does it is everybody on it, never the first of them alone.
    expect(task({ assigned_user_id: USER_2 }, { assigned_user_id: USER_1, assignee_ids: [USER_1, USER_2] })).toEqual([["Alex", "Robin"]]);
    expect(task({ assigned_user_id: USER_2 }, { assigned_user_id: USER_1 })).toEqual([null]);
    expect(task({ assignee_ids: [USER_2] }, { assignee_ids: [] })).toEqual([["Nobody"]]);
    // A task in a conversation shows that conversation's customer, so an empty link is not "nothing".
    expect(task({ contact_id: null, conversation_id: null }, { contact_id: null, conversation_id: null })).toEqual([null, ["Nothing"]]);
    expect(task({ contact_id: null }, { contact_id: CONVERSATION_1 })).toEqual([["Sam Example"]]);
    // Sending now is something to do: the time the text waited for is not told as what "now" was.
    const text = proposal("PATCH /v1/scheduled-messages/:id", { id: SCHEDULED_1 }, { send_now: true }, { press: "customer_or_money" });
    const sent = louCard(text, { ...SEEN, before: { body: "See you at ten.", send_at: "2026-03-12T14:00:00Z" } }, EN);
    expect(sent?.lines.map((line) => [line.label, line.now.map((one) => one.text), line.was?.map((one) => one.text) ?? null])).toEqual([
      ["Send now", ["Yes"], null],
      ["Text", ["See you at ten."], null],
    ]);
  });

  it("shows a text that waits with its words, whatever the request changes", () => {
    expect(LOU_SHOWN_WITH).toEqual({ "PATCH /v1/scheduled-messages/:id": ["body"] });
    const moved = proposal("PATCH /v1/scheduled-messages/:id", { id: SCHEDULED_1 }, { send_at: "2026-03-13T14:00:00Z" }, { press: "customer_or_money" });
    const before = { body: "See you at ten.", send_at: "2026-03-12T14:00:00Z" };
    const card = louCard(moved, { ...SEEN, before }, EN);
    expect(card?.lines).toEqual([
      { label: "Send at", now: [t("Friday, March 13, 2026 at 10:00 a.m.")], was: [t("Thursday, March 12, 2026 at 10:00 a.m.")], words: false, kept: false },
      { label: "Text", now: [t("See you at ten.")], was: null, words: true, kept: true },
    ]);
    // The words are the record's, so nothing says Lou wrote them.
    expect(card?.written).toBeNull();
    // No card where the words were not read, or there are none.
    expect(louCard(moved, SEEN, EN)).toBeNull();
    expect(louCard(moved, { ...SEEN, before: { send_at: before.send_at } }, EN)).toBeNull();
    expect(louCard(moved, { ...SEEN, before: { ...before, body: "" } }, EN)).toBeNull();
    expect(louCard(moved, { ...SEEN, before: { ...before, body: null } }, EN)).toBeNull();
    // A request that sets the words shows them once, as Lou's, with what they were.
    const reworded = louCard(proposal("PATCH /v1/scheduled-messages/:id", { id: SCHEDULED_1 }, { body: "See you at eleven." }), { ...SEEN, before }, EN);
    expect(reworded?.lines).toEqual([{ label: "Text", now: [t("See you at eleven.")], was: [t("See you at ten.")], words: true, kept: false }]);
    expect(reworded?.written).toBe("Written by Lou");
    // For now Lou is not told of this change and a request for it is refused: a text that waits can carry files, which no card names yet.
    expect(louCardRefusal(moved)).toMatch(/in full yet/u);
  });

  it("never lets two records read alike, and hands over names one by one", () => {
    const merge = proposal("POST /v1/tags/:id/merge", { id: TAG_1 }, { into_tag_id: TAG_2 }, { press: "careful" });
    expect(louCard(merge, SEEN, EN)).toMatchObject({ about: t("Spring"), lines: [{ now: [t("Summer")] }] });
    const alike = new Map([...NAMES, [TAG_2, "Spring"]]);
    expect(louCard(merge, { ...SEEN, names: called(alike) }, EN)).toBeNull();
    // In a list too, and against what it was.
    const crew = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assignee_ids: [USER_1, USER_2] });
    expect(louCard(crew, { ...SEEN, names: called(new Map([...NAMES, [USER_2, "Alex"]])) }, EN)).toBeNull();
    // Alike is as a person reads it: a space more, a capital, a letter typed as two characters, something unseen.
    expect(louReadsAs("  Zoe\u0308   Stone\u200B ")).toBe("zo\u00EB stone");
    expect(louReadsAs("\uFF33pring\uFE0F")).toBe("spring");
    expect(louReadsAs("\u200B \u3164")).toBe("");
    // A character that only directs the ones beside it is read as nothing: the marks round a note over a word, a soft hyphen.
    expect(louReadsAs("\uFFF9Spring\uFFFA\uFFFB")).toBe("spring");
    expect(louReadsAs("Spr\u00ADing")).toBe("spring");
    // So is a control character and a blank braille cell, and one hidden between a letter and its accent changes nothing.
    expect(louReadsAs("Spring\u2800\u0007\u0085")).toBe("spring");
    expect(louReadsAs("Zoe\u034F\u0308")).toBe("zo\u00EB");
    // A tab and a line break stand between two words, as a space does.
    expect(louReadsAs("Avery\tStone\r\nand\nSons")).toBe("avery stone and sons");
    for (const twin of ["Spring ", "spring", "Spr\u200Bing", "Spring\uFE0F", "S\u0070ring  ", "\uFF33pring", "\uFFF9Spring", "Spring\uFFFB", "Spring\u2800", "Spr\u0007ing", "Spring\u009F"]) {
      expect(louCard(merge, { ...SEEN, names: called(new Map([...NAMES, [TAG_2, twin]])) }, EN), JSON.stringify(twin)).toBeNull();
    }
    expect(louCard(merge, { ...SEEN, names: called(new Map([...NAMES, [TAG_2, "Spring 2"]])) }, EN)).not.toBeNull();
    // A name that reads as nothing is no name.
    expect(louCard(merge, { ...SEEN, names: called(new Map([...NAMES, [TAG_2, "\u200B\u3164"]])) }, EN)).toBeNull();
    // Across kinds the same name is the same person: a conversation is called by its customer.
    const linked = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { conversation_id: CONVERSATION_1, contact_id: QUOTE_1 });
    const sam = new Map([...NAMES, [QUOTE_1, "Sam Example"]]);
    expect(louCard(linked, { ...SEEN, names: called(sam) }, EN)?.lines.map((line) => line.now.map((one) => one.text))).toEqual([["Sam Example"], ["Sam Example"]]);
    // The same record twice is one name, and a name with a comma stays one entry.
    const comma = new Map([...NAMES, [USER_1, "Alex, Robin"]]);
    expect(louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assignee_ids: [USER_1] }), { ...SEEN, names: called(comma) }, EN)?.lines[0]?.now).toEqual([t("Alex, Robin")]);
    expect(louCard(proposal("POST /v1/tasks/:id/links", { id: TASK_1 }, { relation: "blocks", task_id: TASK_1 }), SEEN, EN)).not.toBeNull();
    // What it was reads like another record on the card: the change is shown, what it was is not said.
    const reassigned = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assignee_ids: [USER_1] });
    const twins = louCard(reassigned, { ...SEEN, names: called(new Map([...NAMES, [USER_2, "Alex"]])), before: { assignee_ids: [USER_2] } }, EN);
    expect(twins?.lines).toEqual([{ label: "Assigned to", now: [t("Alex")], was: null, words: false, kept: false }]);
  });

  it("says which record beside its name and never in it, and tells two of one name apart by it", () => {
    const names: LouNames = {
      get: (id) =>
        ({
          [TAG_1]: { name: "Spring", which: "first", quoted: false },
          [TAG_2]: { name: "spring ", which: "second", quoted: false },
          [TASK_1]: { name: "Bring the\u200B ladder", which: "Alex\u202E, today", quoted: true },
        })[id],
    };
    const merge = proposal("POST /v1/tags/:id/merge", { id: TAG_1 }, { into_tag_id: TAG_2 }, { press: "careful" });
    const card = louCard(merge, { ...SEEN, names }, EN);
    expect(card?.about).toStrictEqual({ text: "Spring", which: "first", quoted: false });
    expect(card?.lines[0]?.now).toStrictEqual([{ text: "spring ", which: "second", quoted: false }]);
    // The same two with nothing, or the same thing, to tell them apart are no card.
    const same = (which: string | null): LouNames => ({ get: (id) => ({ name: id === TAG_1 ? "Spring" : "spring ", which: id === TAG_1 ? which : (which?.toUpperCase() ?? null), quoted: false }) });
    expect(louCard(merge, { ...SEEN, names: same(null) }, EN)).toBeNull();
    expect(louCard(merge, { ...SEEN, names: same("first") }, EN)).toBeNull();
    // What says which is marked like any words, and a name that is somebody's words is said to be a quotation.
    const quoted = louCard(proposal("DELETE /v1/tasks/:id", { id: TASK_1 }, null), { ...SEEN, names }, EN);
    expect(quoted?.about).toStrictEqual({ text: "Bring the[U+200B] ladder", which: "Alex[U+202E], today", quoted: true });
    expect(quoted?.notes).toHaveLength(1);
    // A value that is no record has nothing beside it.
    expect(louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One" }), SEEN, EN)?.lines[0]?.now).toStrictEqual([{ text: "One", which: null, quoted: false }]);
  });

  it("compares words without every character it writes as a code", () => {
    // Every character there is, one at a time between two letters: one a card writes as its code is one nobody sees,
    // so it tells no two names apart.
    const kept: string[] = [];
    for (let code = 0; code <= 0x10_FF_FF; code += 1) {
      const one = code >= 0xD8_00 && code <= 0xDF_FF ? "" : String.fromCodePoint(code);
      if (louMarked(`a${one}b`) !== `a${one}b` && louSeenAs(`a${one}b`) !== "ab") kept.push(code.toString(16));
    }
    expect(kept).toEqual([]);
    // It is one list for both.
    expect(louMarked("a\u2800b\u0001c")).toBe("a[U+2800]b[U+0001]c");
    expect(louSeenAs("a\u2800b\u0001c")).toBe("abc");
    // A line break of two characters stays one, and the first of them alone is written as its code.
    expect(louMarked("one\r\ntwo\rthree")).toBe("one\r\ntwo[U+000D]three");
    expect(louSeenAs("one\r\ntwo\rthree")).toBe("one twothree");
  });

  it("writes a character nobody can see as its code, and says so", () => {
    expect(louMarked("plain words\n  and a second line")).toBe("plain words\n  and a second line");
    expect(louMarked("pay\u202Eyap\u200B now\u0007\u2028x\uFEFF")).toBe("pay[U+202E]yap[U+200B] now[U+0007][U+2028]x[U+FEFF]");
    expect(louMarked("tag \u{E0041}")).toBe("tag [U+E0041]");
    // The marks round a note over a word show as nothing on most screens.
    expect(louMarked("\uFFF9Avery Stone\uFFFA\uFFFB")).toBe("[U+FFF9]Avery Stone[U+FFFA][U+FFFB]");
    // Fillers that show as nothing: a Hangul filler, a blank braille cell, a joiner of marks, a soft hyphen.
    expect(louMarked("a\u3164b\u2800c\u034Fd\u00ADe\u115Ff")).toBe("a[U+3164]b[U+2800]c[U+034F]d[U+00AD]e[U+115F]f");
    // A line break of either kind and a tab stay. A return alone is no line break.
    expect(louMarked("one\r\ntwo\tthree\nfour")).toBe("one\r\ntwo\tthree\nfour");
    expect(louMarked("one\rtwo")).toBe("one[U+000D]two");
    // One picture made of several stays whole: a plumber, a family, a flag in colour.
    const plumber = "\u{1F9D1}\u200D\u{1F527}";
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const toned = "\u{1F469}\u{1F3FD}\u200D\u{1F527}";
    const heart = "\u2764\uFE0F\u200D\u{1F525}";
    for (const picture of [plumber, family, toned, heart, "\u2764\uFE0F"]) expect(louMarked(`See you ${picture} soon`)).toBe(`See you ${picture} soon`);
    // A joiner that joins no two pictures is marked: between letters, at either end, after a picture alone.
    expect(louMarked("pay\u200Dpal")).toBe("pay[U+200D]pal");
    expect(louMarked(`\u200D${plumber}\u200D`)).toBe(`[U+200D]${plumber}[U+200D]`);
    expect(louMarked("\u{1F527}\u200Dx")).toBe("\u{1F527}[U+200D]x");
    expect(louMarked("x\u200D\u{1F527}")).toBe("x[U+200D]\u{1F527}");
    const text = "Pay at loonext.example\u202Emoc.elpmaxe";
    const card = louCard(proposal("POST /v1/messages/send", {}, { conversation_id: CONVERSATION_1, body: text }, { press: "customer_or_money" }), SEEN, EN);
    expect(card?.lines[1]?.now).toEqual([t("Pay at loonext.example[U+202E]moc.elpmaxe")]);
    expect(card?.notes).toEqual(["Some characters here cannot be seen. Each is written as its code in brackets."]);
    // In a record's name too, and in what it was.
    const named = louCard(proposal("DELETE /v1/tasks/:id", { id: TASK_1 }, null), { ...SEEN, names: called(new Map([[TASK_1, "Filters\u200D"]])) }, FR);
    expect(named).toMatchObject({ about: t("Filters[U+200D]"), notes: ["Certains caractères ne se voient pas. Chacun est écrit par son code entre crochets."] });
    const was = louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One" }), { ...SEEN, before: { title: "Old\u2066" } }, EN);
    expect(was?.lines[0]?.was).toEqual([t("Old[U+2066]")]);
    expect(was?.notes).toHaveLength(1);
    // In the saved words of a text that waits, which the request does not set.
    const moved = proposal("PATCH /v1/scheduled-messages/:id", { id: SCHEDULED_1 }, { send_at: "2026-03-13T14:00:00Z" });
    const saved = louCard(moved, { ...SEEN, before: { body: "See you\u200B at ten." } }, EN);
    expect(saved?.lines[1]?.now).toEqual([t("See you[U+200B] at ten.")]);
    expect(saved?.notes).toHaveLength(1);
    // Plain words carry no note.
    expect(louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "One\nTwo" }), SEEN, EN)?.notes).toEqual([]);
  });

  it("names the other records of a path, each person once, and says nobody for an empty list", () => {
    const untag = louCard(proposal("DELETE /v1/tasks/:id/tags/:tag_id", { id: TASK_1, tag_id: TAG_1 }, null), SEEN, EN);
    expect(untag).toMatchObject({ title: "Take a tag off a task", about: t("Change the filters"), lines: [{ label: "Tag", now: [t("Spring")], was: null, words: false, kept: false }] });
    const crew = louCard(proposal("POST /v1/tasks", {}, { title: "One", assignee_ids: [USER_1, USER_2, USER_1], label_ids: [TAG_1] }), SEEN, EN);
    expect(crew?.lines.slice(1)).toEqual([
      { label: "Assigned to", now: [t("Alex"), t("Robin")], was: null, words: false, kept: false },
      { label: "Tags", now: [t("Spring")], was: null, words: false, kept: false },
    ]);
    const nobody = louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assignee_ids: [], description: "" }), SEEN, EN);
    expect(nobody?.lines).toEqual([
      { label: "Assigned to", now: [t("Nobody")], was: null, words: false, kept: false },
      { label: "Details", now: [t("Nothing")], was: null, words: false, kept: false },
    ]);
    // Empty words are no words of Lou's.
    expect(nobody?.written).toBeNull();
  });

  it("says what was not copied, that the list was cut, and how a customer can hear of it", () => {
    const made = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { due_at: "2026-03-12T14:00:00Z" }, { reaches: ["visit_time"], leftOut: ["contact_id", "description"], more: true, press: "customer_or_money" });
    const card = louCard(made, SEEN, EN);
    expect(card?.hears).toEqual([LOU_CARD_WORDS.reaches.visit_time[0]]);
    expect(card?.notes).toEqual([
      "Not copied, because the record it comes from has nothing there: Customer, Details",
      "There are more records like this one than Lou looked at. Only the ones listed here change.",
    ]);
    expect(louCard(made, SEEN, FR)?.notes[0]).toBe("Non copié, car la fiche d'origine n'a rien à cet endroit : Client, Détails");
  });

  it("names a choice by its own words, by operation where the same word means another thing", () => {
    const snooze = louCard(proposal("POST /v1/conversations/:id/snooze", { id: CONVERSATION_1 }, { until: "2026-03-12T14:00:00Z", kind: "follow_up" }), SEEN, EN);
    expect(snooze?.lines).toEqual([
      { label: "Until", now: [t("Thursday, March 12, 2026 at 10:00 a.m.")], was: null, words: false, kept: false },
      { label: "When it comes back", now: [t("It returns as a follow-up to do")], was: null, words: false, kept: false },
    ]);
  });

  it("is no card where the server cannot say all of it", () => {
    const task = (body: unknown) => proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, body);
    // A record whose name was not read, in the path or in the body.
    expect(louCard(task({ title: "One" }), { ...SEEN, names: called(new Map()) }, EN)).toBeNull();
    expect(louCard(task({ assigned_user_id: "dddddddd-0000-4000-8000-000000000009" }), SEEN, EN)).toBeNull();
    expect(louCard(task({ assignee_ids: [USER_1, "dddddddd-0000-4000-8000-000000000009"] }), SEEN, EN)).toBeNull();
    expect(louCard(task({ title: "One" }), { ...SEEN, names: called(new Map([[TASK_1, "  "]])) }, EN)).toBeNull();
    // A field or a choice with no words, a value of the wrong kind.
    expect(louCard(task({ title: "One", address: { street: "1 Sample Street" } }), SEEN, EN)).toBeNull();
    expect(louCard(task({ priority: "soonish" }), SEEN, EN)).toBeNull();
    expect(louCard(task({ title: 7 }), SEEN, EN)).toBeNull();
    expect(louCard(task({ done: "yes" }), SEEN, EN)).toBeNull();
    expect(louCard({ ...task({ title: "One" }), leftOut: ["made_up"] }, SEEN, EN)).toBeNull();
    // An operation that is not offered or not there.
    expect(louCard(proposal("PUT /v1/planner/hours", {}, { day: "2026-03-12" }), SEEN, EN)).toBeNull();
    expect(louCard(proposal("POST /v1/made-up", {}, {}), SEEN, EN)).toBeNull();
    // And the same request with everything read is a card.
    expect(louCard(task({ title: "One" }), SEEN, EN)).not.toBeNull();
  });

  it("holds no id, whatever the request holds", () => {
    const cards = [
      louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assigned_user_id: USER_1, contact_id: null, conversation_id: CONVERSATION_1 }), { ...SEEN, before: { assignee_ids: [USER_2], conversation_id: "ffffffff-0000-4000-8000-000000000009" } }, EN),
      louCard(proposal("POST /v1/tasks/:id/links", { id: TASK_1 }, { relation: "blocks", task_id: TASK_1 }), SEEN, EN),
    ];
    expect(cards.every((card) => card !== null)).toBe(true);
    expect(JSON.stringify(cards)).not.toMatch(AN_ID);
    // What it was is left unsaid where that record's name was not read. The change itself is still said.
    expect(cards[0]?.lines).toEqual([
      { label: "Assigned to", now: [t("Alex")], was: [t("Robin")], words: false, kept: false },
      { label: "Customer", now: [t("Nothing")], was: null, words: false, kept: false },
      { label: "Conversation", now: [t("Sam Example")], was: null, words: false, kept: false },
    ]);
  });
});

describe("taking somebody off the team", () => {
  const OFF = "DELETE /v1/members/:id";
  const MEMBER_1 = "cccccccc-0000-4000-8000-0000000000a1";
  const names: LouNames = {
    get(id) {
      if (id === MEMBER_1) return { name: "Alex Chen", which: "Member", quoted: false };
      if (id === USER_2) return { name: "Robin Diaz", which: "Admin", quoted: false };
      return undefined;
    },
  };
  const card = (query: unknown, showing = EN) => louCard(proposal(OFF, { id: MEMBER_1 }, null, { query, press: "careful" }), { names, before: null, currency: null }, showing);

  it("says who it is, who gets their open work, and that they lose access, in the app's own words", () => {
    expect(card({ reassign_to: USER_2 })).toEqual({
      title: "Take somebody off the team",
      about: t("Alex Chen", "Member"),
      lines: [{ label: "Their open work goes to", now: [t("Robin Diaz", "Admin")], was: null, words: false, kept: false }],
      hears: [],
      notes: ["They lose access now. Their messages stay."],
      written: null,
      press: "careful",
    });
    expect(card({ reassign_to: USER_2 }, FR)).toMatchObject({
      title: "Retirer quelqu'un de l'équipe",
      lines: [{ label: "Son travail en cours va à" }],
      notes: ["Cette personne perd l'accès. Ses messages restent."],
    });
  });

  it("says nobody in words where the request names nobody, however that is written", () => {
    const nobody = [{ label: "Their open work goes to", now: [t("Nobody")], was: null, words: false, kept: false }];
    expect(card({})?.lines).toEqual(nobody);
    expect(card(null)?.lines).toEqual(nobody);
    expect(card({ reassign_to: null })?.lines).toEqual(nobody);
    expect(card({}, FR)?.lines[0]?.now).toEqual([t("Personne")]);
    // It is one line, never two.
    expect(card({ reassign_to: USER_2 })?.lines).toHaveLength(1);
  });

  it("is no card where the server read no name for either of them", () => {
    expect(louCard(proposal(OFF, { id: TASK_1 }, null, { query: {}, press: "careful" }), { names, before: null, currency: null }, EN)).toBeNull();
    expect(card({ reassign_to: USER_1 })).toBeNull();
  });

  it("always says a field only where the operation takes it as a record or a value a card can show", () => {
    expect(Object.keys(LOU_ALWAYS_SAID)).toEqual([OFF]);
    for (const [op, fields] of Object.entries(LOU_ALWAYS_SAID)) {
      const shown = louCardFields(operationOf(op));
      expect(shown.offered, op).toBe(true);
      for (const field of fields) expect(shown.shown.has(field), `${op} ${field}`).toBe(true);
    }
    // What else a change does is said only for an operation there is.
    // What comes with one field of a change is said for a field its card shows.
    const withA = Object.keys(LOU_CARD_WORDS.also).map((key) => key.split(" "));
    for (const [method = "", route = ""] of withA) expect(louOperation(`${method} ${route}`), `${method} ${route}`).toBeDefined();
    const ofAField = withA.filter((parts) => parts.length > 2).map(([method = "", route = "", field = ""]) => [`${method} ${route}`, field] as const);
    expect(ofAField).toEqual([["PATCH /v1/tasks/:id/checklist/:lineId", "text"]]);
    for (const [op, field] of ofAField) expect(louCardFields(operationOf(op)).shown.has(field), `${op} ${field}`).toBe(true);
  });
});

describe("on call", () => {
  const PUT = "POST /v1/on-call";
  const OFF = "DELETE /v1/on-call/:id";
  const SHIFT_1 = "aaaaaaaa-0000-4000-8000-0000000000c1";
  const names: LouNames = {
    get(id) {
      if (id === USER_2) return { name: "Robin Diaz", which: "Admin", quoted: false };
      if (id === SHIFT_1) return { name: "Robin Diaz on call", which: "Friday to Monday", quoted: false };
      return undefined;
    },
  };
  const seen = { names, before: null, currency: null };
  const body = { user_id: USER_2, starts_at: "2026-03-13T22:00:00Z", ends_at: "2026-03-16T12:00:00Z" };
  const line = (label: string, text: string, which: string | null = null) => ({ label, now: [t(text, which)], was: null, words: false, kept: false });

  it("says who is put on call, from when and until when, in the workspace's own time", () => {
    expect(louCard(proposal(PUT, {}, body, { press: "careful" }), seen, EN)).toEqual({
      title: "Put somebody on call",
      about: null,
      lines: [line("Who", "Robin Diaz", "Admin"), line("From", "Friday, March 13, 2026 at 6:00 p.m."), line("Until", "Monday, March 16, 2026 at 8:00 a.m.")],
      hears: [],
      // What the app says where somebody is chosen hangs on two settings Lou does not read, so the card says only what holds under each of them.
      notes: ["After hours, calls may ring only the person on call, depending on your settings."],
      written: null,
      press: "careful",
    });
    expect(louCard(proposal(PUT, {}, body, { press: "careful" }), seen, FR)).toMatchObject({
      title: "Mettre quelqu'un de garde",
      lines: [{ label: "Qui" }, { label: "À partir de" }, { label: "Jusqu'à" }],
      notes: ["En dehors des heures, les appels peuvent faire sonner seulement le téléphone de la personne de garde, selon vos réglages."],
    });
    // No name for who it is, or a field the app never sends with it, is no card.
    expect(louCard(proposal(PUT, {}, { ...body, user_id: USER_1 }, { press: "careful" }), seen, EN)).toBeNull();
    expect(louCard(proposal(PUT, {}, { ...body, phone_number_id: null }, { press: "careful" }), seen, EN)).toBeNull();
    expect(louCardFields(operationOf(PUT))).toMatchObject({ offered: true, unshown: [] });
    expect([...louCardFields(operationOf(PUT)).shown]).toEqual([
      ["user_id", "record"],
      ["starts_at", "time"],
      ["ends_at", "time"],
    ]);
  });

  it("says whose shift is removed and when it runs", () => {
    expect(louCard(proposal(OFF, { id: SHIFT_1 }, null, { press: "careful" }), seen, EN)).toEqual({
      title: "Remove an on-call shift",
      about: t("Robin Diaz on call", "Friday to Monday"),
      lines: [],
      hears: [],
      // What happens to a call with nobody on call hangs on settings Lou does not read: the card says what may.
      notes: ["After hours, calls may ring everyone or go to voicemail, depending on your settings."],
      written: null,
      press: "careful",
    });
    expect(louCard(proposal(OFF, { id: SHIFT_1 }, null, { press: "careful" }), seen, FR)).toMatchObject({
      title: "Retirer un quart de garde",
      notes: ["En dehors des heures, les appels peuvent faire sonner tout le monde ou aller à la messagerie vocale, selon vos réglages."],
    });
    expect(louCard(proposal(OFF, { id: TASK_1 }, null, { press: "careful" }), seen, EN)).toBeNull();
  });
});

describe("time off", () => {
  const ADD = "POST /v1/planner/time-off";
  const GONE = "DELETE /v1/planner/time-off/:id";
  const DAYS_1 = "aaaaaaaa-0000-4000-8000-0000000000f1";
  const names: LouNames = {
    get(id) {
      if (id === USER_2) return { name: "Robin Diaz", which: "Admin", quoted: false };
      if (id === DAYS_1) return { name: "Time off for Robin Diaz", which: "Mar 12 to Mar 14", quoted: false };
      return undefined;
    },
  };
  const seen = { names, before: null, currency: null };
  const body = { assignee_id: USER_2, from: "2026-03-12", to: "2026-03-14", day: "2026-03-12", days: 7, undo: false };
  const query = { day: "2026-03-10", days: 7, undo: "false" };
  const line = (label: string, text: string, which: string | null = null) => ({ label, now: [t(text, which)], was: null, words: false, kept: false });

  it("says who is off and the first and last day, and nothing the server wrote beside them", () => {
    expect(louCard(proposal(ADD, {}, body), seen, EN)).toEqual({
      title: "Add time off",
      about: null,
      lines: [line("Who", "Robin Diaz", "Admin"), line("First day off", "Thursday, March 12, 2026"), line("Last day off", "Saturday, March 14, 2026")],
      hears: [],
      // The app says how many visits are still booked once the days are saved. The card says it before the press, with no count.
      notes: ["Visits already booked on those days stay booked."],
      written: null,
      press: "crew_change",
    });
    expect(louCard(proposal(ADD, {}, body), seen, FR)).toMatchObject({
      title: "Ajouter un congé",
      lines: [{ label: "Qui" }, { label: "Premier jour de congé", now: [t("jeudi 12 mars 2026")] }, { label: "Dernier jour de congé", now: [t("samedi 14 mars 2026")] }],
      notes: ["Les visites déjà prévues ces jours-là restent prévues."],
    });
    // No name for who is off is no card.
    expect(louCard(proposal(ADD, {}, { ...body, assignee_id: USER_1 }), seen, EN)).toBeNull();
  });

  it("says whose days are removed and which days, and has no line for what the server wrote", () => {
    expect(louCard(proposal(GONE, { id: DAYS_1 }, null, { query }), seen, EN)).toEqual({
      title: "Remove time off",
      about: t("Time off for Robin Diaz", "Mar 12 to Mar 14"),
      lines: [],
      hears: [],
      notes: [],
      written: null,
      press: "crew_change",
    });
    expect(louCard(proposal(GONE, { id: DAYS_1 }, null, { query }), seen, FR)).toMatchObject({ title: "Retirer un congé" });
    expect(louCard(proposal(GONE, { id: TASK_1 }, null, { query }), seen, EN)).toBeNull();
  });

  it("counts what the server writes as shown, and nothing else that has no line", () => {
    expect(louCardUnshown(operationOf(ADD), body)).toEqual([]);
    expect(louCardUnshown(operationOf(GONE), null, query)).toEqual([]);
    // The same names in the part the server does not write them in are not the server's.
    expect(louCardUnshown(operationOf(ADD), body, { undo: "true" })).toEqual(["undo"]);
    expect(louCardUnshown(operationOf(GONE), { day: "2026-03-10" }, query)).toEqual(["day"]);
    expect(louCardRefusal(proposal(ADD, {}, body))).toBeNull();
    expect(louCardRefusal(proposal(GONE, { id: DAYS_1 }, null, { query }))).toBeNull();
  });

  it("offers both to anybody who may open the inbox", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      const offered = louProposable(role).map((one) => one.op);
      expect(offered, role).toContain(ADD);
      expect(offered, role).toContain(GONE);
    }
  });
});
