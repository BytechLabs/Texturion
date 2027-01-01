/**
 * The tool Lou proposes with (D267, D324).
 *
 * Lou never changes anything. It writes down which operation it would have the person
 * run and on which rows, the server makes real requests of that (`lou-proposals.ts`),
 * and they wait here until the answer is done. Then they are written down for the
 * person, who presses or does not. Nothing in this file calls a route.
 */
import type { MemberRole } from "@loonext/shared";

import type { LouLedger } from "./lou-facts";
import type { LouTool } from "./lou-loop";
import { LouToolRefusalError } from "./lou-loop";
import {
  LOU_PROPOSAL_REFUSALS,
  LOU_PROPOSALS_AT_ONCE,
  LOU_ROWS_NOTE,
  louChangeSize,
  louFollowOnce,
  louIsCustomerOf,
  louJoinProposals,
  louResolveChange,
} from "./lou-proposals";
import type { LouChange, LouFollow, LouProposal } from "./lou-proposals";
import { louName, louSql } from "./lou-reader";
import type { LouReader } from "./lou-reader";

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

/** Two changes to one record as one request, or null where they cannot be one. */
export type LouJoin = (earlier: LouProposal, later: LouProposal) => LouProposal | null;

/** What `take` did, by change. */
export interface LouTaken {
  /** The name each change got, in the order given. */
  readonly changes: readonly string[];
  /** For each, how many requests it became one with: an earlier change to the same record. */
  readonly joined: readonly number[];
  /** For each, how many earlier requests to the same record it took the place of. */
  readonly replaced: readonly number[];
  /** How many changes to a record were taken back. */
  readonly withdrawn: number;
}

/** Two requests are the same when they would send the same. */
function same(one: LouProposal): string {
  return JSON.stringify([one.op, one.ids, one.body, one.query]);
}

/**
 * The record a request sets the state of, or null where it adds something. Two waiting
 * requests never set the state of one record: "high" and then "low" on one task must not
 * both wait for one press. A POST adds (a label, a comment, a note), so two of them on one
 * record both wait unless they are the same.
 */
function aimed(one: LouProposal): string | null {
  if (one.op.startsWith("POST ") || Object.keys(one.ids).length === 0) return null;
  return JSON.stringify([one.op, one.ids]);
}

/** What parts come to, in order. Where two cannot be one request, the later stands and the earlier are gone. */
function folded(parts: readonly Part[], join: LouJoin): Waiting | null {
  const [first, ...rest] = parts;
  if (first === undefined) return null;
  let kept: Part[] = [first];
  let { proposal } = first;
  for (const part of rest) {
    const joined = join(proposal, part.proposal);
    kept = joined === null ? [part] : [...kept, part];
    proposal = joined ?? part.proposal;
  }
  return { parts: kept, proposal };
}

/** What one answer proposes, in the order Lou proposed it. */
export class LouProposing {
  private waiting: readonly Waiting[] = [];
  private written = 0;
  private follow: LouFollow | null = null;

  get proposals(): readonly LouProposal[] {
    return this.waiting.map((one) => one.proposal);
  }

  /**
   * Take changes back by name, then keep new ones, each under a name of its own. A change
   * to a record that already has one waiting becomes one request with it, or takes its
   * place where they cannot be one. A request that is kept already moves to the new name,
   * so a model sent back to write its answer again proposes the same again and nothing
   * doubles. Null, with nothing changed, when more would wait than one answer may hold.
   */
  take(made: readonly (readonly LouProposal[])[], withdraw: readonly string[] = [], join: LouJoin = () => null): LouTaken | null {
    const gone = new Set(withdraw);
    let withdrawn = 0;
    const next: Waiting[] = [];
    for (const one of this.waiting) {
      const parts = one.parts.filter((part) => !gone.has(part.change));
      withdrawn += one.parts.length - parts.length;
      const left = parts.length === one.parts.length ? one : folded(parts, join);
      if (left !== null) next.push(left);
    }
    const changes: string[] = [];
    const joined: number[] = [];
    const replaced: number[] = [];
    let { written } = this;
    for (const requests of made) {
      written += 1;
      const change = `C${written}`;
      let joins = 0;
      let places = 0;
      for (const proposal of requests) {
        const key = same(proposal);
        const at = aimed(proposal);
        const index = next.findIndex((one) => same(one.proposal) === key || (at !== null && aimed(one.proposal) === at));
        const before = next[index];
        // The same request again is the same request: its parts written before are dropped and it stands under the new name.
        const earlier = before === undefined ? [] : before.parts.filter((part) => same(part.proposal) !== key);
        const now = folded([...earlier, { change, proposal }], join) ?? { parts: [{ change, proposal }], proposal };
        if (now.parts.length > 1) joins += 1;
        else if (earlier.length > 0) places += 1;
        if (before === undefined) next.push(now);
        else next[index] = now;
      }
      changes.push(change);
      joined.push(joins);
      replaced.push(places);
    }
    if (next.length > LOU_PROPOSALS_AT_ONCE) return null;
    this.waiting = next;
    this.written = written;
    return { changes, joined, replaced, withdrawn };
  }

  /** How many waiting requests hold something a change asked for. */
  of(change: string): number {
    return this.waiting.filter((one) => one.parts.some((part) => part.change === change)).length;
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
  crew_change: "one press for all of these, and it can be undone",
  careful: "the person presses for each one",
  customer_or_money: "the person presses for each one, with the exact words in view",
} as const;

/** What the person will have to do for a change, said to Lou so that it can say so. */
function pressSays(requests: readonly LouProposal[]): string {
  if (requests.some((one) => one.press === "customer_or_money")) return PRESS_SAYS.customer_or_money;
  if (requests.some((one) => one.press !== "crew_change" || one.reaches.length > 0)) return PRESS_SAYS.careful;
  return PRESS_SAYS.crew_change;
}

/** What is said to Lou about one kept change. Nothing of a record is in it. */
interface Told {
  change: string;
  requests: number;
  press: string;
  left_out?: readonly string[];
  joined?: number;
  replaced?: number;
  covers_only_the_rows_you_saw?: true;
}

const NOTE =
  "Nothing has changed. Loonext lists these under your answer, and the person presses Confirm or not. " +
  "In your answer show the records by reference, such as [[rows L1: title]], and write no sentence of your own about the change.";
const LEFT_OUT_NOTE =
  " left_out names fields whose row held nothing: they are left out of that request, and the card says so. If the change is wrong without them, withdraw it.";
const JOINED_NOTE =
  " joined counts records that already had a change waiting: the two are one request now, and where both set a field this one's value stands.";
const REPLACED_NOTE = " replaced counts earlier changes to the same record that this one took the place of, since the two could not be one request.";
const MORE_NOTE = " A lookup with more rows than you were handed is covered only as far as you saw it, and the card says so.";

/** The tool, for one answer: `ledger` is what Lou looked up in it, and `proposing` is where its proposals wait. */
export function louProposeTool(ledger: LouLedger, proposing: LouProposing): LouTool<LouProposeContext> {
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
      for (const [at, one] of written.entries()) {
        const resolved = await louResolveChange(one, ledger, { role, userId }, follow);
        if (!resolved.ok) {
          // The words are fixed, or the route's own about its fields. Nothing of a record is in them.
          const more = resolved.problems === undefined ? "" : ` ${resolved.problems.slice(0, 6).join(". ").slice(0, 600)}`;
          throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_PROPOSAL_REFUSALS[resolved.why]}${more} None of these changes was kept.`);
        }
        made.push([...resolved.proposals]);
      }
      const taken = proposing.take(made, withdraw, (earlier, later) => louJoinProposals(earlier, later, role));
      if (taken === null) throw new LouToolRefusalError(`${LOU_PROPOSAL_REFUSALS.too_many} None of these changes was kept.`);
      const proposed = made.map((requests, at): Told => {
        const change = taken.changes[at] ?? "";
        const told: Told = { change, requests: proposing.of(change), press: pressSays(requests) };
        const left = [...new Set(requests.flatMap((one) => one.leftOut))].toSorted();
        if (left.length > 0) told.left_out = left;
        if ((taken.joined[at] ?? 0) > 0) told.joined = taken.joined[at] ?? 0;
        if ((taken.replaced[at] ?? 0) > 0) told.replaced = taken.replaced[at] ?? 0;
        if (requests.some((one) => one.more)) told.covers_only_the_rows_you_saw = true;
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
          (proposed.some((one) => one.covers_only_the_rows_you_saw === true) ? MORE_NOTE : ""),
      };
    },
  };
}
