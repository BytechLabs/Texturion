/**
 * How Lou learns what it may propose: the list, and what one operation takes (D267).
 *
 * The list goes in Lou's instructions, because it is short, the same for everybody with
 * one role, and cheaper to read from the provider's cache than to fetch with a turn. What
 * an operation takes is longer, so Lou asks for it by name when it means to propose one.
 *
 * Both come from `lou-operations.ts`, which a test keeps equal to the server's routes, so
 * Lou is never told about a change the app cannot make or the person may not make.
 */
import type { MemberRole } from "@loonext/shared";
import { roleHasCapability } from "@loonext/shared";

import { louCardFields, louCardShape, louProposable } from "./lou-card";
import type { LouLocale } from "./lou-facts";
import type { LouTool } from "./lou-loop";
import { LOU_TOOL_RESULT_CHARS, LouToolRefusalError } from "./lou-loop";
import type { LouKeptOutThing, LouOperation, LouPress } from "./lou-operations";
import {
  LOU_KEPT_OUT_THINGS,
  LOU_NO_ACTION,
  LOU_NOT_YET,
  LOU_UNDO_WORDS,
  louKeptOut,
  louMayBeSetBack,
  louOperation,
  louRequestShape,
  louTheirsNumber,
  louWhere,
  louWhereSentence,
} from "./lou-operations";
import { louPathRows, louRowsShape } from "./lou-proposals";

/** The area to ask about for what is in no area: what only the person does, and where. */
const ELSEWHERE = "elsewhere";

/** The most operations Lou may ask about in one call. */
export const LOU_ACTIONS_AT_ONCE = 3;

const PRESS_WORDS: Record<LouPress, string> = {
  customer_or_money: "reaches a customer or records money: the person presses for each one",
  crew_change: "stays inside the crew: one press covers a set",
  careful: "a setting, a deletion or a merge: the person presses for each one",
};

/** What an operation is about, by where its route starts: `PATCH /v1/tasks/:id` is about tasks. */
function areaOf(op: string): string {
  return (op.split(" ")[1] ?? "").split("/")[2] ?? "";
}

/**
 * What somebody with this role may have Lou propose changes to. Short enough for Lou's
 * instructions: the operations of one of them are asked for when they are needed.
 */
export function louActionAreas(role: MemberRole): string[] {
  return [...new Set(louProposable(role).map((operation) => areaOf(operation.op)))].toSorted();
}

/**
 * The operations somebody with this role may be offered, one line each, of everything or
 * of one area. Grouped by what a press means, so the rule is said three times and not
 * once a line.
 */
export function louActionList(role: MemberRole, about: string | null = null): string {
  const offered = louProposable(role).filter((operation) => about === null || areaOf(operation.op) === about);
  const groups = (Object.keys(PRESS_WORDS) as LouPress[]).map((press) => {
    const lines = offered
      .filter((operation) => operation.press === press)
      .map((operation) => `${operation.op}: ${operation.says}`);
    return lines.length === 0 ? "" : `Each of these ${PRESS_WORDS[press]}.\n${lines.join("\n")}`;
  });
  return groups.filter((group) => group.length > 0).join("\n\n");
}

/**
 * What a press means for one operation. Some take the stricter press by what the request
 * holds, and the server says which. An Undo is said only of a change that can have one:
 * most changes inside the crew have none, and Lou must not promise it of those.
 */
function pressWords(operation: LouOperation): string {
  if (operation.press !== "crew_change") return PRESS_WORDS[operation.press];
  const back = louMayBeSetBack(operation) ? `. ${LOU_UNDO_WORDS}` : "";
  if (operation.reaches === null) return `${PRESS_WORDS.crew_change}${back}`;
  return `${PRESS_WORDS.crew_change}${back}. Where what it holds can end in a text to a customer, such as a new time, done, or something brought back, the person presses for each one`;
}

function described(operation: LouOperation) {
  const shape = louRequestShape(operation);
  return {
    name: operation.op,
    does: operation.says,
    press: pressWords(operation),
    path_ids: louPathRows(operation.op),
    // Only what a card can show to the person: a field it cannot show is not Lou's to write yet.
    body: louRowsShape(louCardShape(shape.body, operation), operation.op),
    query: louRowsShape(louCardShape(shape.query, operation), operation.op),
  };
}

/**
 * One thing the person does themselves, as the model reads it: its number, what it is and
 * where, with who can where this person cannot. Null where no app has a place for it.
 */
function elsewhere(thing: LouKeptOutThing, role: MemberRole, locale: LouLocale): string | null {
  const { where, who, first } = louWhere(thing, role, locale);
  if (where === null) return null;
  const number = `T${louTheirsNumber(thing)}`;
  if (first !== null) return `${number} ${thing.says}: ${first}, then ${where}.`;
  return who === null ? `${number} ${thing.says}: ${where}.` : `${number} ${thing.says}: only ${who} can, in ${where}.`;
}

/** The sentences a person would read, by the number of each thing that has a place: what `[[where T9]]` shows. */
export function louTheirs(role: MemberRole, locale: LouLocale = "en"): ReadonlyMap<number, string> {
  const told = new Map<number, string>();
  for (const thing of LOU_KEPT_OUT_THINGS) {
    const sentence = louWhereSentence(thing, role, locale);
    if (sentence !== null) told.set(louTheirsNumber(thing), sentence);
  }
  return told;
}

/**
 * What a person does themselves, and where, as a list for the model to choose from: so
 * that Lou never only says that it cannot. Lou picks the line and writes its number, and
 * the sentence the person reads is the server's, in their language. Words of Lou's own
 * that name a place are not shown, so it is told not to write any. Nothing of the request
 * is in the list.
 */
export function louElsewhere(role: MemberRole, locale: LouLocale = "en"): string {
  const lines = LOU_KEPT_OUT_THINGS.map((thing) => elsewhere(thing, role, locale)).filter((line) => line !== null);
  return [
    "Lou never does these. The person does each in the app. To tell them where, write the number of the line that fits on a line of its own, as in [[where T9]].",
    "Loonext writes the sentence: what it is, where, and who can do it where this person cannot. Do not name the place in words of your own.",
    ...lines,
  ].join("\n");
}

function whyNot(name: string, role: MemberRole, locale: LouLocale): string {
  const kept = louKeptOut(name);
  if (kept !== undefined) {
    const line = elsewhere(kept, role, locale);
    return line === null ? `Lou never does this. ${kept.says}.` : `Lou never does this. ${line} To tell the person, write [[where T${louTheirsNumber(kept)}]] on a line of its own.`;
  }
  if (LOU_NO_ACTION.includes(name)) return "This is nothing to propose. Answer from what you looked up.";
  if (Object.hasOwn(LOU_NOT_YET, name)) return "Lou cannot do this yet, so it is the person's to do in the app.";
  const operation = louOperation(name);
  if (operation !== undefined && !roleHasCapability(role, operation.capability)) {
    return "This person's role may not do this.";
  }
  if (operation !== undefined && !louCardFields(operation).offered) {
    return "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.";
  }
  return "There is no such operation. Use a name from the list exactly as written.";
}

/**
 * What the tool is run with: the person's role and language, and `told`, which keeps the
 * sentence for each thing Lou was told the person does themselves, so that its answer can
 * point at one.
 */
export interface LouActionsContext {
  readonly role: MemberRole;
  readonly locale?: LouLocale;
  readonly told?: (number: number, sentence: string) => void;
}

/** The tool: what the named operations take, for somebody with the caller's role. */
export const louActionsTool: LouTool<LouActionsContext> = {
  spec: {
    name: "actions",
    description:
      "What you may propose. Give about to list the operations of one area, and names to learn what up to three of them take: " +
      "path ids, body and query. Both fit in one call. Ask before you propose. You never change anything yourself: you propose, and the person presses.",
    parameters: {
      type: "object",
      properties: {
        about: { type: "string", description: "An area from your instructions, such as tasks. Or elsewhere, for what only the person does and where." },
        names: {
          type: "array",
          description: "Operation names exactly as listed, such as PATCH /v1/tasks/:id.",
          items: { type: "string" },
          maxItems: LOU_ACTIONS_AT_ONCE,
        },
      },
    },
  },
  run(input, { role, locale = "en", told: keep }) {
    const names = Array.isArray(input.names)
      ? input.names.filter((name): name is string => typeof name === "string")
      : [];
    const asked = typeof input.about === "string" ? input.about.trim().toLowerCase() : "";
    const areas = louActionAreas(role);
    if (names.length === 0) {
      if (asked === ELSEWHERE) {
        // Everything in the list can be pointed at from here on.
        for (const [number, sentence] of louTheirs(role, locale)) keep?.(number, sentence);
        return Promise.resolve({ about: asked, not_lous: louElsewhere(role, locale) });
      }
      if (!areas.includes(asked)) {
        return Promise.reject(new LouToolRefusalError(`Give about, one of: ${areas.join(", ")}. Or give one to three operation names. For what is in none of these, give about: ${ELSEWHERE}.`));
      }
      return Promise.resolve({ about: asked, operations: louActionList(role, asked) });
    }
    const offered = new Map(louProposable(role).map((operation) => [operation.op, operation]));
    const actions = [];
    const refused = [];
    /** Where a name that is no operation points, by how it starts: the list to choose from instead. */
    let meant: string | null = null;
    for (const name of [...new Set(names)].slice(0, LOU_ACTIONS_AT_ONCE)) {
      const operation = offered.get(name.trim());
      if (operation === undefined) {
        // The name is the model's own text: say why, and do not repeat it back at length.
        refused.push({ name: name.slice(0, 80), why: whyNot(name.trim(), role, locale) });
        meant ??= areas.find((area) => area === areaOf(name.trim())) ?? null;
        // A thing asked for by its route can be pointed at as well.
        const kept = louKeptOut(name.trim());
        const sentence = kept === undefined ? null : louWhereSentence(kept, role, locale);
        if (kept !== undefined && sentence !== null) keep?.(louTheirsNumber(kept), sentence);
      } else {
        actions.push(described(operation));
      }
    }
    // One call answers all of it: the list of the area that was asked about, or of the one a wrong
    // name points at, so that what else can be done there is seen without another turn.
    const about = areas.includes(asked) ? asked : meant;
    const answer = { actions, refused };
    if (about === null) return Promise.resolve(answer);
    const whole = { about, operations: louActionList(role, about), ...answer };
    // A tool's answer past the limit is cut, and a cut shape is worse than no list. Then the list is asked for alone.
    return Promise.resolve(JSON.stringify(whole).length <= LOU_TOOL_RESULT_CHARS ? whole : { about, operations_left_out: "Ask about this area alone for its list.", ...answer });
  },
};
