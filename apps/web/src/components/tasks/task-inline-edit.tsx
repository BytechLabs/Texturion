"use client";

import { CalendarPlus, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { sendEach } from "@/lib/api/send-each";
import { useUpdateTask } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

import { AssigneeField, AssigneeStack } from "./assignee-field";
import { BookTaskDialog, visitAhead } from "./book-task-dialog";
import type { VisitStart } from "./book-task-dialog";
import { DueField } from "./due-field";
import { taskAssigneeIds } from "./task-assignees";
import type { TaskClock } from "./task-clock";
import { dueRequest, dueWhen, taskDue } from "./task-due";
import { isOverdue } from "./task-format";
import { formatWhen, taskWhen, upperFirst } from "./task-when";
import { useCrewNames } from "./use-crew-names";

const WHEN_CLASS =
  "tap-target inline-flex min-h-6 items-center whitespace-nowrap rounded-app-ctrl px-1.5 text-[13px] tabular-nums text-app-muted transition-colors hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** The same words for somebody who can only read them. */
const READ_CLASS = "px-1.5 text-[13px] tabular-nums text-app-muted";
/** Shown on the row under the pointer. A touch screen has it inside the task. */
const REVEAL_CLASS =
  "opacity-0 focus-visible:opacity-100 data-[state=open]:opacity-100 group-hover/task:opacity-100 [@media(hover:none)]:hidden";

export function InlineAssignee({ task }: { task: Task }) {
  const t = useT();
  const update = useUpdateTask();
  const assigneeIds = taskAssigneeIds(task);
  const canWrite = useCanWrite();
  const names = useCrewNames()(assigneeIds);
  if (!canWrite) return <AssigneeStack names={names} memberIds={assigneeIds} className="px-1.5" />;
  return (
    <AssigneeField
      compact
      ariaLabel={t("tasks.assignee")}
      value={assigneeIds}
      onCommit={(ids) =>
        sendEach(
          update,
          { taskId: task.id, assignee_ids: ids },
          { onError: () => toast.error(t("tasks.reassignFailed")) },
        )
      }
    >
      {assigneeIds.length === 0 ? (
        <button
          type="button"
          aria-label={t("tasks.assignSomeone")}
          title={t("tasks.assignSomeone")}
          aria-haspopup="listbox"
          onClick={(event) => event.stopPropagation()}
          className={cn(WHEN_CLASS, REVEAL_CLASS)}
        >
          <UserPlus className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      ) : undefined}
    </AssigneeField>
  );
}

interface WhenProps {
  task: Task;
  clock: TaskClock;
  /** The list says "Overdue", "Today" or "Tomorrow" above this row. */
  underHeading?: boolean;
}

/** When the task happens, and the way to change it. */
export function InlineWhen({ task, clock, underHeading }: WhenProps) {
  const t = useT();
  const canWrite = useCanWrite();
  /** Set while the visit is being changed. */
  const [booking, setBooking] = useState<{ visit?: VisitStart } | null>(null);
  const when = taskWhen(task, clock);
  if (!when?.booked) return <InlineDue task={task} clock={clock} underHeading={underHeading} />;
  const full = formatWhen(when, clock, t);
  // Only a due date carries its word, so a list of visits doesn't start every line with "Booked".
  const shown = upperFirst(formatWhen(when, clock, t, { underHeading }));
  if (!canWrite) return <span className={READ_CLASS}>{shown}</span>;
  return (
    <>
      <button type="button" className={WHEN_CLASS} aria-label={t("tasks.bookedWhen", { when: full })} aria-haspopup="dialog" onClick={() => setBooking({ visit: visitAhead(task, clock) })}>
        {shown}
      </button>
      {booking && <BookTaskDialog taskId={task.id} title={task.title} visit={booking.visit} onClose={() => setBooking(null)} />}
    </>
  );
}

function InlineDue({ task, clock, underHeading }: WhenProps) {
  const t = useT();
  const update = useUpdateTask();
  const overdue = isOverdue(task, clock);
  const due = taskDue(task, clock);
  const shown = due && formatWhen(dueWhen(due, clock), clock, t, { underHeading: underHeading && !overdue });
  const label = due
    ? t(overdue ? "thread.leadWasDue" : "tasks.dueWhen", { when: formatWhen(dueWhen(due, clock), clock, t) })
    : t("tasks.addDueDate");
  const words = shown && (underHeading ? upperFirst(shown) : label);
  const canWrite = useCanWrite();
  if (!canWrite) return words && <span className={cn(READ_CLASS, overdue && "text-warning")}>{words}</span>;

  return (
    <DueField
      value={due}
      onCommit={(next) => sendEach(
        update,
        { taskId: task.id, ...dueRequest(next, clock) },
        { onError: () => toast.error(t("tasks.dueChangeFailed")) },
      )}
    >
      <button
        type="button"
        aria-label={label}
        title={shown ? undefined : label}
        onClick={(event) => event.stopPropagation()}
        className={cn(WHEN_CLASS, overdue && "text-warning hover:text-warning", !shown && REVEAL_CLASS)}
      >
        {words || <CalendarPlus className="size-4" strokeWidth={1.75} aria-hidden />}
      </button>
    </DueField>
  );
}
