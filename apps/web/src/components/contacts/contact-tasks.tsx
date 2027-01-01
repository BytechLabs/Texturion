"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTaskClock } from "@/components/tasks/task-clock";
import type { TaskClock } from "@/components/tasks/task-clock";
import { groupTasks, taskLine } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { flattenPages } from "@/lib/api/pagination";
import { TASK_PAGE_LIMIT, useAllTasks, useTasks } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Rows a list on this page shows before "Show all". */
export const CONTACT_LIST_CAP = 5;

/** What there is to do for this customer, soonest first. Nothing at all when there is nothing. */
export function ContactTasks({ contactId }: { contactId: string }) {
  const t = useT();
  const clock = useTaskClock();
  const theirs = { contact_id: contactId, assigned_user_id: "all" };
  const open = useAllTasks({ ...theirs, status: "open" });
  const finished = useTasks({ ...theirs, status: "done", limit: TASK_PAGE_LIMIT });
  const [showsAll, setShowsAll] = useState(false);
  const [showsDone, setShowsDone] = useState(false);
  if (open.isError) return <LoadError variant="inline" onRetry={() => void open.refetch()} />;
  // Both are waited for, so the page doesn't grow a heading twice.
  if (open.isPending || finished.isPending) return null;
  const rows = groupTasks(flattenPages(open.data), clock).flatMap(({ group, rows: dated }) =>
    dated.map(({ task }) => ({ task, isLate: group === "overdue" })));
  const done = flattenPages(finished.data);
  if (rows.length + done.length === 0) return null;
  const shown = showsAll ? rows : rows.slice(0, CONTACT_LIST_CAP);
  return (
    <section aria-labelledby="contact-tasks">
      <h2 id="contact-tasks" className="flex min-h-9 items-center text-sm font-semibold">
        {t("appShell.contactTabTasks")}
      </h2>
      <ul>
        {shown.map((row) => <TaskRow key={row.task.id} {...row} clock={clock} />)}
      </ul>
      {shown.length < rows.length && (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setShowsAll(true)}>
          {t("appShell.contactShowAll", { count: rows.length })}
        </Button>
      )}
      {done.length > 0 && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5"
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
          {showsDone && <ul>{done.map((task) => <TaskRow key={task.id} task={task} clock={clock} />)}</ul>}
        </>
      )}
    </section>
  );
}

function TaskRow({ task, isLate = false, clock }: { task: Task; isLate?: boolean; clock: TaskClock }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const line = taskLine(task, "", clock, t);
  return (
    <li>
      <ItemRow
        className="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2"
        title={<span className={cn("font-normal", task.done && "text-app-muted line-through")}>{task.title}</span>}
        detail={line && <span className={cn(isLate && "text-warning")}>{line}</span>}
        onOpen={() => openTask(task.id)}
      />
    </li>
  );
}
