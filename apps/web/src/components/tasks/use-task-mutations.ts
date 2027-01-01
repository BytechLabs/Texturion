"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";

import { doneMutationPatch } from "@/lib/api/cache";
import { apiFetch } from "@/lib/api/client";
import { keys } from "@/lib/api/keys";
import { scheduledKeys } from "@/lib/api/scheduled-messages";
import { useCompanyId } from "@/lib/company/provider";
import type { Me, Message, Page, Task, TaskDetail } from "@/lib/api/types";
import { showBookingCorrection } from "./task-correction-toast";
import { taskThreadId } from "./task-format";

/**
 * The /tasks page's done toggle. Unlike the checklist's `useToggleTaskDone`
 * (which is scoped to one conversation), every row on the /tasks page belongs
 * to a DIFFERENT conversation, so this hook takes the task's `message_id` +
 * `conversation_id` per call. It is still the SAME done write path as every
 * other view (D17 as amended by D64): `PATCH /v1/messages/:id {done}` on the
 * source message, or `PATCH /v1/tasks/:id {done}` for a task promoted from a
 * call, which has no message and owns its own done state.
 *
 * Optimistic over every cached /tasks list so a ticked task flips at the
 * click; the thread + checklist caches for the affected conversation are
 * invalidated so an open thread and the checklist reconcile via the real
 * `message.status` broadcast + refetch.
 */
export function useTaskDone() {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: {
      taskId: string;
      messageId: string | null;
      conversationId: string;
      done: boolean;
    }) =>
      apiFetch<Message | Task>(
        input.messageId === null
          ? `/v1/tasks/${input.taskId}`
          : `/v1/messages/${input.messageId}`,
        {
          method: "PATCH",
          companyId,
          body: { done: input.done },
        },
      ),
    onMutate: async (input) => {
      const detailKey = keys.tasks.detail(companyId, input.taskId);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: keys.tasks.lists(companyId) }),
        queryClient.cancelQueries({ queryKey: detailKey }),
      ]);

      const doneNow = doneMutationPatch(input.done, queryClient.getQueryData<Me>(keys.me)?.user_id ?? null);
      const snapshots: [readonly unknown[], unknown][] = [];
      const patchRow = (task: Task): Task =>
        task.id === input.taskId
          ? {
              ...task,
              done: input.done,
              ...doneNow,
              status: input.done ? "done" : "open",
              // #722: the move flips which of complete and reopen is offered.
              ...(task.allowed_actions && {
                allowed_actions: task.allowed_actions.map((action) =>
                  action === "complete" && input.done
                    ? "reopen"
                    : (action === "reopen" && !input.done
                      ? "complete"
                      : action),
                ),
              }),
            }
          : task;

      for (const query of queryClient.getQueryCache().findAll({
        queryKey: keys.tasks.lists(companyId),
      })) {
        const data = query.state.data as
          | { pages: Page<Task>[]; pageParams: unknown[] }
          | undefined;
        if (!data) continue;
        snapshots.push([query.queryKey, data]);
        queryClient.setQueryData(query.queryKey, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            data: page.data.map(patchRow),
          })),
        });
      }

      // #81: also flip the open task-detail drawer, whose check-circle + title
      // strikethrough read keys.tasks.detail — the lists patch alone left the
      // drawer's circle looking unchanged.
      const detail = queryClient.getQueryData<Task>(detailKey);
      if (detail && detail.id === input.taskId) {
        snapshots.push([detailKey, detail]);
        queryClient.setQueryData(detailKey, patchRow(detail));
      }
      return { snapshots };
    },
    onError: (error, _input, context) => {
      for (const [key, data] of context?.snapshots ?? []) {
        queryClient.setQueryData(key, data);
      }
      // Completion is derived from the source message, so it needs access to
      // the conversation the task came from. A member denied that number is
      // refused every time, and "Try again" invited them to retry something
      // that can never work. Tasks are deliberately visible to everyone, so
      // this is a real state to be in, not an error.
      const denied = error instanceof ApiError && error.code === "not_found";
      toast.error(
        denied
          ? t("tasks.doneNeedsAccessToast")
          : t("tasks.moveFailed"),
      );
    },
    onSettled: (_data, _error, input) => {
      // The lists re-read the derived done; the affected thread + checklist +
      // its audit timeline pick up the real message write.
      void queryClient.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
      void queryClient.invalidateQueries({ queryKey: keys.tasks.plannerWeeks(companyId) });
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.checklists(companyId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.thread(companyId, input.conversationId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, input.conversationId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.events(companyId, input.conversationId),
      });
    },
  });
}

/** Ticks a task off, or back on. A finished task leaves its list, so ticking one off offers Undo. */
export function useTickTask() {
  const t = useT();
  const { mutate, isPending } = useTaskDone();
  const set = (task: Task, done: boolean) => mutate(
    { taskId: task.id, messageId: task.message_id, conversationId: taskThreadId(task), done },
    {
      onSuccess: () => {
        if (!done) return;
        undoableToast({
          message: t("tasks.markedDone"),
          undoLabel: t("thread.undo"),
          onUndo: () => set(task, false),
        });
      },
    },
  );
  return { tick: (task: Task) => set(task, !task.done), isPending };
}

/** Moves a task's due date from its menu, in every cached list at once. */
export function useTaskReschedule() {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, conversationId, ...date }: { taskId: string; conversationId: string }
      & ({ due_at: string | null } | { due_on: string })) => {
      void conversationId;
      return apiFetch<Task>(`/v1/tasks/${taskId}`, {
        method: "PATCH",
        companyId,
        body: date,
      });
    },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: keys.tasks.lists(companyId) });
      const snapshots: [readonly unknown[], unknown][] = [];
      const date = "due_on" in input
        ? { due_on: input.due_on, due_at: null } : { due_on: null, due_at: input.due_at };
      const patchRow = (task: Task): Task => task.id === input.taskId ? { ...task, ...date } : task;

      for (const query of queryClient.getQueryCache().findAll({
        queryKey: keys.tasks.lists(companyId),
      })) {
        const data = query.state.data as
          | { pages: Page<Task>[]; pageParams: unknown[] }
          | undefined;
        if (!data) continue;
        snapshots.push([query.queryKey, data]);
        queryClient.setQueryData(query.queryKey, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            data: page.data.map(patchRow),
          })),
        });
      }
      return { snapshots };
    },
    onError: (_error, _input, context) => {
      for (const [key, data] of context?.snapshots ?? []) {
        queryClient.setQueryData(key, data);
      }
      toast.error(t("tasks.rescheduleFailed"));
    },
    onSuccess: (task) => showBookingCorrection(task.correction),
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
      void queryClient.invalidateQueries({ queryKey: keys.tasks.plannerWeeks(companyId) });
      void queryClient.invalidateQueries({ queryKey: keys.tasks.detail(companyId, input.taskId) });
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.checklists(companyId),
      });
    },
  });
}

/**
 * #237 — stop (or restart) this job's reminders.
 *
 * `PUT /v1/tasks/:id/reminders`, its own route rather than a field on the
 * metadata patch: the patch describes the JOB, and this decides whether we text
 * somebody about it. The server clears the queued reminders before answering,
 * so there is no optimistic update here — the point of waiting is that the
 * strip and the workspace list are right by the time this resolves.
 */
export function useSetTaskReminders() {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: {
      taskId: string;
      conversationId: string;
      off: boolean;
    }) =>
      apiFetch<Task>(`/v1/tasks/${input.taskId}/reminders`, {
        method: "PUT",
        companyId,
        body: { off: input.off },
      }),
    onSuccess: (_task, input) => {
      toast.success(
        input.off
          ? t("tasks.remindersOffToast")
          : t("tasks.remindersOnToast"),
      );
      void queryClient.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.checklists(companyId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.tasks.detail(companyId, input.taskId),
      });
      // The thread strip shows what is queued, and switching this just changed
      // it. Without this the crew sees a reminder they have cancelled.
      void queryClient.invalidateQueries({
        queryKey: scheduledKeys.all(companyId),
      });
    },
    onError: () => {
      toast.error(t("tasks.remindersChangeFailed"));
    },
  });
}

/**
 * #689 D: follow or unfollow a task.
 *
 * `POST` / `DELETE /v1/tasks/:id/subscription`. Optimistic on the detail the
 * bell reads, rolled back on failure: the control is a toggle, and a toggle that
 * waits for the network to move feels broken. An unfollow is sticky on the
 * server, so what the bell shows after the refetch is the truth.
 */
export function useTaskFollow(taskId: string) {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const detailKey = keys.tasks.detail(companyId, taskId);

  return useMutation({
    mutationFn: (follow: boolean) =>
      apiFetch<{ subscribed: boolean }>(`/v1/tasks/${taskId}/subscription`, {
        method: follow ? "POST" : "DELETE",
        companyId,
      }),
    onMutate: async (follow) => {
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previous = queryClient.getQueryData<TaskDetail>(detailKey);
      if (previous) {
        queryClient.setQueryData(detailKey, { ...previous, subscribed: follow });
      }
      return { previous };
    },
    onSuccess: (_result, follow) => {
      toast.success(t(follow ? "tasks.followedToast" : "tasks.unfollowedToast"));
    },
    onError: (_error, _follow, context) => {
      if (context?.previous) {
        queryClient.setQueryData(detailKey, context.previous);
      }
      toast.error(t("tasks.followFailed"));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: detailKey });
    },
  });
}
