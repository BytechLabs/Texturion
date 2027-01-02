import { needsInOrder } from "@loonext/shared";

import { dayInZone } from "@/components/tasks/day-keys";
import type { TaskClock } from "@/components/tasks/task-clock";
import { taskWhen } from "@/components/tasks/task-when";
import type {
  ForYou,
  ForYouCovering,
  ForYouDispute,
  ForYouFollowUp,
  ForYouTask,
  ForYouTextAlert,
  ForYouTriageConversation,
  ForYouWaiting,
} from "@/lib/api/types";

/** One row of the list at the top of For you. */
export type NeedRow =
  | { kind: "text_alert"; id: string; item: ForYouTextAlert | ForYouDispute }
  | { kind: "visit" | "task"; id: string; at?: string | null; item: ForYouTask }
  | { kind: "reminder"; id: string; item: ForYouFollowUp }
  | {
      kind: "lead" | "waiting";
      id: string;
      at: string;
      item: ForYouWaiting | ForYouTriageConversation | ForYouCovering;
      /** Nobody has this customer yet, and there is a crew to take them. */
      isUntaken: boolean;
    };

/** Late, today, or to sort out. A visit only a teammate is going to is theirs. */
export function isForToday(task: ForYouTask, clock: TaskClock): boolean {
  if (task.calendar_hold) return true;
  if (task.teammate_visit) return false;
  const when = taskWhen(task, clock);
  return when !== null && when.day <= dayInZone(clock.now, clock.timeZone);
}

/** Booked for today, so somebody is expected. */
function isVisitToday(task: ForYouTask, clock: TaskClock): boolean {
  const when = task.calendar_hold || task.teammate_visit ? null : taskWhen(task, clock);
  return when !== null && when.booked && when.day === dayInZone(clock.now, clock.timeZone);
}

function notTold({ not_told = [] }: ForYou): ForYouTextAlert[] {
  return not_told.map(({ conversation_id, recipient, phone_e164, opted_out }) =>
    ({ conversation_id, kind: opted_out ? "not_told_opted_out" : "not_told", contact: { name: recipient, phone_e164: phone_e164 ?? "" } }));
}

function waiting(item: ForYouWaiting | ForYouTriageConversation | ForYouCovering, isUntaken: boolean): NeedRow {
  return {
    kind: item.status === "new" ? "lead" : "waiting",
    id: item.conversation_id,
    at: item.missed_call?.at ?? item.last_message_at,
    item,
    isUntaken,
  };
}

/** D262: everything that needs this member today, in the order to deal with it. */
export function needsYou(data: ForYou, clock: TaskClock): NeedRow[] {
  return needsInOrder<NeedRow>([
    // First, because it has a day after which the money is gone.
    ...[...data.disputes ?? [], ...data.text_alerts ?? [], ...notTold(data)].map((item) => ({ kind: "text_alert" as const, id: item.conversation_id, item })),
    ...data.my_tasks
      .filter((task) => isForToday(task, clock))
      .map((item) => ({
        kind: isVisitToday(item, clock) ? "visit" as const : "task" as const,
        id: item.task_id,
        at: item.scheduled_at,
        item,
      })),
    ...(data.follow_ups ?? []).map((item) => ({ kind: "reminder" as const, id: item.conversation_id, item })),
    // Theirs, and the ones nobody has yet, where anybody's answer will do.
    ...data.waiting_on_you.map((item) => waiting(item, false)),
    ...(data.covering ?? []).map((item) => waiting(item, false)),
    ...(data.triage?.conversations ?? []).map((item) => waiting(item, data.has_teammates ?? false)),
  ]);
}

/**
 * How many things that is. The rows are a page of at most twenty of each kind
 * (#306), so the number comes from the server's totals, less the tasks that
 * can wait.
 */
export function needsYouCount(data: ForYou, clock: TaskClock): number {
  const { totals } = data;
  if (!totals) return needsYou(data, clock).length;
  const today = data.my_tasks.filter((task) => isForToday(task, clock)).length;
  // The totals don't know about these. One whose customer is there for something else is one thing.
  const counted = new Set([...data.text_alerts ?? [], ...data.follow_ups ?? [], ...data.waiting_on_you, ...data.triage?.conversations ?? []]
    .map(({ conversation_id }) => conversation_id));
  const uncounted = new Set([...data.disputes ?? [], ...notTold(data)].flatMap(({ conversation_id: id }) => (counted.has(id) ? [] : [id]))).size;
  const covered = (totals.covering ?? 0) - (data.covering ?? []).filter(({ conversation_id: id }) => counted.has(id)).length;
  return Math.max(0, totals.distinct_work - totals.my_tasks - totals.triage_tasks + today) + uncounted + Math.max(0, covered);
}

/** Customers waiting that the server counted and did not send. */
export function waitingNotSent(data: ForYou): number {
  const { totals, triage, waiting_on_you: mine } = data;
  if (!totals) return 0;
  return (
    Math.max(0, totals.waiting_on_you - mine.length) +
    Math.max(0, (totals.covering ?? 0) - (data.covering?.length ?? 0)) +
    Math.max(0, totals.triage_conversations - (triage?.conversations.length ?? 0))
  );
}
