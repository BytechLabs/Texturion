/**
 * What Lou proposed is written down, each with the card its person reads (D267, D324).
 *
 * An answer's proposals are requests that hold ids. None of them goes to a client. The
 * server reads, as the person, what each one names, makes its card, and keeps the request
 * beside a mark of what was read. What a client gets is the card and the proposal's own
 * id, which names no record: it is what a press names.
 *
 * An answer's proposals are kept together or not at all. One that cannot be shown whole
 * would leave the rest saying less than Lou proposed, so then nothing waits and the answer
 * says so.
 */
import type { getDb } from "../db";
import { louCard } from "./lou-card";
import type { LouCard } from "./lou-card";
import type { LouShowing } from "./lou-facts";
import type { LouProposal } from "./lou-proposals";
import type { LouReader } from "./lou-reader";
import { louSee } from "./lou-seen";

type Db = ReturnType<typeof getDb>;

/** How long a proposal waits for its press, in minutes. After that it is asked for again. */
export const LOU_WAITS_MINUTES = 30;

/** As many proposals as one answer keeps: what the database takes at a time. */
export const LOU_WAITING_AN_ANSWER = 50;

/** One proposal as its person is shown it. */
export interface LouWaiting {
  /** The proposal's own id, which a press names. It is no record's id. */
  readonly id: string;
  /** The answer it came with: the proposals of one answer that stay inside the crew can be pressed together. */
  readonly set: string;
  readonly card: LouCard;
}

export interface LouWrittenDown {
  /** One for each proposal, in the order Lou made them. Empty where nothing waits. */
  readonly cards: readonly LouWaiting[];
  /** Lou proposed something and none of it waits: not all of it could be shown, or it could not be kept. */
  readonly lost: boolean;
}

export interface LouWriting {
  readonly db: Db;
  readonly companyId: string;
  readonly userId: string;
  /** The person's own reader: what they may not open has no name, and so no card. */
  readonly reader: LouReader;
  readonly showing: LouShowing;
  /** The workspace's currency, asked for only when something is proposed. */
  readonly currency: () => Promise<string | null>;
  /** Told why nothing waits, by the place and the kind of failure and never its words: they can hold a record's. */
  readonly onProblem?: (where: string, kind: string) => void;
}

const NOTHING: LouWrittenDown = { cards: [], lost: false };
const LOST: LouWrittenDown = { cards: [], lost: true };

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value);

/** Write an answer's proposals down and hand back their cards. Never throws. */
export async function louWriteDown(proposals: readonly LouProposal[], writing: LouWriting): Promise<LouWrittenDown> {
  if (proposals.length === 0) return NOTHING;
  /** A kind this file names itself. */
  const problem = (where: string, kind: string): LouWrittenDown => {
    writing.onProblem?.(where, kind);
    return LOST;
  };
  /** Of anything thrown only what it is called is said: its words can hold a record's, and so can a thrown text. */
  const thrown = (where: string, error: unknown): LouWrittenDown => problem(where, error instanceof Error ? error.name : typeof error);
  if (proposals.length > LOU_WAITING_AN_ANSWER) return problem("count", "too_many");
  let cards: (LouCard | null)[];
  let rows: Record<string, unknown>[];
  try {
    const seen = await louSee(proposals, { reader: writing.reader, showing: writing.showing, currency: await writing.currency() });
    cards = proposals.map((proposal, index) => {
      const saw = seen[index];
      return saw === undefined ? null : louCard(proposal, saw, writing.showing);
    });
    rows = proposals.map((proposal, index) => ({
      op: proposal.op,
      ids: proposal.ids,
      body: proposal.body,
      query: proposal.query,
      press: proposal.press,
      reaches: proposal.reaches,
      before: seen[index]?.before ?? null,
      left_out: proposal.leftOut,
      more: proposal.more,
      saw: seen[index]?.mark ?? null,
    }));
  } catch (error) {
    return thrown("read", error);
  }
  // One that cannot be shown whole stops them all: a person would press for less than Lou said it proposed.
  if (cards.includes(null)) return problem("card", "no_card");

  let kept: unknown;
  try {
    const answer = await writing.db.rpc("api_lou_propose", {
      p_company_id: writing.companyId,
      p_user_id: writing.userId,
      p_rows: rows,
      p_minutes: LOU_WAITS_MINUTES,
    });
    if (answer.error) return problem("keep", "database");
    kept = answer.data;
  } catch (error) {
    return thrown("keep", error);
  }
  // The database answers in the order given. Anything else is a database this server does not know.
  if (!Array.isArray(kept) || kept.length !== proposals.length) return problem("keep", "answer");
  const waiting: LouWaiting[] = [];
  for (const [index, row] of (kept as unknown[]).entries()) {
    const card = cards[index];
    const one = typeof row === "object" && row !== null ? (row as { id?: unknown; set_id?: unknown }) : {};
    if (card === null || card === undefined || !isId(one.id) || !isId(one.set_id)) return problem("keep", "answer");
    waiting.push({ id: one.id, set: one.set_id, card });
  }
  return { cards: waiting, lost: false };
}
