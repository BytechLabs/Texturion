"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTaskClock } from "@/components/tasks/task-clock";
import { isOverdue } from "@/components/tasks/task-format";
import { formatWhen, taskWhen } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { useLinkedTasks } from "@/lib/api/task-links";
import type { LinkedTask } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Rows a list on this page shows before "Show all". */
export const CONTACT_LIST_CAP = 5;

/** What there is to do for this customer, soonest first. Nothing at all when there is nothing. */
export function ContactTasks({ contactId }: { contactId: string }) {
  const t = useT();
  const linked = useLinkedTasks("contact", contactId);
  const tasks = linked.data?.data ?? [];
  const [showsAll, setShowsAll] = useState(false);
  const [showsDone, setShowsDone] = useState(false);
  if (linked.isError) return <LoadError variant="inline" onRetry={() => void linked.refetch()} />;
  if (tasks.length === 0) return null;
  const open = tasks
    .filter((task) => !task.done)
    .toSorted((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const done = tasks.filter((task) => task.done);
  const shown = showsAll ? open : open.slice(0, CONTACT_LIST_CAP);
  return (
    <section aria-labelledby="contact-tasks">
      <h2 id="contact-tasks" className="flex min-h-9 items-center text-sm font-semibold">
        {t("appShell.contactTabTasks")}
      </h2>
      <ul>
        {shown.map((task) => <TaskRow key={task.id} task={task} />)}
      </ul>
      {shown.length < open.length && (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setShowsAll(true)}>
          {t("appShell.contactShowAll", { count: open.length })}
        </Button>
      )}
      {done.length > 0 && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3"
            aria-expanded={showsDone}
            onClick={() => setShowsDone(!showsDone)}
          >
            {showsDone ? t("thread.hideDone") : t("thread.showDone", { count: done.length })}
            <ChevronDown
              className={cn("transition-transform duration-150", showsDone && "rotate-180")}
              strokeWidth={1.75}
              aria-hidden
            />
          </Button>
          {showsDone && <ul>{done.map((task) => <TaskRow key={task.id} task={task} />)}</ul>}
        </>
      )}
    </section>
  );
}

function TaskRow({ task }: { task: LinkedTask }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const clock = useTaskClock();
  const isLate = isOverdue(task, clock);
  const when = task.done ? null : taskWhen({ due_at: task.due_at }, clock);
  return (
    <li>
      <ItemRow
        className="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2"
        title={<span className={cn("font-normal", task.done && "text-app-muted line-through")}>{task.title}</span>}
        detail={
          when && (
            <span className={cn(isLate && "text-warning")}>
              {t(isLate ? "thread.leadWasDue" : "tasks.dueWhen", { when: formatWhen(when, clock, t) })}
            </span>
          )
        }
        onOpen={() => openTask(task.id)}
      />
    </li>
  );
}
