"use client";

import { CalendarPlus } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useUpdateTask } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { AssigneeField } from "./assignee-field";
import { DueField } from "./due-field";
import { taskAssigneeIds } from "./task-assignees";
import type { TaskClock } from "./task-clock";
import { dueRequest, dueWhen, taskDue } from "./task-due";
import { isOverdue } from "./task-format";
import { formatWhen, taskWhen } from "./task-when";

const WHEN_CLASS =
  "tap-target inline-flex min-h-6 items-center whitespace-nowrap rounded-app-ctrl px-1.5 text-[13px] tabular-nums text-app-muted transition-colors hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Shown on the row under the pointer. A touch screen has the date inside the task. */
const REVEAL_CLASS =
  "opacity-0 focus-visible:opacity-100 data-[state=open]:opacity-100 group-hover/task:opacity-100 [@media(hover:none)]:hidden";

export function InlineAssignee({ task }: { task: Task }) {
  const t = useT();
  const update = useUpdateTask();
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
  clock: TaskClock;
  /** The list says "Today" or "Tomorrow" above this row. */
  underHeading?: boolean;
}

/** When the task happens, and the way to change it: a booking opens its day in Planner. */
export function InlineWhen({ task, clock, underHeading }: WhenProps) {
  const t = useT();
  const when = taskWhen(task, clock);
  if (!when?.booked) return <InlineDue task={task} clock={clock} underHeading={underHeading} />;
  const full = formatWhen(when, clock, t);
  return (
    <Link href={`/tasks/planner?day=${when.day}`} className={WHEN_CLASS} aria-label={t("tasks.openInPlanner", { when: full })}>
      {underHeading ? formatWhen(when, clock, t, { underHeading }) : t("tasks.bookedWhen", { when: full })}
    </Link>
  );
}

function InlineDue({ task, clock, underHeading }: WhenProps) {
  const t = useT();
  const update = useUpdateTask();
  const overdue = isOverdue(task, clock);
  const due = taskDue(task, clock);
  const shown = due && formatWhen(dueWhen(due, clock), clock, t, { underHeading });
  const label = due ? t("tasks.dueWhen", { when: formatWhen(dueWhen(due, clock), clock, t) }) : t("tasks.addDueDate");

  return (
    <DueField
      value={due}
      onCommit={(next) => update.mutate(
        { taskId: task.id, ...dueRequest(next, clock) },
        { onError: () => toast.error(t("tasks.dueChangeFailed")) },
      )}
    >
      <button
        type="button"
        aria-label={shown ? undefined : label}
        title={shown ? undefined : label}
        onClick={(event) => event.stopPropagation()}
        className={cn(WHEN_CLASS, overdue && "text-warning hover:text-warning", !shown && REVEAL_CLASS)}
      >
        {shown ? t("tasks.dueWhen", { when: shown }) : <CalendarPlus className="size-4" strokeWidth={1.75} aria-hidden />}
      </button>
    </DueField>
  );
}
