"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatShortWeekday, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import { shiftDay, WEEK_DAYS } from "./day-keys";
import { changeFor, clashOf, pastDue, tasksToBook, useFilledWeek, visitRuns, withVisits } from "./planner-data";
import type { BookingChange, BookingChoice, FilledVisit, PlannerWarning, PlannerWeek } from "./planner-data";
import { DueLine, WarningLine } from "./planner-views";
import { upperFirst } from "./task-when";

/** Every visit of one task, in order. */
type Job = [first: FilledVisit, ...rest: FilledVisit[]];

const isJob = (visits: FilledVisit[]): visits is Job => visits.length > 0;

/** Books every task that is waiting at once, showing when each one is and who goes first. Any of them can be changed before that. */
export function FillWeekForm({ week, from, saving, onBook, onClose }: {
  week: PlannerWeek;
  from: string;
  saving: boolean;
  onBook: (change: BookingChange, message: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [people, setPeople] = useState<string[]>();
  const [skipped, setSkipped] = useState<string[]>([]);
  /** What somebody chose instead, by task, with every day that was looked at for it. */
  const [chosen, setChosen] = useState<Record<string, { choice: BookingChoice; days: PlannerWeek }>>({});
  const [changing, setChanging] = useState<BookingStart | null>(null);
  /** The one that was changed last, so the list comes back where it was left. */
  const [returnTo, setReturnTo] = useState<string>();
  const { data: filled, isError, isPlaceholderData, refetch } = useFilledWeek(from, people);

  const isBooked = (taskId: string) => !skipped.includes(taskId);
  const planned = filled?.visits.filter((visit) => !(visit.task_id in chosen)) ?? [];
  const own = Object.values(chosen).flatMap(({ choice, days }) => choice.dates.map((date): FilledVisit => ({
    task_id: choice.taskId, title: days.tasks.find(({ id }) => id === choice.taskId)?.title ?? "", date,
    start: choice.start, end: choice.end, assignee_ids: choice.assigneeIds,
  })));
  const all = filled ? [...planned, ...own].toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)) : [];
  const visits = all.filter((visit) => isBooked(visit.task_id));
  const without = (taskId: string) => visits.filter((visit) => visit.task_id !== taskId);

  const jobsOf = (list: FilledVisit[]) =>
    [...new Set(list.map((visit) => visit.task_id))].map((id) => list.filter((visit) => visit.task_id === id)).filter(isJob);
  /** What doesn't fit in the week on screen goes to the one after. Further on, somebody chose the day. */
  const lastDay = week.days[WEEK_DAYS - 1];
  const isLater = ({ date }: FilledVisit) => lastDay !== undefined && date > lastDay && date <= shiftDay(lastDay, WEEK_DAYS);
  const once = jobsOf(all.filter((visit) => !visit.carried));
  const later = once.filter(([first]) => isLater(first));
  const byDay = once.filter(([first]) => !isLater(first));
  const days = [...new Set(byDay.map(([first]) => first.date))];
  /** The jobs that go on as they were, each with all its days. */
  const carried = all.filter((visit) => visit.carried);
  const daysOf = (list: FilledVisit[]) => {
    const last = list.at(-1);
    return last ? formatWallDays(list[0].date, last.date, t.locale) : "";
  };
  const sameAgain = t("tasks.planSameAgain", { days: daysOf(carried) });
  const weekAfter = t("tasks.planWeekAfter", { days: daysOf(later.flat().filter(isLater)) });
  /** Still waiting when the rest are booked, by name, so somebody can make room. */
  const noRoom = filled && filled.left > 0
    ? tasksToBook(week).filter((task) => all.every((visit) => visit.task_id !== task.id))
    : [];
  const nameOf = (id: string) => week.people.find((person) => person.id === id)?.name ?? t("tasks.teammate");
  const sharing = people ?? filled?.people ?? [];
  const names = new Intl.ListFormat(t.locale);
  const who = (ids: string[]) => (ids.length > 0 ? names.format(ids.map(nameOf)) : t("tasks.planNobody"));
  const said = ({ start, end, assignee_ids }: FilledVisit) =>
    [formatWallTimes(start, end, t.locale), ...(week.people.length > 1 ? [who(assignee_ids)] : [])];
  const weekday = (date: string) => formatShortWeekday(date, t.locale);
  const runLines = (job: FilledVisit[]) => visitRuns(job).map(({ visit, runs }) =>
    [upperFirst(names.format(runs.map((run) => [...new Set(run)].map(weekday).join(" – ")))), ...said(visit)].join(", "));

  /** Nothing else of this list is in the way of a visit that was worked out, only of one that somebody chose. */
  function warningOf(taskId: string, job: Job): PlannerWarning | null {
    if (job[0].carried) return null;
    const mine = chosen[taskId];
    return mine ? clashOf(withVisits(mine.days, without(taskId)), mine.choice) : pastDue(week, job[0]);
  }

  /** The days of one job can differ in their hours or people. Those are booked as they are, or left out. */
  function change(job: Job) {
    const [{ task_id, start, end, assignee_ids }] = job;
    setChanging({ taskId: task_id, assigneeIds: assignee_ids, planned: { dates: job.map(({ date }) => date), start, end } });
  }

  const row = (job: Job, lines: string[]) => {
    const [{ task_id: taskId, title }] = job;
    const warning = warningOf(taskId, job);
    const words = (
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium">{title}</span>
        {lines.map((line) => <span key={line} className="block text-[13px] text-app-muted tabular-nums">{line}</span>)}
        {warning && <WarningLine warning={warning} />}
      </span>
    );
    return (
      <li key={taskId} className="flex items-stretch rounded-md bg-app-tint text-app-ink transition-colors hover:has-[>button:hover]:bg-app-tint-line">
        <label htmlFor={`fill-${taskId}`} className="flex cursor-pointer items-start py-3 pr-3 pl-3.5">
          <Checkbox id={`fill-${taskId}`} checked={isBooked(taskId)} aria-label={title} onCheckedChange={(checked) =>
            setSkipped(checked === true ? skipped.filter((id) => id !== taskId) : [...skipped, taskId])} />
        </label>
        {visitRuns(job).length === 1 ? (
          <button type="button" id={`visit-${taskId}`} onClick={() => change(job)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-r-md py-2.5 pr-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {words}<ChevronRight className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
          </button>
        ) : <div className="min-w-0 flex-1 py-2.5 pr-3">{words}</div>}
      </li>
    );
  };

  function saved(): string {
    const [count, after] = [visits.length, visits.filter(isLater).length];
    if (after === 0) return t(count === 1 ? "tasks.planBookedAllOne" : "tasks.planBookedAllMany", { count });
    if (after < count) return t("tasks.planBookedSomeLater", { count, later: after });
    return t(count === 1 ? "tasks.planBookedLaterOne" : "tasks.planBookedLaterMany", { count });
  }

  function submit() {
    if (!filled || visits.length === 0) return;
    const isPlanned = (taskId: string) => isBooked(taskId) && !(taskId in chosen);
    const mine = Object.values(chosen).filter(({ choice }) => isBooked(choice.taskId));
    onBook({
      save: [...filled.save.filter((booking) => isPlanned(booking.task_id)), ...mine.flatMap(({ choice, days: looked }) => changeFor(looked, choice).save)],
      remove: [], texts: [...filled.texts.filter(isPlanned), ...mine.map(({ choice }) => choice.taskId)],
    }, saved());
  }

  function backToList() {
    setReturnTo(changing?.taskId);
    setChanging(null);
  }

  return (
    <Dialog open onOpenChange={(open) => {
      if (open) return;
      if (changing) backToList();
      else onClose();
    }}>
      {changing?.taskId ? (
        <BookingForm key={changing.taskId} week={week} start={changing} besides={without(changing.taskId)} onBook={(choice, looked) => {
          setChosen({ ...chosen, [choice.taskId]: { choice, days: looked } });
          setSkipped(skipped.filter((id) => id !== choice.taskId));
          backToList();
        }} />
      ) : (
        <DialogContent className="sm:max-w-md" onOpenAutoFocus={(event) => {
          const last = returnTo === undefined ? null : document.querySelector<HTMLElement>(`#visit-${CSS.escape(returnTo)}`);
          if (!last) return;
          event.preventDefault();
          last.focus({ preventScroll: true });
          // In view as a whole, since another day can put it further down.
          last.scrollIntoView({ block: "center" });
        }}>
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">{t("tasks.planBookAllTitle")}</DialogTitle>
            <DialogDescription className="sr-only">{t("tasks.planBookAllAria")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
            {carried.length > 0 && !isError && (
              <section className="space-y-1.5" aria-label={sameAgain} aria-busy={isPlaceholderData}>
                <h3 className="text-sm font-medium">{sameAgain}</h3>
                <ul className="space-y-1.5">{jobsOf(carried).map((job) => row(job, runLines(job)))}</ul>
              </section>
            )}
            {filled?.people && week.people.length > 1 && (
              <fieldset className="min-w-0 space-y-1.5">
                <legend className="text-sm font-medium">{t("tasks.planBookAllPeople")}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {week.people.map(({ id }) => {
                    const isOn = sharing.includes(id);
                    return (
                      <ChoiceChip key={id} chosen={isOn} aria-pressed={isOn} className="min-h-9 px-3 text-[13px]"
                        disabled={isOn && sharing.length === 1}
                        onClick={() => setPeople(isOn ? sharing.filter((other) => other !== id) : [...sharing, id])}>{nameOf(id)}</ChoiceChip>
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
                      {byDay.filter(([first]) => first.date === date).map((job) => row(job, job.length > 1 ? runLines(job) : [said(job[0]).join(", ")]))}
                    </ul>
                  </section>
                ))}
                {later.length > 0 && (
                  <section className="space-y-1.5" aria-label={weekAfter}>
                    <h3 className="text-sm font-medium">{weekAfter}</h3>
                    <ul className="space-y-1.5">{later.map((job) => row(job, runLines(job)))}</ul>
                  </section>
                )}
                {noRoom.length > 0 && (
                  <section className="space-y-1.5" aria-label={t("tasks.planNoRoom")}>
                    <h3 className="text-sm font-medium">{t("tasks.planNoRoom")}</h3>
                    <ul className="space-y-1.5">
                      {noRoom.map((task) => (
                        <li key={task.id}>
                          <button type="button" id={`visit-${task.id}`} onClick={() => setChanging({ taskId: task.id, from, planned: null })}
                            className="flex w-full items-center gap-2 rounded-md bg-app-inset px-3 py-2.5 text-left text-app-ink hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                            <span className="min-w-0 flex-1">
                              <span className="block break-words text-sm font-medium">{task.title}</span>
                              <DueLine task={task} today={week.today} />
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}
            <DialogFooter isPinned className="flex-col">
              {/* "Use this time" stood in the same place, and a double click on it isn't a yes to all of them. */}
              <Button type="submit" size="sm" disabled={isError || isPlaceholderData || visits.length === 0 || saving}
                onClick={(event) => { if (event.detail > 1) event.preventDefault(); }}>
                {visits.length === 1 ? t("tasks.planBookAllOne") : t("tasks.planBookAllMany", { count: visits.length })}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
