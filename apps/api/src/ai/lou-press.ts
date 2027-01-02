/**
 * A person presses for what Lou proposed, and it is done as that person (D267, D324).
 *
 * Nothing here is reached by a model. A press names a proposal by its own id. The request
 * it runs is the one the database kept when the card was made, and nothing of it comes
 * from the press.
 *
 * A press goes in this order, and stops at the first step that does not hold:
 *
 *  1. The database hands the proposal over, once, to the person it was written for, in
 *     the workspace it was written in, while it still waits.
 *  2. The request is one this person may still have Lou propose, and it still reads as it
 *     did: the same press, reaching the same people.
 *  3. Everything its card was made from is read again, as the person, and is as it was.
 *     For a set, every one of them is read before the first change runs: a set that
 *     renames a customer and then adds a task for them would otherwise stop on itself.
 *  4. The request goes through the app's own route with the person's own sign-in, so
 *     whatever the app asks of them it asks again. A set runs in the order Lou proposed
 *     it and stops at the first one the app does not take.
 *     Each change after the first is read once more just before its turn, and the set
 *     stops there when its record is no longer as its card said. Only an earlier change
 *     of the same press may have changed it: a colleague's newer words are never written over.
 *  5. What the route answered is kept as a number. Nothing else of the answer is.
 *
 * Undo is a request of its own, kept for a change inside the crew that went through: the
 * same fields set back to what they held. It is marked like a proposal, from the record as
 * it stood once the change was made, and stops when the record is no longer so.
 */
import type { MemberRole } from "../context";
import type { getDb } from "../db";
import { louCard, louCardRefusal, louProposable } from "./lou-card";
import type { LouShowing } from "./lou-facts";
import { LOU_REACHES, louCheckRequest, louMayBeSetBack } from "./lou-operations";
import type { LouOperation, LouPress, LouReach } from "./lou-operations";
import { LOU_ONE_THING, LOU_REACH, louIsOver, louKeptAs } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";
import type { LouReader } from "./lou-reader";
import { louHeldAlready, louNotToThem, louRuledOut, louSee, louStable } from "./lou-seen";
import type { LouSaw } from "./lou-seen";

type Db = ReturnType<typeof getDb>;

/** One request, as the app's own route is sent it. */
export interface LouSent {
  readonly method: string;
  /** The path with its ids filled in and its query string, from `/v1/`. */
  readonly path: string;
  readonly body: unknown;
  /** The proposal's own id, for a route that asks what names one request. Null for a way back, which is a plain change. */
  readonly key: string | null;
  /**
   * Where the route's yes says what became of the thing itself (`LOU_SAYS_HOW_IT_WENT`): each
   * place as the names that lead to it, and the first that holds a word is read. Null where a
   * yes is the whole answer.
   */
  readonly went: readonly (readonly string[])[] | null;
  /**
   * For a route whose yes says how many it did (`LOU_SAYS_HOW_MANY`): where that stands in the
   * answer, and how many this request asks for. Not there where a yes is the whole answer.
   */
  readonly many?: { readonly at: readonly string[]; readonly asked: number };
  /**
   * For a route whose yes holds the whole list it changed (`LOU_SAYS_WHAT_STANDS`): where that
   * list stands in the answer, and each thing of this request as it has to stand there. Not
   * there where a yes is the whole answer.
   */
  readonly stands?: LouStands;
}

/**
 * Where an answer holds the list, and each thing asked for: what names it there, and what it
 * has to hold under each of these names. `holds` is null for one that must not be there.
 */
export interface LouStands {
  readonly at: readonly string[];
  readonly by: string;
  readonly each: readonly { readonly by: string; readonly holds: Readonly<Record<string, string | boolean>> | null }[];
}

/** What the app's route answered, as much of it as is kept. */
export interface LouTook {
  readonly status: number;
  /** The refusal's code, which names a kind of refusal and no record. */
  readonly code: string | null;
  /**
   * For a request that asked where (`LouSent.went`): the word the route's yes holds there, such as
   * `failed` for a text the carrier refused. Null where nothing was asked or no word stands there.
   */
  readonly became?: string | null;
  /**
   * With `became`: whether the answer holds a reason beside that word (`error_code`). A text
   * kept as `failed` with a reason was turned down before it left or by the carrier. One with
   * none broke off on its way to the carrier, which may have it.
   */
  readonly why?: boolean;
  /**
   * For a request that asked how many (`LouSent.many`): the number the route's yes holds there,
   * or how many things a list there holds. For one that asked what stands (`LouSent.stands`): how
   * many of the things it adds stand in the list there as they were asked for. Null where
   * nothing was asked or neither stands there.
   */
  readonly did?: number | null;
}

export interface LouPressing {
  readonly db: Db;
  readonly companyId: string;
  readonly userId: string;
  /** The person's role as the sign-in says it now. */
  readonly role: MemberRole;
  /** The person's own reader. */
  readonly reader: LouReader;
  readonly showing: LouShowing;
  readonly currency: () => Promise<string | null>;
  /** Sends a request through the app's own routes as the person who pressed. */
  readonly send: (request: LouSent) => Promise<LouTook>;
  /** Told what went wrong, by the place and the kind and never its words. */
  readonly onProblem?: (where: string, kind: string) => void;
}

/**
 * How a press ended.
 *  - `done`: the app took it, and where it says what became of the thing itself, that went through too.
 *  - `refused`: the app did not take it, and `code` says which kind of refusal. Nothing changed.
 *  - `changed`: what the card said is no longer so, or the request no longer reads as it did. Nothing ran.
 *  - `not_allowed`: it is no longer this person's to have Lou do. Nothing ran.
 *  - `gone`: it does not wait for this person: pressed before, dismissed, run out, or never theirs. Nothing ran.
 *  - `not_run`: an earlier change of its set was not taken, so this one was left.
 *  - `failed`: the server cannot tell whether it happened: no answer, or an answer that is neither a yes nor
 *    a no of the app's own. It may have happened, so a screen says to look before asking again.
 */
export type LouPressOutcome = "done" | "refused" | "changed" | "not_allowed" | "gone" | "not_run" | "failed";

export interface LouPressed {
  /** The proposal's own id. */
  readonly id: string;
  readonly outcome: LouPressOutcome;
  readonly code: string | null;
  /** The change can be put back for a day. */
  readonly undo: boolean;
}

export interface LouPressedSet {
  /**
   * `done` when every one went through, `stopped` when one was not taken, else why none ran.
   * `not_as_shown`: the proposals the press named are not exactly the ones of the set that wait.
   */
  readonly outcome: "done" | "stopped" | "changed" | "not_allowed" | "gone" | "not_as_shown" | "failed";
  /** One for each change handed over, in the order Lou proposed them. Empty when none ran. */
  readonly results: readonly LouPressed[];
  /** With `not_as_shown`, the proposals of the set that one press covers and that still wait, by their own ids. Else empty. */
  readonly waiting: readonly string[];
}

/** The most proposals one press for a set may name: as many as one answer can leave waiting. */
export const LOU_PRESS_SET_MOST = 50;

export type LouUndoOutcome = "undone" | "refused" | "changed" | "not_allowed" | "gone" | "failed";

/**
 * What is kept as the answer of a change that never reached its route, and of one the route took
 * although the thing itself did not happen (`notDone`).
 */
export const LOU_PRESS_STATUS = { changed: 409, notAllowed: 403, notRun: 424, notDone: 422 } as const;

/**
 * The routes whose yes does not mean the thing happened: the answer says in a word what became
 * of it, and where. A text the carrier refused is answered with a yes and `failed`. A first text
 * that is to go later is answered with the text that waits in place of one that went. A route
 * that is here and whose yes holds a word at none of its places is not called done. Beside the
 * word, under `LOU_SAYS_WHY`, stands the reason where there is one.
 */
export const LOU_SAYS_HOW_IT_WENT: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "POST /v1/messages/send": [["status"]],
  "POST /v1/conversations": [
    ["message", "status"],
    ["scheduled_message", "status"],
  ],
};

/**
 * The routes whose yes says how many it did, and may have done fewer than it was asked for: what
 * was not the person's to touch, or was gone, is left out without a word. `at` is where the
 * number stands in the answer, or a list with one entry for each, and `of` the list in the
 * request that says how many were asked for. Fewer than asked is not done.
 */
export const LOU_SAYS_HOW_MANY: Readonly<Record<string, { readonly at: readonly string[]; readonly of: string }>> = {
  "POST /v1/conversations/delete": { at: ["deleted"], of: "ids" },
};

/**
 * The routes that change a list and answer the whole list, where a yes does not mean the
 * thing was done: the database adds no id twice, so one that is there already under that
 * id stays as it is, ticked or reworded as it may be, and taking off what is not there is
 * a yes too. `at` is where the list stands in the answer and `by` what names a thing there.
 * `adds`: `of` is the list in the request, `same` what has to read the same and `not` what
 * it must not be. `sets`: the path id that names the thing, which has to hold what the
 * request sets. `gone`: the path id of a thing that must not be there any more. Done is
 * only where every thing asked for stands there so.
 */
export interface LouSaysWhatStands {
  readonly at: readonly string[];
  readonly by: string;
  readonly adds?: { readonly of: string; readonly same: string; readonly not: string };
  readonly sets?: string;
  readonly gone?: string;
}

export const LOU_SAYS_WHAT_STANDS: Readonly<Record<string, LouSaysWhatStands>> = {
  "POST /v1/tasks/:id/checklist": { at: ["checklist"], by: "id", adds: { of: "items", same: "text", not: "done" } },
  "PATCH /v1/tasks/:id/checklist/:lineId": { at: ["checklist"], by: "id", sets: "lineId" },
  "DELETE /v1/tasks/:id/checklist/:lineId": { at: ["checklist"], by: "id", gone: "lineId" },
};

/** The name, beside the word, of why the thing did not happen. */
export const LOU_SAYS_WHY = "error_code";

/** The words there that mean it did not happen. */
const DID_NOT_HAPPEN: ReadonlySet<string> = new Set(["failed"]);

/** The kind a screen is told where the route took the request and the thing itself did not happen: a text that did not go. */
export const LOU_NOT_DONE = "not_done";

/** The kind a screen is told where the route took the request and did none of the things it asked for. Nothing changed. */
export const LOU_NONE_DONE = "none_done";

/** How a kept proposal stands, for whatever shows one later. `unknown`: it may have happened, and nobody can tell. */
export type LouKeptEnd = "waiting" | "done" | "undone" | "dismissed" | "refused" | "unknown";

/**
 * How a kept proposal stands, read off the state and the answer the database kept for it. Null
 * for a state this server does not know.
 *
 * The database keeps `refused` for everything that was not a yes. Only a no of the app's own
 * (a 4xx) is one: then nothing changed. No answer and any other answer may have changed
 * something. So may one that was handed over for a press and never finished.
 */
export function louKeptEnd(status: unknown, answered: unknown): LouKeptEnd | null {
  const answer = typeof answered === "number" && Number.isInteger(answered) ? answered : null;
  switch (status) {
    case "waiting":
    case "dismissed":
    case "undone": {
      return status;
    }
    case "done": {
      return answer !== null && answer >= 200 && answer <= 299 ? "done" : "unknown";
    }
    case "refused": {
      return answer !== null && answer >= 400 && answer <= 499 ? "refused" : "unknown";
    }
    case "pressed": {
      return "unknown";
    }
    default: {
      return null;
    }
  }
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const MARK = /^[0-9a-f]{64}$/u;
const CODE = /^[a-z][a-z0-9_]{0,63}$/u;
const PRESSES: ReadonlySet<string> = new Set(["customer_or_money", "crew_change", "careful"]);

const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === "string");

/** A kept proposal, read back whole or not at all. */
interface Kept {
  readonly id: string;
  readonly place: number;
  readonly saw: string;
  readonly proposal: LouProposal;
  readonly before: Readonly<Record<string, unknown>> | null;
}

function requestOf(row: Record<string, unknown>): LouProposal | null {
  const { op, ids, body, query, press, reaches, left_out: leftOut, more } = row;
  if (typeof op !== "string" || !isRecord(ids) || !Object.values(ids).every((id) => isId(id))) return null;
  if (typeof press !== "string" || !PRESSES.has(press)) return null;
  if (!isTexts(reaches) || !reaches.every((reach) => (LOU_REACHES as readonly string[]).includes(reach))) return null;
  if ((body !== null && body !== undefined && !isRecord(body)) || (query !== null && query !== undefined && !isRecord(query))) return null;
  return {
    op,
    ids: ids as Record<string, string>,
    body: body ?? null,
    query: query ?? null,
    press: press as LouPress,
    reaches: reaches as LouReach[],
    leftOut: isTexts(leftOut) ? leftOut : [],
    more: more === true,
  };
}

function keptOf(row: unknown): Kept | null {
  if (!isRecord(row)) return null;
  const { id, saw, place, before } = row;
  const proposal = requestOf(row);
  if (proposal === null || !isId(id) || typeof saw !== "string" || !MARK.test(saw)) return null;
  if (typeof place !== "number" || !Number.isInteger(place) || place < 1) return null;
  if (before !== null && before !== undefined && !isRecord(before)) return null;
  return { id, place, saw, proposal, before: before ?? null };
}

/** Two values that read the same, whatever order their fields stand in. Nothing and a missing value are one. */
function alike(one: unknown, other: unknown): boolean {
  try {
    return louStable(one) === louStable(other);
  } catch {
    return false;
  }
}

/**
 * Each thing a request asks of a list, as it has to stand in the list the route answers with.
 * Null where the request does not say it whole: then it is not sent at all.
 */
function eachOf(standing: LouSaysWhatStands, proposal: LouProposal): LouStands["each"] | null {
  if (standing.adds !== undefined) {
    // Each thing it adds, as the request holds it. One that does not say what names it or its words is not sent.
    const { of, same, not } = standing.adds;
    const adds = isRecord(proposal.body) && Object.hasOwn(proposal.body, of) ? proposal.body[of] : null;
    if (!Array.isArray(adds) || adds.length === 0) return null;
    const each: { by: string; holds: Record<string, string | boolean> }[] = [];
    for (const one of adds as unknown[]) {
      const by = isRecord(one) ? one[standing.by] : undefined;
      const words = isRecord(one) ? one[same] : undefined;
      if (typeof by !== "string" || typeof words !== "string") return null;
      // Words are kept without the spaces around them, as the route reads them.
      each.push({ by: by.toLowerCase(), holds: { [same]: words.trim(), [not]: false } });
    }
    return each;
  }
  // The one thing its path names: not there any more, or holding what the request sets.
  const by = proposal.ids[standing.gone ?? standing.sets ?? ""];
  if (typeof by !== "string") return null;
  if (standing.gone !== undefined) return [{ by: by.toLowerCase(), holds: null }];
  const sets = isRecord(proposal.body) ? Object.entries(proposal.body) : [];
  if (sets.length === 0) return null;
  const due: Record<string, string | boolean> = {};
  for (const [field, value] of sets) {
    if (typeof value !== "string" && typeof value !== "boolean") return null;
    due[field] = typeof value === "string" ? value.trim() : value;
  }
  return [{ by: by.toLowerCase(), holds: due }];
}

/** The request as the route is sent it, or null where the kept row does not fill the route's path exactly. */
export function louSentFor(proposal: LouProposal, key: string | null): LouSent | null {
  const [method, route, ...more] = proposal.op.split(" ");
  if (method === undefined || route === undefined || more.length > 0) return null;
  // Only the app's own routes, and never Lou's: a press does not press.
  if (!route.startsWith("/v1/") || route.startsWith("/v1/lou")) return null;
  const names = [...route.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/gu)].map((found) => found[1] ?? "");
  const given = Object.keys(proposal.ids);
  if (given.length !== names.length || !names.every((name) => isId(proposal.ids[name]))) return null;
  let path = route;
  for (const name of names) path = path.replace(`:${name}`, (proposal.ids[name] ?? "").toLowerCase());
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(isRecord(proposal.query) ? proposal.query : {})) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (typeof one !== "string" && typeof one !== "number" && typeof one !== "boolean") return null;
      search.append(name, String(one));
    }
  }
  const asked = search.toString();
  const went = Object.hasOwn(LOU_SAYS_HOW_IT_WENT, proposal.op) ? (LOU_SAYS_HOW_IT_WENT[proposal.op] ?? null) : null;
  const request: LouSent = { method, path: asked === "" ? path : `${path}?${asked}`, body: proposal.body, key, went };
  const standing = Object.hasOwn(LOU_SAYS_WHAT_STANDS, proposal.op) ? LOU_SAYS_WHAT_STANDS[proposal.op] : undefined;
  if (standing !== undefined) {
    const each = eachOf(standing, proposal);
    return each === null ? null : { ...request, stands: { at: standing.at, by: standing.by, each } };
  }
  const counted = Object.hasOwn(LOU_SAYS_HOW_MANY, proposal.op) ? LOU_SAYS_HOW_MANY[proposal.op] : undefined;
  if (counted === undefined) return request;
  // How many it asks for is read off the request, each thing once, as the route counts them.
  const list = isRecord(proposal.body) && Object.hasOwn(proposal.body, counted.of) ? proposal.body[counted.of] : null;
  if (!Array.isArray(list) || list.length === 0) return null;
  return { ...request, many: { at: counted.at, asked: new Set(list).size } };
}

/** What was read beside a change's mark when the press began: what had come in, and the entry of a list it names. */
type Beside = Pick<LouSaw, "outside" | "part">;

/**
 * Whether every one of these still stands as its card said, for this person, today.
 * Null when all do. All of them are read before anything runs.
 */
async function stands(kept: readonly Kept[], pressing: LouPressing, cameIn?: Map<string, Beside>): Promise<"changed" | "not_allowed" | null> {
  const theirs = new Map(louProposable(pressing.role).map((operation): [string, LouOperation] => [operation.op, operation]));
  for (const one of kept) {
    const operation = theirs.get(one.proposal.op);
    if (operation === undefined) return "not_allowed";
    // A change that is kept as another request is never pressed as it was proposed: it would cover what came after its card.
    if (louKeptAs(one.proposal.op) !== one.proposal.op) return "changed";
    // The press is read off the request again. A list that changed since must not run what was shown under another press.
    const check = louCheckRequest(operation, one.proposal.body, one.proposal.query);
    if (!check.ok) return "changed";
    // What a card can no longer show whole is not run on the strength of the card it had.
    if (louCardRefusal(one.proposal) !== null) return "changed";
    if (check.press !== one.proposal.press || !alike(check.reaches, one.proposal.reaches)) return "changed";
    if (!alike(check.body, one.proposal.body) || !alike(check.query, one.proposal.query)) return "changed";
    if (louSentFor(one.proposal, one.id) === null) return "changed";
    // What was to come when its card was made and is over now is not run: a card can wait for a day.
    if (louIsOver(one.proposal.op, one.proposal.body, pressing.showing) !== null) return "changed";
  }
  // What is only ever done to somebody else is never run on the person's own row, on somebody who has left
  // or on whoever it is never done to, whatever was kept.
  if ((await louNotToThem(kept.map((one) => one.proposal), pressing.reader, pressing.userId)) !== null) return "changed";
  // What somebody holds already by now is not given to them a second time.
  if ((await louHeldAlready(kept.map((one) => one.proposal), pressing.reader)) !== null) return "changed";
  // What the record, as it stands now, rules out or would turn into something else is not run on the strength of its card.
  if ((await louRuledOut(kept.map((one) => one.proposal), pressing.reader)) !== null) return "changed";
  const seen = await louSee(
    kept.map((one) => one.proposal),
    { reader: pressing.reader, showing: pressing.showing, currency: await pressing.currency(), by: pressing.userId },
  );
  for (const [index, one] of kept.entries()) {
    const saw = seen[index];
    if (saw === undefined || saw.mark !== one.saw) return "changed";
    if (louCard(one.proposal, saw, pressing.showing) === null) return "changed";
    // The mark is the card's, so this is what had come in from outside when the card was made.
    cameIn?.set(one.id, { outside: saw.outside, part: saw.part });
  }
  return null;
}

/**
 * Which name of a thing with two names puts the whole of it back (`LOU_ONE_THING`). Who a
 * task is given to goes back as everybody who was on it. A thing with two names that is
 * not here has no way back.
 */
export const LOU_BACK_UNDER: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "PATCH /v1/tasks/:id": { assignee_ids: "assignee_ids", assigned_user_id: "assignee_ids" },
};

/**
 * The same fields set back to what they held, for a change inside the crew. Null where
 * that cannot be said whole: then the change has no Undo, and the person changes it back
 * in the app.
 */
function backOf(one: Kept, role: MemberRole): LouProposal | null {
  const { proposal, before } = one;
  if (!louMayBeSetBack(proposal) || proposal.reaches.length > 0) return null;
  if (before === null || !isRecord(proposal.body) || Object.keys(proposal.body).length === 0) return null;
  const reach = Object.hasOwn(LOU_REACH, proposal.op) ? (LOU_REACH[proposal.op] ?? {}) : {};
  const twice = new Set((Object.hasOwn(LOU_ONE_THING, proposal.op) ? (LOU_ONE_THING[proposal.op] ?? []) : []).flat());
  const under = Object.hasOwn(LOU_BACK_UNDER, proposal.op) ? (LOU_BACK_UNDER[proposal.op] ?? {}) : {};
  const body: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(proposal.body)) {
    if (Object.hasOwn(reach, field)) {
      // What was read is this record alone. A change that reached further has no way back from it.
      if (value !== reach[field]) return null;
      body[field] = value;
      continue;
    }
    const as = twice.has(field) ? (Object.hasOwn(under, field) ? under[field] : undefined) : field;
    if (as === undefined || !Object.hasOwn(before, as)) return null;
    body[as] = before[as];
  }
  const operation = louProposable(role).find((each) => each.op === proposal.op);
  if (operation === undefined) return null;
  const check = louCheckRequest(operation, body, proposal.query);
  // The way back is a request like any other: the route must take it, and it must stay inside the crew.
  if (!check.ok || check.press !== "crew_change" || check.reaches.length > 0) return null;
  const back: LouProposal = { op: proposal.op, ids: proposal.ids, body: check.body, query: check.query, press: "crew_change", reaches: [], leftOut: [], more: false };
  return louCardRefusal(back) === null ? back : null;
}

/**
 * What a change leaves in its record, under the names the record is read by: each field it
 * sets and the value it sets there. What it says of how far it reaches is no field of the record.
 */
function leaves(pressed: LouProposal): Map<string, unknown> {
  const left = new Map<string, unknown>();
  if (!isRecord(pressed.body)) return left;
  const reach = Object.hasOwn(LOU_REACH, pressed.op) ? (LOU_REACH[pressed.op] ?? {}) : {};
  const under = Object.hasOwn(LOU_BACK_UNDER, pressed.op) ? (LOU_BACK_UNDER[pressed.op] ?? {}) : {};
  for (const [field, value] of Object.entries(pressed.body)) {
    if (Object.hasOwn(reach, field)) continue;
    const as = Object.hasOwn(under, field) ? (under[field] ?? field) : field;
    // One person under the name that holds everybody reads as a list of that one, or of nobody.
    let set = value;
    if (as !== field) set = value === null || value === undefined ? [] : [value];
    left.set(as, set);
  }
  return left;
}

/**
 * Whether the record still holds, in each field the press set, what the press set. `now` is what
 * it holds in the fields the way back sets. Somebody else's newer change to one of them, or a
 * later change of the same set, and the way back would wipe it: then there is none.
 */
function holds(pressed: LouProposal, now: Readonly<Record<string, unknown>> | null): boolean {
  if (now === null || !isRecord(pressed.body)) return false;
  for (const [as, set] of leaves(pressed)) if (!Object.hasOwn(now, as) || !alike(now[as], set)) return false;
  return true;
}

/**
 * The ways back of changes that went through, each marked from the records as they stand now,
 * and only where they stand as the press left them.
 */
async function waysBack(done: readonly Kept[], pressing: LouPressing): Promise<Map<string, Record<string, unknown>>> {
  const ways = new Map<string, Record<string, unknown>>();
  const backs = done
    .map((one) => ({ id: one.id, pressed: one.proposal, back: backOf(one, pressing.role) }))
    .filter((each): each is { id: string; pressed: LouProposal; back: LouProposal } => each.back !== null);
  if (backs.length === 0) return ways;
  try {
    const seen = await louSee(
      backs.map((each) => each.back),
      { reader: pressing.reader, showing: pressing.showing, currency: await pressing.currency(), by: pressing.userId },
    );
    for (const [index, { id, pressed, back }] of backs.entries()) {
      const saw = seen[index];
      if (saw === undefined || louCard(back, saw, pressing.showing) === null) continue;
      if (!holds(pressed, saw.before)) continue;
      ways.set(id, { op: back.op, ids: back.ids, body: back.body, query: back.query, saw: saw.mark });
    }
  } catch (error) {
    pressing.onProblem?.("back", error instanceof Error ? error.name : typeof error);
  }
  return ways;
}

const problemOf = (error: unknown): string => (error instanceof Error ? error.name : typeof error);

/** How one request ended, as much as can be said of it. */
interface Ended {
  /** `done`: it happened. `refused`: the app said no, and nothing changed. `unknown`: it may have happened. */
  readonly how: "done" | "refused" | "unknown";
  /** What is kept as its answer. Null where there was none. */
  readonly status: number | null;
  readonly code: string | null;
}

/**
 * Send one request and say how it ended. Only a yes of the app's own is done, and only a no of
 * the app's own (a 4xx) is a refusal. No answer, a server's error and anything else may have
 * changed something, so they are not called either.
 */
async function sent(request: LouSent, pressing: LouPressing): Promise<Ended> {
  let took: LouTook;
  try {
    took = await pressing.send(request);
  } catch (error) {
    pressing.onProblem?.("send", problemOf(error));
    return { how: "unknown", status: null, code: null };
  }
  const { status } = took;
  if (!Number.isInteger(status) || status < 100 || status > 599) return { how: "unknown", status: null, code: null };
  if (status >= 400 && status <= 499) return { how: "refused", status, code: typeof took.code === "string" && CODE.test(took.code) ? took.code : null };
  if (status < 200 || status > 299) return { how: "unknown", status, code: null };
  const asked = request.many?.asked ?? request.stands?.each.length;
  if (asked !== undefined) {
    // The route took it and says how many it did, or holds the list they were added to. A number that is none, or
    // more than was asked for, says nothing.
    const { did } = took;
    if (typeof did !== "number" || !Number.isInteger(did) || did < 0 || did > asked) return { how: "unknown", status: null, code: null };
    // None of them: nothing changed. Some of them: something did, and it is not what the card said.
    if (did === 0) return { how: "refused", status: LOU_PRESS_STATUS.notDone, code: LOU_NONE_DONE };
    if (did < asked) return { how: "unknown", status: null, code: null };
  }
  if (request.went === null) return { how: "done", status, code: null };
  // The route took it. Whether the thing itself happened is a word in its answer. Where no word
  // stands there, its yes is not kept as one: nothing is recorded as done that may not be.
  if (typeof took.became !== "string") return { how: "unknown", status: null, code: null };
  if (!DID_NOT_HAPPEN.has(took.became)) return { how: "done", status, code: null };
  // It is kept as not gone. That is known only where the answer says why. With no reason the
  // line broke after the text was handed over: it may have gone, and asking again would send a second.
  if (took.why !== true) return { how: "unknown", status: null, code: null };
  return { how: "refused", status: LOU_PRESS_STATUS.notDone, code: LOU_NOT_DONE };
}

const UNSENT: Ended = { how: "unknown", status: null, code: null };

/** Keep how one pressed proposal ended. True when the database kept it. */
async function finish(id: string, status: number | null, undo: Record<string, unknown> | null, pressing: LouPressing): Promise<boolean> {
  try {
    const answer = await pressing.db.rpc("api_lou_pressed", { p_id: id, p_company_id: pressing.companyId, p_result_status: status, p_undo: undo });
    if (answer.error || answer.data !== true) {
      pressing.onProblem?.("finish", "database");
      return false;
    }
    return true;
  } catch (error) {
    pressing.onProblem?.("finish", problemOf(error));
    return false;
  }
}

/** Every id written anywhere in a value, in small letters. */
function idsIn(value: unknown, found: Set<string> = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    if (ID.test(value)) found.add(value.toLowerCase());
  } else if (Array.isArray(value)) {
    for (const one of value) idsIn(one, found);
  } else if (isRecord(value)) {
    for (const one of Object.values(value)) idsIn(one, found);
  }
  return found;
}

/** The record a change is made to, as one text: two changes with the same text change the same record by the same route. */
const recordOf = (proposal: LouProposal): string => `${proposal.op} ${louStable(Object.entries(proposal.ids).map(([name, id]) => [name, id.toLowerCase()]))}`;

/** What the changes of one press that went through have done so far. */
interface Ran {
  /** The records they changed, by the ids in their paths. */
  readonly touched: Set<string>;
  /** What they left in each record, field by field, the latest of them last. */
  readonly left: Map<string, Map<string, unknown>>;
}

/**
 * Whether one change of a set still stands as its card said, read again just before its turn.
 * The changes before it took time, and a colleague may have changed its record in that time:
 * then it would be written over theirs, and its way back would put back what stood before theirs.
 *
 * Its mark is the same exactly when everything its card was made from is. Where the mark moved,
 * only an earlier change of this same press may have moved it, and then every field this change
 * sets must hold what its card said, or what that earlier change put there.
 * Null where it stands. `unread` where it could not be read: then it is not run.
 */
async function turn(one: Kept, ran: Ran, currency: string | null, pressing: LouPressing, cameIn: ReadonlyMap<string, Beside>): Promise<"changed" | "unread" | null> {
  let saw: LouSaw | undefined;
  try {
    [saw] = await louSee([one.proposal], { reader: pressing.reader, showing: pressing.showing, currency, by: pressing.userId });
  } catch (error) {
    pressing.onProblem?.("read", problemOf(error));
    return "unread";
  }
  if (saw === undefined || louCard(one.proposal, saw, pressing.showing) === null) return "changed";
  if (saw.mark === one.saw) return null;
  // What it names itself, and every record its card's words were read from: a set that renames a customer moves the name of their conversation.
  const named = idsIn([one.proposal.ids, one.proposal.body, one.proposal.query, one.before, saw.before], new Set(saw.from));
  if (![...named].some((id) => ran.touched.has(id))) return "changed";
  // An earlier change of this press wrote a note, and that moved the mark: fine. A customer's text, a call or a
  // failed text that came while the set ran is none of its own doing, and this change would take it in unseen.
  const beside = cameIn.get(one.id);
  if (!alike(saw.outside, beside?.outside ?? null)) return "changed";
  // An entry of a list is held by a record that an earlier change of this press may well have touched. The entry
  // itself has to hold what it held when the press began, or what an earlier change of this press to that same
  // entry put there. Taken off, or not read when the press began, it is not what the card showed.
  if (saw.part !== null) {
    const began = beside?.part?.entry ?? null;
    const put = ran.left.get(recordOf(one.proposal));
    const due = began === null ? null : { ...began, ...Object.fromEntries(put ?? []) };
    if (louStable(saw.part.entry) !== louStable(due)) return "changed";
  }
  // A change that sets no field of a record of its own holds nothing to compare.
  const was = one.before ?? {};
  const now = saw.before ?? {};
  const left = ran.left.get(recordOf(one.proposal));
  const under = Object.hasOwn(LOU_BACK_UNDER, one.proposal.op) ? (LOU_BACK_UNDER[one.proposal.op] ?? {}) : {};
  for (const field of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (!Object.hasOwn(was, field) || !Object.hasOwn(now, field)) return "changed";
    // A thing with two names is compared under the one that holds the whole of it, where that one was read too.
    const whole = Object.hasOwn(under, field) ? under[field] : undefined;
    if (whole !== undefined && whole !== field && Object.hasOwn(was, whole) && Object.hasOwn(now, whole)) continue;
    const put = left?.has(field) === true;
    if (!alike(now[field], put ? left.get(field) : was[field])) return "changed";
  }
  return null;
}

/** Run what the database handed over, in the order Lou proposed it. */
async function run(rows: unknown, pressing: LouPressing): Promise<LouPressedSet> {
  if (!Array.isArray(rows)) return { outcome: "failed", results: [], waiting: [] };
  if (rows.length === 0) return { outcome: "gone", results: [], waiting: [] };
  const handed = rows.map((row) => keptOf(row));
  const ids = rows.map((row) => (isRecord(row) && isId(row.id) ? row.id : null));
  const leave = async (outcome: "changed" | "not_allowed" | "failed", status: number): Promise<LouPressedSet> => {
    for (const id of ids) if (id !== null) await finish(id, status, null, pressing);
    return { outcome, results: [], waiting: [] };
  };
  // One that cannot be read back whole stops them all: nothing of it is guessed.
  if (handed.includes(null)) return leave("changed", LOU_PRESS_STATUS.changed);
  const kept = (handed as Kept[]).toSorted((one, other) => one.place - other.place);

  let why: "changed" | "not_allowed" | null;
  const cameIn = new Map<string, Beside>();
  try {
    why = await stands(kept, pressing, cameIn);
  } catch (error) {
    pressing.onProblem?.("read", problemOf(error));
    return leave("failed", LOU_PRESS_STATUS.changed);
  }
  if (why !== null) return leave(why, why === "changed" ? LOU_PRESS_STATUS.changed : LOU_PRESS_STATUS.notAllowed);

  const took: (Ended | "left" | "changed" | "unread")[] = [];
  const ran: Ran = { touched: new Set<string>(), left: new Map<string, Map<string, unknown>>() };
  let currency: string | null = null;
  let stopped = false;
  for (const [index, one] of kept.entries()) {
    if (stopped) {
      took.push("left");
      continue;
    }
    // The first was read a moment ago with all the others. Each one after it is read again at its turn.
    if (index > 0) {
      let moved: "changed" | "unread" | null = "unread";
      try {
        if (index === 1) currency = await pressing.currency();
        moved = await turn(one, ran, currency, pressing, cameIn);
      } catch (error) {
        pressing.onProblem?.("read", problemOf(error));
      }
      if (moved !== null) {
        took.push(moved);
        stopped = true;
        continue;
      }
    }
    const request = louSentFor(one.proposal, one.id);
    const answer = request === null ? UNSENT : await sent(request, pressing);
    took.push(answer);
    if (answer.how !== "done") {
      stopped = true;
      continue;
    }
    for (const id of idsIn(one.proposal.ids)) ran.touched.add(id);
    const record = recordOf(one.proposal);
    const left = ran.left.get(record) ?? new Map<string, unknown>();
    for (const [field, value] of leaves(one.proposal)) left.set(field, value);
    ran.left.set(record, left);
  }
  const went = (index: number): boolean => {
    const answer = took[index];
    return typeof answer === "object" && answer.how === "done";
  };
  // The ways back are marked once the whole set has run: a later change of the set may have touched what an earlier one names.
  const ways = await waysBack(
    kept.filter((_one, index) => went(index)),
    pressing,
  );
  const results: LouPressed[] = [];
  for (const [index, one] of kept.entries()) {
    const answer = took[index] ?? UNSENT;
    if (answer === "left") {
      await finish(one.id, LOU_PRESS_STATUS.notRun, null, pressing);
      results.push({ id: one.id, outcome: "not_run", code: null, undo: false });
      continue;
    }
    if (answer === "changed" || answer === "unread") {
      // Nothing of it was sent. It is kept as not done, and said as the read before the first change says it.
      await finish(one.id, LOU_PRESS_STATUS.changed, null, pressing);
      results.push({ id: one.id, outcome: answer === "changed" ? "changed" : "failed", code: null, undo: false });
      continue;
    }
    const way = went(index) ? (ways.get(one.id) ?? null) : null;
    const recorded = await finish(one.id, answer.status, way, pressing);
    if (answer.how === "done") results.push({ id: one.id, outcome: "done", code: null, undo: recorded && way !== null });
    else if (answer.how === "refused") results.push({ id: one.id, outcome: "refused", code: answer.code, undo: false });
    else results.push({ id: one.id, outcome: "failed", code: null, undo: false });
  }
  return { outcome: stopped ? "stopped" : "done", results, waiting: [] };
}

/** Press for one proposal. Never throws. */
export async function louPressOne(typed: string, pressing: LouPressing): Promise<LouPressed> {
  // An id reads the same in capitals, as some apps write one. The database answers in small letters.
  const id = typed.toLowerCase();
  const none = (outcome: LouPressOutcome): LouPressed => ({ id, outcome, code: null, undo: false });
  if (!isId(id)) return none("gone");
  let rows: unknown;
  try {
    const answer = await pressing.db.rpc("api_lou_press", { p_id: id, p_company_id: pressing.companyId, p_user_id: pressing.userId });
    if (answer.error) {
      pressing.onProblem?.("press", "database");
      return none("failed");
    }
    rows = answer.data;
  } catch (error) {
    pressing.onProblem?.("press", problemOf(error));
    return none("failed");
  }
  // The database hands over the one that was named, or none. Anything else is a database this server does not know:
  // what it marked pressed is closed unrun.
  if (!Array.isArray(rows)) return none("failed");
  if (rows.length === 0) return none("gone");
  const [handed] = rows as unknown[];
  if (rows.length > 1 || !isRecord(handed) || handed.id !== id) {
    for (const row of rows as unknown[]) if (isRecord(row) && isId(row.id)) await finish(row.id, LOU_PRESS_STATUS.changed, null, pressing);
    return none("failed");
  }
  const pressed = await run(rows, pressing);
  const [one] = pressed.results;
  if (one !== undefined) return one.id === id ? one : none("failed");
  return none(pressed.outcome === "done" || pressed.outcome === "stopped" || pressed.outcome === "not_as_shown" ? "failed" : pressed.outcome);
}

/**
 * One press for the changes of a set that stay inside the crew. Never throws.
 *
 * `shown` is the proposals the person's screen held when they pressed. The database hands the
 * set over only when those are exactly the ones that wait, and otherwise marks nothing: a set
 * that lost a change since its card was drawn is not run as that card.
 */
export async function louPressSet(typedSet: string, typed: readonly string[], pressing: LouPressing): Promise<LouPressedSet> {
  const none = (outcome: LouPressedSet["outcome"], waiting: readonly string[] = []): LouPressedSet => ({ outcome, results: [], waiting });
  const set = typedSet.toLowerCase();
  const shown = typed.map((id) => (typeof id === "string" ? id.toLowerCase() : id));
  if (!isId(set)) return none("gone");
  if (shown.length === 0 || shown.length > LOU_PRESS_SET_MOST || !shown.every((id) => isId(id))) return none("not_as_shown");
  let rows: unknown;
  try {
    const answer = await pressing.db.rpc("api_lou_press_set", { p_set_id: set, p_company_id: pressing.companyId, p_user_id: pressing.userId, p_ids: [...shown] });
    if (answer.error) {
      pressing.onProblem?.("press", "database");
      return none("failed");
    }
    rows = answer.data;
  } catch (error) {
    pressing.onProblem?.("press", problemOf(error));
    return none("failed");
  }
  if (!Array.isArray(rows) || !rows.every((row) => isRecord(row) && typeof row.handed === "boolean")) return none("failed");
  if (rows.length === 0) return none("gone");
  const handed = rows.filter((row: Record<string, unknown>) => row.handed === true);
  if (handed.length === 0) {
    // Nothing was pressed. These are the ones that wait, so a screen can take away what is no longer there.
    const waiting = rows.map((row: Record<string, unknown>) => row.id);
    return waiting.every((id) => isId(id)) ? none("not_as_shown", waiting) : none("failed");
  }
  // Pressed and not pressed in one answer is a database this server does not know. What was pressed is closed, and nothing runs.
  if (handed.length !== rows.length) {
    for (const row of handed) if (isId(row.id)) await finish(row.id, LOU_PRESS_STATUS.changed, null, pressing);
    return none("failed");
  }
  // The database hands over what was named and nothing else. Anything else is closed unrun.
  const named = new Set(shown);
  const given = new Set(handed.map((row) => (isId(row.id) ? row.id.toLowerCase() : "")));
  if (handed.length !== named.size || given.size !== named.size || ![...given].every((id) => named.has(id))) {
    for (const row of handed) if (isId(row.id)) await finish(row.id, LOU_PRESS_STATUS.changed, null, pressing);
    return none("failed");
  }
  return run(handed, pressing);
}

/** The person says no to one that waits. True when it was theirs and waiting. Never throws. */
export async function louDismiss(typed: string, pressing: Pick<LouPressing, "db" | "companyId" | "userId" | "onProblem">): Promise<boolean> {
  const id = typed.toLowerCase();
  if (!isId(id)) return false;
  try {
    const answer = await pressing.db.rpc("api_lou_dismiss", { p_id: id, p_company_id: pressing.companyId, p_user_id: pressing.userId });
    if (answer.error) pressing.onProblem?.("dismiss", "database");
    return !answer.error && answer.data === true;
  } catch (error) {
    pressing.onProblem?.("dismiss", problemOf(error));
    return false;
  }
}

/** Put one change back, for the person who pressed it, within a day. Never throws. */
export async function louUndo(typed: string, pressing: LouPressing): Promise<{ outcome: LouUndoOutcome; code: string | null }> {
  const ended = (outcome: LouUndoOutcome, code: string | null = null) => ({ outcome, code });
  const id = typed.toLowerCase();
  if (!isId(id)) return ended("gone");
  let row: unknown;
  try {
    const answer = await pressing.db.rpc("api_lou_undo", { p_id: id, p_company_id: pressing.companyId, p_user_id: pressing.userId });
    if (answer.error) {
      pressing.onProblem?.("undo", "database");
      return ended("failed");
    }
    const rows: unknown = answer.data;
    if (!Array.isArray(rows) || rows.length > 1) return ended("failed");
    if (rows.length === 0) return ended("gone");
    [row] = rows;
  } catch (error) {
    pressing.onProblem?.("undo", problemOf(error));
    return ended("failed");
  }
  /** Say how the way back ended. Not taken, it can be asked for again. */
  const back = async (status: number | null): Promise<void> => {
    try {
      const answer = await pressing.db.rpc("api_lou_undone", { p_id: id, p_company_id: pressing.companyId, p_result_status: status });
      if (answer.error) pressing.onProblem?.("undone", "database");
    } catch (error) {
      pressing.onProblem?.("undone", problemOf(error));
    }
  };
  const way = isRecord(row) && row.id === id && isRecord(row.undo) ? row.undo : null;
  const proposal = way === null ? null : requestOf({ ...way, press: "crew_change", reaches: [], left_out: [], more: false });
  const saw = way === null ? null : way.saw;
  if (proposal === null || typeof saw !== "string" || !MARK.test(saw) || !proposal.op.startsWith("PATCH ")) {
    await back(LOU_PRESS_STATUS.changed);
    return ended("changed");
  }
  let why: "changed" | "not_allowed" | null;
  try {
    why = await stands([{ id, place: 1, saw, proposal, before: null }], pressing);
  } catch (error) {
    pressing.onProblem?.("read", problemOf(error));
    await back(LOU_PRESS_STATUS.changed);
    return ended("failed");
  }
  if (why !== null) {
    await back(why === "changed" ? LOU_PRESS_STATUS.changed : LOU_PRESS_STATUS.notAllowed);
    return ended(why);
  }
  const request = louSentFor(proposal, null);
  const answer = request === null ? UNSENT : await sent(request, pressing);
  await back(answer.status);
  if (answer.how === "unknown") return ended("failed");
  return answer.how === "done" ? ended("undone") : ended("refused", answer.code);
}
