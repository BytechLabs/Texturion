"use client";

import { CalendarClock } from "lucide-react";
import { toast } from "sonner";

import { Row, SeeAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { formatWhen, taskWhen, visitWhen } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { useLeaveTransition } from "@/components/ui/motion";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useCompleteForYouTask } from "@/lib/api/for-you";
import type { ForYouTask, ForYouTriageTask } from "@/lib/api/types";
import { cn } from "@/lib/utils";

interface Timing {
  text: string;
  booked: boolean;
  late: boolean;
}

/** "Booked today 9 AM", "Sam is booked Fri 9 AM", "Due tomorrow". Null when nothing is planned. */
function taskTiming(task: Partial<ForYouTask>, t: Translate): Timing | null {
  if (task.calendar_hold) return { text: t("tasks.calendarHold"), booked: false, late: true };
  const now = new Date();
  const { teammate_visit: visit } = task;
  if (visit) {
    const text = t("inbox.forYouTeammateVisit", {
      name: visit.name ?? t("inbox.teammateFallback"),
      when: formatWhen(visitWhen(visit.starts_at), now, t),
    });
    return { text, booked: true, late: false };
  }
  const when = taskWhen(task, now);
  if (!when) return null;
  const said = { when: formatWhen(when, now, t) };
  if (when.booked) return { text: t("tasks.bookedWhen", said), booked: true, late: false };
  return task.overdue
    ? { text: t("inbox.forYouWhyOverdueSince", said), booked: false, late: true }
    : { text: t("tasks.dueWhen", said), booked: false, late: false };
}

/** When it happens, then who and where. */
function taskDetail(task: Partial<ForYouTask>, t: Translate): React.ReactNode {
  const timing = taskTiming(task, t);
  const place = [task.customer, task.address].filter(Boolean).join(", ");
  if (!timing && !place) return null;
  return (
    // Its own line where the two don't fit on one, so an address is never cut to make room.
    <span className="flex flex-wrap gap-x-2.5">
      {timing && (
        <span className={cn(timing.late && "font-medium text-app-clay")}>
          {timing.booked && <CalendarClock className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden />}
          {timing.text}
        </span>
      )}
      {place && <span className="min-w-0 truncate">{place}</span>}
    </span>
  );
}

/** One of the member's own tasks, ticked off where it stands. */
export function MyTaskRow({ task }: { task: ForYouTask }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const complete = useCompleteForYouTask();
  const { leaving, leave } = useLeaveTransition();
  const failed = (error: Error, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback);

  const onComplete = () => {
    leave(() =>
      complete.mutate(
        { task, done: true },
        {
          onError: (error) => failed(error, t("inbox.forYouTaskCompleteFailed")),
          onSuccess: () =>
            undoableToast({
              undoLabel: t("thread.undo"),
              message: t("inbox.forYouTaskCompleted"),
              onUndo: () =>
                complete.mutate(
                  { task, done: false },
                  { onError: (error) => failed(error, t("inbox.forYouUndoFailed")) },
                ),
            }),
        },
      ),
    );
  };

  return (
    <div className={cn("flex items-center", leaving && "app-motion-row-leave")}>
      <button
        type="button"
        onClick={onComplete}
        disabled={complete.isPending}
        aria-label={t("inbox.forYouCompleteTaskAria", { title: task.title })}
        className="group ml-4 grid size-9 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <span className="size-5 rounded-[6px] border-[1.6px] border-app-muted-2 transition-colors group-hover:border-app-olive" />
      </button>
      <Row title={task.title} detail={taskDetail(task, t)} onOpen={() => openTask(task.task_id)} className="pl-3" />
    </div>
  );
}

/** Tasks nobody has yet. The soonest first, as the server sends them. */
export function UnassignedTasksSection({ tasks, total }: { tasks: readonly ForYouTriageTask[]; total: number }) {
  const t = useT();
  const late = tasks.filter((task) => task.overdue).length;
  if (total === 0) return null;
  return (
    <Section
      label={t("inbox.forYouSectionUnassigned")}
      figure={total}
      alert={late > 0 ? t("inbox.forYouLate", { count: late }) : null}
    >
      {tasks.map((task) => (
        <OpenTaskRow key={task.task_id} task={task} />
      ))}
      {total > tasks.length && <SeeAll label={t("quotes.showAll", { count: String(total) })} href="/tasks?unassigned=1" />}
    </Section>
  );
}

/** The member's own tasks that can wait: another day, or no day yet. */
export function OtherTasksSection({ tasks, total }: { tasks: readonly ForYouTask[]; total: number }) {
  const t = useT();
  if (total === 0) return null;
  return (
    <Section label={t("inbox.forYouSectionTasks")} figure={total}>
      {tasks.map((task) => (
        <MyTaskRow key={task.task_id} task={task} />
      ))}
      {total > tasks.length && <SeeAll label={t("quotes.showAll", { count: String(total) })} href="/tasks?assignee=me" />}
    </Section>
  );
}

/** A task nobody has. There is no tick: the thing to do with it is give it to somebody. */
function OpenTaskRow({ task }: { task: ForYouTriageTask }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  return <Row title={task.title} detail={taskDetail(task, t)} onOpen={() => openTask(task.task_id)} />;
}
