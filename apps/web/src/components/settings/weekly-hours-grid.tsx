"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { formatWallTimes, formatWallWeekday } from "@/lib/format/time";
import { WEEKDAY_ORDER } from '@/lib/settings/business-hours-form';
import type { DayFormState } from '@/lib/settings/business-hours-form';

/**
 * The seven-row week, extracted so the workspace's hours and a single line's
 * hours (#307) are edited by ONE control rather than two that drift.
 *
 * This was inline in the away-reply settings page. Copying it for the
 * per-number dialog would have produced a second grid with its own idea of
 * what "closed" looks like, and the two would have diverged the first time
 * either was touched — the #437 failure, in miniature.
 *
 * The caller owns `days` and decides what saving means, because the workspace
 * saves through the company route and a line saves through its own. The grid
 * only knows how to show a week: a line for each day, with the two times
 * behind the hours, so the one day that differs can be seen.
 */
export function WeeklyHoursGrid({
  days,
  disabled,
  idPrefix,
  closedLabel,
  onChange,
}: {
  days: DayFormState[];
  disabled: boolean;
  /** Unique per instance: two grids on one page would otherwise share ids. */
  idPrefix: string;
  /** What a day off is called, when the week is a person's and not the business's. */
  closedLabel?: string;
  onChange: (weekday: string, patch: Partial<DayFormState>) => void;
}) {
  return (
    <div className="divide-y divide-border-subtle">
      {days.map((day) => (
        <DayRow key={day.weekday} day={day} disabled={disabled} id={`${idPrefix}-${day.weekday}`} closedLabel={closedLabel}
          onChange={(patch) => onChange(day.weekday, patch)} />
      ))}
    </div>
  );
}

function DayRow({ day, disabled, id, closedLabel, onChange }: {
  day: DayFormState;
  disabled: boolean;
  id: string;
  closedLabel: string | undefined;
  onChange: (patch: Partial<DayFormState>) => void;
}) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const label = formatWallWeekday(`2024-01-0${WEEKDAY_ORDER.indexOf(day.weekday) + 1}`, t.locale);
  const hours = day.open && day.close ? formatWallTimes(day.open, day.close, t.locale) : "";
  const Chevron = isOpen ? ChevronUp : ChevronDown;
  return (
    <div className="py-1">
      <div className="flex min-h-11 items-center gap-2.5">
        <Switch id={id} checked={day.enabled} disabled={disabled} onCheckedChange={(enabled) => onChange({ enabled })} />
        <Label htmlFor={id} className="flex-1 text-sm capitalize">{label}</Label>
        {day.enabled ? (
          <button type="button" disabled={disabled} aria-expanded={isOpen} aria-label={`${label}, ${hours}`}
            onClick={() => setIsOpen(!isOpen)}
            className="flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm tabular-nums hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
            {!isOpen && hours}
            <Chevron className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
          </button>
        ) : (
          <span className="px-3 text-sm text-muted-foreground">{closedLabel ?? t("settingsMore.hoursClosed")}</span>
        )}
      </div>
      {day.enabled && isOpen && (
        <div className="flex items-center gap-2 pb-2 text-sm">
          <Input type="time" aria-label={t("settingsMore.hoursOpenAria", { day: label })} value={day.open} disabled={disabled}
            onChange={(e) => onChange({ open: e.target.value })} className="min-w-0 flex-1" />
          <span className="text-muted-foreground">{t("settingsMore.quietTo")}</span>
          <Input type="time" aria-label={t("settingsMore.hoursCloseAria", { day: label })} value={day.close} disabled={disabled}
            onChange={(e) => onChange({ close: e.target.value })} className="min-w-0 flex-1" />
        </div>
      )}
    </div>
  );
}
