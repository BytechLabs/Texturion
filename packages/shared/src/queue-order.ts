/**
 * #540: the order the For you page's queues are read in, so the one to act on
 * first is at the top. Shared because the laptop and both phones must agree.
 */

/** Stable ids, in the order the queues keep when nothing separates them. */
export type QueueId = "unassigned" | "waiting" | "tasks";

export interface QueueRow {
  /** Null for a task with no due date, which cannot be late. */
  ageMillis: number | null;
  overdue: boolean;
}

export interface QueueOrderInput {
  /** Ages only: nobody owns these, so they cannot be overdue to a person. */
  unassignedAgesMillis: readonly number[];
  waiting: readonly QueueRow[];
  tasks: readonly QueueRow[];
}

/**
 * When "waiting" becomes "waiting too long". Four hours, not the inbox's five
 * minutes (#388): earlier today is ordinary, before lunch is a customer
 * wondering whether anybody read it.
 */
export const AGED_MILLIS = 4 * 60 * 60 * 1000;

/**
 * How much attention a queue has earned, lower first: overdue, then aged, then
 * merely present, then empty. Coarse on purpose, because a page that reorders
 * over a few minutes' difference is one nobody can learn.
 */
function rank(rows: readonly QueueRow[], oldestMillis: number): number {
  if (rows.length === 0) return 3;
  if (rows.some((row) => row.overdue)) return 0;
  return oldestMillis >= AGED_MILLIS ? 1 : 2;
}

/** The queues in the order to read them. */
export function queueOrder(input: QueueOrderInput): QueueId[] {
  const queues: { id: QueueId; rows: readonly QueueRow[] }[] = [
    {
      id: "unassigned",
      rows: input.unassignedAgesMillis.map((ageMillis) => ({ ageMillis, overdue: false })),
    },
    { id: "waiting", rows: input.waiting },
    { id: "tasks", rows: input.tasks },
  ];
  return queues
    .map(({ id, rows }) => {
      const oldestMillis = Math.max(0, ...rows.map((row) => row.ageMillis ?? 0));
      return { id, oldestMillis, rank: rank(rows, oldestMillis) };
    })
    .toSorted((a, b) => {
      // Age breaks a tie only among queues already aged, where it means hours.
      if (a.rank === 1 && b.rank === 1) return b.oldestMillis - a.oldestMillis;
      return a.rank - b.rank;
    })
    .map(({ id }) => id);
}
