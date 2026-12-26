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
  isOff,
  isDisabled,
}: {
  days: readonly string[];
  chosen: readonly string[];
  today: string;
  onPick: (day: string) => void;
  /** In another month than the one on screen. */
  isFaded?: (day: string) => boolean;
  /** Striped like a day off in the planner. */
  isOff?: (day: string) => boolean;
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
              !on && isFaded?.(day) && "text-app-muted",
              !on && isOff?.(day) && "app-hatch",
              !on && day === today && "ring-[1.5px] ring-inset ring-app-ink",
            )}
          >
            {Number(day.slice(-2))}
          </button>
        );
      })}
    </div>
  );
}
