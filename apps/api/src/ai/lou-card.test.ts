import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LOU_CARD_WORDS, louCard, louCardFields, louCardRefusal, louCardShape, louCardUnshown, louProposable } from "./lou-card";
import type { LouSeen } from "./lou-card";
import type { LouShowing } from "./lou-facts";
import { LOU_OPERATIONS, LOU_REACHES, louCheckRequest, louOperation, louRequestShape } from "./lou-operations";
import type { LouOperation } from "./lou-operations";
import type { LouProposal } from "./lou-proposals";

/** Sample ids, each plainly made up. */
const TASK_1 = "aaaaaaaa-0000-4000-8000-000000000001";
const USER_1 = "dddddddd-0000-4000-8000-000000000001";
const USER_2 = "dddddddd-0000-4000-8000-000000000002";
const CONVERSATION_1 = "ffffffff-0000-4000-8000-000000000001";
const TAG_1 = "eeeeeeee-0000-4000-8000-000000000001";
const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/iu;

const EN: LouShowing = { timezone: "America/Toronto", locale: "en", now: new Date("2026-03-10T15:00:00Z") };
const FR: LouShowing = { ...EN, locale: "fr" };

const NAMES = new Map([
  [TASK_1, "Change the filters"],
  [USER_1, "Alex"],
  [USER_2, "Robin"],
  [CONVERSATION_1, "Sam Example"],
  [TAG_1, "Spring"],
]);
const SEEN: LouSeen = { names: NAMES, before: null, currency: null };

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
    const params = new Set(LOU_OPERATIONS.flatMap((one) => [...one.op.matchAll(/:(\w+)/gu)].map((found) => found[1])));
    expect(Object.keys(LOU_CARD_WORDS.ids).filter((name) => !params.has(name))).toEqual([]);
    expect(Object.keys(LOU_CARD_WORDS.reaches).toSorted()).toEqual([...LOU_REACHES].toSorted());
  });
});

describe("what a card can show", () => {
  it("leaves out the operations it cannot show whole, listed here so that the list only shrinks on purpose", () => {
    expect(LOU_OPERATIONS.filter((one) => !louCardFields(one).offered).map((one) => one.op)).toEqual([
      "PUT /v1/appointment-reminders",
      "DELETE /v1/blocked-senders/:id",
      "PUT /v1/contact-fields",
      "PUT /v1/dispatch/shifts",
      "POST /v1/dispatch/publish",
      "PATCH /v1/tasks/:id/photos/:noteId",
      "POST /v1/conversations/:id/payments",
      "PUT /v1/planner/bookings",
      "PUT /v1/planner/hours",
      "POST /v1/planner/time-off",
      "DELETE /v1/planner/time-off/:id",
      "POST /v1/scheduled-messages/:id/restore",
      "POST /v1/tasks/:id/checklist",
      "PATCH /v1/tasks/:id/checklist/:lineId",
      "DELETE /v1/tasks/:id/checklist/:lineId",
      "POST /v1/trash/restore",
    ]);
    expect(louProposable("owner")).toHaveLength(LOU_OPERATIONS.length - 16);
    expect(louProposable("bookkeeper")).toEqual([]);
  });

  it("leaves out the fields it cannot show, listed here too", () => {
    const unshown = LOU_OPERATIONS.filter((one) => louCardFields(one).offered).flatMap((one) => louCardFields(one).unshown.map((field) => `${one.op} ${field}`));
    expect(unshown).toEqual([
      "POST /v1/conversations media",
      "POST /v1/conversations template_edited",
      "PATCH /v1/contacts/:id custom_fields",
      "PATCH /v1/conversations/:id emergency_at",
      "PATCH /v1/conversations/:id spam_reviewed",
      "PATCH /v1/conversations/:id spam_suspected",
      "POST /v1/messages/send media",
      "POST /v1/messages/send template_edited",
      "POST /v1/scheduled-messages media",
      "POST /v1/tasks address",
      "POST /v1/tasks independent_source",
      "POST /v1/tasks repeat",
      "PATCH /v1/tasks/:id address",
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
      expect(checked.ok ? louCardRefusal({ op, body: checked.body, query: checked.query }) : "refused", op).toBeNull();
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
      }),
    );
    expect(Object.fromEntries(fields.shown)).toEqual({ label_ids: "records", contact_id: "record" });
    expect(fields.unshown).toEqual(["assignee_ids", "description", "done", "due_on", "made_up", "priority", "scope", "title"]);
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
    expect(louCardRefusal({ op: "PATCH /v1/tasks/:id", body: { title: "One" }, query: null })).toBeNull();
    const why = louCardRefusal({ op: "PATCH /v1/tasks/:id", body: { title: "One", address: { street: "1 Sample Street" } }, query: null });
    expect(why).toBe("Loonext cannot show these fields to the person yet, so leave them out or leave the change to the person: address.");
    const whole = "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.";
    expect(louCardRefusal({ op: "PUT /v1/planner/hours", body: {}, query: null })).toBe(whole);
    expect(louCardRefusal({ op: "POST /v1/made-up", body: {}, query: null })).toBe(whole);
  });
});

describe("a card", () => {
  it("says what changes in the server's words, with what it was", () => {
    const made = proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { title: "Winter check", assigned_user_id: USER_1, priority: "high", due_at: "2026-03-12T14:00:00Z", done: true, scope: "future" });
    const before = { title: "Change the filters", priority: "normal", assigned_user_id: null, due_at: "2026-03-11T14:00:00Z", id: TASK_1 };
    const card = louCard(made, { ...SEEN, before }, EN);
    expect(card).toEqual({
      title: "Change a task",
      about: "Change the filters",
      lines: [
        { label: "Title", now: "Winter check", was: "Change the filters", words: true },
        { label: "Assigned to", now: "Alex", was: "Nobody", words: false },
        { label: "Priority", now: "High", was: "Normal", words: false },
        { label: "Due", now: "Thursday, March 12, 2026 at 10:00 a.m.", was: "Wednesday, March 11, 2026 at 10:00 a.m.", words: false },
        { label: "Done", now: "Yes", was: null, words: false },
        { label: "Applies to", now: "This and future", was: null, words: false },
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
      about: "Change the filters",
      lines: [
        { label: "Titre", now: "Winter check", was: null, words: true },
        { label: "Assigné à", now: "Personne", was: null, words: false },
        { label: "Échéance", now: "samedi 14 mars 2026", was: null, words: false },
        { label: "Terminé", now: "Non", was: null, words: false },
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
        { label: "Conversation", now: "Sam Example", words: false },
        { label: "Text", now: text, words: true },
      ],
      written: "Written by Lou",
      press: "customer_or_money",
    });
    // A card with no words of Lou's does not say so.
    expect(louCard(proposal("DELETE /v1/tasks/:id", { id: TASK_1 }, null), SEEN, EN)).toMatchObject({ title: "Move a task to the Trash", about: "Change the filters", lines: [], written: null });
  });

  it("writes an amount in the workspace's currency, and is no card without one", () => {
    const made = proposal("POST /v1/conversations/:id/payment-requests", { id: CONVERSATION_1 }, { amount_cents: 18_000, description: "Filter change" }, { press: "customer_or_money" });
    expect(louCard(made, { ...SEEN, currency: "cad" }, EN)?.lines[0]).toEqual({ label: "Amount", now: "$180.00", was: null, words: false });
    expect(louCard(made, { ...SEEN, currency: "cad" }, FR)?.lines[0]).toMatchObject({ label: "Montant", now: expect.stringMatching(/^180,00\s\$$/u) });
    expect(louCard(made, SEEN, EN)).toBeNull();
    expect(louCard(made, { ...SEEN, currency: "dollars" }, EN)).toBeNull();
    // The record's own currency comes before the workspace's.
    const change = proposal("PATCH /v1/quotes/:id", { id: TASK_1 }, { amount_cents: 18_000 });
    expect(louCard(change, { ...SEEN, before: { currency: "eur" }, currency: "cad" }, EN)?.lines[0]?.now).toBe("€180.00");
    // The request's own currency comes first.
    const quote = proposal("PATCH /v1/quotes/:id", { id: TASK_1 }, { amount_cents: 18_000, currency: "usd" });
    expect(louCard(quote, { ...SEEN, currency: "cad" }, EN)?.lines[0]?.now).toMatch(/180\.00/u);
  });

  it("names the other records of a path, each person once, and says nobody for an empty list", () => {
    const untag = louCard(proposal("DELETE /v1/tasks/:id/tags/:tag_id", { id: TASK_1, tag_id: TAG_1 }, null), SEEN, EN);
    expect(untag).toMatchObject({ title: "Take a tag off a task", about: "Change the filters", lines: [{ label: "Tag", now: "Spring", was: null, words: false }] });
    const crew = louCard(proposal("POST /v1/tasks", {}, { title: "One", assignee_ids: [USER_1, USER_2, USER_1], label_ids: [TAG_1] }), SEEN, EN);
    expect(crew?.lines.slice(1)).toEqual([
      { label: "Assigned to", now: "Alex, Robin", was: null, words: false },
      { label: "Tags", now: "Spring", was: null, words: false },
    ]);
    const nobody = louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assignee_ids: [], description: "" }), SEEN, EN);
    expect(nobody?.lines).toEqual([
      { label: "Assigned to", now: "Nobody", was: null, words: false },
      { label: "Details", now: "Nothing", was: null, words: false },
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
      { label: "Until", now: "Thursday, March 12, 2026 at 10:00 a.m.", was: null, words: false },
      { label: "When it comes back", now: "It returns as a follow-up to do", was: null, words: false },
    ]);
    const bulk = louCard(proposal("POST /v1/tasks/bulk", {}, { action: "set_priority", ids: [TASK_1], priority: "low" }, { press: "careful" }), SEEN, EN);
    expect(bulk?.lines).toEqual([
      { label: "What to do", now: "Set the priority", was: null, words: false },
      { label: "Tasks", now: "Change the filters", was: null, words: false },
      { label: "Priority", now: "Low", was: null, words: false },
    ]);
  });

  it("is no card where the server cannot say all of it", () => {
    const task = (body: unknown) => proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, body);
    // A record whose name was not read, in the path or in the body.
    expect(louCard(task({ title: "One" }), { ...SEEN, names: new Map() }, EN)).toBeNull();
    expect(louCard(task({ assigned_user_id: "dddddddd-0000-4000-8000-000000000009" }), SEEN, EN)).toBeNull();
    expect(louCard(task({ assignee_ids: [USER_1, "dddddddd-0000-4000-8000-000000000009"] }), SEEN, EN)).toBeNull();
    expect(louCard(task({ title: "One" }), { ...SEEN, names: new Map([[TASK_1, "  "]]) }, EN)).toBeNull();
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
      louCard(proposal("PATCH /v1/tasks/:id", { id: TASK_1 }, { assigned_user_id: USER_1, contact_id: null, conversation_id: CONVERSATION_1 }), { ...SEEN, before: { assigned_user_id: USER_2, conversation_id: "ffffffff-0000-4000-8000-000000000009" } }, EN),
      louCard(proposal("POST /v1/tasks/:id/links", { id: TASK_1 }, { relation: "blocks", task_id: TASK_1 }), SEEN, EN),
    ];
    expect(cards.every((card) => card !== null)).toBe(true);
    expect(JSON.stringify(cards)).not.toMatch(AN_ID);
    // What it was is left unsaid where that record's name was not read. The change itself is still said.
    expect(cards[0]?.lines).toEqual([
      { label: "Assigned to", now: "Alex", was: "Robin", words: false },
      { label: "Customer", now: "Nothing", was: null, words: false },
      { label: "Conversation", now: "Sam Example", was: null, words: false },
    ]);
  });
});
