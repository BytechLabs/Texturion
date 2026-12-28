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
import { LOU_PROPOSAL_REFUSALS, LOU_PROPOSALS_AT_ONCE, LOU_ROWS_NOTE, louResolveChange } from "./lou-proposals";
import type { LouChange, LouFollow, LouProposal } from "./lou-proposals";
import { louName, louSql } from "./lou-reader";
import type { LouReader } from "./lou-reader";

/** The most changes Lou writes in one call. Each may stand for many requests, one a row. */
export const LOU_CHANGES_AT_ONCE = 5;

/** What one answer proposes, in the order Lou proposed it. */
export class LouProposing {
  readonly proposals: LouProposal[] = [];
  private readonly kept = new Set<string>();

  /** Keep requests that are not kept yet. A model sent back to write its answer again proposes the same again. */
  keep(made: readonly LouProposal[]): number {
    let added = 0;
    for (const one of made) {
      const key = same(one);
      if (this.kept.has(key)) continue;
      this.kept.add(key);
      this.proposals.push(one);
      added += 1;
    }
    return added;
  }

  /** How many of these are not kept yet. */
  fresh(made: readonly LouProposal[]): number {
    return new Set(made.map(same).filter((key) => !this.kept.has(key))).size;
  }

  /** How many more one answer may hold. */
  get room(): number {
    return LOU_PROPOSALS_AT_ONCE - this.proposals.length;
  }
}

/** Two requests are the same when they would send the same. */
function same(one: LouProposal): string {
  return JSON.stringify([one.op, one.ids, one.body, one.query]);
}

/**
 * Which record a row points at, read as the person through their own reader. The table
 * and the column are a link out of lou-follows.json, never a model's words.
 */
export function louFollowWith(reader: LouReader): LouFollow {
  async function follow(table: string, id: string, column: string): Promise<string | null> {
    const key = table === "profiles" ? "user_id" : "id";
    const rows = await reader.read(
      louSql`select ${louName(column)} as found from ${louName(table)} where ${louName(key)} = ${id} limit 1`,
    );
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
            minItems: 1,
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
        },
        required: ["changes"],
      },
    },
    async run(input, { role, userId, reader }) {
      const changes = Array.isArray(input.changes) ? input.changes.slice(0, LOU_CHANGES_AT_ONCE + 1) : [];
      if (changes.length === 0 || changes.length > LOU_CHANGES_AT_ONCE) {
        throw new LouToolRefusalError(`Give one to ${LOU_CHANGES_AT_ONCE} changes.`);
      }
      const follow = louFollowWith(reader);
      const made: LouProposal[][] = [];
      for (const [at, change] of changes.entries()) {
        const one = typeof change === "object" && change !== null ? (change as LouChange) : {};
        const resolved = await louResolveChange(one, ledger, { role, userId }, follow);
        if (!resolved.ok) {
          // The words are fixed, or the route's own about its fields. Nothing of a record is in them.
          const more = resolved.problems === undefined ? "" : ` ${resolved.problems.slice(0, 6).join(". ").slice(0, 600)}`;
          throw new LouToolRefusalError(`Change ${at + 1}: ${LOU_PROPOSAL_REFUSALS[resolved.why]}${more} None of these changes was kept.`);
        }
        made.push([...resolved.proposals]);
      }
      const all = made.flat();
      if (proposing.fresh(all) > proposing.room) {
        throw new LouToolRefusalError(`${LOU_PROPOSAL_REFUSALS.too_many} None of these changes was kept.`);
      }
      proposing.keep(all);
      return {
        proposed: made.map((requests, at) => ({
          change: at + 1,
          requests: requests.length,
          press: pressSays(requests),
        })),
        waiting: proposing.proposals.length,
        note:
          "Nothing has changed. Loonext lists these under your answer, and the person presses Confirm or not. " +
          "In your answer show the records by reference, such as [[rows L1: title]], and write no sentence of your own about the change.",
      };
    },
  };
}
