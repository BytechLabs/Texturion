/**
 * The tool Lou proposes with (D267, D324).
 *
 * Lou never changes anything. It writes down which operation it would have the person
 * run and on which rows, the server makes real requests of that (`lou-proposals.ts`),
 * and they wait here until the answer is done. Then they are written down for the
 * person, who presses or does not. Nothing in this file calls a route.
 */
import type { MemberRole } from "@loonext/shared";

import { LOU_CARD_NOT_IN_FULL, louCardRefusal } from "./lou-card";
import type { LouLedger } from "./lou-facts";
import type { LouTool } from "./lou-loop";
import { LouToolRefusalError } from "./lou-loop";
import { LOU_UNDO_WORDS, louMayBeSetBack } from "./lou-operations";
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
import type { LouChange, LouFollow, LouJoined, LouProposal, LouProposalRefusal } from "./lou-proposals";
import { louName, louSql } from "./lou-reader";
import type { LouReader } from "./lou-reader";
import { louCrewBehind, louCrewNamed, louNotToThem, louOffTheTeam, louUnclearCrew } from "./lou-seen";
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
};

/** Fixed words, with nobody's name in them: the row Lou used says who. */
const UNCLEAR_CREW = "Two people of the crew have the same name and role, so Loonext cannot show the person which of them this means, and the change is theirs to make in the app.";

/**
 * Why a change was not kept, where nothing Lou writes could mend it and the person should
 * hear it: the server's own sentence for each, in English and in French. Lou is handed a
 * mark, as in `[[why W3]]`, and the server shows the sentence in its place. A sentence of
 * Lou's own about it would have no record behind it, and the check of an answer drops
 * those. Nobody's name and nothing of the request is in any of them. The order is the
 * number each is told by, so a new one goes at the end.
 */
export const LOU_WHY_NOT = {
  unclear_crew: [
    "Two people on the team have the same name and role, so I can't show you which of them this would change. This one is yours to do in the app.",
    "Deux personnes de l'équipe ont le même nom et le même rôle, alors je ne peux pas vous montrer laquelle serait touchée. Ce changement est à faire dans l'application.",
  ],
  unreadable: ["I couldn't read who this is about, so this one is yours to do in the app.", "Je n'ai pas pu lire de qui il s'agit. Ce changement est à faire dans l'application."],
  ones_own: ["This is only ever done for somebody else, so I can't do it for you.", "Cela ne se fait que pour quelqu'un d'autre, alors je ne peux pas le faire pour vous."],
  already_left: ["They are already off the team, so there is nothing to change.", "Cette personne ne fait déjà plus partie de l'équipe. Il n'y a rien à changer."],
  // The app's own words for it.
  stays: ["The owner can't be removed.", "Le propriétaire ne peut pas être retiré."],
  someone_elses: ["Only an owner or an admin can do this for somebody else.", "Seul un propriétaire ou un administrateur peut faire cela pour quelqu'un d'autre."],
  not_shown: ["I can't show you this change in full yet, so it is yours to do in the app.", "Je ne peux pas encore vous montrer ce changement en entier. Il est à faire dans l'application."],
} as const satisfies Readonly<Record<string, readonly [string, string]>>;

export type LouWhyNot = keyof typeof LOU_WHY_NOT;

/** The number each reason is told by, as in `W3`: its place in the list. */
export const louWhyNumber = (why: LouWhyNot): number => Object.keys(LOU_WHY_NOT).indexOf(why) + 1;

/** The refusals of a change, as it is read, that the person should hear. */
const RESOLVED_WHY: Readonly<Partial<Record<LouProposalRefusal, LouWhyNot>>> = { ones_own: "ones_own", someone_elses: "someone_elses" };
/** The same for what is only ever done to somebody else. The same person named twice is Lou's to mend. */
const NOT_TO_THEM_WHY: Readonly<Record<LouNotToThem, LouWhyNot | null>> = { unreadable: "unreadable", ones_own: "ones_own", already_left: "already_left", stays: "stays", same_person: null };

/** Keeps the server's sentence for the person in this answer, and tells Lou the mark that shows it. */
function pointAt(ledger: LouLedger, why: LouWhyNot | null | undefined): string {
  if (why === null || why === undefined) return "";
  const number = louWhyNumber(why);
  ledger.whys.set(number, LOU_WHY_NOT[why][ledger.showing.locale === "fr" ? 1 : 0]);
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
      const made: LouProposal[][] = [];
      const used: string[][] = [];
      for (const [at, one] of written.entries()) {
        const resolved = await louResolveChange(one, ledger, { role, userId }, follow);
        if (!resolved.ok) {
          // The words are fixed, or the route's own about its fields. Nothing of a record is in them.
          // Each problem is a sentence of its own, so that the last one does not run into what follows.
          const more = resolved.problems === undefined ? "" : ` ${resolved.problems.slice(0, 6).join(". ").slice(0, 600)}.`;
          // Where it went wrong and what goes there, by the route's own names.
          const where = resolved.at === undefined ? "" : `, ${resolved.at}`;
          const takes = resolved.takes === undefined ? "" : ` ${resolved.takes}`;
          throw new LouToolRefusalError(`Change ${at + 1}${where}: ${LOU_PROPOSAL_REFUSALS[resolved.why]}${takes}${more} None of these changes was kept.${pointAt(ledger, RESOLVED_WHY[resolved.why])}`);
        }
        // What a card cannot say in full is not proposed: the person would press without seeing all of it.
        const unshown = resolved.proposals.map((request) => louCardRefusal(request)).find((why) => why !== null);
        if (unshown !== undefined) throw new LouToolRefusalError(`Change ${at + 1}: ${unshown} None of these changes was kept.${pointAt(ledger, unshown === LOU_CARD_NOT_IN_FULL ? "not_shown" : null)}`);
        // Two of the crew who read alike cannot be told apart on a card. Lou is told, so that it can say so.
        const people = new Set([...louCrewNamed(resolved.proposals), ...(await louCrewBehind(resolved.proposals, reader))]);
        if (people.size > 0) {
          // Read once in an answer. The card reads it again when the answer is written down.
          crew ??= louUnclearCrew(reader, ledger.showing);
          const unclear = await crew;
          if ([...people].some((id) => unclear.has(id))) throw new LouToolRefusalError(`Change ${at + 1}: ${UNCLEAR_CREW} None of these changes was kept.${pointAt(ledger, "unclear_crew")}`);
        }
        // What is only ever done to somebody else: not to whoever asks, not to somebody who has left, not to the owner.
        const notToThem = await louNotToThem(resolved.proposals, reader, userId);
        if (notToThem !== null) throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_NOT_TO_THEM[notToThem]} None of these changes was kept.${pointAt(ledger, NOT_TO_THEM_WHY[notToThem])}`);
        // What the app refuses for somebody who has left is not proposed for them.
        const gone = await louOffTheTeam(resolved.proposals, reader);
        if (gone !== null) throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_NOT_TO_THEM[gone]} None of these changes was kept.${pointAt(ledger, NOT_TO_THEM_WHY[gone])}`);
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
