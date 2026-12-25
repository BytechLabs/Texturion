"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallTimes } from "@/lib/format/time";

import { tasksToBook, useFilledWeek } from "./planner-data";
import type { BookingChange, PlannerWeek } from "./planner-data";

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
        {filled && !isError && filled.visits.length > 0 && (
          <ul aria-label={t("tasks.planBookAllVisits")} aria-busy={isPlaceholderData} className="space-y-1.5">
            {filled.visits.map((visit) => (
              <li key={visit.task_id}>
                <label className="flex items-start gap-2.5 rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
                  <Checkbox className="mt-0.5" checked={isBooked(visit.task_id)} onCheckedChange={(checked) =>
                    setSkipped(checked === true ? skipped.filter((id) => id !== visit.task_id) : [...skipped, visit.task_id])} />
                  <span className="min-w-0">
                    <span className="block text-[13px] text-app-muted tabular-nums">
                      {[formatScheduleDay(visit.date, t.locale), formatWallTimes(visit.start, visit.end, t.locale)].join(", ")}
                    </span>
                    <span className="block break-words text-sm font-medium">{visit.title}</span>
                    {week.people.length > 1 && (
                      <span className="block text-[13px] text-app-muted">{visit.assignee_ids.map(nameOf).join(", ")}</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {filled && !isError && filled.left > 0 && (
          <p className="text-sm text-app-muted">{t(filled.left === 1 ? "tasks.planNoRoomOne" : "tasks.planNoRoomMany", { count: filled.left })}</p>
        )}
        {texts.length > 0 && (
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <Checkbox checked={text} onCheckedChange={(checked) => setText(checked === true)} />
            {t("tasks.planTextBooked")}
          </label>
        )}
        <DialogFooter>
          <Button type="submit" size="sm" disabled={isError || isPlaceholderData || visits.length === 0 || saving}>
            {visits.length === 1 ? t("tasks.planBookAllOne") : t("tasks.planBookAllMany", { count: visits.length })}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
