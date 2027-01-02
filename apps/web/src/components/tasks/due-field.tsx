"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import type { ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/provider";
import { getFormatter } from "@/lib/format/time";

import { DayGrid } from "./day-grid";
import { dayFromKey, dayInZone, dayKey, mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
import { useTaskClock, useZoneElsewhere } from "./task-clock";
import { dueOnDay, quickDueDays, sameDue } from "./task-due";
import type { TaskDue } from "./task-due";

/** Six weeks hold any month, so the calendar never changes height. */
const MONTH_CELLS = 6 * WEEK_DAYS;

function monthFrom(day: string, months: number): string {
  const date = dayFromKey(day);
  return dayKey(new Date(date.getFullYear(), date.getMonth() + months, 1));
}

/** Saved once, when it closes, so a day and then a time is one change. */
export function DueField({
  value,
  onCommit,
  defaultOpen = false,
  children,
}: {
  value: TaskDue | null;
  onCommit: (due: TaskDue | null) => void;
  defaultOpen?: boolean;
  /** What opens it. */
  children: ReactElement;
}) {
  const t = useT();
  const timeId = useId();
  const clock = useTaskClock();
  const zone = useZoneElsewhere();
  const today = dayInZone(clock.now, clock.timeZone);
  const [open, setOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState(value);
  const [month, setMonth] = useState(monthFrom(today, 0));

  const close = (due: TaskDue | null) => {
    setOpen(false);
    if (!sameDue(due, value)) onCommit(due);
  };
  const withTime = (day: string): TaskDue => ({ day, time: draft?.time ?? null });
  const firstCell = mondayOf(month);
  const days = Array.from({ length: MONTH_CELLS }, (_, index) => shiftDay(firstCell, index));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          close(draft);
          return;
        }
        setDraft(value);
        setMonth(monthFrom(value?.day ?? today, 0));
        setOpen(true);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="max-h-(--radix-popover-content-available-height) w-80 space-y-2 overflow-y-auto p-3" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap gap-1.5 [&>*]:grow">
          {quickDueDays(clock).map(({ label, day }) => (
            <Button key={label} type="button" variant="outline" size="sm" onClick={() => close(dueOnDay(day, draft?.time ?? null, clock))}>
              {t(label)}
            </Button>
          ))}
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("tasks.previousMonth")} onClick={() => setMonth(monthFrom(month, -1))}>
              <ChevronLeft strokeWidth={1.75} aria-hidden />
            </Button>
            <p aria-live="polite" className="text-sm font-medium first-letter:uppercase">
              {getFormatter(t.locale, undefined, { month: "long", year: "numeric" }).format(dayFromKey(month))}
            </p>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("tasks.nextMonth")} onClick={() => setMonth(monthFrom(month, 1))}>
              <ChevronRight strokeWidth={1.75} aria-hidden />
            </Button>
          </div>
          <DayGrid
            days={days}
            chosen={draft ? [draft.day] : []}
            today={today}
            onPick={(day) => setDraft(withTime(day))}
            isFaded={(day) => day.slice(0, 7) !== month.slice(0, 7)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor={timeId}>{t("tasks.dueTime")}</Label>
          <Input
            id={timeId}
            type="time"
            className="w-36"
            defaultValue={draft?.time ?? ""}
            onChange={(event) => {
              // While an hour is being retyped the field reads as empty.
              if (event.target.validity.badInput) return;
              setDraft({ day: draft?.day ?? today, time: event.target.value || null });
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              close(draft);
            }}
          />
          <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => close(draft)}>{t("tasks.dueDone")}</Button>
        </div>
        {zone && <p className="text-sm text-app-muted">{zone}</p>}
        {value && (
          <Button type="button" variant="ghost" size="sm" className="-ml-1 px-2 text-app-muted" onClick={() => close(null)}>
            {t("tasks.removeDate")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
