"use client";

import { useState } from "react";

import { WeeklyHoursGrid } from "@/components/settings/weekly-hours-grid";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import type { BusinessHours } from "@/lib/api/types";
import { toBusinessHours, toFormState, usualWeek } from "@/lib/settings/business-hours-form";

import type { PlannerPerson } from "./planner-data";

export function WorkingHoursForm({ person, saving, onSave }: {
  person: PlannerPerson;
  saving: boolean;
  onSave: (hours: BusinessHours | null) => void;
}) {
  const t = useT();
  const [days, setDays] = useState(() =>
    Object.values(person.hours).some(Boolean) ? toFormState(person.hours) : usualWeek());
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("tasks.planHoursTitle", { name: person.name ?? t("tasks.teammate") })}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks.planHoursAria")}</DialogDescription>
      </DialogHeader>
      <WeeklyHoursGrid days={days} disabled={saving} idPrefix={`person-hours-${person.id}`} closedLabel={t("tasks.planNeverWorks")}
        onChange={(weekday, patch) => setDays((current) =>
          current.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)))} />
      <DialogFooter className="gap-2 sm:justify-between">
        {person.own_hours
          ? <Button variant="ghost" size="sm" disabled={saving} onClick={() => onSave(null)}>{t("tasks.planCompanyHours")}</Button>
          : <span />}
        <Button size="sm" disabled={saving} onClick={() => onSave(toBusinessHours(days))}>{t("common.save")}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
