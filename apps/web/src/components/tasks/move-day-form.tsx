"use client";

import { Clock, Repeat, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";

import { BookingDaysGrid } from "./booking-days-grid";
import { areAllOff, bookedOn, hasWork, useBookingDays, useDayMove } from "./planner-data";
import type { BookingChange, DayMove, PlannerWeek } from "./planner-data";
import { EachName, WarningLine } from "./planner-views";

const EVERYBODY = "everybody";

/** Moves everything on one day, or gives one person's day to somebody else, showing where each visit lands first. */
export function MoveDayForm({ week: opened, dates, people, saving, onMove }: {
  week: PlannerWeek;
  /** The day to move. Of several, it is chosen here. */
  dates: string[];
  /** Whose visits, when it was opened from their row. They all have the same ones. */
  people?: string[];
  saving: boolean;
  onMove: (change: BookingChange, message: string) => void;
}) {
  const t = useT();
  const shown = useBookingDays(opened);
  const week = shown.all;
  const [date, setDate] = useState(dates[0]);
  const bookings = bookedOn(opened, date);
  const busy = opened.people.filter(({ id }) => (people?.includes(id) ?? true) && bookings.some((booking) => booking.assignee_id === id));
  const isOnePerson = busy.length === 1 && (people !== undefined || bookings.every((booking) => booking.assignee_id !== null));
  const [person, setPerson] = useState(isOnePerson ? busy[0].id : undefined);
  const [giveTo, setGiveTo] = useState<string>();
  const [to, setTo] = useState<string>();
  const [text, setText] = useState(true);
  const { data: move, isError, isPlaceholderData, refetch } = useDayMove({ from: date, to, person: person ?? people?.[0], give_to: giveTo });

  const nameOf = (id: string | undefined) => week.people.find((candidate) => candidate.id === id)?.name ?? t("tasks.teammate");
  const going = giveTo ?? person;
  /** Nobody is named on a visit when only those chosen above go to it. */
  const namesOn = (ids: string[]) =>
    (week.people.length === 1 || ids.every((id) => (going ? id === going : people?.includes(id))) ? [] : ids.map(nameOf));
  const working = week.people.filter(({ id }) => (going ? id === going : busy.some((candidate) => candidate.id === id)));
  /** The time a visit has now, when it has to change. */
  const timeBefore = (visit: { task_id: string; start: string; end: string }) => {
    const before = bookings.filter((booking) => booking.task_id === visit.task_id);
    if (before.length === 0 || before.some((booking) => booking.start === visit.start && booking.end === visit.end)) return null;
    return formatWallTimes(before[0].start, before[0].end, t.locale);
  };
  /** The ones to look at come first: another time, then something wrong or nobody going. */
  const rank = (visit: DayMove["visits"][number]) => {
    if (timeBefore(visit)) return 0;
    return visit.warning || visit.assignee_ids.length === 0 ? 1 : 2;
  };
  const visits = (move?.visits ?? []).toSorted((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b));
  /** The day marked in the grid isn't said again. A visit it has no room for goes to another, maybe past the days on screen. */
  const isElsewhere = visits.some((visit) => visit.date !== move?.to || !week.days.includes(visit.date));
  const isReady = move !== undefined && !isPlaceholderData && move.save.length + move.remove.length > 0;

  function title() {
    if (!people) return t("tasks.planMoveDayTitle", { day: formatWallDay(date, t.locale) });
    return isOnePerson ? t("tasks.planMoveVisitsTitle", { name: nameOf(people[0]) }) : t("tasks.planMoveVisits");
  }

  function submit() {
    if (!move || !isReady) return;
    const last = move.visits.at(-1)?.date ?? move.to;
    const first = move.visits.at(0)?.date ?? move.to;
    onMove({
      save: move.save, remove: move.remove,
      ...(text ? { texts: move.texts } : { reminders: move.texts.map((task_id) => ({ task_id, on: false })) }),
    }, giveTo
      ? t("tasks.planGiven", { name: nameOf(giveTo) })
      : t("tasks.planMoved", { when: first === last ? formatScheduleDay(first, t.locale) : formatWallDays(first, last, t.locale) }));
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">
          {title()}
        </DialogTitle>
        {people && !isOnePerson && <p className="text-sm"><EachName people={busy} /></p>}
        {people && dates.length === 1 && <p className="text-sm text-app-muted first-letter:uppercase">{formatWallDay(date, t.locale)}</p>}
        <DialogDescription className="sr-only">{t("tasks.planMoveAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {dates.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="move-from">{t("tasks.planMoveFrom")}</Label>
            <SimpleSelect id="move-from" value={date} options={dates.map((day) => ({ value: day, label: formatWallDay(day, t.locale) }))}
              onValueChange={(day) => { setDate(day); setTo(undefined); }} />
          </div>
        )}
        <div className="grid gap-3 min-[360px]:grid-flow-col min-[360px]:auto-cols-fr empty:hidden">
          {!people && !isOnePerson && busy.length > 0 && (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="move-whose">{t("tasks.planWhose")}</Label>
              <SimpleSelect id="move-whose" value={person ?? EVERYBODY} options={[
                { value: EVERYBODY, label: t("tasks.planEverybody") }, ...busy.map(({ id }) => ({ value: id, label: nameOf(id) })),
              ]} onValueChange={(id) => { setPerson(id === EVERYBODY ? undefined : id); setGiveTo(undefined); }} />
            </div>
          )}
          {person !== undefined && going !== undefined && week.people.length > 1 && (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="move-who-goes">{t("tasks.planWhoGoes")}</Label>
              <SimpleSelect id="move-who-goes" value={going} onValueChange={(id) => setGiveTo(id === person ? undefined : id)}
                options={[person, ...week.people.flatMap(({ id }) => (id === person ? [] : [id]))].map((id) => ({ value: id, label: nameOf(id) }))} />
            </div>
          )}
        </div>
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="sr-only">{t("tasks.planDays")}</legend>
          <BookingDaysGrid shown={shown} chosen={move ? [to ?? move.to] : []} today={week.today} onPick={setTo}
            isOff={(day) => areAllOff(working, day)}
            isBooked={(day) => hasWork(week, working.map(({ id }) => id), day)}
            isDisabled={(day) => day < week.today || (day === date && !giveTo) || (move?.full?.includes(day) ?? false)} />
        </fieldset>
        {isError && <LoadError variant="inline" onRetry={() => void refetch()} />}
        {!move && !isError && <ListSkeleton rows={bookings.length} />}
        {move && !isError && (
          <ul aria-label={t("tasks.planNewTimes")} aria-busy={isPlaceholderData} className="space-y-1.5">
            {visits.map((visit, index) => (
              <li key={`${visit.task_id}/${visit.date}/${visit.start}`} className="space-y-1.5">
                {isElsewhere && visit.date !== visits[index - 1]?.date && (
                  <h3 className="pt-2 text-sm font-medium first-letter:uppercase">{formatScheduleDay(visit.date, t.locale)}</h3>
                )}
                <div className="rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
                  <p className="break-words text-sm font-medium">{visit.title}</p>
                  <p className="text-[13px] text-app-muted tabular-nums">
                    {[formatWallTimes(visit.start, visit.end, t.locale), ...namesOn(visit.assignee_ids)].join(", ")}
                    {week.tasks.find((task) => task.id === visit.task_id)?.repeats &&
                      <Repeat className="ml-1 inline size-3 align-[-1px]" strokeWidth={2} role="img" aria-label={t("tasks.repeats")} />}
                  </p>
                  {visit.assignee_ids.length === 0 && (
                    <p className="mt-0.5 flex items-start gap-1 text-[13px]">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
                      {t("tasks.planNobody")}
                    </p>
                  )}
                  {timeBefore(visit) && (
                    <p className="mt-0.5 flex items-start gap-1 text-[13px] font-medium tabular-nums">
                      <Clock className="mt-0.5 size-3 shrink-0" strokeWidth={2} aria-hidden />
                      {t("tasks.planWas", { time: timeBefore(visit) ?? "" })}
                    </p>
                  )}
                  {visit.warning && <WarningLine warning={visit.warning} />}
                </div>
              </li>
            ))}
            {move.visits.length === 0 && <li className="text-sm text-app-muted">{t("tasks.planMoveNone")}</li>}
          </ul>
        )}
        <DialogFooter isPinned className="flex-col">
          {move && move.texts.length > 0 && (
            <label className="mr-auto flex min-h-9 items-center gap-2 text-sm">
              <Checkbox checked={text} onCheckedChange={(checked) => setText(checked === true)} />
              {t("tasks.planTextCustomers")}
            </label>
          )}
          <Button type="submit" size="sm" disabled={!isReady || saving}>
            {giveTo ? t("tasks.planGiveTo", { name: nameOf(giveTo) }) : t("tasks.planMove")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
