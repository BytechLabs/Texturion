"use client";

import { useT } from "@/i18n/provider";
import { formatShortWeekday, formatWallDay } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { WEEK_DAYS } from "./day-keys";

/** Whole weeks of days to pick from. `days` starts on a Monday. */
export function DayGrid({
  days,
  chosen,
  today,
  onPick,
  isFaded,
  isAway,
  isDisabled,
}: {
  days: readonly string[];
  chosen: readonly string[];
  today: string;
  onPick: (day: string) => void;
  isFaded: (day: string) => boolean;
  /** Drawn like a day off in the planner. */
  isAway?: (day: string) => boolean;
  isDisabled?: (day: string) => boolean;
}) {
  const { locale } = useT();
  return (
    <div className="grid grid-cols-7 gap-1 text-center">
      {days.slice(0, WEEK_DAYS).map((day) => (
        <span key={day} aria-hidden className="text-xs text-app-muted">{formatShortWeekday(day, locale)}</span>
      ))}
      {days.map((day) => {
        const on = chosen.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            aria-current={day === today ? "date" : undefined}
            aria-label={formatWallDay(day, locale)}
            disabled={isDisabled?.(day)}
            onClick={() => onPick(day)}
            className={cn(
              "h-9 rounded-app-ctrl text-sm md:h-8 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35",
              on ? "bg-primary text-primary-foreground" : "hover:bg-app-hover",
              !on && day === today && "bg-app-inset",
              !on && isAway?.(day) && "app-hatch",
              !on && isFaded(day) && "text-app-muted",
            )}
          >
            {Number(day.slice(-2))}
          </button>
        );
      })}
    </div>
  );
}
