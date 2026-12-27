"use client";

import { Bell, CalendarCheck, CalendarClock, Check, Link2, SquareArrowOutUpRight, Trash2, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { sendEach } from "@/lib/api/send-each";
import { useDeleteTask, useUpdateTask } from "@/lib/api/tasks";
import type { Task, TaskRelation } from "@/lib/api/types";
import { useActiveMembers } from "@/lib/api/team";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import type { RecordAction } from "@/lib/record-actions/types";

import { useTaskClock } from "./task-clock";
import type { TaskClock } from "./task-clock";
import { taskAssigneeIds, toggleAssignee } from "./task-assignees";
import { taskActionAllowed, taskThreadId } from "./task-format";
import { showBookingCorrection } from "./task-correction-toast";
import { dueOnDay, dueRequest, quickDueDays, taskDue } from "./task-due";
import type { TaskDue } from "./task-due";
import { TASK_RELATIONS } from "./task-links-section";
import { hasVisitAhead } from "./task-when";
import { TASK_DRAWER_PARAM, useTaskDrawer } from "./use-task-drawer";
import { useTaskReschedule, useTickTask } from "./use-task-mutations";

/**
 * #712: the task's ONE action list, in the detail panel's ⋯ menu and in the
 * right-click or long-press menu on a list row.
 *
 * `hasAccess` is the viewer's access to the conversation the task came from
 * (#107): completion is derived from the source message, so without access the
 * server refuses it, and offering it would be a dead item. Delete follows its
 * own gate (`records.delete`).
 */
export interface TaskActionsInput {
  t: Translate;
  task: Pick<Task, "done" | "due_on" | "due_at" | "allowed_actions">;
  hasAccess: boolean;
  canDelete: boolean;
  deleting: boolean;
  /** Absent where the task is already open (the detail panel). */
  openHref?: string;
  /** Whether a shareable link can be built here. */
  canCopyLink: boolean;
  clock: TaskClock;
  /** Who can be on it. Read with `run.toggleAssignee`. */
  people?: readonly { id: string; name: string; isOn: boolean }[];
  run: {
    open: () => void;
    copyLink: () => void | Promise<void>;
    /** Absent where its circle is beside the menu. */
    toggleDone?: () => void;
    /** Puts somebody on the task, or takes them off. Absent where the names can be pressed. */
    toggleAssignee?: (userId: string) => void;
    /** Absent where the date itself can be pressed, or a visit is the date. */
    setDue?: (due: TaskDue | null) => void;
    requestDelete: () => void;
  };
  /** Whether the customer said they'll be there. Offered on the open task only. */
  confirmed?: Toggle;
  /** Whether the viewer hears about changes. Offered on the open task only. */
  following?: Toggle;
  /** Starts a link to another task. Offered on the open task only. */
  onLink?: (relation: TaskRelation) => void;
  /** Absent where there is no customer, or the text or call it came from decides who it is. */
  onRemoveCustomer?: () => void;
}

interface Toggle {
  on: boolean;
  disabled: boolean;
  toggle: () => void;
}

export function buildTaskActions(input: TaskActionsInput): RecordAction[] {
  const { t, run } = input;
  const due = taskDue(input.task, input.clock);
  return [
    {
      id: "open",
      label: t("recordMenu.open"),
      icon: SquareArrowOutUpRight,
      group: "primary",
      allowed: input.openHref !== undefined,
      onSelect: run.open,
    },
    {
      id: "copy-link",
      label: t("recordMenu.copyLink"),
      icon: Link2,
      group: "primary",
      allowed: input.canCopyLink,
      onSelect: run.copyLink,
    },
    {
      // Mirrors the check-circle: the same derived-done write and the same
      // access requirement. A state, so a toggle named for the state.
      id: "done",
      label: t("tasks.markDoneAction"),
      icon: Check,
      group: "state",
      allowed:
        input.hasAccess &&
        run.toggleDone !== undefined &&
        taskActionAllowed(input.task, input.task.done ? "reopen" : "complete"),
      checked: input.task.done,
      onSelect: () => run.toggleDone?.(),
    },
    {
      id: "assign",
      label: t("tasks.assign"),
      icon: UserPlus,
      group: "state",
      allowed: input.hasAccess && run.toggleAssignee !== undefined && (input.people?.length ?? 0) > 1,
      inside: (input.people ?? []).map(({ id, name, isOn }) => ({
        id: `assign-${id}`,
        label: name,
        group: "state" as const,
        allowed: true,
        checked: isOn,
        onSelect: () => run.toggleAssignee?.(id),
      })),
    },
    {
      id: "due",
      label: t("tasks.dueDate"),
      icon: CalendarClock,
      group: "state",
      allowed: input.hasAccess && run.setDue !== undefined,
      submenu: [
        ...quickDueDays(input.clock).map(({ label, day }) => ({
          id: label,
          label: t(label),
          onSelect: () => run.setDue?.(dueOnDay(day, due?.time ?? null, input.clock)),
        })),
        ...(due
          ? [{ id: "none", label: t("tasks.removeDate"), onSelect: () => run.setDue?.(null) }]
          : []),
      ],
    },
    {
      id: "confirmed",
      label: t("tasks.customerConfirmed"),
      icon: CalendarCheck,
      group: "state",
      allowed: input.confirmed !== undefined,
      checked: input.confirmed?.on,
      disabled: input.confirmed?.disabled,
      onSelect: input.confirmed?.toggle,
    },
    {
      id: "link",
      label: t("tasks.linkTask"),
      icon: Link2,
      group: "state",
      allowed: input.onLink !== undefined,
      submenu: TASK_RELATIONS.map(({ id, labelKey }) => ({
        id,
        label: t(labelKey),
        onSelect: () => input.onLink?.(id),
      })),
    },
    {
      id: "remove-customer",
      label: t("tasks.removeCustomer"),
      icon: UserMinus,
      group: "state",
      allowed: input.onRemoveCustomer !== undefined,
      onSelect: input.onRemoveCustomer,
    },
    {
      id: "following",
      label: t("tasks.tellMeOfChanges"),
      icon: Bell,
      group: "alerts",
      allowed: input.following !== undefined,
      checked: input.following?.on,
      disabled: input.following?.disabled,
      onSelect: input.following?.toggle,
    },
    {
      // #89: a real, destructive Delete (records.delete only).
      id: "delete",
      label: t("tasks.deleteTask"),
      icon: Trash2,
      group: "danger",
      allowed: input.canDelete && taskActionAllowed(input.task, "trash"),
      destructive: true,
      disabled: input.deleting,
      onSelect: run.requestDelete,
    },
  ];
}

/** The link a task opens at: the task list with the drawer on that task. */
export function taskLink(taskId: string): string {
  return `/tasks?${TASK_DRAWER_PARAM}=${encodeURIComponent(taskId)}`;
}

/**
 * Wires a task row's action list to the API.
 * Delete asks first with a plain confirmation, since a row does not carry the
 * notes and files the detail panel weighs before it asks; a repeating task
 * deletes only the occurrence you pointed at.
 *
 * Render `dialogs` outside any menu: a dialog mounted inside menu content
 * unmounts the moment the menu closes.
 */
export function useTaskRowActions(task: Task) {
  const t = useT();
  const { hrefForTask, openTask } = useTaskDrawer();
  const canDelete = useCanDeleteRecords();
  const { tick } = useTickTask();
  const reschedule = useTaskReschedule();
  const del = useDeleteTask(taskThreadId(task));
  const update = useUpdateTask();
  const members = useActiveMembers();
  const onTask = taskAssigneeIds(task);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const href = hrefForTask(task.id);
  const clock = useTaskClock();

  const actions = buildTaskActions({
    t,
    task,
    // Only the detail carries the viewer's level; a list row is treated as
    // reachable and the server still refuses what it must.
    hasAccess: !("viewer_level" in task && task.viewer_level === "none"),
    canDelete,
    deleting: del.isPending,
    openHref: href,
    canCopyLink: true,
    clock,
    people: members.map((member) => ({
      id: member.user_id,
      name: member.display_name.trim() || t("tasks.teammate"),
      isOn: onTask.includes(member.user_id),
    })),
    run: {
      open: () => openTask(task.id),
      copyLink: async () => {
        try {
          await navigator.clipboard.writeText(
            `${window.location.origin}${taskLink(task.id)}`,
          );
          toast.success(t("recordMenu.linkCopied"));
        } catch {
          toast.error(t("thread.copyFailed"));
        }
      },
      toggleDone: () => tick(task),
      toggleAssignee: (userId) =>
        sendEach(
          update,
          { taskId: task.id, assignee_ids: toggleAssignee(onTask, userId) },
          { onError: () => toast.error(t("tasks.reassignFailed")) },
        ),
      setDue: hasVisitAhead(task, clock)
        ? undefined
        : (due) =>
            reschedule.mutate({
              taskId: task.id,
              conversationId: taskThreadId(task),
              ...dueRequest(due, clock),
            }),
      requestDelete: () => setConfirmDelete(true),
    },
  });

  const dialogs = confirmDelete ? (
    <ConfirmDialog
      open
      onOpenChange={setConfirmDelete}
      title={t("tasks.deleteConfirmTitle")}
      description={t("recordMenu.taskDeleteBody")}
      confirmLabel={t("tasks.deleteTask")}
      pending={del.isPending}
      onConfirm={() =>
        del.mutate(
          { taskId: task.id },
          {
            onSuccess: (result) => {
              setConfirmDelete(false);
              if (result?.correction) showBookingCorrection(result.correction);
              else toast.success(t("tasks.deleted"));
            },
            onError: () => {
              setConfirmDelete(false);
              toast.error(t("tasks.deleteFailed"));
            },
          },
        )
      }
    />
  ) : null;

  return { actions, dialogs };
}
