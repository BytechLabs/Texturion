"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchablePicker } from "@/components/ui/searchable-picker";
import { useT } from "@/i18n/provider";
import { formatShortWeekday, formatWallDay } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { WEEK_DAYS } from "./day-keys";
import { addMinutes, minutesBetween, nextWorkingDay, usualTimes } from "./planner-data";
import type { BookingChoice, PlannerBooking, PlannerWeek } from "./planner-data";

export interface BookingStart {
  taskId?: string;
  assigneeId?: string;
  /** The day pressed. Without one, the first day with time left from `from` on. */
  date?: string;
  from?: string;
  booking?: PlannerBooking;
}

const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

/** Who a booking starts with: the row it was made in, else the people on the task, else the only person there is. */
function likelyPeople(week: PlannerWeek, start: BookingStart): string[] {
  if (start.assigneeId) return [start.assigneeId];
  const known = new Set(week.people.map((person) => person.id));
  const assigned = week.tasks.find((task) => task.id === start.taskId)?.assignee_ids.filter((id) => known.has(id)) ?? [];
  if (assigned.length > 0) return assigned;
  return week.people.length === 1 ? [week.people[0].id] : [];
}

export function BookingForm({ week, start, saving, onBook, onRemove, onOpenTask }: {
  week: PlannerWeek;
  start: BookingStart;
  saving: boolean;
  /** `taskId` is what was typed when it's a new task. */
  onBook: (choice: BookingChoice) => void;
  onRemove: (bookings: PlannerBooking[]) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const t = useT();
  const editing = start.booking;
  const [taskId, setTaskId] = useState(editing?.task_id ?? start.taskId ?? "");
  const [people, setPeople] = useState(() => (editing ? [editing.assignee_id] : likelyPeople(week, start)));
  const [dates, setDates] = useState(() =>
    [editing?.date ?? start.date ?? nextWorkingDay(week, people[0], start.from ?? week.today)]);
  const [typedTimes, setTypedTimes] = useState(editing ? { start: editing.start, end: editing.end } : null);

  const task = week.tasks.find((candidate) => candidate.id === taskId);
  const times = typedTimes ?? usualTimes(week, task, people[0] ?? week.people[0]?.id, dates);
  const everyBooking = week.bookings.filter((booking) => booking.task_id === taskId);
  const chosen = week.people.filter((person) => people.includes(person.id));
  const ready = taskId !== "" && people.length > 0 && dates.length > 0 && times.start !== "" && times.end !== "" &&
    times.start !== times.end;

  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{start.taskId || editing ? task?.title : t("tasks.planBookTask")}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks.planFormAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        if (ready) onBook({ taskId, assigneeIds: people, dates: dates.toSorted(), ...times });
      }}>
        {!start.taskId && !editing && (
          <div className="space-y-1.5">
            <Label htmlFor="booking-task">{t("tasks.columnTask")}</Label>
            <SearchablePicker id="booking-task" value={taskId} onValueChange={(value) => {
              setTaskId(value);
              if (!start.assigneeId) setPeople(likelyPeople(week, { taskId: value }));
            }} allowCustom openAtStart placeholder={t("tasks.planTaskPlaceholder")} searchPlaceholder={t("tasks.planTaskSearch")}
              options={week.tasks.filter((candidate) => !candidate.done).toSorted((a, b) => Number(a.booked) - Number(b.booked))
                .map((candidate) => ({ value: candidate.id, label: candidate.title }))} />
          </div>
        )}
        {week.people.length > 1 && (
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">{t("tasks.planWho")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {week.people.map((person) => (
                <ChoiceChip key={person.id} chosen={people.includes(person.id)} aria-pressed={people.includes(person.id)}
                  className="min-h-9 px-3 text-[13px]" onClick={() => setPeople(toggled(people, person.id))}>
                  {person.name ?? t("tasks.teammate")}
                </ChoiceChip>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">{t("tasks.planDays")}</legend>
          <div className="grid grid-cols-7 gap-1 text-center">
            {week.days.slice(0, WEEK_DAYS).map((date) => (
              <span key={date} aria-hidden className="text-xs text-app-muted">{formatShortWeekday(date, t.locale)}</span>
            ))}
            {week.days.map((date) => {
              const on = dates.includes(date);
              const everyoneOff = chosen.length > 0 && chosen.every((person) => person.days[date]?.off);
              return (
                <button key={date} type="button" aria-pressed={on} aria-label={formatWallDay(date, t.locale)}
                  disabled={date < week.today && !on && date !== start.date}
                  onClick={() => setDates(toggled(dates, date))}
                  className={cn(
                    "h-10 rounded-app-ctrl text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35",
                    on ? "bg-primary text-primary-foreground" : "bg-app-inset hover:bg-app-hover",
                    !on && everyoneOff && "text-app-muted",
                  )}>
                  {Number(date.slice(-2))}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="booking-start">{t("tasks.planFrom")}</Label>
            <Input id="booking-start" type="time" required value={times.start} onChange={(event) => {
              const next = event.target.value;
              // The length stays the same when the start moves.
              setTypedTimes({ start: next, end: next && times.start && times.end ? addMinutes(next, minutesBetween(times.start, times.end)) : times.end });
            }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="booking-end">{t("tasks.planTo")}</Label>
            <Input id="booking-end" type="time" required value={times.end}
              onChange={(event) => setTypedTimes({ start: times.start, end: event.target.value })} />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-1">
            {task && <Button type="button" variant="ghost" size="sm" onClick={() => onOpenTask(task.id)}>{t("tasks.planOpenTask")}</Button>}
            {editing && <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => onRemove([editing])}>
              {t("tasks.planRemove")}
            </Button>}
            {editing && everyBooking.length > 1 && <Button type="button" variant="ghost" size="sm" disabled={saving}
              onClick={() => onRemove(everyBooking)}>{t("tasks.planRemoveAll", { count: everyBooking.length })}</Button>}
          </div>
          <Button type="submit" size="sm" disabled={!ready || saving}>{editing ? t("common.save") : t("tasks.planBook")}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
