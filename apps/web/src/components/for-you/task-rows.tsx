"use client";

import { CalendarClock } from "lucide-react";
import { toast } from "sonner";

import { Row, SeeAll, TickRow } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { useTaskClock } from "@/components/tasks/task-clock";
import type { TaskClock } from "@/components/tasks/task-clock";
import { formatWhen, taskWhen, visitWhen } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useCompleteForYouTask } from "@/lib/api/for-you";
import type { ForYouTask, ForYouTriageTask } from "@/lib/api/types";
import { firstName } from "@/lib/format/first-name";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

interface Timing {
  text: string;
  booked: boolean;
  late: boolean;
}

/** "Booked today 9 AM", "Sam is booked Fri 9 AM", "Due tomorrow". Null when nothing is planned. */
function taskTiming(task: Partial<ForYouTask>, clock: TaskClock, t: Translate): Timing | null {
  if (task.calendar_hold) return { text: t("tasks.calendarHold"), booked: false, late: true };
  const { teammate_visit: visit } = task;
  if (visit) {
    const text = t("inbox.forYouTeammateVisit", {
      name: firstName(visit.name) ?? t("inbox.teammateFallback"),
      when: formatWhen(visitWhen(visit.starts_at, clock), clock, t),
    });
    return { text, booked: true, late: false };
  }
  const when = taskWhen(task, clock);
  if (!when) return null;
  const said = { when: formatWhen(when, clock, t) };
  if (when.booked) return { text: t("tasks.bookedWhen", said), booked: true, late: false };
  return task.overdue
    ? { text: t("inbox.forYouWhyOverdueSince", said), booked: false, late: true }
    : { text: t("tasks.dueWhen", said), booked: false, late: false };
}

/** Somebody else goes that day. */
const isTeammates = ({ teammate_visit: visit }: Partial<ForYouTask>) => Boolean(visit);

/** When it happens, then who and where. */
function taskDetail(task: Partial<ForYouTask>, clock: TaskClock, t: Translate): React.ReactNode {
  const timing = taskTiming(task, clock, t);
  const place = [task.customer, task.address].filter(Boolean).join(", ");
  if (!timing && !place) return null;
  return (
    // Its own line where the two don't fit on one, so an address is never cut to make room.
    <span className="flex flex-wrap gap-x-2.5">
      {timing && (
        <span className={cn(timing.late && "font-medium text-warning")}>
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
  const clock = useTaskClock();
  const { openTask } = useTaskDrawer();
  const complete = useCompleteForYouTask();
  const canWrite = useCanWrite();
  const failed = (error: Error, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback);

  const onComplete = () => {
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
    );
  };

  if (!canWrite) return <OpenTaskRow task={task} />;
  return (
    <TickRow label={t("inbox.forYouCompleteTaskAria", { title: task.title })} busy={complete.isPending} onTick={onComplete}>
      <Row title={task.title} quiet={isTeammates(task)} detail={taskDetail(task, clock, t)} onOpen={() => openTask(task.task_id)} className="pl-3" />
    </TickRow>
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
function OpenTaskRow({ task }: { task: ForYouTask | ForYouTriageTask }) {
  const t = useT();
  const clock = useTaskClock();
  const { openTask } = useTaskDrawer();
  return <Row title={task.title} quiet={isTeammates(task)} detail={taskDetail(task, clock, t)} onOpen={() => openTask(task.task_id)} />;
}
