"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatShortWeekday, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";

import { WEEK_DAYS } from "./day-keys";
import { tasksToBook, useFilledWeek, visitRuns } from "./planner-data";
import type { BookingChange, FilledVisit, PlannerWeek } from "./planner-data";
import { DueLine } from "./planner-views";
import { upperFirst } from "./task-when";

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
  /** What doesn't fit in the week on screen goes to the one after. */
  const isLater = ({ date }: FilledVisit) => date > (week.days[WEEK_DAYS - 1] ?? date);
  const once = filled?.visits.filter((visit) => !visit.carried) ?? [];
  const later = once.filter(isLater);
  const days = [...new Set(once.filter((visit) => !isLater(visit)).map((visit) => visit.date))].toSorted();
  /** The jobs that go on as they were, each with all its days. */
  const carried = filled?.visits.filter((visit) => visit.carried) ?? [];
  const again = [...new Set(carried.map((visit) => visit.task_id))].map((id) => carried.filter((visit) => visit.task_id === id));
  const daysOf = (list: FilledVisit[]) =>
    list.length > 0 ? formatWallDays(list[0].date, list[list.length - 1].date, t.locale) : "";
  const sameAgain = t("tasks.planSameAgain", { days: daysOf(carried) });
  const weekAfter = t("tasks.planWeekAfter", { days: daysOf(later) });
  /** Still waiting when the rest are booked, by name, so somebody can make room. */
  const noRoom = filled && filled.left > 0
    ? tasksToBook(week).filter((task) => filled.visits.every((visit) => visit.task_id !== task.id))
    : [];
  const nameOf = (id: string) => week.people.find((person) => person.id === id)?.name ?? t("tasks.teammate");
  const chosen = people ?? filled?.people ?? [];
  const names = new Intl.ListFormat(t.locale);
  const said = ({ start, end, assignee_ids }: FilledVisit) =>
    [formatWallTimes(start, end, t.locale), ...(week.people.length > 1 ? [names.format(assignee_ids.map(nameOf))] : [])];
  const weekday = (date: string) => formatShortWeekday(date, t.locale);
  const row = (taskId: string, title: string, lines: string[]) => (
    <li key={taskId}>
      <label htmlFor={`fill-${taskId}`} className="flex items-start gap-2.5 rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
        <Checkbox id={`fill-${taskId}`} className="mt-0.5" checked={isBooked(taskId)} onCheckedChange={(checked) =>
          setSkipped(checked === true ? skipped.filter((id) => id !== taskId) : [...skipped, taskId])} />
        <span className="min-w-0">
          <span className="block break-words text-sm font-medium">{title}</span>
          {lines.map((line) => <span key={line} className="block text-[13px] text-app-muted tabular-nums">{line}</span>)}
        </span>
      </label>
    </li>
  );

  function saved(): string {
    const [count, after] = [visits.length, visits.filter(isLater).length];
    if (after === 0) return t(count === 1 ? "tasks.planBookedAllOne" : "tasks.planBookedAllMany", { count });
    if (after < count) return t("tasks.planBookedSomeLater", { count, later: after });
    return t(count === 1 ? "tasks.planBookedLaterOne" : "tasks.planBookedLaterMany", { count });
  }

  function submit() {
    if (!filled || visits.length === 0) return;
    onBook({
      save: filled.save.filter((booking) => isBooked(booking.task_id)), remove: [],
      ...(text ? { texts } : { reminders: texts.map((task_id) => ({ task_id, on: false })) }),
    }, saved());
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">{t("tasks.planBookAllTitle")}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks.planBookAllAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {again.length > 0 && !isError && (
          <section className="space-y-1.5" aria-label={sameAgain} aria-busy={isPlaceholderData}>
            <h3 className="text-sm font-medium">{sameAgain}</h3>
            <ul className="space-y-1.5">
              {again.map((job) => row(job[0].task_id, job[0].title, visitRuns(job).map(({ visit, runs }) =>
                [upperFirst(names.format(runs.map((run) => [...new Set(run)].map(weekday).join(" – ")))), ...said(visit)].join(", "))))}
            </ul>
          </section>
        )}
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
                  {once.filter((visit) => visit.date === date).map((visit) => row(visit.task_id, visit.title, [said(visit).join(", ")]))}
                </ul>
              </section>
            ))}
            {later.length > 0 && (
              <section className="space-y-1.5" aria-label={weekAfter}>
                <h3 className="text-sm font-medium">{weekAfter}</h3>
                <ul className="space-y-1.5">
                  {later.map((visit) => row(visit.task_id, visit.title, [[upperFirst(weekday(visit.date)), ...said(visit)].join(", ")]))}
                </ul>
              </section>
            )}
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
