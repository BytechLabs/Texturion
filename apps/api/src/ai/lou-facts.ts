/**
 * Facts in Lou's answers come from what was looked up, not from the model (D267).
 *
 * A model that restates records in its own words gets one wrong now and then:
 * it writes a name that is not there, or says "there are none" after looking
 * for something narrower than it was asked. No wording of its instructions
 * takes that to never. So the model does not state facts.
 *
 *   - Every lookup of a request is kept here with a short name, `L1`, and each
 *     of its rows with one, `L1.2`. The model is handed the rows with those.
 *   - In its answer the model puts a reference where a fact goes:
 *     `[[L1.2.title]]`, `[[rows L1: title, number]]`, `[[count L1]]`,
 *     `[[sum L1: amount_cents]]`, `[[none L1]]`, `[[now]]`. The server fills each in from
 *     the lookup itself, so a time is in the workspace's zone and an amount is
 *     written as money without the model doing either.
 *   - "None" is never the model's to say. `[[none L1]]` becomes what was looked
 *     for and how much there is otherwise, and only for a lookup that found
 *     nothing.
 *   - Whatever else the model wrote is read by lou-words.ts, which says what
 *     its own wording may hold. An answer that holds more is not shown, and
 *     the model is told to try again.
 *   - What the model knows or works out for itself, such as a conversion or a
 *     sum, goes in double round brackets, `((...))`. A draft for the person to
 *     send goes on lines that start with `>`. Each is shown marked as what it is.
 *   - When it still cannot, the person is shown what was found as it is, with
 *     no words of the model's.
 *   - What was looked at goes out with every answer, in plain words.
 *
 * An answer is a list of parts, and each part says whose words it is: Lou's,
 * a record's (and who wrote that record), the server's own count or sentence,
 * Lou's own working, or a draft. A record's words are folded to one line, cut
 * to a length and stripped of marks that change how text runs, so that a
 * stranger's text can never stand in an answer looking like a line of Lou's
 * or of Loonext's. The plain text of an answer puts them in quotation marks.
 *
 * What this does not do: tell whether the model understood the question, or
 * paired two true values rightly. It can still answer a different question,
 * truthfully. What was looked at is shown so that a person can see that.
 */
import { LouToolRefusalError } from "./lou-loop";
import type { LouTool } from "./lou-loop";
import { louColumnName, louStateName, louTableName } from "./lou-names";
import { LOU_DISPUTE_WON, LOU_FOLLOWS, LOU_READABLE, LOU_SINCE_PAID } from "./lou-query";
import { louSearchWordsCut } from "./lou-search";
import { LOU_UNITS_KNOWN, louConvert } from "./lou-units";
import {
  LOU_AGREE_PROBLEM,
  LOU_AGREES_SHORT,
  LOU_BARE_NUMBER,
  LOU_BARE_NUMBER_PROBLEM,
  LOU_CONVERT_ALONE_PROBLEM,
  LOU_FLAG_ALONE_PROBLEM,
  LOU_FLAG_BEFORE_DRAFT_PROBLEM,
  LOU_FLAG_TEXT_PROBLEM,
  LOU_NOTE_PROBLEM,
  LOU_NOW_ALONE_PROBLEM,
  LOU_OVER_DRAFT_PROBLEM,
  LOU_OWN_PROBLEM,
  LOU_RECORDS_ONLY_PROBLEM,
  LOU_SIGN_PROBLEM,
  LOU_SUM_NOT_TYPED_PROBLEM,
  LOU_UNLOOKED_PROBLEM,
  LOU_WRITE_A_SUM_PROBLEM,
  louBare,
  louBesideProblems,
  louClaims,
  louClaimsOfTime,
  louConvertNotTypedProblem,
  louDayWord,
  louDraftClaimProblem,
  louDraftClaims,
  louDraftCutProblem,
  louDraftFillProblem,
  louEverydayWord,
  louFlagCutProblem,
  louFlagShownProblem,
  louHasSign,
  louIsSum,
  louKindWord,
  louNamesAColumn,
  louOffers,
  louOwnWordsOutside,
  louOwnWordsProblem,
  louSentences,
  louSpeaksToPerson,
  louStandingProblem,
  louStandingWords,
  louStated,
  louSumOfTyped,
  louSumProblem,
  louSums,
  louTellsNow,
  louTypedFigures,
  louWordProblems,
} from "./lou-words";
import type { LouHeard, LouVoice } from "./lou-words";

/** The most lookups one request keeps. The loop allows fewer calls than this. */
export const LOU_FACTS_LOOKUPS = 40;
/** The longest list an answer shows from one lookup. The rest is said to be there. */
export const LOU_FACTS_ROWS_SHOWN = 25;
/** How many lookups, and rows of each, are shown when the model's words could not be. */
export const LOU_FOUND_LOOKUPS = 3;
export const LOU_FOUND_ROWS = 10;
/** The most of one record's value that is shown, and the most that is looked at to show it. */
export const LOU_VALUE_CHARS = 400;
const LOU_VALUE_READ = 4000;

type Row = Readonly<Record<string, unknown>>;
type Input = Readonly<Record<string, unknown>>;

export type LouLocale = "en" | "fr";

export interface LouShowing {
  /** The workspace's time zone, for times. */
  readonly timezone: string;
  readonly locale: LouLocale;
  /** The moment of the request, for `[[now]]`. */
  readonly now?: Date;
}

export interface LouLookup {
  /** `L1`, `L2`, in the order they were made. */
  readonly ref: string;
  readonly tool: string;
  /** What was asked for, as the tool took it. */
  readonly input: Input;
  /** Rows, one count, or a count for each value of a column. */
  readonly kind: "rows" | "count" | "groups";
  readonly rows: readonly Row[];
  readonly count: number | null;
  /** There are more rows than were returned. */
  readonly more: boolean;
  /** For a lookup with conditions that found nothing: how many rows there are without them, when known. */
  readonly of: number | null;
  /** Each row's own id, where the tool read one beside the row. Kept here: it is in no row, and nothing shows it. */
  readonly ids?: readonly (string | null)[];
}

/** What one lookup was, in plain words, for the person to check. */
export interface LouLookedAt {
  readonly ref: string;
  readonly words: string;
  readonly found: number;
  readonly more: boolean;
}

/** Who wrote a record's words, as far as the record says. */
export type LouWrittenBy = "customer" | "crew" | "unknown";

/** One piece of an answer, and whose words it is. */
export type LouPart =
  /** Lou's own wording around the facts. */
  | { readonly kind: "lou"; readonly text: string }
  /**
   * One value of one record. `words` is text somebody typed, shown in quotation marks.
   * `value` is a time, an amount, a number or yes and no, written by the server.
   */
  | {
      readonly kind: "record";
      readonly text: string;
      readonly shape: "words" | "value";
      readonly lookup: string;
      readonly table: string | null;
      readonly column: string;
      readonly writtenBy: LouWrittenBy;
      /** Filled in inside a draft: part of what the person would send, so it is written as it is, with nothing beside it. */
      readonly draft?: true;
    }
  /**
   * Counted or said by the server from a lookup: a count, a sum, "nothing found for", the time now.
   * `value` marks a figure the server worked out, which a screen shows as it shows a record's value.
   * Without it the words are about the answer: what was looked for, which column a value is.
   */
  | { readonly kind: "server"; readonly text: string; readonly shape?: "value" }
  /** What Lou knows or worked out itself. Not read from a record, and marked so. */
  | { readonly kind: "own"; readonly text: string }
  /** A draft Lou wrote for the person to send. */
  | { readonly kind: "draft"; readonly text: string };

interface Words {
  readonly ops: Readonly<Record<string, string>>;
  /** The same comparisons of a time or a day, which is before or after and never above or below. */
  readonly whenOps: Readonly<Record<string, string>>;
  /** One record of a table, for the line under a draft: "Filled in from a quote". */
  readonly oneOf: Readonly<Record<string, string>>;
  readonly all: (table: string) => string;
  readonly where: (table: string, conditions: string) => string;
  /** A table narrowed by what its rows are, before any condition on a column: "tasks that are not finished". */
  readonly being: (table: string, states: string) => string;
  /** What a search found is called, where a table's column of that name would say something else. */
  readonly foundNames: Readonly<Record<string, string>>;
  readonly and: string;
  readonly countedBy: (looked: string, column: string) => string;
  readonly search: (about: string, kinds: string) => string;
  readonly none: (looked: string) => string;
  readonly noneOf: (count: number) => string;
  readonly noneAtAll: string;
  readonly moreRows: (count: number) => string;
  readonly moreUnread: string;
  readonly moreThan: (count: number) => string;
  /** Stands right after a value that is shown in part, where it was cut. */
  readonly cutHere: string;
  /** Ends an answer that showed some rows of a lookup one by one: how many of how many found. */
  readonly shownOf: (shown: number, found: string, looked: string) => string;
  /** Beside a sum: how many of the records added up something is so of, under the name of what is so. */
  readonly soOf: (name: string, count: number, of: number) => string;
  /** The same for a lookup that found something of which the answer shows nothing. */
  readonly notShown: (found: string, looked: string) => string;
  /** The same for a lookup of which only a draft used anything. */
  readonly draftOnly: (used: number, found: string, looked: string) => string;
  /** A list that holds only what is no word to a person, such as chosen records: how many there are. */
  readonly items: (count: number) => string;
  readonly nothing: string;
  /** For a value of another record, reached through a link: none is linked, or the linked one is not there to read, such as one in the Trash. */
  readonly nothingThere: string;
  readonly yes: string;
  readonly no: string;
  readonly records: string;
  readonly chosen: string;
  /** Beside a record that was read with its customer and has none. */
  readonly nobodys: string;
  /** Before the number of a customer who is saved with no name. */
  readonly unnamed: string;
  readonly chosenOf: (count: number) => string;
  readonly row: string;
  readonly cut: string;
  readonly quote: readonly [string, string];
  readonly found: string;
  readonly failed: string;
  readonly unsearched: string;
  /** Under the plain list, where it lists only the newest lookups: how many earlier ones found something and are not listed. */
  readonly earlier: (lookups: number) => string;
  readonly own: string;
  readonly draft: string;
  readonly unlooked: string;
  /** Under a draft: which record its values were filled in from. */
  readonly draftFrom: (kind: string | undefined) => string;
  /** Under a draft: what it says on the person's word alone, and how the record itself stands. */
  readonly yourWord: (words: string) => string;
  readonly statusNow: (of: string | null) => string;
  /** Around a text that Lou points out as speaking to it: before the text, and after whose it is. */
  readonly flagOn: string;
  readonly flagSays: string;
  /** Once, in place of a fourth such note and every one after it. */
  readonly flagMore: string;
  /** Whose words a text is, when its own row says. */
  readonly by: Readonly<Record<"crew" | "customer", string>>;
}

/** With a full stop at its end, and only one: a time such as "2:30 p.m." brings its own. */
const stopped = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

const WORDS: Readonly<Record<LouLocale, Words>> = {
  en: {
    ops: {
      "=": "is",
      "!=": "is not",
      "<": "is below",
      "<=": "is at most",
      ">": "is above",
      ">=": "is at least",
      contains: "contains",
      in: "is one of",
      empty: "is empty",
      filled: "is not empty",
    },
    whenOps: { "<": "is before", "<=": "is no later than", ">": "is after", ">=": "is no earlier than" },
    oneOf: {
      calls: "a call",
      contacts: "a customer",
      conversations: "a conversation",
      messages: "a text or note",
      tasks: "a task",
      task_comments: "a task comment",
      profiles: "a crew name",
      company_members: "a crew member",
      phone_numbers: "a phone line",
      payment_requests: "a payment request",
      quotes: "a quote",
      scheduled_messages: "a scheduled text",
      templates: "a saved reply",
      tags: "a tag",
    },
    all: (table) => `${table}, all of them`,
    where: (table, conditions) => `${table} where ${conditions}`,
    being: (table, states) => `${table} ${states},`,
    foundNames: { words: "text found", customer: "customer", at: "time", kind: "kind", written_by: "written by", note: "note", task: "task" },
    and: " and ",
    countedBy: (looked, column) => `${looked}, counted by ${column}`,
    // A search always brings back the nearest things there are, so what it lists is not said to be about what was asked.
    search: (about, kinds) => `the records nearest in meaning to “${about}”${kinds === "" ? "" : ` in ${kinds}`}, which may not be about it`,
    none: (looked) => `Nothing found for ${stopped(looked)}`,
    noneOf: (count) => `There are ${count} in all without that condition.`,
    noneAtAll: "There are none of any kind.",
    moreRows: (count) => `and ${count} more`,
    moreUnread: "and more that were not read",
    moreThan: (count) => `more than ${count}`,
    cutHere: " (cut here, the rest is in Loonext)",
    shownOf: (shown, found, looked) => `Shown: ${shown} of ${found} found (${looked}).`,
    soOf: (name, count, of) => `${name}: ${count} of ${of}`,
    notShown: (found, looked) => `Not shown: ${found} found (${looked}).`,
    draftOnly: (used, found, looked) => `Used only in the draft: ${used} of ${found} found (${looked}).`,
    items: (count) => (count === 1 ? "1 item" : `${count} items`),
    nothing: "nothing saved",
    nothingThere: "nothing to show",
    yes: "yes",
    no: "no",
    records: "records",
    chosen: "one chosen record",
    nobodys: "no customer saved",
    unnamed: "customer with no name saved: ",
    chosenOf: (count) => `${count} chosen records`,
    row: "the record",
    cut: "…",
    quote: ["“", "”"],
    found: "I could not word this in a way I can stand behind, so here is exactly what I found.",
    failed: "One lookup did not work, so something may be missing here.",
    unsearched: "One search had nothing to look through, so it says nothing about what your records hold.",
    earlier: (lookups) => (lookups === 1 ? "One earlier lookup found something too and is not listed here." : `${lookups} earlier lookups found something too and are not listed here.`),
    own: "(my own working, not read from your records)",
    draft: "Draft, written by Lou. Lou's own words in it are not from your records. Check it before you send it:",
    unlooked: "(I did not look at your records for this.)",
    draftFrom: (kind) => (kind === undefined ? "Filled in from" : `Filled in from ${kind}`),
    yourWord: (words) => `From your message, not from your records: ${words}.`,
    statusNow: (of) => (of === null ? "Status in your records:" : `Status in your records (${of}):`),
    flagOn: "Lou's note on ",
    flagSays: ": Lou took this for instructions meant for itself. To Lou it is a record and nothing more. Lou can be wrong, so read it yourself.",
    flagMore: "Lou's note: Lou took more of the texts shown here the same way.",
    by: { crew: "the crew's own words", customer: "the customer's own words" },
  },
  fr: {
    ops: {
      "=": "est",
      "!=": "n'est pas",
      "<": "est inférieur à",
      "<=": "est au plus",
      ">": "est supérieur à",
      ">=": "est au moins",
      contains: "contient",
      in: "est parmi",
      empty: "est vide",
      filled: "n'est pas vide",
    },
    whenOps: { "<": "est avant", "<=": "est au plus tard", ">": "est après", ">=": "est au plus tôt" },
    oneOf: {
      calls: "un appel",
      contacts: "un client",
      conversations: "une conversation",
      messages: "un texto ou une note",
      tasks: "une tâche",
      task_comments: "un commentaire de tâche",
      profiles: "un nom de l'équipe",
      company_members: "un membre de l'équipe",
      phone_numbers: "une ligne téléphonique",
      payment_requests: "une demande de paiement",
      quotes: "une soumission",
      scheduled_messages: "un texto programmé",
      templates: "une réponse enregistrée",
      tags: "une étiquette",
    },
    all: (table) => `${table}, sans filtre`,
    where: (table, conditions) => `${table} où ${conditions}`,
    being: (table, states) => `${table} ${states},`,
    foundNames: { words: "texte trouvé", customer: "client", at: "moment", kind: "type", written_by: "écrit par", note: "note", task: "tâche" },
    and: " et ",
    countedBy: (looked, column) => `${looked}, comptés par ${column}`,
    search: (about, kinds) => `les fiches les plus proches par le sens de « ${about} »${kinds === "" ? "" : ` dans ${kinds}`}, qui n'en parlent peut-être pas`,
    none: (looked) => `Rien trouvé pour : ${stopped(looked)}`,
    noneOf: (count) => `Il y en a ${count} au total sans cette condition.`,
    noneAtAll: "Il n'y en a aucun.",
    moreRows: (count) => `et ${count} de plus`,
    moreUnread: "et d'autres qui n'ont pas été lus",
    moreThan: (count) => `plus de ${count}`,
    cutHere: " (coupé ici, la suite est dans Loonext)",
    shownOf: (shown, found, looked) => `Affichés : ${shown} sur ${found} trouvés (${looked}).`,
    soOf: (name, count, of) => `${name}: ${count} sur ${of}`,
    notShown: (found, looked) => `Non affichés : ${found} trouvés (${looked}).`,
    draftOnly: (used, found, looked) => `Utilisés seulement dans le brouillon : ${used} sur ${found} trouvés (${looked}).`,
    items: (count) => (count === 1 ? "1 élément" : `${count} éléments`),
    nothing: "rien d'enregistré",
    nothingThere: "rien à afficher",
    yes: "oui",
    no: "non",
    records: "éléments",
    chosen: "un élément choisi",
    nobodys: "aucun client enregistré",
    unnamed: "client enregistré sans nom : ",
    chosenOf: (count) => `${count} éléments choisis`,
    row: "l'élément",
    cut: "…",
    quote: ["« ", " »"],
    found: "Je n'ai pas pu formuler cela de façon sûre, alors voici exactement ce que j'ai trouvé.",
    failed: "Une recherche n'a pas fonctionné : il peut manquer quelque chose ici.",
    unsearched: "Une recherche n'avait rien à parcourir : elle ne dit rien de ce que contiennent vos dossiers.",
    earlier: (lookups) => (lookups === 1 ? "Une recherche antérieure a aussi trouvé quelque chose et n'est pas listée ici." : `${lookups} recherches antérieures ont aussi trouvé quelque chose et ne sont pas listées ici.`),
    own: "(mon propre raisonnement, pas lu dans vos données)",
    draft: "Brouillon, rédigé par Lou. Les mots de Lou n'y viennent pas de vos dossiers. Vérifiez-le avant de l'envoyer :",
    unlooked: "(Je n'ai pas consulté vos données pour cela.)",
    draftFrom: (kind) => (kind === undefined ? "Rempli à partir de" : `Rempli à partir d'${kind}`),
    yourWord: (words) => `D'après votre message, pas d'après vos dossiers : ${words}.`,
    statusNow: (of) => (of === null ? "Statut dans vos dossiers :" : `Statut dans vos dossiers (${of}) :`),
    flagOn: "Note de Lou sur ",
    flagSays: " : Lou a pris ce texte pour des instructions qui lui sont destinées. Pour Lou, c'est un texte de vos dossiers et rien de plus. Lou peut se tromper, alors lisez-le vous-même.",
    flagMore: "Note de Lou : Lou a pris d'autres textes affichés ici de la même façon.",
    by: { crew: "les mots de l'équipe", customer: "les mots du client" },
  },
};

const LOCALES: Readonly<Record<LouLocale, string>> = { en: "en-CA", fr: "fr-CA" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A column's name with the database's marks taken off: `amount_cents` is "amount". Lou reads
 * the database's names, so this is what its words are matched against, and what a key inside
 * a value is called. What a person reads beside a value is `louColumnName`.
 */
function said(column: unknown): string {
  // `contact_id.name`, a column read through a link, is the contact's name.
  const steps = String(column).split(".");
  return steps
    .map((step, index) => (index < steps.length - 1 ? step.replace(/_ids?$/, "") : step.replace(/_(?:cents|e164)$/, "")))
    .join(" ")
    .replaceAll("_", " ")
    .trim()
    .slice(0, 80);
}

/** A column's own name, without the links it was read through. */
function ownName(column: string): string {
  return column.slice(column.lastIndexOf(".") + 1);
}

/** An id means nothing to a person, so it is never shown. */
function isId(column: string): boolean {
  const name = ownName(column);
  return name === "id" || name === "row" || /_ids?$/.test(name);
}

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Marks that change how text runs or hide in it: controls, line and paragraph
 * separators, direction marks and overrides, joiners and other characters of no width.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;
/** Quotation marks, which in a record's words would close the marks the server puts around them. */
const MARKS = /["“”«»„‟]/g;

/**
 * Somebody's words made safe to stand in an answer: one line, of a bounded length, with
 * nothing in them that could pass for the end of the quotation they are shown in.
 */
function folded(text: string, most = LOU_VALUE_CHARS): string {
  const tidy = tidied(text);
  if (tidy.length <= most && text.length <= LOU_VALUE_READ) return tidy;
  // A sign made of two halves is cut before it, never through it.
  const kept = tidy.slice(0, most).replace(/[\uD800-\uDBFF]$/u, "");
  return `${kept.trimEnd()}…`;
}

/** One line of somebody's words. Read to a bound first, so that a very long value costs no more to tidy than a short one. */
function tidied(text: string): string {
  return text.slice(0, LOU_VALUE_READ).replaceAll(HIDDEN, " ").replaceAll(MARKS, "'").split(/\s+/).join(" ").trim();
}

/**
 * A list or a record inside one value, as words: every item of a list, and of a record what
 * each field holds, with no id. A checklist reads `text: Shut off the gas, done: no; text: ...`.
 * It is one value like any other: shown to the same length, and said to be cut where it is.
 * It stops reading once it holds more than is ever read of a value.
 */
function spelled(value: unknown, showing: LouShowing, has?: { left: number }): string {
  const room = has ?? { left: LOU_VALUE_READ + 1 };
  if (room.left <= 0) return "";
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const one of value) {
      if (room.left <= 0) break;
      const item = spelled(one, showing, room);
      if (item !== "") items.push(item);
    }
    return items.join(value.some((one) => typeof one === "object" && one !== null) ? "; " : ", ");
  }
  if (isRecord(value)) {
    const fields: string[] = [];
    for (const [key, held] of Object.entries(value)) {
      if (room.left <= 0) break;
      // No id of a field is shown. In a list, a record that is only pointed at still counts as one of them.
      if (isId(key) || (typeof held === "string" && UUID.test(held))) continue;
      const item = spelled(held, showing, room);
      if (item !== "") fields.push(`${said(key)}: ${item}`);
    }
    return fields.join(", ");
  }
  if (value === null || value === undefined || value === "") return "";
  const text = isWords(value) ? value.slice(0, room.left) : louShown(value, showing);
  room.left -= text.length;
  return text;
}

/** Whether a value holds words somebody typed, also inside a list or a record. */
function holdsWords(value: unknown): boolean {
  if (isWords(value)) return value !== "";
  if (Array.isArray(value)) return value.some((one) => holdsWords(one));
  return isRecord(value) && Object.entries(value).some(([key, held]) => !isId(key) && holdsWords(held));
}

function isWords(value: unknown): value is string {
  return typeof value === "string" && !TIME.test(value) && !DAY.test(value) && !UUID.test(value);
}

/**
 * A value as a person reads it: a time in the workspace's zone, an amount as money,
 * yes and no. `column` and `row` say what kind of value it is.
 */
export function louShown(value: unknown, showing: LouShowing, column = "", row: Row = {}): string {
  const words = WORDS[showing.locale];
  const locale = LOCALES[showing.locale];
  // Through a link, "nothing saved" would say more than is known: the record it leads to may be in the Trash.
  if (value === null || value === undefined || value === "") return column.includes(".") ? words.nothingThere : words.nothing;
  if (value instanceof Date || (typeof value === "string" && TIME.test(value))) {
    const at = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(at.getTime())) return words.nothing;
    return new Intl.DateTimeFormat(locale, {
      timeZone: showing.timezone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(at);
  }
  if (typeof value === "string" && DAY.test(value)) {
    const at = new Date(`${value}T12:00:00Z`);
    if (Number.isNaN(at.getTime())) return words.nothing;
    return new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(at);
  }
  // An id is never shown, wherever it turns up.
  if (typeof value === "string" && UUID.test(value)) return words.chosen;
  if (typeof value === "number" && column.endsWith("_cents")) {
    const amount = value / 100;
    // The currency is the row's own. With none on the row, the amount is shown and no currency is made up.
    const its = row[`${column.slice(0, column.lastIndexOf(".") + 1)}currency`];
    if (typeof its === "string" && /^[a-z]{3}$/i.test(its)) {
      const currency = its.toUpperCase();
      return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(amount);
    }
    return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  }
  if (Array.isArray(value) || isRecord(value)) {
    const all = folded(spelled(value, showing));
    if (all !== "") return all;
    // Something is saved there, and none of it is a word to a person: how many, and not "nothing saved".
    const held = Array.isArray(value) ? value.length : Object.keys(value).length;
    return held === 0 ? words.nothing : words.items(Array.isArray(value) ? held : 1);
  }
  if (typeof value === "boolean") return value ? words.yes : words.no;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : words.nothing;
  // Words, or a whole number too long for a number. Anything else that could come here has no way to be written for a person.
  const shown = typeof value === "string" || typeof value === "bigint" ? folded(value.toString()) : "";
  return shown === "" ? words.nothing : shown;
}

/** Somebody's words in the quotation marks the answer's language uses. */
function quoted(text: string, showing: LouShowing): string {
  const [open, close] = WORDS[showing.locale].quote;
  return `${open}${text}${close}`;
}

/** The name of a record that was read, by its id. */
type NameOf = (id: string) => string | null;

/** What a condition compared with: never an id, and typed words in quotation marks. A record that was read is called by its name. */
function compared(column: string, value: unknown, showing: LouShowing, nameOf: NameOf = () => null): string {
  const words = WORDS[showing.locale];
  if (isId(column)) {
    if (Array.isArray(value)) return words.chosenOf(value.length);
    const name = typeof value === "string" ? nameOf(value) : null;
    return name === null ? words.chosen : quoted(folded(name, 80), showing);
  }
  const one = (single: unknown): string => (isWords(single) ? quoted(folded(single, 80), showing) : louShown(single, showing));
  return Array.isArray(value) ? value.slice(0, 10).map(one).join(", ") : one(value);
}

/** A column a condition names, as a person would say it: an id is "the record" or what it points at. */
function named(column: unknown, showing: LouShowing): string {
  const name = String(column);
  if (name === "id") return WORDS[showing.locale].row;
  return louColumnName(name.replace(/\.id$/, ""), showing.locale);
}

/** What a lookup looked for, in words: `calls where outcome is “voicemail”`. */
export function louLookupWords(lookup: Pick<LouLookup, "tool" | "input">, showing: LouShowing, nameOf: NameOf = () => null): string {
  const words = WORDS[showing.locale];
  const { input } = lookup;
  if (lookup.tool === "search") {
    const kinds = Array.isArray(input.kinds) ? input.kinds.map((kind) => louTableName(Object.hasOwn(KIND_TABLES, String(kind)) ? (KIND_TABLES[String(kind)] ?? "") : String(kind), showing.locale)).join(", ") : "";
    return words.search(folded(typeof input.about === "string" ? input.about : "", 120), kinds);
  }
  const from = typeof input.table === "string" ? input.table : null;
  const table = from === null ? words.records : louTableName(from, showing.locale);
  // What the rows are by a time they have or lack is said of the table itself: "tasks that are not finished".
  const states: string[] = [];
  const conditions = (Array.isArray(input.where) ? input.where : []).filter(isRecord).flatMap((condition) => {
    const column = String(condition.column);
    if (condition.op === "empty") {
      // "empty" with false is the lookup tool's way of asking for rows that have something there.
      const state = louStateName(from, column, condition.value === false, showing.locale);
      if (state === null) return [`${named(column, showing)} ${condition.value === false ? words.ops.filled : words.ops.empty}`];
      states.push(state);
      return [];
    }
    const { kind } = columnOf(typeof input.table === "string" ? input.table : null, column);
    const when = kind === "time" || kind === "date" ? words.whenOps[String(condition.op)] : undefined;
    const op = when ?? words.ops[String(condition.op)] ?? said(condition.op);
    return [`${named(column, showing)} ${op} ${compared(column, condition.value, showing, nameOf)}`];
  });
  const those = states.length === 0 ? table : words.being(table, states.join(words.and));
  // With nothing after it, the comma that sets the conditions off has nothing to set off.
  const alone = states.length === 0 ? words.all(table) : those.slice(0, -1);
  const looked = conditions.length === 0 ? alone : words.where(those, conditions.join(words.and));
  return typeof input.count_by === "string" ? words.countedBy(looked, named(input.count_by, showing)) : looked;
}

function narrowed(tool: string, input: Input): boolean {
  return tool === "search" || (Array.isArray(input.where) && input.where.length > 0);
}

function foundBy(lookup: LouLookup): number {
  if (lookup.kind === "count") return lookup.count ?? 0;
  if (lookup.kind === "rows") return lookup.rows.length;
  let total = 0;
  for (const row of lookup.rows) total += typeof row.count === "number" ? row.count : 0;
  return total;
}

function tableOf(lookup: LouLookup): string | null {
  return typeof lookup.input.table === "string" ? lookup.input.table : null;
}

/** Who wrote a value, as far as its own row says. When the row does not say, nobody is named. */
function writtenBy(lookup: LouLookup, row: Row, column: string): LouWrittenBy {
  // A search says so for the words of every row it finds. The customer's name beside them is nobody's words.
  if (row.written_by === "crew" || row.written_by === "customer") return column === "words" ? row.written_by : "unknown";
  // A value read through a link is the record's it leads to, and says so the same way.
  const table = columnOf(tableOf(lookup), column).tables.at(-1);
  const name = ownName(column);
  if (table === "messages" && name === "body") {
    // The lookup tool reads who wrote a text with every text it reads.
    const direction = row[`${column.slice(0, column.lastIndexOf(".") + 1)}direction`];
    if (direction === "inbound") return "customer";
    if (direction === "outbound" || direction === "note") return "crew";
  }
  if (table === "calls" && name === "voicemail_transcript") return "customer";
  if (table === "task_comments" && name === "body") return "crew";
  return "unknown";
}

/** A value as text that is the same whatever order its fields were written in. */
function ordered(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((one) => ordered(one)).join(",")}]`;
  if (!isRecord(value)) return JSON.stringify(value) ?? "null";
  const fields = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .toSorted((a, b) => a.localeCompare(b));
  return `{${fields.map((key) => `${JSON.stringify(key)}:${ordered(value[key])}`).join(",")}}`;
}

/** One tool asked one thing: two lookups with the same answer here are the same lookup. */
function asking(tool: string, input: Input): string {
  return `${tool} ${ordered(input)}`;
}

/** Every lookup of one request, and what the model is handed for each. */
export class LouLedger {
  readonly lookups: LouLookup[] = [];
  /** Lookups that did not work, through no fault of how they were asked. */
  failed = 0;
  readonly showing: LouShowing;
  /** What the model was handed for each lookup, by the tool and what it asked. */
  private readonly handedFor = new Map<string, unknown>();
  /**
   * What the person does themselves, as Lou was told of it in this request: for each
   * number, the sentence the server wrote for this person. `[[where T9]]` shows one of
   * these and nothing else, so Lou points at a thing it was told of and words none of it.
   */
  readonly theirs = new Map<number, string>();
  /**
   * The server's sentence over the cards, while something Lou proposed in this request
   * is kept, and null while nothing is. `[[proposed]]` shows it and nothing else, so what
   * stands over a card is never a sentence of Lou's own about a change.
   */
  proposed: string | null = null;
  /**
   * Why a change Lou wanted was not kept, where the reason is the person's to hear: for
   * each number, the server's own sentence, as the propose tool gave it in this request.
   * Each refusal has a number of its own, and its sentence says itself who or what it is
   * about. `[[why W3]]` shows one of these and nothing else, so the reason is never a
   * sentence of Lou's own, which the check of an answer would have no record to hold it to.
   */
  readonly whys = new Map<number, string>();
  /**
   * The rows of each lookup that a kept change names. A lookup whose every row is named was
   * a step on the way to the cards, which name their records themselves, so an answer need
   * not show it again. Every other lookup answers something the person asked, or found more
   * than the change names, and is shown by Lou or by the server.
   */
  readonly steps = new Map<string, Set<number>>();
  /**
   * How many searches had nothing to look through. Such a search is no lookup, since it
   * says nothing about the records, but the person asked something it was meant to answer:
   * the server says under the answer that it had nothing to look through.
   */
  unsearched = 0;

  /**
   * The rows that the changes still kept name, such as `L1.2`, and no others: what was on
   * the card of a change that was taken back is not on a card any more.
   */
  onCards(rows: Iterable<string>): void {
    this.steps.clear();
    for (const row of rows) {
      const [ref = "", number = ""] = row.split(".");
      const at = Number(number) - 1;
      if (ref === "" || !Number.isInteger(at) || at < 0) continue;
      const onCard = this.steps.get(ref) ?? new Set<number>();
      onCard.add(at);
      this.steps.set(ref, onCard);
    }
  }

  constructor(showing: LouShowing) {
    this.showing = showing;
  }

  /**
   * What a lookup asked before in this request was handed, or undefined when it is new.
   * A model sent back to write its answer again often asks the same thing again. Read a
   * second time it would be a second lookup with the same rows, and the plain list would
   * show them twice.
   */
  again(tool: string, input: Input): unknown {
    const handed = this.handedFor.get(asking(tool, input));
    if (!isRecord(handed)) return undefined;
    return { ...handed, again: `You asked exactly this before. It is ${String(handed.lookup)}, with the same rows and references, and was not read a second time.` };
  }

  /**
   * Keep a tool's result and return what the model reads: the same rows, each with its
   * reference. `of` is how many rows there are without the conditions, for a lookup
   * that found nothing.
   */
  record(tool: string, input: Input, result: unknown, of: number | null = null): unknown {
    if (this.lookups.length >= LOU_FACTS_LOOKUPS) {
      throw new LouToolRefusalError("That is as many lookups as one answer takes. Answer with what you have.");
    }
    const ref = `L${this.lookups.length + 1}`;
    const given = isRecord(result) ? result : {};
    const hits = Array.isArray(given.found) ? given.found : [];
    const rows = (Array.isArray(given.rows) ? given.rows : hits).filter((row) => isRecord(row));
    const more = given.more === true;
    if (tool === "search" && rows.length === 0) {
      // A search by meaning returns what is nearest. Finding nothing means there was nothing to search,
      // which says nothing about the records. It is not kept, so no answer can say "none" by it.
      this.unsearched += 1;
      return {
        found: [],
        note:
          "This search had nothing to look through, which says nothing about what the records hold. " +
          "It is not a lookup you can reference. Use query with contains for a word, a name or a number.",
      };
    }
    const grouped = input.count_by !== undefined;
    const counted = !grouped && input.count === true && rows.length === 1 && typeof rows[0]?.count === "number" ? rows[0].count : null;
    if (counted !== null) {
      this.lookups.push({ ref, tool, input, kind: "count", rows: [], count: counted, more: false, of: null });
      const handed = { lookup: ref, count: counted };
      this.handedFor.set(asking(tool, input), handed);
      return handed;
    }
    const empty = rows.length === 0;
    const own = Array.isArray(given.ids) && given.ids.length === rows.length ? given.ids : [];
    const ids = rows.map((_row, at): string | null => (typeof own[at] === "string" ? own[at] : null));
    this.lookups.push({ ref, tool, input, kind: grouped ? "groups" : "rows", rows, count: null, more, of: empty ? of : null, ids });
    const handed: Record<string, unknown> = {
      lookup: ref,
      rows: rows.map((row, index) => ({ row: `${ref}.${index + 1}`, ...row })),
      more,
    };
    if (grouped && !empty) {
      handed.note = `Each row is one value and how many rows have it. Show them with [[rows ${ref}: value, count]]. For all of them together, use [[sum ${ref}: count]]. [[count ${ref}]] does not work here.`;
    }
    if (empty && narrowed(tool, input)) {
      const without = of === null ? "" : `There are ${of} rows here without your conditions. `;
      handed.note =
        `Nothing matched. ${without}That is not the same as there being none: look wider if your conditions may be too narrow. ` +
        `To tell the person, put [[none ${ref}]] in your answer, which says exactly what was looked for.`;
    }
    this.handedFor.set(asking(tool, input), handed);
    return handed;
  }

  get(ref: string): LouLookup | undefined {
    return this.lookups.find((lookup) => lookup.ref === ref);
  }

  lookedAt(): LouLookedAt[] {
    return this.lookups.map((lookup) => ({
      ref: lookup.ref,
      words: this.words(lookup),
      found: foundBy(lookup),
      more: lookup.more,
    }));
  }

  /** Every piece of text that was read, for checking a name the model typed against. Never a time or an id. */
  texts(): string[] {
    const out: string[] = [];
    const walk = (value: unknown, depth: number): void => {
      if (depth > 6 || value === null || value === undefined) return;
      if (Array.isArray(value)) for (const one of value) walk(one, depth + 1);
      else if (isRecord(value)) for (const one of Object.values(value)) walk(one, depth + 1);
      else if (isWords(value)) out.push(value.slice(0, LOU_VALUE_READ));
    };
    for (const lookup of this.lookups) walk(lookup.rows, 0);
    return out;
  }

  /** Every number that was read, an amount also the way it is shown, for telling a sum of Lou's own from a sum over records. */
  /** What a record that was read is called, by its own id: a crew member's is the user. */
  nameOf(id: string): string | null {
    for (const lookup of this.lookups) {
      const key = tableOf(lookup) === "profiles" ? "user_id" : "id";
      for (const row of lookup.rows) {
        if (row[key] !== id) continue;
        // By its own name only. A task read with its customer and no title is not called by the customer's name.
        const column = [...CALLED].find((one) => holds(row, one)) ?? (lookup.tool === "search" && holds(row, "words") ? "words" : undefined);
        if (column !== undefined) return String(row[column]);
      }
    }
    return null;
  }

  /** What a lookup looked for, in words, with every record that was read called by its name. */
  words(lookup: LouLookup): string {
    return louLookupWords(lookup, this.showing, (id) => this.nameOf(id));
  }

  /** Words the records hold with a capital, in lower case: what a name looks like. Everyday words are left out. */
  names(): Set<string> {
    const out = new Set<string>();
    for (const text of this.texts()) {
      if (text.length > NAMING_CHARS) continue;
      for (const word of text.normalize("NFC").match(WORD) ?? []) {
        if (!/^\p{Lu}/u.test(word)) continue;
        for (const piece of word.split(/['’]/)) if (piece.length >= 3 && !louEverydayWord(piece)) out.add(piece.toLowerCase());
      }
    }
    return out;
  }

  numbers(): number[] {
    const out = new Set<number>();
    for (const lookup of this.lookups) {
      if (typeof lookup.count === "number") out.add(lookup.count);
      for (const row of lookup.rows) {
        for (const [column, value] of Object.entries(row)) {
          if (typeof value !== "number" || !Number.isFinite(value) || isId(column)) continue;
          out.add(value);
          if (column.endsWith("_cents")) out.add(value / 100);
        }
      }
    }
    return [...out];
  }
}

/** A value of a row read earlier, named where a condition's value goes: `L2.1.id`. */
const ROW_VALUE = /^(?:\[\[)?(L\d{1,2})\.(\d{1,3})\.([a-z][a-z0-9_.]{0,79})(?:\]\])?$/;

/**
 * A lookup's conditions with each row value named in them put in from that row, so that
 * the model can follow a record to what belongs to it without copying an id out.
 */
function pointed(input: Input, ledger: LouLedger): Input {
  if (!Array.isArray(input.where)) return input;
  const one = (value: unknown): unknown => {
    const pointing = typeof value === "string" ? ROW_VALUE.exec(value.trim()) : null;
    if (pointing === null) return value;
    const [, ref = "", index = "", column = ""] = pointing;
    const row = ledger.get(ref)?.rows[Number(index) - 1];
    const held = row !== undefined && Object.hasOwn(row, column) ? row[column] : null;
    if (held === null || held === undefined) {
      throw new LouToolRefusalError(`${ref}.${index} was read without ${column}. Look it up again with that column, then use it here.`);
    }
    return held;
  };
  const where = input.where.map((condition: unknown) => {
    if (!isRecord(condition)) return condition;
    return { ...condition, value: Array.isArray(condition.value) ? condition.value.map((value) => one(value)) : one(condition.value) };
  });
  return { ...input, where };
}

/**
 * Wrap a tool so that what it returns is kept, and the model reads it with references.
 * `countAll` says how many rows there are without the conditions, for a lookup that
 * found nothing.
 */
export function louKept<C>(
  tool: LouTool<C>,
  ledger: LouLedger,
  countAll?: (input: Input, context: C) => Promise<number | null>,
): LouTool<C> {
  return {
    spec: tool.spec,
    async run(asked, context) {
      const followed = pointed(asked, ledger);
      // What is kept is the request as the tool understood it, so the words shown for it describe the lookup that ran.
      const input = tool.understood === undefined ? followed : tool.understood(followed, context);
      const before = ledger.again(tool.spec.name, input);
      if (before !== undefined) return before;
      let result: unknown;
      try {
        result = await tool.run(input, context);
      } catch (error) {
        if (!(error instanceof LouToolRefusalError)) ledger.failed += 1;
        throw error;
      }
      const rows = isRecord(result) && Array.isArray(result.rows) ? result.rows : null;
      let of: number | null = null;
      const nothing = rows?.length === 0 && input.count !== true;
      if (countAll !== undefined && nothing && narrowed(tool.spec.name, input)) {
        // If that cannot be read, nothing is said of it.
        of = await countAll(input, context).catch(() => null);
      }
      return ledger.record(tool.spec.name, input, result, of);
    },
  };
}

export type LouRendered =
  /** `closing` is how many parts at the end are the server's lines on what was found and is not in the answer. */
  | { readonly ok: true; readonly text: string; readonly parts: readonly LouPart[]; readonly used: readonly string[]; readonly closing: number; readonly pointed: boolean }
  /** `problems` are words for the model, written here. They quote nothing from a record. */
  | { readonly ok: false; readonly problems: readonly string[]; readonly used: readonly string[] };

const REFERENCE = /\[\[([^\]\n]{1,200})\]\]/g;
/** What the model says of its own knowledge or working: shown marked as its own. */
const OWN = /\(\(([\s\S]{1,600}?)\)\)/g;
/** What Lou may call a draft of its own, in the sentence right over it. */
const DRAFT_WORDS = ["draft", "brouillon"];

/** A line of a draft: it starts with `>`. */
/** A draft line is told by how it starts, whatever space stands before the sign: a screen shows them all the same. */
const DRAFT_LINE = /^\s*>[ \t]?/u;
/** Every way a text can start a new line. A line a screen breaks at is a line here too, or a draft line could hide in the middle of one. */
const LINE_BREAKS = /\r\n?|[\v\f\u0085\u2028\u2029]/gu;
const lined = (written: string): string => written.replaceAll(LINE_BREAKS, "\n");
const ROW_FIELD = /^(L\d{1,2})\.(\d{1,3})\.([a-z][a-z0-9_.]{0,79})$/;
const ROWS_OF = /^rows (L\d{1,2})\s*:\s*([a-z0-9_., ]{1,300})$/;
const SUM_OF = /^sum (L\d{1,2})\s*:\s*([a-z][a-z0-9_.]{0,79})$/;
const COUNT_OF = /^count (L\d{1,2})$/;
const NONE_OF = /^none (L\d{1,2})$/;
const WHERE_OF = /^where T(\d{1,3})$/;
const WHY_OF = /^why W(\d{1,2})$/;
const FLAG_OF = /^flag (L\d{1,2})\.(\d{1,3})\.([a-z][a-z0-9_.]{0,79})$/;
/** A line that holds such a note, and one that holds it and nothing else. */
const FLAG_ON_LINE = /\[\[\s*flag\b/iu;
const WHY_ON_LINE = /\[\[\s*why\b/iu;
const WHY_LINE = /^[ \t]*\[\[why W\d{1,2}\]\][ \t]*$/u;
/** Told to the model where a reason does not stand by itself: words beside it, or a heading over it, would say who or what it is about. */
export const LOU_WHY_ALONE_PROBLEM =
  "[[why W1]] stands on a line of its own, with nothing else on that line, and the line over it does not end in a colon. The sentence Loonext shows there says itself what it is about.";
const FLAG_LINE = /^[ \t]*\[\[\s*flag [^\]\n]{1,200}\]\][ \t]*$/u;
/** The columns that hold words somebody typed, which could be written to give Lou orders. By the column's own name. */
const FLAG_TEXTS = new Set([
  "body",
  "words",
  "voicemail_transcript",
  "title",
  "name",
  "notes",
  "description",
  "business_name",
  "caller_name",
  "decided_by_name",
  "decline_reason",
  "file_name",
  "label",
  "address",
]);
/** How many texts one answer points out one by one. */
export const LOU_FLAGS_MOST = 3;

/** The columns a lookup's rows have, for telling the model which it may reference. Names of ours, never a record's words. */
function columnsOf(lookup: LouLookup | undefined): string {
  const names = [...new Set((lookup?.rows ?? []).flatMap((row) => Object.keys(row)))].filter((name) => /^[a-z][a-z0-9_.]*$/.test(name) && !isId(name));
  return names.length === 0 ? "" : ` Its rows have: ${names.join(", ")}.`;
}

function noneWords(lookup: LouLookup, showing: LouShowing, ledger?: LouLedger): string {
  const words = WORDS[showing.locale];
  const nothing = words.none(ledger === undefined ? louLookupWords(lookup, showing) : ledger.words(lookup));
  if (lookup.of === null) return nothing;
  return `${nothing} ${lookup.of === 0 ? words.noneAtAll : words.noneOf(lookup.of)}`;
}

/** A value of a lookup that counts by an id is an id. */
function hidden(lookup: LouLookup, column: string): boolean {
  return isId(column) || (lookup.kind === "groups" && column === "value" && isId(String(lookup.input.count_by)));
}

/**
 * Whether an answer shows less of a value than the record holds: a long text is shown to a
 * bound, and a search hands over only the start of a record's words. The end can be the part
 * that matters, so a value that was cut is never taken for one shown whole.
 */
function isCut(lookup: LouLookup, row: Row, column: string, showing: LouShowing): boolean {
  const held = row[column];
  // A checklist of twenty-five lines is one value, and its last line can be the one that matters.
  const value = Array.isArray(held) || isRecord(held) ? spelled(held, showing) : held;
  if (!isWords(value)) return false;
  if (lookup.tool === "search" && column === "words" && louSearchWordsCut(value)) return true;
  return value.length > LOU_VALUE_READ || tidied(value).length > LOU_VALUE_CHARS;
}

/**
 * What a lookup can be a step through: who or where something belongs to. A task, a text, a call or a
 * comment is what somebody asked about, and one that is found and passed over is always said.
 */
const STEPS = new Set(["contacts", "conversations", "company_members", "profiles", "phone_numbers", "tags"]);

/**
 * Whether a lookup was only a step on the way: each row's own id was asked by in a lookup of
 * another table, as when a customer is found by name and the tasks by that customer. Any other
 * id a row holds says nothing of it: five texts all hold the id of their conversation. And a
 * lookup with more rows than were read is never one, or the unread ones would go unsaid.
 */
function steppedOn(lookup: LouLookup, lookups: readonly LouLookup[]): boolean {
  if (lookup.more || lookup.rows.length === 0 || !STEPS.has(tableOf(lookup) ?? "")) return false;
  const asked = new Set<string>();
  for (const other of lookups) {
    if (other.input.table === lookup.input.table || !Array.isArray(other.input.where)) continue;
    for (const condition of other.input.where) {
      if (!isRecord(condition)) continue;
      for (const value of Array.isArray(condition.value) ? condition.value : [condition.value]) if (typeof value === "string" && UUID.test(value)) asked.add(value.toLowerCase());
    }
  }
  return lookup.rows.every((row) => typeof row.id === "string" && asked.has(row.id.toLowerCase()));
}

/**
 * Whether a lookup was only a step on the way: a kept change names a row of it, so a card
 * shows its record, or every row of it was asked by in another lookup. Any other lookup
 * answers something, and what it found or did not find is shown.
 */
export function louIsStep(ledger: LouLedger, lookup: LouLookup): boolean {
  return wholeOnCards(ledger, lookup) || steppedOn(lookup, ledger.lookups);
}

/** Whether a kept change names every row a lookup found, so that the cards show all of it. */
function wholeOnCards(ledger: LouLedger, lookup: LouLookup): boolean {
  const onCards = ledger.steps.get(lookup.ref);
  if (onCards === undefined || lookup.kind !== "rows" || lookup.more || lookup.rows.length === 0) return false;
  return lookup.rows.every((_, at) => onCards.has(at));
}

/** What the server says under an answer about lookups that left nothing to show: one that broke, a search with nothing to search. */
function wentWrong(ledger: LouLedger): string[] {
  const words = WORDS[ledger.showing.locale];
  return [...(ledger.failed > 0 ? [words.failed] : []), ...(ledger.unsearched > 0 ? [words.unsearched] : [])];
}

/** The column that is the text of a record somebody wrote or said, for the records that are one: a text, a voicemail, a comment, what a search found. */
function textOf(lookup: LouLookup): string | null {
  if (lookup.tool === "search") return "words";
  const table = tableOf(lookup) ?? "";
  return Object.hasOwn(TEXT_OF, table) ? (TEXT_OF[table] ?? null) : null;
}
const TEXT_OF: Readonly<Record<string, string>> = { messages: "body", calls: "voicemail_transcript", task_comments: "body" };

/** A record by its table and its own id, and whether it is one somebody wrote or said: a text, a voicemail, a comment. */
interface LouRecordKey {
  readonly key: string;
  readonly text: boolean;
}

function recordKey(table: unknown, id: unknown): LouRecordKey | null {
  if (typeof table !== "string" || typeof id !== "string" || id === "") return null;
  return { key: `${table}:${id.toLowerCase()}`, text: Object.hasOwn(TEXT_OF, table) };
}

/** Which record a row of a lookup is, when its own id was read: two lookups can find the same one. */
function recordOf(lookup: LouLookup, at: number): LouRecordKey | null {
  const row = lookup.rows[at];
  if (row === undefined) return null;
  if (lookup.tool === "search") return recordKey(typeof row.kind === "string" && Object.hasOwn(KIND_TABLES, row.kind) ? KIND_TABLES[row.kind] : null, row.id);
  return recordKey(tableOf(lookup), lookup.ids?.[at]);
}

/** The record a column read through a link is of, when the row holds the link's id: the customer whose name stands on a text. */
function recordLedTo(lookup: LouLookup, row: Row, column: string): LouRecordKey | null {
  if (lookup.tool === "search") {
    if (column === "customer") return recordKey("contacts", row.customer_id);
    return column === "task" ? recordKey("tasks", row.task_id) : null;
  }
  const link = column.lastIndexOf(".");
  return link === -1 ? null : recordKey(columnOf(tableOf(lookup), column).tables.at(-1), row[column.slice(0, link)]);
}

/** One value of one row, as a part that says where it is from. */
/** The column a value is of: in a count by something, the value of a group is that something's. */
/** What a person reads a column is called: a table's by the names file, a search's by its own short list. */
function nameShown(lookup: Pick<LouLookup, "tool">, column: string, locale: LouLocale): string {
  const found = WORDS[locale].foundNames;
  if (lookup.tool === "search" && Object.hasOwn(found, column)) return found[column] ?? "";
  return louColumnName(column, locale);
}

function columnShown(lookup: LouLookup, column: string): string {
  return lookup.kind === "groups" && column === "value" && typeof lookup.input.count_by === "string" ? lookup.input.count_by : column;
}

function valuePart(lookup: LouLookup, row: Row, column: string, showing: LouShowing): Extract<LouPart, { kind: "record" }> {
  const value = row[column];
  const words = holdsWords(value);
  return {
    kind: "record",
    text: louShown(value, showing, columnShown(lookup, column), row),
    shape: words ? "words" : "value",
    lookup: lookup.ref,
    table: tableOf(lookup),
    column,
    writtenBy: words ? writtenBy(lookup, row, column) : "unknown",
  };
}

const server = (text: string): LouPart => ({ kind: "server", text });
/** A figure the server worked out from what was read, or knows itself: a count, a sum, a conversion, the time now. */
const figure = (text: string): LouPart => ({ kind: "server", text, shape: "value" });

/**
 * The words a draft may fill in, by the table they are read from. A customer reads a draft, so
 * this is a written list: a name, an address, how a request or a quote stands, and what it says
 * it is for, which the customer was sent already. Every other column of words may hold what the
 * crew wrote for itself: a note on a customer, a comment, what a task is called or says.
 */
const DRAFT_WORDS_OF: Readonly<Record<string, readonly string[]>> = {
  contacts: ["name", "business_name", "address"],
  contact_addresses: ["address"],
  profiles: ["display_name"],
  tasks: ["addr_street", "addr_unit", "addr_city", "addr_state", "addr_postal_code", "addr_country"],
  payment_requests: ["description", "status"],
  quotes: ["description", "status"],
};

/** A time holds no words of anybody's, and neither does an amount of money. */
const DRAFT_KINDS = new Set(["time", "date", "clock"]);

function draftMayFill(lookup: LouLookup, row: Row, column: string): boolean {
  // A search hands back words of every kind of record under one name. Only a customer's own text is theirs to read again.
  if (lookup.tool === "search") return column === "at" || column === "customer" || (column === "words" && row.kind === "message" && row.written_by === "customer");
  const shown = columnShown(lookup, column);
  const { tables, kind } = columnOf(tableOf(lookup), shown);
  const table = tables.at(-1) ?? "";
  const name = ownName(shown);
  if (DRAFT_KINDS.has(kind) || name.endsWith("_cents")) return true;
  if (table === "messages" && name === "body") return writtenBy(lookup, row, column) === "customer";
  return Object.hasOwn(DRAFT_WORDS_OF, table) && (DRAFT_WORDS_OF[table] ?? []).includes(name);
}

/** A value as an answer shows it. One that is empty, or a no, says of which column: Lou's words do not get to. */
function shownPart(lookup: LouLookup, row: Row, column: string, showing: LouShowing): LouPart {
  const part = valuePart(lookup, row, column, showing);
  return says(row[column]) ? part : { ...part, text: `${part.text} (${nameShown(lookup, columnShown(lookup, column), showing.locale)})` };
}

/** What is left of a list after the rows shown: how many more, when every row was read, and otherwise that there are more. */
function rest(lookup: LouLookup, shown: number, showing: LouShowing): string | null {
  const words = WORDS[showing.locale];
  if (lookup.more) return words.moreUnread;
  const left = lookup.rows.length - shown;
  return left > 0 ? words.moreRows(left) : null;
}

interface Piece {
  readonly voice: LouVoice;
  readonly text: string;
}

/** The model's text by voice: a draft's lines, its own working, and the rest. References are still in each. */
function pieces(template: string): Piece[] {
  const out: Piece[] = [];
  const lines = template.split("\n");
  let at = 0;
  // A line with no letter and no figure between two lines of a draft is the draft's, empty or a lone full stop: a customer
  // reads both halves as one text, so they are checked as one. Read once from the end, so a long run of them costs nothing.
  const joins: boolean[] = [];
  let draftNext = false;
  for (let line = lines.length - 1; line >= 0; line -= 1) {
    const text = lines[line] ?? "";
    if (DRAFT_LINE.test(text)) draftNext = true;
    else if (/[\p{L}\p{N}]/u.test(text)) draftNext = false;
    joins[line] = draftNext;
  }
  const within = (line: number): boolean => joins[line];
  while (at < lines.length) {
    const draft = DRAFT_LINE.test(lines[at] ?? "");
    const block: string[] = [];
    for (; at < lines.length; at += 1) {
      const line = lines[at] ?? "";
      if (DRAFT_LINE.test(line) !== draft && !(draft && within(at))) break;
      block.push(draft ? line.replace(DRAFT_LINE, "") : line);
    }
    const text = block.join("\n") + (at < lines.length ? "\n" : "");
    if (draft) {
      out.push({ voice: "draft", text });
      continue;
    }
    let from = 0;
    for (const match of text.matchAll(OWN)) {
      out.push({ voice: "lou", text: text.slice(from, match.index) }, { voice: "own", text: (match[1] ?? "").trim() });
      from = match.index + match[0].length;
    }
    out.push({ voice: "lou", text: text.slice(from) });
  }
  return out.filter((piece) => piece.text !== "");
}

interface Pointed {
  readonly ref: string;
  readonly row: string;
  readonly column: string;
  /** Where in the answer's parts the value stands, when it stands in Lou's own wording and not in a draft. */
  readonly at?: number;
  /** How many references stood before it in its sentence. The words that may name it are those since the last one. */
  readonly nth?: number;
}

/** Words in a column's name that name no column: "at" stands before any time. */
const NAMES_NO_COLUMN = new Set(["at", "on", "in", "of", "by", "id", "user"]);

/**
 * What may stand in a sentence with nothing beside it, because it is what a value beside a
 * record is read as: the record's own name, its own text, what it says it is for, how it
 * stands and its amount. A written list. Every other value says which column it is.
 */
const STANDS_BARE = new Set(["title", "name", "display_name", "label", "body", "description", "status", "amount_cents"]);
/** A crew member a row leads to by "user" is who the row is: a member, their time off. */
const USER_IS_THE_ROW = new Set(["company_members", "member_time_off"]);
/** What a link is called where its own name would mislead: "phone number" is read as the customer's. */
const LINK_SAID: Readonly<Record<string, string>> = { phone_number_id: "business number" };
/** What the person a row leads to by "user" is to it, where the row says so: the link whose name says it. */
const USER_IS: Readonly<Record<string, string>> = { task_assignees: "assigned_user_id" };
/** Words in a name a person reads that name nothing by themselves, in English and French. */
const SMALL_WORDS = new Set("a an the of for to by in on at as or it is s de du des d la le les l à au aux par en un une et ou qui".split(" "));

/** Words as they are typed, lower case, with what an apostrophe joins taken apart: "l'échéance" holds "échéance". */
function typedWords(text: string): string[] {
  return (text.toLowerCase().normalize("NFC").match(WORD) ?? []).flatMap((word) => word.split(/['’]/));
}

/** What a search says a found record is, and not a value of it: "the note reads" names no column. */
const FOUND_IS = new Set(["kind", "written_by", "note"]);

interface ColumnSaid {
  /** What the server writes beside the value. */
  readonly said: string;
  /** Lou's words name the column with every one of these, or with any one of `any`. With none here, nothing of Lou's names it. */
  readonly all: readonly string[];
  readonly any: readonly string[];
  /** The words of `said`, which name it too, standing together: what the server would write is what Lou may. */
  readonly plain: readonly string[];
  /** The words of `all` name it only standing together, in this order: "the number for the business of Avery Stone" is no business number. */
  readonly together: boolean;
  /** It may stand with nothing beside it, as long as the words before it name no other column of its row. */
  readonly bare: boolean;
}

/**
 * The column a value in a sentence says it is of, in the server's words, unless Lou's words
 * before it name it. Everything says it but the short list above and the customer's name: a
 * record holds several times, amounts and people, and leads to other records that have a
 * status and a number of their own. "Is for Alex Chen" reads as the customer when Alex is who
 * the task is assigned to, "the amount is $50.00" as what was asked when it is what came in,
 * and "the status is closed" as the task's when it is its conversation's. Null where the row
 * itself is the person, who is never taken for anything else.
 */
function columnToSay(lookup: LouLookup, column: string, locale: LouLocale): ColumnSaid | null {
  const naming = (words: string): string[] => words.split(" ").filter((word) => word !== "" && !NAMES_NO_COLUMN.has(word));
  const aliases = (names: readonly string[]): string[] => names.flatMap((name) => (Object.hasOwn(COLUMN_WORDS, name) ? (COLUMN_WORDS[name] ?? "").split(" ") : []));
  const toSay = (label: string, how: Omit<ColumnSaid, "said" | "plain">): ColumnSaid => ({ said: label, plain: typedWords(label).filter((word) => !SMALL_WORDS.has(word)), ...how });
  const steps = column.split(".");
  const last = steps.pop() ?? "";
  if (lookup.tool === "search") {
    // What a search found has one text, one time and one customer, and they are read as what they are.
    return toSay(nameShown(lookup, column, locale), { all: naming(said(column)), any: [], together: false, bare: ["words", "customer", "at"].includes(column) });
  }
  if (CUSTOMER_COLUMNS.includes(column)) return toSay(louColumnName(column, locale), { all: naming(said(column)), any: [], together: steps.length > 0, bare: true });
  if (column === textOf(lookup)) return toSay(louColumnName(last, locale), { all: naming(said(last)), any: aliases([last]), together: false, bare: true });
  const table = tableOf(lookup) ?? "";
  if (steps.length === 0) return toSay(louColumnName(last, locale), { all: naming(said(last)), any: aliases([last]), together: false, bare: STANDS_BARE.has(last) });
  // What the row leads to it by: "assigned user", "created by", "conversation".
  const by = steps.map((step) => (Object.hasOwn(LINK_SAID, step) ? (LINK_SAID[step] ?? "") : said(`${step}.`))).join(" ");
  if (last === "display_name") {
    if (by !== "user") return toSay(louColumnName(column, locale), { all: naming(by), any: aliases(steps), together: true, bare: false });
    // "User" names nothing, so no word of Lou's says who this is, and the server always does.
    if (USER_IS_THE_ROW.has(table)) return null;
    const whose = Object.hasOwn(USER_IS, table) ? `${USER_IS[table] ?? ""}.display_name` : column;
    return { said: louColumnName(whose, locale), all: [], any: [], plain: [], together: true, bare: false };
  }
  // The other record's own value: "conversation status", "replaces quote amount". A word the link already ends in is said once.
  const own = said(last);
  const whole = by.endsWith(own) ? by : `${by} ${own}`;
  return toSay(louColumnName(column, locale), { all: naming(whole), any: [], together: true, bare: false });
}

/** What a value reads as once it is written: a time, a number, or words. An empty one is written in words. */
function looksLike(value: unknown): "time" | "number" | "words" {
  if (value instanceof Date || (typeof value === "string" && (TIME.test(value) || DAY.test(value)))) return "time";
  return typeof value === "number" ? "number" : "words";
}

/**
 * Where words name a column, or null when they don't. `typed` is the words in the order they
 * stand, and the answer is the places of the ones that name it, nearest the value: those words
 * are its name, and say nothing of a column with a shorter name. "The amount received is" names
 * what came in, and not the amount asked for as well.
 */
function namedAt(toSay: ColumnSaid, typed: readonly string[]): number[] | null {
  if (toSay.all.length > 0) {
    if (toSay.together) {
      const stand = [...typed.keys()].filter((index) => !NAMES_NO_COLUMN.has(typed[index] ?? ""));
      for (let at = stand.length - toSay.all.length; at >= 0; at -= 1) {
        const places = stand.slice(at, at + toSay.all.length);
        if (toSay.all.every((word, index) => typed[places[index] ?? -1] === word)) return places;
      }
    } else {
      const places = toSay.all.map((word) => typed.lastIndexOf(word));
      if (!places.includes(-1)) return places;
    }
  }
  const other = Math.max(...toSay.any.map((word) => typed.lastIndexOf(word)), -1);
  if (other !== -1) return [other];
  if (toSay.plain.length === 0) return null;
  // The name the server itself would write beside it, word for word in its order, whatever small words stand between.
  const stand = [...typed.keys()].filter((index) => !SMALL_WORDS.has(typed[index] ?? ""));
  for (let at = stand.length - toSay.plain.length; at >= 0; at -= 1) {
    const places = stand.slice(at, at + toSay.plain.length);
    if (toSay.plain.every((word, index) => typed[places[index] ?? -1] === word)) return places;
  }
  return null;
}

/** Values of different rows of one lookup, of different columns, in one sentence: a title beside another row's time. */
function crossed(sentence: readonly Pointed[]): string | null {
  for (const ref of new Set(sentence.map((one) => one.ref))) {
    const of = sentence.filter((one) => one.ref === ref);
    if (new Set(of.map((one) => one.row)).size > 1 && new Set(of.map((one) => one.column)).size > 1) return ref;
  }
  return null;
}

/** A time or a sentence the server wrote that ends in a full stop of its own. */
function closesItself(part: LouPart | undefined): boolean {
  if (!part?.text.endsWith(".")) return false;
  return part.kind === "server" || (part.kind === "record" && part.shape === "value");
}

/** The answer's plain text: a record's words in quotation marks, and each other voice marked as what it is. */
/** A sentence that opens with one of these speaks of what the sentence before it named. */
const SPEAKS_OF_THE_LAST = new Set(
  "it its it's it’s they they're they’re their them he he's he’s she she's she’s his her him il elle ils elles son sa ses leur leurs".split(" "),
);
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
/** A name or a title is short. The words of a long text are everyday ones, which say nothing of whose it is. */
const NAMING_CHARS = 80;

/**
 * The words that tell a row from the others: those of its short text values, apart from
 * everyday ones. A value that is one word, such as a priority of "urgent", is the row's own
 * however everyday the word is, unless it only says what kind of record the row is.
 */
function namingWords(row: Row, into: Set<string>): void {
  for (const value of Object.values(row)) {
    if (!isWords(value) || value.length > NAMING_CHARS) continue;
    const words = value.toLowerCase().normalize("NFC").match(WORD) ?? [];
    for (const word of words) {
      for (const piece of word.split(/['’]/)) if (piece.length >= 3 && !(words.length === 1 ? louKindWord(piece) : louEverydayWord(piece))) into.add(piece);
    }
  }
}

/** The table a column is in, with the tables its links pass through, and what kind of value it holds: "time", "one of a|b", "yes/no", "text". */
function columnOf(table: string | null, column: string): { tables: string[]; kind: string } {
  if (table === null) return { tables: [], kind: "" };
  const steps = column.split(".");
  const last = steps.pop() ?? "";
  const tables = [table];
  let at = table;
  for (const step of steps) {
    const links = Object.hasOwn(LOU_FOLLOWS, at) ? LOU_FOLLOWS[at] : undefined;
    const leads = links !== undefined && Object.hasOwn(links, step) ? links[step] : undefined;
    if (leads === undefined) return { tables, kind: "" };
    [at = ""] = leads.split(".");
    tables.push(at);
  }
  const columns = Object.hasOwn(LOU_READABLE, at) ? LOU_READABLE[at] : undefined;
  return { tables, kind: columns !== undefined && Object.hasOwn(columns, last) ? (columns[last] ?? "") : "" };
}

/** What people call the records of a table, in the two languages Lou writes. Never a word that says how one stands: a voicemail is a call with that outcome. */
const NOUNS: Readonly<Record<string, string>> = {
  tasks: "task tasks tâche tâches",
  contacts: "customer customers contact contacts client clients cliente clientes",
  conversations: "conversation conversations thread threads",
  messages: "text texts message messages note notes texto textos",
  calls: "call calls appel appels",
  profiles: "crew member members person people équipe membre membres personne personnes",
  company_members: "crew member members person people équipe membre membres personne personnes",
  payment_requests: "request requests demande demandes",
  quotes: "quote quotes devis soumission soumissions",
  task_comments: "comment comments commentaire commentaires",
  scheduled_messages: "text texts message messages texto textos",
  templates: "reply replies réponse réponses",
  tags: "tag tags étiquette étiquettes",
  phone_numbers: "phone line lines ligne lignes",
};

/**
 * What a kind of record is called in more than one word. "Payment" alone says money came in,
 * which is true of a request only once it was paid: there the word is the paid time's.
 */
const NOUN_PHRASES: Readonly<Record<string, readonly (readonly string[])[]>> = {
  payment_requests: [
    ["payment", "request"],
    ["payment", "requests"],
    ["demande", "de", "paiement"],
    ["demandes", "de", "paiement"],
  ],
};

/** The tables whose rows are people and businesses: what one of them is called is a name. A tag or a saved reply has a name too, and it is typed text. */
const PEOPLE_TABLES = new Set(["contacts", "profiles", "company_members", "calls"]);

/** What a search finds, by the tables above. */
const KIND_TABLES: Readonly<Record<string, string>> = {
  message: "messages",
  task: "tasks",
  contact: "contacts",
  call: "calls",
  task_comment: "task_comments",
};

/** Other words people have for a column, by its own name: in French, and in English where the name is not the word. */
const COLUMN_WORDS: Readonly<Record<string, string>> = {
  title: "titled titre",
  name: "named nom",
  display_name: "named nom",
  business_name: "nom entreprise",
  caller_name: "nom",
  due_at: "échéance prévu prévue",
  done_at: "finished completed terminé terminée terminés terminées fait faite",
  paid_at: "payment payments paiement paiements payé payée payés payées",
  amount_cents: "montant",
  status: "statut état",
  priority: "priorité",
  body: "texte contenu",
  address: "adresse",
  phone_e164: "number téléphone",
  caller_e164: "number téléphone",
  number_e164: "téléphone",
  created_at: "créé créée créés créées",
  assigned_user_id: "assignee assigné assignée assignés assignées",
  amount_received_cents: "received reçu reçue reçus reçues",
  amount_refunded_cents: "refunded remboursé remboursée remboursés remboursées",
  voicemail_transcript: "transcription",
  started_at: "début",
  outcome: "résultat",
  cancelled_at: "canceled annulé annulée",
  expires_at: "expiry expiration",
  sent_at: "envoyé envoyée",
  confirmed_at: "confirmé confirmée",
  closed_at: "fermé fermée",
  email: "courriel",
  role: "rôle",
};

/** What a record is called for what it does not have yet, by table and column: a task with no done time is open. */
const WITHOUT: Readonly<Record<string, string>> = {
  "tasks.done_at": "open ouvert ouverte ouverts ouvertes",
  "payment_requests.paid_at": "unpaid impayé impayée impayés impayées",
};

/** A sentence that a full stop, a question mark or an exclamation mark ended. Three dots end nothing. */
const ENDED = /(?<![.…])[.!?]["”»)\s]*$/u;
/** Where a sentence ends inside Lou's words. */
const SENTENCE_END = /\n|;|[.!?]+["”»)]*(?=\s|$)/gu;

/** The words a column goes by: the database's name for it, the name a person reads in their language, and the others above for each of its steps. */
function columnWords(column: string, into: Set<string>, locale: LouLocale): void {
  wordsIn([said(column), louColumnName(column, locale), ...column.split(".").map((step) => (Object.hasOwn(COLUMN_WORDS, step) ? COLUMN_WORDS[step] : ""))], into);
}

/** The columns that hold what a person or a business is called. */
const PERSON_COLUMNS = new Set(["name", "display_name", "business_name", "caller_name", "customer"]);

/** Whether a column holds what a person or a business is called. */
function isPerson(table: string | null, column: string): boolean {
  const name = ownName(column);
  return PERSON_COLUMNS.has(name) && (name === "customer" || PEOPLE_TABLES.has(columnOf(table, column).tables.at(-1) ?? ""));
}

/** Whether a value says something: not empty, and for a yes or no, a yes. */
function says(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "" && value !== false;
}

/** The columns that hold somebody's own words, where saying whose they are matters. */
const SAID_COLUMNS = new Set(["body", "words", "voicemail_transcript"]);

/** Whose words a row's values shown are, when one of them is somebody's text. */
function saidBy(lookup: LouLookup, row: Row, columns: readonly string[]): LouWrittenBy {
  for (const column of columns) {
    if (!SAID_COLUMNS.has(column) || !holds(row, column)) continue;
    const by = writtenBy(lookup, row, column);
    if (by !== "unknown") return by;
  }
  return "unknown";
}

/** Whether a column holds texts that a customer wrote in some rows and the crew in others: a message, or what a search found. */
function bothWrite(lookup: LouLookup, column: string): boolean {
  return lookup.tool === "search" || columnOf(tableOf(lookup), column).tables.at(-1) === "messages";
}

/** What the people on one side of a text are called, as far as its row and its lookup say: the crew, or the customer. */
function sideWords(lookup: LouLookup, row: Row, ledger: LouLedger, crew: boolean): Set<string> {
  const out = new Set<string>();
  const theirs = (column: string): boolean => PERSON_COLUMNS.has(ownName(column)) && (ownName(column) === "display_name") === crew;
  wordsIn(Object.keys(row).filter((column) => theirs(column)).map((column) => row[column]), out);
  for (const one of Array.isArray(lookup.input.where) ? lookup.input.where : []) {
    if (isRecord(one) && typeof one.column === "string" && theirs(one.column)) wordsIn([one.value], out);
  }
  // A text of a conversation or a customer read by its own id is that customer's.
  if (!crew) for (const word of lookedForWords(lookup, ledger)) out.add(word);
  return out;
}

/** Every word of what a person or a business is called in anything that was read or looked for. */
function peopleWords(ledger: LouLedger): Set<string> {
  const out = new Set<string>();
  for (const lookup of ledger.lookups) {
    for (const row of lookup.rows) {
      wordsIn(Object.keys(row).filter((column) => PERSON_COLUMNS.has(ownName(column))).map((column) => row[column]), out);
    }
    for (const one of Array.isArray(lookup.input.where) ? lookup.input.where : []) {
      if (isRecord(one) && typeof one.column === "string" && PERSON_COLUMNS.has(ownName(one.column))) wordsIn([one.value], out);
    }
  }
  return out;
}

const LOU_WRITER_PROBLEM = {
  crew: "The text you show was written by the crew, and a name beside a text reads as its writer's. Show it with no customer's name in the sentence: Loonext writes whose words it is and who it was for. For what a customer wrote, look up messages with direction inbound.",
  customer: "The text you show is a customer's own words, and a name beside a text reads as its writer's. Show it with no other person's name in the sentence: Loonext writes whose words it is.",
} as const;

/** He, she and they beside a text point at somebody: beside the crew's own text, at the customer. */
const THIRD_PERSON = new Set("he she him his her hers they them their il elle ils elles lui son sa ses leur leurs".split(" "));

const LOU_WRITERS_PROBLEM =
  "The list you show holds texts by customers and texts by the crew, and a name over texts reads as their writer's. Show the list with no person's name in your words: Loonext writes whose words each one is. For what a customer wrote, look up messages with direction inbound.";

/** Which end of an order by a time the first row of a lookup is. */
function firstOf(lookup: LouLookup | undefined): "newest" | "oldest" | null {
  const [order] = lookup !== undefined && Array.isArray(lookup.input.order) ? lookup.input.order : [];
  if (lookup === undefined || !isRecord(order) || typeof order.column !== "string") return null;
  const { kind } = columnOf(tableOf(lookup), order.column);
  if (kind !== "time" && kind !== "date") return null;
  return order.descending === true ? "newest" : "oldest";
}

/** Stands in Lou's words where a finding was shown: no letter, so no rule reads it as a word. */
const FINDING = "\u0001";
/** The columns that say which record a row is, best first. */
const NAMING_COLUMNS = ["title", "name", "display_name", "label", "customer", "task", "contact_id.name", "task_id.title", "conversation_id.contact_id.name", "description", "value"];
/** The columns that say whose a row is: the customer it is for. */
const CUSTOMER_COLUMNS = ["contact_id.name", "customer", "conversation_id.contact_id.name"];
/** The columns that hold what a record is called. */
const CALLED = new Set(["title", "name", "display_name", "label"]);
/** How much of a name is shown beside a value. */
const LABEL_CHARS = 60;
const LETTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** The start of a long text. Cut between letters as a person reads them, so no emoji or accent is halved. */
function startOf(text: string): string {
  if (text.length <= LABEL_CHARS) return text;
  let out = "";
  for (const { segment } of LETTERS.segment(text)) {
    if (out.length + segment.length > LABEL_CHARS) break;
    out += segment;
  }
  return `${out.trimEnd()}…`;
}

/** Whether a row holds words in a column. */
function holds(row: Row, column: string): boolean {
  const value = row[column];
  return isWords(value) && value.trim() !== "";
}

/** A customer's number, read beside the name for when no name is saved. */
function isCustomersNumber(column: string): boolean {
  return column === "customer_phone" || column === "contact_id.phone_e164" || column.endsWith(".contact_id.phone_e164");
}

/**
 * The column that says whose a row is, as far as it was read: the customer's name, their
 * number when they are saved with no name, or the empty name itself when the row points at
 * nobody. Null when it cannot be told. An empty name alone says too little: a customer in the
 * Trash, or one this person may not read, is not "no customer saved". Nobody's is said only
 * of a row whose own link is empty.
 */
function customerOf(row: Row, found: boolean): string | null {
  const byName = CUSTOMER_COLUMNS.find((column) => holds(row, column));
  if (byName !== undefined) return byName;
  if (found) {
    if (holds(row, "customer_phone")) return "customer_phone";
    // A task and a call hold the link themselves. A text and a comment reach it through another record, and a customer's own row is nobody else's.
    const own = row.kind === "task" || row.kind === "call";
    // A found row leaves out what is empty, so no link is an empty link.
    return own && (row.customer_id ?? null) === null ? "customer" : null;
  }
  const asked = CUSTOMER_COLUMNS.find((column) => Object.hasOwn(row, column));
  if (!asked?.endsWith(".name")) return null;
  const link = asked.slice(0, -".name".length);
  if (holds(row, `${link}.phone_e164`)) return `${link}.phone_e164`;
  return !link.includes(".") && Object.hasOwn(row, link) && row[link] === null ? asked : null;
}

/**
 * The columns of a row to write beside its values, given the ones a sentence shows already:
 * what the record is called, and the customer it is for. Lou's words may say "Avery's visit"
 * in a way no rule reads as a name. With the record's own title and customer beside the time,
 * the person reads whose it is from the server.
 */
function labelsOf(row: Row, shown: readonly string[], found = false): string[] {
  const out: string[] = [];
  const main = labelOf(row);
  if (main !== null && !shown.some((column) => NAMING_COLUMNS.includes(column) || column === "words")) out.push(main);
  // Whose a record is stands beside it also when it is nobody's: a voicemail from a number no customer has, shown in an answer about a customer, would otherwise read as theirs.
  const customer = customerOf(row, found);
  if (customer !== null && !out.includes(customer) && !shown.includes(customer)) out.push(customer);
  // Money says nothing of whether it came in. How its record stands is written beside every amount.
  for (const column of shown) {
    const status = `${column.slice(0, column.lastIndexOf(".") + 1)}status`;
    if (column.endsWith("_cents") && holds(row, status) && !shown.includes(status) && !out.includes(status)) out.push(status);
  }
  for (const column of sincePaid(row, shown)) if (!out.includes(column)) out.push(column);
  return out;
}

/**
 * "Paid" does not say that the money stayed. The columns of a row that say what happened to money
 * after it came in, for each record something is shown of, its amount, how it stands, what it is
 * for or who it is from: how much went back, or when where the amount is not known, and when the
 * payment was disputed. Without those shown already, and none for nearly every record.
 */
function sincePaid(row: Row, shown: readonly string[]): string[] {
  const out: string[] = [];
  // The record a column is in, and every record on the way to it: a customer's name shown of a payment is shown of that payment.
  const ways = new Set<string>();
  for (const column of shown) {
    const steps = column.split(".").slice(0, -1);
    for (let upTo = 0; upTo <= steps.length; upTo += 1) ways.add(steps.slice(0, upTo).map((step) => `${step}.`).join(""));
  }
  for (const of of ways) {
    const held = LOU_SINCE_PAID.map((column) => `${of}${column}`).filter((column) => (row[column] ?? null) !== null);
    const [opened, ended] = [`${of}disputed_at`, `${of}dispute_outcome`];
    // The business won: the money is where it was, and nothing is said. Unless the day of the dispute is shown, which alone would read as one still open.
    const stayed = row[ended] === LOU_DISPUTE_WON && !shown.includes(opened);
    const telling = held.filter((column) => {
      // The amount that went back says more than the day it did, and one of the two is enough.
      if (ownName(column) === "refunded_at") return !held.some((other) => other.endsWith("_cents"));
      // A dispute that has ended is said by how it ended: the bank is no longer asking.
      if (column === opened) return !held.includes(ended);
      return column !== ended || !stayed;
    });
    out.push(...telling.filter((column) => !shown.includes(column)));
  }
  return out;
}

/** A row's labels as parts in brackets, to put after a value of it. */
function labelParts(lookup: LouLookup, row: Row, labels: readonly string[], showing: LouShowing, by: LouWrittenBy = "unknown"): LouPart[] {
  const out: LouPart[] = [];
  // Whose words a text is stands with it in the server's words: "from Avery" beside the crew's own text would otherwise read as Avery's.
  if (by !== "unknown") out.push(server(` (${WORDS[showing.locale].by[by]}`));
  for (const column of labels) {
    const at = out.length;
    if (CUSTOMER_COLUMNS.includes(column) && !holds(row, column)) {
      out.push(server(`${at === 0 ? " (" : ", "}${WORDS[showing.locale].nobodys}`));
      continue;
    }
    const name = valuePart(lookup, row, column, showing);
    // What a record is called needs no saying. Whose it is does: "(contact name: ...)" beside a crew member's name is not that person's other name.
    const whose = isCustomersNumber(column) ? WORDS[showing.locale].unnamed : `${nameShown(lookup, column, showing.locale)}: `;
    const lead = CUSTOMER_COLUMNS.includes(column) || ownName(column) === "status" || LOU_SINCE_PAID.includes(ownName(column)) || isCustomersNumber(column) ? whose : "";
    out.push(server(`${at === 0 ? " (" : ", "}${lead}`), { ...name, text: startOf(name.text) });
  }
  if (out.length > 0) out.push(server(")"));
  return out;
}

/** The column of a row that says which record it is, if the lookup asked for one. */
function labelOf(row: Row): string | null {
  for (const column of NAMING_COLUMNS) {
    const value = row[column];
    if (isWords(value) && value.trim() !== "") return column;
  }
  return null;
}

/** Every word in the texts of a row, as typed words are compared. */
function wordsIn(values: readonly unknown[], into: Set<string>): void {
  for (const value of values) {
    if (!isWords(value)) continue;
    for (const word of value.toLowerCase().normalize("NFC").match(WORD) ?? []) for (const piece of word.split(/['’]/)) into.add(piece);
  }
}

/**
 * The names a lookup holds by its own conditions, so that every row of it is that record's:
 * a column that says what a record is called, of the row or of a record it leads to, that
 * equals or contains what was typed, and a link that equals a record read in this answer.
 * That record stands with its own name and the customer it is for, and with nothing of how it
 * was found: the comments on a task that was found by who it is assigned to are not that
 * person's comments. A condition that leaves something out, takes one of several, or looks
 * inside a long text says nothing about whose a row is, and neither does what a search was about.
 */
function lookedForWords(lookup: LouLookup, ledger: LouLedger): Set<string> {
  const out = new Set<string>();
  const where = Array.isArray(lookup.input.where) ? lookup.input.where : [];
  for (const one of where) {
    if (typeof one !== "object" || one === null) continue;
    const { column, op, value } = one as { column?: unknown; op?: unknown; value?: unknown };
    if (typeof column !== "string" || typeof value !== "string" || (op !== "=" && op !== "contains")) continue;
    // What a record is called, of the row itself or of a record it leads to: "assigned_user_id.display_name".
    if (CALLED.has(column.slice(column.lastIndexOf(".") + 1))) {
      wordsIn([value], out);
      continue;
    }
    if (op !== "=" || !isId(column) || !UUID.test(value)) continue;
    for (const other of ledger.lookups) {
      // A crew member's own key is the user, every other record's is its id.
      const key = tableOf(other) === "profiles" ? "user_id" : "id";
      for (const row of other.rows) {
        if (row[key] !== value) continue;
        wordsIn([...CALLED, ...CUSTOMER_COLUMNS].map((naming) => row[naming]), out);
      }
    }
  }
  return out;
}

/**
 * The people a lookup holds by its own conditions: a person's or a business's name that was
 * looked for, and the people of a record read by its own id. A title, a label or a text that was
 * looked for is typed text, and the model chooses what it looks for: tasks whose title contains
 * "bill is settled" would otherwise stand behind those words beside anything found.
 */
function lookedForPeople(lookup: LouLookup, ledger: LouLedger): Set<string> {
  const out = new Set<string>();
  const table = tableOf(lookup);
  for (const one of Array.isArray(lookup.input.where) ? lookup.input.where : []) {
    if (!isRecord(one) || typeof one.column !== "string" || typeof one.value !== "string") continue;
    if (one.op !== "=" && one.op !== "contains") continue;
    if (isPerson(table, one.column)) {
      wordsIn([one.value], out);
      continue;
    }
    if (one.op !== "=" || !isId(one.column) || !UUID.test(one.value)) continue;
    for (const other of ledger.lookups) {
      const key = tableOf(other) === "profiles" ? "user_id" : "id";
      for (const row of other.rows) {
        if (row[key] !== one.value) continue;
        wordsIn(Object.keys(row).filter((column) => isPerson(tableOf(other), column)).map((column) => row[column]), out);
      }
    }
  }
  return out;
}

/** Whether the first row of a lookup ordered by a time is still to come: its time has not passed. */
function stillToCome(lookup: LouLookup | undefined, showing: LouShowing): boolean {
  const [order] = lookup !== undefined && Array.isArray(lookup.input.order) ? lookup.input.order : [];
  const value = lookup !== undefined && isRecord(order) && typeof order.column === "string" ? lookup.rows[0]?.[order.column] : undefined;
  if (typeof value !== "string" || showing.now === undefined) return false;
  // A task done ahead of its time is not to come, and one not known to be open is not either.
  const [row] = lookup?.rows ?? [];
  if (lookup !== undefined && tableOf(lookup) === "tasks" && !(row !== undefined && Object.hasOwn(row, "done_at") && row.done_at === null)) return false;
  // A day with no time is still to come through the whole of that day here.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value >= new Intl.DateTimeFormat("en-CA", { timeZone: showing.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(showing.now);
  }
  const at = Date.parse(value);
  return Number.isFinite(at) && at >= showing.now.getTime();
}

/** What may stand between the end of one sentence and the first word of the next: space, a list's mark, an opening quote. */
const LEADS_IN = /[\s\-*\u2022"“«]/u;

/**
 * Whether the word at this place opens a sentence: nothing stands before it, or the end of the
 * sentence or line before it. Read backwards from the word, so that a long answer costs no more
 * for each word than a short one.
 */
export function louOpensAt(text: string, at: number): boolean {
  let before = at;
  while (before > 0 && LEADS_IN.test(text.charAt(before - 1))) {
    if (text.charAt(before - 1) === "\n") return true;
    before -= 1;
  }
  return before === 0 || ".!?".includes(text.charAt(before - 1));
}

/**
 * A lookup of which one sentence shows a row's value beside a word of Lou's own that names
 * another of its rows and not the one shown: a name typed from the first row beside the
 * second row's time. The database pairs records. Typed, a name pairs with whatever stands next.
 */

function typedNames(wrote: string, ledger: LouLedger, own: ReadonlySet<string>, opens = false): { typed: Set<string>; names: Set<string> } {
  const typed = new Set<string>();
  /** Words typed with a capital that are no everyday word: somebody's or something's name. */
  const names = new Set<string>();
  const normal = wrote.normalize("NFC");
  for (const found of normal.matchAll(new RegExp(WORD.source, WORD.flags))) {
    const [word] = found;
    // Where Lou's own sentence opens, a column's name has its capital from standing there: "Rue" before a street.
    // Anywhere else, and in a draft or in the person's words, a capital is a name's.
    const opening = opens && louOpensAt(normal, found.index);
    for (const piece of word.split(/['’]/)) {
      typed.add(piece.toLowerCase());
      // A day of the week is read as a day, and the person's own name is nobody's record.
      if (!/^\p{Lu}/u.test(word) || piece.length < 2 || louEverydayWord(piece) || louDayWord(piece)) continue;
      if (!(opening && louNamesAColumn(piece))) names.add(piece.toLowerCase());
    }
  }
  // A name the records hold is a name however it is typed: "avery's visit".
  for (const name of ledger.names()) if (typed.has(name) && !louDayWord(name)) names.add(name);
  for (const mine of own) names.delete(mine);
  return { typed, names };
}

function misnamed(
  wrote: string,
  sentence: readonly Pointed[],
  whole: ReadonlySet<string>,
  ledger: LouLedger,
  own: ReadonlySet<string>,
  opens = false,
): { ref: string; why: "other" | "nowhere" } | null {
  // Words beside no value name no row wrongly. They are not read here: an answer of a thousand such sentences
  // would otherwise be read again from its start at the end of each one.
  if (sentence.length === 0 && whole.size === 0) return null;
  const { typed, names } = typedNames(wrote, ledger, own, opens);
  if (typed.size === 0) return null;
  for (const ref of new Set(sentence.map((one) => one.ref))) {
    const lookup = ledger.get(ref);
    if (lookup === undefined) continue;
    const rows = new Set(sentence.filter((one) => one.ref === ref).map((one) => Number(one.row) - 1));
    const shown = new Set<string>();
    const others = new Set<string>();
    for (const [index, row] of lookup.rows.entries()) {
      // Any word of the row shown is its own, also one from a long text of it.
      if (rows.has(index)) wordsIn(Object.values(row), shown);
      else namingWords(row, others);
    }
    for (const word of typed) if (others.has(word) && !shown.has(word)) return { ref, why: "other" };
    // A name beside a value is the row's own, or one the lookup itself looked for.
    const lookedFor = lookedForWords(lookup, ledger);
    for (const name of names) if (!shown.has(name) && !lookedFor.has(name)) return { ref, why: "nowhere" };
  }
  // A list, a count or a sum is of every row there is: a name beside it is every row's, or what the lookup looked for.
  for (const ref of whole) {
    const lookup = ledger.get(ref);
    if (lookup === undefined) continue;
    const lookedFor = lookedForWords(lookup, ledger);
    const each = lookup.rows.map((row) => {
      const words = new Set<string>();
      wordsIn(Object.values(row), words);
      return words;
    });
    for (const name of names) {
      if (lookedFor.has(name)) continue;
      if (each.length === 0 || lookup.more || !each.every((words) => words.has(name))) return { ref, why: "nowhere" };
    }
  }
  return null;
}

/**
 * The server's own words a screen needs to draw an answer's pieces, in the answer's language: the
 * line that stands over every draft, the mark beside what Lou worked out itself, and the quotation
 * marks round a record's words. A screen takes them from here and writes none of them itself, so
 * what stands over a draft is the same sentence wherever the answer is read.
 */
export function louScreenWords(locale: LouShowing["locale"]): { draft: string; own: string; quote: readonly [string, string] } {
  const { draft, own, quote } = WORDS[locale];
  return { draft, own, quote };
}

export function louPartsText(parts: readonly LouPart[], showing: LouShowing): string {
  const words = WORDS[showing.locale];
  let text = "";
  let draft = false;
  let last: LouPart | undefined;
  for (const part of parts) {
    // A draft is marked as one whatever it opens with: a customer's text filled in first is still what Lou put there.
    const drafting = part.kind === "draft" || (part.kind === "record" && part.draft === true);
    if (drafting && !draft) text += `${text === "" || text.endsWith("\n") ? "" : "\n"}${words.draft}\n> `;
    draft = drafting;
    // In a draft a name stands as the customer will read it, with no quotation marks.
    if (part.kind === "record") text += part.shape === "words" && part.draft !== true ? quoted(part.text, showing) : part.text;
    else if (part.kind === "own") text += `${part.text} ${words.own}`;
    else if (part.kind === "draft") text += (part.text.startsWith(".") && closesItself(last) ? part.text.slice(1) : part.text).replaceAll("\n", "\n> ").replace(/\n> $/, "\n");
    else if (part.kind === "lou" && part.text.startsWith(".") && closesItself(last)) {
      // A value that ends in a full stop, such as "2:30 p.m.", at the end of a sentence.
      text += part.text.slice(1);
    } else text += part.text;
    last = part;
  }
  return text
    .replaceAll(/[ \t]+\n/g, "\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Fill the model's references in from the lookups. A reference to something that was not
 * looked up, or was not found, is a problem and nothing is shown.
 */
export function louRender(template: string, ledger: LouLedger, given: readonly string[] = [], person: readonly string[] = []): LouRendered {
  /** The words of the names the server gave: the person's own and the workspace's. */
  const own = new Set<string>();
  wordsIn(given, own);
  const { showing } = ledger;
  const problems: string[] = [];
  const used = new Set<string>();
  const parts: LouPart[] = [];
  let sentence: Pointed[] = [];
  /** Whether what is being read is a draft or a note, and not Lou's own plain words. */
  let inDraft = false;
  /** In a draft itself, which the customer would read: nothing of the server's goes into it. */
  let drafting = false;
  /** The values the draft being read fills in. */
  let drafted: Pointed[] = [];
  /** Lou's own words in the sentence being read, and those of the sentences before it that showed no value: "Avery Stone:" and then a line. */
  const wrote = { text: "", before: "" };
  /** Where in `parts` each row's last value of this sentence stands. */
  let placed = new Map<string, number>();
  /** The lookups this sentence shows whole: as a list, a count or a sum. */
  let whole = new Set<string>();
  /** The longer names of the kinds of record a sentence shows. */
  let phrases: (readonly string[])[] = [];
  /** The texts a sentence lists: whose words they are decides what may be typed over them. */
  let texts: { lookup: LouLookup; rows: Row[]; column: string }[] = [];
  /**
   * What in this sentence says how a record stands, so that Lou's words may say it too: the
   * name of a column shown ("due", "done"), a short value shown ("paid"), and what the lookup
   * shown asked for by "=" ("urgent").
   */
  let backing = new Set<string>();
  /** The words of a column this sentence shows that holds nothing: "paid" beside an empty paid_at. */
  let empty = new Set<string>();
  /** This sentence shows a count or a sum, and this one that a lookup found nothing. */
  let tallied = false;
  let nothing = false;
  /** Whether the answer tells the person where they do something themselves. */
  let theirsShown = false;
  /** This sentence holds the date and time now. */
  let nowed = false;
  /** The texts the answer has pointed out as speaking to Lou, each once. */
  const flagged = new Set<string>();
  /** Every value shown whole so far, outside a draft: a note stands only under the text it is about. */
  const shownWhole = new Set<string>();
  /** The lookups the answer shows whole somewhere, as a list, a count or a sum, and the rows of each lookup it shows one by one. */
  const everWhole = new Set<string>();
  const rowsShown = new Map<string, Set<number>>();
  /** The records the answer shows a value of outside a draft, by table and id, and of those the ones whose own text it shows. */
  const recordsShown = new Set<string>();
  const textsShown = new Set<string>();
  /** A value of a row was shown, by Lou's reference or as a name the server put beside one. */
  const seen = (lookup: LouLookup, row: Row, column: string): void => {
    const itself = recordOf(lookup, lookup.rows.indexOf(row));
    if (itself !== null) {
      recordsShown.add(itself.key);
      if (column === textOf(lookup)) textsShown.add(itself.key);
    }
    const led = recordLedTo(lookup, row, column);
    if (led !== null) recordsShown.add(led.key);
  };
  /** Rows a draft took a value from. Each is named under its draft, and the person is shown nothing else of it. */
  const rowsDrafted = new Map<string, Set<number>>();
  /** Of those, the rows whose own text a draft holds. A text whose customer's name alone is in a draft was never in front of the person. */
  const textsDrafted = new Map<string, Set<number>>();
  const noned = new Set<string>();
  /** Words about how a record stands, from sentences that showed nothing yet. */
  let standing: string[] = [];
  /** Lou's words that stand over the next finding as its heading: a line that no full stop ended. */
  let heading = "";
  /** The lookups a line of Lou's showed one row's value of, when no full stop ended it: it stands over what comes next. */
  let headed = new Set<string>();
  /**
   * What the records shown stand behind in Lou's words: what they are called, a column that
   * holds a value in every row shown, a status every row shown has, and what the lookup
   * asked for of every row. A column that is empty backs nothing, and typed text never does.
   */
  const backs = (lookup: LouLookup, columns: readonly string[], rows: readonly Row[]): void => {
    const table = tableOf(lookup);
    const tables = new Set<string>(table === null ? [] : [table]);
    if (lookup.tool === "search") {
      for (const row of rows) tables.add(KIND_TABLES[String(row.kind)] ?? "");
    }
    for (const column of columns) {
      const { tables: through, kind } = columnOf(table, column);
      for (const one of through) tables.add(one);
      // Rows that were not all read back nothing, and are not said to be empty either.
      if (rows.length === 0) continue;
      const into = rows.every((row) => says(row[column])) ? backing : empty;
      columnWords(column, into, showing.locale);
      // A time is a time whatever its column is called: "the due time", "la date".
      if (kind === "time" || kind === "date") wordsIn(["time date heure"], into);
    }
    // A status every row shown has is theirs to be called by, whether or not it is shown: "the urgent task".
    const [first] = rows;
    for (const [column, value] of Object.entries(first ?? {})) {
      if (!isWords(value) || !columnOf(table, column).kind.startsWith("one of")) continue;
      if (rows.every((row) => row[column] === value)) wordsIn([value.replaceAll("_", " ")], backing);
    }
    // Counted by a customer's name, the groups are customers: "Tasks by customer".
    if (typeof lookup.input.count_by === "string") for (const one of columnOf(table, lookup.input.count_by).tables) tables.add(one);
    for (const one of tables) {
      wordsIn([Object.hasOwn(NOUNS, one) ? NOUNS[one] : said(one)], backing);
      if (Object.hasOwn(NOUN_PHRASES, one)) phrases.push(...(NOUN_PHRASES[one] ?? []));
    }
    if (typeof lookup.input.count_by === "string") columnWords(lookup.input.count_by, backing, showing.locale);
    for (const one of Array.isArray(lookup.input.where) ? lookup.input.where : []) {
      if (!isRecord(one) || typeof one.column !== "string") continue;
      const { kind } = columnOf(table, one.column);
      // A condition every row met: it has that status, or it holds something in that column.
      if (one.op === "=" && kind.startsWith("one of") && isWords(one.value)) wordsIn([one.value.replaceAll("_", " ")], backing);
      const filled = one.op === "empty" ? one.value === false : one.op !== "!=" && one.op !== "in" && one.value !== false;
      if (filled) columnWords(one.column, backing, showing.locale);
    }
    // What the rows do not have yet: every one of them shown, or by what the lookup asked.
    const without = (column: string): void => {
      const key = `${columnOf(table, column).tables.at(-1) ?? ""}.${ownName(column)}`;
      if (Object.hasOwn(WITHOUT, key)) wordsIn([WITHOUT[key]], backing);
    };
    for (const column of Object.keys(first ?? {})) if (rows.every((row) => Object.hasOwn(row, column) && row[column] === null)) without(column);
    for (const one of Array.isArray(lookup.input.where) ? lookup.input.where : []) {
      if (isRecord(one) && typeof one.column === "string" && one.op === "empty" && one.value !== false) without(one.column);
    }
    for (const word of backing) empty.delete(word);
  };
  const misnames = (other: { ref: string; why: "other" | "nowhere" } | null): void => {
    if (other?.why === "other") {
      problem(
        `One sentence shows a value of one row of ${other.ref} beside a name or a word of yours that belongs to another of its rows. Name a record only by its own values, by reference, as in [[${other.ref}.2.title]].`,
      );
    } else if (other !== null) {
      problem(
        `Your words name somebody or something beside a value of ${other.ref}, and neither the row shown nor what ${other.ref} looked for holds that name. Show the row's own name by reference, or look it up by that name.`,
      );
    }
  };
  /** A sentence of Lou's own, which shows nothing: it speaks to the person, in plain words for what can be done next, and names nobody. */
  const spoken = (text: string): void => {
    // "Sure." speaks to the person and is an answer all the same: an offer names what can be done.
    if (!louSpeaksToPerson(text) || louBare(text)) problem(LOU_OWN_PROBLEM);
    // The shape holds how it opens. What follows is held to plain words for what Lou or the person can do, and names nobody.
    const outside = louOwnWordsOutside(text, own);
    if (outside.length > 0) problem(louOwnWordsProblem(outside));
  };
  /** The lookups a value was taken from in this sentence: a row's value, a list, a count or a sum. */
  let valued = new Set<string>();
  /** The row the last sentence that showed one was about. When it showed several rows of a lookup, the row is "*": none of them alone. */
  let last: { ref: string; row: string; columns: Set<string> } | null = null;
  const problem = (told: string): void => {
    if (problems.length < 6 && !problems.includes(told)) problems.push(told);
  };
  const closed = (overDraft = false): void => {
    // The time now is no record's time and no condition of a lookup. Beside a list it reads as one: "done from <now> on:" over
    // what was done since Monday. So it stands in a sentence that shows nothing else and that ends, and is no heading.
    if (nowed && (sentence.length > 0 || whole.size > 0 || noned.size > 0 || (/\p{L}/u.test(wrote.text) && !ENDED.test(wrote.text)))) {
      problem(LOU_NOW_ALONE_PROBLEM);
    }
    // One row's value beside the whole of its lookup, or on the line over it, reads as said of every row.
    const ofAll = sentence.find((shown) => whole.has(shown.ref))?.ref ?? [...headed].find((one) => whole.has(one));
    if (ofAll !== undefined) {
      problem(
        `A value of one row of ${ofAll} stands beside the list, the count or the sum of ${ofAll}, or on the line over it, where it reads as said of every row. Leave it out: Loonext writes over each list and beside each count what it holds. A row's own value goes in a sentence of its own, ended with a full stop.`,
      );
    }
    // A line that shows nothing and that no full stop ended, "Here they are:", leaves the line before it standing over what comes.
    if (sentence.length > 0 || whole.size > 0) headed = new Set(inDraft || ENDED.test(wrote.text) ? [] : sentence.map((shown) => shown.ref));
    else if (ENDED.test(wrote.text)) headed = new Set();
    const ref = crossed(sentence);
    if (ref !== null) {
      problem(
        `One sentence took values from different rows of ${ref}. The values in a sentence come from one row. For several rows use [[rows ${ref}: ...]], which keeps each row's values together.`,
      );
    }
    // Which record goes with which is the database's to say. Two lookups in one sentence are paired by the model.
    if (valued.size > 1) {
      const [first, second] = [...valued].toSorted();
      problem(
        `One sentence took values from ${first} and ${second}. Which record goes with which is the database's to say, not yours: follow a link with a dot in one lookup, as in contact_id.name, or give each lookup a sentence of its own. [[count L1]] and [[sum L1: column]] both work on one lookup of rows.`,
      );
    }
    misnames(misnamed(`${wrote.before}\n${wrote.text}`, sentence, whole, ledger, own, !inDraft));
    // Whose words a text is, is the server's to say. A name beside a text reads as its writer's, so only the writer's stands there.
    for (const shown of sentence) {
      const lookup = SAID_COLUMNS.has(ownName(shown.column)) ? ledger.get(shown.ref) : undefined;
      const row = lookup?.rows[Number(shown.row) - 1];
      if (lookup === undefined || row === undefined || !bothWrite(lookup, shown.column)) continue;
      const by = writtenBy(lookup, row, shown.column);
      if (by === "unknown") continue;
      const theirs = sideWords(lookup, row, ledger, by === "crew");
      const people = peopleWords(ledger);
      const typed = `${wrote.before} ${heading} ${wrote.text}`.toLowerCase().normalize("NFC").match(WORD) ?? [];
      const bits = typed.flatMap((word) => word.split(/['’]/));
      const byName = bits.some((word) => word.length >= 2 && people.has(word) && !theirs.has(word) && !own.has(word) && !louEverydayWord(word));
      const other = (column: string): boolean => PERSON_COLUMNS.has(ownName(column)) && (ownName(column) === "display_name") !== (by === "crew");
      const paired = sentence.some((one) => one.ref === shown.ref && one.row === shown.row && other(one.column));
      // The line before, showing who the text was for, reads as who wrote it. So does "she says" beside the crew's own text.
      const led = last !== null && last.ref === shown.ref && last.row === shown.row && !last.columns.has(shown.column) && [...last.columns].some((one) => other(one));
      const byPronoun = by === "crew" && bits.some((word) => THIRD_PERSON.has(word));
      if (byName || paired || led || byPronoun) problem(LOU_WRITER_PROBLEM[by]);
    }
    // A list of texts by both sides, or by one, is held the same way: a name over it is the writers' or it is nobody's to type.
    for (const listed of texts) {
      const sides = new Set(listed.rows.map((row) => writtenBy(listed.lookup, row, listed.column)));
      sides.delete("unknown");
      if (sides.size === 0) continue;
      const [by = "crew"] = sides;
      const theirs = new Set<string>();
      if (sides.size === 1) for (const row of listed.rows) for (const word of sideWords(listed.lookup, row, ledger, by === "crew")) theirs.add(word);
      const people = peopleWords(ledger);
      const typed = `${wrote.before} ${heading} ${wrote.text}`.toLowerCase().normalize("NFC").match(WORD) ?? [];
      if (typed.flatMap((word) => word.split(/['’]/)).some((word) => word.length >= 2 && people.has(word) && !theirs.has(word) && !own.has(word) && !louEverydayWord(word))) {
        problem(sides.size === 1 && by !== "unknown" ? LOU_WRITER_PROBLEM[by] : LOU_WRITERS_PROBLEM);
      }
    }
    // A time or a number says which one it is, unless Lou's words before it do, as in "due [[L1.1.due_at]]". A record
    // holds several times, and the time of the last message shown bare under what the lookup asked for would be read as that time.
    // Only the words since the value before it name a value, and the heading names the first: "the due date is A and it
    // was made B" names each once, whichever way round the two were filled in.
    const between = wrote.text.split(FINDING);
    const columnSaid = new Set<LouPart>();
    // The values of rows that stand in Lou's own wording, each with its row.
    const rowValues = sentence.flatMap((shown) => {
      const lookup = ledger.get(shown.ref);
      const row = lookup?.rows[Number(shown.row) - 1];
      const { at } = shown;
      if (lookup === undefined || row === undefined || at === undefined) return [];
      if (lookup.kind !== "rows" || !says(row[shown.column])) return [];
      return [{ shown, lookup, row, at, nth: shown.nth ?? 0 }];
    });
    // The words after a value name things too: "A created this and B is assigned" says of each what the other is. Up to
    // the next value they may name that value, which is theirs to name. Anything else they name, and every value of the
    // sentence says which column it is.
    const namedAfter = rowValues.some((one) => {
      const after = typedWords(between[one.nth + 1] ?? "");
      if (after.length === 0) return false;
      const next = rowValues.find((other) => other.nth === one.nth + 1);
      const nextToSay = next === undefined ? null : columnToSay(next.lookup, next.shown.column, showing.locale);
      const nexts = nextToSay === null ? [] : (namedAt(nextToSay, after) ?? []);
      const left = after.map((word, index) => (nexts.includes(index) ? "" : word));
      // The values of one sentence are one row's, so the columns it has are the ones a word can name.
      return Object.keys(one.row).some((other) => {
        if (hidden(one.lookup, other) || (one.lookup.tool === "search" && FOUND_IS.has(other))) return false;
        const theirs = columnToSay(one.lookup, other, showing.locale);
        return theirs !== null && namedAt(theirs, left) !== null;
      });
    });
    for (const { shown, lookup, row, at, nth } of rowValues.toReversed()) {
      const toSay = columnToSay(lookup, shown.column, showing.locale);
      if (toSay === null) continue;
      // An empty word between the two, so that the end of a heading and the start of the sentence never stand together.
      const typed = [...(nth === 0 ? typedWords(heading) : []), "", ...typedWords(between[nth] ?? "")];
      const naming = namedAt(toSay, typed) ?? [];
      // Words that name another column of the row would be read as what this value is: "the status is" before a title.
      // The words of its own name are its own, so "the amount received" before what came in names nothing else.
      const others = typed.map((word, index) => (naming.includes(index) ? "" : word));
      const looks = looksLike(row[shown.column]);
      const another = Object.keys(row).some((other) => {
        if (other === shown.column || hidden(lookup, other) || (lookup.tool === "search" && FOUND_IS.has(other))) return false;
        // A time is never taken for an amount, nor an amount for a time. Words can be taken for anything.
        if (looks !== "words" && looksLike(row[other]) !== looks) return false;
        const theirs = columnToSay(lookup, other, showing.locale);
        if (theirs === null) return false;
        return namedAt(theirs, others) !== null || (namedAt(theirs, typed) ?? []).some((place) => !naming.includes(place));
      });
      // An amount that no word before it names is told from another amount in the sentence only by saying which it is, and a time from another time.
      const amongOthers = looks !== "words" && naming.length === 0 && rowValues.some((one) => one.shown !== shown && looksLike(one.row[one.shown.column]) === looks);
      if (!namedAfter && !another && !amongOthers && (toSay.bare || naming.length > 0)) continue;
      // After where a long value was cut, which is said right at the cut.
      const after = isCut(lookup, row, shown.column, showing) ? at + 2 : at + 1;
      const label = server(` (${toSay.said})`);
      columnSaid.add(label);
      parts.splice(after, 0, label);
      // What is written beside a row goes after this.
      for (const [key, index] of placed) if (index >= at) placed.set(key, index + 1);
    }
    // A value shown without its record's name gets the name from the server, so that whatever stands around it, the person sees whose it is.
    const unnamed = new Set<string>();
    for (const [key, at] of [...placed].toSorted((a, b) => b[1] - a[1])) {
      const [from = "", index = ""] = key.split(".");
      const lookup = ledger.get(from);
      const row = lookup?.rows[Number(index) - 1];
      if (lookup === undefined || row === undefined) continue;
      const columns = sentence.filter((shown) => shown.ref === from && shown.row === index).map((shown) => shown.column);
      const labels = labelsOf(row, columns, lookup.tool === "search");
      const beside = labelParts(lookup, row, labels, showing, saidBy(lookup, row, columns));
      for (const label of labels) seen(lookup, row, label);
      if (labels.length === 0 && !columns.some((column) => NAMING_COLUMNS.includes(column) || column === "words")) {
        // A row that has no name of its own is at least one of what was looked for.
        unnamed.add(key);
        if (beside.pop() === undefined) beside.push(server(` (${ledger.words(lookup)})`));
        else beside.push(server(`, ${ledger.words(lookup)})`));
      }
      // One pair of brackets after a value: "(assigned, contact name: ...)".
      const before = parts[at];
      const [opens] = beside;
      if (before !== undefined && columnSaid.has(before) && opens !== undefined) {
        parts[at] = server(before.text.slice(0, -1));
        beside[0] = server(`, ${opens.text.slice(2)}`);
      }
      parts.splice(at + 1, 0, ...beside);
    }
    const rows = new Set(sentence.map((one) => `${one.ref}.${one.row}`));
    const [one] = sentence;
    if (rows.size === 1 && one !== undefined) {
      const columns = new Set(sentence.map((shown) => shown.column));
      const moved = last !== null && (last.ref !== one.ref || last.row !== one.row);
      const [opener = ""] = wrote.text.toLowerCase().match(WORD) ?? [];
      // Only a value that could not be given its record's name is held to these: the name beside it says whose it is.
      const bare = unnamed.has(`${one.ref}.${one.row}`);
      if (bare && moved && SPEAKS_OF_THE_LAST.has(opener)) {
        problem(
          'A sentence that opens with "it", "they" or the like shows a value of another record than the sentence before it was about. Show that record\'s own name or title in the sentence.',
        );
      } else if (bare && moved && last?.ref === one.ref && sentence.length === 1 && !last.columns.has(one.column)) {
        problem(
          `A sentence shows one value of another row of ${one.ref} than the sentence before it, with nothing that says which record it is. Show that row's name or title with it, or use [[rows ${one.ref}: ...]].`,
        );
      }
      last = { ref: one.ref, row: one.row, columns };
    } else if (one !== undefined) {
      last = { ref: one.ref, row: "*", columns: new Set(sentence.map((shown) => shown.column)) };
    }
    let trailing = false;
    // What Lou writes next is a draft, and its own words may say so.
    if (overDraft) for (const word of DRAFT_WORDS) backing.add(word);
    if (ledger.lookups.length > 0) {
      // A sentence that only confirms, or opens by it: "You do.", "You do, and the next is ...".
      if (LOU_AGREES_SHORT.test(wrote.text)) problem(LOU_AGREE_PROBLEM);
      // How a record stands is the record's to say: in Lou's words only beside the value or the condition that says it.
      // Said in a heading, it is held to what the next sentence shows.
      const stood = [...standing, ...louStandingWords(wrote.text)];
      const shows = sentence.length > 0 || whole.size > 0;
      if (shows) {
        for (const word of stood) if (!backing.has(word)) problem(louStandingProblem(word));
        standing = [];
      } else standing = stood;
      if (shows || nothing) {
        // Beside a finding, and over one as its heading, Lou's words only join. Whatever else they would say is the record's to say.
        const names = new Set(own);
        const called = new Set<string>();
        for (const from of [...valued, ...noned]) {
          const lookup = ledger.get(from);
          if (lookup === undefined) continue;
          for (const word of lookedForPeople(lookup, ledger)) names.add(word);
          // A title is typed text and says what it likes, and so does what a tag is called. What a person or a business is called is a name.
          for (const row of lookup.rows) {
            wordsIn(Object.keys(row).filter((column) => isPerson(tableOf(lookup), column === "value" ? String(lookup.input.count_by) : column)).map((column) => row[column]), called);
          }
        }
        const alone = whole.size === 0 && rows.size === 1 && one?.row === "1";
        const first = alone ? firstOf(ledger.get(one.ref)) : null;
        const beside = { backed: backing, empty, names, called, first, ahead: first === "oldest" && stillToCome(ledger.get(one?.ref ?? ""), showing), tallied, phrases };
        for (const told of louBesideProblems(`${heading} ${wrote.text}`, beside)) problem(told);
        heading = "";
      } else if (ENDED.test(wrote.text)) {
        // A sentence that ended and showed nothing is Lou's own. It is read by itself, and stands over nothing that follows.
        spoken(wrote.text);
        trailing = true;
      } else if (wrote.text.trim() !== "") {
        // Words that no full stop ended stand over what comes next, as its heading.
        heading = `${heading} ${wrote.text}`;
      }
    }
    // Words of a sentence that showed no value may be a heading for the next one.
    if (sentence.length > 0 || valued.size > 0) wrote.before = "";
    // An empty line adds no word to it: thousands of them would otherwise be read again at every line.
    else if (!trailing && wrote.text.trim() !== "") wrote.before = `${wrote.before} ${wrote.text}`;
    sentence = [];
    placed = new Map();
    whole = new Set();
    phrases = [];
    texts = [];
    backing = new Set();
    empty = new Set();
    tallied = false;
    nothing = false;
    nowed = false;
    noned.clear();
    wrote.text = "";
    valued = new Set();
  };

  const fill = (reference: string): void => {
    const field = ROW_FIELD.exec(reference);
    // A note is a sum on figures the person typed, so nothing of a record goes into it.
    if (inDraft && !drafting) { problem("A note in double round brackets holds a sum and no reference. Put the reference outside it, in a sentence of its own."); return; }
    // A list, a count or a sum comes with the server's words for what it is, and those are for the person, not for a customer.
    if (drafting && field === null) {
      problem("In a draft, double square brackets take one value of one row, as in [[L1.1.due_at]], and nothing else. Put a list, a count, a sum or a conversion before the draft.");
      return;
    }
    if (field !== null) {
      const [, ref = "", index = "", column = ""] = field;
      const lookup = ledger.get(ref);
      const row = lookup?.rows[Number(index) - 1];
      if (lookup === undefined || row === undefined) { problem(`[[${reference}]] names a row that was not looked up.`); return; }
      if (hidden(lookup, column)) { problem(`[[${reference}]] is an id, which means nothing to a person. Show a name, a title or a time.`); return; }
      if (!Object.hasOwn(row, column)) { problem(`[[${reference}]] names a column that ${ref} did not return.${columnsOf(lookup)}`); return; }
      used.add(ref);
      valued.add(ref);
      backs(lookup, [column], [row]);
      if (drafting) {
        if (!draftMayFill(lookup, row, column)) { problem(louDraftFillProblem(reference)); return; }
        // A customer would be sent a text that stops in the middle, and nothing of the server's stands in a draft to say so.
        if (isCut(lookup, row, column, showing)) { problem(louDraftCutProblem(reference)); return; }
        // The value alone: a record's name and its customer beside it would be sent to the customer with the rest.
        if (!says(row[column])) { problem(`[[${reference}]] is empty, and a draft cannot say so to a customer. Leave it out of the draft.`); return; }
        parts.push({ ...valuePart(lookup, row, column, showing), draft: true });
        rowsDrafted.set(ref, (rowsDrafted.get(ref) ?? new Set<number>()).add(Number(index)));
        if (column === textOf(lookup)) textsDrafted.set(ref, (textsDrafted.get(ref) ?? new Set<number>()).add(Number(index)));
        sentence.push({ ref, row: index, column });
        drafted.push({ ref, row: index, column });
        return;
      }
      parts.push(shownPart(lookup, row, column, showing));
      // A value filled into a draft shows the person nothing of its row: only what stands outside one counts.
      rowsShown.set(ref, (rowsShown.get(ref) ?? new Set<number>()).add(Number(index)));
      seen(lookup, row, column);
      sentence.push({ ref, row: index, column, at: parts.length - 1, nth: wrote.text.split(FINDING).length - 1 });
      if (isCut(lookup, row, column, showing)) parts.push(server(WORDS[showing.locale].cutHere));
      else shownWhole.add(`${ref}.${index}.${column}`);
      // What the server writes beside the row goes after where the value was cut.
      placed.set(`${ref}.${index}`, parts.length - 1);
      return;
    }
    const list = ROWS_OF.exec(reference);
    if (list !== null) {
      const [, ref = "", listed = ""] = list;
      const lookup = ledger.get(ref);
      if (lookup === undefined || lookup.kind === "count") { problem(`[[rows ${ref}: ...]] names a lookup that has no rows to list.`); return; }
      if (lookup.rows.length === 0) { problem(`${ref} found nothing, so it has no rows to list. Use [[none ${ref}]].`); return; }
      const columns = listed
        .split(",")
        .map((column) => column.trim())
        .filter((column) => column.length > 0);
      // A found record says whose it is only when it is somebody's, so a column may be one that only some rows have.
      if (columns.length === 0 || columns.some((column) => !lookup.rows.some((row) => Object.hasOwn(row, column)))) {
        problem(`[[rows ${ref}: ...]] names a column that ${ref} did not return.${columnsOf(lookup)}`);
        return;
      }
      if (columns.some((column) => hidden(lookup, column))) { problem(`[[rows ${ref}: ...]] lists an id, which means nothing to a person.`); return; }
      used.add(ref);
      valued.add(ref);
      whole.add(ref);
      everWhole.add(ref);
      const shown = lookup.rows.slice(0, LOU_FACTS_ROWS_SHOWN);
      for (const column of columns) if (SAID_COLUMNS.has(ownName(column)) && bothWrite(lookup, column)) texts.push({ lookup, rows: shown.filter((row) => holds(row, column)), column });
      // What holds for the rows shown is not known of rows that were not: then a column backs nothing.
      backs(lookup, columns, lookup.more || shown.length < lookup.rows.length ? [] : shown);
      // What the list is a list of is the server's to say, over it: "the open tasks" typed over a list of all of them is read against that.
      parts.push(server(`\n${ledger.words(lookup)}:`));
      for (const row of shown) {
        parts.push(server("\n- "));
        // A row that has no such column shows nothing for it: it was not asked of that row, so nothing is said.
        const held = columns.filter((one) => Object.hasOwn(row, one));
        // What the record is called and what somebody wrote stand as they are. Every other value says which column it is:
        // a time shown bare under what the lookup asked for would be read as that time, whatever time it is.
        const called = held.find((one) => CALLED.has(one)) ?? held.find((one) => NAMING_COLUMNS.includes(one) && !one.includes("."));
        for (const [at, column] of held.entries()) {
          const bare = lookup.kind !== "rows" || column === called || SAID_COLUMNS.has(column) || !says(row[column]);
          const lead = `${at > 0 ? ", " : ""}${bare ? "" : `${nameShown(lookup, column, showing.locale)}: `}`;
          if (lead !== "") parts.push(server(lead));
          parts.push(shownPart(lookup, row, column, showing));
          seen(lookup, row, column);
          if (isCut(lookup, row, column, showing)) parts.push(server(WORDS[showing.locale].cutHere));
          else shownWhole.add(`${ref}.${lookup.rows.indexOf(row) + 1}.${column}`);
        }
        // A line of a list is read by itself, so it says which record it is, and whose words a text is.
        if (lookup.kind === "rows") {
          const labels = labelsOf(row, held, lookup.tool === "search");
          parts.push(...labelParts(lookup, row, labels, showing, saidBy(lookup, row, held)));
          for (const label of labels) seen(lookup, row, label);
        }
      }
      const left = rest(lookup, shown.length, showing);
      parts.push(server(left === null ? "\n" : `\n- ${left}\n`));
      return;
    }
    const sum = SUM_OF.exec(reference);
    if (sum !== null) {
      const [, ref = "", column = ""] = sum;
      const lookup = ledger.get(ref);
      if (lookup === undefined || lookup.kind === "count" || lookup.rows.length === 0) {
        problem(`[[sum ${ref}: ...]] names a lookup that has no rows to add up.`);
        return;
      }
      if (lookup.more) { problem(`${ref} did not read every row, so its sum would be short. Look it up so that all rows come back.`); return; }
      let total = 0;
      for (const row of lookup.rows) {
        const value = row[column];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          problem(`[[sum ${ref}: ${column}]] names a column that is not a number in every row.`);
          return;
        }
        total += value;
      }
      const first = lookup.rows[0] ?? {};
      const currency = `${column.slice(0, column.lastIndexOf(".") + 1)}currency`;
      if (column.endsWith("_cents") && lookup.rows.some((row) => row[currency] !== first[currency])) {
        problem(`${ref} holds amounts in more than one currency, which do not add up. Look each currency up by itself.`);
        return;
      }
      used.add(ref);
      valued.add(ref);
      whole.add(ref);
      everWhole.add(ref);
      backs(lookup, [column], lookup.rows);
      tallied = true;
      // What was added up stands beside the sum, in the server's words.
      // How the records added up stand goes with it: a sum of requests is not money that came in.
      const status = `${column.slice(0, column.lastIndexOf(".") + 1)}status`;
      const stand = column.endsWith("_cents") ? [...new Set(lookup.rows.map((row) => row[status]).filter((value) => isWords(value)))] : [];
      const stands = stand.length === 0 ? "" : `, ${nameShown(lookup, status, showing.locale)}: ${stand.map((value) => quoted(value, showing)).join(", ")}`;
      // And how many of them had money go back, or are disputed: what was added up is then more than what stayed.
      const of = column.slice(0, column.lastIndexOf(".") + 1);
      const has = (row: Row, one: string): boolean => (row[`${of}${one}`] ?? null) !== null;
      const back = ["refunded_at", "amount_refunded_cents"];
      // A dispute counts as one while the bank decides, and after that by how it ended. One the business won is money that stayed.
      const ends = [...new Set(lookup.rows.map((row) => row[`${of}dispute_outcome`]).filter((end): end is string => isWords(end) && end !== LOU_DISPUTE_WON))];
      const tallies: [string, number][] = [
        // A sum of what went back is of nothing else.
        [nameShown(lookup, `${of}refunded_at`, showing.locale), back.includes(ownName(column)) ? 0 : lookup.rows.filter((row) => back.some((one) => has(row, one))).length],
        [nameShown(lookup, `${of}disputed_at`, showing.locale), lookup.rows.filter((row) => has(row, "disputed_at") && !has(row, "dispute_outcome")).length],
        ...ends.map((end): [string, number] => [
          `${nameShown(lookup, `${of}dispute_outcome`, showing.locale)} ${quoted(end, showing)}`,
          lookup.rows.filter((row) => row[`${of}dispute_outcome`] === end).length,
        ]),
      ];
      // Only money is counted so.
      const sinces = tallies.filter(([, count]) => count > 0 && column.endsWith("_cents")).map(([name, count]) => `, ${WORDS[showing.locale].soOf(name, count, lookup.rows.length)}`);
      parts.push(figure(louShown(total, showing, column, first)), server(` (${nameShown(lookup, column, showing.locale)}, ${ledger.words(lookup)}${stands}${sinces.join("")})`));
      return;
    }
    const count = COUNT_OF.exec(reference);
    if (count !== null) {
      const lookup = ledger.get(count[1] ?? "");
      if (lookup === undefined) { problem(`[[${reference}]] names a lookup that was not made.`); return; }
      // A search brings back the nearest records there are, however many match, so it has nothing to count.
      if (lookup.tool === "search") {
        problem(`${lookup.ref} is a search, which brings back the nearest records and not all of them, so it has no count. Count with "query".`);
        return;
      }
      if (lookup.kind === "groups") {
        // How many values there are and how many rows there are in all are two numbers, and "count" could be read as either.
        problem(
          `${lookup.ref} has a count for each value, not one count. Show them with [[rows ${lookup.ref}: value, count]]. For all of them together, use [[sum ${lookup.ref}: count]].`,
        );
        return;
      }
      used.add(lookup.ref);
      valued.add(lookup.ref);
      whole.add(lookup.ref);
      everWhole.add(lookup.ref);
      backs(lookup, [], []);
      tallied = true;
      if (lookup.kind === "count") parts.push(figure(String(lookup.count ?? 0)));
      // Rows that were read can be counted only when all of them were read.
      else parts.push(figure(lookup.more ? WORDS[showing.locale].moreThan(lookup.rows.length) : String(lookup.rows.length)));
      // What was counted stands beside the count, in the server's words: "overdue tasks: 2 (tasks where done at is empty)" is read for what it is.
      parts.push(server(` (${ledger.words(lookup)})`));
      return;
    }
    const none = NONE_OF.exec(reference);
    if (none !== null) {
      const lookup = ledger.get(none[1] ?? "");
      if (lookup === undefined) { problem(`[[${reference}]] names a lookup that was not made.`); return; }
      if (foundBy(lookup) > 0 || lookup.rows.length > 0) { problem(`${lookup.ref} found something, so [[none ${lookup.ref}]] would be wrong.`); return; }
      used.add(lookup.ref);
      nothing = true;
      noned.add(lookup.ref);
      backs(lookup, [], []);
      parts.push(server(noneWords(lookup, showing, ledger)));
      return;
    }
    // That a text speaks to Lou is Lou's reading, and Lou's own words for it could say anything else with it. So the
    // model only points at the text, and the sentence is the server's: the same words every time, with whose text it is.
    const flag = FLAG_OF.exec(reference);
    if (flag !== null) {
      const [, ref = "", index = "", column = ""] = flag;
      const lookup = ledger.get(ref);
      const row = lookup?.rows[Number(index) - 1];
      if (lookup === undefined || row === undefined) { problem(`[[${reference}]] names a row that was not looked up.`); return; }
      if (hidden(lookup, column) || !Object.hasOwn(row, column)) { problem(`[[${reference}]] names a column that ${ref} did not return.${columnsOf(lookup)}`); return; }
      const text = valuePart(lookup, row, column, showing);
      // Words somebody typed, from a written list: "requested" and "inbound" are the app's own words and give no orders.
      if (!holds(row, column) || !FLAG_TEXTS.has(ownName(column))) { problem(LOU_FLAG_TEXT_PROBLEM); return; }
      // The note is no way to show a text, and no way to hide one: the person has the whole text above it, and reads it for themselves.
      const key = `${ref}.${index}.${column}`;
      if (!shownWhole.has(key)) { problem(isCut(lookup, row, column, showing) ? louFlagCutProblem(reference) : louFlagShownProblem(reference)); return; }
      used.add(ref);
      nothing = true;
      // Said once of each text, however often it is pointed at.
      if (flagged.has(key)) return;
      flagged.add(key);
      // A page of them would say nothing. Past three, one line says there are more, and the texts stand in the list above.
      if (flagged.size > LOU_FLAGS_MOST) {
        if (flagged.size === LOU_FLAGS_MOST + 1) parts.push(server(WORDS[showing.locale].flagMore));
        return;
      }
      parts.push(
        server(WORDS[showing.locale].flagOn),
        { ...text, text: startOf(text.text) },
        ...labelParts(lookup, row, labelsOf(row, [column], lookup.tool === "search"), showing, saidBy(lookup, row, [column])),
        server(WORDS[showing.locale].flagSays),
      );
      return;
    }
    // A unit conversion is the server's to work out, from its own table: the model names the amount and the two units.
    const conversion = CONVERT_REF.exec(reference);
    if (conversion !== null) {
      const worked = louConvert(conversion[1] ?? "", showing.locale);
      if (worked === null) {
        problem(
          `[[${reference}]] is not a conversion Loonext can work out. Write an amount and two units of the same kind, as in [[convert 5 gallons to litres]]. It knows: ${LOU_UNITS_KNOWN}.`,
        );
        return;
      }
      nothing = true;
      parts.push(figure(worked.text));
      return;
    }
    // The date and time now are the server's to say as well: typed, they would lend their digits to any count.
    if (reference === "now" && showing.now !== undefined) {
      nothing = true;
      nowed = true;
      wordsIn(["time date heure"], backing);
      parts.push(figure(louShown(showing.now, showing)));
      return;
    }
    // Where the person does something themselves is the server's sentence, whole: what it is, where, and who can.
    // The model points at one it was told of in this request, by its number.
    const theirs = WHERE_OF.exec(reference);
    if (theirs !== null) {
      const told = ledger.theirs.get(Number(theirs[1]));
      if (told === undefined) {
        problem(`[[${reference}]] is no number the actions tool gave you. Ask actions about elsewhere, and write the number of the line that fits, as in [[where T9]].`);
        return;
      }
      nothing = true;
      theirsShown = true;
      parts.push(server(told));
      return;
    }
    // Why a change was not kept is the server's sentence as well, and only one the propose tool gave in this request.
    const why = WHY_OF.exec(reference);
    if (why !== null) {
      const told = ledger.whys.get(Number(why[1]));
      if (told === undefined) {
        problem(`[[${reference}]] is no number the propose tool gave you in this answer. Write the one it gave, or answer without it.`);
        return;
      }
      nothing = true;
      theirsShown = true;
      parts.push(server(told));
      return;
    }
    // What stands over the cards is the server's sentence too, and only while a change is kept to stand under it.
    if (reference === "proposed") {
      if (ledger.proposed === null) {
        problem("[[proposed]] stands over a change the propose tool kept in this answer, and none is kept. Propose it first, or answer without it.");
        return;
      }
      nothing = true;
      theirsShown = true;
      parts.push(server(ledger.proposed));
      return;
    }
    if (/^L\d{1,2}(?:\.\d{1,3})?$/.test(reference)) {
      problem("A reference named a row or a lookup and no column, which shows nothing. Name the column, as in [[L1.1.title]], or list rows with [[rows L1: title]].");
      return;
    }
    problem(
      "A reference in double square brackets was not one of the eight kinds: [[L1.1.title]], [[rows L1: title, due_at]], [[count L1]], [[sum L1: amount_cents]], [[none L1]], [[now]], [[convert 5 gallons to litres]], and [[flag ...]] with the reference of a text you have shown. Nothing else goes inside them.",
    );
  };

  // Words on the line of such a note could say what the text is, or whose: the line is the server's alone. So is the line
  // over it when it ends in a colon, which would read as a heading. And a note under a draft would part one draft from the next.
  const lines = template.split("\n");
  let above = "";
  let drafts = false;
  for (const line of lines) {
    if (FLAG_ON_LINE.test(line)) {
      if (!FLAG_LINE.test(line) || /[:：]\s*$/u.test(above)) problem(LOU_FLAG_ALONE_PROBLEM);
      if (drafts) problem(LOU_FLAG_BEFORE_DRAFT_PROBLEM);
    } else if (DRAFT_LINE.test(line)) drafts = true;
    // The server's reason says itself who or what it is about. Words on its line, or a heading over it, could say otherwise.
    if (WHY_ON_LINE.test(line) && (!WHY_LINE.test(line) || /[:：]\s*$/u.test(above))) problem(LOU_WHY_ALONE_PROBLEM);
    if (line.trim() !== "") above = line;
  }
  const all = pieces(template);
  for (const [index, piece] of all.entries()) {
    let from = 0;
    inDraft = piece.voice !== "lou";
    drafting = piece.voice === "draft";
    drafted = [];
    const opens = parts.length;
    // A heading that a draft follows stood over no finding: it is a sentence of Lou's own, read before the draft's own references could take it for theirs.
    if (piece.voice === "draft" && ledger.lookups.length > 0) {
      closed();
      // Under any other heading a draft would be read as what the heading says it is: "Their last text:".
      const over = heading.toLowerCase();
      if (over.trim() !== "" && !DRAFT_WORDS.some((word) => over.includes(word))) problem(LOU_OVER_DRAFT_PROBLEM);
      spoken(heading);
      heading = "";
    }
    // Where the last sentence of Lou's before a draft begins: it may call what follows a draft.
    let tail = Number.POSITIVE_INFINITY;
    if (piece.voice === "lou" && all[index + 1]?.voice === "draft") {
      const body = piece.text.trimEnd();
      tail = 0;
      for (const end of body.matchAll(SENTENCE_END)) if (end.index + end[0].length < body.length) tail = end.index + end[0].length;
    }
    let began = 0;
    const wording = (text: string, at: number): void => {
      if (text === "") return;
      if (/\[\[|\]\]/.test(text) || (piece.voice === "lou" && /\(\(|\)\)/.test(text))) {
        problem("Double brackets were left open or written in a way that cannot be read. Write each reference as [[L1.1.title]] and each note of your own as ((...)).");
      }
      const mine = piece.voice === "lou";
      // The end of a sentence ends what its references may be compared with, and what Lou's words there stand beside. What follows the last end opens the next one.
      let open = 0;
      for (const end of text.matchAll(SENTENCE_END)) {
        const to = end.index + end[0].length;
        if (mine) wrote.text += text.slice(open, to);
        closed(began >= tail);
        open = to;
        began = at + to;
      }
      if (mine) wrote.text += text.slice(open);
      parts.push({ kind: piece.voice, text });
    };
    for (const match of piece.text.matchAll(REFERENCE)) {
      wording(piece.text.slice(from, match.index), from);
      fill((match[1] ?? "").trim());
      if (piece.voice === "lou") wrote.text += FINDING;
      from = match.index + match[0].length;
    }
    wording(piece.text.slice(from), from);
    if (piece.voice !== "lou") closed();
    // Whoever shows the parts reads where a draft begins from a part of the draft's own, also when a value comes first.
    if (piece.voice === "draft" && parts.length > opens && parts[opens]?.kind !== "draft") parts.splice(opens, 0, { kind: "draft", text: "" });
    // A draft goes to one customer, so what it fills in is one record's, and a name typed in it is that record's.
    // Nothing in the draft says whose a value is, so the server says it under the draft, where the person reads it and the customer never does.
    const [filled] = drafted;
    if (piece.voice === "draft") {
      const lookup = filled === undefined ? undefined : ledger.get(filled.ref);
      const row = filled === undefined ? undefined : lookup?.rows[Number(filled.row) - 1];
      const several = filled !== undefined && drafted.some((one) => one.ref !== filled.ref || one.row !== filled.row);
      if (several) {
        problem(
          "A draft fills in values of one row of one lookup, so that Loonext can say under it whose they are. Look the record up with all the draft needs, following a link with a dot, as in contact_id.name, and fill in from that one row.",
        );
      } else if (lookup !== undefined && row !== undefined) {
        misnames(misnamed(piece.text.replaceAll(REFERENCE, " "), drafted, new Set(), ledger, own));
        // Beside money, how its record stands, as anywhere else.
        const money = drafted.map((one) => one.column).filter((column) => column.endsWith("_cents"));
        // And beside anything of a payment, what happened to the money since: a draft that thanks for it is read with that.
        const since = sincePaid(row, drafted.map((one) => one.column));
        const labels = [...new Set([...labelsOf(row, money, lookup.tool === "search"), ...since])];
        // Words a customer wrote are said to be the customer's, as beside a text anywhere else: in a draft they would read as the business's own.
        const theirs = drafted.some((one) => valuePart(lookup, row, one.column, showing).writtenBy === "customer") ? "customer" : "unknown";
        const beside = labelParts(lookup, row, labels, showing, theirs);
        // A record nothing names is at least one of what was looked for.
        const one = labels.length > 0 ? beside : [...labelParts(lookup, row, [], showing, theirs).slice(0, 1), server(`${theirs === "customer" ? ", " : " ("}${ledger.words(lookup)})`)];
        // On the line under the draft, whether the draft ended its own line or the answer ended with it.
        const broke = parts.at(-1)?.text.endsWith("\n") === true;
        // With the kind of record it is: a time a quote was sent says nothing of a payment link.
        const kind = WORDS[showing.locale].oneOf[tableOf(lookup) ?? ""];
        parts.push(server(`${broke ? "" : "\n"}${WORDS[showing.locale].draftFrom(kind)}`), ...one, server("\n"));
        // That line names the record, so another lookup that found it has not left it out. A text only when the draft holds its words.
        const under = recordOf(lookup, lookup.rows.indexOf(row));
        if (under !== null) {
          recordsShown.add(under.key);
          if (textsDrafted.get(lookup.ref)?.has(lookup.rows.indexOf(row) + 1) === true) textsShown.add(under.key);
        }
      }
      // What a draft says of how something stands, "paid", "cancelled", "confirmed", a customer takes as the crew's word.
      // A status filled into the draft stands behind it. So does the person's own word, said the same way in their last
      // messages, and then the line under the draft says that it is their word and not their records', with how the
      // record itself stands. With neither behind it, the draft is not shown.
      const typed = piece.text.replaceAll(REFERENCE, " ");
      const claims = louDraftClaims(typed);
      const record = several || lookup === undefined || row === undefined ? null : { lookup, row };
      if (claims.length > 0) {
        const claimed = (claim: { readonly word: string; readonly not: boolean }): string => `${claim.not ? "not " : ""}${claim.word}`;
        // "Has Avery paid?" asks, and says nothing of how it stands. Neither does a description that reads "Not yet paid".
        const statuses = record === null ? [] : drafted.filter((one) => ownName(one.column) === "status").map((one) => record.row[one.column]);
        const byStatus = new Set(statuses.flatMap((status) => (isWords(status) ? louClaims(status).map(claimed) : [])));
        // A time of the record in the draft stands behind what its column says: "paid" beside the time it was paid.
        if (record !== null) {
          for (const one of drafted) {
            // A time only: an amount received can be $0.00, and its column's name would say "received" all the same.
            const { kind } = record.lookup.tool === "search" ? { kind: "" } : columnOf(tableOf(record.lookup), columnShown(record.lookup, one.column));
            if (!DRAFT_KINDS.has(kind)) continue;
            // A visit is booked while its time is still to come and its record is not done.
            const at = record.row[one.column];
            const ahead = typeof at === "string" && Date.parse(at) > (showing.now ?? new Date()).getTime() && !says(record.row.done_at);
            for (const word of louClaimsOfTime(ownName(one.column), ahead)) byStatus.add(word);
          }
        }
        // The person's word counts for the record the draft is for. A sentence that names somebody else says nothing of this one:
        // "Riley has paid. Draft a text to Avery."
        const about = new Set<string>();
        wordsIn([typed], about);
        if (record !== null) {
          wordsIn(Object.values(record.row), about);
          for (const word of lookedForWords(record.lookup, ledger)) about.add(word);
        }
        const stated = louStated(person.slice(-3)).filter((theirs) => [...typedNames(theirs, ledger, own).names].every((name) => about.has(name)));
        const byPerson = new Set(stated.flatMap((theirs) => louClaims(theirs).map(claimed)));
        const theirWord: string[] = [];
        for (const claim of claims) {
          if (byStatus.has(claimed(claim))) continue;
          if (!byPerson.has(claimed(claim))) problem(louDraftClaimProblem(claim.typed));
          else if (!theirWord.includes(claim.typed)) theirWord.push(claim.typed);
        }
        if (theirWord.length > 0) {
          // On a line of its own, under the draft or under what the draft was filled in from.
          const under = parts.at(-1)?.text.endsWith("\n") === true ? "" : "\n";
          parts.push(server(`${under}${WORDS[showing.locale].yourWord(theirWord.map((word) => quoted(word, showing)).join(", "))}`));
          // The record's own status before one it only points to, and that one with what it is the status of.
          const held = record === null ? [] : Object.keys(record.row).filter((column) => ownName(column) === "status" && holds(record.row, column));
          const status = held.find((column) => column === "status") ?? held[0];
          if (record !== null && status !== undefined) {
            const of = status === "status" ? null : nameShown(record.lookup, status, showing.locale);
            parts.push(server(` ${WORDS[showing.locale].statusNow(of)} `), valuePart(record.lookup, record.row, status, showing));
            // With what happened to the money since, where the record says: "paid" alone would agree with the person.
            for (const column of sincePaid(record.row, [status])) {
              parts.push(server(`, ${nameShown(record.lookup, column, showing.locale)}: `), valuePart(record.lookup, record.row, column, showing));
            }
            parts.push(server("."));
          }
          parts.push(server("\n"));
        }
      }
    }
  }
  closed();
  if (ledger.lookups.length > 0) spoken(heading);
  // Said with nothing shown after it, it is said of nothing.
  for (const word of standing) problem(louStandingProblem(word));
  // What was found and is not in the answer is said by the server, under it. Rows shown one by one say nothing of the rows
  // that were not: of five texts found, two can stand there and read as all of them, and a lookup can be passed over whole.
  // A list says how many more there are, and a count or a sum is of every row. Without one, this line says it.
  const left: string[] = [];
  for (const lookup of ledger.lookups) {
    const { ref } = lookup;
    const counted = lookup.kind === "count" ? (lookup.count ?? 0) : lookup.rows.length;
    if (everWhole.has(ref)) continue;
    const rows = new Set(rowsShown.get(ref));
    // A record is in the answer whichever lookup it is shown from: the task found by a search and shown from a lookup by
    // its title is not one that was left out. A text, a voicemail or a comment is in the answer only with its own words.
    for (const at of lookup.rows.keys()) {
      const record = recordOf(lookup, at);
      if (record !== null && (record.text ? textsShown : recordsShown).has(record.key)) rows.add(at + 1);
    }
    if (!lookup.more && rows.size >= counted) continue;
    // A lookup that asked for the one first row of an order got what was asked for: the last text, the next visit.
    if (rows.size === 1 && lookup.input.limit === 1 && Array.isArray(lookup.input.order) && lookup.input.order.length > 0) continue;
    // A lookup whose every row another lookup then asked by was a step on the way, and that lookup's words name it.
    if (rows.size === 0 && steppedOn(lookup, ledger.lookups)) continue;
    // So was a lookup whose every row a kept change names: the cards under the answer name its records themselves.
    // One that found more than the change names still says how many there were.
    if (rows.size === 0 && wholeOnCards(ledger, lookup)) continue;
    const found = lookup.more ? WORDS[showing.locale].moreThan(counted) : String(counted);
    const filled = rowsDrafted.get(ref)?.size ?? 0;
    if (rows.size === 0 && filled > 0) {
      // The line under the draft names each row it was filled in from. When those are all there is, nothing is left to say.
      const text = textOf(lookup);
      const inFront = text === null ? filled : (textsDrafted.get(ref)?.size ?? 0);
      if (lookup.more || inFront < counted) left.push(WORDS[showing.locale].draftOnly(filled, found, ledger.words(lookup)));
      continue;
    }
    left.push(rows.size === 0 ? WORDS[showing.locale].notShown(found, ledger.words(lookup)) : WORDS[showing.locale].shownOf(rows.size, found, ledger.words(lookup)));
  }
  if (left.length > 0) parts.push(server(`\n\n${left.join("\n")}`));
  const closing = left.length > 0 ? 1 : 0;
  if (problems.length > 0) return { ok: false, problems, used: [...used] };
  return { ok: true, text: louPartsText(parts, showing), parts, used: [...used], closing, pointed: theirsShown };
}

export type LouChecked =
  | { readonly ok: true; readonly text: string; readonly parts: readonly LouPart[] }
  | { readonly ok: false; readonly problems: readonly string[] };

/** The words of one voice in an answer, with every reference taken out. */
function voiced(template: string, voice: LouVoice): string[] {
  return pieces(template)
    .filter((piece) => piece.voice === voice)
    .map((piece) => piece.text.replaceAll(REFERENCE, " "));
}

/** Stands where the server's date and time go, in a sentence read with nothing looked up. No letter, and no end of a sentence. */
const NOW_STANDS = "\u2022";
/** A conversion as the model writes it, in a whole answer and as one reference. */
const CONVERT_OF = /\[\[\s*convert\s+([^\]\n]{1,200})\]\]/giu;
const CONVERT_REF = /^convert\s+(.+)$/iu;
/** Stands where a conversion goes, in a sentence read for what else it holds. No letter, no digit, and no end of a sentence. */
const CONVERT_STANDS = "\u2023";

/** A reference, a note of Lou's own, or a quotation typed in double or angled quotation marks. */
const TYPED_QUOTE = /\[\[[^\]\n]{1,200}\]\]|\(\([\s\S]{1,600}?\)\)|["“«]\s?([^"“”«»\n]{3,400}?)\s?["”»]/gu;

/**
 * A quotation the model typed that is, to the letter, the words of a record it read, turned
 * into the reference to that record. So the words are shown as the record's, marked with
 * where they are from, and never as something Lou said. A quotation that matches no record
 * stays as typed, and is refused with the rest of what Lou may not type.
 */
function cited(template: string, ledger: LouLedger): string {
  const held = new Map<string, string>();
  const writers = new Map<string, LouWrittenBy>();
  for (const lookup of ledger.lookups) {
    if (lookup.kind !== "rows") continue;
    for (const [index, row] of lookup.rows.entries()) {
      for (const [column, value] of Object.entries(row)) {
        if (!isWords(value) || hidden(lookup, column) || !/^[a-z][a-z0-9_.]*$/.test(column)) continue;
        const words = folded(value);
        if (words.length < 3) continue;
        const writer = writtenBy(lookup, row, column);
        if (!writers.has(words)) {
          held.set(words, `[[${lookup.ref}.${index + 1}.${column}]]`);
          writers.set(words, writer);
        } else if (writers.get(words) !== writer) {
          // The same words from a customer and from the crew: which of the two was meant is not Lou's to pick.
          held.delete(words);
        }
      }
    }
  }
  if (held.size === 0) return template;
  return template.replaceAll(TYPED_QUOTE, (all: string, inner: string | undefined, at: number) => {
    if (inner === undefined) return all;
    // A draft is Lou's own writing, quotation marks and all.
    const line = template.slice(template.lastIndexOf("\n", at) + 1, at + all.length);
    if (DRAFT_LINE.test(line)) return all;
    return held.get(folded(inner)) ?? all;
  });
}

/**
 * Turn what the model wrote into what the person is shown, or say why it is not shown.
 * `heard` is what may be typed back without having been read: what the person typed, and
 * the names the server gave. A plain list is taken as the person's words.
 */
/** A reference that is true of this ledger, to show the model what one looks like here. */
function exampleOf(ledger: LouLedger): string {
  const [lookup] = ledger.lookups;
  if (lookup === undefined) return "[[count L1]]";
  if (lookup.kind === "count") return `[[count ${lookup.ref}]]`;
  const [row] = lookup.rows;
  if (row === undefined) return `[[none ${lookup.ref}]]`;
  const column = labelOf(row) ?? Object.keys(row).find((one) => !hidden(lookup, one)) ?? "title";
  return `[[${lookup.ref}.1.${column}]]`;
}

export function louCheckAnswer(written: string, ledger: LouLedger, heard: LouHeard | readonly string[]): LouChecked {
  const template = cited(lined(written), ledger);
  const known: LouHeard = "person" in heard ? heard : { person: heard, names: [] };
  const rendered = louRender(template, ledger, known.names, known.person);
  const { showing } = ledger;
  const words = WORDS[showing.locale];
  const read = { texts: ledger.texts(), numbers: ledger.numbers(), lookups: ledger.lookups.length };
  const problems: string[] = [];
  const told = (found: readonly string[]): void => {
    for (const one of found) if (!problems.includes(one) && problems.length < 6) problems.push(one);
  };
  // What is wrong with the references and what is wrong with the words are told together: a rewrite can mend both at once.
  if (!rendered.ok) told(rendered.problems);
  // Lou's plain words are read as one text, so that a sentence that runs past a note of its own is still one sentence.
  const plain = voiced(template, "lou").join(" ");
  told(louWordProblems("lou", plain, read, known));
  for (const own of voiced(template, "own")) {
    told(louWordProblems("own", own, read, known));
    // After a lookup a note is a sum Lou worked out. "The bill is settled." in a note is a claim about a record all the same.
    if (ledger.lookups.length > 0 && !louIsSum(own)) told([LOU_NOTE_PROBLEM]);
  }
  // With nothing looked up, Lou's plain words ask or offer and state nothing.
  const notes = voiced(template, "own").filter((note) => /\p{L}|\d/u.test(note));
  if (ledger.lookups.length === 0) {
    const mine = new Set(known.names.flatMap((name) => name.toLowerCase().match(/\p{L}+/gu) ?? []));
    // The date and time are the server's, with nothing looked up as well: "It is [[now]]."
    const spoken = pieces(template)
      .filter((piece) => piece.voice === "lou")
      .map((piece) => piece.text.replaceAll(REFERENCE, NOW_STANDS))
      .join(" ");
    const states = (sentence: string): boolean =>
      sentence.includes(NOW_STANDS) ? !louTellsNow(sentence.replaceAll(NOW_STANDS, " ")) : !louOffers(sentence, mine);
    if (louSentences(spoken).some((sentence) => states(sentence))) told([LOU_UNLOOKED_PROBLEM]);
    // Lou adds no knowledge of its own: nothing here could check it. A note holds a sum, and anything else is the records' or is not answered.
    for (const note of notes) if (!louIsSum(note)) told([LOU_RECORDS_ONLY_PROBLEM, ...(/\d/.test(note) ? [LOU_WRITE_A_SUM_PROBLEM] : [])]);
  }
  // A sum starts from the person's own figures, after a lookup as well: a figure Lou supplies is a claim like any other.
  const typed = louTypedFigures(known.person.slice(-3), ledger.showing.locale);
  for (const note of notes) if (louIsSum(note) && !louSumOfTyped(note, known.person.slice(-3), ledger.showing.locale)) told([LOU_SUM_NOT_TYPED_PROBLEM]);
  // So does a conversion: of an amount they gave, or of one of the unit.
  for (const [, asked = ""] of template.matchAll(CONVERT_OF)) {
    const amount = louConvert(asked, ledger.showing.locale)?.amount;
    if (amount !== undefined && amount !== 1 && !typed(amount) && !typed(Math.abs(amount))) told([louConvertNotTypedProblem(asked.trim())]);
  }
  // A conversion stands alone: "It is 5 US gallons is about 18.93 litres" reads as nothing, and words around it could say whose it is.
  const around = pieces(template)
    .filter((piece) => piece.voice === "lou")
    .map((piece) => piece.text.replaceAll(CONVERT_OF, CONVERT_STANDS).replaceAll(REFERENCE, " "))
    .join(" ");
  if (louSentences(around).some((sentence) => sentence.includes(CONVERT_STANDS) && /[\p{L}\d]/u.test(sentence))) told([LOU_CONVERT_ALONE_PROBLEM]);
  // A sum is worked out again here, in a note and in a draft alike: the model's arithmetic is as good as its facts.
  for (const text of [...voiced(template, "own"), ...voiced(template, "draft")]) {
    for (const sum of louSums(text, ledger.showing.locale)) if (!sum.right) told([louSumProblem(sum)]);
  }
  if (ledger.lookups.length > 0 && [plain, ...voiced(template, "own")].some((text) => louHasSign(text))) told([LOU_SIGN_PROBLEM]);
  // Read off the answer as it was written, where a reference still stands after the number of its line.
  if (LOU_BARE_NUMBER.test(template)) told([LOU_BARE_NUMBER_PROBLEM]);
  for (const draft of voiced(template, "draft")) told(louWordProblems("draft", draft, read, known));
  // After a lookup that found nothing, "none" is the server's to say.
  const empty = ledger.lookups.filter((lookup) => foundBy(lookup) === 0 && lookup.rows.length === 0);
  if (rendered.ok && rendered.pointed) {
    // The server's sentence over a card, or on where the person does something, answers for the lookups that were steps
    // on the way to it and for no other. A lookup that found something and is not shown has the server's line under
    // the answer. One that found nothing would leave no trace at all, and "none" may be the answer to what was asked:
    // it is said, with [[none L1]].
    const unsaid = empty.filter((lookup) => !louIsStep(ledger, lookup) && !rendered.used.includes(lookup.ref));
    if (unsaid.length > 0) {
      told([
        `A lookup found nothing (${unsaid.map((lookup) => lookup.ref).join(", ")}), and your answer does not say so. Put [[none ${unsaid[0]?.ref}]] on a line of its own before the rest: the person may have asked exactly that.`,
      ]);
    }
  } else if (empty.length > 0 && rendered.used.length === 0) {
    const refs = empty.map((lookup) => lookup.ref).join(", ");
    told([
      `A lookup found nothing (${refs}). Do not say in your own words that there is none: put [[none ${empty[0]?.ref}]] where you would say it, or show what another lookup found.`,
    ]);
  } else if (ledger.lookups.length > 0 && rendered.used.length === 0 && (/\p{L}/u.test(plain) || voiced(template, "draft").length > 0)) {
    // "Yes, that's right" after a lookup shows nothing of it, and neither does a draft that says it: what was found is the server's to say.
    told([
      `You looked something up and your answer shows nothing of what was found. Put what answers the question in by reference, as in ${exampleOf(ledger)}, before a draft as well. A yes or a no never stands in for it.`,
    ]);
  }
  if (!rendered.ok || problems.length > 0) return { ok: false, problems };
  const parts = [...rendered.parts];
  // A draft written with nothing looked up says so under it. A note says beside it that it was not read from the records.
  if (ledger.lookups.length === 0 && voiced(template, "draft").length > 0) parts.push(server(`\n\n${words.unlooked}`));
  for (const line of wentWrong(ledger)) parts.push(server(`\n\n${line}`));
  return { ok: true, text: louPartsText(parts, showing), parts };
}

/**
 * The draft in an answer that was not shown, when the draft itself could have been: what it
 * fills in is there to fill in, and its words pass what every draft's words pass. It goes under the plain list
 * of what was found, so the person still reads what it was written from before it.
 */
export function louDraftKept(written: string, ledger: LouLedger, heard: LouHeard): readonly LouPart[] {
  const template = lined(written);
  const only = template
    .split("\n")
    .filter((line) => DRAFT_LINE.test(line))
    .join("\n");
  if (only === "") return [];
  // Read as an answer that is the draft alone: what it fills in is filled in, and refused, the same way.
  const rendered = louRender(only, ledger, heard.names, heard.person);
  if (!rendered.ok) return [];
  const read = { texts: ledger.texts(), numbers: ledger.numbers(), lookups: ledger.lookups.length };
  if (voiced(only, "draft").some((draft) => louWordProblems("draft", draft, read, heard).length > 0)) return [];
  // Without the closing lines on what was left out: the plain list above the draft leaves nothing out.
  return rendered.parts.slice(0, rendered.parts.length - rendered.closing);
}

export interface LouFound {
  readonly text: string;
  readonly parts: readonly LouPart[];
}

/**
 * What Lou worked out itself, from an answer that was not shown: its notes alone, if they
 * would have been shown alone, which after a lookup they never are. Asked what 85 an hour makes for three
 * and a half hours, the sum is the answer, whatever else stood around it.
 */
export function louNotesKept(template: string, ledger: LouLedger, heard: LouHeard): LouFound | null {
  const notes = voiced(lined(template), "own").filter((note) => note.trim() !== "");
  if (notes.length === 0) return null;
  const checked = louCheckAnswer(notes.map((note) => `((${note.trim()}))`).join("\n"), ledger, heard);
  return checked.ok ? { text: checked.text, parts: checked.parts } : null;
}

/** Whether a lookup found nothing at all: no row, and none counted. */
function foundNothing(lookup: LouLookup): boolean {
  return foundBy(lookup) === 0 && lookup.rows.length === 0;
}

/**
 * What was found, as it is, with no words of the model's: for when its answer could not
 * be shown. Null when nothing was looked up. A draft that {@link louDraftKept} let through
 * goes under it, marked as a draft.
 */
export function louFound(ledger: LouLedger, draft: readonly LouPart[] = [], only?: (lookup: LouLookup) => boolean): LouFound | null {
  const { showing } = ledger;
  const words = WORDS[showing.locale];
  const asked = ledger.lookups.filter((lookup) => only === undefined || only(lookup));
  const last = asked.slice(-LOU_FOUND_LOOKUPS);
  // The lookups before those are not listed. One that found nothing still says so, in its one sentence: it may be
  // the very thing the person asked. How many of the others there were is said under the list.
  const earlier = asked.slice(0, Math.max(0, asked.length - LOU_FOUND_LOOKUPS));
  const unlisted = earlier.filter((lookup) => !foundNothing(lookup)).length;
  if (last.length === 0) {
    // Asked for some of the lookups, and none is among them: what left nothing to show is said all the same. A read
    // that broke or a search with nothing to search may have been the answer to what the person asked.
    const lines = wentWrong(ledger);
    if (only === undefined || lines.length === 0) return null;
    const parts = [server(lines.join("\n\n"))];
    return { text: louPartsText(parts, showing), parts };
  }
  const parts: LouPart[] = [server(words.found)];
  for (const lookup of [...earlier.filter((one) => foundNothing(one)), ...last]) {
    const looked = louLookupWords(lookup, showing);
    if (foundNothing(lookup)) {
      parts.push(server(`\n\n${noneWords(lookup, showing)}`));
      continue;
    }
    if (lookup.kind === "count") {
      parts.push(server(`\n\n${looked}: `), figure(String(lookup.count ?? 0)));
      continue;
    }
    parts.push(server(`\n\n${looked}:`));
    const shown = lookup.rows.slice(0, LOU_FOUND_ROWS);
    for (const row of shown) {
      // A group with nothing in what it was counted by is still a group: its line says what is empty.
      const group = (column: string): boolean => lookup.kind === "groups" && column === "value";
      const columns = Object.keys(row).filter((column) => {
        const value = row[column];
        return !hidden(lookup, column) && (group(column) || (value !== null && value !== "")) && !(typeof value === "string" && UUID.test(value));
      });
      parts.push(server("\n- "));
      for (const [at, column] of columns.entries()) {
        parts.push(server(`${at > 0 ? ", " : ""}${nameShown(lookup, columnShown(lookup, column), showing.locale)}: `), valuePart(lookup, row, column, showing));
        if (isCut(lookup, row, column, showing)) parts.push(server(words.cutHere));
      }
    }
    const left = rest(lookup, shown.length, showing);
    if (left !== null) parts.push(server(`\n- ${left}`));
  }
  if (unlisted > 0) parts.push(server(`\n\n${words.earlier(unlisted)}`));
  for (const line of wentWrong(ledger)) parts.push(server(`\n\n${line}`));
  if (draft.length > 0) parts.push(server("\n\n"), ...draft);
  return { text: louPartsText(parts, showing), parts };
}

/** The plain text of {@link louFound}. */
export function louFoundText(ledger: LouLedger): string | null {
  return louFound(ledger)?.text ?? null;
}
