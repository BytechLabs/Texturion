import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";
import { useCanSeeCustomers, useCanWrite } from "@/lib/hooks/use-may";

import { apiFetch } from "./client";
import { keys } from "./keys";
import type {
  ForYou,
  ForYouFollowUp,
  ForYouTask,
  Message,
  SpamReviewItem,
  Task,
} from "./types";

/**
 * GET /v1/for-you — the D23 crew-member focus queue: one derived object with
 * the four urgency-sorted, bounded sections (waiting_on_you / my_tasks /
 * unread / triage). It is a working queue, not a paginated list, so a single
 * query (no cursor) is the whole surface.
 *
 * Realtime: the queue is derived over conversations + tasks + reads, so it
 * refetches on the same broadcasts that move those (message.created,
 * conversation.updated, task.changed) — the realtime provider invalidates
 * `keys.forYou` on those events. `staleTime` keeps a tab switch from refetching
 * needlessly while the broadcasts keep it live.
 */
export function useForYou(lineId?: string) {
  const companyId = useCompanyId();
  const enabled = useCanSeeCustomers();
  const workspaceKey = keys.forYou(companyId);
  return useQuery({
    queryKey: lineId ? [...workspaceKey, lineId] : workspaceKey,
    // Always mounted, so a superseding refetch aborts the running request.
    queryFn: ({ signal }) =>
      apiFetch<ForYou>("/v1/for-you", { companyId, signal, searchParams: { phone_number_id: lineId } }),
    enabled,
    staleTime: 30_000,
  });
}

/**
 * #342 — GET /v1/spam-review: spam marks that do not look like spam.
 *
 * Its own query rather than a section of /v1/for-you, because it answers a
 * different question and is empty on nearly every day. Five minutes stale:
 * marking and unmarking spam invalidate it, and nothing else changes it. Only for
 * somebody who may unmark one.
 */
export function useSpamReview() {
  const companyId = useCompanyId();
  const enabled = useCanWrite();
  return useQuery({
    enabled,
    queryKey: keys.spamReview(companyId),
    queryFn: () =>
      apiFetch<{ data: SpamReviewItem[] }>("/v1/spam-review", { companyId }),
    staleTime: 5 * 60_000,
  });
}

/**
 * Remove a task (by id) from every section of a cached ForYou object, and from
 * the totals the nav numerals and the header read, so they move at the click.
 * The undo does not invert this; the settle-time invalidation restores it.
 */
export function forYouWithoutTask(
  data: ForYou | undefined,
  taskId: string,
): ForYou | undefined {
  if (!data) return data;
  const inMine = data.my_tasks.some((t) => t.task_id === taskId);
  const inTriage = data.triage?.tasks.some((t) => t.task_id === taskId) ?? false;
  const next: ForYou = {
    ...data,
    my_tasks: data.my_tasks.filter((t) => t.task_id !== taskId),
    triage: data.triage
      ? {
          ...data.triage,
          tasks: data.triage.tasks.filter((t) => t.task_id !== taskId),
        }
      : data.triage,
  };
  if (data.totals && (inMine || inTriage)) {
    next.totals = {
      ...data.totals,
      my_tasks: Math.max(0, data.totals.my_tasks - (inMine ? 1 : 0)),
      triage_tasks: Math.max(0, data.totals.triage_tasks - (inTriage ? 1 : 0)),
      distinct_work: Math.max(0, data.totals.distinct_work - 1),
    };
  }
  return next;
}

/** #293: a due reminder ticked off, or put back as due as it was. The member's own, so nobody else's page changes. */
export function useFinishReminder() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const key = keys.forYou(companyId);

  return useMutation({
    mutationFn: ({ reminder: { conversation_id: id, due_at: until, note }, done }: { reminder: ForYouFollowUp; done: boolean }) =>
      apiFetch(`/v1/conversations/${id}/snooze`, {
        companyId,
        ...(done
          ? { method: "DELETE" }
          : { method: "POST", body: { until, kind: "follow_up", ...(note ? { note } : {}) } }),
      }),
    onMutate: async ({ reminder, done }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueriesData<ForYou>({ queryKey: key });
      if (done) {
        queryClient.setQueriesData<ForYou>({ queryKey: key }, (data) => forYouWithoutReminder(data, reminder.conversation_id));
      }
      return { previous };
    },
    onError: (_error, _input, context) => {
      for (const [queryKey, previous] of context?.previous ?? []) queryClient.setQueryData(queryKey, previous);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** The list without one reminder. A customer who waits as well is still on it, and still counted. */
export function forYouWithoutReminder(data: ForYou | undefined, conversationId: string): ForYou | undefined {
  if (!data?.follow_ups?.some((reminder) => reminder.conversation_id === conversationId)) return data;
  const waits = [...data.waiting_on_you, ...(data.triage?.conversations ?? [])].some(
    (row) => row.conversation_id === conversationId,
  );
  return {
    ...data,
    follow_ups: data.follow_ups.filter((reminder) => reminder.conversation_id !== conversationId),
    ...(data.totals && !waits && { totals: { ...data.totals, distinct_work: Math.max(0, data.totals.distinct_work - 1) } }),
  };
}

/**
 * Complete a /for-you task inline (D23 §2). Completion is DERIVED from the
 * source message's done state (TASKS.md T2/T4), so this is the SAME
 * `PATCH /v1/messages/:id {done}` path every other view uses — never a task
 * route. Optimistic: the task drops out of the focus queue at click (an open
 * task's `my_tasks`/triage membership is exactly "not done"); the 5s undo
 * re-adds it and the caller re-marks the message not-done.
 *
 * The mutation only owns the for-you cache patch + server write; the page wires
 * the undo toast (components/ui/optimistic-undo) so the whole gesture reads as
 * one calm action. On settle the queue is invalidated so the server's
 * re-derivation (which also reshuffles the linked conversation's urgency) wins.
 */
export function useCompleteForYouTask() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();

  return useMutation({
    // `done` is a param so the same hook drives complete (true) and the undo
    // (false) — both are message-done writes on the task's source message.
    mutationFn: (input: { task: Pick<ForYouTask, "task_id" | "message_id">; done: boolean }) =>
      apiFetch<Message | Task>(
        input.task.message_id === null
          ? `/v1/tasks/${input.task.task_id}`
          : `/v1/messages/${input.task.message_id}`,
        {
          method: "PATCH",
          companyId,
          body: { done: input.done },
        },
      ),
    onMutate: async (input) => {
      const key = keys.forYou(companyId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueriesData<ForYou>({ queryKey: key });
      // Completing removes the task from the open-task sections; the undo path
      // (done=false) relies on the settle-time invalidation to bring it back.
      if (input.done) {
        queryClient.setQueriesData<ForYou>({ queryKey: key }, (data) =>
          forYouWithoutTask(data, input.task.task_id),
        );
      }
      return { previous };
    },
    onError: (_error, _input, context) => {
      for (const [key, previous] of context?.previous ?? []) {
        queryClient.setQueryData(key, previous);
      }
    },
    onSettled: () => {
      // The completed/uncompleted task changes the queue AND the linked thread's
      // done audit; re-derive both from the server (message.status also broadcast
      // to other clients by the DB trigger).
      void queryClient.invalidateQueries({ queryKey: keys.forYou(companyId) });
      void queryClient.invalidateQueries({
        queryKey: keys.threads(companyId),
        refetchType: "active",
      });
    },
  });
}
