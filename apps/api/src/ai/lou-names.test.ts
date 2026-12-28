import { describe, expect, it } from "vitest";

import { LOU_NAMES, louColumnName, louStateName, louTableName } from "./lou-names";
import { LOU_FOLLOWS, LOU_READABLE } from "./lou-query";

/** What only the database calls a thing: its own marks, and the words of the trade. */
const DATABASE_WORDS = /_|\b(?:id|ids|uuid|null|json|e164|cents|utc|boolean|row|rows|column|table|record)\b/iu;

function readable(): { table: string; column: string; kind: string }[] {
  return Object.entries(LOU_READABLE).flatMap(([table, columns]) =>
    Object.entries(columns).map(([column, kind]) => ({ table, column, kind })),
  );
}

/** A column that points at a record. The row's own id and its workspace are never said. */
function pointsAt({ column, kind }: { column: string; kind: string }): boolean {
  return kind === "id" && column !== "id" && column !== "company_id";
}

describe("what Lou's records are called in front of a person", () => {
  it("names every table Lou can read, and no other", () => {
    expect(Object.keys(LOU_NAMES.tables).toSorted()).toEqual(Object.keys(LOU_READABLE).toSorted());
  });

  it("names every column Lou can read, and no other", () => {
    const columns = new Set(readable().filter(({ kind }) => kind !== "id").map(({ column }) => column));
    expect(Object.keys(LOU_NAMES.columns).toSorted()).toEqual([...columns].toSorted());
  });

  it("names everything a row points at, and no other", () => {
    const links = new Set(readable().filter(pointsAt).map(({ column }) => column));
    for (const follows of Object.values(LOU_FOLLOWS)) for (const link of Object.keys(follows)) links.add(link);
    expect(Object.keys(LOU_NAMES.links).toSorted()).toEqual([...links].toSorted());
  });

  it("has every name in English and in French, in words a person uses", () => {
    const all = [...Object.entries(LOU_NAMES.tables), ...Object.entries(LOU_NAMES.links), ...Object.entries(LOU_NAMES.columns), ...Object.entries(LOU_NAMES.states)];
    const poor = all.filter(([, said]) => said.some((one) => one.trim() === "" || one !== one.trim() || DATABASE_WORDS.test(one))).map(([key]) => key);
    expect(poor).toEqual([]);
    expect(Object.values(LOU_NAMES.links).every((said) => said.length === 3)).toBe(true);
    expect(Object.values(LOU_NAMES.states).every((said) => said.length === 4)).toBe(true);
  });

  it("gives no two columns of a table one name, so a label says which it is", () => {
    const doubled: string[] = [];
    for (const [table, columns] of Object.entries(LOU_READABLE)) {
      for (const locale of ["en", "fr"] as const) {
        const seen = new Map<string, string>();
        for (const [column, kind] of Object.entries(columns)) {
          if (column === "id" || column === "company_id") continue;
          const said = louColumnName(column, locale);
          const before = seen.get(said);
          if (before !== undefined) doubled.push(`${table}: ${before} and ${column} are both "${said}" (${kind})`);
          seen.set(said, column);
        }
      }
    }
    expect(doubled).toEqual([]);
  });

  it("says a state only of a time or a mark the table has", () => {
    const stray = Object.keys(LOU_NAMES.states).filter((key) => {
      const [table = "", column = ""] = key.split(".");
      return LOU_READABLE[table]?.[column] !== "time";
    });
    expect(stray).toEqual([]);
  });

  it("names a value read through a link with the link", () => {
    expect(louColumnName("contact_id.phone_e164", "en")).toBe("customer phone");
    expect(louColumnName("contact_id.phone_e164", "fr")).toBe("téléphone du client");
    expect(louColumnName("conversation_id.contact_id.email", "en")).toBe("conversation customer email");
    expect(louColumnName("conversation_id.contact_id.email", "fr")).toBe("courriel du client de la conversation");
    expect(louColumnName("conversation_id.status", "fr")).toBe("statut de la conversation");
    expect(louColumnName("phone_number_id.number_e164", "en")).toBe("business number");
    expect(louColumnName("phone_number_id.number_e164", "fr")).toBe("numéro de l'entreprise");
    expect(louColumnName("phone_number_id.label", "en")).toBe("business number label");
  });

  it("names what a row leads to by the link alone", () => {
    expect(louColumnName("contact_id.name", "en")).toBe("customer");
    expect(louColumnName("conversation_id.contact_id.name", "en")).toBe("conversation customer");
    expect(louColumnName("conversation_id.contact_id.name", "fr")).toBe("client de la conversation");
    expect(louColumnName("tag_id.name", "fr")).toBe("étiquette");
    expect(louColumnName("assigned_user_id.display_name", "en")).toBe("assigned to");
    expect(louColumnName("assigned_user_id.display_name", "fr")).toBe("assigné à");
    expect(louColumnName("task_id.created_by.display_name", "en")).toBe("task created by");
    expect(louColumnName("task_id.created_by.display_name", "fr")).toBe("créé par de la tâche");
    expect(louColumnName("user_id.display_name", "en")).toBe("crew member name");
    expect(louColumnName("user_id.display_name", "fr")).toBe("nom du membre");
  });

  it("says what a table's rows are by a time they have or lack", () => {
    expect(louStateName("tasks", "done_at", false, "en")).toBe("that are not finished");
    expect(louStateName("tasks", "done_at", true, "fr")).toBe("qui sont terminées");
    // The clock the inbox's own filter reads, so it is called what the inbox calls it. It is not "waiting for a reply": a customer
    // who wrote again after an answer is waiting too, and this says nothing of them. Nor is it "new" or "nobody's": it can be either.
    expect(louStateName("conversations", "awaiting_reply_since", true, "en")).toBe("that are under Unanswered in the inbox");
    expect(louStateName("conversations", "awaiting_reply_since", false, "en")).toBe("that are not under Unanswered in the inbox");
    expect(louStateName("conversations", "awaiting_reply_since", true, "fr")).toBe("qui sont sous Sans réponse dans la boîte de réception");
    expect(louStateName("conversations", "awaiting_reply_since", false, "fr")).toBe("qui ne sont pas sous Sans réponse dans la boîte de réception");
    expect(louColumnName("awaiting_reply_since", "en")).toBe("under Unanswered since");
    expect(louColumnName("awaiting_reply_since", "fr")).toBe("sous Sans réponse depuis");
    for (const locale of ["en", "fr"] as const) {
      for (const holds of [true, false]) expect(louStateName("conversations", "awaiting_reply_since", holds, locale)).not.toMatch(/waiting|attend|new|nouvel|nobody|personne/u);
    }
    // A request that was paid and then refunded or disputed still holds the time it was paid.
    expect(louStateName("payment_requests", "paid_at", true, "en")).toBe("that were paid");
    expect(louStateName("payment_requests", "paid_at", false, "en")).toBe("that were never paid");
    expect(louStateName("payment_requests", "paid_at", true, "fr")).toBe("qui ont été payées");
    expect(louStateName("payment_requests", "paid_at", false, "fr")).toBe("qui n'ont jamais été payées");
    expect(louStateName("tasks", "due_at", true, "en")).toBeNull();
    expect(louStateName(null, "done_at", true, "en")).toBeNull();
  });

  it("falls back on the name without its marks, and never on nothing", () => {
    expect(louColumnName("some_new_cents", "en")).toBe("some new");
    expect(louTableName("some_things", "fr")).toBe("some things");
    expect(louColumnName("constructor", "en")).toBe("constructor");
    expect(louTableName("toString", "en")).toBe("toString");
  });
});
