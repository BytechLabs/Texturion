/**
 * A press for what Lou proposed (D267, D324). What these hold: only what the database
 * handed over runs, as it was kept and nothing else; nothing runs once anything its card
 * said is no longer so, or once it is no longer the person's to do; a set runs in the
 * order proposed, is read whole before its first change, and stops at the first refusal;
 * of what a route answers only a number and the kind of a refusal are kept; and a way
 * back is kept only where the whole of the change can be put back.
 */
import { describe, expect, it } from "vitest";

import type { MemberRole } from "../context";
import type { getDb } from "../db";
import { louProposable } from "./lou-card";
import { louCheckRequest } from "./lou-operations";
import { LOU_BACK_UNDER, LOU_NONE_DONE, LOU_NOT_DONE, LOU_PRESS_SET_MOST, LOU_PRESS_STATUS, LOU_SAYS_HOW_IT_WENT, LOU_SAYS_HOW_MANY, LOU_SAYS_WHAT_STANDS, louDismiss, louKeptEnd, louPressOne, louPressSet, louSentFor, louUndo } from "./lou-press";
import type { LouPressing, LouSent, LouTook } from "./lou-press";
import { LOU_ONE_THING } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";
import { louSee } from "./lou-seen";

const showing = { timezone: "America/Toronto", locale: "en" as const, now: new Date("2027-03-10T15:00:00Z") };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const kept = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SET = "cccccccc-0000-4000-8000-000000000001";
const COMPANY = id(900);
const PERSON = id(901);
const SAM = id(3);
const PAT = id(4);
const TAG = id(50);
const REPLY = id(51);
const TALK = id(60);
const TALK_TOO = id(61);
const AVERY = id(70);
/** Rows on the team: Sam's, the row of the person who presses, somebody who has left, and the owner's. */
const SAMS_ROW = id(80);
const OWN_ROW = id(81);
const LEFT_ROW = id(82);
/** Days Sam is off. */
const SAMS_DAYS = id(85);
const SAMS_SHIFT = id(86);
const OWNERS_ROW = id(83);
const LEE = id(72);
const KIM = id(73);

interface Task {
  number: number;
  title: string;
  priority: string;
  /** Everybody on it, the first of them first. */
  crew: string[];
  /** Its checklist, for the tasks that have one. */
  checklist?: { id: string; text: string; done: boolean }[];
}

/** A sample workspace: two tasks, two people, one label. What a press sends changes it, as the app's routes would. */
function world() {
  const tasks = new Map<string, Task>([
    [id(1), { number: 7, title: "Fix the tap", priority: "normal", crew: [] }],
    [id(2), { number: 8, title: "Check the pump", priority: "normal", crew: [PAT] }],
  ]);
  const people: LouRow[] = [
    { lou_id: SAM, lou_part: null, name: "Sam Sample", role: "member", gone: false },
    { lou_id: PAT, lou_part: null, name: "Pat Sample", role: "admin", gone: false },
  ];
  const tags: LouRow[] = [{ lou_id: TAG, lou_part: null, name: "Spring" }];
  const reply = { name: "Thanks" };
  const avery = { name: "Avery Stone" };
  const asked: LouQuery[] = [];
  /** What the rota answers about a shift: whether its person is on call over all of it already, and whether another shift written down reads the same. Null is an answer that is neither yes nor no. */
  const rota: { held: boolean | null; twin: boolean | null } = { held: false, twin: false };
  const reader: LouReader = {
    read(query) {
      asked.push(query);
      if (query.text.includes(" as lou_holds")) return Promise.resolve([{ lou_holds: rota.held }]);
      if (query.text.includes(' as "lou_written_twice" from ')) return Promise.resolve([{ lou_id: SAMS_SHIFT, lou_written_twice: rota.twin === null ? null : String(rota.twin) }]);
      const table = /from "([a-z_]+)" as r/u.exec(query.text)?.[1] ?? "";
      const all = !query.text.includes(" as r where ");
      // Whose a row on the team is, is asked for one row by its id.
      const whose = query.text.includes(" as lou_whose,");
      // So is whether a record is there at all, before its state is judged.
      const byId = whose || query.text.startsWith("select r.id::text as lou_id from ");
      const wanted = byId ? [String(query.values[0])] : (query.values.find((value): value is string[] => Array.isArray(value)) ?? []);
      const held: Record<string, () => LouRow[]> = {
        company_members: () => [
          { lou_id: SAMS_ROW, lou_part: null, name: "Sam Sample", role: "member", gone: false, lou_from: [SAM], lou_whose: SAM, lou_left: false, lou_stays: "member" },
          { lou_id: OWN_ROW, lou_part: null, name: "Jo Sample", role: "admin", gone: false, lou_from: [PERSON], lou_whose: PERSON, lou_left: false, lou_stays: "admin" },
          { lou_id: LEFT_ROW, lou_part: null, name: "Lee Sample", role: "member", gone: true, lou_from: [LEE], lou_whose: LEE, lou_left: true, lou_stays: "member" },
          { lou_id: OWNERS_ROW, lou_part: null, name: "Kim Sample", role: "owner", gone: false, lou_from: [KIM], lou_whose: KIM, lou_left: false, lou_stays: "owner" },
        ],
        tasks: () =>
          [...tasks].map(([lou_id, task]) => ({
            lou_id,
            lou_part: null,
            name: task.title,
            number: task.number,
            was_title: task.title,
            was_priority: task.priority,
            was_assigned_user_id: task.crew[0] ?? null,
            was_assignee_ids: [...task.crew],
            lou_held: JSON.stringify(task.checklist ?? []),
          })),
        profiles: () => people.map((one) => ({ ...one })),
        member_time_off: () => [{ lou_id: SAMS_DAYS, lou_part: null, who: "Sam Sample", first: "2027-03-12", last: "2027-03-14", lou_from: [SAM], lou_crew: SAM }],
        on_call_rota: () => [{ lou_id: SAMS_SHIFT, lou_part: null, who: "Sam Sample", first: "2027-03-12T22:00:00Z", last: "2027-03-15T12:00:00Z", one: false, line: null, lou_from: [SAM, null], lou_crew: SAM }],
        tags: () => tags.map((one) => ({ ...one })),
        templates: () => [{ lou_id: REPLY, lou_part: null, name: reply.name, was_name: reply.name }],
        contacts: () => [{ lou_id: AVERY, lou_part: null, name: avery.name, number: "+12125550144", was_name: avery.name }],
        conversations: () => [
          // Called by its customer, whose id no request about the conversation names.
          { lou_id: TALK, lou_part: null, name: avery.name, lou_from: [AVERY] },
          { lou_id: TALK_TOO, lou_part: null, name: "Jordan Blake" },
        ],
      };
      const rows = Object.hasOwn(held, table) ? (held[table]?.() ?? []) : [];
      // A read is answered with what it asked for and nothing more, as the database does.
      const only = (row: LouRow) =>
        Object.fromEntries(Object.entries(row).filter(([name]) => (name === "lou_held" ? query.text.includes("lou_held") : !name.startsWith("was_") || query.text.includes(`"${name}"`))));
      return Promise.resolve(rows.filter((row) => all || wanted.includes(String(row.lou_id))).map((row) => only(row)));
    },
  };

  const sent: LouSent[] = [];
  /** What a route answers, by the path asked. Anything else is taken. */
  const answers = new Map<string, LouTook | Error>();
  const send = (request: LouSent): Promise<LouTook> => {
    sent.push(request);
    const answer = answers.get(request.path);
    if (answer instanceof Error) return Promise.reject(answer);
    if (answer !== undefined && (answer.status < 200 || answer.status > 299)) return Promise.resolve(answer);
    const task = tasks.get(/^\/v1\/tasks\/([0-9a-f-]+)$/u.exec(request.path)?.[1] ?? "");
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (request.method === "PATCH" && task !== undefined) {
      if (typeof body.title === "string") task.title = body.title;
      if (typeof body.priority === "string") task.priority = body.priority;
      if (Object.hasOwn(body, "assigned_user_id")) task.crew = typeof body.assigned_user_id === "string" ? [body.assigned_user_id] : [];
      if (Array.isArray(body.assignee_ids)) task.crew = body.assignee_ids as string[];
    }
    // One item of a task's checklist: the route changes the list and answers all of it, and the press reads what stands there.
    const [, holder = "", line = ""] = /^\/v1\/tasks\/([0-9a-f-]+)\/checklist\/([0-9a-f-]+)$/u.exec(request.path) ?? [];
    const list = tasks.get(holder)?.checklist;
    if (list !== undefined && answer === undefined) {
      const at = list.findIndex((item) => item.id === line);
      if (request.method === "PATCH" && at === -1) return Promise.resolve({ status: 404, code: "not_found", did: null });
      if (request.method === "PATCH") list[at] = { ...(list[at] ?? { id: line, text: "", done: false }), ...(body as { text?: string; done?: boolean }) };
      if (request.method === "DELETE" && at !== -1) list.splice(at, 1);
      const did = (request.stands?.each ?? []).filter((due) => {
        const found = list.find((item) => item.id === due.by) as Record<string, unknown> | undefined;
        const { holds } = due;
        return holds === null ? found === undefined : found !== undefined && Object.keys(holds).every((field) => found[field] === holds[field]);
      }).length;
      return Promise.resolve({ status: 200, code: null, did });
    }
    if (request.method === "PATCH" && request.path === `/v1/templates/${REPLY}` && typeof body.name === "string") reply.name = body.name;
    if (request.method === "PATCH" && request.path === `/v1/contacts/${AVERY}` && typeof body.name === "string") avery.name = body.name;
    return Promise.resolve(answer ?? { status: 200, code: null });
  };
  return { tasks, people, avery, reader, asked, sent, send, answers, rota };
}

type Kept = Record<string, unknown> & { id: string; status: string };

/** A database that keeps proposals as the real one does, and hands them over by the same rules. */
function database(rows: Kept[] = []) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  /** What a function answers in place of its own answer, by name. */
  const instead = new Map<string, unknown>();
  const handed = (row: Kept) => {
    const { status: _status, undo: _undo, result_status: _result, ...rest } = row;
    return rest;
  };
  const mine = (args: Record<string, unknown>, row: Kept) => row.company_id === args.p_company_id && row.user_id === args.p_user_id;
  const db = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (instead.has(name)) return Promise.resolve(instead.get(name));
      const one = rows.find((row) => row.id === args.p_id);
      if (name === "api_lou_press") {
        if (one === undefined || !mine(args, one) || one.status !== "waiting") return Promise.resolve({ data: [], error: null });
        one.status = "pressed";
        return Promise.resolve({ data: [handed(one)], error: null });
      }
      if (name === "api_lou_press_set") {
        const waiting = rows.filter((row) => row.set_id === args.p_set_id && mine(args, row) && row.status === "waiting" && row.press === "crew_change" && (row.reaches as unknown[]).length === 0);
        if (waiting.length === 0) return Promise.resolve({ data: [], error: null });
        const named = args.p_ids as string[];
        const exact = named.length === waiting.length && waiting.every((row) => named.includes(row.id)) && new Set(named).size === named.length;
        if (!exact) return Promise.resolve({ data: waiting.toSorted((a, b) => Number(a.place) - Number(b.place)).map((row) => ({ handed: false, id: row.id })), error: null });
        for (const row of waiting) row.status = "pressed";
        // Handed over in no order of its own: the server puts them in theirs.
        return Promise.resolve({ data: waiting.toReversed().map((row) => ({ handed: true, ...handed(row) })), error: null });
      }
      if (name === "api_lou_pressed") {
        if (one?.status !== "pressed") return Promise.resolve({ data: false, error: null });
        const went = typeof args.p_result_status === "number" && args.p_result_status >= 200 && args.p_result_status <= 299;
        one.status = went ? "done" : "refused";
        one.result_status = args.p_result_status;
        one.undo = went && one.press === "crew_change" && (one.reaches as unknown[]).length === 0 ? (args.p_undo ?? null) : null;
        return Promise.resolve({ data: true, error: null });
      }
      if (name === "api_lou_dismiss") {
        if (one === undefined || !mine(args, one) || one.status !== "waiting") return Promise.resolve({ data: false, error: null });
        one.status = "dismissed";
        return Promise.resolve({ data: true, error: null });
      }
      if (name === "api_lou_undo") {
        if (one === undefined || !mine(args, one) || one.status !== "done" || one.undo === null || one.undo === undefined || one.undo_taken === true) return Promise.resolve({ data: [], error: null });
        one.undo_taken = true;
        return Promise.resolve({ data: [{ id: one.id, undo: one.undo }], error: null });
      }
      if (name === "api_lou_undone") {
        if (one?.status !== "done" || one.undo_taken !== true) return Promise.resolve({ data: false, error: null });
        const went = typeof args.p_result_status === "number" && args.p_result_status >= 200 && args.p_result_status <= 299;
        if (went) one.status = "undone";
        else one.undo_taken = false;
        one.undone_status = args.p_result_status;
        return Promise.resolve({ data: true, error: null });
      }
      return Promise.resolve({ data: null, error: { message: "no such function" } });
    },
  } as unknown as ReturnType<typeof getDb>;
  return { db, calls, rows, instead };
}

const change = (task: number, body: Record<string, unknown>, more: Partial<LouProposal> = {}): LouProposal => ({
  op: "PATCH /v1/tasks/:id",
  ids: { id: id(task) },
  body,
  query: null,
  press: "crew_change",
  reaches: [],
  leftOut: [],
  more: false,
  ...more,
});

/** Everything a press is handed, over a sample workspace where these proposals wait as one answer. */
async function pressing(proposals: LouProposal[], more: { role?: MemberRole; set?: string } = {}) {
  const w = world();
  const seen = await louSee(proposals, { reader: w.reader, showing, currency: "usd" });
  const rows = proposals.map(
    (proposal, at): Kept => ({
      id: kept(at + 1),
      set_id: more.set ?? SET,
      company_id: COMPANY,
      user_id: PERSON,
      op: proposal.op,
      ids: proposal.ids,
      body: proposal.body,
      query: proposal.query,
      press: proposal.press,
      reaches: proposal.reaches,
      before: seen[at]?.before ?? null,
      left_out: proposal.leftOut,
      more: proposal.more,
      saw: seen[at]?.mark ?? "",
      place: at + 1,
      status: "waiting",
    }),
  );
  const store = database(rows);
  const problems: string[] = [];
  w.asked.length = 0;
  const as: LouPressing = {
    db: store.db,
    companyId: COMPANY,
    userId: PERSON,
    role: more.role ?? "member",
    reader: w.reader,
    showing,
    currency: () => Promise.resolve("usd"),
    send: w.send,
    onProblem: (where, kind) => problems.push(`${where} ${kind}`),
  };
  const status = (n: number) => store.rows.find((row) => row.id === kept(n))?.status;
  const result = (n: number) => store.rows.find((row) => row.id === kept(n))?.result_status;
  return { ...w, ...store, as, problems, status, result };
}

/** The same reader and the same way to send, each noting in `order` when it was used. */
function noting(p: Awaited<ReturnType<typeof pressing>>, order: string[]): Pick<LouPressing, "reader" | "send"> {
  return {
    reader: {
      read(query) {
        order.push("read");
        return p.reader.read(query);
      },
    },
    send(request) {
      order.push("send");
      return p.send(request);
    },
  };
}

const bodyOf = (undo: unknown): unknown => (typeof undo === "object" && undo !== null ? (undo as { body?: unknown }).body : undefined);

describe("a press for one proposal", () => {
  it("sends the request the database kept, as it was kept, and says it is done", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: true });
    expect(p.sent).toEqual([{ method: "PATCH", path: `/v1/tasks/${id(1)}`, body: { title: "Fix the sink" }, key: kept(1), went: null }]);
    expect(p.calls.map((call) => call.name)).toEqual(["api_lou_press", "api_lou_pressed"]);
    expect(p.calls[0]?.args).toEqual({ p_id: kept(1), p_company_id: COMPANY, p_user_id: PERSON });
    expect([p.status(1), p.result(1)]).toEqual(["done", 200]);
    expect(p.tasks.get(id(1))?.title).toBe("Fix the sink");
    expect(p.problems).toEqual([]);
  });

  it("runs nothing that does not wait for this person: pressed before, dismissed, somebody else's, or no proposal at all", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    await louPressOne(kept(1), p.as);
    p.sent.length = 0;
    p.asked.length = 0;
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "gone", code: null, undo: false });
    await expect(louPressOne(kept(2), p.as)).resolves.toMatchObject({ outcome: "gone" });
    await expect(louPressOne(kept(1), { ...p.as, userId: SAM })).resolves.toMatchObject({ outcome: "gone" });
    await expect(louPressOne(kept(1), { ...p.as, companyId: id(999) })).resolves.toMatchObject({ outcome: "gone" });
    expect([p.sent, p.asked]).toEqual([[], []]);
    // An id in capitals, as some phones write one, is the same proposal.
    const capitals = await pressing([change(1, { title: "Fix the sink" })]);
    await expect(louPressOne(kept(1).toUpperCase(), capitals.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: true });
    expect(capitals.calls[0]?.args.p_id).toBe(kept(1));
    expect(capitals.sent[0]?.key).toBe(kept(1));
    // What is no id is not asked about at all.
    const before = p.calls.length;
    for (const bad of ["", "1", "../tasks", `${kept(1)}/press`, "null"]) await expect(louPressOne(bad, p.as)).resolves.toMatchObject({ outcome: "gone" });
    expect(p.calls).toHaveLength(before);
  });

  it("runs nothing once what the card said is no longer so, and closes the proposal", async () => {
    for (const edit of [
      (p: Awaited<ReturnType<typeof pressing>>) => void (p.tasks.get(id(1))!.title = "Fix the tap today"),
      (p: Awaited<ReturnType<typeof pressing>>) => void (p.tasks.get(id(1))!.number = 70),
      (p: Awaited<ReturnType<typeof pressing>>) => void p.tasks.delete(id(1)),
    ]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      edit(p);
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "changed", code: null, undo: false });
      expect(p.sent).toEqual([]);
      expect([p.status(1), p.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.changed]);
    }
    // Somebody the card names is called something else now, or two of the crew now read alike.
    for (const edit of [
      (p: Awaited<ReturnType<typeof pressing>>) => void ((p.people[0]).name = "Sam Example"),
      (p: Awaited<ReturnType<typeof pressing>>) => void ((p.people[0]).role = "admin"),
      (p: Awaited<ReturnType<typeof pressing>>) => void ((p.people[0]).gone = true),
      (p: Awaited<ReturnType<typeof pressing>>) => void p.people.push({ lou_id: id(5), lou_part: null, name: "sam  sample", role: "member", gone: false }),
    ]) {
      const p = await pressing([change(1, { assigned_user_id: SAM })]);
      edit(p);
      await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "changed" });
      expect(p.sent).toEqual([]);
      expect(p.status(1)).toBe("refused");
    }
  });

  it("reads what the card was made from again before it sends, as the person", async () => {
    const p = await pressing([change(1, { assigned_user_id: SAM })]);
    const order: string[] = [];
    const { reader, send } = noting(p, order);
    await louPressOne(kept(1), { ...p.as, reader, send });
    expect(order.indexOf("send")).toBeGreaterThan(0);
    // Every read of the card stands before the send. What follows it marks the way back.
    expect(order.slice(0, order.indexOf("send")).every((one) => one === "read")).toBe(true);
    expect(order.slice(0, order.indexOf("send")).length).toBeGreaterThanOrEqual(3);
  });

  it("runs nothing that is no longer this person's to have Lou do", async () => {
    for (const role of ["read_only", "bookkeeper"] as const) {
      const p = await pressing([change(1, { title: "Fix the sink" })], { role });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "not_allowed", code: null, undo: false });
      expect(p.sent).toEqual([]);
      expect([p.status(1), p.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.notAllowed]);
    }
  });

  it("runs nothing that no longer reads as the request its card showed", async () => {
    const rows: Record<string, unknown>[] = [
      // Kept as staying inside the crew, and it reaches a customer.
      { body: { done: true } },
      { body: { title: "Fix the sink" }, reaches: ["visit_time"] },
      { body: { title: "Fix the sink" }, press: "careful" },
      { body: { title: "Fix the sink" }, press: "customer_or_money" },
      // Not what the route takes, or more than it takes.
      { body: { priority: "soonish" } },
      { body: { title: "Fix the sink", consent_attested: true } },
      { body: { title: "Fix the sink", nothing_the_route_knows: 1 } },
      // Not as the route would read it: the card showed the words without the spaces around them.
      { body: { title: "  Fix the sink  " } },
      { body: { title: "Fix the sink" }, query: { scope: "future" } },
      // Not for a record this path names, or for more than it names.
      { ids: {} },
      { ids: { id: id(1), other: id(2) } },
      { ids: { task: id(1) } },
    ];
    for (const over of rows) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      Object.assign(p.rows[0], over);
      const pressed = await louPressOne(kept(1), p.as);
      expect(pressed.outcome, JSON.stringify(over)).toBe("changed");
      expect(p.sent, JSON.stringify(over)).toEqual([]);
      expect(p.status(1)).toBe("refused");
    }
  });

  it("runs nothing of a kept row it cannot read whole, and guesses none of it", async () => {
    const rows: Record<string, unknown>[] = [
      { saw: null },
      { saw: "" },
      { saw: "Fix the tap" },
      { saw: "A".repeat(64) },
      { place: null },
      { place: 0 },
      { place: "1" },
      { ids: { id: "not-an-id" } },
      { ids: [id(1)] },
      { ids: null },
      { body: "title" },
      { body: ["title"] },
      { query: "scope" },
      { press: "none" },
      { press: null },
      { reaches: ["everybody"] },
      { reaches: "visit_time" },
      { before: "Fix the tap" },
      { op: null },
      { op: 7 },
    ];
    for (const over of rows) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      Object.assign(p.rows[0], over);
      const pressed = await louPressOne(kept(1), p.as);
      expect(pressed.outcome, JSON.stringify(over)).toBe("changed");
      expect(p.sent, JSON.stringify(over)).toEqual([]);
      expect(p.status(1), JSON.stringify(over)).toBe("refused");
    }
    // An operation the server does not know, or one that is nobody's to propose, is not this person's.
    for (const op of ["PATCH /v1/tasks", "GET /v1/tasks/:id", "POST /v1/company/delete", "PATCH /v1/scheduled-messages/:id", "DELETE /v1/lou/proposals/:id"]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      (p.rows[0]).op = op;
      await expect(louPressOne(kept(1), p.as), op).resolves.toMatchObject({ outcome: "not_allowed" });
      expect(p.sent).toEqual([]);
    }
  });

  it("says what the app did not take by the kind of refusal and nothing else", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    p.answers.set(`/v1/tasks/${id(1)}`, { status: 422, code: "validation_failed" });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "validation_failed", undo: false });
    expect([p.status(1), p.result(1)]).toEqual(["refused", 422]);
    // A kind is a short name. Anything else a route answered is not passed on.
    for (const code of ["Avery Stone said no", "validation failed", "Validation_failed", "x".repeat(65), "+12125550101", "", 7, { code: "x" }, null]) {
      const q = await pressing([change(1, { title: "Fix the sink" })]);
      q.answers.set(`/v1/tasks/${id(1)}`, { status: 409, code: code as string });
      await expect(louPressOne(kept(1), q.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: null, undo: false });
    }
  });

  it("calls done only a yes, refused only a no of the app's own, and cannot tell for anything else", async () => {
    // A server's error can come after the change was made, so it is no refusal: asked again, it could happen twice.
    for (const status of [100, 199, 300, 304, 399, 500, 502, 503, 599]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      p.answers.set(`/v1/tasks/${id(1)}`, { status, code: "conflict" });
      await expect(louPressOne(kept(1), p.as), String(status)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      expect([p.status(1), p.result(1), p.rows[0]?.undo ?? null], String(status)).toEqual(["refused", status, null]);
    }
    for (const status of [400, 404, 429, 499]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      p.answers.set(`/v1/tasks/${id(1)}`, { status, code: "conflict" });
      await expect(louPressOne(kept(1), p.as), String(status)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "conflict", undo: false });
      expect([p.status(1), p.result(1)], String(status)).toEqual(["refused", status]);
    }
    for (const status of [200, 201, 204, 299]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      p.as = { ...p.as, send: () => Promise.resolve({ status, code: "conflict", became: "failed", why: true }) };
      // Nothing was asked of this route's yes, so a word in it is not read.
      await expect(louPressOne(kept(1), p.as), String(status)).resolves.toMatchObject({ outcome: "done", code: null });
      expect([p.status(1), p.result(1)], String(status)).toEqual(["done", status]);
    }
  });

  it("does not call done what it could not tell was done", async () => {
    const failing: (LouTook | Error)[] = [new Error("the connection to Avery Stone's record fell over"), { status: 0, code: null }, { status: 99, code: null }, { status: 600, code: null }, { status: 200.5, code: null }, { status: Number.NaN, code: null }];
    for (const answer of failing) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      p.answers.set(`/v1/tasks/${id(1)}`, answer);
      if (!(answer instanceof Error)) {
        p.as = {
          ...p.as,
          send(request) {
            p.sent.push(request);
            return Promise.resolve(answer);
          },
        };
      }
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      // Kept as not taken, with no number, and with no way back.
      expect([p.status(1), p.result(1)]).toEqual(["refused", null]);
      // What went wrong is told as a place and a kind. The words of a failure can hold a record's.
      expect(p.problems.join(" ")).not.toMatch(/Avery|Stone|connection/u);
    }
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    p.answers.set(`/v1/tasks/${id(1)}`, new Error("the connection to Avery Stone's record fell over"));
    await louPressOne(kept(1), p.as);
    expect(p.problems).toEqual(["send Error"]);
  });

  it("says failed, and runs nothing, where the database does not answer as it should", async () => {
    const answers: unknown[] = [
      { data: null, error: { message: "Avery Stone" } },
      { data: null, error: null },
      { data: "pressed", error: null },
      { data: {}, error: null },
    ];
    for (const answer of answers) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      p.instead.set("api_lou_press", answer);
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      expect(p.sent).toEqual([]);
      expect(p.problems.join(" ")).not.toContain("Avery");
    }
    const thrown = await pressing([change(1, { title: "Fix the sink" })]);
    const db = { rpc: () => Promise.reject(new TypeError("Avery Stone")) } as unknown as ReturnType<typeof getDb>;
    await expect(louPressOne(kept(1), { ...thrown.as, db })).resolves.toMatchObject({ outcome: "failed" });
    expect(thrown.problems).toEqual(["press TypeError"]);
  });

  it("runs nothing, and closes what was handed over, where the database hands over another proposal or more than one", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { title: "Check the pump today" })]);
    const [, other] = p.rows as [Kept, Kept];
    const { status: _status, ...second } = other;
    p.instead.set("api_lou_press", { data: [second], error: null });
    other.status = "pressed";
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    expect(p.sent).toEqual([]);
    expect([p.status(2), p.result(2)]).toEqual(["refused", LOU_PRESS_STATUS.changed]);

    const q = await pressing([change(1, { title: "Fix the sink" }), change(2, { title: "Check the pump today" })]);
    const both = q.rows.map((row) => ({ ...row }));
    for (const row of q.rows) row.status = "pressed";
    q.instead.set("api_lou_press", { data: both, error: null });
    await expect(louPressOne(kept(1), q.as)).resolves.toMatchObject({ outcome: "failed" });
    expect(q.sent).toEqual([]);
    expect([q.status(1), q.status(2)]).toEqual(["refused", "refused"]);
  });

  it("stops when it cannot read, and tells nothing of the failure's words", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    const reader: LouReader = { read: () => Promise.reject(new RangeError("Avery Stone +12125550101")) };
    await expect(louPressOne(kept(1), { ...p.as, reader })).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    expect(p.sent).toEqual([]);
    expect(p.problems).toEqual(["read RangeError"]);
    expect(p.status(1)).toBe("refused");
  });
});

describe("the way back", () => {
  it("is the same fields set back to what they held, marked from the record as it stands after the change", async () => {
    const p = await pressing([change(2, { title: "Check the pump today", priority: "high" })]);
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "done", undo: true });
    const undo = p.rows[0]?.undo as Record<string, unknown>;
    expect(undo).toMatchObject({ op: "PATCH /v1/tasks/:id", ids: { id: id(2) }, body: { title: "Check the pump", priority: "normal" }, query: null });
    const [now] = await louSee([change(2, { title: "Check the pump", priority: "normal" })], { reader: p.reader, showing, currency: "usd" });
    expect(undo.saw).toBe(now?.mark);
    expect(Object.keys(undo).toSorted()).toEqual(["body", "ids", "op", "query", "saw"]);
  });

  it("puts everybody back on a task, under the name that holds all of them", async () => {
    // Two on the task, and Lou gives it to one person by the name that takes one.
    const p = await pressing([change(2, { assigned_user_id: SAM })]);
    p.tasks.get(id(2))!.crew = [PAT, SAM];
    const fresh = await pressing([change(2, { assigned_user_id: SAM })]);
    fresh.tasks.get(id(2))!.crew = [PAT, SAM];
    const [seen] = await louSee([change(2, { assigned_user_id: SAM })], { reader: fresh.reader, showing, currency: "usd" });
    Object.assign(fresh.rows[0], { before: seen?.before, saw: seen?.mark });
    await expect(louPressOne(kept(1), fresh.as)).resolves.toMatchObject({ outcome: "done", undo: true });
    expect(bodyOf(fresh.rows[0]?.undo)).toEqual({ assignee_ids: [PAT, SAM] });
    // Every thing with two names either says which name puts it back or has no way back.
    const astray = Object.entries(LOU_BACK_UNDER).flatMap(([op, under]) =>
      Object.entries(under)
        .filter(([field, as]) => !(LOU_ONE_THING[op] ?? []).some((group) => group.includes(field) && group.includes(as)))
        .map(([field]) => `${op} ${field}`),
    );
    expect(astray).toEqual([]);
  });

  it("is not kept where the whole change cannot be put back", async () => {
    // A change that reached every later visit: what was read is this task alone.
    const far = await pressing([change(1, { title: "Fix the sink", scope: "future" })]);
    await expect(louPressOne(kept(1), far.as)).resolves.toMatchObject({ outcome: "done", undo: false });
    expect(far.rows[0]?.undo).toBeNull();
    // For this visit only, as the route reads it where nothing is said, there is one.
    const near = await pressing([change(1, { title: "Fix the sink", scope: "this" })]);
    await expect(louPressOne(kept(1), near.as)).resolves.toMatchObject({ outcome: "done", undo: true });
    expect(bodyOf(near.rows[0]?.undo)).toEqual({ title: "Fix the tap", scope: "this" });
    // Nothing was read of what a field held.
    for (const before of [null, {}, { priority: "normal" }]) {
      const p = await pressing([change(1, { title: "Fix the sink" })]);
      (p.rows[0]).before = before;
      await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "done", undo: false });
      expect(p.rows[0]?.undo).toBeNull();
    }
    // Of two fields, only one was read: half a way back is none.
    const half = await pressing([change(1, { title: "Fix the sink", priority: "high" })]);
    half.rows[0].before = { priority: "normal" };
    await expect(louPressOne(kept(1), half.as)).resolves.toMatchObject({ outcome: "done", undo: false });
    expect(half.rows[0]?.undo).toBeNull();
    // What it held is nothing the route takes.
    const odd = await pressing([change(1, { priority: "high" })]);
    (odd.rows[0]).before = { priority: "soonish" };
    await expect(louPressOne(kept(1), odd.as)).resolves.toMatchObject({ outcome: "done", undo: false });
    // A change that needs a press of its own keeps none: only what stays inside the crew goes back with one press.
    const careful = await pressing([{ ...change(1, { name: "Thank you" }), op: "PATCH /v1/templates/:id", ids: { id: REPLY }, press: "careful" }], { role: "owner" });
    expect(careful.rows[0]?.before).toEqual({ name: "Thanks" });
    await expect(louPressOne(kept(1), careful.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(careful.calls.at(-1)).toMatchObject({ name: "api_lou_pressed", args: { p_result_status: 200, p_undo: null } });
    expect(careful.sent.map((one) => one.path)).toEqual([`/v1/templates/${REPLY}`]);
    // A change that is no PATCH sets nothing back.
    const off = await pressing([{ ...change(1, null as unknown as Record<string, unknown>), op: "DELETE /v1/tasks/:id/tags/:tag_id", ids: { id: id(1), tag_id: TAG }, body: null }]);
    await expect(louPressOne(kept(1), off.as)).resolves.toMatchObject({ outcome: "done", undo: false });
    expect(off.sent).toEqual([{ method: "DELETE", path: `/v1/tasks/${id(1)}/tags/${TAG}`, body: null, key: kept(1), went: null }]);
    expect(off.rows[0]?.undo).toBeNull();
  });

  it("is not kept where somebody else changed the record before it could be marked", async () => {
    // The app took the new title. A colleague then gives the task a title of their own, before the way back is read.
    const others: [(task: Task) => void, Record<string, unknown>][] = [
      [(task) => void (task.title = "Fix the sink and the tap"), { title: "Fix the sink" }],
      // The task is still Sam's first. Somebody else is on it too now, and going back would take them off.
      [(task) => void (task.crew = [SAM, PAT]), { assigned_user_id: SAM }],
      [(task) => void (task.crew = [PAT, SAM]), { assigned_user_id: SAM }],
      [(task) => void (task.crew = [SAM]), { assigned_user_id: null }],
      [(task) => void (task.crew = []), { assignee_ids: [SAM] }],
      // One of two fields is enough: going back would wipe theirs.
      [(task) => void (task.priority = "urgent"), { title: "Fix the sink", priority: "high" }],
    ];
    for (const [theirs, body] of others) {
      const p = await pressing([change(2, body)]);
      const { send } = p.as;
      p.as = {
        ...p.as,
        async send(request) {
          const took = await send(request);
          theirs(p.tasks.get(id(2))!);
          return took;
        },
      };
      await expect(louPressOne(kept(1), p.as), JSON.stringify(body)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
      expect([p.status(1), p.rows[0]?.undo ?? null], JSON.stringify(body)).toEqual(["done", null]);
    }
    // Taken off everybody, and still nobody's: it goes back.
    const nobody = await pressing([change(2, { assigned_user_id: null })]);
    await expect(louPressOne(kept(1), nobody.as)).resolves.toMatchObject({ outcome: "done", undo: true });
    expect(bodyOf(nobody.rows[0]?.undo)).toEqual({ assignee_ids: [PAT] });
    // Their change to a field the press did not set takes nothing away.
    const p = await pressing([change(2, { title: "Check the pump today" })]);
    const { send } = p.as;
    p.as = {
      ...p.as,
      async send(request) {
        const took = await send(request);
        p.tasks.get(id(2))!.priority = "urgent";
        return took;
      },
    };
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "done", undo: true });
    expect(bodyOf(p.rows[0]?.undo)).toEqual({ title: "Check the pump" });
  });

  it("is kept only for the last of two changes in a set that set the same thing", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" }), change(1, { title: "Fix the sink today" }), change(2, { priority: "high" })]);
    const pressed = await louPressSet(SET, [kept(1), kept(2), kept(3)], p.as);
    // Going back from the first would wipe what the second set.
    expect(pressed.results.map((one) => [one.outcome, one.undo])).toEqual([
      ["done", false],
      ["done", true],
      ["done", true],
    ]);
    expect([p.rows[0]?.undo ?? null, bodyOf(p.rows[1]?.undo), bodyOf(p.rows[2]?.undo)]).toEqual([null, { title: "Fix the tap" }, { priority: "normal" }]);
  });

  it("is not kept where no card could show it once the change is made", async () => {
    // Pat was on the task. By the time it is given to Sam, a second Pat with the same role is on the crew.
    const p = await pressing([change(2, { assignee_ids: [SAM] })]);
    const { send } = p.as;
    p.as = {
      ...p.as,
      send(request) {
        p.people.push({ lou_id: id(60), lou_part: null, name: "Pat Sample", role: "admin", gone: false });
        return send(request);
      },
    };
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(p.tasks.get(id(2))?.crew).toEqual([SAM]);
    expect([p.status(1), p.rows[0]?.undo ?? null]).toEqual(["done", null]);
  });

  it("is not kept where the records cannot be read once the change is made, and the change is still said to be done", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    let made = false;
    p.as = {
      ...p.as,
      reader: { read: (query) => (made ? Promise.reject(new Error("the read of Avery Stone's record fell over")) : p.reader.read(query)) },
      send(request) {
        made = true;
        return p.send(request);
      },
    };
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect([p.status(1), p.result(1), p.rows[0]?.undo ?? null]).toEqual(["done", 200, null]);
    expect(p.problems).toEqual(["back Error"]);
  });

  it("is not offered where the database did not keep how the press ended", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    p.instead.set("api_lou_pressed", { data: false, error: null });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(p.problems).toEqual(["finish database"]);
  });

  it("is not offered for a change the app refused or that never ran", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    p.answers.set(`/v1/tasks/${id(1)}`, { status: 403, code: "forbidden" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "refused", undo: false });
    expect(p.rows[0]?.undo ?? null).toBeNull();
    expect(p.calls.at(-1)?.args.p_undo).toBeNull();
  });
});

describe("a press for a text", () => {
  const text = (): LouProposal => {
    const operation = louProposable("member").find((one) => one.op === "POST /v1/messages/send");
    const check = operation === undefined ? { ok: false as const } : louCheckRequest(operation, { conversation_id: TALK, body: "On our way." }, null);
    if (!check.ok) throw new Error("a text is no longer Lou's to propose");
    return { op: "POST /v1/messages/send", ids: {}, body: check.body, query: check.query, press: check.press, reaches: check.reaches, leftOut: [], more: false };
  };
  const answered = async (took: LouTook) => {
    const p = await pressing([text()]);
    p.as = {
      ...p.as,
      send(request) {
        p.sent.push(request);
        return Promise.resolve(took);
      },
    };
    return p;
  };

  it("asks the route where its yes says what became of the text", async () => {
    const p = await answered({ status: 201, code: null, became: "queued" });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(p.sent).toEqual([{ method: "POST", path: "/v1/messages/send", body: { conversation_id: TALK, body: "On our way." }, key: kept(1), went: [["status"]] }]);
    expect([p.status(1), p.result(1)]).toEqual(["done", 201]);
    // Each route that is known to answer so, and where.
    expect(LOU_SAYS_HOW_IT_WENT).toEqual({
      "POST /v1/messages/send": [["status"]],
      "POST /v1/conversations": [
        ["message", "status"],
        ["scheduled_message", "status"],
      ],
    });
  });

  it("does not call done a text the route took and the carrier refused", async () => {
    const p = await answered({ status: 201, code: null, became: "failed", why: true });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: LOU_NOT_DONE, undo: false });
    // Kept as not taken, with a number that is no yes.
    expect([p.status(1), p.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.notDone]);
    expect(LOU_PRESS_STATUS.notDone).toBeGreaterThanOrEqual(400);
  });

  it("cannot tell about a text kept as not gone with no reason: the line broke, and the carrier may have it", async () => {
    for (const why of [false, undefined, null, "40300", 1]) {
      const p = await answered({ status: 201, code: null, became: "failed", ...(why === undefined ? {} : { why: why as boolean }) });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      // Not kept as a no either: nothing says the customer did not get it.
      expect([p.status(1), p.result(1)]).toEqual(["refused", null]);
    }
    // A text that left is done, with a reason beside it or none.
    for (const why of [true, false]) {
      const p = await answered({ status: 201, code: null, became: "queued", why });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    }
  });

  it("cannot tell where the route's yes holds no word there", async () => {
    const none: unknown[] = [null, undefined, 7, { status: "sent" }];
    for (const became of none) {
      const p = await answered({ status: 201, code: null, became: became as string, why: true });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      // Not kept as a yes.
      expect([p.status(1), p.result(1)]).toEqual(["refused", null]);
    }
  });

  it("reads a refusal and a server's error as for any other change", async () => {
    const no = await answered({ status: 409, code: "opted_out", became: "failed", why: true });
    await expect(louPressOne(kept(1), no.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "opted_out", undo: false });
    const fell = await answered({ status: 502, code: null, became: "queued" });
    await expect(louPressOne(kept(1), fell.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    expect([fell.status(1), fell.result(1)]).toEqual(["refused", 502]);
  });
});

describe("a press that adds items to a task's checklist", () => {
  const LINES = "POST /v1/tasks/:id/checklist";
  const VALVE = "AAAAAAAA-1111-8111-8111-000000000001";
  const PUMP = "aaaaaaaa-1111-8111-8111-000000000002";
  const TASK = id(1);
  const adding = (items: unknown[] = [{ id: VALVE, text: " Shut the valve " }, { id: PUMP, text: "Check the pump" }]): LouProposal =>
    ({ op: LINES, ids: { id: TASK }, body: { items }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false });
  const answered = async (took: LouTook) => {
    const p = await pressing([adding([{ id: VALVE.toLowerCase(), text: "Shut the valve" }, { id: PUMP, text: "Check the pump" }])], { role: "owner" });
    p.as = {
      ...p.as,
      send(request) {
        p.sent.push(request);
        return Promise.resolve(took);
      },
    };
    return p;
  };

  it("asks what stands in the list the route answers with: each item under its id, with its words, not ticked", () => {
    expect(LOU_SAYS_WHAT_STANDS[LINES]).toEqual({ at: ["checklist"], by: "id", adds: { of: "items", same: "text", not: "done" } });
    expect(louSentFor(adding(), kept(1))?.stands).toEqual({
      at: ["checklist"],
      by: "id",
      // As the database keeps an id, and as the route keeps words. Each of them not ticked.
      each: [
        { by: VALVE.toLowerCase(), holds: { text: "Shut the valve", done: false } },
        { by: PUMP, holds: { text: "Check the pump", done: false } },
      ],
    });
    // A request that does not say what it adds, or an item with no id or no words, is not sent at all.
    for (const items of [[], [{ id: PUMP }], [{ text: "Check the pump" }], [{ id: 5, text: "Check the pump" }], ["Check the pump"]]) {
      expect(louSentFor(adding(items), kept(1)), JSON.stringify(items)).toBeNull();
    }
    expect(louSentFor({ ...adding(), body: null }, kept(1))).toBeNull();
    expect(louSentFor({ ...adding(), body: { items: "Check the pump" } }, kept(1))).toBeNull();
  });

  it("is done only when every item it adds stands there as it was asked for", async () => {
    const all = await answered({ status: 200, code: null, did: 2 });
    await expect(louPressOne(kept(1), all.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(all.sent[0]).toMatchObject({ method: "POST", path: `/v1/tasks/${TASK}/checklist`, stands: { each: [{ by: VALVE.toLowerCase() }, { by: PUMP }] } });
    expect([all.status(1), all.result(1)]).toEqual(["done", 200]);
    // One of two stands: something was added, and it is not what the card said. Nobody is told done, or that nothing happened.
    const some = await answered({ status: 200, code: null, did: 1 });
    await expect(louPressOne(kept(1), some.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    expect([some.status(1), some.result(1)]).toEqual(["refused", null]);
    // None stands as asked: each was there already as something else, so nothing was added, and that is said.
    const none = await answered({ status: 200, code: null, did: 0 });
    await expect(louPressOne(kept(1), none.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: LOU_NONE_DONE, undo: false });
    expect([none.status(1), none.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.notDone]);
    // A yes that holds no list, or a number that cannot be, is not called either.
    for (const did of [undefined, null, 3, -1, 1.5, "2"]) {
      const p = await answered({ status: 200, code: null, did: did as number });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    }
    // A refusal is a refusal, whatever stands beside it.
    const full = await answered({ status: 409, code: "conflict", did: 2 });
    await expect(louPressOne(kept(1), full.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "conflict", undo: false });
  });
});

describe("a press for one item of a task's checklist", () => {
  const CHANGE = "PATCH /v1/tasks/:id/checklist/:lineId";
  const OFF = "DELETE /v1/tasks/:id/checklist/:lineId";
  const VALVE = "aaaaaaaa-1111-8111-8111-000000000001";
  const PUMP = "aaaaaaaa-1111-8111-8111-000000000002";
  const TASK = id(1);
  const item = (op: string, lineId: string, body: unknown = null): LouProposal => ({ op, ids: { id: TASK, lineId }, body, query: null, press: "crew_change", reaches: [], leftOut: [], more: false });
  const tick = (lineId = VALVE) => item(CHANGE, lineId, { done: true });
  const list = () => [
    { id: VALVE, text: "Shut the valve", done: false },
    { id: PUMP, text: "Check the pump", done: false },
  ];
  /** The task's list as it stands. */
  const held = (p: Awaited<ReturnType<typeof pressing>>) => p.tasks.get(TASK)?.checklist ?? [];
  /** A press of these, on a task that holds the list when their cards are made. */
  const withList = async (proposals: LouProposal[]) => {
    const p = await pressing(proposals, { role: "owner" });
    const task = p.tasks.get(TASK);
    if (task !== undefined) task.checklist = list();
    // The cards were made of a task with no list: make them again of this one, as the propose tool would have.
    const seen = await louSee(proposals, { reader: p.reader, showing, currency: "usd" });
    for (const [at, row] of p.rows.entries()) row.saw = seen[at]?.mark ?? "";
    p.asked.length = 0;
    return p;
  };
  const meanwhile = (p: Awaited<ReturnType<typeof pressing>>, after: number, colleague: () => void): LouPressing["send"] => {
    let gone = 0;
    return async (request) => {
      const took = await p.send(request);
      gone += 1;
      if (gone === after) colleague();
      return took;
    };
  };

  it("asks what stands in the list the route answers with: the item as the request sets it, or not there at all", () => {
    expect(LOU_SAYS_WHAT_STANDS[CHANGE]).toEqual({ at: ["checklist"], by: "id", sets: "lineId" });
    expect(LOU_SAYS_WHAT_STANDS[OFF]).toEqual({ at: ["checklist"], by: "id", gone: "lineId" });
    expect(Object.keys(LOU_SAYS_WHAT_STANDS)).toEqual(["POST /v1/tasks/:id/checklist", CHANGE, OFF]);
    expect(louSentFor(tick(), kept(1))).toMatchObject({ method: "PATCH", path: `/v1/tasks/${TASK}/checklist/${VALVE}`, stands: { at: ["checklist"], by: "id", each: [{ by: VALVE, holds: { done: true } }] } });
    // Words are kept without the spaces around them, as the route reads them.
    expect(louSentFor(item(CHANGE, VALVE, { text: " Shut both valves " }), kept(1))?.stands?.each).toEqual([{ by: VALVE, holds: { text: "Shut both valves" } }]);
    expect(louSentFor(item(OFF, VALVE), kept(1))).toMatchObject({ method: "DELETE", path: `/v1/tasks/${TASK}/checklist/${VALVE}`, body: null, stands: { each: [{ by: VALVE, holds: null }] } });
    // A change that sets nothing, or something that is neither words nor a yes or no, is not sent at all.
    for (const body of [null, {}, "done", { done: 1 }, { text: null }, { done: true, at: { to: 2 } }]) expect(louSentFor(item(CHANGE, VALVE, body), kept(1)), JSON.stringify(body)).toBeNull();
  });

  it("ticks, rewords and takes off the item, and says done when the list the route answers with holds it so", async () => {
    const p = await withList([tick()]);
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(held(p)).toEqual([{ id: VALVE, text: "Shut the valve", done: true }, list()[1]]);
    expect(p.problems).toEqual([]);
    const q = await withList([item(CHANGE, PUMP, { text: "Check the sump pump" })]);
    await expect(louPressOne(kept(1), q.as)).resolves.toMatchObject({ outcome: "done" });
    expect(held(q)[1]).toEqual({ id: PUMP, text: "Check the sump pump", done: false });
    const r = await withList([item(OFF, VALVE)]);
    await expect(louPressOne(kept(1), r.as)).resolves.toMatchObject({ outcome: "done" });
    expect(held(r)).toEqual([list()[1]]);
  });

  it("does not say done where the route says yes and the list does not hold it so", async () => {
    const answered = async (proposal: LouProposal, took: LouTook) => {
      const p = await withList([proposal]);
      p.as = {
        ...p.as,
        send(request) {
          p.sent.push(request);
          return Promise.resolve(took);
        },
      };
      return p;
    };
    for (const proposal of [tick(), item(OFF, VALVE)]) {
      const none = await answered(proposal, { status: 200, code: null, did: 0 });
      await expect(louPressOne(kept(1), none.as), proposal.op).resolves.toEqual({ id: kept(1), outcome: "refused", code: LOU_NONE_DONE, undo: false });
      expect([none.status(1), none.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.notDone]);
      // A yes that holds no list, or a number that cannot be, is not called either.
      for (const did of [undefined, null, 2, -1, "1"]) {
        const p = await answered(proposal, { status: 200, code: null, did: did as number });
        await expect(louPressOne(kept(1), p.as), String(did)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      }
      const gone = await answered(proposal, { status: 404, code: "not_found", did: null });
      await expect(louPressOne(kept(1), gone.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "not_found", undo: false });
    }
  });

  it("sends nothing for an item that is no longer what its card showed", async () => {
    const since: [string, (items: { id: string; text: string; done: boolean }[]) => void][] = [
      ["ticked by somebody else", (items) => void (items[0] = { ...list()[0], done: true } as (typeof items)[number])],
      ["reworded", (items) => void (items[0] = { id: VALVE, text: "Shut the gas valve", done: false })],
      ["taken off", (items) => void items.shift()],
      ["taken off and added again under another id", (items) => void items.splice(0, 1, { id: id(99), text: "Shut the valve", done: false })],
    ];
    for (const proposal of [tick(), item(CHANGE, VALVE, { text: "Shut both valves" }), item(OFF, VALVE)]) {
      for (const [what, theirs] of since) {
        const p = await withList([proposal]);
        theirs(held(p));
        const after = structuredClone(held(p));
        await expect(louPressOne(kept(1), p.as), `${proposal.op} ${what}`).resolves.toMatchObject({ outcome: "changed" });
        expect(p.sent, what).toEqual([]);
        expect(held(p), what).toEqual(after);
      }
      // Another item changing is not this one's business.
      const p = await withList([proposal]);
      held(p)[1] = { id: PUMP, text: "Rinse", done: true };
      await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "done" });
    }
  });

  it("runs a set over several items of one task, each read again at its turn", async () => {
    const p = await withList([tick(VALVE), tick(PUMP), item(CHANGE, PUMP, { text: "Prime the pump" })]);
    const pressed = await louPressSet(SET, [kept(1), kept(2), kept(3)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done", "done"]);
    expect(held(p)).toEqual([
      { id: VALVE, text: "Shut the valve", done: true },
      { id: PUMP, text: "Prime the pump", done: true },
    ]);
  });

  it("stops at an item a colleague changed while the changes before it ran, though the set itself changed that task", async () => {
    const theirs: [string, (items: { id: string; text: string; done: boolean }[]) => void][] = [
      ["reworded", (items) => void (items[1] = { id: PUMP, text: "Check the sump pump", done: false })],
      ["ticked", (items) => void (items[1] = { id: PUMP, text: "Check the pump", done: true })],
      ["taken off", (items) => void items.pop()],
    ];
    for (const second of [tick(PUMP), item(CHANGE, PUMP, { text: "Prime the pump" }), item(OFF, PUMP)]) {
      for (const [what, colleague] of theirs) {
        const p = await withList([tick(VALVE), second]);
        const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, send: meanwhile(p, 1, () => colleague(held(p))) });
        expect(pressed.results.map((one) => one.outcome), `${second.op} ${what}`).toEqual(["done", "changed"]);
        expect(p.sent, what).toHaveLength(1);
        expect([p.status(2), p.result(2)], what).toEqual(["refused", LOU_PRESS_STATUS.changed]);
      }
    }
  });

  it("runs a second change of the same item only while it holds what the first one put there", async () => {
    const twice = () => [item(CHANGE, VALVE, { text: "Shut both valves" }), tick(VALVE)];
    const p = await withList(twice());
    const pressed = await louPressSet(SET, [kept(1), kept(2)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done"]);
    expect(held(p)[0]).toEqual({ id: VALVE, text: "Shut both valves", done: true });
    // A colleague words it again in between: the tick would be of another item than the card showed.
    const q = await withList(twice());
    const stopped = await louPressSet(SET, [kept(1), kept(2)], { ...q.as, send: meanwhile(q, 1, () => void (held(q)[0] = { id: VALVE, text: "Shut the gas valve", done: false })) });
    expect(stopped.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(held(q)[0]).toEqual({ id: VALVE, text: "Shut the gas valve", done: false });
    // Taken off by the set itself, it is not there to tick.
    const r = await withList([item(OFF, VALVE), tick(VALVE)]);
    const off = await louPressSet(SET, [kept(1), kept(2)], r.as);
    expect(off.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(r.sent).toHaveLength(1);
  });
});

describe("a press for several conversations to go to the Trash", () => {
  const several = (ids: string[] = [TALK, TALK_TOO]): LouProposal => {
    const operation = louProposable("owner").find((one) => one.op === "POST /v1/conversations/delete");
    const check = operation === undefined ? { ok: false as const } : louCheckRequest(operation, { ids }, null);
    if (!check.ok) throw new Error("deleting several conversations is no longer Lou's to propose");
    return { op: "POST /v1/conversations/delete", ids: {}, body: check.body, query: check.query, press: check.press, reaches: check.reaches, leftOut: [], more: false };
  };
  const answered = async (took: LouTook, proposal = several()) => {
    const p = await pressing([proposal], { role: "owner" });
    p.as = {
      ...p.as,
      send(request) {
        p.sent.push(request);
        return Promise.resolve(took);
      },
    };
    return p;
  };

  it("asks the route how many it deleted, and is done when that is every one it was asked for", async () => {
    const p = await answered({ status: 200, code: null, did: 2 });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(p.sent).toEqual([{ method: "POST", path: "/v1/conversations/delete", body: { ids: [TALK, TALK_TOO] }, key: kept(1), went: null, many: { at: ["deleted"], asked: 2 } }]);
    expect([p.status(1), p.result(1)]).toEqual(["done", 200]);
    // Each route that is known to do fewer than it is asked for, where it says how many, and what it was asked for.
    expect(LOU_SAYS_HOW_MANY).toEqual({ "POST /v1/conversations/delete": { at: ["deleted"], of: "ids" } });
  });

  it("does not call done what deleted fewer than it was asked for, and says nothing changed only where none was", async () => {
    // One of two went. Something changed, and it is not what the card said: nobody is told that it is done or that nothing happened.
    const some = await answered({ status: 200, code: null, did: 1 });
    await expect(louPressOne(kept(1), some.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
    expect([some.status(1), some.result(1)]).toEqual(["refused", null]);
    // None went: nothing changed, and that is said, in no words about a text.
    const none = await answered({ status: 200, code: null, did: 0 });
    await expect(louPressOne(kept(1), none.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: LOU_NONE_DONE, undo: false });
    expect(LOU_NONE_DONE).not.toBe(LOU_NOT_DONE);
    expect([none.status(1), none.result(1)]).toEqual(["refused", LOU_PRESS_STATUS.notDone]);
  });

  it("does not call done a yes that does not say how many, or says a number that cannot be", async () => {
    for (const did of [undefined, null, 3, -1, 1.5, Number.NaN, "2"]) {
      const p = await answered({ status: 200, code: null, did: did as number });
      await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
      expect([p.status(1), p.result(1)]).toEqual(["refused", null]);
    }
  });

  it("reads a refusal and a server's error as for any other change, whatever number stands beside it", async () => {
    const no = await answered({ status: 403, code: "forbidden", did: 2 });
    await expect(louPressOne(kept(1), no.as)).resolves.toEqual({ id: kept(1), outcome: "refused", code: "forbidden", undo: false });
    const fell = await answered({ status: 502, code: null, did: 2 });
    await expect(louPressOne(kept(1), fell.as)).resolves.toEqual({ id: kept(1), outcome: "failed", code: null, undo: false });
  });

  it("counts what is asked for off the request, each conversation once, and sends nothing that asks for none", () => {
    const twice = { ...several(), body: { ids: [TALK, TALK_TOO, TALK] } };
    expect(louSentFor(twice, kept(1))?.many).toEqual({ at: ["deleted"], asked: 2 });
    expect(louSentFor(several([TALK]), kept(1))?.many).toEqual({ at: ["deleted"], asked: 1 });
    for (const body of [null, {}, { ids: [] }, { ids: TALK }, { other: [TALK] }]) expect(louSentFor({ ...several(), body }, kept(1))).toBeNull();
    // A route whose yes is the whole answer is asked for no number.
    expect(louSentFor(change(1, { title: "Fix the sink" }), kept(1))).not.toHaveProperty("many");
  });
});

describe("a press for what is only ever done to somebody else", () => {
  const off = (row: string, query: Record<string, unknown> = {}): LouProposal => ({ op: "DELETE /v1/members/:id", ids: { id: row }, body: null, query, press: "careful", reaches: [], leftOut: [], more: false });

  it("takes a colleague off the team, and sends who gets their open work", async () => {
    const p = await pressing([off(SAMS_ROW, { reassign_to: PAT })], { role: "owner" });
    await expect(louPressOne(kept(1), p.as)).resolves.toEqual({ id: kept(1), outcome: "done", code: null, undo: false });
    expect(p.sent).toEqual([{ method: "DELETE", path: `/v1/members/${SAMS_ROW}?reassign_to=${PAT}`, body: null, key: kept(1), went: null }]);
    // Whose row it is was read before anything was sent.
    expect(p.asked.some((query) => query.text.includes(" as lou_whose,") && query.values[0] === SAMS_ROW)).toBe(true);
    // Nobody named is nothing in the query string.
    const nobody = await pressing([off(SAMS_ROW)], { role: "owner" });
    await expect(louPressOne(kept(1), nobody.as)).resolves.toMatchObject({ outcome: "done" });
    expect(nobody.sent.map((one) => one.path)).toEqual([`/v1/members/${SAMS_ROW}`]);
  });

  it("never runs it on the row of the person who presses, whatever was kept", async () => {
    const p = await pressing([off(OWN_ROW)], { role: "owner" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "changed" });
    expect(p.sent).toEqual([]);
    // The same kept row pressed by a colleague whose row it is not would go: it is the person, not the row, that stops it.
    const other = await pressing([off(OWN_ROW)], { role: "owner" });
    other.as = { ...other.as, userId: PERSON.replace("901", "902") };
    other.rows[0] = { ...other.rows[0], id: kept(1), status: "waiting", user_id: other.as.userId };
    await expect(louPressOne(kept(1), other.as)).resolves.toMatchObject({ outcome: "done" });
    expect(other.sent.map((one) => one.path)).toEqual([`/v1/members/${OWN_ROW}`]);
  });

  it("gives nobody their own work as they leave, and stops at a row it cannot read", async () => {
    const same = await pressing([off(SAMS_ROW, { reassign_to: SAM })], { role: "owner" });
    await expect(louPressOne(kept(1), same.as)).resolves.toMatchObject({ outcome: "changed" });
    const gone = await pressing([off(id(89))], { role: "owner" });
    await expect(louPressOne(kept(1), gone.as)).resolves.toMatchObject({ outcome: "changed" });
    expect([same.sent, gone.sent]).toEqual([[], []]);
  });

  it("never runs it on somebody who has left already, or on the owner, whatever was kept", async () => {
    for (const row of [LEFT_ROW, OWNERS_ROW]) {
      const p = await pressing([off(row)], { role: "owner" });
      await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "changed" });
      expect(p.sent).toEqual([]);
    }
    // In a set too: nothing of it runs.
    const set = await pressing([off(SAMS_ROW), off(LEFT_ROW)], { role: "owner" });
    await expect(louPressOne(kept(2), set.as)).resolves.toMatchObject({ outcome: "changed" });
    expect(set.sent).toEqual([]);
  });

  it("is not for somebody who may not manage the team", async () => {
    const p = await pressing([off(SAMS_ROW)], { role: "member" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "not_allowed" });
    expect(p.sent).toEqual([]);
  });
});

describe("a press for time off", () => {
  const days = { assignee_id: SAM, from: "2027-03-12", to: "2027-03-14" };
  const add = (more: Record<string, unknown> = {}): LouProposal => ({
    op: "POST /v1/planner/time-off", ids: {}, body: { ...days, day: "2027-03-12", days: 7, undo: false, ...more }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false,
  });
  const gone = (more: Record<string, unknown> = {}): LouProposal => ({
    op: "DELETE /v1/planner/time-off/:id", ids: { id: SAMS_DAYS }, body: null, query: { day: "2027-03-10", days: 7, undo: "false", ...more }, press: "crew_change", reaches: [], leftOut: [], more: false,
  });

  it("adds the days with what the server wrote beside them, so that the crew is told as for a person's own change", async () => {
    const p = await pressing([add()], { role: "owner" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "done", code: null });
    expect(p.sent).toEqual([{ method: "POST", path: "/v1/planner/time-off", body: { ...days, day: "2027-03-12", days: 7, undo: false }, key: kept(1), went: null }]);
  });

  it("removes the days, with the week and no Undo in the query string", async () => {
    const p = await pressing([gone()], { role: "owner" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "done", code: null });
    expect(p.sent).toEqual([{ method: "DELETE", path: `/v1/planner/time-off/${SAMS_DAYS}?day=2027-03-10&days=7&undo=false`, body: null, key: kept(1), went: null }]);
  });

  it.each([
    ["the app's own Undo on adding, which would tell nobody", add({ undo: true })],
    ["the app's own Undo on removing", gone({ undo: "true" })],
    ["another week", add({ day: "2027-04-01" })],
    ["one task's week", gone({ task: id(1) })],
    ["more days", gone({ days: 14 })],
  ])("sends nothing for a kept request that asks for %s", async (_what, proposal) => {
    const p = await pressing([proposal], { role: "owner" });
    const pressed = await louPressOne(kept(1), p.as);
    expect(pressed.outcome).not.toBe("done");
    expect(p.sent).toEqual([]);
  });

  it("goes in a set with other changes of the crew's own, each in its turn", async () => {
    const p = await pressing([add(), change(1, { title: "Fix the sink" })], { role: "owner" });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done"]);
    expect(p.sent.map((one) => `${one.method} ${one.path}`)).toEqual(["POST /v1/planner/time-off", `PATCH /v1/tasks/${id(1)}`]);
  });
});

describe("a press for who is on call", () => {
  const shift = { user_id: SAM, starts_at: "2027-03-12T22:00:00Z", ends_at: "2027-03-15T12:00:00Z" };
  const put = (more: Record<string, unknown> = {}): LouProposal => ({ op: "POST /v1/on-call", ids: {}, body: { ...shift, ...more }, query: null, press: "careful", reaches: [], leftOut: [], more: false });
  const off = (): LouProposal => ({ op: "DELETE /v1/on-call/:id", ids: { id: SAMS_SHIFT }, body: null, query: null, press: "careful", reaches: [], leftOut: [], more: false });
  const at = (p: Awaited<ReturnType<typeof pressing>>, now: string): LouPressing => ({ ...p.as, showing: { ...showing, now: new Date(now) } });

  it("puts somebody on call with exactly who and when the card said", async () => {
    const p = await pressing([put()], { role: "owner" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "done", code: null });
    expect(p.sent).toEqual([{ method: "POST", path: "/v1/on-call", body: shift, key: kept(1), went: null }]);
  });

  it("takes a shift away by its id, and says so only on the route's yes", async () => {
    const p = await pressing([off()], { role: "admin" });
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ id: kept(1), outcome: "done", code: null });
    expect(p.sent).toEqual([{ method: "DELETE", path: `/v1/on-call/${SAMS_SHIFT}`, body: null, key: kept(1), went: null }]);
    // Somebody else took it away first: the route says it is gone, and nothing is called done.
    const late = await pressing([off()], { role: "owner" });
    late.answers.set(`/v1/on-call/${SAMS_SHIFT}`, { status: 404, code: "not_found" });
    const pressed = await louPressOne(kept(1), late.as);
    expect(pressed.outcome).not.toBe("done");
  });

  it.each([
    ["a shift for one number only", put({ phone_number_id: null })],
    ["a shift for one number, named", put({ phone_number_id: id(70) })],
    ["a shift that ends before it starts", put({ starts_at: "2027-03-15T12:00:00Z", ends_at: "2027-03-12T22:00:00Z" })],
  ])("sends nothing for a kept request that asks for %s", async (_what, proposal) => {
    const p = await pressing([proposal], { role: "owner" });
    const pressed = await louPressOne(kept(1), p.as);
    expect(pressed.outcome).not.toBe("done");
    expect(p.sent).toEqual([]);
  });

  it.each([
    ["on call over all of that time by now", true],
    ["somebody of whom that cannot be read", null],
  ])("does not put somebody on call who is %s, though their card was true when it was made", async (_what, held) => {
    const p = await pressing([put()], { role: "owner" });
    // A colleague put them down in the app while the card waited, or the same was asked of Lou twice and the other card was pressed first.
    p.rota.held = held;
    const pressed = await louPressOne(kept(1), p.as);
    expect(pressed.outcome).not.toBe("done");
    expect(p.sent).toEqual([]);
    // It asked with the request's own person and times, as the person pressing.
    expect(p.asked.filter((query) => query.text.includes(" as lou_holds")).map((query) => query.values)).toEqual([[SAM, shift.starts_at, shift.ends_at]]);
  });

  it.each([
    ["has one beside it that reads the same by now", true],
    ["may have one beside it, for all the answer says", null],
  ])("does not take a shift away that %s", async (_what, twin) => {
    const p = await pressing([off()], { role: "owner" });
    p.rota.twin = twin;
    const pressed = await louPressOne(kept(1), p.as);
    expect(pressed.outcome).not.toBe("done");
    expect(p.sent).toEqual([]);
    expect(p.asked.filter((query) => query.text.includes(' as "lou_written_twice" from ')).map((query) => query.values)).toEqual([[SAMS_SHIFT]]);
  });

  it("is an owner's or an admin's press, whoever the card was kept for", async () => {
    for (const role of ["member", "read_only", "bookkeeper"] as const) {
      for (const proposal of [put(), off()]) {
        const p = await pressing([proposal], { role });
        const pressed = await louPressOne(kept(1), p.as);
        expect(pressed.outcome, `${role} ${proposal.op}`).not.toBe("done");
        expect(p.sent, `${role} ${proposal.op}`).toEqual([]);
      }
    }
  });

  it("is not pressed once the shift is over, though its card was true when it was made", async () => {
    const p = await pressing([put()], { role: "owner" });
    // A card can wait. While the shift is still to come, or running, the press goes through.
    const running = await pressing([put()], { role: "owner" });
    await expect(louPressOne(kept(1), at(running, "2027-03-15T11:59:00Z"))).resolves.toMatchObject({ outcome: "done" });
    // Once it has ended, nothing is sent.
    for (const now of ["2027-03-15T12:00:00Z", "2027-03-20T09:00:00Z"]) {
      const pressed = await louPressOne(kept(1), at(p, now));
      expect(pressed.outcome, now).not.toBe("done");
    }
    expect(p.sent).toEqual([]);
  });

  it("does not add days off that are over by the time their card is pressed", async () => {
    const days: LouProposal = {
      op: "POST /v1/planner/time-off", ids: {}, body: { assignee_id: SAM, from: "2027-03-12", to: "2027-03-14", day: "2027-03-12", days: 7, undo: false }, query: null, press: "crew_change", reaches: [], leftOut: [], more: false,
    };
    const onTheLastDay = await pressing([days], { role: "owner" });
    await expect(louPressOne(kept(1), at(onTheLastDay, "2027-03-14T20:00:00Z"))).resolves.toMatchObject({ outcome: "done" });
    const after = await pressing([days], { role: "owner" });
    // The day is the workspace's: at four in the morning in Greenwich it is still the fourteenth in Toronto.
    await expect(louPressOne(kept(1), at(after, "2027-03-15T03:30:00Z"))).resolves.toMatchObject({ outcome: "done" });
    const over = await pressing([days], { role: "owner" });
    const pressed = await louPressOne(kept(1), at(over, "2027-03-15T05:30:00Z"));
    expect(pressed.outcome).not.toBe("done");
    expect(over.sent).toEqual([]);
  });
});

describe("how a kept proposal stands", () => {
  it("calls a refusal only what the app itself said no to, and cannot tell of anything else that was not a yes", async () => {
    expect(louKeptEnd("refused", 409)).toBe("refused");
    expect(louKeptEnd("refused", LOU_PRESS_STATUS.notRun)).toBe("refused");
    expect(louKeptEnd("refused", LOU_PRESS_STATUS.notDone)).toBe("refused");
    for (const answered of [null, undefined, 500, 502, 302, 200, 99, 600, 409.5, "409"]) expect(louKeptEnd("refused", answered)).toBe("unknown");
    expect(louKeptEnd("done", 200)).toBe("done");
    expect(louKeptEnd("done", 201)).toBe("done");
    for (const answered of [null, 409, 500]) expect(louKeptEnd("done", answered)).toBe("unknown");
    // Handed over for a press that never said how it ended.
    expect(louKeptEnd("pressed", null)).toBe("unknown");
    expect(louKeptEnd("pressed", 200)).toBe("unknown");
    expect([louKeptEnd("waiting", null), louKeptEnd("dismissed", null), louKeptEnd("undone", 200)]).toEqual(["waiting", "dismissed", "undone"]);
    expect([louKeptEnd("gone", 200), louKeptEnd(null, 200), louKeptEnd(7, 200)]).toEqual([null, null, null]);
    // What the database keeps for each way a press ends reads back as that way.
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { title: "Check the pump today" }), change(2, { priority: "high" })]);
    p.answers.set(`/v1/tasks/${id(2)}`, { status: 502, code: null });
    await louPressSet(SET, [kept(1), kept(2), kept(3)], p.as);
    expect([1, 2, 3].map((n) => louKeptEnd(p.status(n), p.result(n)))).toEqual(["done", "unknown", "refused"]);
  });
});

describe("one press for a set", () => {
  const four = () => [change(1, { title: "Fix the sink" }), change(2, { title: "Check the pump today" }), change(1, { priority: "high" }), change(2, { assigned_user_id: SAM })];
  const all = [kept(1), kept(2), kept(3), kept(4)];

  it("runs the changes in the order Lou proposed them, whatever order they are handed over or named in", async () => {
    const p = await pressing(four());
    const pressed = await louPressSet(SET, [kept(3), kept(1), kept(4), kept(2)], p.as);
    expect(pressed.outcome).toBe("done");
    expect(pressed.waiting).toEqual([]);
    expect(pressed.results).toEqual(all.map((one) => ({ id: one, outcome: "done", code: null, undo: true })));
    expect(p.sent.map((one) => [one.path, one.body, one.key])).toEqual([
      [`/v1/tasks/${id(1)}`, { title: "Fix the sink" }, kept(1)],
      [`/v1/tasks/${id(2)}`, { title: "Check the pump today" }, kept(2)],
      [`/v1/tasks/${id(1)}`, { priority: "high" }, kept(3)],
      [`/v1/tasks/${id(2)}`, { assigned_user_id: SAM }, kept(4)],
    ]);
    expect(p.calls[0]).toEqual({ name: "api_lou_press_set", args: { p_set_id: SET, p_company_id: COMPANY, p_user_id: PERSON, p_ids: [kept(3), kept(1), kept(4), kept(2)] } });
    expect(all.map((_one, at) => p.status(at + 1))).toEqual(["done", "done", "done", "done"]);
  });

  it("reads every card of the set before its first change, so a set does not stop on its own changes", async () => {
    // The first renames the task the third is about: read only at its turn, the third would no longer be as its card said.
    const p = await pressing(four());
    const order: string[] = [];
    const { reader, send } = noting(p, order);
    const pressed = await louPressSet(SET, all, { ...p.as, reader, send });
    expect(pressed.outcome).toBe("done");
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done", "done", "done"]);
    const first = order.indexOf("send");
    expect(order.slice(0, first).length).toBeGreaterThanOrEqual(2);
    expect(order.slice(0, first).every((one) => one === "read")).toBe(true);
  });

  it("reads each change after the first once more just before its turn, and the first not again", async () => {
    const p = await pressing(four());
    const order: string[] = [];
    const { reader, send } = noting(p, order);
    await louPressSet(SET, all, { ...p.as, reader, send });
    const sends = order.flatMap((one, at) => (one === "send" ? [at] : []));
    expect(sends).toHaveLength(4);
    // Nothing is read between the read of them all and the first change. Before each later change something is.
    const before = (n: number) => order.slice((sends[n - 1] ?? -1) + 1, sends[n]).filter((one) => one === "read").length;
    expect([before(1), before(2), before(3)].every((reads) => reads >= 1)).toBe(true);
    const alone = await pressing([change(1, { title: "Fix the sink" })]);
    const single: string[] = [];
    await louPressSet(SET, [kept(1)], { ...alone.as, ...noting(alone, single) });
    const only = single.indexOf("send");
    // One change alone is read once before it runs: every read before its send belongs to that one read of the card.
    const whole = await pressing([change(1, { title: "Fix the sink" })]);
    const justRead: string[] = [];
    await louSee([change(1, { title: "Fix the sink" })], { reader: noting(whole, justRead).reader, showing, currency: "usd" });
    expect(single.slice(0, only)).toHaveLength(justRead.length);
  });

  /** The same way to send, with something a colleague does once the change at `after` has gone through. */
  const meanwhile = (p: Awaited<ReturnType<typeof pressing>>, after: number, colleague: () => void): LouPressing["send"] => {
    let gone = 0;
    return async (request) => {
      const took = await p.send(request);
      gone += 1;
      if (gone === after) colleague();
      return took;
    };
  };
  const task = (p: Awaited<ReturnType<typeof pressing>>, n: number): Task => {
    const one = p.tasks.get(id(n));
    if (one === undefined) throw new Error("no such task");
    return one;
  };

  it("stops at a change whose record a colleague changed while the ones before it ran, and writes nothing over theirs", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { title: "Check the pump today" }), change(2, { priority: "high" })]);
    const send = meanwhile(p, 1, () => {
      task(p, 2).title = "Check the pump with Pat";
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2), kept(3)], { ...p.as, send });
    expect(pressed.outcome).toBe("stopped");
    expect(pressed.results).toEqual([
      { id: kept(1), outcome: "done", code: null, undo: true },
      { id: kept(2), outcome: "changed", code: null, undo: false },
      { id: kept(3), outcome: "not_run", code: null, undo: false },
    ]);
    // Only the first was sent, and the colleague's words stand.
    expect(p.sent.map((request) => request.path)).toEqual([`/v1/tasks/${id(1)}`]);
    expect(task(p, 2)).toMatchObject({ title: "Check the pump with Pat", priority: "normal" });
    // Kept as not done, with nothing to put back.
    expect([p.status(2), p.result(2)]).toEqual(["refused", LOU_PRESS_STATUS.changed]);
    expect([p.status(3), p.result(3)]).toEqual(["refused", LOU_PRESS_STATUS.notRun]);
    await expect(louUndo(kept(2), p.as)).resolves.toMatchObject({ outcome: "gone" });
    expect(task(p, 2).title).toBe("Check the pump with Pat");
  });

  it("stops where a colleague changed the very field a later change sets, on a record an earlier change of the set also changed", async () => {
    // The first gives the task a new name, which the second's card shows too. A colleague then sets its priority, which the second sets.
    const p = await pressing([change(1, { title: "Fix the sink" }), change(1, { priority: "high" })]);
    const send = meanwhile(p, 1, () => {
      task(p, 1).priority = "urgent";
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, send });
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(p, 1)).toMatchObject({ title: "Fix the sink", priority: "urgent" });
    expect(p.sent).toHaveLength(1);
  });

  it("runs a later change of a field that an earlier change of the same set set, and only while it holds what that one put there", async () => {
    const twice = () => [change(1, { priority: "high" }), change(1, { priority: "urgent" })];
    const p = await pressing(twice());
    const pressed = await louPressSet(SET, [kept(1), kept(2)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done"]);
    expect(task(p, 1).priority).toBe("urgent");
    // A colleague sets it to something neither the card nor the set put there.
    const q = await pressing(twice());
    const send = meanwhile(q, 1, () => {
      task(q, 1).priority = "low";
    });
    const stopped = await louPressSet(SET, [kept(1), kept(2)], { ...q.as, send });
    expect(stopped.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(q, 1).priority).toBe("low");
    // Set back to exactly what the card said it was, the record is as the person was shown it, and the change runs.
    const r = await pressing(twice());
    const back = meanwhile(r, 1, () => {
      task(r, 1).priority = "normal";
    });
    const ran = await louPressSet(SET, [kept(1), kept(2)], { ...r.as, send: back });
    expect(ran.results.map((one) => one.outcome)).toEqual(["done", "done"]);
  });

  it("gives somebody of the crew under either name and still knows what the set itself put there", async () => {
    // Who has a task is read as everybody on it, whichever of the two names a change sets.
    const p = await pressing([change(1, { assigned_user_id: SAM }), change(1, { assignee_ids: [SAM, PAT] })]);
    const pressed = await louPressSet(SET, [kept(1), kept(2)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done"]);
    expect(task(p, 1).crew).toEqual([SAM, PAT]);
    const q = await pressing([change(1, { assigned_user_id: SAM }), change(1, { assignee_ids: [SAM, PAT] })]);
    const send = meanwhile(q, 1, () => {
      task(q, 1).crew = [PAT];
    });
    const stopped = await louPressSet(SET, [kept(1), kept(2)], { ...q.as, send });
    expect(stopped.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(q, 1).crew).toEqual([PAT]);
  });

  it("runs a change whose card took its words from a record that an earlier change of the set changed, though it names that record nowhere", async () => {
    // A conversation is called by its customer. The set renames the customer and then writes a note in their conversation.
    const offered = (op: string, ids: Record<string, string>, body: unknown): LouProposal => {
      const operation = louProposable("member").find((one) => one.op === op);
      const check = operation === undefined ? { ok: false as const } : louCheckRequest(operation, body, null);
      if (!check.ok) throw new Error(`${op} is no longer Lou's to propose`);
      return { op, ids, body: check.body, query: check.query, press: check.press, reaches: check.reaches, leftOut: [], more: false };
    };
    const note = () => offered("POST /v1/conversations/:id/notes", { id: TALK }, { body: "Call back after five" });
    const both = () => [offered("PATCH /v1/contacts/:id", { id: AVERY }, { name: "Avery Stone-Lee" }), note()];
    expect(both().map((one) => [one.press, one.reaches])).toEqual([
      ["crew_change", []],
      ["crew_change", []],
    ]);
    const p = await pressing(both());
    const pressed = await louPressSet(SET, [kept(1), kept(2)], p.as);
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "done"]);
    expect(p.sent.map((request) => request.path)).toEqual([`/v1/contacts/${AVERY}`, `/v1/conversations/${TALK}/notes`]);
    // Where somebody else named the customer anew instead, the set touched nothing the note's card was read from, and it stops.
    const q = await pressing([change(1, { title: "Fix the sink" }), note()]);
    const send = meanwhile(q, 1, () => {
      q.avery.name = "Avery Stone-Lee";
    });
    const stopped = await louPressSet(SET, [kept(1), kept(2)], { ...q.as, send });
    expect(stopped.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
  });

  it("does not take a change of another record by the set for leave to run over a colleague's", async () => {
    // The first changes task 1. Nothing of the set has touched task 2, so a mark that moved there is somebody else's doing.
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { priority: "high" })]);
    const send = meanwhile(p, 1, () => {
      task(p, 2).title = "Check the pump with Pat";
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, send });
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(p, 2).priority).toBe("normal");
  });

  it("stops at a change whose record is gone by its turn", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { priority: "high" })]);
    const send = meanwhile(p, 1, () => {
      p.tasks.delete(id(2));
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, send });
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(p.sent).toHaveLength(1);
  });

  it("stops at a change whose card could no longer be made at its turn, though nothing it read has changed", async () => {
    // Somebody new in the crew reads exactly like Sam. Every row the card was made from is as it was, and the card could no longer say who is meant.
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { assigned_user_id: SAM })]);
    const send = meanwhile(p, 1, () => {
      p.people.push({ lou_id: id(5), lou_part: null, name: "Sam Sample", role: "member", gone: false });
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, send });
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(p, 2).crew).toEqual([PAT]);
  });

  it("stops at a change whose own fields can no longer be read at its turn", async () => {
    // The first names the task anew, so the second's mark has moved by the set's own doing. What the second sets is then not read back.
    const p = await pressing([change(1, { title: "Fix the sink" }), change(1, { assigned_user_id: SAM })]);
    let blind = false;
    const reader: LouReader = {
      async read(query) {
        const rows = await p.reader.read(query);
        return blind ? rows.map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => !name.startsWith("was_")))) : rows;
      },
    };
    const send = meanwhile(p, 1, () => {
      blind = true;
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2)], { ...p.as, reader, send });
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "changed"]);
    expect(task(p, 1).crew).toEqual([]);
  });

  it("runs nothing it could not read again at its turn, and does not call it changed", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" }), change(2, { priority: "high" }), change(2, { assigned_user_id: SAM })]);
    let down = false;
    const reader: LouReader = { read: (query) => (down ? Promise.reject(new Error("down")) : p.reader.read(query)) };
    const send = meanwhile(p, 1, () => {
      down = true;
    });
    const pressed = await louPressSet(SET, [kept(1), kept(2), kept(3)], { ...p.as, reader, send });
    expect(pressed.outcome).toBe("stopped");
    expect(pressed.results.map((one) => one.outcome)).toEqual(["done", "failed", "not_run"]);
    expect(p.sent).toHaveLength(1);
    expect(task(p, 2)).toMatchObject({ priority: "normal", crew: [PAT] });
    expect([p.status(2), p.result(2)]).toEqual(["refused", LOU_PRESS_STATUS.changed]);
    expect(p.problems).toContain("read Error");
  });

  it("stops at the first change the app does not take, and leaves the rest unrun", async () => {
    const p = await pressing(four());
    p.answers.set(`/v1/tasks/${id(2)}`, { status: 409, code: "conflict" });
    const pressed = await louPressSet(SET, all, p.as);
    expect(pressed.outcome).toBe("stopped");
    expect(pressed.results).toEqual([
      { id: kept(1), outcome: "done", code: null, undo: true },
      { id: kept(2), outcome: "refused", code: "conflict", undo: false },
      { id: kept(3), outcome: "not_run", code: null, undo: false },
      { id: kept(4), outcome: "not_run", code: null, undo: false },
    ]);
    expect(p.sent.map((one) => one.key)).toEqual([kept(1), kept(2)]);
    expect([1, 2, 3, 4].map((n) => [p.status(n), p.result(n)])).toEqual([
      ["done", 200],
      ["refused", 409],
      ["refused", LOU_PRESS_STATUS.notRun],
      ["refused", LOU_PRESS_STATUS.notRun],
    ]);
    expect(p.tasks.get(id(1))?.priority).toBe("normal");
  });

  it("stops at a change it could not tell was done, and leaves the rest unrun", async () => {
    const p = await pressing(four());
    p.answers.set(`/v1/tasks/${id(1)}`, new Error("fell over"));
    const pressed = await louPressSet(SET, all, p.as);
    expect(pressed.outcome).toBe("stopped");
    expect(pressed.results.map((one) => one.outcome)).toEqual(["failed", "not_run", "not_run", "not_run"]);
    expect(p.sent).toHaveLength(1);
    // A server's error is no refusal either: the change may have been made.
    const fell = await pressing(four());
    fell.answers.set(`/v1/tasks/${id(2)}`, { status: 503, code: "conflict" });
    const second = await louPressSet(SET, all, fell.as);
    expect(second.outcome).toBe("stopped");
    expect(second.results).toEqual([
      { id: kept(1), outcome: "done", code: null, undo: true },
      { id: kept(2), outcome: "failed", code: null, undo: false },
      { id: kept(3), outcome: "not_run", code: null, undo: false },
      { id: kept(4), outcome: "not_run", code: null, undo: false },
    ]);
    expect([fell.status(2), fell.result(2)]).toEqual(["refused", 503]);
  });

  it("takes the set and the proposals named in capitals", async () => {
    const p = await pressing(four());
    const pressed = await louPressSet(
      SET.toUpperCase(),
      all.map((one) => one.toUpperCase()),
      p.as,
    );
    expect(pressed.outcome).toBe("done");
    expect(pressed.results.map((one) => one.id)).toEqual(all);
    const handed = p.calls.find((call) => call.name === "api_lou_press_set")?.args;
    expect([handed?.p_set_id, handed?.p_ids]).toEqual([SET, all]);
  });

  it("runs none of a set where one of its cards is no longer so, is not the person's, or cannot be read", async () => {
    const spoil: [string, (p: Awaited<ReturnType<typeof pressing>>) => void, number][] = [
      ["changed", (p) => void (p.tasks.get(id(2))!.title = "Check the pump now"), LOU_PRESS_STATUS.changed],
      ["changed", (p) => void ((p.rows[3]).saw = "0".repeat(64)), LOU_PRESS_STATUS.changed],
      ["changed", (p) => void ((p.rows[2]).ids = { id: "no" }), LOU_PRESS_STATUS.changed],
      ["changed", (p) => void ((p.rows[1]).reaches = ["visit_time"]), LOU_PRESS_STATUS.changed],
      ["not_allowed", (p) => void ((p.rows[3]).op = "POST /v1/company/delete"), LOU_PRESS_STATUS.notAllowed],
    ];
    for (const [outcome, edit, status] of spoil) {
      const p = await pressing(four());
      // The fake hands over by what the row holds, so a row is spoiled after it is handed over.
      const press = p.db.rpc.bind(p.db);
      (p.db as unknown as { rpc: unknown }).rpc = async (name: string, args: Record<string, unknown>) => {
        const answer = await (press as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: Record<string, unknown>[] }>)(name, args);
        if (name !== "api_lou_press_set") return answer;
        edit(p);
        return { data: answer.data.map((row) => ({ handed: true, ...Object.fromEntries(Object.entries(p.rows.find((one) => one.id === row.id) ?? {}).filter(([field]) => field !== "status")) })), error: null };
      };
      const pressed = await louPressSet(SET, all, p.as);
      expect(pressed, outcome).toEqual({ outcome, results: [], waiting: [] });
      expect(p.sent).toEqual([]);
      expect([1, 2, 3, 4].map((n) => [p.status(n), p.result(n)])).toEqual(Array.from({ length: 4 }, () => ["refused", status]));
    }
  });

  it("runs none where the proposals named are not exactly the ones that wait, uses none up, and says which wait", async () => {
    const p = await pressing(four());
    // The third was asked for again and no longer waits.
    (p.rows[2]).status = "dismissed";
    const pressed = await louPressSet(SET, all, p.as);
    expect(pressed).toEqual({ outcome: "not_as_shown", results: [], waiting: [kept(1), kept(2), kept(4)] });
    expect(p.sent).toEqual([]);
    expect(p.asked).toEqual([]);
    expect([1, 2, 4].map((n) => p.status(n))).toEqual(["waiting", "waiting", "waiting"]);
    expect(p.calls.map((call) => call.name)).toEqual(["api_lou_press_set"]);
    // Named as they wait now, they run.
    await expect(louPressSet(SET, [kept(1), kept(2), kept(4)], p.as)).resolves.toMatchObject({ outcome: "done" });
    expect(p.sent.map((one) => one.key)).toEqual([kept(1), kept(2), kept(4)]);
  });

  it("asks the database nothing for names that are no ids, none, or more than an answer can hold", async () => {
    const p = await pressing(four());
    const many = Array.from({ length: LOU_PRESS_SET_MOST + 1 }, (_none, at) => kept(at + 1));
    for (const shown of [[], [""], ["all"], [kept(1), "x"], many]) {
      await expect(louPressSet(SET, shown, p.as)).resolves.toEqual({ outcome: "not_as_shown", results: [], waiting: [] });
    }
    await expect(louPressSet("every", all, p.as)).resolves.toEqual({ outcome: "gone", results: [], waiting: [] });
    expect(p.calls).toEqual([]);
    expect(LOU_PRESS_SET_MOST).toBe(50);
  });

  it("says gone for a set of which nothing waits for this person", async () => {
    const p = await pressing(four());
    await expect(louPressSet(SET, all, { ...p.as, userId: SAM })).resolves.toEqual({ outcome: "gone", results: [], waiting: [] });
    await expect(louPressSet(id(77), all, p.as)).resolves.toEqual({ outcome: "gone", results: [], waiting: [] });
    expect(p.sent).toEqual([]);
  });

  it("runs nothing, and closes what was handed over, where the database answers as it should not", async () => {
    const handedOver = (p: Awaited<ReturnType<typeof pressing>>, ids: number[]) =>
      ids.map((n) => ({ handed: true, ...Object.fromEntries(Object.entries(p.rows[n - 1] ?? {}).filter(([field]) => field !== "status")) }));
    const three = [kept(1), kept(2), kept(3)];
    const cases: [string, string[], (p: Awaited<ReturnType<typeof pressing>>) => unknown][] = [
      ["one that was not named", three, (p) => ({ data: handedOver(p, [1, 2, 3, 4]), error: null })],
      ["another in place of one that was named", three, (p) => ({ data: handedOver(p, [1, 2, 4]), error: null })],
      ["fewer than were named", three, (p) => ({ data: handedOver(p, [1]), error: null })],
      ["some handed over and some not", three, (p) => ({ data: [...handedOver(p, [1, 2]), { handed: false, id: kept(3) }], error: null })],
      ["the named ones handed over and another not", [kept(1), kept(2)], (p) => ({ data: [...handedOver(p, [1, 2]), { handed: false, id: kept(3) }], error: null })],
      ["the same one twice", three, (p) => ({ data: handedOver(p, [1, 1, 2]), error: null })],
    ];
    for (const [what, named, answer] of cases) {
      const p = await pressing(four());
      for (const row of p.rows) row.status = "pressed";
      p.instead.set("api_lou_press_set", answer(p));
      const pressed = await louPressSet(SET, named, p.as);
      expect(pressed, what).toEqual({ outcome: "failed", results: [], waiting: [] });
      expect(p.sent, what).toEqual([]);
    }
    for (const answer of [{ data: null, error: { message: "x" } }, { data: "rows", error: null }, { data: [{ id: kept(1) }], error: null }, { data: [{ handed: "yes", id: kept(1) }], error: null }, { data: [{ handed: false, id: "Avery" }], error: null }]) {
      const p = await pressing(four());
      p.instead.set("api_lou_press_set", answer);
      await expect(louPressSet(SET, all, p.as)).resolves.toEqual({ outcome: "failed", results: [], waiting: [] });
      expect(p.sent).toEqual([]);
    }
  });

  it("marks each way back once the whole set has run, so a later change of the set does not spoil an earlier one's", async () => {
    const p = await pressing(four());
    await louPressSet(SET, all, p.as);
    // The first set a title and the third a priority on the same task. Each can be put back by itself.
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "undone", code: null });
    expect(p.tasks.get(id(1))).toMatchObject({ title: "Fix the tap", priority: "high" });
  });
});

describe("Undo", () => {
  const done = async (proposals = [change(2, { assigned_user_id: SAM })]) => {
    const p = await pressing(proposals);
    await louPressOne(kept(1), p.as);
    p.sent.length = 0;
    p.calls.length = 0;
    return p;
  };

  it("sends the way back the database kept, with no key, and says it is put back", async () => {
    const p = await done();
    expect(p.tasks.get(id(2))?.crew).toEqual([SAM]);
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "undone", code: null });
    expect(p.sent).toEqual([{ method: "PATCH", path: `/v1/tasks/${id(2)}`, body: { assignee_ids: [PAT] }, key: null, went: null }]);
    expect(p.calls.map((call) => [call.name, call.args.p_result_status])).toEqual([
      ["api_lou_undo", undefined],
      ["api_lou_undone", 200],
    ]);
    expect(p.status(1)).toBe("undone");
    expect(p.tasks.get(id(2))?.crew).toEqual([PAT]);
    // Once.
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "gone", code: null });
  });

  it("puts nothing back once the record is no longer as the change left it, and can be asked again", async () => {
    const p = await done();
    p.tasks.get(id(2))!.crew = [PAT, SAM];
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "changed", code: null });
    expect(p.sent).toEqual([]);
    expect(p.calls.at(-1)).toMatchObject({ name: "api_lou_undone", args: { p_result_status: LOU_PRESS_STATUS.changed } });
    expect(p.status(1)).toBe("done");
    // As it was left again, it goes back.
    p.tasks.get(id(2))!.crew = [SAM];
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "undone", code: null });
  });

  it("puts nothing back for somebody who may no longer have Lou do it", async () => {
    const p = await done();
    await expect(louUndo(kept(1), { ...p.as, role: "read_only" })).resolves.toEqual({ outcome: "not_allowed", code: null });
    expect(p.sent).toEqual([]);
    expect(p.calls.at(-1)).toMatchObject({ name: "api_lou_undone", args: { p_result_status: LOU_PRESS_STATUS.notAllowed } });
  });

  it("is nobody else's, and is nothing for a proposal that was not done", async () => {
    const p = await done();
    await expect(louUndo(kept(1), { ...p.as, userId: SAM })).resolves.toEqual({ outcome: "gone", code: null });
    await expect(louUndo(kept(1), { ...p.as, companyId: id(999) })).resolves.toEqual({ outcome: "gone", code: null });
    await expect(louUndo(kept(9), p.as)).resolves.toEqual({ outcome: "gone", code: null });
    await expect(louUndo("back", p.as)).resolves.toEqual({ outcome: "gone", code: null });
    expect(p.sent).toEqual([]);
  });

  it("says what the app did not take, and can be asked again", async () => {
    const p = await done();
    p.answers.set(`/v1/tasks/${id(2)}`, { status: 422, code: "validation_failed" });
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "refused", code: "validation_failed" });
    expect(p.status(1)).toBe("done");
    p.answers.clear();
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "undone", code: null });
  });

  it("does not call put back what it could not tell was put back", async () => {
    const p = await done();
    p.answers.set(`/v1/tasks/${id(2)}`, new Error("fell over"));
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "failed", code: null });
    expect(p.calls.at(-1)).toMatchObject({ name: "api_lou_undone", args: { p_result_status: null } });
    expect(p.status(1)).toBe("done");
    // A server's error is no refusal: it may have gone back.
    for (const status of [500, 503, 302]) {
      const q = await done();
      q.answers.set(`/v1/tasks/${id(2)}`, { status, code: "conflict" });
      await expect(louUndo(kept(1), q.as), String(status)).resolves.toEqual({ outcome: "failed", code: null });
      expect(q.calls.at(-1), String(status)).toMatchObject({ name: "api_lou_undone", args: { p_result_status: status } });
      expect(q.status(1)).toBe("done");
    }
  });

  it("takes the proposal's id in capitals", async () => {
    const p = await done();
    await expect(louUndo(kept(1).toUpperCase(), p.as)).resolves.toEqual({ outcome: "undone", code: null });
    expect(p.calls[0]).toMatchObject({ name: "api_lou_undo", args: { p_id: kept(1) } });
  });

  it("sends nothing of a kept way back it cannot read whole, or that is no change inside the crew", async () => {
    const ways: unknown[] = [
      null,
      "PATCH /v1/tasks/:id",
      {},
      { op: "PATCH /v1/tasks/:id", ids: { id: id(2) }, body: { assignee_ids: [PAT] }, query: null },
      { op: "PATCH /v1/tasks/:id", ids: { id: id(2) }, body: { assignee_ids: [PAT] }, query: null, saw: "the crew" },
      { op: "PATCH /v1/tasks/:id", ids: { id: "two" }, body: { assignee_ids: [PAT] }, query: null, saw: "0".repeat(64) },
      { op: "DELETE /v1/tasks/:id", ids: { id: id(2) }, body: null, query: null, saw: "0".repeat(64) },
      { op: "POST /v1/messages/send", ids: {}, body: { body: "Hello" }, query: null, saw: "0".repeat(64) },
    ];
    for (const way of ways) {
      const p = await done();
      p.instead.set("api_lou_undo", { data: [{ id: kept(1), undo: way }], error: null });
      (p.rows[0]).undo_taken = true;
      await expect(louUndo(kept(1), p.as), JSON.stringify(way)).resolves.toEqual({ outcome: "changed", code: null });
      expect(p.sent).toEqual([]);
    }
    // A way back that reaches a customer is no way back, whatever the row says.
    const p = await done();
    const [seen] = await louSee([change(2, { done: true })], { reader: p.reader, showing, currency: "usd" });
    p.instead.set("api_lou_undo", { data: [{ id: kept(1), undo: { op: "PATCH /v1/tasks/:id", ids: { id: id(2) }, body: { done: true }, query: null, saw: seen?.mark } }], error: null });
    (p.rows[0]).undo_taken = true;
    await expect(louUndo(kept(1), p.as)).resolves.toEqual({ outcome: "changed", code: null });
    expect(p.sent).toEqual([]);
    // Another proposal's way back, or more than one, is a database this server does not know.
    for (const data of [[{ id: kept(2), undo: p.rows[0]?.undo }], [{ id: kept(1), undo: p.rows[0]?.undo }, { id: kept(1), undo: p.rows[0]?.undo }], "undo"]) {
      const q = await done();
      q.instead.set("api_lou_undo", { data, error: null });
      const undone = await louUndo(kept(1), q.as);
      expect(["changed", "failed"]).toContain(undone.outcome);
      expect(q.sent).toEqual([]);
    }
  });
});

describe("saying no", () => {
  it("dismisses one that waits for this person, once", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    await expect(louDismiss(kept(1), { ...p.as, userId: SAM })).resolves.toBe(false);
    await expect(louDismiss(kept(1), p.as)).resolves.toBe(true);
    await expect(louDismiss(kept(1), p.as)).resolves.toBe(false);
    await expect(louDismiss("all", p.as)).resolves.toBe(false);
    expect(p.status(1)).toBe("dismissed");
    const capitals = await pressing([change(1, { title: "Fix the sink" })]);
    await expect(louDismiss(kept(1).toUpperCase(), capitals.as)).resolves.toBe(true);
    expect(capitals.calls[0]?.args.p_id).toBe(kept(1));
    await expect(louPressOne(kept(1), p.as)).resolves.toMatchObject({ outcome: "gone" });
    expect(p.sent).toEqual([]);
  });

  it("says no where the database does not answer", async () => {
    const p = await pressing([change(1, { title: "Fix the sink" })]);
    p.instead.set("api_lou_dismiss", { data: null, error: { message: "x" } });
    await expect(louDismiss(kept(1), p.as)).resolves.toBe(false);
    expect(p.problems).toEqual(["dismiss database"]);
  });
});

describe("the request as the route is sent it", () => {
  const sent = (op: string, ids: Record<string, string>, query: unknown = null) => louSentFor({ ...change(1, { title: "x" }), op, ids, query }, kept(1));

  it("fills each id the path names and no other", () => {
    expect(sent("PATCH /v1/tasks/:id", { id: id(1) })).toEqual({ method: "PATCH", path: `/v1/tasks/${id(1)}`, body: { title: "x" }, key: kept(1), went: null });
    expect(sent("DELETE /v1/tasks/:id/tags/:tag_id", { id: id(1), tag_id: TAG })?.path).toBe(`/v1/tasks/${id(1)}/tags/${TAG}`);
    expect(sent("POST /v1/tasks", {})?.path).toBe("/v1/tasks");
    expect(sent("PATCH /v1/tasks/:id", { id: id(1).toUpperCase() })?.path).toBe(`/v1/tasks/${id(1)}`);
    for (const ids of [{}, { task: id(1) }, { id: id(1), tag_id: TAG }, { id: "../contacts" }, { id: `${id(1)}/photos` }, { id: `${id(1)}?scope=future` }, { id: "" }]) {
      expect(sent("PATCH /v1/tasks/:id", ids as Record<string, string>), JSON.stringify(ids)).toBeNull();
    }
  });

  it("is only ever one of the app's own routes, and never one of Lou's", () => {
    for (const op of [
      "PATCH /v2/tasks/:id",
      "PATCH https://example.com/v1/tasks/:id",
      "PATCH //example.com/v1/tasks/:id",
      "PATCH /webhooks/telnyx",
      "PATCH /v1/lou/proposals/:id/press",
      "POST /v1/lou/answers",
      "PATCH /v1/tasks/:id extra",
      "PATCH",
      "/v1/tasks/:id",
      "",
    ]) {
      expect(sent(op, { id: id(1) }), op).toBeNull();
    }
  });

  it("writes a query the way an address takes it, and nothing that is no plain value", () => {
    expect(sent("PATCH /v1/tasks/:id", { id: id(1) }, { scope: "future", quiet: true, n: 2 })?.path).toBe(`/v1/tasks/${id(1)}?scope=future&quiet=true&n=2`);
    expect(sent("PATCH /v1/tasks/:id", { id: id(1) }, { tag: ["a b", "c&d=e"] })?.path).toBe(`/v1/tasks/${id(1)}?tag=a+b&tag=c%26d%3De`);
    expect(sent("PATCH /v1/tasks/:id", { id: id(1) }, {})?.path).toBe(`/v1/tasks/${id(1)}`);
    for (const query of [{ a: { b: 1 } }, { a: null }, { a: [["b"]] }, { a: undefined }]) {
      expect(sent("PATCH /v1/tasks/:id", { id: id(1) }, query), JSON.stringify(query)).toBeNull();
    }
  });
});
