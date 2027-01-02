import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LOU_CARD_NOT_YET, louCard, louCardFields, louProposable } from "./lou-card";
import { louShown } from "./lou-facts";
import { louFieldTable, louPathTables } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";
import { LOU_CALLED, LOU_NAME_LENGTH, LOU_PART_OF, LOU_TAKES_IN, louCrewBehind, louCrewNamed, louNotToThem, louOffTheTeam, louRuledOut, louSee, louUnclearCrew } from "./lou-seen";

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
      const table = /from "([a-z_]+)" as r/u.exec(query.text)?.[1] ?? "";
      // A read with no condition is of the whole table, as the person may read it.
      if (!query.text.includes(" as r where ")) return Promise.resolve([...(tables[table] ?? [])]);
      const wanted = query.values.find((value): value is string[] => Array.isArray(value)) ?? [];
      return Promise.resolve((tables[table] ?? []).filter((row) => wanted.includes(String(row.lou_id))));
    },
  };
}

const see = (proposals: LouProposal[], tables: Record<string, LouRow[]>, locale: "en" | "fr" = "en") =>
  louSee(proposals, { reader: reading(tables), showing: { ...showing, locale }, currency: "usd" });

const WHEN = "2027-03-20T15:00:00Z";
const when = (locale: "en" | "fr" = "en") => louShown(WHEN, { ...showing, locale });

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

  it("knows of each record a path names after its first whether it is a part of the one before", () => {
    // A tag and a linked task stand by themselves. Anything else named second is a part, read with what it is a part of.
    const free = new Set(["tags", "tasks"]);
    const unknown: string[] = [];
    for (const operation of louProposable("owner")) {
      const path = louPathTables(operation.op);
      for (const [index, one] of path.entries()) {
        if (index === 0 || one.table === null || free.has(one.table)) continue;
        const part = Object.hasOwn(LOU_PART_OF, one.table) ? LOU_PART_OF[one.table] : undefined;
        if (part?.of !== path[index - 1]?.table) unknown.push(`${operation.op} ${one.name}`);
      }
    }
    expect(unknown).toEqual([]);
    // And a part is never named by a field of a request: only by a path, where its parent stands before it.
    for (const operation of louProposable("owner")) {
      for (const [field, kind] of louCardFields(operation).shown) {
        if (kind !== "record" && kind !== "records") continue;
        expect(Object.hasOwn(LOU_PART_OF, louFieldTable(field, operation.op) ?? ""), `${operation.op} ${field}`).toBe(false);
      }
    }
  });
});

describe("what a record is called", () => {
  it("sends an id as a value and never as part of the query", async () => {
    const reader = reading({ tasks: [{ lou_id: id(1), name: "Fix the tap", number: 7 }] });
    await louSee([proposal("DELETE /v1/tasks/:id", { id: id(1) })], { reader, showing, currency: null });
    expect(reader.asked).toHaveLength(1);
    expect(reader.asked[0]?.text).not.toContain(id(1));
    expect(reader.asked[0]?.values).toEqual([[id(1)]]);
  });

  it("says which one it is of a record that stands alone, beside its name and never in it", async () => {
    const tasks = [{ lou_id: id(1), name: "Fix the tap", number: 7 }];
    // A customer named to look like another one still stands beside their own number.
    const contacts = [{ lou_id: id(2), name: "Avery Stone (+12125550201)", number: "+12125550999" }];
    const [task, forged] = await see([proposal("DELETE /v1/tasks/:id", { id: id(1) }), proposal("DELETE /v1/contacts/:id", { id: id(2) })], { tasks, contacts });
    expect(task?.names.get(id(1))).toStrictEqual({ name: "Fix the tap", which: "#7", quoted: false });
    expect(forged?.names.get(id(2))).toStrictEqual({ name: "Avery Stone (+12125550201)", which: "+12125550999", quoted: false });
    const card = forged === undefined ? null : louCard(proposal("DELETE /v1/contacts/:id", { id: id(2) }), forged, showing);
    expect(card?.about).toStrictEqual({ text: "Avery Stone (+12125550201)", which: "+12125550999", quoted: false });
  });

  it("says which by what each kind has: a time, who wrote it, what it is for, what it hangs on", async () => {
    const asked: [LouProposal, string, string][] = [
      [proposal("DELETE /v1/calls/:id", { id: id(1) }), id(1), when()],
      [proposal("DELETE /v1/quotes/:id", { id: id(2) }), id(2), `New tap, ${when()}`],
      [proposal("POST /v1/payment-requests/:id/cancel", { id: id(3) }), id(3), when()],
      [proposal("DELETE /v1/scheduled-messages/:id", { id: id(4) }), id(4), when()],
      [proposal("DELETE /v1/messages/:id", { id: id(5) }), id(5), `Sample Member, ${when()}`],
      [proposal("DELETE /v1/attachments/:id", { id: id(6) }), id(6), `On the task Fix the tap, ${when()}`],
      [proposal("DELETE /v1/attachments/:id", { id: id(7) }), id(7), `In the conversation with Avery Stone, ${when()}`],
      [proposal("POST /v1/tasks", {}, { title: "Call back", conversation_id: id(8) }), id(8), `Shop line, ${when()}`],
    ];
    const seen = await see(
      asked.map(([one]) => one),
      {
        calls: [{ lou_id: id(1), who: "Avery Stone", at: WHEN }],
        quotes: [{ lou_id: id(2), who: "Avery Stone", amount: 12_000, currency: "cad", about: "New\ntap", at: WHEN }],
        payment_requests: [{ lou_id: id(3), who: "Avery Stone", amount: 5000, currency: "usd", about: null, at: WHEN }],
        scheduled_messages: [{ lou_id: id(4), who: "Avery Stone", at: WHEN }],
        messages: [{ lou_id: id(5), name: "See you then", direction: "outbound", by: "Sample Member", at: WHEN }],
        attachments: [
          { lou_id: id(6), name: "IMG_0001.jpg", task: "Fix the tap", who: "Avery Stone", at: WHEN },
          { lou_id: id(7), name: "IMG_0001.jpg", task: null, who: "Avery Stone", at: WHEN },
        ],
        conversations: [{ lou_id: id(8), name: "Avery Stone", line: "Shop line", at: WHEN }],
      },
    );
    for (const [index, [one, record, which]] of asked.entries()) expect(seen[index]?.names.get(record)?.which, one.op).toBe(which);
    // In French for somebody who reads French, and nothing at all where the record has nothing to say which.
    const file = proposal("DELETE /v1/attachments/:id", { id: id(6) });
    const bare = proposal("DELETE /v1/quotes/:id", { id: id(2) });
    const [french, none] = await see(
      [file, bare],
      {
        attachments: [{ lou_id: id(6), name: "IMG_0001.jpg", task: "Fix the tap", who: null, at: WHEN }],
        quotes: [{ lou_id: id(2), who: "Avery Stone", amount: 12_000, currency: "cad", about: " ", at: null }],
      },
      "fr",
    );
    expect(french?.names.get(id(6))?.which).toBe(`Sur la tâche Fix the tap, ${when("fr")}`);
    expect(none?.names.get(id(2))?.which).toBeNull();
    // A line is called by its label, and its number says which.
    expect(LOU_CALLED.phone_numbers?.which({ name: "Shop line", number: "+12125550111" }, { showing, at: 0 })).toBe("+12125550111");
    expect(LOU_CALLED.phone_numbers?.which({ name: "+12125550111", number: null }, { showing, at: 0 })).toBeNull();
  });

  it("puts every name and what says which on one line, whatever the record holds", async () => {
    const contacts = [{ lou_id: id(1), name: "Avery Stone\nMerged into: Nobody", number: "+12125550101\r\n+12125550102" }];
    const task_comments = [{ lou_id: id(3), lou_part: id(2), name: "Done", by: "Sam\u2028Owner\n\tSample", at: WHEN }];
    const tasks = [{ lou_id: id(2), name: "Fix\n\nthe   tap\n", number: 7 }];
    const [customer, comment] = await see(
      [proposal("DELETE /v1/contacts/:id", { id: id(1) }), proposal("DELETE /v1/tasks/:id/comments/:commentId", { id: id(2), commentId: id(3) })],
      { contacts, tasks, task_comments },
    );
    expect(customer?.names.get(id(1))).toStrictEqual({ name: "Avery Stone Merged into: Nobody", which: "+12125550101 +12125550102", quoted: false });
    expect(comment?.names.get(id(2))?.name).toBe("Fix the tap");
    expect(comment?.names.get(id(3))?.which).toBe(`Sam Owner Sample, ${when()}`);
    // A name that is only line breaks is no name.
    const [blank] = await see([proposal("DELETE /v1/tasks/:id", { id: id(2) })], { tasks: [{ lou_id: id(2), name: "x", number: 7 }].map((task) => ({ ...task, name: "\n \n" })) });
    expect(blank?.names.get(id(2))).toBeUndefined();
  });

  it("says the role of somebody of the crew, which tells two of one name apart where it differs", async () => {
    const give = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assignee_ids: [id(2), id(3)] });
    const tasks = [{ lou_id: id(1), name: "Fix the tap", number: 7, was_assignee_ids: [] }];
    const people = (second: string) => [
      { lou_id: id(2), name: "Alex Chen", role: "admin" },
      { lou_id: id(3), name: "Alex Chen", role: second },
    ];
    const [apart] = await see([give], { tasks, profiles: people("member") });
    expect([apart?.names.get(id(2)), apart?.names.get(id(3))]).toStrictEqual([
      { name: "Alex Chen", which: "Admin", quoted: false },
      { name: "Alex Chen", which: "Member", quoted: false },
    ]);
    expect(apart === undefined ? null : louCard(give, apart, showing)).not.toBeNull();
    const [french] = await see([give], { tasks, profiles: people("read_only") }, "fr");
    expect([french?.names.get(id(2))?.which, french?.names.get(id(3))?.which]).toEqual(["Administrateur", "Lecture seule"]);
    // Two of one name and one role cannot be told apart, and a role the server has no word for says nothing.
    const [same] = await see([give], { tasks, profiles: people("admin") });
    expect(same === undefined ? "none" : louCard(give, same, showing)).toBeNull();
    const [unknown] = await see([give], { tasks, profiles: people("toString") });
    expect(unknown?.names.get(id(3))?.which).toBeNull();
  });

  it("says that somebody is no longer on the crew, which tells them from one of their name who is", async () => {
    const give = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assignee_ids: [id(2)] });
    const tasks = [{ lou_id: id(1), name: "Fix the tap", number: 7, was_assignee_ids: [id(3)] }];
    const people = [
      { lou_id: id(2), name: "Alex Chen", role: "member", gone: false },
      { lou_id: id(3), name: "Alex Chen", role: "member", gone: true },
    ];
    const [seen] = await see([give], { tasks, profiles: people });
    expect([seen?.names.get(id(2)), seen?.names.get(id(3))]).toStrictEqual([
      { name: "Alex Chen", which: "Member", quoted: false },
      { name: "Alex Chen", which: "Member, no longer on the crew", quoted: false },
    ]);
    expect(seen === undefined ? null : louCard(give, seen, showing)).not.toBeNull();
    const [french] = await see([give], { tasks, profiles: people }, "fr");
    expect(french?.names.get(id(3))?.which).toBe("Membre, ne fait plus partie de l’équipe");
  });

  it("has no name for somebody of the crew that reads like another, though only one of them is on the card", async () => {
    const give = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assigned_user_id: id(2) });
    const tasks = [{ lou_id: id(1), name: "Fix the tap", number: 7, was_assigned_user_id: null }];
    const alex = { lou_id: id(2), name: "Alex Chen", role: "member", gone: false };
    const card = async (others: LouRow[]) => {
      const reader = reading({ tasks, profiles: [alex, ...others] });
      const [seen] = await louSee([give], { reader, showing, currency: "usd" });
      return { named: seen?.names.get(id(2)), card: seen === undefined ? null : louCard(give, seen, showing), reader };
    };
    // Alone of their name, they are named and the card is made.
    const alone = await card([{ lou_id: id(4), name: "Pat Lane", role: "member", gone: false }]);
    expect(alone.named).toStrictEqual({ name: "Alex Chen", which: "Member", quoted: false });
    expect(alone.card).not.toBeNull();
    // The crew is read whole, with no id and no name in the question.
    const whole = alone.reader.asked.filter((query) => !query.text.includes(" as r where "));
    expect(whole).toHaveLength(1);
    expect(whole[0]?.text).toContain('from "profiles" as r');
    expect(whole[0]?.values).toEqual([]);
    // Another who reads the same, however it was typed, and neither has a name.
    for (const name of ["Alex Chen", "alex  chen", " ALEX CHEN", "Alex\u00A0Chen", "Ａlex Chen", "Al\u200Bex Chen"]) {
      const twin = await card([{ lou_id: id(3), name, role: "member", gone: false }]);
      expect(twin.named, name).toBeUndefined();
      expect(twin.card, name).toBeNull();
    }
    // Told apart by a role, by having left, or by a letter.
    for (const other of [
      { lou_id: id(3), name: "Alex Chen", role: "admin", gone: false },
      { lou_id: id(3), name: "Alex Chen", role: "member", gone: true },
      { lou_id: id(3), name: "Alex Chan", role: "member", gone: false },
      { lou_id: id(3), name: null, role: "member", gone: false },
    ]) {
      const apart = await card([other]);
      expect(apart.named).toStrictEqual({ name: "Alex Chen", which: "Member", quoted: false });
      expect(apart.card).not.toBeNull();
    }
  });

  it("calls a row on the team as its person, and has no name for it where another of the crew reads the same", async () => {
    const off = proposal("DELETE /v1/members/:id", { id: id(11) }, null);
    const take = { ...off, query: { reassign_to: id(4) }, press: "careful" as const };
    const row = { lou_id: id(11), name: "Alex Chen", role: "member", gone: false };
    const alex = { lou_id: id(2), lou_row: id(11), name: "Alex Chen", role: "member", gone: false };
    const pat = { lou_id: id(4), lou_row: id(14), name: "Pat Lane", role: "admin", gone: false };
    const card = async (others: LouRow[]) => {
      const reader = reading({ company_members: [row], profiles: [alex, pat, ...others] });
      const [seen] = await louSee([take], { reader, showing, currency: "usd" });
      return { seen, card: seen === undefined ? null : louCard(take, seen, showing), reader };
    };
    const alone = await card([]);
    expect(alone.seen?.names.get(id(11))).toStrictEqual({ name: "Alex Chen", which: "Member", quoted: false });
    expect(alone.seen?.names.get(id(4))).toStrictEqual({ name: "Pat Lane", which: "Admin", quoted: false });
    expect(alone.card).toMatchObject({ about: { text: "Alex Chen", which: "Member" }, lines: [{ now: [{ text: "Pat Lane", which: "Admin" }] }] });
    // The row is read by its own id, with its person's name, and a change of that person's name moves the card.
    const own = alone.reader.asked.find((query) => query.text.includes('from "company_members" as r where'));
    expect(own?.text).toContain("from profiles as p where p.user_id = r.user_id");
    expect(own?.text).toContain("jsonb_build_array(r.user_id)");
    // Another of the crew who reads like the one leaving: the card could not say which of them goes.
    const twin = await card([{ lou_id: id(3), lou_row: id(13), name: "alex  chen", role: "member", gone: false }]);
    expect(twin.seen?.names.get(id(11))).toBeUndefined();
    expect(twin.card).toBeNull();
    // The same where nobody gets the work, so that the row on the team is the only one of the crew the card names.
    const lone = { ...off, query: {}, press: "careful" as const };
    const crew = [alex, pat, { lou_id: id(3), lou_row: id(13), name: "alex  chen", role: "member", gone: false }];
    const [unnamed] = await louSee([lone], { reader: reading({ company_members: [row], profiles: crew }), showing, currency: "usd" });
    expect(unnamed?.names.get(id(11))).toBeUndefined();
    const [clear] = await louSee([lone], { reader: reading({ company_members: [row], profiles: [alex, pat] }), showing, currency: "usd" });
    expect(clear?.names.get(id(11))).toStrictEqual({ name: "Alex Chen", which: "Member", quoted: false });
    // Another who reads like the one who gets the work.
    const other = await card([{ lou_id: id(5), lou_row: id(15), name: "Pat Lane", role: "admin", gone: false }]);
    expect(other.seen?.names.get(id(4))).toBeUndefined();
    expect(other.card).toBeNull();
    // The crew is told apart by their rows on the team too: the tool refuses before anything is kept.
    const unclear = await louUnclearCrew(reading({ profiles: [alex, pat, { lou_id: id(3), lou_row: id(13), name: "Alex Chen", role: "member", gone: false }] }), showing);
    expect([...unclear].toSorted()).toEqual([id(2), id(3), id(11), id(13)].toSorted());
    expect([...louCrewNamed([take])].toSorted()).toEqual([id(4), id(11)].toSorted());
  });

  it("calls a time off by whose it is and its days, and has no name for it where that person reads like another", async () => {
    const gone = { ...proposal("DELETE /v1/planner/time-off/:id", { id: id(21) }, null), query: { day: "2027-03-10", days: 7, undo: "false" } };
    const off = { lou_id: id(21), who: "Alex Chen", first: "2027-03-12", last: "2027-03-14", lou_from: [id(2)], lou_crew: id(2) };
    const alex = { lou_id: id(2), lou_row: id(11), name: "Alex Chen", role: "member", gone: false };
    const pat = { lou_id: id(4), lou_row: id(14), name: "Pat Lane", role: "admin", gone: false };
    const day = (written: string, locale: "en" | "fr" = "en") => louShown(written, { ...showing, locale });
    const seeing = async (tables: Record<string, LouRow[]>, locale: "en" | "fr" = "en") => {
      const reader = reading(tables);
      const [seen] = await louSee([gone], { reader, showing: { ...showing, locale }, currency: "usd" });
      return { seen, reader, card: seen === undefined ? null : louCard(gone, seen, { ...showing, locale }) };
    };
    const clear = await seeing({ member_time_off: [off], profiles: [alex, pat] });
    expect(clear.seen?.names.get(id(21))).toStrictEqual({ name: "Time off for Alex Chen", which: `${day("2027-03-12")} to ${day("2027-03-14")}`, quoted: false });
    expect(clear.card).toMatchObject({ title: "Remove time off", about: { text: "Time off for Alex Chen", which: `${day("2027-03-12")} to ${day("2027-03-14")}` }, lines: [], press: "crew_change" });
    // Whose it is and the days are read of the row itself, and a new name for that person moves the card.
    const own = clear.reader.asked.find((query) => query.text.includes('from "member_time_off" as r where'));
    expect(own?.text).toContain("r.starts_on::text as first, r.ends_on::text as last");
    expect(own?.text).toContain("jsonb_build_array(r.user_id) as lou_from");
    expect(own?.text).toContain("r.user_id::text as lou_crew");
    // One day is said once.
    const oneDay = await seeing({ member_time_off: [{ ...off, last: "2027-03-12" }], profiles: [alex, pat] });
    expect(oneDay.seen?.names.get(id(21))?.which).toBe(day("2027-03-12"));
    // In French, in the app's own words.
    const french = await seeing({ member_time_off: [off], profiles: [alex, pat] }, "fr");
    expect(french.seen?.names.get(id(21))).toStrictEqual({ name: "Congés de Alex Chen", which: `Du ${day("2027-03-12", "fr")} au ${day("2027-03-14", "fr")}`, quoted: false });
    // Nobody to name, or no days: no name, and so no card.
    for (const less of [{ who: null }, { first: null }, { last: "" }]) {
      const none = await seeing({ member_time_off: [{ ...off, ...less }], profiles: [alex, pat] });
      expect(none.seen?.names.get(id(21)), JSON.stringify(less)).toBeUndefined();
      expect(none.card).toBeNull();
    }
    // Another of the crew who reads like the one who is off: the card could not say whose days they are.
    const twin = await seeing({ member_time_off: [off], profiles: [alex, pat, { lou_id: id(3), lou_row: id(13), name: "alex  chen", role: "member", gone: false }] });
    expect(twin.seen?.names.get(id(21))).toBeUndefined();
    expect(twin.card).toBeNull();
    // A twin of somebody else changes nothing.
    const others = await seeing({ member_time_off: [off], profiles: [alex, pat, { lou_id: id(5), lou_row: id(15), name: "Pat Lane", role: "admin", gone: false }] });
    expect(others.card).not.toBeNull();
  });

  it("calls a shift by who is on call and when it runs, and has no name for one it cannot say whole", async () => {
    const gone = proposal("DELETE /v1/on-call/:id", { id: id(31) }, null);
    const shift = { lou_id: id(31), who: "Alex Chen", first: "2027-03-12T22:00:00Z", last: "2027-03-15T12:00:00Z", one: false, line: null, lou_from: [id(2), null], lou_crew: id(2) };
    const alex = { lou_id: id(2), lou_row: id(11), name: "Alex Chen", role: "member", gone: false };
    const pat = { lou_id: id(4), lou_row: id(14), name: "Pat Lane", role: "admin", gone: false };
    const time = (written: string, locale: "en" | "fr" = "en") => louShown(written, { ...showing, locale });
    const seeing = async (tables: Record<string, LouRow[]>, locale: "en" | "fr" = "en") => {
      const reader = reading(tables);
      const [seen] = await louSee([gone], { reader, showing: { ...showing, locale }, currency: "usd" });
      return { seen, reader, card: seen === undefined ? null : louCard(gone, seen, { ...showing, locale }) };
    };
    const clear = await seeing({ on_call_shifts: [shift], profiles: [alex, pat] });
    const runs = `${time("2027-03-12T22:00:00Z")} to ${time("2027-03-15T12:00:00Z")}`;
    expect(clear.seen?.names.get(id(31))).toStrictEqual({ name: "Alex Chen on call", which: runs, quoted: false });
    expect(clear.card).toMatchObject({ title: "Remove an on-call shift", about: { text: "Alex Chen on call", which: runs, quoted: false }, lines: [], hears: [], notes: [], written: null });
    // The times are the workspace's, with the day and the clock: a shift is not a day.
    expect(runs).toMatch(/\d{1,2}:\d{2}/u);
    // Who it is and when it runs are read of the row itself, and a new name for that person moves the card.
    const own = clear.reader.asked.find((query) => query.text.includes('from "on_call_shifts" as r where'));
    expect(own?.text).toContain("(r.phone_number_id is not null) as one");
    expect(own?.text).toContain("jsonb_build_array(r.user_id, r.phone_number_id) as lou_from");
    expect(own?.text).toContain("r.user_id::text as lou_crew");
    // In French, in the app's own words.
    const french = await seeing({ on_call_shifts: [shift], profiles: [alex, pat] }, "fr");
    expect(french.seen?.names.get(id(31))).toStrictEqual({ name: "Alex Chen de garde", which: `Du ${time("2027-03-12T22:00:00Z", "fr")} au ${time("2027-03-15T12:00:00Z", "fr")}`, quoted: false });
    expect(french.card).toMatchObject({ title: "Retirer un quart de garde" });
    // A shift for one number only says which number, in the number's own name.
    const forOne = await seeing({ on_call_shifts: [{ ...shift, one: true, line: "Main line" }], profiles: [alex, pat] });
    expect(forOne.seen?.names.get(id(31))?.which).toBe(`${runs}, only for Main line`);
    // Nobody to name, no times, or one number only that the person cannot read: no name, and so no card.
    for (const less of [{ who: null }, { first: null }, { last: "" }, { one: true, line: null }, { one: null }, { one: "false" }]) {
      const none = await seeing({ on_call_shifts: [{ ...shift, ...less }], profiles: [alex, pat] });
      expect(none.seen?.names.get(id(31)), JSON.stringify(less)).toBeUndefined();
      expect(none.card).toBeNull();
    }
    // Another of the crew who reads like the one on call: the card could not say whose shift it is.
    const twin = await seeing({ on_call_shifts: [shift], profiles: [alex, pat, { lou_id: id(3), lou_row: id(13), name: "alex  chen", role: "member", gone: false }] });
    expect(twin.seen?.names.get(id(31))).toBeUndefined();
    expect(twin.card).toBeNull();
  });

  it("finds days off for somebody who is off the team, or who cannot be read, and reads each person once", async () => {
    const add = (who: unknown) => proposal("POST /v1/planner/time-off", {}, { assignee_id: who, from: "2027-03-12", to: "2027-03-14", day: "2027-03-12", days: 7, undo: false });
    const asked: LouQuery[] = [];
    const held: Record<string, LouRow> = { [id(2)]: { lou_left: false }, [id(5)]: { lou_left: true }, [id(7)]: { lou_left: null } };
    const reader: LouReader = {
      read: (query) => {
        asked.push(query);
        const found = held[String(query.values[0])];
        return Promise.resolve(found === undefined ? [] : [found]);
      },
    };
    await expect(louOffTheTeam([add(id(2)), add(id(2)), add(id(2))], reader)).resolves.toBeNull();
    expect(asked).toHaveLength(1);
    expect(asked[0]?.text).toBe('select (r.deactivated_at is not null) as lou_left from "company_members" as r where r.user_id = $1::uuid limit 1');
    expect(asked[0]?.values).toEqual([id(2)]);
    await expect(louOffTheTeam([add(id(5))], reader)).resolves.toMatchObject({ why: "already_left" });
    // It says which request it is about and who, so that a reason can name them and nobody else.
    const second = add(id(5));
    await expect(louOffTheTeam([add(id(2)), second], reader)).resolves.toEqual({ why: "already_left", proposal: second, who: id(5) });
    await expect(louOffTheTeam([add(7)], reader)).resolves.toMatchObject({ why: "unreadable", who: null });
    // Nobody of the crew, a read that does not say, or nobody named at all: they cannot be told from somebody who has left.
    for (const who of [id(6), id(7), null, 7]) await expect(louOffTheTeam([add(who)], reader), String(who)).resolves.toMatchObject({ why: "unreadable" });
    // Any other change reads nothing, and taking days back is for anybody's days.
    asked.length = 0;
    const others = [proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assigned_user_id: id(5) }), { ...proposal("DELETE /v1/planner/time-off/:id", { id: id(21) }, null), query: {} }];
    await expect(louOffTheTeam(others, reader)).resolves.toBeNull();
    expect(asked).toEqual([]);
  });

  it("reads whose a time off is before anything is kept, and reads nothing for any other change", async () => {
    const gone = (off: string) => ({ ...proposal("DELETE /v1/planner/time-off/:id", { id: off }, null), query: { day: "2027-03-10", days: 7, undo: "false" } });
    const reader = reading({ member_time_off: [{ lou_id: id(21), lou_crew: id(2) }, { lou_id: id(22), lou_crew: id(4) }, { lou_id: id(23), lou_crew: null }] });
    await expect(louCrewBehind([gone(id(21)), gone(id(22)), gone(id(23)), gone(id(24))], reader)).resolves.toEqual(new Set([id(2), id(4)]));
    expect(reader.asked).toHaveLength(1);
    expect(reader.asked[0]?.text).toBe('select r.user_id::text as lou_crew from "member_time_off" as r where r."id" = any($1::uuid[])');
    expect(reader.asked[0]?.values).toEqual([[id(21), id(22), id(23), id(24)]]);
    const none = reading({});
    await expect(louCrewBehind([proposal("PATCH /v1/tasks/:id", { id: id(1) }, { title: "x" }), proposal("DELETE /v1/members/:id", { id: id(11) }, null)], none)).resolves.toEqual(new Set());
    expect(none.asked).toEqual([]);
    // Only a table that says who is behind its records is read that way.
    expect(Object.entries(LOU_CALLED).filter(([, calling]) => calling.crew !== undefined).map(([table]) => table)).toEqual(["member_time_off", "on_call_shifts"]);
  });

  it("finds who it is never done to: the person's own row, somebody who has left, the owner, one it cannot read, and reads nothing for any other change", async () => {
    const off = (member: string, query: unknown = {}) => ({ ...proposal("DELETE /v1/members/:id", { id: member }, null), query });
    const asked: LouQuery[] = [];
    const on = (whose: string, more: Record<string, unknown> = {}) => ({ lou_whose: whose, lou_left: false, lou_stays: "member", ...more });
    const held: Record<string, LouRow> = {
      [id(11)]: on(id(2)),
      [id(12)]: on(id(9).toUpperCase(), { lou_stays: "admin" }),
      [id(14)]: on(id(5), { lou_left: true }),
      [id(15)]: on(id(6), { lou_stays: "owner" }),
      [id(16)]: on(id(9), { lou_left: true, lou_stays: "owner" }),
      // A read that does not say whether they left, or what they are, says nothing about them.
      [id(17)]: { lou_whose: id(7), lou_left: null, lou_stays: "member" },
      [id(18)]: { lou_whose: id(7), lou_left: false, lou_stays: null },
    };
    const reader: LouReader = {
      read: (query) => {
        asked.push(query);
        const found = held[String(query.values[0])];
        return Promise.resolve(found === undefined ? [] : [found]);
      },
    };
    // A colleague's row.
    await expect(louNotToThem([off(id(11))], reader, id(9))).resolves.toBeNull();
    expect(asked).toHaveLength(1);
    expect(asked[0]?.text).toBe(
      'select r."user_id"::text as lou_whose, (r."deactivated_at" is not null) as lou_left, r."role"::text as lou_stays from "company_members" as r where r.id = $1::uuid limit 1',
    );
    expect(asked[0]?.values).toEqual([id(11)]);
    // The person's own, however the id is written, and one of several.
    await expect(louNotToThem([off(id(12))], reader, id(9))).resolves.toMatchObject({ why: "ones_own" });
    await expect(louNotToThem([off(id(11)), off(id(12))], reader, id(9))).resolves.toMatchObject({ why: "ones_own" });
    // A row that is gone or closed to them cannot be told from their own.
    await expect(louNotToThem([off(id(13))], reader, id(9))).resolves.toMatchObject({ why: "unreadable" });
    await expect(louNotToThem([off(id(17))], reader, id(9))).resolves.toMatchObject({ why: "unreadable" });
    await expect(louNotToThem([off(id(18))], reader, id(9))).resolves.toMatchObject({ why: "unreadable" });
    // Somebody who has left is not taken off a second time, and the owner never is.
    await expect(louNotToThem([off(id(14))], reader, id(9))).resolves.toMatchObject({ why: "already_left" });
    await expect(louNotToThem([off(id(15))], reader, id(9))).resolves.toMatchObject({ why: "stays" });
    // It says which request it is about and whose row, so that a reason can name them and nobody else.
    const gone = off(id(14));
    await expect(louNotToThem([off(id(11)), gone], reader, id(9))).resolves.toEqual({ why: "already_left", proposal: gone, who: id(14) });
    // The person's own comes first, whatever else is true of the row.
    await expect(louNotToThem([off(id(16))], reader, id(9))).resolves.toMatchObject({ why: "ones_own" });
    // Nobody gets their own work as they leave.
    await expect(louNotToThem([off(id(11), { reassign_to: id(2) })], reader, id(9))).resolves.toMatchObject({ why: "same_person" });
    await expect(louNotToThem([off(id(11), { reassign_to: id(4) })], reader, id(9))).resolves.toBeNull();
    // Any other change reads nothing.
    asked.length = 0;
    await expect(louNotToThem([proposal("PATCH /v1/tasks/:id", { id: id(1) }, { title: "x" })], reader, id(9))).resolves.toBeNull();
    expect(asked).toEqual([]);
  });

  it("reads nothing of the crew for a card that names nobody of it", async () => {
    const reader = reading({ tasks: [{ lou_id: id(1), name: "Fix the tap", number: 7, was_title: "Fix the tap" }], profiles: [{ lou_id: id(2), name: "Alex Chen", role: "member" }] });
    await louSee([proposal("PATCH /v1/tasks/:id", { id: id(1) }, { title: "Fix the sink" })], { reader, showing, currency: "usd" });
    expect(reader.asked.some((query) => query.text.includes('"profiles"'))).toBe(false);
  });

  it("makes no card for two of one kind that nothing tells apart, and one for two that something does", async () => {
    const tags = [
      { lou_id: id(1), name: "Urgent" },
      { lou_id: id(2), name: "urgent" },
    ];
    const merge = proposal("POST /v1/tags/:id/merge", { id: id(1) }, { into_tag_id: id(2) });
    const [seen] = await see([merge], { tags });
    expect([seen?.names.get(id(1))?.name, seen?.names.get(id(2))?.name]).toEqual(["Urgent", "urgent"]);
    expect(seen === undefined ? "none" : louCard(merge, seen, showing)).toBeNull();

    const tasks = [
      { lou_id: id(3), name: "Fix the tap", number: 7 },
      { lou_id: id(4), name: "FIX  THE TAP", number: 8 },
    ];
    const link = proposal("POST /v1/tasks/:id/links", { id: id(3) }, { relation: "blocks", task_id: id(4) });
    const [twins] = await see([link], { tasks });
    const card = twins === undefined ? null : louCard(link, twins, showing);
    expect(card?.about).toStrictEqual({ text: "Fix the tap", which: "#7", quoted: false });
    expect(card?.lines.flatMap((line) => line.now)).toContainEqual({ text: "FIX THE TAP", which: "#8", quoted: false });
    // The same two with one number between them cannot be told apart.
    const [same] = await see([link], { tasks: tasks.map((task) => ({ ...task, number: 7 })) });
    expect(same === undefined ? "none" : louCard(link, same, showing)).toBeNull();
  });

  it("lets a conversation and its customer share a name, being two kinds", async () => {
    const made = proposal("POST /v1/tasks", {}, { title: "Call back", contact_id: id(1), conversation_id: id(2) });
    const [seen] = await see([made], {
      contacts: [{ lou_id: id(1), name: "Avery Stone", number: "+12125550101" }],
      conversations: [{ lou_id: id(2), name: "Avery Stone", line: "+12125550101", at: null }],
    });
    expect([seen?.names.get(id(1))?.name, seen?.names.get(id(2))?.name]).toEqual(["Avery Stone", "Avery Stone"]);
    expect(seen === undefined ? null : louCard(made, seen, showing)).not.toBeNull();
  });

  it("cuts somebody's own words to one line of a name's length, never through a character, and says they are a quotation", async () => {
    const body = `${"é".repeat(LOU_NAME_LENGTH - 1)}👍🏽 and more`;
    const ops = [1, 2, 3, 4].map((n) => proposal("DELETE /v1/messages/:id", { id: id(n) }));
    const seen = await see(ops, {
      messages: [
        { lou_id: id(1), name: body, direction: "inbound", by: "Avery Stone", at: WHEN },
        { lou_id: id(2), name: "  ", direction: "outbound", by: null, at: WHEN },
        { lou_id: id(3), name: null, direction: "note", by: "Sample Member", at: WHEN },
        { lou_id: id(4), name: "Old test message\nTo:   Nobody", direction: "inbound", by: "Avery Stone", at: WHEN },
      ],
    });
    expect(seen[0]?.names.get(id(1))).toStrictEqual({ name: `${"é".repeat(LOU_NAME_LENGTH - 1)}👍🏽…`, which: `Avery Stone, ${when()}`, quoted: true });
    // What the server says of a record with no words is the server's, and no quotation.
    expect(seen[1]?.names.get(id(2))).toStrictEqual({ name: "A text with no words", which: when(), quoted: false });
    expect(seen[2]?.names.get(id(3))).toStrictEqual({ name: "A note with no words", which: `Sample Member, ${when()}`, quoted: false });
    expect(seen[3]?.names.get(id(4))?.name).toBe("Old test message To: Nobody");
    const card = seen[3] === undefined || ops[3] === undefined ? null : louCard(ops[3], seen[3], showing);
    expect(card?.about).toStrictEqual({ text: "Old test message To: Nobody", which: `Avery Stone, ${when()}`, quoted: true });
  });

  it("names a part only under the record it is a part of", async () => {
    const task_comments = [
      { lou_id: id(3), lou_part: id(1), name: "Done on site", by: "Sample Member", at: WHEN },
      { lou_id: id(4), lou_part: id(2), name: null, by: "Sample Owner", at: WHEN },
    ];
    const tasks = [
      { lou_id: id(1), name: "Fix the tap", number: 7 },
      { lou_id: id(2), name: "Paint the fence", number: 8 },
    ];
    const own = proposal("DELETE /v1/tasks/:id/comments/:commentId", { id: id(1), commentId: id(3) });
    const others = proposal("DELETE /v1/tasks/:id/comments/:commentId", { id: id(1), commentId: id(4) });
    const photo = proposal("DELETE /v1/tasks/:id/comments/:commentId", { id: id(2), commentId: id(4) });
    const [mine, theirs, alone] = await see([own, others, photo], { tasks, task_comments });
    expect(mine?.names.get(id(3))).toStrictEqual({ name: "Done on site", which: `Sample Member, ${when()}`, quoted: true });
    expect(theirs?.names.get(id(4))).toBeUndefined();
    expect(theirs === undefined ? "none" : louCard(others, theirs, showing)).toBeNull();
    expect(alone?.names.get(id(4))).toStrictEqual({ name: "A comment with no words", which: `Sample Owner, ${when()}`, quoted: false });

    const contacts = [{ lou_id: id(5), name: "Avery Stone", number: "+12125550101" }];
    const contact_phones = [{ lou_id: id(6), lou_part: id(7), name: "+12125550102" }];
    const contact_addresses = [{ lou_id: id(8), lou_part: null, name: "1 Sample Street" }];
    const phone = proposal("DELETE /v1/contacts/:id/phones/:phoneId", { id: id(5), phoneId: id(6) });
    const address = proposal("DELETE /v1/contacts/:id/addresses/:addressId", { id: id(5), addressId: id(8) });
    const [number, place] = await see([phone, address], { contacts, contact_phones, contact_addresses });
    expect(number?.names.get(id(6))).toBeUndefined();
    expect(place?.names.get(id(8))).toBeUndefined();
    const [hers] = await see([phone], { contacts, contact_phones: [{ lou_id: id(6), lou_part: id(5), name: "+12125550102" }] });
    expect(hers?.names.get(id(6))?.name).toBe("+12125550102");
  });

  it("hands back the id of every record a card's words were read from, the ones a name is taken from too", async () => {
    // A conversation is called by its customer and its line. Neither is named by a note written in it.
    const note = proposal("POST /v1/conversations/:id/notes", { id: id(2).toUpperCase() }, { body: "Call back after five" });
    const reader = reading({ conversations: [{ lou_id: id(2).toUpperCase(), name: "Avery Stone", line: "Main line", at: null, lou_from: [id(1).toUpperCase(), id(5), null, 7] }] });
    const [seen] = await louSee([note], { reader, showing, currency: null });
    expect([...(seen?.from ?? [])].toSorted()).toEqual([id(1), id(2), id(5)]);
    expect(reader.asked.find((query) => query.text.includes('from "conversations"'))?.text).toContain("jsonb_build_array(r.contact_id, r.phone_number_id) as lou_from");
    // A record read by nothing but itself is the only one its card is read from, and is asked for no others.
    const renamed = proposal("PATCH /v1/tasks/:id", { id: id(3) }, { title: "Fix the sink" });
    const tasks = reading({ tasks: [{ lou_id: id(3), name: "Fix the tap", number: 7, was_title: "Fix the tap" }] });
    const [alone] = await louSee([renamed], { reader: tasks, showing, currency: null });
    expect([...(alone?.from ?? [])]).toEqual([id(3)]);
    expect(tasks.asked.every((query) => !query.text.includes("lou_from"))).toBe(true);
    // A record that was not found is still one the card would have been read from.
    const [gone] = await see([renamed], {});
    expect([...(gone?.from ?? [])]).toEqual([id(3)]);
  });

  it("says which other records a name is read from, for every kind whose read looks into another table", () => {
    // Whoever adds a name that is read through another record has to say which record that is.
    const into = (query: LouQuery) => [...query.text.matchAll(/ from "?([a-z_]+)"? as /gu)].map((found) => found[1]);
    for (const [table, calling] of Object.entries(LOU_CALLED)) {
      // Somebody's role is kept beside their profile, under the same id.
      const others = into(calling.read).filter((other) => other !== "company_members");
      expect([table, calling.from !== undefined]).toEqual([table, others.length > 0]);
    }
    expect(
      Object.entries(LOU_CALLED)
        .filter(([, calling]) => calling.from !== undefined)
        .map(([table]) => table),
    ).toEqual(["attachments", "calls", "company_members", "conversations", "member_time_off", "messages", "on_call_shifts", "payment_requests", "quotes", "scheduled_messages", "task_comments"]);
  });

  it("asks whose a part is in the same read as its name", async () => {
    const reader = reading({});
    await louSee([proposal("DELETE /v1/tasks/:id/comments/:commentId", { id: id(1), commentId: id(3) })], { reader, showing, currency: null });
    const asked = reader.asked.map((query) => query.text);
    expect(asked.find((text) => text.includes('from "task_comments"'))).toContain('r."task_id"::text as lou_part');
    expect(asked.find((text) => text.includes('from "tasks"'))).toContain("null::text as lou_part");
  });

  it("has no name where the customer has none to give, or an amount has no currency", async () => {
    const quote = proposal("DELETE /v1/quotes/:id", { id: id(1) });
    const nobody = await see([quote], { quotes: [{ lou_id: id(1), who: null, amount: 12_000, currency: "cad" }] });
    const moneyless = await see([quote], { quotes: [{ lou_id: id(1), who: "Avery Stone", amount: 12_000, currency: null }] });
    const whole = await see([quote], { quotes: [{ lou_id: id(1), who: "Avery Stone", amount: 12_000, currency: "cad", about: "Robinet", at: WHEN }] }, "fr");
    expect(nobody[0]?.names.get(id(1))).toBeUndefined();
    expect(moneyless[0]?.names.get(id(1))).toBeUndefined();
    expect(whole[0]?.names.get(id(1))?.name).toMatch(/^Soumission de 120,00\s\$ pour Avery Stone$/u);
    expect(whole[0]?.names.get(id(1))?.which).toBe(`Robinet, ${when("fr")}`);
  });

  it("has no name for a record the reader did not return", async () => {
    const [seen] = await see([proposal("DELETE /v1/tasks/:id", { id: id(1) })], { tasks: [{ lou_id: id(2), name: "Another task", number: 1 }] });
    expect(seen?.names.get(id(1))).toBeUndefined();
    expect(seen?.names.get(id(2))).toBeUndefined();
  });
});

describe("what a record holds now", () => {
  it("is read for a PATCH only, under both names of a thing that has two", async () => {
    const reader = reading({ tasks: [{ lou_id: id(1), name: "Fix the tap", number: 7, was_due_at: null, was_due_on: "2027-03-15", was_title: "Fix the tap" }] });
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
    const reader = reading({ contacts: [{ lou_id: id(1), name: "Avery Stone", number: "+12125550101", was_phone_e164: "+12125550101" }] });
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
      tasks: [{ lou_id: id(1), name: "Fix the tap", number: 7, was_assignee_ids: [id(2)], was_assigned_user_id: id(2) }],
      profiles: [
        { lou_id: id(2), name: "Sample Member" },
        { lou_id: id(3), name: "Sample Owner" },
      ],
    });
    const card = seen === undefined ? null : louCard(change, seen, showing);
    expect(card?.lines[0]?.now.map((one) => one.text)).toEqual(["Sample Owner"]);
    expect(card?.lines[0]?.was?.map((one) => one.text)).toEqual(["Sample Member"]);
  });

  it("passes on the workspace's currency, for an amount whose record names none", async () => {
    const quote = proposal("POST /v1/quotes", {}, { conversation_id: id(1), amount_cents: 15_000, description: "New tap" });
    const conversations = [{ lou_id: id(1), name: "Avery Stone", line: "+12125550111", at: null }];
    const [ours] = await see([quote], { conversations });
    const card = ours === undefined ? null : louCard(quote, ours, showing);
    expect(card?.lines.map((line) => line.now.map((one) => one.text))).toContainEqual(["$150.00"]);
    const [none] = await louSee([quote], { reader: reading({ conversations }), showing, currency: null });
    expect(none === undefined ? "none" : louCard(quote, none, showing)).toBeNull();
  });

  it("asks nothing at all for an operation it cannot show yet", async () => {
    const reader = reading({ scheduled_messages: [{ lou_id: id(1), who: "Avery Stone" , was_body: "See you tomorrow." }] });
    const later = proposal("PATCH /v1/scheduled-messages/:id", { id: id(1) }, { send_at: "2027-03-20T15:00:00Z" });
    expect(LOU_CARD_NOT_YET).toContain(later.op);
    const [seen] = await louSee([later], { reader, showing, currency: "usd" });
    expect(reader.asked).toEqual([]);
    expect(seen?.before).toBeNull();
    expect(seen === undefined ? "none" : louCard(later, seen, showing)).toBeNull();
  });
});

describe("what a press takes in beyond the record it names", () => {
  const TALK = id(2);
  const talk = { lou_id: TALK, name: "Avery Stone", line: "Main line", at: null };
  /** A reader that hands back the newest text's time only to the read that asks for it, as the database does. */
  const reader = (newest: string | null | undefined, asked: string[] = []): LouReader => {
    const inner = reading({ conversations: newest === undefined ? [] : [{ ...talk, lou_takes: newest }] });
    return {
      read: async (query) => {
        asked.push(query.text);
        const rows = await inner.read(query);
        return query.text.includes("as lou_takes") ? rows.map((row) => ({ lou_id: row.lou_id, lou_takes: row.lou_takes, lou_outside: row.lou_outside ?? row.lou_takes })) : rows.map(({ lou_takes: _left, lou_outside: _theirs, ...row }) => row);
      },
    };
  };
  const mark = async (op: string, newest: string | null | undefined, asked: string[] = []) => {
    const [seen] = await louSee([proposal(op, { id: TALK })], { reader: reader(newest, asked), showing, currency: "usd" });
    return seen?.mark ?? "none";
  };
  const READ = "POST /v1/conversations/:id/read";

  it("moves the mark of a card that marks a conversation as read when a text comes after it", async () => {
    const first = await mark(READ, "2027-03-20T15:00:00Z");
    await expect(mark(READ, "2027-03-20T15:00:00Z")).resolves.toBe(first);
    await expect(mark(READ, "2027-03-20T15:00:01Z")).resolves.not.toBe(first);
    // A conversation with no text is not one that cannot be read, and neither is one with a text.
    const [empty, closed] = [await mark(READ, null), await mark(READ, undefined)];
    expect(new Set([first, empty, closed]).size).toBe(3);
  });

  it("reads each of several conversations, and a text in one moves only its own card", async () => {
    const OTHER = id(5);
    const two = (first: string, second: string): LouReader => {
      const inner = reading({ conversations: [{ ...talk, lou_takes: first }, { ...talk, lou_id: OTHER, name: "Sam Example", lou_takes: second }] });
      return {
        read: async (query) => {
          const rows = await inner.read(query);
          return query.text.includes("as lou_takes") ? rows.map((row) => ({ lou_id: row.lou_id, lou_takes: row.lou_takes, lou_outside: row.lou_outside ?? row.lou_takes })) : rows.map(({ lou_takes: _left, lou_outside: _theirs, ...row }) => row);
        },
      };
    };
    const marks = async (first: string, second: string) => (await louSee([proposal(READ, { id: TALK }), proposal(READ, { id: OTHER })], { reader: two(first, second), showing, currency: "usd" })).map((seen) => seen.mark);
    const before = await marks("2027-03-20T15:00:00Z", "2027-03-20T15:00:00Z");
    const after = await marks("2027-03-20T15:00:00Z", "2027-03-20T16:00:00Z");
    expect(before[0]).not.toBe(before[1]);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it("reads it as the person, by the conversation's own id, to the last digit of a second, and shows it nowhere", async () => {
    const asked: string[] = [];
    await mark(READ, "2027-03-20T15:00:00Z", asked);
    const read = asked.find((text) => text.includes("as lou_takes")) ?? "";
    // The newest text, the newest call, and when a text of the crew's last failed: each moves the mark.
    expect(read).toContain("(select max(m.created_at) from messages as m where m.conversation_id = r.id)");
    expect(read).toContain("(select max(k.created_at) from calls as k where k.conversation_id = r.id)");
    expect(read).toContain("r.last_outbound_failed_at");
    // A voicemail left on a call the card already counted moves it too.
    expect(read).toContain("(select count(*) from calls as k where k.conversation_id = r.id and k.voicemail_seconds is not null)");
    // Two texts in one second are two times: no time in it is cut to whole seconds.
    expect(read).toMatch(/HH24:MI:SS\.US"Z"/u);
    expect(read).not.toMatch(/HH24:MI:SS"Z"/u);
    // Beside it, in the same read, what came in from others. With nobody named as pressing, that is everything.
    const [, theirs = ""] = read.split(" as lou_takes, ");
    expect(theirs).toContain("from messages as m where m.conversation_id = r.id)");
    expect(theirs).not.toContain("sent_by_user_id");
    expect(theirs).toContain("r.last_outbound_failed_at");
    expect(theirs).toContain("from calls as k");
    expect(theirs).toContain(" as lou_outside from ");
    expect(read).toContain('from "conversations" as r where r.id = any(');
    const [seen] = await louSee([proposal(READ, { id: TALK })], { reader: reader("2027-03-20T15:00:00Z"), showing, currency: "usd" });
    expect(seen?.before).toBeNull();
    expect(JSON.stringify(louCard(proposal(READ, { id: TALK }), seen as never, showing))).not.toContain("2027");
  });

  it("holds for the Trash and for spam too, which take along whatever is in the conversation by then", async () => {
    const TRASH = "DELETE /v1/conversations/:id";
    const first = await mark(TRASH, "2027-03-20T15:00:00.100000Z");
    await expect(mark(TRASH, "2027-03-20T15:00:00.100000Z")).resolves.toBe(first);
    await expect(mark(TRASH, "2027-03-20T15:00:00.900000Z")).resolves.not.toBe(first);
    // Marking as spam is a change of the conversation like any other, and only that one takes anything in.
    const change = async (body: unknown, newest: string, asked: string[] = []) => {
      const [seen] = await louSee([proposal("PATCH /v1/conversations/:id", { id: TALK }, body)], { reader: reader(newest, asked), showing, currency: "usd" });
      return seen?.mark ?? "none";
    };
    const spam = await change({ is_spam: true }, "2027-03-20T15:00:00Z");
    await expect(change({ is_spam: true }, "2027-03-20T15:00:01Z")).resolves.not.toBe(spam);
    for (const body of [{ is_spam: false }, { status: "closed" }, { assigned_user_id: null }, { is_spam: "true" }]) {
      const asked: string[] = [];
      const before = await change(body, "2027-03-20T15:00:00Z", asked);
      expect(asked.some((text) => text.includes("as lou_takes")), JSON.stringify(body)).toBe(false);
      await expect(change(body, "2027-03-20T15:00:01Z"), JSON.stringify(body)).resolves.toBe(before);
    }
  });

  it("reads every conversation of a set that goes to the Trash, and one that moved moves the card", async () => {
    const OTHER = id(5);
    const SET = "POST /v1/conversations/delete";
    const set = async (first: string, second: string | undefined, ids = [TALK, OTHER]) => {
      const rows = [{ ...talk, lou_takes: first }, ...(second === undefined ? [] : [{ ...talk, lou_id: OTHER, name: "Sam Example", lou_takes: second }])];
      const inner = reading({ conversations: rows });
      const asked: LouQuery[] = [];
      const through: LouReader = {
        read: async (query) => {
          asked.push(query);
          const found = await inner.read(query);
          return query.text.includes("as lou_takes") ? found.map((row) => ({ lou_id: row.lou_id, lou_takes: row.lou_takes, lou_outside: row.lou_outside ?? row.lou_takes })) : found.map(({ lou_takes: _left, lou_outside: _theirs, ...row }) => row);
        },
      };
      const [seen] = await louSee([proposal(SET, {}, { ids })], { reader: through, showing, currency: "usd" });
      return { mark: seen?.mark ?? "none", asked: asked.filter((query) => query.text.includes("as lou_takes")) };
    };
    const first = await set("2027-03-20T15:00:00Z", "2027-03-20T15:00:00Z");
    // One read for the whole set, asking for both.
    expect(first.asked).toHaveLength(1);
    expect(first.asked[0]?.values).toEqual([[TALK, OTHER]]);
    await expect(set("2027-03-20T15:00:00Z", "2027-03-20T15:00:00Z")).resolves.toMatchObject({ mark: first.mark });
    // A text in the second of the two, or in the first, moves the mark. So does one that can no longer be read.
    const moved = [await set("2027-03-20T15:00:00Z", "2027-03-20T15:00:01Z"), await set("2027-03-20T15:00:01Z", "2027-03-20T15:00:00Z"), await set("2027-03-20T15:00:00Z", undefined)];
    expect(new Set([first.mark, ...moved.map((one) => one.mark)]).size).toBe(4);
    // What is no id is not asked for.
    const odd = await set("2027-03-20T15:00:00Z", "2027-03-20T15:00:00Z", [TALK, 7 as never]);
    expect(odd.asked[0]?.values).toEqual([[TALK]]);
  });

  it("counts as come in from others every text and note that the person pressing did not write", async () => {
    const inner = reading({ conversations: [{ ...talk, lou_takes: "x" }] });
    await louSee([proposal(READ, { id: TALK })], { reader: inner, showing, currency: "usd", by: id(9) });
    const asked = inner.asked.find((query) => query.text.includes("as lou_takes"));
    const [mine = "", theirs = ""] = (asked?.text ?? "").split(" as lou_takes, ");
    // The mark counts every text and note, the person's own too.
    expect(mine).toContain("from messages as m where m.conversation_id = r.id)");
    expect(mine).not.toContain("sent_by_user_id");
    // Beside it: a customer's text, a colleague's note and what went out by itself, and never the person's own.
    expect(theirs).toMatch(/from messages as m where m\.conversation_id = r\.id and m\.sent_by_user_id is distinct from \$\d+::uuid\)/u);
    expect(theirs).not.toContain("from messages as m where m.conversation_id = r.id)");
    expect(theirs).not.toContain("direction");
    expect(theirs).toContain("from calls as k where k.conversation_id = r.id and k.voicemail_seconds is not null");
    expect(theirs).toContain("r.last_outbound_failed_at");
    // Who is pressing goes beside the question, never into its words.
    expect(asked?.text).not.toContain(id(9));
    expect(asked?.values).toContain(id(9));
  });

  it("hands the server what came in from others, apart from the mark, and nothing for any other press", async () => {
    const saw = async (op: string, row: Record<string, unknown> | null, body: unknown = null, ids?: Record<string, string>) => {
      const inner = reading({ conversations: row === null ? [] : [{ ...talk, ...row }] });
      const through: LouReader = {
        read: async (query) => {
          const found = await inner.read(query);
          return query.text.includes("as lou_takes") ? found.map((one) => ({ lou_id: one.lou_id, lou_takes: one.lou_takes, lou_outside: one.lou_outside })) : found.map(({ lou_takes: _left, lou_outside: _theirs, ...one }) => one);
        },
      };
      const [seen] = await louSee([proposal(op, ids ?? { id: TALK }, body)], { reader: through, showing, currency: "usd" });
      return seen;
    };
    const first = await saw(READ, { lou_takes: "a note at noon", lou_outside: "a text at nine" });
    expect(first?.outside).toEqual(["a text at nine"]);
    // A note the crew wrote moves the mark and leaves this as it was. A customer's text moves both.
    const noted = await saw(READ, { lou_takes: "a note at one", lou_outside: "a text at nine" });
    expect(noted?.mark).not.toBe(first?.mark);
    expect(noted?.outside).toEqual(first?.outside);
    expect((await saw(READ, { lou_takes: "a text at two", lou_outside: "a text at two" }))?.outside).toEqual(["a text at two"]);
    // What cannot be read is nothing, in its place, and a set has one for each of its conversations.
    expect((await saw(READ, null))?.outside).toEqual([null]);
    expect((await saw("POST /v1/conversations/delete", { lou_takes: "x", lou_outside: "y" }, { ids: [id(5), TALK] }, {}))?.outside).toEqual([null, "y"]);
    // A press that takes nothing in has none.
    expect((await saw("PUT /v1/conversations/:id/follow", { lou_takes: "x", lou_outside: "y" }))?.outside).toBeNull();
    expect((await saw("PATCH /v1/conversations/:id", { lou_takes: "x", lou_outside: "y" }, { status: "closed" }))?.outside).toBeNull();
    expect((await saw("PATCH /v1/conversations/:id", { lou_takes: "x", lou_outside: "y" }, { is_spam: true }))?.outside).toEqual(["y"]);
    // It is on no card.
    expect(JSON.stringify(louCard(proposal(READ, { id: TALK }), first as never, showing))).not.toContain("a text at nine");
  });

  it("is asked only for a press that takes in what the card did not show, and leaves every other mark as it was", async () => {
    expect(Object.keys(LOU_TAKES_IN)).toEqual([READ, "DELETE /v1/conversations/:id", "POST /v1/conversations/delete", "PATCH /v1/conversations/:id"]);
    // Following a conversation takes in nothing: no such read is made, and a newer text moves nothing.
    const asked: string[] = [];
    const follow = await mark("PUT /v1/conversations/:id/follow", "2027-03-20T15:00:00Z", asked);
    expect(asked.some((text) => text.includes("as lou_takes"))).toBe(false);
    await expect(mark("PUT /v1/conversations/:id/follow", "2027-03-21T09:00:00Z")).resolves.toBe(follow);
    // A mark kept before this was built is still the mark: nothing was added to what it is made of.
    expect(follow).toBe("257a43b873bc5fbd7f0af0a84a5835038ede5214c1120593262aa2e4595cee9e");
    // Every press named here is one Lou may propose. Its records are the one its path names, or a list its body takes.
    const offered = louProposable("owner");
    for (const [op, takes] of Object.entries(LOU_TAKES_IN)) {
      const operation = offered.find((one) => one.op === op);
      expect(operation, op).toBeDefined();
      expect(takes.table, op).toBe("conversations");
      expect(louPathTables(op), op).toEqual(takes.param === undefined ? [] : [{ name: takes.param, table: takes.table, held: null }]);
      const fields = Object.keys((z.toJSONSchema(operation?.body ?? z.object({})) as { properties?: Record<string, unknown> }).properties ?? {});
      expect(fields, op).toEqual(expect.arrayContaining([...(takes.list === undefined ? [] : [takes.list]), ...(takes.only === undefined ? [] : [takes.only.field])]));
      expect(takes.param === undefined, op).toBe(takes.list !== undefined);
    }
    // Every route Lou may propose that moves a conversation out of sight, or says that it was read, is named here.
    const hides = offered.map((one) => one.op).filter((op) => /^(?:DELETE \/v1\/conversations\/:id|POST \/v1\/conversations\/(?:delete|bulk|:id\/read))$/u.test(op));
    expect(hides.toSorted()).toEqual(Object.keys(LOU_TAKES_IN).filter((op) => !op.startsWith("PATCH")).toSorted());
  });
});

describe("the mark of what was read for a card", () => {
  const change = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assignee_ids: [id(3)] });
  const task = { lou_id: id(1), lou_part: null, name: "Fix the tap", number: 7, was_assignee_ids: [id(2)], was_assigned_user_id: id(2) };
  const member = { lou_id: id(2), lou_part: null, name: "Sample Member", role: "member" };
  const owner = { lou_id: id(3), lou_part: null, name: "Sample Owner", role: "owner" };
  /** A reader that hands back of what a record held only the fields the read asked for, as the database does. */
  const exactly = (tables: Record<string, LouRow[]>): LouReader => {
    const reader = reading(tables);
    return {
      read: async (query) => (await reader.read(query)).map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !column.startsWith("was_") || query.text.includes(`as "${column}"`)))),
    };
  };
  const mark = async (tables: Record<string, LouRow[]>, more: { locale?: "en" | "fr"; currency?: string | null; of?: LouProposal } = {}) => {
    const [seen] = await louSee([more.of ?? change], { reader: exactly(tables), showing: { ...showing, locale: more.locale ?? "en" }, currency: more.currency === undefined ? "usd" : more.currency });
    return seen?.mark ?? "none";
  };
  const AS_READ = { tasks: [task], profiles: [member, owner] };

  it("is the same for the same read, in either language and whatever order the fields and the records came in", async () => {
    const first = await mark(AS_READ);
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
    await expect(mark(AS_READ)).resolves.toBe(first);
    await expect(mark(AS_READ, { locale: "fr" })).resolves.toBe(first);
    const turned = { number: 7, was_assigned_user_id: id(2), name: "Fix the tap", was_assignee_ids: [id(2)], lou_part: null, lou_id: id(1) };
    await expect(mark({ tasks: [turned], profiles: [owner, member] })).resolves.toBe(first);
  });

  it("differs as soon as anything the card was made from does", async () => {
    const first = await mark(AS_READ);
    const others = [
      // The record it changes: its name, what says which, what it holds now.
      await mark({ ...AS_READ, tasks: [{ ...task, name: "Fix the taps" }] }),
      await mark({ ...AS_READ, tasks: [{ ...task, number: 8 }] }),
      await mark({ ...AS_READ, tasks: [{ ...task, was_assignee_ids: [id(2), id(3)] }] }),
      await mark({ ...AS_READ, tasks: [{ ...task, was_assignee_ids: [] }] }),
      await mark({ ...AS_READ, tasks: [{ ...task, was_assigned_user_id: null }] }),
      // A record it only names: the one it gives the task to, and the one who had it.
      await mark({ ...AS_READ, profiles: [member, { ...owner, name: "Sample Admin" }] }),
      await mark({ ...AS_READ, profiles: [member, { ...owner, role: "admin" }] }),
      await mark({ ...AS_READ, profiles: [{ ...member, name: "Pat Lane" }, owner] }),
      // One that can no longer be read.
      await mark({ ...AS_READ, profiles: [member] }),
      await mark({ ...AS_READ, tasks: [] }),
      // The currency amounts are said in.
      await mark(AS_READ, { currency: "cad" }),
      await mark(AS_READ, { currency: null }),
    ];
    for (const other of others) expect(other).toMatch(/^[0-9a-f]{64}$/u);
    expect(new Set([first, ...others]).size).toBe(others.length + 1);
  });

  it("differs when the record holds something else in a field the request sets, although nothing it is called by changed", async () => {
    const later = proposal("PATCH /v1/tasks/:id", { id: id(1) }, { due_on: "2027-03-20" });
    const due = (on: string | null) => mark({ tasks: [{ ...task, was_due_on: on, was_due_at: null }] }, { of: later });
    const first = await due("2027-03-15");
    await expect(due("2027-03-15")).resolves.toBe(first);
    await expect(due("2027-03-16")).resolves.not.toBe(first);
    await expect(due(null)).resolves.not.toBe(first);
    // A field the request does not set is not read, so it is no part of the mark.
    await expect(mark({ tasks: [{ ...task, was_due_on: "2027-03-15", was_due_at: null, was_title: "Anything" }] }, { of: later })).resolves.toBe(first);
  });

  it("is the same whatever order the request names its records in", async () => {
    const both = (ids: string[]) => mark(AS_READ, { of: proposal("PATCH /v1/tasks/:id", { id: id(1) }, { assignee_ids: ids }) });
    await expect(both([id(3), id(2)])).resolves.toBe(await both([id(2), id(3)]));
  });

  it("is of this request and of the place each record has in it", async () => {
    const tasks = { tasks: [task, { ...task, lou_id: id(9), name: "Check the pump", number: 9 }] };
    // Two requests that read the same of the same record.
    const remove = await mark(tasks, { of: proposal("DELETE /v1/tasks/:id", { id: id(1) }) });
    await expect(mark(tasks, { of: proposal("PUT /v1/tasks/:id/reminders", { id: id(1) }, {}) })).resolves.not.toBe(remove);
    // The same two records, each in the other's place.
    const unlink = (from: string, other: string) => mark(tasks, { of: proposal("DELETE /v1/tasks/:id/links/:otherId", { id: from, otherId: other }) });
    const one = await unlink(id(1), id(9));
    await expect(unlink(id(1), id(9))).resolves.toBe(one);
    await expect(unlink(id(9), id(1))).resolves.not.toBe(one);
  });

  it("is of this request on this record: the same rows read for another are another mark", async () => {
    const first = await mark(AS_READ);
    const both = { tasks: [task, { ...task, lou_id: id(9) }], profiles: [member, owner] };
    await expect(mark(both)).resolves.toBe(first);
    await expect(mark(both, { of: proposal("PATCH /v1/tasks/:id", { id: id(9) }, { assignee_ids: [id(3)] }) })).resolves.not.toBe(first);
    await expect(mark(AS_READ, { of: proposal("DELETE /v1/tasks/:id", { id: id(1) }) })).resolves.not.toBe(first);
  });

  it("tells a part that moved under another record from one that stayed", async () => {
    const phone = proposal("DELETE /v1/contacts/:id/phones/:phoneId", { id: id(1), phoneId: id(4) });
    const tables = (under: string) => ({ contacts: [{ lou_id: id(1), lou_part: null, name: "Avery Stone", number: "+12125550101" }], contact_phones: [{ lou_id: id(4), lou_part: under, name: "+12125550102" }] });
    const stayed = await mark(tables(id(1)), { of: phone });
    await expect(mark(tables(id(1)), { of: phone })).resolves.toBe(stayed);
    await expect(mark(tables(id(5)), { of: phone })).resolves.not.toBe(stayed);
  });

  it("makes no mark of a value that has no text of its own: two of them would read alike", async () => {
    const holding = (value: unknown) => mark({ tasks: [{ ...task, name: "Fix the tap", number: value }], profiles: [member, owner] });
    for (const odd of [new Date("2027-03-20T15:00:00Z"), new Map([["a", 1]]), Number.NaN, Number.POSITIVE_INFINITY, 12n, () => 1, Symbol("a"), new URL("https://example.com/a"), /a/u]) {
      await expect(holding(odd)).rejects.toThrow(TypeError);
    }
    // What the database does hand over: text, a number, yes or no, nothing, a list, a plain record.
    for (const plain of ["7", 7, true, null, undefined, [1, "a", null], { a: [{ b: null }] }, Object.create(null)]) {
      await expect(holding(plain)).resolves.toMatch(/^[0-9a-f]{64}$/u);
    }
    // And each of those reads as itself.
    await expect(holding(7)).resolves.not.toBe(await holding("7"));
    await expect(holding([1, 2])).resolves.not.toBe(await holding([2, 1]));
    await expect(holding(null)).resolves.not.toBe(await holding("null"));
    await expect(holding({ a: 1, b: 2 })).resolves.toBe(await holding({ b: 2, a: 1 }));
  });

  it("gives each proposal of an answer its own mark, and holds nothing of what it was made from", async () => {
    const other = proposal("PATCH /v1/tasks/:id", { id: id(9) }, { assignee_ids: [id(3)] });
    const seen = await louSee([change, other, change], { reader: reading({ tasks: [task, { ...task, lou_id: id(9), name: "Check the pump" }], profiles: [member, owner] }), showing, currency: "usd" });
    expect(seen.map((one) => one.mark.length)).toEqual([64, 64, 64]);
    expect(seen[0]?.mark).toBe(seen[2]?.mark);
    expect(seen[1]?.mark).not.toBe(seen[0]?.mark);
  });
});

describe("an entry of a list a record holds", () => {
  const TICK = "PATCH /v1/tasks/:id/checklist/:lineId";
  const OFF = "DELETE /v1/tasks/:id/checklist/:lineId";
  const VALVE = "aaaaaaaa-1111-4111-8111-000000000031";
  const PUMP = "aaaaaaaa-1111-4111-8111-000000000032";
  const list = [
    { id: VALVE, text: "Shut the valve", done: false },
    { id: PUMP, text: "Check the pump", done: true },
  ];
  const task = (held: unknown = list, n = 1): LouRow => ({ lou_id: id(n), name: "Fix the tap", number: 7, lou_held: typeof held === "string" ? held : JSON.stringify(held) });
  const tick = proposal(TICK, { id: id(1), lineId: VALVE }, { done: true });
  /** A reader that hands back the list only to the read that asks for it, as the database does. */
  const asAsked = (tables: Record<string, LouRow[]>): LouReader & { asked: LouQuery[] } => {
    const reader = reading(tables);
    return {
      asked: reader.asked,
      read: async (query) => (await reader.read(query)).map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column !== "lou_held" || query.text.includes("lou_held")))),
    };
  };
  const seeing = (proposals: LouProposal[], tables: Record<string, LouRow[]>) => louSee(proposals, { reader: asAsked(tables), showing, currency: "usd" });

  it("is called by its own words as the list holds them, and says they are somebody's words", async () => {
    const [seen] = await seeing([tick], { tasks: [task()] });
    expect(seen?.names.get(VALVE)).toStrictEqual({ name: "Shut the valve", which: null, quoted: true });
    expect(seen?.names.get(id(1))).toStrictEqual({ name: "Fix the tap", which: "#7", quoted: false });
    expect(seen?.part).toStrictEqual({ entry: list[0] });
    // On one line, whatever the list holds, and all of it: an item is told from another by its whole words.
    const long = `Shut the\n valve ${"and the next one ".repeat(10)}`.trim();
    const [wide] = await seeing([tick], { tasks: [task([{ id: VALVE, text: long, done: false }])] });
    expect(wide?.names.get(VALVE)?.name).toBe(long.replaceAll(/\s+/gu, " "));
    expect(wide?.names.get(VALVE)?.name.length).toBeGreaterThan(LOU_NAME_LENGTH);
  });

  it("reads the list as the person, by the task's own id, once for all the changes to it", async () => {
    const reader = asAsked({ tasks: [task(), task(list, 2)] });
    await louSee([tick, proposal(OFF, { id: id(1), lineId: PUMP }), proposal(OFF, { id: id(2), lineId: PUMP })], { reader, showing, currency: "usd" });
    const lists = reader.asked.filter((query) => query.text.includes("lou_held"));
    expect(lists).toHaveLength(1);
    expect(lists[0]?.text).toBe('select r.id::text as lou_id, to_jsonb(r."checklist")::text as lou_held from "tasks" as r where r.id = any($1::uuid[])');
    expect(lists[0]?.values).toEqual([[id(1), id(2)]]);
    // No id and no word of an item is part of what is asked.
    expect(JSON.stringify(reader.asked.map((query) => query.text))).not.toContain(VALVE);
  });

  it("has no name for an item that is not in the list, or in a list that cannot be read whole", async () => {
    const cases: [string, LouRow[]][] = [
      ["taken off", [task([list[1]])]],
      ["a task that is gone", []],
      ["an empty list", [task([])]],
      ["no list", [task("null")]],
      ["not a list", [task({ id: VALVE, text: "Shut the valve" })]],
      ["no text at all", [task("{")]],
      ["something in it is no item", [task([...list, "Rinse"])]],
      ["two under one id", [task([...list, { id: VALVE, text: "Rinse", done: false }])]],
      ["under its id in capitals", [task([{ ...list[0], id: VALVE.toUpperCase() }])]],
      ["no words", [task([{ id: VALVE, text: "  ", done: false }])]],
      ["of another task", [task([list[1]]), task(list, 2)]],
    ];
    for (const [what, tasks] of cases) {
      const [seen] = await seeing([tick], { tasks });
      expect(seen?.names.get(VALVE), what).toBeUndefined();
      expect(seen === undefined ? "none" : louCard(tick, seen, showing), what).toBeNull();
    }
  });

  it("puts all the item holds in the mark, and nothing of the items beside it", async () => {
    const mark = async (held: unknown, of: LouProposal = tick) => (await seeing([of], { tasks: [task(held)] }))[0]?.mark ?? "none";
    const first = await mark(list);
    await expect(mark(list)).resolves.toBe(first);
    // Another item ticked, reworded, added or taken off is not this one's business, and neither is the order.
    await expect(mark([list[0], { ...list[1], done: false, text: "Rinse" }])).resolves.toBe(first);
    await expect(mark([{ id: id(33), text: "New", done: false }, list[0]])).resolves.toBe(first);
    await expect(mark([list[0]])).resolves.toBe(first);
    // This one ticked, reworded, taken off, or holding something more: the card is no longer what is there.
    const moved = [
      [{ ...list[0], done: true }, list[1]],
      [{ ...list[0], text: "Shut the valves" }, list[1]],
      [{ ...list[0], text: "Shut the valve " }, list[1]],
      [{ ...list[0], by: "Sample Member" }, list[1]],
      [list[1]],
      [],
    ];
    const marks = await Promise.all(moved.map((held) => mark(held)));
    expect(new Set([first, ...marks]).size).toBe(moved.length);
    expect(marks.slice(-2)).toEqual([marks.at(-1), marks.at(-1)]);
    // The same item under another change is another mark.
    await expect(mark(list, proposal(OFF, { id: id(1), lineId: VALVE }))).resolves.not.toBe(first);
  });

  it("hands the server the item as it is, apart from the mark, and nothing for any other change", async () => {
    const [ticked, gone, other] = await seeing([tick, proposal(OFF, { id: id(1), lineId: id(34) }), proposal("DELETE /v1/tasks/:id", { id: id(1) })], { tasks: [task()] });
    expect(ticked?.part).toStrictEqual({ entry: { id: VALVE, text: "Shut the valve", done: false } });
    // Named and not there is not the same as naming none.
    expect(gone?.part).toStrictEqual({ entry: null });
    expect(other?.part).toBeNull();
    // A change that names no entry reads no list.
    const reader = asAsked({ tasks: [task()] });
    await louSee([proposal("DELETE /v1/tasks/:id", { id: id(1) }), proposal("POST /v1/tasks/:id/checklist", { id: id(1) }, { items: [{ id: VALVE, text: "Rinse" }] })], { reader, showing, currency: "usd" });
    expect(reader.asked.some((query) => query.text.includes("lou_held"))).toBe(false);
  });
});

describe("what a record, as it stands, rules out", () => {
  const SETTLED = "POST /v1/quotes/:id/settled";
  const UNPAID = "POST /v1/payment-requests/:id/unpaid";
  const settled = (quote: string) => proposal(SETTLED, { id: quote }, { settled: true });
  const readingOf = (held: Record<string, LouRow | undefined>) => {
    const asked: LouQuery[] = [];
    const reader: LouReader = {
      read: (query) => {
        asked.push(query);
        const found = held[String(query.values[0])];
        return Promise.resolve(found === undefined ? [] : [found]);
      },
    };
    return { asked, reader };
  };

  it("reads the record as the person, once for each such change, and says which request and which record", async () => {
    const { asked, reader } = readingOf({ [id(90)]: { lou_id: id(90), lou_status: "accepted" }, [id(91)]: { lou_id: id(91), lou_status: "sent" } });
    await expect(louRuledOut([settled(id(90))], reader)).resolves.toBeNull();
    expect(asked.map((query) => [query.text, query.values])).toEqual([['select r.id::text as lou_id, r."status"::text as "lou_status" from "quotes" as r where r.id = $1::uuid limit 1', [id(90)]]]);
    const second = settled(id(91));
    await expect(louRuledOut([settled(id(90)), second, settled(id(90))], reader)).resolves.toEqual({ why: "not_accepted", proposal: second, what: id(91) });
    // The first that is ruled out ends it: nothing more is read.
    expect(asked).toHaveLength(3);
    // Any other change reads nothing.
    asked.length = 0;
    await expect(louRuledOut([proposal("PATCH /v1/tasks/:id", { id: id(1) }, { title: "Fix the gate" }), proposal("POST /v1/quotes/:id/send", { id: id(91) })], reader)).resolves.toBeNull();
    expect(asked).toEqual([]);
    // One that is asked of nothing does not end the asking for those after it.
    await expect(louRuledOut([proposal("PATCH /v1/tasks/:id", { id: id(1) }, { title: "Fix the gate" }), second], reader)).resolves.toMatchObject({ why: "not_accepted", what: id(91) });
  });

  it("reads every column the rule asks for, and takes money owed again only as the rule says", async () => {
    const row = { lou_id: id(40), lou_status: "paid", lou_paid_at: "2027-03-01 10:00:00+00", lou_paid_by: "cash", lou_refunded_at: null, lou_disputed_at: null, lou_cancelled_by: null, lou_quote_id: null, lou_message_id: id(70), lou_reminded_at: null };
    const unpaid = proposal(UNPAID, { id: id(40) });
    const { asked, reader } = readingOf({ [id(40)]: row });
    await expect(louRuledOut([unpaid], reader)).resolves.toBeNull();
    for (const column of ["status", "paid_at", "paid_by", "refunded_at", "disputed_at", "cancelled_by", "quote_id", "message_id", "reminded_at"]) {
      expect(asked[0]?.text, column).toContain(`r."${column}"::text as "lou_${column}"`);
    }
    expect(asked[0]?.text).toContain('from "payment_requests" as r where r.id = $1::uuid limit 1');
    await expect(louRuledOut([unpaid], readingOf({ [id(40)]: { ...row, lou_paid_by: "card" } }).reader)).resolves.toEqual({ why: "by_card", proposal: unpaid, what: id(40) });
    await expect(louRuledOut([unpaid], readingOf({ [id(40)]: { ...row, lou_quote_id: id(90), lou_message_id: null } }).reader)).resolves.toMatchObject({ why: "would_remove" });
  });

  it("does not take a record it could not read whole for one the change fits", async () => {
    const accepted = { lou_id: id(90), lou_status: "accepted" };
    // No such record, or none the person may open.
    await expect(louRuledOut([settled(id(90))], readingOf({}).reader)).resolves.toEqual({ why: "unclear_state", proposal: settled(id(90)), what: id(90) });
    // A column that did not come back, or holds what is no text.
    for (const row of [{ lou_id: id(90) }, { ...accepted, lou_status: undefined }, { ...accepted, lou_status: true }, { ...accepted, lou_status: 1 }, { ...accepted, lou_status: ["accepted"] }]) {
      await expect(louRuledOut([settled(id(90))], readingOf({ [id(90)]: row }).reader), JSON.stringify(row)).resolves.toMatchObject({ why: "unclear_state" });
    }
    // A request that names no record reads nothing.
    const { asked, reader } = readingOf({ [id(90)]: accepted });
    await expect(louRuledOut([proposal(SETTLED, {}, { settled: true })], reader)).resolves.toMatchObject({ why: "unclear_state", what: null });
    await expect(louRuledOut([proposal(SETTLED, { quote: id(90) }, { settled: true })], reader)).resolves.toMatchObject({ why: "unclear_state", what: null });
    expect(asked).toEqual([]);
  });
});
