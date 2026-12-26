/**
 * D258: what needs the member, as one list. Shared because the website and
 * both phones must show the same things in the same order.
 */

/** The kinds, in the order to deal with them. */
const NEED_KINDS = ["text_alert", "visit", "lead", "task", "reminder", "waiting"] as const;

export type NeedKind = (typeof NEED_KINDS)[number];

export interface Need {
  /** A visit is a task booked for today. A lead is a new customer nobody has answered. */
  kind: NeedKind;
  /** The conversation, or the task for a visit and a task. */
  id: string;
  /** When a visit starts, or when a customer who waits last said something. */
  at?: string | null;
}

/** What fits on a phone with the rest of the page still in view. */
export const NEEDS_SHOWN = 5;

/** "Show all" is a press and a line of its own, so it has to be worth more than two rows. */
const WORTH_FOLDING = 3;

/**
 * Every need in order, each thing once: a conversation that is there for two
 * reasons keeps the first. Visits run through the day. Customers run newest
 * first, because an old "thanks!" nobody answered must not hide this morning's.
 */
export function needsInOrder<T extends Need>(needs: readonly T[]): T[] {
  const seen = new Set<string>();
  return NEED_KINDS.flatMap((kind) => {
    const ofKind = needs.filter((need) => need.kind === kind);
    if (kind === "visit") return ofKind.toSorted((a, b) => time(a) - time(b) || 0);
    return kind === "lead" || kind === "waiting" ? ofKind.toSorted((a, b) => time(b) - time(a) || 0) : ofKind;
  }).filter(({ kind, id }) => {
    const key = kind === "task" || kind === "visit" ? `task ${id}` : id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function time({ at }: Need): number {
  return Date.parse(at ?? "");
}

/**
 * The few to show before anybody asks for the rest. Today's visits all show,
 * however many there are, because somebody who thinks the day is over goes
 * home. Every other kind there is keeps a place. One or two are never left out
 * alone.
 */
export function firstNeeds<T extends Need>(inOrder: readonly T[], limit = NEEDS_SHOWN): T[] {
  if (inOrder.length < limit + WORTH_FOLDING) return [...inOrder];
  const kinds = new Set<NeedKind>();
  const kept = new Set(inOrder.filter(({ kind }) => {
    const first = !kinds.has(kind);
    kinds.add(kind);
    return first || kind === "visit";
  }));
  for (const need of inOrder) {
    if (kept.size >= limit) break;
    kept.add(need);
  }
  if (inOrder.length - kept.size < WORTH_FOLDING) return [...inOrder];
  return inOrder.filter((need) => kept.has(need));
}
