"use client";

import { taskNumberLabel } from "@loonext/shared";
import { Check, ChevronRight, CirclePause, Unlink } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { RecordContextMenu, RecordHoverMenu } from "@/components/ui/record-menu";
import { useT } from '@/i18n/provider';
import type { MessageKey, Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { sendEach } from "@/lib/api/send-each";
import { useAddTaskLink, useRemoveTaskLink, useTaskLinks } from "@/lib/api/task-links";
import type { TaskLink, TaskRelation } from "@/lib/api/types";
import type { RecordAction } from "@/lib/record-actions/types";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

import { FieldLink, FieldRow } from "./field-row";
import { ReferencePicker } from "./reference-picker";

export const TASK_RELATIONS: { id: TaskRelation; labelKey: MessageKey }[] = [
  { id: "blocked_by", labelKey: "tasks.relBlockedBy" },
  { id: "blocks", labelKey: "tasks.relBlocks" },
  { id: "parent", labelKey: "tasks.relParent" },
  { id: "sub_task", labelKey: "tasks.relSubTask" },
];

const explain = (cause: unknown, t: Translate) =>
  toast.error(cause instanceof ApiError ? cause.message : t("tasks.linkFailed"));

/** The tasks this one waits on. One that is done holds nothing up, and is back if somebody opens it again. */
export const blockersOf = (rows: readonly TaskLink[]): TaskLink[] =>
  rows.filter((row) => row.relation === "blocked_by" && !row.done);

/** #690: what can't start until another task is done, said right under its name. */
export function TaskBlockers({ taskId }: { taskId: string }) {
  const t = useT();
  const { rows, actionsFor } = useLinkRows(taskId);
  return blockersOf(rows).map((row) => (
    <RecordContextMenu key={row.task_id} actions={actionsFor(row)}>
      <div className="group/message">
        <FieldRow
          icon={CirclePause}
          iconClass="text-app-ink"
          action={<LinkHoverMenu row={row} actions={actionsFor(row)} />}
        >
          <FieldLink href={`/tasks?task=${row.task_id}`}>
            <span className="shrink-0 font-semibold">{t("tasks.relBlockedBy")}</span>
            <span className="min-w-0 flex-1 truncate">{row.title}</span>
            <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
          </FieldLink>
        </FieldRow>
      </div>
    </RecordContextMenu>
  ));
}

/** #690: what waits on this task, and the task it belongs to. Nothing until there is a link. */
export function TaskLinksSection({ taskId }: { taskId: string }) {
  const t = useT();
  const { rows, actionsFor } = useLinkRows(taskId);
  const others = TASK_RELATIONS.filter(({ id }) => id !== "blocked_by" && rows.some((row) => row.relation === id));
  if (others.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={t("tasks.linksAria")}>
      {others.map(({ id, labelKey }) => {
        const group = rows.filter((row) => row.relation === id);
        return (
          <div key={id}>
            <h3 className="text-sm font-semibold text-app-ink">{t(labelKey)}</h3>
            <ul className="mt-0.5 space-y-0.5">
              {group.map((row) => (
                <LinkRow key={row.task_id} row={row} actions={actionsFor(row)} />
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
        sendEach(add, { relation, otherTaskId: picked.id }, { onError: (cause) => explain(cause, t) });
      }}
    >
      <span aria-hidden className="pointer-events-none block h-0" />
    </ReferencePicker>
  );
}

/** A task's links, and how each is taken off: by holding it, or a right click. */
function useLinkRows(taskId: string) {
  const t = useT();
  const rows = useTaskLinks(taskId).data?.data ?? [];
  const remove = useRemoveTaskLink(taskId);
  const canWrite = useCanWrite();
  const actionsFor = (row: TaskLink): RecordAction[] => [{
    id: "remove",
    label: t("tasks.linkRemove"),
    icon: Unlink,
    group: "danger",
    destructive: true,
    allowed: canWrite,
    onSelect: () => sendEach(
      remove,
      { relation: row.relation, otherTaskId: row.task_id },
      { onError: (cause) => explain(cause, t) },
    ),
  }];
  return { rows, actionsFor };
}

function LinkHoverMenu({ row, actions }: { row: TaskLink; actions: RecordAction[] }) {
  const t = useT();
  return (
    <RecordHoverMenu
      actions={actions}
      label={t("tasks.linkActionsAria", { task: `${taskNumberLabel(row.number)} ${row.title}` })}
    />
  );
}

/** Pressing it opens the task. */
function LinkRow({ row, actions }: { row: TaskLink; actions: RecordAction[] }) {
  const t = useT();
  return (
    <RecordContextMenu actions={actions}>
      <li className="group/message flex items-center gap-2 rounded-app-ctrl px-1 py-0.5 hover:bg-app-inset">
        <Link
          href={`/tasks?task=${row.task_id}`}
          className="flex min-w-0 flex-1 items-center gap-2 py-1 text-[14px] text-app-ink"
        >
          <span className={cn("truncate", row.done && "text-app-muted line-through")}>
            {row.title}
          </span>
          {row.done && (
            <>
              <Check className="size-3.5 shrink-0 text-app-muted" strokeWidth={2} aria-hidden />
              <span className="sr-only">{t("tasks.statusDone")}</span>
            </>
          )}
          <ChevronRight className="ml-auto size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
        </Link>
        <LinkHoverMenu row={row} actions={actions} />
      </li>
    </RecordContextMenu>
  );
}
