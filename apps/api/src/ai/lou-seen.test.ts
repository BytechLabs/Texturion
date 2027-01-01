import { describe, expect, it } from "vitest";

import { louCard, louCardFields, louProposable } from "./lou-card";
import { louFieldTable, louPathTables } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";
import { LOU_CALLED, LOU_NAME_LENGTH, LOU_SEEN_NOT_YET, louSee } from "./lou-seen";

const showing = { timezone: "America/Toronto", locale: "en" as const };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const proposal = (op: string, ids: Record<string, string>, body: unknown = null): LouProposal => ({
  op,
  ids,
  body,
  query: null,
  press: "crew_change",
  reaches: [],
  leftOut: [],
  more: false,
});

/** A reader that answers from rows kept by table, and remembers what it was asked. */
function reading(tables: Record<string, LouRow[]>): LouReader & { asked: LouQuery[] } {
  const asked: LouQuery[] = [];
  return {
    asked,
    read(query) {
      asked.push(query);
      const table = /from "([a-z_]+)" as r where/u.exec(query.text)?.[1] ?? "";
      const wanted = query.values.find((value): value is string[] => Array.isArray(value)) ?? [];
      return Promise.resolve((tables[table] ?? []).filter((row) => wanted.includes(String(row.lou_id))));
    },
  };
}

const see = (proposals: LouProposal[], tables: Record<string, LouRow[]>, locale: "en" | "fr" = "en") =>
  louSee(proposals, { reader: reading(tables), showing: { ...showing, locale }, currency: "usd" });

describe("every record an offered operation can name has a way to be called", () => {
  it("knows each table", () => {
    const missing = new Set<string>();
    for (const operation of louProposable("owner")) {
      for (const one of louPathTables(operation.op)) if (one.table !== null && !Object.hasOwn(LOU_CALLED, one.table)) missing.add(one.table);
      for (const [field, kind] of louCardFields(operation).shown) {
        const table = louFieldTable(field, operation.op);
        if ((kind === "record" || kind === "records") && (table === undefined || !Object.hasOwn(LOU_CALLED, table))) missing.add(`${operation.op} ${field}`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("names no operation as not yet that is not offered", () => {
    const offered = new Set(louProposable("owner").map((operation) => operation.op));
    expect(LOU_SEEN_NOT_YET.filter((op) => !offered.has(op))).toEqual([]);
  });
});

describe("what a record is called", () => {
  it("sends an id as a value and never as part of the query", async () => {
    const reader = reading({ tasks: [{ lou_id: id(1), name: "Fix the tap", apart: 7 }] });
    await louSee([proposal("DELETE /v1/tasks/:id", { id: id(1) })], { reader, showing, currency: null });
    expect(reader.asked).toHaveLength(1);
    expect(reader.asked[0]?.text).not.toContain(id(1));
    expect(reader.asked[0]?.values).toEqual([[id(1)]]);
  });

  it("tells two of one kind apart only when they read alike", async () => {
    const tasks = [
      { lou_id: id(1), name: "Fix the tap", apart: 7 },
      { lou_id: id(2), name: "FIX  THE TAP", apart: 8 },
      { lou_id: id(3), name: "Paint the fence", apart: 9 },
    ];
    const alike = proposal("POST /v1/tasks/:id/links", { id: id(1) }, { relation: "blocks", task_id: id(2) });
    const apart = proposal("POST /v1/tasks/:id/links", { id: id(1) }, { relation: "blocks", task_id: id(3) });
    const [first, second] = await see([alike, apart], { tasks });
    expect([first?.names.get(id(1)), first?.names.get(id(2))]).toEqual(["Fix the tap (#7)", "FIX  THE TAP (#8)"]);
    expect([second?.names.get(id(1)), second?.names.get(id(3))]).toEqual(["Fix the tap", "Paint the fence"]);
  });

  it("leaves two alike that nothing tells apart, and the card is not made", async () => {
    const tags = [
      { lou_id: id(1), name: "Urgent" },
      { lou_id: id(2), name: "urgent" },
    ];
    const merge = proposal("POST /v1/tags/:id/merge", { id: id(1) }, { into_tag_id: id(2) });
    const [seen] = await see([merge], { tags });
    expect([seen?.names.get(id(1)), seen?.names.get(id(2))]).toEqual(["Urgent", "urgent"]);
    expect(seen === undefined ? "none" : louCard(merge, seen, showing)).toBeNull();
  });

  it("lets a conversation and its customer share a name, being two kinds", async () => {
    const made = proposal("POST /v1/tasks", {}, { title: "Call back", contact_id: id(1), conversation_id: id(2) });
    const [seen] = await see([made], {
      contacts: [{ lou_id: id(1), name: "Avery Stone", apart: "+12125550101" }],
      conversations: [{ lou_id: id(2), name: "Avery Stone", apart: "+12125550111" }],
    });
    expect([seen?.names.get(id(1)), seen?.names.get(id(2))]).toEqual(["Avery Stone", "Avery Stone"]);
    expect(seen === undefined ? null : louCard(made, seen, showing)).not.toBeNull();
  });

  it("cuts somebody's own words to a name's length, and never through a character", async () => {
    const body = `${"é".repeat(LOU_NAME_LENGTH - 1)}👍🏽 and more`;
    const [long, none] = await see(
      [proposal("DELETE /v1/messages/:id", { id: id(1) }), proposal("DELETE /v1/messages/:id", { id: id(2) })],
      {
        messages: [
          { lou_id: id(1), name: body},
          { lou_id: id(2), name: "  "},
        ],
      },
    );
    expect(long?.names.get(id(1))).toBe(`${"é".repeat(LOU_NAME_LENGTH - 1)}👍🏽…`);
    expect(none?.names.get(id(2))).toBe("A text with no words");
  });

  it("has no name where the customer has none to give, or an amount has no currency", async () => {
    const quote = proposal("DELETE /v1/quotes/:id", { id: id(1) });
    const nobody = await see([quote], { quotes: [{ lou_id: id(1), who: null, amount: 12_000, currency: "cad"}] });
    const moneyless = await see([quote], { quotes: [{ lou_id: id(1), who: "Avery Stone", amount: 12_000, currency: null}] });
    const whole = await see([quote], { quotes: [{ lou_id: id(1), who: "Avery Stone", amount: 12_000, currency: "cad"}] }, "fr");
    expect(nobody[0]?.names.get(id(1))).toBeUndefined();
    expect(moneyless[0]?.names.get(id(1))).toBeUndefined();
    expect(whole[0]?.names.get(id(1))).toMatch(/^Devis de 120,00\s\$ pour Avery Stone$/u);
  });

  it("has no name for a record the reader did not return", async () => {
    const [seen] = await see([proposal("DELETE /v1/tasks/:id", { id: id(1) })], { tasks: [{ lou_id: id(2), name: "Another task", apart: 1 }] });
    expect(seen?.names.get(id(1))).toBeUndefined();
    expect(seen?.names.get(id(2))).toBeUndefined();
  });
});

describe("what a record holds now", () => {
  it("is read for a PATCH only, under both names of a thing that has two", async () => {
    const reader = reading({ tasks: [{ lou_id: id(1), name: "Fix the tap", apart: 7, was_due_at: null, was_due_on: "2027-03-15", was_title: "Fix the tap" }] });
    const change = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { due_at: "2027-03-20T15:00:00Z", title: "Fix both taps" });
    const [seen] = await louSee([change], { reader, showing, currency: "usd" });
    expect(seen?.before).toStrictEqual({ due_at: null, title: "Fix the tap", due_on: "2027-03-15" });
    expect(seen?.currency).toBe("usd");
    const asked = reader.asked[0]?.text ?? "";
    expect(asked).toContain('as "was_due_at"');
    expect(asked).toContain('as "was_due_on"');
    expect(asked).not.toContain("was_assignee_ids");
    // A field that is no column the reader holds is not asked for.
    expect(asked).not.toContain("was_currency");
  });

  it("is not read for a request that makes or removes something", async () => {
    const reader = reading({ contacts: [{ lou_id: id(1), name: "Avery Stone", apart: "+12125550101", was_phone_e164: "+12125550101" }] });
    const [add, remove] = await louSee(
      [proposal("POST /v1/contacts/:id/phones", { id: id(1) }, { phone_e164: "+12125550102" }), proposal("DELETE /v1/contacts/:id", { id: id(1) })],
      { reader, showing, currency: "usd" },
    );
    expect([add?.before, remove?.before]).toEqual([null, null]);
    expect(reader.asked).toHaveLength(1);
  });

  it("names the records it held, so the card can say who was on a task", async () => {
    const change = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assignee_ids: [id(3)] });
    const [seen] = await see([change], {
      tasks: [{ lou_id: id(1), name: "Fix the tap", apart: 7, was_assignee_ids: [id(2)], was_assigned_user_id: id(2) }],
      profiles: [
        { lou_id: id(2), name: "Sample Member" },
        { lou_id: id(3), name: "Sample Owner" },
      ],
    });
    const card = seen === undefined ? null : louCard(change, seen, showing);
    expect(card?.lines[0]?.now).toEqual(["Sample Owner"]);
    expect(card?.lines[0]?.was).toEqual(["Sample Member"]);
  });

  it("passes on the workspace's currency, for an amount whose record names none", async () => {
    const quote = proposal("POST /v1/quotes", {}, { conversation_id: id(1), amount_cents: 15_000, description: "New tap" });
    const conversations = [{ lou_id: id(1), name: "Avery Stone", apart: "+12125550111" }];
    const [ours] = await see([quote], { conversations });
    const card = ours === undefined ? null : louCard(quote, ours, showing);
    expect(card?.lines.map((line) => line.now)).toContainEqual(["$150.00"]);
    const [none] = await louSee([quote], { reader: reading({ conversations }), showing, currency: null });
    expect(none === undefined ? "none" : louCard(quote, none, showing)).toBeNull();
  });

  it("asks nothing at all for an operation it cannot show yet", async () => {
    const reader = reading({ scheduled_messages: [{ lou_id: id(1), who: "Avery Stone" , was_body: "See you tomorrow." }] });
    const later = proposal("PATCH /v1/scheduled-messages/:id", { id: id(1) }, { send_at: "2027-03-20T15:00:00Z" });
    const [seen] = await louSee([later], { reader, showing, currency: "usd" });
    expect(reader.asked).toEqual([]);
    expect(seen?.before).toBeNull();
    expect(seen === undefined ? "none" : louCard(later, seen, showing)).toBeNull();
  });
});
