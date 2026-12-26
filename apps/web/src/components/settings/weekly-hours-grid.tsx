"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { formatWallWeekday } from "@/lib/format/time";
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
 * Deliberately stateless: the caller owns `days` and decides what saving
 * means, because the workspace saves through the company route and a line
 * saves through its own. The grid only knows how to show a week.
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
  const t = useT();
  return (
    <div className="space-y-3">
      {days.map((day) => {
        const weekdayIndex = WEEKDAY_ORDER.indexOf(day.weekday) + 1;
        const label = formatWallWeekday(`2024-01-0${weekdayIndex}`, t.locale);
        return (
          <div
            key={day.weekday}
            className="flex flex-wrap items-center gap-3 border-b border-border-subtle pb-3 last:border-b-0 last:pb-0"
          >
            <div className="flex min-w-[9.5rem] items-center gap-2.5">
              <Switch
                id={`${idPrefix}-${day.weekday}`}
                checked={day.enabled}
                disabled={disabled}
                onCheckedChange={(enabled) => onChange(day.weekday, { enabled })}
              />
              <Label htmlFor={`${idPrefix}-${day.weekday}`} className="text-sm capitalize">
                {label}
              </Label>
            </div>
            {day.enabled ? (
              <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
                <Input
                  type="time"
                  aria-label={t("settingsMore.hoursOpenAria", { day: label })}
                  value={day.open}
                  disabled={disabled}
                  onChange={(e) => onChange(day.weekday, { open: e.target.value })}
                  className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                />
                <span className="text-muted-foreground">
                  {t("settingsMore.quietTo")}
                </span>
                <Input
                  type="time"
                  aria-label={t("settingsMore.hoursCloseAria", { day: label })}
                  value={day.close}
                  disabled={disabled}
                  onChange={(e) => onChange(day.weekday, { close: e.target.value })}
                  className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                />
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">
                {closedLabel ?? t("settingsMore.hoursClosed")}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
