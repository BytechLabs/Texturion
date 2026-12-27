"use client";

import { CalendarClock } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { LEAD_TONES } from "@/components/thread/lead-tone";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { Task, TaskVisit } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { visitStart } from "./book-task-dialog";
import type { VisitStart } from "./book-task-dialog";
import { FieldButton, FieldRow } from "./field-row";
import type { TaskClock } from "./task-clock";
import { formatWhen, upperFirst, visitWhen } from "./task-when";
import { visitsShownFirst } from "./visits-ahead";

/** When the task is booked: a line for every visit still ahead, or the one that was last. */
export function TaskVisits({ task, visits, crewText, clock, marks, onBook }: {
  task: Pick<Task, "scheduled_at" | "done">;
  /** The ones still ahead, soonest first. */
  visits: readonly TaskVisit[];
  /** Names who goes, and says when nobody does. Left out while everybody on the task goes every time. */
  crewText?: (ids: readonly string[]) => string;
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
  const [next, ...later] = showsAll ? visits : visitsShownFirst(visits, crewText !== undefined);

  if (!next) {
    return (
      <FieldRow
        icon={CalendarClock}
        late={!task.done}
        action={!task.done && onBook ? <Button type="button" variant="outline" size="sm" onClick={() => onBook()}>{t("tasks.bookAgain")}</Button> : marks}
      >
        <p className="px-2 py-2 text-base md:text-sm">
          {t(task.done ? "tasks.bookedWhen" : "thread.leadWasBooked", { when: when(task.scheduled_at) })}
        </p>
      </FieldRow>
    );
  }

  const hidden = visits.length - later.length - 1;
  const line = (visit: TaskVisit, day: string) => {
    const words = crewText ? `${day}, ${crewText(visit.assignee_ids)}` : day;
    const tone = crewText && visit.assignee_ids.length === 0 && LEAD_TONES.late;
    return onBook
      ? <FieldButton aria-haspopup="dialog" className={cn(tone, tone && "hover:bg-app-late/80")} onClick={() => onBook(visitStart(visit, clock))}>{words}</FieldButton>
      : <p className={cn("rounded-app-ctrl px-2 py-2 text-base md:text-sm", tone)}>{words}</p>;
  };
  return (
    <FieldRow icon={CalendarClock} action={marks}>
      {line(next, t("tasks.bookedWhen", { when: when(next.starts_at) }))}
      {later.length > 0 && (
        <ul>
          {later.map((visit) => <li key={visit.id}>{line(visit, upperFirst(when(visit.starts_at)))}</li>)}
          {hidden > 0 && (
            <li><FieldButton empty onClick={() => setShowsAll(true)}>{t("tasks.showMore", { count: hidden })}</FieldButton></li>
          )}
        </ul>
      )}
    </FieldRow>
  );
}
