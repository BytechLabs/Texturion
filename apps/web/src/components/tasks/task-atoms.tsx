"use client";

import { taskNumberLabel } from "@loonext/shared";
import { CalendarCheck, Check, ListChecks } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/api/types";

import { taskActionAllowed } from "./task-format";
import { useTickTask } from "./use-task-mutations";

export function TaskDoneCheckbox({
  task,
  className,
}: {
  task: Task;
  className?: string;
}) {
  const t = useT();
  const { tick, isPending } = useTickTask();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.done}
      aria-label={task.done ? t("tasks.markNotDone") : t("tasks.markDone")}
      disabled={isPending || !taskActionAllowed(task, task.done ? "reopen" : "complete")}
      onClick={() => tick(task)}
      className={cn(
        "tap-target flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        task.done
          ? "border-primary bg-primary text-primary-foreground"
          : "border-control text-transparent hover:border-primary/60",
        className,
      )}
    >
      <Check className="size-3" strokeWidth={2.5} aria-hidden />
    </button>
  );
}

/** #690: the workspace's short number for a task, "T-142". Nothing for a row from before numbers. */
export function TaskNumber({
  task,
  className,
}: {
  task: Pick<Task, "number">;
  className?: string;
}) {
  if (task.number === undefined) return null;
  return (
    <span className={cn("shrink-0 tabular-nums text-xs text-muted-foreground", className)}>
      {taskNumberLabel(task.number)}
    </span>
  );
}

/** How far along an open task's checklist is. */
export function TaskChecklistProgress({ task }: { task: Pick<Task, "checklist" | "done"> }) {
  const t = useT();
  const { checklist = [], done } = task;
  if (done || checklist.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <ListChecks className="size-3.5" strokeWidth={1.75} aria-hidden />
      {t("tasks.checklistProgress", { done: checklist.filter((line) => line.done).length, total: checklist.length })}
    </span>
  );
}

export function TaskCalendarHold({ task }: { task: Pick<Task, "calendar_hold"> }) {
  const t = useT();
  if (!task.calendar_hold) return null;
  return <span className="text-xs font-medium text-warning">{t("tasks.calendarHold")}</span>;
}

/** What is out of the ordinary about a task, by its own sign and one word, as over a conversation. */
export function TaskSign({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="whitespace-nowrap text-[13px] font-semibold text-app-ink">
      <Icon className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2} aria-hidden />
      {children}
    </span>
  );
}

export function TaskConfirmation({ task, inWords = false }: { task: Pick<Task, "confirmed_at">; inWords?: boolean }) {
  const t = useT();
  if (!task.confirmed_at) return null;
  if (inWords) return <TaskSign icon={CalendarCheck}>{t("tasks.confirmed")}</TaskSign>;
  return <CalendarCheck className="inline size-3.5 text-success" role="img" aria-label={t("tasks.confirmed")} />;
}
