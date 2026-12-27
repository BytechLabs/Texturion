"use client";

import { CalendarClock } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { TaskDetail } from "@/lib/api/types";

import { visitStart } from "./book-task-dialog";
import type { VisitStart } from "./book-task-dialog";
import { FieldButton, FieldRow } from "./field-row";
import type { TaskClock } from "./task-clock";
import { formatWhen, hasVisitAhead, upperFirst, visitWhen } from "./task-when";

/** With more visits than this, only the next one and these many later ones show at first. */
const MOST_SHOWN = 4;
const LATER_SHOWN = 2;

/** When the task is booked: a line for every visit still ahead, or the one that was last. */
export function TaskVisits({ task, clock, marks, onBook }: {
  task: Pick<TaskDetail, "scheduled_at" | "visits" | "done">;
  clock: TaskClock;
  /** What is known about the next visit, at the end of its line. */
  marks: ReactNode;
  /** Changes that visit, or books another when there is none. Left out for somebody who can only read. */
  onBook?: (visit?: VisitStart) => void;
}) {
  const t = useT();
  const [showsAll, setShowsAll] = useState(false);
  if (!task.scheduled_at) return null;
  const when = (at: string) => formatWhen(visitWhen(at, clock), clock, t);
  const next = task.scheduled_at;

  if (task.done || !hasVisitAhead(task, clock)) {
    return (
      <FieldRow
        icon={CalendarClock}
        late={!task.done}
        action={!task.done && onBook ? <Button type="button" variant="outline" size="sm" onClick={() => onBook()}>{t("tasks.bookAgain")}</Button> : marks}
      >
        <p className="px-2 py-2 text-base md:text-sm">{t(task.done ? "tasks.bookedWhen" : "thread.leadWasBooked", { when: when(next) })}</p>
      </FieldRow>
    );
  }

  const later = (task.visits ?? []).filter((at) => new Date(at) > new Date(next));
  const shown = showsAll || later.length < MOST_SHOWN ? later : later.slice(0, LATER_SHOWN);
  const line = (at: string, words: string) => onBook
    ? <FieldButton aria-haspopup="dialog" onClick={() => onBook(visitStart(at, clock))}>{words}</FieldButton>
    : <p className="px-2 py-2 text-base md:text-sm">{words}</p>;
  return (
    <FieldRow icon={CalendarClock} action={marks}>
      {line(next, t("tasks.bookedWhen", { when: when(next) }))}
      {later.length > 0 && (
        <ul>
          {shown.map((at) => <li key={at}>{line(at, upperFirst(when(at)))}</li>)}
          {shown.length < later.length && (
            <li><FieldButton empty onClick={() => setShowsAll(true)}>{t("tasks.showMore", { count: later.length - shown.length })}</FieldButton></li>
          )}
        </ul>
      )}
    </FieldRow>
  );
}
