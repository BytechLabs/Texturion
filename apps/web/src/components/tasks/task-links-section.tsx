"use client";

import { taskNumberLabel } from "@loonext/shared";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { useT } from '@/i18n/provider';
import type { MessageKey, Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { useAddTaskLink, useRemoveTaskLink, useTaskLinks } from "@/lib/api/task-links";
import type { TaskLink, TaskRelation } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { ReferencePicker } from "./reference-picker";

export const TASK_RELATIONS: { id: TaskRelation; labelKey: MessageKey }[] = [
  { id: "blocked_by", labelKey: "tasks.relBlockedBy" },
  { id: "blocks", labelKey: "tasks.relBlocks" },
  { id: "parent", labelKey: "tasks.relParent" },
  { id: "sub_task", labelKey: "tasks.relSubTask" },
];

const explain = (cause: unknown, t: Translate) =>
  toast.error(cause instanceof ApiError ? cause.message : t("tasks.linkFailed"));

/** A task that is done holds nothing up. It is listed again if somebody opens it again. */
export const linksToShow = (rows: readonly TaskLink[]): TaskLink[] =>
  rows.filter((row) => row.relation !== "blocked_by" || !row.done);

/** #690: what this task waits on, what waits on it, and the task it belongs to. Nothing until there is a link. */
export function TaskLinksSection({ taskId }: { taskId: string }) {
  const t = useT();
  const rows = linksToShow(useTaskLinks(taskId).data?.data ?? []);
  const remove = useRemoveTaskLink(taskId);
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={t("tasks.linksAria")}>
      {TASK_RELATIONS.map(({ id, labelKey }) => {
        const group = rows.filter((row) => row.relation === id);
        if (group.length === 0) return null;
        return (
          <div key={id}>
            <h3 className="text-sm font-semibold text-app-ink">{t(labelKey)}</h3>
            <ul className="mt-0.5 space-y-0.5">
              {group.map((row) => (
                <LinkRow
                  key={row.task_id}
                  row={row}
                  onRemove={() => remove.mutate(
                    { relation: row.relation, otherTaskId: row.task_id },
                    { onError: (cause) => explain(cause, t) },
                  )}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** Finds the other task, once the ⋯ menu has said how the two are linked. */
export function TaskLinkPicker({
  taskId,
  relation,
  onClose,
}: {
  taskId: string;
  relation: TaskRelation | null;
  onClose: () => void;
}) {
  const t = useT();
  const add = useAddTaskLink(taskId);
  return (
    <ReferencePicker
      open={relation !== null}
      onOpenChange={(open) => !open && onClose()}
      tasksOnly
      onPick={(_text, picked) => {
        if (relation === null || picked.kind !== "task") return;
        add.mutate({ relation, otherTaskId: picked.id }, { onError: (cause) => explain(cause, t) });
      }}
    >
      <span aria-hidden className="pointer-events-none block h-0" />
    </ReferencePicker>
  );
}

function LinkRow({ row, onRemove }: { row: TaskLink; onRemove: () => void }) {
  const t = useT();
  return (
    <li className="flex items-center gap-2 rounded-app-ctrl px-1 py-0.5 hover:bg-app-inset">
      <Link
        href={`/tasks?task=${row.task_id}`}
        className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-app-ink"
      >
        <span className="shrink-0 tabular-nums text-xs text-app-muted">
          {taskNumberLabel(row.number)}
        </span>
        <span className={cn("truncate", row.done && "text-app-muted line-through")}>
          {row.title}
        </span>
        {row.done && (
          <>
            <Check className="size-3.5 shrink-0 text-app-muted" strokeWidth={2} aria-hidden />
            <span className="sr-only">{t("tasks.statusDone")}</span>
          </>
        )}
      </Link>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t("tasks.linkRemoveAria", {
          task: `${taskNumberLabel(row.number)} ${row.title}`,
        })}
        className="tap-target shrink-0 rounded-full p-0.5 text-app-muted-2 hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" strokeWidth={1.75} aria-hidden />
      </button>
    </li>
  );
}
