/**
 * D247: what needs the member, as one list. Shared because the website and
 * both phones must show the same things in the same order.
 */

/** The kinds, in the order to deal with them. */
const NEED_KINDS = ["text_alert", "task", "reminder", "waiting"] as const;

export type NeedKind = (typeof NEED_KINDS)[number];

export interface Need {
  kind: NeedKind;
  /** The conversation, or the task for a task. */
  id: string;
  /** When the customer last said something. Only read for "waiting". */
  at?: string | null;
  /** A teammate's task on the conversation is late. Only read for "waiting". */
  late?: boolean;
}

/** What fits on a phone with the rest of the page still in view. */
export const NEEDS_SHOWN = 5;

/**
 * Every need in order, each thing once: a conversation that is there for two
 * reasons keeps the first. Customers waiting run newest first, because an old
 * "thanks!" nobody answered must not hide this morning's new lead.
 */
export function needsInOrder<T extends Need>(needs: readonly T[]): T[] {
  const seen = new Set<string>();
  return NEED_KINDS.flatMap((kind) => {
    const ofKind = needs.filter((need) => need.kind === kind);
    return kind === "waiting" ? ofKind.toSorted(byWait) : ofKind;
  }).filter(({ kind, id }) => {
    const key = kind === "task" ? `task ${id}` : id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function byWait(a: Need, b: Need): number {
  if (a.late !== b.late) return a.late ? -1 : 1;
  return Date.parse(b.at ?? "") - Date.parse(a.at ?? "") || 0;
}

/**
 * The few to show before anybody asks for the rest. Every kind there is keeps a
 * place, so a day full of visits never hides a customer who is waiting.
 */
export function firstNeeds<T extends Need>(inOrder: readonly T[], limit = NEEDS_SHOWN): T[] {
  if (inOrder.length <= limit) return [...inOrder];
  const kept = new Set(
    NEED_KINDS.map((kind) => inOrder.find((need) => need.kind === kind)).filter((need) => need !== undefined),
  );
  for (const need of inOrder) {
    if (kept.size >= limit) break;
    kept.add(need);
  }
  return inOrder.filter((need) => kept.has(need));
}
