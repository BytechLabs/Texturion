import { describe, expect, it } from "vitest";

import type { getDb } from "../db";
import type { LouProposal } from "./lou-proposals";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";
import { louSee } from "./lou-seen";
import { LOU_WAITING_AN_ANSWER, LOU_WAITS_MINUTES, louWriteDown } from "./lou-waiting";

const showing = { timezone: "America/Toronto", locale: "en" as const };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const kept = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SET = "cccccccc-0000-4000-8000-000000000001";
const COMPANY = id(900);
const PERSON = id(901);
const OWNER = id(3);

const give = (task: number, more: Partial<LouProposal> = {}): LouProposal => ({
  op: "PATCH /v1/tasks/:id",
  ids: { id: id(task) },
  body: { assigned_user_id: OWNER },
  query: null,
  press: "crew_change",
  reaches: [],
  leftOut: [],
  more: false,
  ...more,
});

const TABLES: Record<string, LouRow[]> = {
  tasks: [
    { lou_id: id(1), lou_part: null, name: "Fix the tap", number: 7, was_assigned_user_id: null, was_assignee_ids: [] },
    { lou_id: id(2), lou_part: null, name: "Check the pump", number: 8, was_assigned_user_id: OWNER, was_assignee_ids: [OWNER] },
  ],
  profiles: [{ lou_id: OWNER, lou_part: null, name: "Sample Owner", role: "owner" }],
};

/** A reader that answers from rows kept by table, and remembers what it was asked. */
function reading(tables: Record<string, LouRow[]> = TABLES): LouReader & { asked: LouQuery[] } {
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

/** A database that keeps what it is handed and answers with one id a row, in the order given, unless told what to answer. */
function database(answer?: (rows: unknown[]) => unknown) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      const rows = args.p_rows as unknown[];
      const answered = answer === undefined ? { data: rows.map((_row, index) => ({ id: kept(index + 1), set_id: SET })), error: null } : answer(rows);
      return Promise.resolve(answered);
    },
  } as unknown as ReturnType<typeof getDb>;
  return { db, calls };
}

function writing(more: { reader?: LouReader; answer?: (rows: unknown[]) => unknown; currency?: () => Promise<string | null> } = {}) {
  const { db, calls } = database(more.answer);
  const problems: string[] = [];
  const reader = more.reader ?? reading();
  return {
    calls,
    problems,
    reader,
    with: {
      db,
      companyId: COMPANY,
      userId: PERSON,
      reader,
      showing,
      currency: more.currency ?? (() => Promise.resolve("usd")),
      onProblem: (where: string, kind: string) => problems.push(`${where} ${kind}`),
    },
  };
}

describe("writing down what Lou proposed", () => {
  it("does nothing at all where Lou proposed nothing", async () => {
    let asked = 0;
    const reader = reading();
    const to = writing({
      reader,
      currency: () => {
        asked += 1;
        return Promise.resolve("usd");
      },
    });
    await expect(louWriteDown([], to.with)).resolves.toEqual({ cards: [], lost: false });
    expect([reader.asked.length, to.calls.length, asked, to.problems.length]).toEqual([0, 0, 0, 0]);
  });

  it("keeps every request once, for this person in this workspace, beside what was read for its card", async () => {
    const to = writing();
    const proposals = [give(1), give(2, { leftOut: ["due_at"], more: true })];
    const written = await louWriteDown(proposals, to.with);
    expect(to.problems).toEqual([]);
    expect(to.calls).toHaveLength(1);
    expect(to.calls[0]?.name).toBe("api_lou_propose");
    expect(to.calls[0]?.args).toMatchObject({ p_company_id: COMPANY, p_user_id: PERSON, p_minutes: LOU_WAITS_MINUTES });
    expect(LOU_WAITS_MINUTES).toBe(30);
    // The mark kept is the mark of this read: reading the same again gives it again.
    const seen = await louSee(proposals, { reader: reading(), showing, currency: "usd" });
    expect(to.calls[0]?.args.p_rows).toEqual([
      { op: "PATCH /v1/tasks/:id", ids: { id: id(1) }, body: { assigned_user_id: OWNER }, query: null, press: "crew_change", reaches: [], before: { assigned_user_id: null, assignee_ids: [] }, left_out: [], more: false, saw: seen[0]?.mark },
      { op: "PATCH /v1/tasks/:id", ids: { id: id(2) }, body: { assigned_user_id: OWNER }, query: null, press: "crew_change", reaches: [], before: { assigned_user_id: OWNER, assignee_ids: [OWNER] }, left_out: ["due_at"], more: true, saw: seen[1]?.mark },
    ]);
    expect(seen[0]?.mark).toMatch(/^[0-9a-f]{64}$/u);
    expect(written.lost).toBe(false);
  });

  it("keeps how each request is pressed and whom it reaches, as the server worked them out", async () => {
    const to = writing();
    await louWriteDown([give(1, { press: "careful", reaches: ["reminder_words"] }), give(2)], to.with);
    expect(to.problems).toEqual([]);
    const rows = (to.calls[0]?.args.p_rows ?? []) as { press: string; reaches: string[] }[];
    expect(rows.map((row) => [row.press, row.reaches])).toEqual([
      ["careful", ["reminder_words"]],
      ["crew_change", []],
    ]);
  });

  it("hands back each card under the id the database gave its request, in the order Lou made them, and no record's id", async () => {
    const to = writing();
    const written = await louWriteDown([give(2), give(1)], to.with);
    expect(written.cards.map((one) => [one.id, one.set, one.card.about?.text, one.card.about?.which])).toEqual([
      [kept(1), SET, "Check the pump", "#8"],
      [kept(2), SET, "Fix the tap", "#7"],
    ]);
    expect(written.cards[1]?.card.lines).toEqual([
      { label: "Assigned to", now: [{ text: "Sample Owner", which: "Owner", quoted: false }], was: [{ text: "Nobody", which: null, quoted: false }], kept: false, words: false },
    ]);
    const shown = JSON.stringify(written);
    for (const record of [id(1), id(2), OWNER, COMPANY, PERSON]) expect(shown).not.toContain(record);
  });

  it("asks for the workspace's currency once, and makes no card for an amount without one", async () => {
    let asked = 0;
    const to = writing({
      currency: () => {
        asked += 1;
        return Promise.resolve("usd");
      },
    });
    const quote: LouProposal = { op: "POST /v1/quotes", ids: {}, body: { conversation_id: id(5), amount_cents: 15_000, description: "New tap" }, query: null, press: "customer_or_money", reaches: [], leftOut: [], more: false };
    const reader = reading({ conversations: [{ lou_id: id(5), lou_part: null, name: "Avery Stone", line: "+12125550111", at: null }] });
    const written = await louWriteDown([quote, quote], { ...to.with, reader });
    expect(asked).toBe(1);
    expect(written.cards[0]?.card.lines.map((line) => line.now.map((one) => one.text))).toContainEqual(["$150.00"]);
    const none = writing({ currency: () => Promise.resolve(null) });
    await expect(louWriteDown([quote], { ...none.with, reader })).resolves.toEqual({ cards: [], lost: true });
    expect(none.problems).toEqual(["card no_card"]);
  });

  it("writes nothing down where one of them cannot be shown whole, whichever it is", async () => {
    for (const proposals of [
      [give(1), give(4)],
      [give(4), give(1)],
      [give(1), give(2), give(4)],
    ]) {
      const to = writing();
      await expect(louWriteDown(proposals, to.with)).resolves.toEqual({ cards: [], lost: true });
      expect(to.calls).toEqual([]);
      expect(to.problems).toEqual(["card no_card"]);
    }
  });

  it("writes nothing down for more than the database takes at a time, and reads nothing for them", async () => {
    const to = writing();
    const reader = to.reader as ReturnType<typeof reading>;
    const many = Array.from({ length: LOU_WAITING_AN_ANSWER + 1 }, () => give(1));
    await expect(louWriteDown(many, to.with)).resolves.toEqual({ cards: [], lost: true });
    expect([reader.asked.length, to.calls.length]).toEqual([0, 0]);
    expect(to.problems).toEqual(["count too_many"]);
    // As many as it takes are written.
    const all = writing();
    expect((await louWriteDown(many.slice(1), all.with)).cards).toHaveLength(LOU_WAITING_AN_ANSWER);
    expect(LOU_WAITING_AN_ANSWER).toBe(50);
  });

  it("says that nothing waits where the read fails, and never repeats what the failure said", async () => {
    const failing: LouReader = { read: () => Promise.reject(new TypeError("Avery Stone +12125550101")) };
    const to = writing({ reader: failing });
    await expect(louWriteDown([give(1)], to.with)).resolves.toEqual({ cards: [], lost: true });
    expect(to.calls).toEqual([]);
    expect(to.problems).toEqual(["read TypeError"]);

    const currency = writing({ currency: () => Promise.reject(new RangeError("Avery Stone")) });
    await expect(louWriteDown([give(1)], currency.with)).resolves.toEqual({ cards: [], lost: true });
    expect(currency.calls).toEqual([]);
    expect(currency.problems).toEqual(["read RangeError"]);

    // A record that holds what no mark can be made of: nothing is written, and what it held is not said.
    const timed = writing({ reader: reading({ ...TABLES, tasks: [{ ...TABLES.tasks?.[0], number: new Date("2027-03-20T15:00:00Z") }] }) });
    await expect(louWriteDown([give(1)], timed.with)).resolves.toEqual({ cards: [], lost: true });
    expect(timed.calls).toEqual([]);
    expect(timed.problems).toEqual(["read TypeError"]);

    // Something thrown that is no error is said as its kind alone, although it is words.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the very thing under test
    const words: LouReader = { read: () => Promise.reject("Avery Stone") };
    const odd = writing({ reader: words });
    await louWriteDown([give(1)], odd.with);
    expect(odd.problems).toEqual(["read string"]);
  });

  it("says that nothing waits where the database did not keep them all as asked", async () => {
    const one = { id: kept(1), set_id: SET };
    const answers: [(rows: unknown[]) => unknown, string][] = [
      [() => ({ data: null, error: { message: "Avery Stone is not a member" } }), "keep database"],
      [() => ({ data: null, error: null }), "keep answer"],
      [() => ({ data: { id: kept(1), set_id: SET }, error: null }), "keep answer"],
      [() => ({ data: [one], error: null }), "keep answer"],
      [() => ({ data: [one, one, one], error: null }), "keep answer"],
      [() => ({ data: [one, { id: id(1).replace("0", "g"), set_id: SET }], error: null }), "keep answer"],
      [() => ({ data: [one, { id: kept(2), set_id: null }], error: null }), "keep answer"],
      [() => ({ data: [one, { id: kept(2) }], error: null }), "keep answer"],
      [() => ({ data: [one, null], error: null }), "keep answer"],
      [() => ({ data: [one, "Avery Stone"], error: null }), "keep answer"],
      [() => Promise.reject(new SyntaxError("Avery Stone")), "keep SyntaxError"],
    ];
    for (const [answer, problem] of answers) {
      const to = writing({ answer });
      await expect(louWriteDown([give(1), give(2)], to.with)).resolves.toEqual({ cards: [], lost: true });
      expect(to.problems).toEqual([problem]);
    }
  });

  it("works with nobody listening for problems", async () => {
    const { onProblem: _unheard, ...quiet } = writing().with;
    await expect(louWriteDown([give(4)], quiet)).resolves.toEqual({ cards: [], lost: true });
    expect((await louWriteDown([give(1)], quiet)).cards).toHaveLength(1);
  });
});
