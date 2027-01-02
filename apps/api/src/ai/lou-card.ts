/**
 * What a person reads before they press: one proposal of Lou's as a card (D267, D324).
 *
 * Every word on a card is the server's. The name of the change, the label of each field
 * and the name of each choice come from `lou-card-words.json`, in English and French. A
 * record is called by the name the server read for it as the person, a time and an amount
 * are written by the server, and words that go to a customer or into a record are shown
 * exactly as they would be sent. No id is on a card.
 *
 * A card that cannot say everything its request holds is no card. So a field the list has
 * no words for is not told to the model, a request that holds one is refused, and an
 * operation that needs one is not offered. The test beside this file pins both lists, so
 * they shrink on purpose and never grow by accident.
 *
 * What a card says is the whole truth or it is not said:
 * - What a field was is said only where the server knows all of it, as the app shows it.
 * - A text the server writes is not offered until a card can show its words.
 * - Two records never read alike, and each name stands alone, never joined into a run.
 * - A character nobody can see is written as its code.
 * - Nothing waits that no card could be made of: the tool tries the card before it keeps
 *   a request.
 */
import type { MemberRole } from "@loonext/shared";

import words from "./lou-card-words.json";
import { louShown } from "./lou-facts";
import type { LouShowing } from "./lou-facts";
import { LOU_SERVER_SETS, louOperation, louOperationsFor, louRequestShape } from "./lou-operations";
import type { LouOperation, LouPress, LouReach } from "./lou-operations";
import { LOU_ONE_THING, louFieldTable, louIsCustomerOf, louPathTables } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";

type Pair = readonly [string, string];
type Pairs = Readonly<Record<string, Pair>>;

interface CardWords {
  readonly operations: Pairs;
  /** What the second and later ids of a path are called: the tag of "take a tag off a task". */
  readonly ids: Pairs;
  readonly fields: Pairs;
  /** By operation and field, where a field's name means something else there. */
  readonly fieldsOf: Pairs;
  readonly values: Readonly<Record<string, Pairs>>;
  readonly valuesOf: Readonly<Record<string, Pairs>>;
  readonly reaches: Readonly<Record<LouReach, Pair>>;
  /** What a record is called where its name is made of others: "Text to {who}". */
  readonly names: Readonly<Record<"textTo" | "quoteFor" | "paymentTo" | "callWith" | "timeOffFor" | "daysThrough" | "noWords" | "noWordsNote" | "noWordsComment" | "onTask" | "inConversation" | "roleOwner" | "roleAdmin" | "roleMember" | "roleReadOnly" | "roleBookkeeper" | "leftCrew", Pair>>;
  readonly says: Readonly<Record<"yes" | "no" | "nothing" | "nobody" | "lous" | "leftOut" | "more" | "hidden", Pair>>;
  /** What else a change does that its lines do not say, by operation, in the app's own words for it. */
  readonly also: Pairs;
}

export const LOU_CARD_WORDS: CardWords = words as unknown as CardWords;

const AT: Readonly<Record<LouShowing["locale"], 0 | 1>> = { en: 0, fr: 1 };

function own<T>(of: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(of, key) ? of[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * How a field's value is written for a person.
 *
 * - `words`: text as it would be sent or saved, shown exactly.
 * - `record`, `records`: the name the server read for each id.
 * - `choice`: one of a written list, each with its own name.
 * - `yes_no`, `number`, `amount`, `time`, `day`: written by the server.
 */
export type LouCardKind = "words" | "word_list" | "record" | "records" | "choice" | "yes_no" | "number" | "amount" | "time" | "day";

/** The alternatives a JSON Schema node names, or null where it names none. */
function eitherOf(shape: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(shape.anyOf)) return shape.anyOf;
  return Array.isArray(shape.oneOf) ? shape.oneOf : null;
}

/** A node whose type is "this or nothing" in one line, as that one type. Null where it names several. */
function oneType(node: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(node.type)) return node;
  const real = node.type.filter((one) => one !== "null");
  if (real.length !== 1) return null;
  const listed = Array.isArray(node.enum) ? { enum: node.enum.filter((one) => one !== null) } : {};
  return { ...node, ...listed, type: real[0] };
}

/** A JSON Schema node with "or nothing" taken off. Null where it is several things at once. */
function bare(shape: unknown): Record<string, unknown> | null {
  if (!isRecord(shape)) return null;
  const either = eitherOf(shape);
  if (either === null) return oneType(shape);
  const real = either.filter((one) => !(isRecord(one) && one.type === "null"));
  return real.length === 1 && isRecord(real[0]) ? oneType(real[0]) : null;
}

const isId = (shape: Record<string, unknown>): boolean => shape.type === "string" && shape.format === "uuid";

/** What each entry of a list of words holds them under. */
const LIST_WORDS = "text";

/** An entry that is its words and nothing else Lou could write: all of it can be shown as those words. */
function isWordsOnly(shape: unknown): boolean {
  const node = bare(shape);
  if (node === null || node.type !== "object" || !isRecord(node.properties)) return false;
  const inner = bare(node.properties[LIST_WORDS]);
  return Object.keys(node.properties).length === 1 && inner?.type === "string" && inner.format === undefined && !Array.isArray(inner.enum);
}

/** The choices a schema node allows, as the words a request would hold. Null where it is no list of choices. */
function choices(shape: Record<string, unknown>): string[] | null {
  if (Array.isArray(shape.enum)) return shape.enum.map(String);
  if (Object.hasOwn(shape, "const") && (typeof shape.const === "string" || typeof shape.const === "boolean")) return [String(shape.const)];
  return null;
}

function valueNames(op: string, field: string): Pairs | undefined {
  return own(LOU_CARD_WORDS.valuesOf, `${op} ${field}`) ?? own(LOU_CARD_WORDS.values, field);
}

/** How a field is shown, by what the route's schema says it takes. Null where a card cannot show it. */
function kindOf(op: string, field: string, shape: unknown): LouCardKind | null {
  const node = bare(shape);
  if (node === null) return null;
  const table = louFieldTable(field, op);
  if (isId(node)) return table === undefined ? null : "record";
  if (node.type === "array") {
    if (isWordsOnly(node.items)) return "word_list";
    return table !== undefined && isRecord(node.items) && isId(node.items) ? "records" : null;
  }
  const listed = choices(node);
  if (listed !== null) {
    // Yes alone, or no alone, is still yes or no. Any other list needs a name for every choice.
    if (listed.every((one) => one === "true" || one === "false") && valueNames(op, field) === undefined) return "yes_no";
    const names = valueNames(op, field);
    return names !== undefined && listed.every((one) => Object.hasOwn(names, one)) ? "choice" : null;
  }
  if (node.type === "boolean") {
    // Yes and no answer a label that asks a question. Where the label names a thing, each of the two has a name of its own.
    const names = valueNames(op, field);
    if (names === undefined) return "yes_no";
    return Object.hasOwn(names, "true") && Object.hasOwn(names, "false") ? "choice" : null;
  }
  if (node.type === "integer" || node.type === "number") return field.endsWith("_cents") ? "amount" : "number";
  if (node.type !== "string") return null;
  if (node.format === "date-time") return "time";
  if (node.format === "date") return "day";
  return "words";
}

function labelPair(op: string, field: string): Pair | undefined {
  return own(LOU_CARD_WORDS.fieldsOf, `${op} ${field}`) ?? own(LOU_CARD_WORDS.fields, field);
}

/** What a card can and cannot show of one operation. */
export interface LouCardFields {
  /** Each field a card can show, and how. */
  readonly shown: ReadonlyMap<string, LouCardKind>;
  /** Fields the route takes that a card has no way to show yet, by name. */
  readonly unshown: readonly string[];
  /** Whether the operation can be proposed at all: every field it needs can be shown, and every id of its path named. */
  readonly offered: boolean;
}

/** The ways a body may be put together: one, or each of the alternatives a route takes. */
function variants(shape: Record<string, unknown> | null): Record<string, unknown>[] {
  if (shape === null) return [];
  return (eitherOf(shape) ?? [shape]).filter((one): one is Record<string, unknown> => isRecord(one));
}

/**
 * Operations that text a customer words the server writes, now or by themselves later: a
 * quote, a request for a payment, a link to photos, the same text again, a quote's own
 * reminders, the texts a change to a task offers. The words, who gets them and the amount are not in the request, so a card
 * cannot put them in view. They are not offered until the read that comes with the press
 * hands them to the card.
 */
export const LOU_SENDS_THE_SERVERS_WORDS: readonly string[] = [
  "POST /v1/tasks/:id/photos/send",
  "POST /v1/messages/:id/retry",
  "POST /v1/payment-requests/:id/remind",
  "POST /v1/conversations/:id/payment-requests",
  "POST /v1/quotes/:id/send",
  "POST /v1/quotes/:id/remind",
  "POST /v1/quotes/:id/reminders",
  "POST /v1/scheduled-messages/send",
];

/**
 * Fields a card shows whatever the request changes: a text that waits goes out with its
 * words, so a request that only moves its time is shown with the words as they are saved.
 * Where the request does not hold one, the card takes it from the record, and is no card
 * without it.
 */
export const LOU_SHOWN_WITH: Readonly<Record<string, readonly string[]>> = {
  "PATCH /v1/scheduled-messages/:id": ["body"],
};

/**
 * Fields a card says whether or not the request holds them. Taking somebody off the team
 * always says who gets their open work, and says "Nobody" where the request names nobody.
 */
export const LOU_ALWAYS_SAID: Readonly<Record<string, readonly string[]>> = {
  "DELETE /v1/members/:id": ["reassign_to"],
};

/**
 * Operations whose card needs something the server cannot read for it yet. A text that
 * waits can carry files, and a new time sends those too: until a card can name them,
 * changing one is the person's to do in the app. Lou is not told of these, a request for
 * one is refused when it is proposed, and nothing is read for its card.
 */
export const LOU_CARD_NOT_YET: readonly string[] = ["PATCH /v1/scheduled-messages/:id"];

function fieldsOf(operation: LouOperation): LouCardFields {
  const shape = louRequestShape(operation);
  const shown = new Map<string, LouCardKind>();
  const unshown = new Set<string>();
  let offered = Object.hasOwn(LOU_CARD_WORDS.operations, operation.op) && !LOU_SENDS_THE_SERVERS_WORDS.includes(operation.op);
  const path = louPathTables(operation.op);
  // The first id is what the card is about. Each one after it is a line, and needs a word.
  if (path.some((one, at) => (one.table === null && one.held === null) || (at > 0 && !Object.hasOwn(LOU_CARD_WORDS.ids, one.name)))) offered = false;
  for (const part of [shape.body, shape.query]) {
    const ways = variants(part);
    for (const way of ways) {
      for (const [field, inner] of Object.entries(isRecord(way.properties) ? way.properties : {})) {
        const kind = labelPair(operation.op, field) === undefined ? null : kindOf(operation.op, field, inner);
        if (kind === null) unshown.add(field);
        else shown.set(field, kind);
      }
    }
    // At least one way of putting it together must need only what can be shown.
    const needed = (way: Record<string, unknown>): string[] => (Array.isArray(way.required) ? way.required.map(String) : []);
    if (ways.length > 0 && !ways.some((way) => needed(way).every((field) => shown.has(field) && !unshown.has(field)))) offered = false;
    // A PUT sets the whole of something, so what it leaves out is cleared. One that may
    // leave a field out is not offered until the server fills in what is stored (D324).
    const mayLeaveOut = (way: Record<string, unknown>): boolean => Object.keys(isRecord(way.properties) ? way.properties : {}).some((field) => !needed(way).includes(field));
    if (operation.op.startsWith("PUT ") && part === shape.body && ways.some(mayLeaveOut)) offered = false;
  }
  for (const field of unshown) shown.delete(field);
  return { shown, unshown: [...unshown].toSorted(), offered };
}

const FIELDS = new WeakMap<LouOperation, LouCardFields>();

/** What a card can show of an operation. Worked out once for each. */
export function louCardFields(operation: LouOperation): LouCardFields {
  const before = FIELDS.get(operation);
  if (before !== undefined) return before;
  const made = fieldsOf(operation);
  FIELDS.set(operation, made);
  return made;
}

/**
 * The operations somebody with this role may have Lou propose: theirs to do, and ones a
 * card can show whole. The others are the person's to do in the app until a card can.
 */
export function louProposable(role: MemberRole): LouOperation[] {
  return louOperationsFor(role).filter((operation) => louCardFields(operation).offered && !LOU_CARD_NOT_YET.includes(operation.op));
}

/** Names for a card that is only tried, never shown: each record gets a name of its own. */
function anyNames(): LouNames {
  const given = new Map<string, string>();
  return {
    get(id) {
      const name = given.get(id) ?? `record ${given.size + 1}`;
      given.set(id, name);
      return { name, which: null, quoted: false };
    },
  };
}

/**
 * Why a request the route would take is still not proposed, in words for the model, or
 * null where a card can be made of it. The words name fields of the route, never a value.
 *
 * The last check makes the card itself, with a name for every record and a currency, so
 * that nothing is kept that nobody could be shown: whatever stops a card for a reason that
 * is in the request stops it here, while Lou can still write it another way.
 */
/** What Lou is told of a change no card can show whole: nothing Lou can mend, so the person hears it. */
export const LOU_CARD_NOT_IN_FULL = "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.";

export function louCardRefusal(proposal: LouProposal): string | null {
  const operation = louOperation(proposal.op);
  if (operation === undefined || !louCardFields(operation).offered || LOU_CARD_NOT_YET.includes(operation.op)) return LOU_CARD_NOT_IN_FULL;
  const unshown = [...new Set([...louCardUnshown(operation, proposal.body, proposal.query), ...proposal.leftOut.filter((field) => !louCardFields(operation).shown.has(field))])].toSorted();
  if (unshown.length > 0) return `Loonext cannot show these fields to the person yet, so leave them out or leave the change to the person: ${unshown.join(", ")}.`;
  // What the card takes from the record stands in here: only what the request itself holds is tried.
  const before = Object.fromEntries((own(LOU_SHOWN_WITH, proposal.op) ?? []).map((field) => [field, "saved"]));
  if (louCard(proposal, { names: anyNames(), before, currency: "cad" }, { timezone: "UTC", locale: "en", now: new Date(0) }) === null) {
    return "Loonext cannot show this change to the person as it is written, so it was not kept. Ask actions what the operation takes.";
  }
  return null;
}

/** The fields of a request that a card cannot show, by name. Empty where it can show all of it. */
export function louCardUnshown(operation: LouOperation, body: unknown, query: unknown = null): string[] {
  const { shown } = louCardFields(operation);
  const held = [...said(operation.op, "body", body), ...said(operation.op, "query", query)].map(([field]) => field);
  return [...new Set(held.filter((field) => !shown.has(field)))].toSorted();
}

/**
 * The fields of one part of a request that are the change, each with its value. What the
 * server writes itself there is not the change and is on no card: the check of the
 * request holds it to the one value the server writes.
 */
function said(op: string, part: "body" | "query", held: unknown): [string, unknown][] {
  const sets = own(LOU_SERVER_SETS, op);
  const servers = sets?.in === part ? sets.names : [];
  return Object.entries(isRecord(held) ? held : {}).filter(([field]) => !servers.includes(field));
}

/**
 * A request's shape without the fields a card cannot show, so that the model is told only
 * of what it can propose.
 */
export function louCardShape(shape: Record<string, unknown> | null, operation: LouOperation): Record<string, unknown> | null {
  if (shape === null) return null;
  const { unshown } = louCardFields(operation);
  const gone = new Set(unshown);
  const trimmed = (way: Record<string, unknown>): Record<string, unknown> => {
    const kept: Record<string, unknown> = { ...way };
    if (isRecord(way.properties)) kept.properties = Object.fromEntries(Object.entries(way.properties).filter(([field]) => !gone.has(field)));
    if (Array.isArray(way.required)) kept.required = way.required.filter((field) => !gone.has(String(field)));
    return kept;
  };
  for (const key of ["anyOf", "oneOf"] as const) {
    const either = shape[key];
    if (Array.isArray(either)) return { ...shape, [key]: either.map((way) => (isRecord(way) ? trimmed(way) : way)) };
  }
  return trimmed(shape);
}

/** One line of a card: what is set, to what, and what it was where the server knows the whole of that. */
/** One value on a card: a record by what it is called, or a value as a person reads it. */
export interface LouCardValue {
  readonly text: string;
  /**
   * Of a record: which one it is among others of its name, as the server read it: a number, a
   * time, the line it is on. A screen shows it beside the name and never as part of it, so no
   * name can be typed to look like another record's. Null for a value that is no record, and
   * for a kind of record that has nothing of the sort.
   */
  readonly which: string | null;
  /** Of a record: its name is somebody's own words cut short, so a screen shows it as a quotation. */
  readonly quoted: boolean;
}

export interface LouCardLine {
  readonly label: string;
  /** One entry for a value, and one for each record of a list. A screen never joins them into one run of words. */
  readonly now: readonly LouCardValue[];
  /** What it was, said only where that is the whole truth as the app shows it. Null where it is not known. */
  readonly was: readonly LouCardValue[] | null;
  /** Words as they would be sent or saved. A screen shows them whole, as a quotation. */
  readonly words: boolean;
  /** Shown because it goes with the change, as the record holds it: the request does not set it. */
  readonly kept: boolean;
}

export interface LouCard {
  /** What the change is: "Change a task". */
  readonly title: string;
  /** The record it is about, by name. Null where it makes something new or is about none. */
  readonly about: LouCardValue | null;
  readonly lines: readonly LouCardLine[];
  /** How a customer can hear of it although it is no text, one sentence each. */
  readonly hears: readonly string[];
  /** What the person should know beside: something was not copied, not every record is covered, a character cannot be seen. */
  readonly notes: readonly string[];
  /** What a screen writes under the words this request sets, which Lou wrote. Null where it sets none. */
  readonly written: string | null;
  readonly press: LouPress;
}

/** What each record is called, by its id. Two records on one card must not read alike: the name says what tells them apart. */
/** What a record is called, as the server read it for the person. */
export interface LouCalled {
  readonly name: string;
  /** Which one it is among others of its name. Null where its kind has nothing of the sort. */
  readonly which: string | null;
  /** The name is somebody's own words cut short. */
  readonly quoted: boolean;
}

export interface LouNames {
  get(id: string): LouCalled | undefined;
}

/** What the server read for a card, as the person. */
export interface LouSeen {
  readonly names: LouNames;
  /** The record the request changes, as it stands now, by the fields' own names. Null where none was read. */
  readonly before: Readonly<Record<string, unknown>> | null;
  /** The workspace's currency, for an amount whose record names none. */
  readonly currency: string | null;
}

/** A card could not be made, so the proposal is not shown and cannot be pressed. */
class NoCardError extends Error {
  constructor() {
    super("no card");
    this.name = "NoCardError";
  }
}

/**
 * A character nobody can see, or one that turns the words around it: whatever a screen is
 * told to leave out, a character that only directs the ones beside it, a control character,
 * a line or paragraph separator, a blank braille cell.
 */
const UNSEEN = /\r\n|[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Zl}\p{Zp}\u2800]/gu;
const BEFORE_A_JOINER = /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*$/u;
const AFTER_A_JOINER = /^\p{Extended_Pictographic}/u;

/**
 * Words as a person can read them whole: each character that cannot be seen is written
 * as its code in brackets. A line break and a tab stay, and so does what makes one
 * picture out of several: the joiner between two of them, and the mark that asks for a
 * picture in colour.
 */
export function louMarked(text: string): string {
  return text.replaceAll(UNSEEN, (one: string, at: number) => {
    if (one === "\n" || one === "\r\n" || one === "\t" || one === "\uFE0F") return one;
    if (one === "\u200D" && BEFORE_A_JOINER.test(text.slice(0, at)) && AFTER_A_JOINER.test(text.slice(at + 1))) return one;
    return `[U+${(one.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`;
  });
}

/**
 * What a name reads as: the same letters however they were typed, with nothing unseen,
 * one space where there were several, and capitals as small letters. Two names that read
 * alike are one name to a person, whatever the bytes say.
 */
export function louReadsAs(name: string): string {
  return name.normalize("NFKC").replaceAll(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, "").replaceAll(/\s+/gu, " ").trim().toLowerCase();
}

const isCurrency = (one: unknown): one is string => typeof one === "string" && /^[a-z]{3}$/iu.test(one);

/**
 * The card of one proposal, or null where the server cannot say everything it holds:
 * a field with no words, a record with no name read for it, two records of one kind that
 * read alike in their name and in what tells them apart,
 * an amount with no currency.
 */
export function louCard(proposal: LouProposal, seen: LouSeen, showing: LouShowing): LouCard | null {
  const operation = louOperation(proposal.op);
  if (operation === undefined) return null;
  const at = AT[showing.locale];
  const fields = louCardFields(operation);
  const title = own(LOU_CARD_WORDS.operations, proposal.op)?.[at];
  // Each of these stops a card by itself. They are asked first so that the reason is plain.
  if (title === undefined || !fields.offered) return null;
  if (louCardUnshown(operation, proposal.body, proposal.query).length > 0) return null;
  const { says } = LOU_CARD_WORDS;
  const body = isRecord(proposal.body) ? proposal.body : {};
  const { before } = seen;
  const groups = own(LOU_ONE_THING, proposal.op) ?? [];
  const path = louPathTables(proposal.op);

  let hidden = false;
  const readable = (text: string): string => {
    const marked = louMarked(text);
    if (marked !== text) hidden = true;
    return marked;
  };
  const plain = (text: string): LouCardValue => ({ text, which: null, quoted: false });
  // Two records of one kind never read alike on a card, in their name and in what tells them apart: a person
  // could not tell which is merged into which. A conversation is called by its customer, so across kinds the
  // same name is the same person.
  const called = new Map<string, string>();
  const named = (id: unknown, table: string | null | undefined): LouCardValue => {
    const record = typeof id === "string" ? seen.names.get(id) : undefined;
    if (typeof id !== "string" || record === undefined || louReadsAs(record.name) === "" || table === null || table === undefined) throw new NoCardError();
    const as = `${table} ${louReadsAs(record.name)}\n${louReadsAs(record.which ?? "")}`;
    const other = called.get(as);
    if (other !== undefined && other !== id) throw new NoCardError();
    called.set(as, id);
    return { text: readable(record.name), which: record.which === null ? null : readable(record.which), quoted: record.quoted };
  };

  /** One value as a person reads it, in the currency given where it is an amount. */
  const written = (field: string, kind: LouCardKind, value: unknown, currency: () => string): LouCardValue[] => {
    const table = louFieldTable(field, proposal.op);
    const empty = [plain((table === "profiles" ? says.nobody : says.nothing)[at])];
    if (kind === "word_list") {
      // Each entry's words, in the order written. An entry with none, or a list of none, is no card.
      if (!Array.isArray(value) || value.length === 0) throw new NoCardError();
      return value.map((entry: unknown) => {
        const text = isRecord(entry) ? entry[LIST_WORDS] : undefined;
        if (typeof text !== "string" || text.trim() === "") throw new NoCardError();
        return plain(readable(text));
      });
    }
    if (value === null || value === undefined) return empty;
    if (kind === "record") return [named(value, table)];
    if (kind === "records") {
      if (!Array.isArray(value)) throw new NoCardError();
      // The route keeps each record once, so the card names each once.
      return value.length === 0 ? empty : [...new Set(value)].map((one) => named(one, table));
    }
    if (kind === "yes_no") {
      if (typeof value !== "boolean") throw new NoCardError();
      return [plain((value ? says.yes : says.no)[at])];
    }
    if (kind === "amount" || kind === "number") {
      if (typeof value !== "number") throw new NoCardError();
      return [plain(kind === "amount" ? louShown(value, showing, "amount_cents", { currency: currency() }) : louShown(value, showing))];
    }
    if (kind === "choice") {
      // A choice can be a word or yes and no: each has a name of its own.
      // The words "true" and "false" are not a yes and a no: only the values themselves have those names.
      const isWord = typeof value === "string" && value !== "true" && value !== "false";
      const name = typeof value === "boolean" || isWord ? own(valueNames(proposal.op, field) ?? {}, String(value))?.[at] : undefined;
      if (name === undefined) throw new NoCardError();
      return [plain(name)];
    }
    if (typeof value !== "string") throw new NoCardError();
    if (kind === "words") return value === "" ? empty : [plain(readable(value))];
    return [plain(louShown(value, showing))];
  };

  /** The currency an amount is set in: the request's own, the record's, the workspace's. */
  const nowIn = (): string => {
    const its = [body.currency, before?.currency, seen.currency].find(isCurrency);
    if (its === undefined) throw new NoCardError();
    return its;
  };
  /** The currency an amount was in: the record's own, and no other. */
  const wasIn = (): string => {
    if (!isCurrency(before?.currency)) throw new NoCardError();
    return before.currency;
  };

  /**
   * What a field was, or null where the server does not know the whole of it. A thing
   * with two names was whatever either name held: a list of people before the first of
   * them, a day or a time. A customer that is not on the record can still be its
   * conversation's, so "nothing" is not said of it.
   */
  const wasOf = (field: string): readonly LouCardValue[] | null => {
    if (before === null) return null;
    const one = (name: string): readonly LouCardValue[] | null => {
      const kind = fields.shown.get(name);
      if (kind === undefined || !Object.hasOwn(before, name)) return null;
      try {
        return written(name, kind, before[name], wasIn);
      } catch (error) {
        if (error instanceof NoCardError) return null;
        throw error;
      }
    };
    const group = groups.find((names) => names.includes(field));
    if (group !== undefined) {
      const list = group.find((name) => fields.shown.get(name) === "records");
      if (list !== undefined) return one(list);
      // "Send now" is something to do, not something the record holds: the time is what it was.
      const states = group.filter((name) => !["choice", "yes_no"].includes(fields.shown.get(name) ?? ""));
      if (!states.includes(field) || states.some((name) => !fields.shown.has(name) || !Object.hasOwn(before, name))) return null;
      const held = states.filter((name) => before[name] !== null && before[name] !== undefined);
      return held.length > 1 ? null : one(held[0] ?? field);
    }
    const record = path.at(-1)?.table ?? null;
    if (record !== null && louIsCustomerOf(record, field) && (before[field] === null || before[field] === undefined)) return null;
    return one(field);
  };

  try {
    const [first, ...rest] = path;
    const about = first === undefined ? null : named(proposal.ids[first.name], first.table);
    const lines: LouCardLine[] = rest.map((one) => {
      const label = own(LOU_CARD_WORDS.ids, one.name)?.[at];
      if (label === undefined) throw new NoCardError();
      // An entry of a list is of no table: it is one of that list's, and read as such beside another of them.
      return { label, now: [named(proposal.ids[one.name], one.held === null ? one.table : `${one.held.table}.${one.held.column}`)], was: null, words: false, kept: false };
    });
    const held = [...said(proposal.op, "body", body), ...said(proposal.op, "query", proposal.query)];
    for (const [field, value] of held) {
      const kind = fields.shown.get(field);
      const label = labelPair(proposal.op, field)?.[at];
      if (kind === undefined || label === undefined) throw new NoCardError();
      lines.push({ label, now: written(field, kind, value, nowIn), was: wasOf(field), words: kind === "word_list" || (kind === "words" && typeof value === "string" && value !== ""), kept: false });
    }
    for (const field of own(LOU_ALWAYS_SAID, proposal.op) ?? []) {
      if (held.some(([name]) => name === field)) continue;
      const kind = fields.shown.get(field);
      const label = labelPair(proposal.op, field)?.[at];
      if (kind === undefined || label === undefined) throw new NoCardError();
      // Nothing is said for it in the request, and the card says that in words.
      lines.push({ label, now: written(field, kind, null, nowIn), was: null, words: false, kept: false });
    }
    for (const field of own(LOU_SHOWN_WITH, proposal.op) ?? []) {
      if (Object.hasOwn(body, field)) continue;
      const label = labelPair(proposal.op, field)?.[at];
      const saved = before?.[field];
      if (fields.shown.get(field) !== "words" || label === undefined || typeof saved !== "string" || saved === "") throw new NoCardError();
      lines.push({ label, now: [plain(readable(saved))], was: null, words: true, kept: true });
    }
    const notes: string[] = [];
    const also = own(LOU_CARD_WORDS.also, proposal.op)?.[at];
    if (also !== undefined) notes.push(also);
    // What comes with one field of a change, said only where the request sets that field.
    for (const [field] of held) {
      const withIt = own(LOU_CARD_WORDS.also, `${proposal.op} ${field}`)?.[at];
      if (withIt !== undefined) notes.push(withIt);
    }
    if (proposal.leftOut.length > 0) {
      const labels = proposal.leftOut.map((field) => {
        const label = labelPair(proposal.op, field)?.[at];
        if (label === undefined) throw new NoCardError();
        return label;
      });
      notes.push(`${says.leftOut[at]} ${labels.join(", ")}`);
    }
    if (proposal.more) notes.push(says.more[at]);
    if (hidden) notes.push(says.hidden[at]);
    return {
      title,
      about,
      lines,
      hears: proposal.reaches.map((reach) => LOU_CARD_WORDS.reaches[reach][at]),
      notes,
      written: lines.some((line) => line.words && !line.kept) ? says.lous[at] : null,
      press: proposal.press,
    };
  } catch (error) {
    if (error instanceof NoCardError) return null;
    throw error;
  }
}
