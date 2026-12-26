import { needsInOrder } from "@loonext/shared";

import { dayKey } from "@/components/tasks/day-keys";
import { taskWhen } from "@/components/tasks/task-when";
import type {
  ForYou,
  ForYouFollowUp,
  ForYouTask,
  ForYouTextAlert,
  ForYouTriageConversation,
  ForYouWaiting,
} from "@/lib/api/types";

/** One row of the list at the top of For you. */
export type NeedRow =
  | { kind: "text_alert"; id: string; item: ForYouTextAlert }
  | { kind: "task"; id: string; item: ForYouTask }
  | { kind: "reminder"; id: string; item: ForYouFollowUp }
  | { kind: "waiting"; id: string; at: string; late: boolean; item: ForYouWaiting | ForYouTriageConversation };

/** Late, today, or to sort out. A visit only a teammate is going to is theirs. */
export function isForToday(task: ForYouTask, now: Date): boolean {
  if (task.calendar_hold) return true;
  if (task.teammate_visit) return false;
  const when = taskWhen(task, now);
  return when !== null && when.day <= dayKey(now);
}

/** D247: everything that needs this member today, in the order to deal with it. */
export function needsYou(data: ForYou, now: Date): NeedRow[] {
  const waiting = (item: ForYouWaiting | ForYouTriageConversation, late: boolean) =>
    ({ kind: "waiting", id: item.conversation_id, at: item.last_message_at, late, item }) as const;
  return needsInOrder<NeedRow>([
    ...(data.text_alerts ?? []).map((item) => ({ kind: "text_alert" as const, id: item.conversation_id, item })),
    ...data.my_tasks
      .filter((task) => isForToday(task, now))
      .map((item) => ({ kind: "task" as const, id: item.task_id, item })),
    ...(data.follow_ups ?? []).map((item) => ({ kind: "reminder" as const, id: item.conversation_id, item })),
    ...data.waiting_on_you.map((item) => waiting(item, item.has_overdue_task)),
    // Nobody has these yet, so anybody's answer will do.
    ...(data.triage?.conversations ?? []).map((item) => waiting(item, false)),
  ]);
}

/**
 * How many things that is. The rows are a page of at most twenty of each kind
 * (#306), so the number comes from the server's totals, less the tasks that
 * can wait.
 */
export function needsYouCount(data: ForYou, now: Date): number {
  const { totals } = data;
  if (!totals) return needsYou(data, now).length;
  const today = data.my_tasks.filter((task) => isForToday(task, now)).length;
  return Math.max(0, totals.distinct_work - totals.my_tasks - totals.triage_tasks + today);
}

/** Customers waiting that the server counted and did not send. */
export function waitingNotSent(data: ForYou): number {
  const { totals, triage, waiting_on_you: mine } = data;
  if (!totals) return 0;
  return (
    Math.max(0, totals.waiting_on_you - mine.length) +
    Math.max(0, totals.triage_conversations - (triage?.conversations.length ?? 0))
  );
}
