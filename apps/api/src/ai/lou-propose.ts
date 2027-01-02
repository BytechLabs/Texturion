/**
 * The tool Lou proposes with (D267, D324).
 *
 * Lou never changes anything. It writes down which operation it would have the person
 * run and on which rows, the server makes real requests of that (`lou-proposals.ts`),
 * and they wait here until the answer is done. Then they are written down for the
 * person, who presses or does not. Nothing in this file calls a route.
 */
import type { MemberRole } from "@loonext/shared";

import { LOU_CARD_NOT_IN_FULL, LOU_CARD_WORDS, louCardRefusal, louMarked } from "./lou-card";
import type { LouLedger } from "./lou-facts";
import type { LouTool } from "./lou-loop";
import { LouToolRefusalError } from "./lou-loop";
import { LOU_UNDO_WORDS, louMayBeSetBack } from "./lou-operations";
import type { LouHeld } from "./lou-operations";
import {
  LOU_PROPOSAL_REFUSALS,
  LOU_PROPOSALS_AT_ONCE,
  LOU_ROWS_NOTE,
  louChangeSize,
  louFollowOnce,
  louIsCustomerOf,
  louJoinProposals,
  louResolveChange,
  louSets,
} from "./lou-proposals";
import type { LouChange, LouFollow, LouJoined, LouProposal, LouProposalRefusal, LouRuledOut } from "./lou-proposals";
import { louName, louSql } from "./lou-reader";
import type { LouReader } from "./lou-reader";
import { louCrewBehind, louCrewNamed, louHeldAlready, louNotToThem, louOffTheTeam, louRuledOut, louSee, louUnclearCrew } from "./lou-seen";
import type { LouNotToThem } from "./lou-seen";

/** The most changes Lou writes in one call. Each may stand for many requests, one a row. */
export const LOU_CHANGES_AT_ONCE = 5;

/** What one change of Lou's asked of one record. Changes are named `C1`, `C2`, in the order Lou wrote them. */
interface Part {
  readonly change: string;
  readonly proposal: LouProposal;
}

/** One request that waits: what its parts come to, joined in the order they were written. */
interface Waiting {
  readonly parts: readonly Part[];
  readonly proposal: LouProposal;
}

/** What two requests that set the same state come to: one request, the later alone, or both. */
export type LouJoin = (earlier: LouProposal, later: LouProposal) => LouJoined;

/** What `take` did, by change. */
export interface LouTaken {
  /** The name each change got, in the order given. */
  readonly changes: readonly string[];
  /** For each, how many requests it became one with: an earlier change to the same record. */
  readonly joined: readonly number[];
  /** For each, how many records it took the place of everything earlier on. */
  readonly replaced: readonly number[];
  /** For each, how many records keep an earlier change waiting beside it, each for its own press. */
  readonly beside: readonly number[];
  /** How many changes to a record were taken back. */
  readonly withdrawn: number;
}

/** Two requests are the same when they would send the same. */
function same(one: LouProposal): string {
  return JSON.stringify([one.op, one.ids, one.body, one.query]);
}

function alone(part: Part): Waiting {
  return { parts: [part], proposal: part.proposal };
}

type How = "alone" | "joined" | "replaced" | "beside";

/**
 * Keep one more part among the requests that set the same state. It is tried with the
 * latest of them only, never with one written before that: they are pressed in the order
 * written, so a change that joined an earlier request would be overtaken by the one in
 * between, and the word said last would lose. With the latest it becomes one request.
 * Where either sets the whole state, as a delete does, the later alone stands. Otherwise
 * it waits beside them, at the end, for a press of its own.
 */
function put(among: readonly Waiting[], part: Part, join: LouJoin): { readonly now: readonly Waiting[]; readonly how: How } {
  const before = among.at(-1);
  if (before === undefined) return { now: [alone(part)], how: "alone" };
  const joined = join(before.proposal, part.proposal);
  if (joined.how === "later") return { now: [alone(part)], how: "replaced" };
  if (joined.how === "one") return { now: among.with(among.length - 1, { parts: [...before.parts, part], proposal: joined.proposal }), how: "joined" };
  return { now: [...among, alone(part)], how: "beside" };
}

/** What parts that set one state come to, kept in the order they were written. */
function folded(parts: readonly Part[], join: LouJoin): readonly Waiting[] {
  let now: readonly Waiting[] = [];
  for (const part of parts) ({ now } = put(now, part, join));
  return now;
}

/**
 * Keep one more part among everything that waits, where the requests that set the same
 * state stand. What was written of the very same request before is dropped first, and the
 * rest stands as it would without it.
 */
function placed(waiting: readonly Waiting[], part: Part, state: string, join: LouJoin): { readonly next: Waiting[]; readonly how: How } {
  const key = same(part.proposal);
  const where = waiting.flatMap((one, at) => (louSets(one.proposal) === state ? [at] : []));
  const among = where.flatMap((at) => {
    const one = waiting[at];
    if (one === undefined) return [];
    return one.parts.some((before) => same(before.proposal) === key) ? folded(one.parts.filter((before) => same(before.proposal) !== key), join) : [one];
  });
  const { now, how } = put(among, part, join);
  const next = waiting.filter((_, at) => !where.includes(at));
  next.splice(Math.min(where[0] ?? next.length, next.length), 0, ...now);
  return { next, how };
}

/** What one answer proposes, in the order Lou proposed it. */
export class LouProposing {
  private waiting: readonly Waiting[] = [];
  private written = 0;
  private follow: LouFollow | null = null;
  /** The rows each change named when it was kept, by the change's name. */
  private readonly named = new Map<string, readonly string[]>();

  get proposals(): readonly LouProposal[] {
    return this.waiting.map((one) => one.proposal);
  }

  /**
   * The rows on the cards, such as `L1.2`: those named by a change that still has something
   * waiting. A change that was taken back, or that a later one stands in for, names none,
   * so what it looked up is no longer a step on the way to a card.
   */
  get rows(): readonly string[] {
    const kept = new Set(this.waiting.flatMap((one) => one.parts.map((part) => part.change)));
    return [...new Set([...this.named].flatMap(([change, rows]) => (kept.has(change) ? rows : [])))];
  }

  /**
   * Take changes back by name, then keep new ones, each under a name of its own. What a
   * change does to a record that already has one waiting is `put`'s to say: the two are
   * one request, the later stands alone, or both wait. A request that is kept already
   * moves to the new name, so a model sent back to write its answer again proposes the
   * same again and nothing doubles. `used` holds, for each new change, the rows it names.
   * Null, with nothing changed, when more would wait than one answer may hold.
   */
  take(made: readonly (readonly LouProposal[])[], withdraw: readonly string[] = [], join: LouJoin = () => ({ how: "both" }), used: readonly (readonly string[])[] = []): LouTaken | null {
    const gone = new Set(withdraw);
    let withdrawn = 0;
    let next: Waiting[] = [];
    for (const one of this.waiting) {
      const parts = one.parts.filter((part) => !gone.has(part.change));
      withdrawn += one.parts.length - parts.length;
      if (parts.length === one.parts.length) next.push(one);
      else next.push(...folded(parts, join));
    }
    const changes: string[] = [];
    const joined: number[] = [];
    const replaced: number[] = [];
    const beside: number[] = [];
    let { written } = this;
    const names: [string, readonly string[]][] = [];
    for (const [at, requests] of made.entries()) {
      written += 1;
      const change = `C${written}`;
      names.push([change, used[at] ?? []]);
      const did: Record<How, number> = { alone: 0, joined: 0, replaced: 0, beside: 0 };
      for (const proposal of requests) {
        const key = same(proposal);
        const part: Part = { change, proposal };
        const state = louSets(proposal);
        if (state === null) {
          // It adds something. The same request again is the same request, under the new name.
          const twin = next.findIndex((one) => same(one.proposal) === key);
          if (twin === -1) next.push(alone(part));
          else next[twin] = alone(part);
          continue;
        }
        const kept = placed(next, part, state, join);
        ({ next } = kept);
        did[kept.how] += 1;
      }
      changes.push(change);
      joined.push(did.joined);
      replaced.push(did.replaced);
      beside.push(did.beside);
    }
    if (next.length > LOU_PROPOSALS_AT_ONCE) return null;
    this.waiting = next;
    this.written = written;
    for (const [change, rows] of names) this.named.set(change, rows);
    return { changes, joined, replaced, beside, withdrawn };
  }

  /** The waiting requests that hold something a change asked for. */
  holding(change: string): readonly LouProposal[] {
    return this.waiting.filter((one) => one.parts.some((part) => part.change === change)).map((one) => one.proposal);
  }

  /** The one follow of this answer: each link read once, and no more than an answer may read. */
  following(reader: LouReader): LouFollow {
    this.follow ??= louFollowOnce(louFollowWith(reader));
    return this.follow;
  }
}

/**
 * Which record a row points at, read as the person through their own reader. The table
 * and the column are a link out of lou-follows.json, never a model's words. The customer
 * of a record that is also in a conversation is its own or else its conversation's, in the
 * one read.
 */
export function louFollowWith(reader: LouReader): LouFollow {
  async function follow(table: string, id: string, column: string): Promise<string | null> {
    const key = table === "profiles" ? "user_id" : "id";
    const row = louName(table);
    const via = louName("via");
    const held = louIsCustomerOf(table, column)
      ? louSql`coalesce(${row}.${louName(column)}, (select ${via}.${louName("contact_id")} from ${louName("conversations")} as ${via} where ${via}.${louName("id")} = ${row}.${louName("conversation_id")} limit 1))`
      : louSql`${row}.${louName(column)}`;
    const rows = await reader.read(louSql`select ${held} as found from ${row} where ${row}.${louName(key)} = ${id} limit 1`);
    const found = rows[0]?.found;
    return typeof found === "string" ? found : null;
  }
  return follow;
}

/**
 * What one column of a record holds now, read as the person through their own reader. The
 * table and the column are the server's own (`LOU_SERVER_SETS`), never a model's words, and
 * the id is the one the request was made for. Nothing where the person may not read it.
 */
export function louHeldWith(reader: LouReader): LouHeld {
  return async function held(at, id) {
    const rows = await reader.read(louSql`select to_jsonb(r.${louName(at.column)})::text as held from ${louName(at.table)} as r where r.id = ${id}::uuid limit 1`);
    const found = rows[0]?.held;
    if (typeof found !== "string") return undefined;
    try {
      return JSON.parse(found) as unknown;
    } catch {
      return undefined;
    }
  };
}

export interface LouProposeContext {
  readonly role: MemberRole;
  readonly userId: string;
  readonly reader: LouReader;
}

const PRESS_SAYS = {
  crew_change: "one press for all of these",
  careful: "the person presses for each one",
  customer_or_money: "the person presses for each one, with the exact words in view",
} as const;

/** What the person will have to do for a change, said to Lou so that it can say so. */
function pressSays(requests: readonly LouProposal[]): string {
  if (requests.some((one) => one.press === "customer_or_money")) return PRESS_SAYS.customer_or_money;
  if (requests.some((one) => one.press !== "crew_change" || one.reaches.length > 0)) return PRESS_SAYS.careful;
  // An Undo is said only where every change is of a kind that can have one.
  return requests.every((one) => louMayBeSetBack(one)) ? `${PRESS_SAYS.crew_change}. ${LOU_UNDO_WORDS}` : PRESS_SAYS.crew_change;
}

/** What is said to Lou about one kept change. Nothing of a record is in it. */
interface Told {
  change: string;
  requests: number;
  /** Told from the requests that wait, which can hold an earlier change too. Left out where none waits. */
  press?: string;
  left_out?: readonly string[];
  joined?: number;
  replaced?: number;
  waits_beside?: number;
  covers_only_the_rows_you_saw?: true;
}

/** Why a change that is only ever done to somebody else is not proposed for the one it names. Fixed words: nothing of the request is in them. */
export const LOU_NOT_TO_THEM: Readonly<Record<LouNotToThem, string>> = {
  unreadable: "Loonext could not read who that is, so this change is theirs to make in the app.",
  ones_own: LOU_PROPOSAL_REFUSALS.ones_own,
  already_left: "That person is already off the team, so there is nothing to do.",
  stays: "That is the owner, who cannot be taken off the team.",
  same_person: "It names the same person twice. Name somebody else for the second, or leave it out.",
  holds_already: "That person already holds that for the whole of that time, so there is nothing to add.",
};

/** Why a change is not proposed for a record as it stands. Fixed words: nothing of the request or the record is in them. */
export const LOU_RULED_OUT: Readonly<Record<LouRuledOut, string>> = {
  unclear_state: "Loonext could not tell what that would do to the record as it stands, so this change is theirs to make in the app.",
  not_accepted: "That quote has not been accepted, and only an accepted quote has anything left to bill.",
  still_owed: "That money is owed as it is, so there is nothing to do.",
  by_card: "That was paid by card, and a card payment is not taken back here.",
  called_off: "That payment was called off, and that cannot be taken back.",
  would_remove: "That payment is for a quote and no text of it is kept, so this may remove it. It is theirs to do in the app.",
  there_twice: "Another one reads the same as that one, so taking one away would leave the other. It is theirs to do in the app.",
};

/** Fixed words, with nobody's name in them: the row Lou used says who. */
const UNCLEAR_CREW = "Two people of the crew have the same name and role, so Loonext cannot show the person which of them this means, and the change is theirs to make in the app.";

/**
 * Why a change was not kept, where nothing Lou writes could mend it and the person should
 * hear it: the server's own sentence for each, in English and in French. Lou is handed a
 * mark, as in `[[why W3]]`, and the server shows the sentence in its place. A sentence of
 * Lou's own about it would have no record behind it, and the check of an answer drops
 * those.
 *
 * Each sentence says itself what it is about, from the change that was refused, so that
 * it cannot be read as being about anything else Lou shows beside it. One `about` a
 * change opens with that operation's title, as its card would, and its words follow a
 * colon. One `about` a person names them as a card does, in place of `{who}`, and has
 * its words for each operation it can stop, so that what it says of them fits the change
 * that was asked for. One `about` a record does the same for the record the change is
 * for, in place of `{what}`. Where the title, the person, the record or the words are
 * missing, no mark is handed out.
 */
type LouWhyWords =
  | { readonly about: "change"; readonly words: readonly [string, string] }
  | { readonly about: "person" | "record"; readonly of: Readonly<Record<string, readonly [string, string]>> };

/** Where a sentence names whoever or whatever it is about. */
const NAMED_AT = { person: "{who}", record: "{what}" } as const;

const SETTLED = "POST /v1/quotes/:id/settled";
const UNPAID = "POST /v1/payment-requests/:id/unpaid";

export const LOU_WHY_NOT = {
  unclear_crew: {
    about: "change",
    words: [
      "two people on the team have the same name and role, so I can't show you which of them this would change. This one is yours to do in the app.",
      "deux personnes de l'équipe ont le même nom et le même rôle, alors je ne peux pas vous montrer laquelle serait touchée. Ce changement est à faire dans l'application.",
    ],
  },
  unreadable: { about: "change", words: ["I couldn't read who this is about, so this one is yours to do in the app.", "je n'ai pas pu lire de qui il s'agit. Ce changement est à faire dans l'application."] },
  // "For you" would also read as "on your behalf", and that is what the card under it may be doing.
  ones_own: { about: "change", words: ["this is only ever done to somebody else, never to yourself.", "cela ne se fait qu'à une autre personne, jamais à soi-même."] },
  already_left: {
    about: "person",
    of: {
      "DELETE /v1/members/:id": ["{who} is already off the team, so there is nothing to change.", "{who} ne fait déjà plus partie de l'équipe. Il n'y a rien à changer."],
      "POST /v1/planner/time-off": ["{who} is no longer on the team, so I can't add time off for them.", "{who} ne fait plus partie de l'équipe, alors je ne peux pas lui ajouter de congé."],
      "POST /v1/on-call": ["{who} is no longer on the team, so I can't put them on call.", "{who} ne fait plus partie de l'équipe, alors je ne peux pas mettre cette personne de garde."],
    },
  },
  holds_already: {
    about: "person",
    of: { "POST /v1/on-call": ["{who} is already on call for the whole of that time, so there is nothing to add.", "{who} est déjà de garde pendant toute cette période. Il n'y a rien à ajouter."] },
  },
  // The second half is the app's own words for it.
  stays: { about: "person", of: { "DELETE /v1/members/:id": ["{who} stays on the team: the owner can't be removed.", "{who} reste dans l'équipe : le propriétaire ne peut pas être retiré."] } },
  someone_elses: { about: "change", words: ["only an owner or an admin can do this for somebody else.", "seul un propriétaire ou un administrateur peut faire cela pour quelqu'un d'autre."] },
  not_shown: { about: "change", words: ["I can't show you this change in full yet, so it is yours to do in the app.", "je ne peux pas encore vous montrer ce changement en entier. Il est à faire dans l'application."] },
  // What a record's own state rules out. A quote and a payment request are both called by a feminine name in French.
  unclear_state: {
    about: "change",
    words: ["I couldn't tell what this would do to the record as it stands, so this one is yours to do in the app.", "je n'ai pas pu savoir ce que cela ferait à la fiche dans son état actuel. Ce changement est à faire dans l'application."],
  },
  not_accepted: {
    about: "record",
    of: { [SETTLED]: ["{what} has not been accepted, and only an accepted quote has anything left to bill.", "{what} n'a pas été acceptée, et seule une soumission acceptée a quelque chose à facturer."] },
  },
  still_owed: { about: "record", of: { [UNPAID]: ["{what} is still waiting to be paid, so there is nothing to change.", "{what} attend toujours d'être payée. Il n'y a rien à changer."] } },
  // The second half is the app's own words for it.
  by_card: {
    about: "record",
    of: { [UNPAID]: ["{what} was paid by card, and a card payment can't be undone here. It is refunded from Stripe.", "{what} a été payée par carte, et un paiement par carte ne s'annule pas ici. Il se rembourse dans Stripe."] },
  },
  called_off: { about: "record", of: { [UNPAID]: ["{what} was called off, and that can't be taken back.", "{what} a été annulée, et cela ne peut pas être repris."] } },
  would_remove: {
    about: "record",
    of: {
      [UNPAID]: [
        "{what} is for a quote, and no text of it is kept here. Making it owed again may remove it, so that one is yours to do in the app.",
        "{what} est pour une soumission, et aucun texto de cette demande n'est conservé ici. La rendre due de nouveau pourrait la supprimer, alors c'est à vous de le faire dans l'application.",
      ],
    },
  },
  there_twice: {
    about: "record",
    of: {
      "DELETE /v1/on-call/:id": [
        "{what} is there twice, so removing one would leave the other in place. That one is yours to do in the app.",
        "{what} est là deux fois, alors en retirer un laisserait l'autre en place. C'est à vous de le faire dans l'application.",
      ],
    },
  },
} as const satisfies Readonly<Record<string, LouWhyWords>>;

export type LouWhyNot = keyof typeof LOU_WHY_NOT;

/** How many reasons one answer keeps. A refusal past it gets no mark. */
export const LOU_WHYS_MOST = 12;

/** The refusals of a change, as it is read, that the person should hear. */
const RESOLVED_WHY: Readonly<Partial<Record<LouProposalRefusal, LouWhyNot>>> = { ones_own: "ones_own", someone_elses: "someone_elses" };
/** The same for what is only ever done to somebody else. The same person named twice is Lou's to mend. */
const NOT_TO_THEM_WHY: Readonly<Record<LouNotToThem, LouWhyNot | null>> = { unreadable: "unreadable", ones_own: "ones_own", already_left: "already_left", stays: "stays", same_person: null, holds_already: "holds_already" };

/** The change that was refused: its operation, and for a reason about a person the request and the record that names them. */
export interface LouRefused {
  readonly op: string;
  readonly proposal?: LouProposal;
  readonly who?: string | null;
}

/**
 * The server's sentence for the person on why this change was not kept, or null where it
 * cannot say what the change is or who it is about. The operation's title is the card's
 * own, and a person is read and called as for a card, as the person asking may read them.
 */
export async function louWhySentence(why: LouWhyNot, refused: LouRefused, reader: LouReader, showing: LouLedger["showing"]): Promise<string | null> {
  const at = showing.locale === "fr" ? 1 : 0;
  const reason: LouWhyWords = LOU_WHY_NOT[why];
  if (reason.about === "change") {
    // The operation may be the model's own text: only one that has a title of the server's says anything.
    const title = Object.hasOwn(LOU_CARD_WORDS.operations, refused.op) ? LOU_CARD_WORDS.operations[refused.op]?.[at] : undefined;
    return title === undefined ? null : `${title}${at === 1 ? " : " : ": "}${reason.words[at]}`;
  }
  // What is said of a person is worded for the change it stops: another change has no sentence.
  const words = Object.hasOwn(reason.of, refused.op) ? reason.of[refused.op]?.[at] : undefined;
  if (words === undefined || refused.proposal === undefined || typeof refused.who !== "string") return null;
  try {
    const [seen] = await louSee([refused.proposal], { reader, showing, currency: null });
    const called = seen?.names.get(refused.who);
    if (called === undefined) return null;
    const name = called.quoted ? `"${louMarked(called.name)}"` : louMarked(called.name);
    const who = called.which === null ? name : `${name} (${louMarked(called.which)})`;
    return words.replace(NAMED_AT[reason.about], () => who);
  } catch {
    // Whoever cannot be read has no sentence about them.
    return null;
  }
}

/** Keeps the server's sentence for the person in this answer, under a number of its own, and tells Lou the mark that shows it. */
async function pointAt(ledger: LouLedger, reader: LouReader, why: LouWhyNot | null | undefined, refused: LouRefused): Promise<string> {
  if (why === null || why === undefined) return "";
  const sentence = await louWhySentence(why, refused, reader, ledger.showing);
  if (sentence === null) return "";
  // The same change refused again for the same reason is the same sentence, and keeps its number.
  let number = [...ledger.whys].find(([, said]) => said === sentence)?.[0];
  if (number === undefined) {
    if (ledger.whys.size >= LOU_WHYS_MOST) return "";
    number = ledger.whys.size + 1;
    ledger.whys.set(number, sentence);
  }
  return ` To tell the person why, write [[why W${number}]] on a line of its own, and no sentence of your own about it.`;
}

const NOTE =
  "Nothing has changed. Loonext lists these under your answer, and the person presses Confirm or not. " +
  "Where this is all the person asked for, write [[proposed]] as your whole answer and Loonext words it. Write no sentence of your own about the change. " +
  "What else they asked still gets its answer, by reference, on the lines before it.";
const LEFT_OUT_NOTE =
  " left_out names fields whose row held nothing: they are left out of that request, and the card says so. If the change is wrong without them, withdraw it.";
const JOINED_NOTE =
  " joined counts records that already had a change waiting: the two are one request now, and where both set a field this one's value stands.";
const REPLACED_NOTE = " replaced counts records whose earlier changes this one took the place of: it sets the whole record, as a delete does, so they no longer wait.";
const BESIDE_NOTE =
  " waits_beside counts records that keep an earlier change waiting beside this one, since the two cannot be one request: the person presses each. Withdraw the earlier one if this one is meant in its place.";
const MORE_NOTE = " A lookup with more rows than you were handed is covered only as far as you saw it, and the card says so.";

/** The tool, for one answer: `ledger` is what Lou looked up in it, and `proposing` is where its proposals wait. */
export function louProposeTool(ledger: LouLedger, proposing: LouProposing): LouTool<LouProposeContext> {
  let crew: Promise<Set<string>> | undefined;
  return {
    spec: {
      name: "propose",
      description:
        "Propose changes for the person to confirm. Nothing changes until they press, and Loonext says under your answer what is proposed. " +
        `Look the records up first, and ask actions what the operation takes. ${LOU_ROWS_NOTE}`,
      parameters: {
        type: "object",
        properties: {
          changes: {
            type: "array",
            maxItems: LOU_CHANGES_AT_ONCE,
            items: {
              type: "object",
              properties: {
                op: { type: "string", description: "An operation from your list, exactly as written." },
                ids: { type: "object", description: "A row for each id in the operation's path, such as { \"id\": \"L1.2\" }." },
                body: { type: "object", description: "What the operation takes, as actions told you." },
                query: { type: "object", description: "Only where the operation takes one." },
              },
              required: ["op"],
            },
          },
          withdraw: {
            type: "array",
            items: { type: "string" },
            description: "Changes to take back, by the name propose gave them, such as C1.",
          },
        },
      },
    },
    async run(input, { role, userId, reader }) {
      const changes = Array.isArray(input.changes) ? input.changes.slice(0, LOU_CHANGES_AT_ONCE + 1) : [];
      const withdraw = Array.isArray(input.withdraw) ? input.withdraw.filter((one): one is string => typeof one === "string").slice(0, LOU_PROPOSALS_AT_ONCE) : [];
      if ((changes.length === 0 && withdraw.length === 0) || changes.length > LOU_CHANGES_AT_ONCE) {
        throw new LouToolRefusalError(`Give one to ${LOU_CHANGES_AT_ONCE} changes, or changes to withdraw.`);
      }
      const written = changes.map((change) => (typeof change === "object" && change !== null ? (change as LouChange) : {}));
      // How many requests they stand for is told from the lookups alone, so the most an answer holds is checked before anything is read.
      let stands = 0;
      for (const [at, one] of written.entries()) {
        const size = louChangeSize(one, ledger);
        if (typeof size !== "number") throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_PROPOSAL_REFUSALS[size]} None of these changes was kept.`);
        stands += size;
      }
      if (stands > LOU_PROPOSALS_AT_ONCE) throw new LouToolRefusalError(`${LOU_PROPOSAL_REFUSALS.too_many} None of these changes was kept.`);
      const follow = proposing.following(reader);
      const held = louHeldWith(reader);
      const made: LouProposal[][] = [];
      const used: string[][] = [];
      for (const [at, one] of written.entries()) {
        const resolved = await louResolveChange(one, ledger, { role, userId }, follow, held);
        if (!resolved.ok) {
          // The words are fixed, or the route's own about its fields. Nothing of a record is in them.
          // Each problem is a sentence of its own, so that the last one does not run into what follows.
          const more = resolved.problems === undefined ? "" : ` ${resolved.problems.slice(0, 6).join(". ").slice(0, 600)}.`;
          // Where it went wrong and what goes there, by the route's own names.
          const where = resolved.at === undefined ? "" : `, ${resolved.at}`;
          const takes = resolved.takes === undefined ? "" : ` ${resolved.takes}`;
          throw new LouToolRefusalError(`Change ${at + 1}${where}: ${LOU_PROPOSAL_REFUSALS[resolved.why]}${takes}${more} None of these changes was kept.${await pointAt(ledger, reader, RESOLVED_WHY[resolved.why], { op: typeof one.op === "string" ? one.op : "" })}`);
        }
        // What a card cannot say in full is not proposed: the person would press without seeing all of it.
        const unshown = resolved.proposals.map((request) => louCardRefusal(request)).find((why) => why !== null);
        if (unshown !== undefined) {
          const why = unshown === LOU_CARD_NOT_IN_FULL ? "not_shown" : null;
          throw new LouToolRefusalError(`Change ${at + 1}: ${unshown} None of these changes was kept.${await pointAt(ledger, reader, why, { op: resolved.proposals[0]?.op ?? "" })}`);
        }
        // Two of the crew who read alike cannot be told apart on a card. Lou is told, so that it can say so.
        const people = new Set([...louCrewNamed(resolved.proposals), ...(await louCrewBehind(resolved.proposals, reader))]);
        if (people.size > 0) {
          // Read once in an answer. The card reads it again when the answer is written down.
          crew ??= louUnclearCrew(reader, ledger.showing);
          const unclear = await crew;
          if ([...people].some((id) => unclear.has(id))) {
            throw new LouToolRefusalError(`Change ${at + 1}: ${UNCLEAR_CREW} None of these changes was kept.${await pointAt(ledger, reader, "unclear_crew", { op: resolved.proposals[0]?.op ?? "" })}`);
          }
        }
        // What is only ever done to somebody else: not to whoever asks, not to somebody who has left, not to the owner.
        // And what the app refuses for somebody who has left is not proposed for them.
        const notToThem = await louNotToThem(resolved.proposals, reader, userId);
        // Who it is about is named from the request that was refused, never by Lou.
        // Nor is a stretch of time somebody holds already given to them again.
        const notDone = notToThem ?? (await louOffTheTeam(resolved.proposals, reader)) ?? (await louHeldAlready(resolved.proposals, reader));
        if (notDone !== null) {
          const point = await pointAt(ledger, reader, NOT_TO_THEM_WHY[notDone.why], { op: notDone.proposal.op, proposal: notDone.proposal, who: notDone.who });
          throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_NOT_TO_THEM[notDone.why]} None of these changes was kept.${point}`);
        }
        // What the record, as it stands, rules out or would make something else of than its card says.
        const ruledOut = await louRuledOut(resolved.proposals, reader);
        if (ruledOut !== null) {
          const point = await pointAt(ledger, reader, ruledOut.why, { op: ruledOut.proposal.op, proposal: ruledOut.proposal, who: ruledOut.what });
          throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_RULED_OUT[ruledOut.why]} None of these changes was kept.${point}`);
        }
        made.push([...resolved.proposals]);
        used.push([...resolved.used]);
      }
      const taken = proposing.take(made, withdraw, (earlier, later) => louJoinProposals(earlier, later, role), used);
      if (taken === null) throw new LouToolRefusalError(`${LOU_PROPOSAL_REFUSALS.too_many} None of these changes was kept.`);
      // The rows on the cards are those of the changes still kept: one taken back here no longer names any.
      ledger.onCards(proposing.rows);
      const proposed = made.map((_, at): Told => {
        const change = taken.changes[at] ?? "";
        // What is told is what waits: a request that holds an earlier change too has the press and the gaps of both.
        const waits = proposing.holding(change);
        const told: Told = { change, requests: waits.length };
        if (waits.length > 0) told.press = pressSays(waits);
        const left = [...new Set(waits.flatMap((one) => one.leftOut))].toSorted();
        if (left.length > 0) told.left_out = left;
        if ((taken.joined[at] ?? 0) > 0) told.joined = taken.joined[at] ?? 0;
        if ((taken.replaced[at] ?? 0) > 0) told.replaced = taken.replaced[at] ?? 0;
        if ((taken.beside[at] ?? 0) > 0) told.waits_beside = taken.beside[at] ?? 0;
        if (waits.some((one) => one.more)) told.covers_only_the_rows_you_saw = true;
        return told;
      });
      return {
        proposed,
        withdrawn: taken.withdrawn,
        waiting: proposing.proposals.length,
        note:
          NOTE +
          (proposed.some((one) => one.left_out !== undefined) ? LEFT_OUT_NOTE : "") +
          (proposed.some((one) => one.joined !== undefined) ? JOINED_NOTE : "") +
          (proposed.some((one) => one.replaced !== undefined) ? REPLACED_NOTE : "") +
          (proposed.some((one) => one.waits_beside !== undefined) ? BESIDE_NOTE : "") +
          (proposed.some((one) => one.covers_only_the_rows_you_saw === true) ? MORE_NOTE : ""),
      };
    },
  };
}
