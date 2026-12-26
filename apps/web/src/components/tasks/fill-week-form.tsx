"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDay, formatWallTimes } from "@/lib/format/time";

import { tasksToBook, useFilledWeek } from "./planner-data";
import type { BookingChange, PlannerWeek } from "./planner-data";
import { DueLine } from "./planner-views";

/** Books every task that is waiting at once, showing when each one is and who goes first. */
export function FillWeekForm({ week, from, saving, onBook }: {
  week: PlannerWeek;
  from: string;
  saving: boolean;
  onBook: (change: BookingChange, message: string) => void;
}) {
  const t = useT();
  const [people, setPeople] = useState<string[]>();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [text, setText] = useState(true);
  const { data: filled, isError, isPlaceholderData, refetch } = useFilledWeek(from, people);

  const isBooked = (taskId: string) => !skipped.includes(taskId);
  const visits = filled?.visits.filter((visit) => isBooked(visit.task_id)) ?? [];
  const texts = filled?.texts.filter(isBooked) ?? [];
  const days = [...new Set(filled?.visits.map((visit) => visit.date))].toSorted();
  /** Still waiting when the rest are booked, by name, so somebody can make room. */
  const noRoom = filled && filled.left > 0
    ? tasksToBook(week).filter((task) => filled.visits.every((visit) => visit.task_id !== task.id))
    : [];
  const nameOf = (id: string) => week.people.find((person) => person.id === id)?.name ?? t("tasks.teammate");
  const chosen = people ?? filled?.people ?? [];

  function submit() {
    if (!filled || visits.length === 0) return;
    onBook({
      save: filled.save.filter((booking) => isBooked(booking.task_id)), remove: [],
      ...(text ? { texts } : { reminders: texts.map((task_id) => ({ task_id, on: false })) }),
    }, t(visits.length === 1 ? "tasks.planBookedAllOne" : "tasks.planBookedAllMany", { count: visits.length }));
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">{t("tasks.planBookAllTitle")}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks.planBookAllAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {filled?.people && week.people.length > 1 && (
          <fieldset className="min-w-0 space-y-1.5">
            <legend className="text-sm font-medium">{t("tasks.planBookAllPeople")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {week.people.map(({ id }) => {
                const isOn = chosen.includes(id);
                return (
                  <ChoiceChip key={id} chosen={isOn} aria-pressed={isOn} className="min-h-9 px-3 text-[13px]"
                    disabled={isOn && chosen.length === 1}
                    onClick={() => setPeople(isOn ? chosen.filter((other) => other !== id) : [...chosen, id])}>{nameOf(id)}</ChoiceChip>
                );
              })}
            </div>
          </fieldset>
        )}
        {isError && <LoadError variant="inline" onRetry={() => void refetch()} />}
        {!filled && !isError && <ListSkeleton rows={Math.min(tasksToBook(week).length, 6)} />}
        {filled && !isError && (
          <div className="space-y-4" aria-busy={isPlaceholderData}>
            {days.map((date) => (
              <section key={date} className="space-y-1.5" aria-label={formatWallDay(date, t.locale)}>
                <h3 className="text-sm font-medium first-letter:uppercase">{formatScheduleDay(date, t.locale)}</h3>
                <ul className="space-y-1.5">
                  {filled.visits.filter((visit) => visit.date === date).map((visit) => (
                    <li key={visit.task_id}>
                      <label htmlFor={`fill-${visit.task_id}`} className="flex items-start gap-2.5 rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
                        <Checkbox id={`fill-${visit.task_id}`} className="mt-0.5" checked={isBooked(visit.task_id)} onCheckedChange={(checked) =>
                          setSkipped(checked === true ? skipped.filter((id) => id !== visit.task_id) : [...skipped, visit.task_id])} />
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-medium">{visit.title}</span>
                          <span className="block text-[13px] text-app-muted tabular-nums">
                            {[formatWallTimes(visit.start, visit.end, t.locale), ...(week.people.length > 1 ? visit.assignee_ids.map(nameOf) : [])].join(", ")}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {noRoom.length > 0 && (
              <section className="space-y-1.5" aria-label={t("tasks.planNoRoom")}>
                <h3 className="text-sm font-medium">{t("tasks.planNoRoom")}</h3>
                <ul className="space-y-1.5">
                  {noRoom.map((task) => (
                    <li key={task.id} className="rounded-md bg-app-inset px-3 py-2.5 text-app-ink">
                      <span className="block break-words text-sm font-medium">{task.title}</span>
                      <DueLine task={task} today={week.today} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        <DialogFooter isPinned className="flex-col">
          {texts.length > 0 && (
            <label className="mr-auto flex min-h-9 items-center gap-2 text-sm">
              <Checkbox checked={text} onCheckedChange={(checked) => setText(checked === true)} />
              {t("tasks.planTextBooked")}
            </label>
          )}
          <Button type="submit" size="sm" disabled={isError || isPlaceholderData || visits.length === 0 || saving}>
            {visits.length === 1 ? t("tasks.planBookAllOne") : t("tasks.planBookAllMany", { count: visits.length })}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
