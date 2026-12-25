"use client";

import { TriangleAlert } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";

import { BookingDaysGrid } from "./booking-days-grid";
import { bookedOn, useBookingDays, useDayMove, warningText } from "./planner-data";
import type { BookingChange, PlannerWeek } from "./planner-data";

/** Moves everything on one day, or gives one person's day to somebody else, showing where each visit lands first. */
export function MoveDayForm({ week: opened, date, saving, onMove }: {
  week: PlannerWeek;
  date: string;
  saving: boolean;
  onMove: (change: BookingChange, message: string) => void;
}) {
  const t = useT();
  const shown = useBookingDays(opened);
  const week = shown.all;
  const bookings = bookedOn(opened, date);
  const busy = opened.people.filter((person) => bookings.some((booking) => booking.assignee_id === person.id));
  const isOnePerson = busy.length === 1 && bookings.every((booking) => booking.assignee_id !== null);
  // Somebody who is off that day is why the day is being moved.
  const away = busy.filter(({ days }) => days[date]?.off);
  const [likely] = isOnePerson ? busy : away;
  const [person, setPerson] = useState(isOnePerson || (away.length === 1 && busy.length > 1) ? likely.id : undefined);
  const [giveTo, setGiveTo] = useState<string>();
  const [to, setTo] = useState<string>();
  const [text, setText] = useState(true);
  const { data: move, isError, isPlaceholderData, refetch } = useDayMove({ from: date, to, person, give_to: giveTo });

  const nameOf = (id: string | undefined) => week.people.find((candidate) => candidate.id === id)?.name ?? t("tasks.teammate");
  const going = giveTo ?? person;
  const working = week.people.filter(({ id }) => (going ? id === going : busy.some((candidate) => candidate.id === id)));
  const isReady = move !== undefined && !isPlaceholderData && move.save.length + move.remove.length > 0;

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
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">{t("tasks.planMoveDayTitle", { day: formatWallDay(date, t.locale) })}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks.planMoveAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {!isOnePerson && busy.length > 0 && (
          <Choices legend={t("tasks.planWhose")} chosen={person} onChoose={(id) => { setPerson(id); setGiveTo(undefined); }}
            options={[{ id: undefined, name: t("tasks.planEverybody") }, ...busy.map(({ id }) => ({ id, name: nameOf(id) }))]} />
        )}
        {person !== undefined && week.people.length > 1 && (
          <Choices legend={t("tasks.planWhoGoes")} chosen={going} onChoose={(id) => setGiveTo(id === person ? undefined : id)}
            options={[person, ...week.people.flatMap(({ id }) => (id === person ? [] : [id]))].map((id) => ({ id, name: nameOf(id) }))} />
        )}
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="sr-only">{t("tasks.planDays")}</legend>
          <BookingDaysGrid shown={shown} chosen={move ? [to ?? move.to] : []} today={week.today} onPick={setTo}
            isFaded={(day) => working.length > 0 && working.every(({ days }) => days[day]?.off ?? false)}
            isDisabled={(day) => day < week.today || (day === date && !giveTo)} />
        </fieldset>
        {isError && <LoadError variant="inline" onRetry={() => void refetch()} />}
        {!move && !isError && <ListSkeleton rows={bookings.length} />}
        {move && !isError && (
          <ul aria-label={t("tasks.planNewTimes")} aria-busy={isPlaceholderData} className="space-y-1.5">
            {move.visits.map((visit) => (
              <li key={`${visit.task_id}/${visit.date}/${visit.start}`} className="rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
                <p className="text-[13px] text-app-muted tabular-nums">
                  {[formatScheduleDay(visit.date, t.locale), formatWallTimes(visit.start, visit.end, t.locale)].join(", ")}
                </p>
                <p className="break-words text-sm font-medium">{visit.title}</p>
                {visit.assignee_ids.length > 0 && week.people.length > 1 && (
                  <p className="text-[13px] text-app-muted">{visit.assignee_ids.map(nameOf).join(", ")}</p>
                )}
                {visit.warning && (
                  <p className="mt-0.5 flex items-start gap-1 text-[13px]">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
                    {warningText(visit.warning, t)}
                  </p>
                )}
              </li>
            ))}
            {move.visits.length === 0 && <li className="text-sm text-app-muted">{t("tasks.planMoveNone")}</li>}
          </ul>
        )}
        {move && move.texts.length > 0 && (
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <Checkbox checked={text} onCheckedChange={(checked) => setText(checked === true)} />
            {t("tasks.planTextCustomers")}
          </label>
        )}
        <DialogFooter>
          <Button type="submit" size="sm" disabled={!isReady || saving}>
            {giveTo ? t("tasks.planGiveTo", { name: nameOf(giveTo) }) : t("tasks.planMove")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function Choices<T extends string | undefined>({ legend, options, chosen, onChoose }: {
  legend: string;
  options: { id: T; name: string }[];
  chosen: T;
  onChoose: (id: T) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(({ id, name }) => (
          <ChoiceChip key={id ?? "everybody"} chosen={id === chosen} aria-pressed={id === chosen}
            className="min-h-9 px-3 text-[13px]" onClick={() => onChoose(id)}>{name}</ChoiceChip>
        ))}
      </div>
    </fieldset>
  );
}
