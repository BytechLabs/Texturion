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
 */
import type { MemberRole } from "@loonext/shared";

import words from "./lou-card-words.json";
import { louShown } from "./lou-facts";
import type { LouShowing } from "./lou-facts";
import { louOperation, louOperationsFor, louRequestShape } from "./lou-operations";
import type { LouOperation, LouPress, LouReach } from "./lou-operations";
import { louFieldTable, louPathTables } from "./lou-proposals";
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
  readonly says: Readonly<Record<"yes" | "no" | "nothing" | "nobody" | "lous" | "leftOut" | "more", Pair>>;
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
export type LouCardKind = "words" | "record" | "records" | "choice" | "yes_no" | "number" | "amount" | "time" | "day";

/** The alternatives a JSON Schema node names, or null where it names none. */
function eitherOf(shape: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(shape.anyOf)) return shape.anyOf;
  return Array.isArray(shape.oneOf) ? shape.oneOf : null;
}

/** A JSON Schema node with "or nothing" taken off. Null where it is several things at once. */
function bare(shape: unknown): Record<string, unknown> | null {
  if (!isRecord(shape)) return null;
  const either = eitherOf(shape);
  if (either === null) return shape;
  const real = either.filter((one) => !(isRecord(one) && one.type === "null"));
  return real.length === 1 && isRecord(real[0]) ? real[0] : null;
}

const isId = (shape: Record<string, unknown>): boolean => shape.type === "string" && shape.format === "uuid";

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
  if (node.type === "array") return table !== undefined && isRecord(node.items) && isId(node.items) ? "records" : null;
  const listed = choices(node);
  if (listed !== null) {
    // Yes alone, or no alone, is still yes or no. Any other list needs a name for every choice.
    if (listed.every((one) => one === "true" || one === "false") && valueNames(op, field) === undefined) return "yes_no";
    const names = valueNames(op, field);
    return names !== undefined && listed.every((one) => Object.hasOwn(names, one)) ? "choice" : null;
  }
  if (node.type === "boolean") return "yes_no";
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

function fieldsOf(operation: LouOperation): LouCardFields {
  const shape = louRequestShape(operation);
  const shown = new Map<string, LouCardKind>();
  const unshown = new Set<string>();
  let offered = Object.hasOwn(LOU_CARD_WORDS.operations, operation.op);
  const path = louPathTables(operation.op);
  // The first id is what the card is about. Each one after it is a line, and needs a word.
  if (path.some((one, at) => one.table === null || (at > 0 && !Object.hasOwn(LOU_CARD_WORDS.ids, one.name)))) offered = false;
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
  return louOperationsFor(role).filter((operation) => louCardFields(operation).offered);
}

/**
 * Why a request the route would take is still not proposed, in words for the model, or
 * null where a card can show all of it. The words name fields of the route, never a value.
 */
export function louCardRefusal(proposal: Pick<LouProposal, "op" | "body" | "query">): string | null {
  const operation = louOperation(proposal.op);
  if (operation === undefined || !louCardFields(operation).offered) return "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.";
  const unshown = louCardUnshown(operation, proposal.body, proposal.query);
  if (unshown.length === 0) return null;
  return `Loonext cannot show these fields to the person yet, so leave them out or leave the change to the person: ${unshown.join(", ")}.`;
}

/** The fields of a request that a card cannot show, by name. Empty where it can show all of it. */
export function louCardUnshown(operation: LouOperation, body: unknown, query: unknown = null): string[] {
  const { shown } = louCardFields(operation);
  const held = [...(isRecord(body) ? Object.keys(body) : []), ...(isRecord(query) ? Object.keys(query) : [])];
  return [...new Set(held.filter((field) => !shown.has(field)))].toSorted();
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

/** One line of a card: what is set, to what, and what it was where the server read that. */
export interface LouCardLine {
  readonly label: string;
  readonly now: string;
  readonly was: string | null;
  /** Words as they would be sent or saved. A screen shows them whole, as a quotation, with `written` under them. */
  readonly words: boolean;
}

export interface LouCard {
  /** What the change is: "Change a task". */
  readonly title: string;
  /** The record it is about, by name. Null where it makes something new or is about none. */
  readonly about: string | null;
  readonly lines: readonly LouCardLine[];
  /** How a customer can hear of it although it is no text, one sentence each. */
  readonly hears: readonly string[];
  /** What the person should know beside: something was not copied, or not every record is covered. */
  readonly notes: readonly string[];
  /** What a screen writes under words Lou wrote, or null where the card holds none. */
  readonly written: string | null;
  readonly press: LouPress;
}

/** What the server read for a card, as the person. */
export interface LouSeen {
  /** What each record a request names is called, by its id. */
  readonly names: ReadonlyMap<string, string>;
  /** The record the request changes, as it stands now. Null where none was read. */
  readonly before: Readonly<Record<string, unknown>> | null;
  /** The workspace's currency, for an amount whose request names none. */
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
 * The card of one proposal, or null where the server cannot say everything it holds:
 * a field with no words, a record with no name read for it, an amount with no currency.
 */
export function louCard(proposal: LouProposal, seen: LouSeen, showing: LouShowing): LouCard | null {
  const operation = louOperation(proposal.op);
  if (operation === undefined) return null;
  const at = AT[showing.locale];
  const fields = louCardFields(operation);
  const title = own(LOU_CARD_WORDS.operations, proposal.op)?.[at];
  if (title === undefined || !fields.offered) return null;
  if (louCardUnshown(operation, proposal.body, proposal.query).length > 0) return null;
  const { says } = LOU_CARD_WORDS;
  const named = (id: unknown): string => {
    const name = typeof id === "string" ? seen.names.get(id) : undefined;
    if (name === undefined || name.trim() === "") throw new NoCardError();
    return name;
  };
  const body = isRecord(proposal.body) ? proposal.body : {};
  const currency = (): string => {
    const its = [body.currency, seen.before?.currency, seen.currency].find((one) => typeof one === "string" && /^[a-z]{3}$/iu.test(one));
    if (typeof its !== "string") throw new NoCardError();
    return its;
  };

  /** One value as a person reads it. */
  const written = (field: string, kind: LouCardKind, value: unknown): string => {
    const person = louFieldTable(field, proposal.op) === "profiles";
    const empty = (person ? says.nobody : says.nothing)[at];
    if (value === null || value === undefined) return empty;
    if (kind === "record") return named(value);
    if (kind === "records") {
      if (!Array.isArray(value)) throw new NoCardError();
      // The route keeps each record once, so the card names each once.
      return value.length === 0 ? empty : [...new Set(value)].map(named).join(", ");
    }
    if (kind === "yes_no") {
      if (typeof value !== "boolean") throw new NoCardError();
      return (value ? says.yes : says.no)[at];
    }
    if (kind === "amount" || kind === "number") {
      if (typeof value !== "number") throw new NoCardError();
      return kind === "amount" ? louShown(value, showing, "amount_cents", { currency: currency() }) : louShown(value, showing);
    }
    // What is left is written as words: a choice by its name, a time or a day by the server, words as they are.
    if (typeof value !== "string") throw new NoCardError();
    if (kind === "choice") {
      const name = own(valueNames(proposal.op, field) ?? {}, value)?.[at];
      if (name === undefined) throw new NoCardError();
      return name;
    }
    if (kind === "words") return value === "" ? empty : value;
    return louShown(value, showing);
  };

  try {
    const path = louPathTables(proposal.op);
    const [first, ...rest] = path;
    const about = first === undefined ? null : named(proposal.ids[first.name]);
    const lines: LouCardLine[] = rest.map((one) => {
      const label = own(LOU_CARD_WORDS.ids, one.name)?.[at];
      if (label === undefined) throw new NoCardError();
      return { label, now: named(proposal.ids[one.name]), was: null, words: false };
    });
    const held = [...Object.entries(body), ...Object.entries(isRecord(proposal.query) ? proposal.query : {})];
    for (const [field, value] of held) {
      const kind = fields.shown.get(field);
      const label = labelPair(proposal.op, field)?.[at];
      if (kind === undefined || label === undefined) throw new NoCardError();
      // What it was is said only where the server read the record and the record holds a column of that name.
      const old = seen.before !== null && Object.hasOwn(seen.before, field) ? seen.before[field] : undefined;
      let was: string | null = null;
      if (old !== undefined) {
        try {
          was = written(field, kind, old);
        } catch (error) {
          if (!(error instanceof NoCardError)) throw error;
        }
      }
      lines.push({ label, now: written(field, kind, value), was, words: kind === "words" && typeof value === "string" && value !== "" });
    }
    const notes: string[] = [];
    if (proposal.leftOut.length > 0) {
      const labels = proposal.leftOut.map((field) => {
        const label = labelPair(proposal.op, field)?.[at];
        if (label === undefined) throw new NoCardError();
        return label;
      });
      notes.push(`${says.leftOut[at]} ${labels.join(", ")}`);
    }
    if (proposal.more) notes.push(says.more[at]);
    return {
      title,
      about,
      lines,
      hears: proposal.reaches.map((reach) => LOU_CARD_WORDS.reaches[reach][at]),
      notes,
      written: lines.some((line) => line.words) ? says.lous[at] : null,
      press: proposal.press,
    };
  } catch (error) {
    if (error instanceof NoCardError) return null;
    throw error;
  }
}
