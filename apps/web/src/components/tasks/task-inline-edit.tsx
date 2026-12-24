"use client";

import { CalendarPlus } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useT } from "@/i18n/provider";
import { useUpdateTask } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { AssigneeField } from "./assignee-field";
import { taskAssigneeIds } from "./task-assignees";
import { isOverdue, taskThreadId } from "./task-format";
import { formatWhen, taskWhen } from "./task-when";

const WHEN_CLASS =
  "tap-target inline-flex min-h-6 items-center whitespace-nowrap rounded-app-ctrl px-1.5 text-[13px] tabular-nums text-app-muted transition-colors hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Shown on the row under the pointer. A touch screen has the date inside the task. */
const REVEAL_CLASS =
  "opacity-0 focus-visible:opacity-100 data-[state=open]:opacity-100 group-hover/task:opacity-100 [@media(hover:none)]:hidden";

export function InlineAssignee({ task }: { task: Task }) {
  const t = useT();
  const update = useUpdateTask(taskThreadId(task));
  return (
    <AssigneeField
      compact
      ariaLabel={t("tasks.assignee")}
      value={taskAssigneeIds(task)}
      onCommit={(ids) =>
        update.mutate(
          { taskId: task.id, assignee_ids: ids },
          { onError: () => toast.error(t("tasks.reassignFailed")) },
        )
      }
    />
  );
}

interface WhenProps {
  task: Task;
  now?: Date;
  /** The list says "Today" or "Tomorrow" above this row. */
  underHeading?: boolean;
}

/** When the task happens, and the way to change it: a booking opens its day in Planner. */
export function InlineWhen({ task, now: listedAt, underHeading }: WhenProps) {
  const t = useT();
  const now = listedAt ?? new Date();
  const when = taskWhen(task, now);
  if (!when?.booked) return <InlineDue task={task} now={now} underHeading={underHeading} />;
  return (
    <Link href={`/tasks/planner?day=${when.day}`} className={WHEN_CLASS} aria-label={t("tasks.openInPlanner", { when: formatWhen(when, now, t) })}>
      {formatWhen(when, now, t, { underHeading })}
    </Link>
  );
}

/**
 * A datetime-local fires on every segment, so the typed value is held and sent
 * once, when the field is left or the popover closes.
 */
function InlineDue({ task, now, underHeading }: WhenProps & { now: Date }) {
  const t = useT();
  const update = useUpdateTask(taskThreadId(task));
  const [open, setOpen] = useState(false);
  const draft = useRef<string | null>(null);
  const overdue = isOverdue(task, now);
  const due = taskWhen({ ...task, scheduled_at: null }, now);
  const shown = due && formatWhen(due, now, t, { underHeading });

  const commit = () => {
    const value = draft.current;
    draft.current = null;
    // A datetime-local reads "" while ANY segment is blank, so a half-retyped
    // hour is not "remove the due date". Removing one is the explicit control.
    if (value === null || value === "" || value === (task.due_on ?? toLocalInput(task.due_at))) return;
    update.mutate(
      { taskId: task.id, ...(task.due_on ? { due_on: value } : { due_at: new Date(value).toISOString() }) },
      { onError: () => toast.error(t("tasks.dueChangeFailed")) },
    );
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) commit();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={due
            ? `${t("tasks.dueWhen", { when: shown || formatWhen(due, now, t) })}, ${t(overdue ? "tasks.changeDueOverdueAria" : "tasks.changeDueAria")}`
            : t("tasks.setDue")}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            WHEN_CLASS,
            overdue && "text-warning hover:text-warning",
            !shown && REVEAL_CLASS,
          )}
        >
          {shown ? t("tasks.dueWhen", { when: shown }) : <CalendarPlus className="size-4" strokeWidth={1.75} aria-hidden />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-2">
          <input
            type={task.due_on ? "date" : "datetime-local"}
            aria-label={t("tasks.dueDateTimeAria")}
            defaultValue={task.due_on ?? toLocalInput(task.due_at)}
            onChange={(e) => {
              draft.current = e.target.value;
            }}
            onBlur={commit}
            className="rounded-app-ctrl border border-app-line bg-app-paper px-2 py-1.5 text-[13px] text-app-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {(task.due_at !== null || task.due_on) && (
            <button
              type="button"
              // Keeps focus in the field, so its blur cannot send the typed date first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                draft.current = null;
                update.mutate(
                  { taskId: task.id, due_at: null },
                  { onError: () => toast.error(t("tasks.dueClearFailed")) },
                );
                setOpen(false);
              }}
              className="tap-target self-start rounded-app-ctrl px-1 py-0.5 text-[12px] font-medium text-app-muted hover:text-app-ink"
            >
              {t("tasks.clearDueDate")}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** ISO instant → the local wall-clock string a datetime-local input wants. */
function toLocalInput(iso: string | null): string {
  if (iso === null) return "";
  const d = new Date(iso);
  // An unparseable due_at makes `local` an Invalid Date whose toISOString()
  // throws RangeError — guard to a blank input instead (matches isoToLocalInput).
  if (Number.isNaN(d.getTime())) return "";
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
