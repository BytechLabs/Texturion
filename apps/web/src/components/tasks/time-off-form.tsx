"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDays } from "@/lib/format/time";

import { BookingDaysGrid } from "./booking-days-grid";
import { daysPicked, useBookingDays } from "./planner-data";
import type { PlannerWeek, TimeOff } from "./planner-data";

/** The days somebody is away: press one, or the first and the last. */
export function TimeOffForm({ week, personId, saving, onSave, onRemove, onHours }: {
  week: PlannerWeek;
  personId: string;
  saving: boolean;
  onSave: (from: string, to: string) => void;
  onRemove: (off: TimeOff) => void;
  /** Absent for somebody who can't change people's hours. */
  onHours?: () => void;
}) {
  const t = useT();
  const shown = useBookingDays(week);
  const [picked, setPicked] = useState<string[]>([]);
  const person = week.people.find(({ id }) => id === personId);
  const days = shown.all.people.find(({ id }) => id === personId)?.days ?? {};
  const label = ({ from, to }: Pick<TimeOff, "from" | "to">) =>
    (from === to ? formatScheduleDay(from, t.locale) : formatWallDays(from, to, t.locale));
  const [from] = picked;
  const to = picked.at(-1);

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t("tasks.planTimeOffTitle", { name: person?.name ?? t("tasks.teammate") })}</DialogTitle>
        <DialogDescription>{t("tasks.planTimeOffHint")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <BookingDaysGrid shown={shown} chosen={picked} today={week.today}
          onPick={(day) => setPicked((current) => daysPicked(current, day))}
          isFaded={(day) => days[day]?.off ?? false} isDisabled={(day) => day < week.today} />
      </div>
      {person && person.time_off.length > 0 && (
        <ul aria-label={t("tasks.planTimeOff")} className="space-y-1">
          {person.time_off.map((off) => (
            <li key={off.id} className="flex items-center justify-between gap-2 rounded-md bg-app-tint pl-3 text-sm text-app-ink">
              <span className="tabular-nums">{label(off)}</span>
              <Button variant="ghost" size="icon" disabled={saving} aria-label={t("tasks.planTimeOffRemove", { days: label(off) })}
                onClick={() => onRemove(off)}><X strokeWidth={1.75} aria-hidden /></Button>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter className="gap-2 sm:justify-between">
        {onHours
          ? <Button variant="ghost" size="sm" disabled={saving} onClick={onHours}>{t("tasks.planWeeklyHours")}</Button>
          : <span />}
        <Button size="sm" disabled={saving || !from || !to} onClick={() => { if (from && to) onSave(from, to); }}>
          {from && to ? t("tasks.planTimeOffSave", { days: label({ from, to }) }) : t("common.save")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
