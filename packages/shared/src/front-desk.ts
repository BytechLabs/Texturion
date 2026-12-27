/**
 * The front desk: the owner's own questions to somebody new, one text at a time
 * (D296). What it may ask, when it leaves the rest to a person, and what an
 * answer may fill in.
 */
import { mentionsEmergencyKeyword } from "./emergency";
import { copyFor } from "./locale";
import type { Locale } from "./locale";
import { hasMergeFields } from "./merge-fields";
import { looksLikeOptOut } from "./opt-out-language";
import { estimateSegments } from "./segments";

export const FRONT_DESK_KINDS = ["address", "photo", "name", "other"] as const;
export type FrontDeskKind = (typeof FRONT_DESK_KINDS)[number];

export interface FrontDeskQuestion {
  /** What the owner says the answer is. Never worked out from the words. */
  kind: FrontDeskKind;
  /** Null asks in the product's own words, in the customer's language. */
  text: string | null;
}

export const FRONT_DESK_MAX_QUESTIONS = 3;

/** How many new customers a day it asks. The rest are in the inbox as always. */
export const FRONT_DESK_CUSTOMERS_A_DAY = { starter: 10, pro: 25 } as const;

export const FRONT_DESK_DEFAULT_QUESTIONS: readonly FrontDeskQuestion[] = [
  { kind: "address", text: null },
  { kind: "name", text: null },
];

/** The product's words for a kind of question, or null for one only the owner can write. */
export function frontDeskDefaultText(kind: FrontDeskKind, locale: Locale): string | null {
  const copy = copyFor(locale);
  return { address: copy.frontDeskAddress, photo: copy.frontDeskPhoto, name: copy.frontDeskName, other: null }[kind];
}

function isQuestion(value: unknown): value is FrontDeskQuestion {
  if (typeof value !== "object" || value === null) return false;
  const { kind, text } = value as Record<string, unknown>;
  return (FRONT_DESK_KINDS as readonly unknown[]).includes(kind) &&
    (typeof text === "string" ? text.trim().length > 0 : kind !== "other");
}

/** The questions a workspace asks: its own, or the two it starts with. */
export function frontDeskQuestions(stored: unknown): readonly FrontDeskQuestion[] {
  if (!Array.isArray(stored)) return FRONT_DESK_DEFAULT_QUESTIONS;
  const own = stored.filter((question) => isQuestion(question)).slice(0, FRONT_DESK_MAX_QUESTIONS)
    .map(({ kind, text }) => ({ kind, text: text?.trim() ?? null }));
  return own.length > 0 ? own : FRONT_DESK_DEFAULT_QUESTIONS;
}

const LINK = /(?:https?:|www\.)|[\p{L}\p{N}-]+\.(?:[a-z]{2,})(?:[/?#]|\b)/iu;

export type FrontDeskProblem = "empty" | "link" | "field" | "long";

/** Why a question can't be asked as written, or null. One question is one text message. */
export function frontDeskProblem(text: string): FrontDeskProblem | null {
  const words = text.trim();
  if (words.length === 0) return "empty";
  if (LINK.test(words)) return "link";
  if (hasMergeFields(words)) return "field";
  return estimateSegments(words).segments > 1 ? "long" : null;
}

const WRONG_PERSON =
  /\b(?:who(?: i|['’])s (?:this|that)|who are you|how did you get (?:my|this)|wrong (?:number|person)|c['’]est qui|qui (?:[eê]tes[- ]vous|est[- ]ce)|mauvais num[eé]ro)/i;

/** Somebody may be hurt. Fitting a gas stove or a smoke detector is ordinary work. */
const DANGER =
  /(?<![\p{L}])(?:smells?(?: of| like)? gas|smelling gas|gas (?:smell|leak\w*)|leaking gas|on fire|(?:a|the|there['’]?s|have) fire(?! ?(?:place|pit|alarm|extinguisher|door|sprinkler|hydrant|escape))|fire in|smoke(?! ?(?:alarm|detector))|carbon monoxide|electrocuted|(?:odeur|fuite)s? de gaz|sent le gaz|au feu|en feu|le feu|incendie|fum[eé]e|monoxyde)(?![\p{L}])/iu;

/** From here on it is for a person, whatever was asked. */
export function frontDeskStops(body: string, emergencyWords?: readonly string[]): boolean {
  return mentionsEmergencyKeyword(body, emergencyWords) || DANGER.test(body) || looksLikeOptOut(body) || WRONG_PERSON.test(body);
}

/** An answer that asks something back, or tells a long story, is for a person too. */
export function frontDeskAsksBack(body: string): boolean {
  return body.includes("?") || body.length > 300;
}

/** One line of ordinary letters, digits and punctuation. Nothing that hides or turns text around. */
function oneLine(body: string, max: number): string | null {
  const line = body.trim();
  return line.length > 0 && line.length <= max && !/[\p{C}\p{Zl}\p{Zp}]/u.test(line) && !LINK.test(line) && !line.includes("@")
    ? line
    : null;
}

const NOT_A_NAME =
  /(?<![\p{L}])(?:yes|yeah|yep|no|nope|not|none|ok|okay|sure|thanks|thank|please|call|text|you|your|need|want|can|will|why|what|when|later|soon|here|there|hi|hello|the|oui|non|merci|appelez|svp|vous|votre|besoin|pourquoi|quand|bonjour|allo)(?![\p{L}])/iu;
const SAYS_NAME = /^(?:(?:hi|hello|bonjour),? )?(?:my name is|my name['’]?s|the name is|i am|i['’]?m|it['’]?s|it is|this is|name:|mon nom est|je m['’]appelle|je suis|moi c['’]est|c['’]est) +/iu;

/** The name in an answer to "What's your name?", or null when it isn't plainly one. */
export function nameFromAnswer(body: string): string | null {
  const line = oneLine(body, 60)?.replace(SAYS_NAME, "").replace(/[.!, ]+$/u, "");
  if (!line || !/^[\p{L}\p{M}][\p{L}\p{M}.'’ -]*$/u.test(line) || line.split(/ +/).length > 4) return null;
  // A name heads the crew's alerts, where ours would read as a message from us.
  return NOT_A_NAME.test(line) || /loonext/iu.test(line) ? null : line;
}

const HOUSE_NUMBER = /^(?:(?:unit|suite|apt|apartment|app|appartement|bureau)\.? *#?[\p{L}\d-]{1,6},? +)?(?:[\p{L}\d]{1,5}-)?\d{1,6}[a-z]?,? +(?!(?:am|pm|h|min|mins|minutes?|hours?|hrs?|heures?|days?|jours?|weeks?|semaines?|of|x|or|to|ou|à)(?![\p{L}]))[\p{L}\d]/iu;
const SAYS_ADDRESS = /^(?:(?:my |the |our )?address(?: is|:)|i am at|i['’]?m at|we['’]?re at|it['’]?s|it is|(?:mon |l['’]|notre )?adresse(?: est|:)|c['’]est(?: au)?) +/iu;

const STREET =
  /(?<![\p{L}\p{N}])\d{1,6}[a-z]?,? +(?:(?:(?!(?:the|my|our|a|in|on|at|of|to|and|too)\b)[\p{L}\p{N}.'’-]+ +){1,4}(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|cres|crescent|terrace|hwy|highway|pkwy|parkway|trail|circle|cir)(?!\p{L})|(?:rue|av|ave|avenue|boul|boulevard|ch|chemin|rang|place|route|c[oô]te|mont[eé]e) +[\p{L}\p{N}])/iu;

/** They already said where it is, so nobody asks again. */
export function mentionsStreet(body: string): boolean {
  return STREET.test(body);
}

/** Digits no address has in a row. A ZIP code with its last four is the one that comes close. */
function hasLongNumber(line: string): boolean {
  return (line.match(/\d(?:[\s.,/-]*\d){8,}/gu) ?? []).some((digits) => !/^\d{5}-\d{4}$/u.test(digits));
}

/** The address in an answer to "What's the address?", or null when it isn't plainly one. */
export function addressFromAnswer(body: string): string | null {
  const line = oneLine(body, 200)?.replace(SAYS_ADDRESS, "");
  if (!line || hasLongNumber(line) || !/\p{L}{2}/u.test(line)) return null;
  return HOUSE_NUMBER.test(line) || mentionsStreet(line) ? line : null;
}
