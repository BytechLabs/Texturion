"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDays } from "@/lib/format/time";

import { BookingDaysGrid } from "./booking-days-grid";
import { daysPicked, hasWork, useBookingDays } from "./planner-data";
import type { PlannerPerson, PlannerWeek, TimeOff } from "./planner-data";

/** The days somebody is away: press one, or the first and the last. */
export function TimeOffForm({ week, people, startWith, saving, onSave, onRemove, onHours }: {
  week: PlannerWeek;
  /** Whose days off can be changed here: everybody's, or only one's own. */
  people: PlannerPerson[];
  startWith: string | undefined;
  saving: boolean;
  onSave: (person: PlannerPerson, from: string, to: string) => void;
  onRemove: (person: PlannerPerson, off: TimeOff) => void;
  /** Absent for somebody who can't change people's hours. */
  onHours?: (person: PlannerPerson) => void;
}) {
  const t = useT();
  const shown = useBookingDays(week);
  const [picked, setPicked] = useState<string[]>([]);
  const [chosen, setChosen] = useState(startWith);
  const person = people.find(({ id }) => id === chosen) ?? people[0];
  const { days } = shown.all.people.find(({ id }) => id === person.id) ?? person;
  const coming = person.time_off.filter((off) => off.to >= week.today);
  const label = ({ from, to }: Pick<TimeOff, "from" | "to">) =>
    (from === to ? formatScheduleDay(from, t.locale) : formatWallDays(from, to, t.locale));
  const [from] = picked;
  const to = picked.at(-1);

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t("tasks.planTimeOff")}</DialogTitle>
        <DialogDescription>{t("tasks.planTimeOffHint")}</DialogDescription>
      </DialogHeader>
      {people.length > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="time-off-who">{t("tasks.planWho")}</Label>
          <SimpleSelect id="time-off-who" value={person.id} onValueChange={(id) => { setChosen(id); setPicked([]); }}
            options={people.map(({ id, name }) => ({ value: id, label: name ?? t("tasks.teammate") }))} />
        </div>
      )}
      <div className="space-y-1.5">
        <BookingDaysGrid shown={shown} chosen={picked} today={week.today}
          onPick={(day) => setPicked((current) => daysPicked(current, day))}
          isOff={(day) => days[day]?.off ?? false} isBooked={(day) => hasWork(shown.all, [person.id], day)} isDisabled={(day) => day < week.today} />
      </div>
      {coming.length > 0 && (
        <ul aria-label={t("tasks.planTimeOff")} className="space-y-1">
          {coming.map((off) => (
            <li key={off.id} className="app-hatch flex items-center justify-between gap-2 rounded-md pl-1.5 text-sm text-app-ink">
              <span className="rounded-md bg-app-inset px-1.5 py-1 tabular-nums">{label(off)}</span>
              <Button variant="ghost" size="icon" disabled={saving} aria-label={t("tasks.planTimeOffRemove", { days: label(off) })}
                onClick={() => onRemove(person, off)}><Trash2 strokeWidth={1.75} aria-hidden /></Button>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter className="gap-2 sm:justify-between">
        {onHours
          ? <Button variant="ghost" size="sm" disabled={saving} onClick={() => onHours(person)}>{t("tasks.planWeeklyHours")}</Button>
          : <span />}
        <Button size="sm" disabled={saving || !from || !to} onClick={() => { if (from && to) onSave(person, from, to); }}>
          {from && to ? t("tasks.planTimeOffSave", { days: label({ from, to }) }) : t("common.save")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
