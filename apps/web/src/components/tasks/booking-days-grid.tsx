"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { formatWallDays } from "@/lib/format/time";

import { DayGrid } from "./day-grid";
import type { useBookingDays } from "./planner-data";

/** Two weeks of days with arrows to the ones before and after. */
export function BookingDaysGrid({ shown: { days, earlier, later, retry }, ...grid }: {
  shown: ReturnType<typeof useBookingDays>;
} & Omit<React.ComponentProps<typeof DayGrid>, "days">) {
  const t = useT();
  return (
    <>
      <div className="flex items-center gap-1">
        <span className="flex-1 text-sm font-medium tabular-nums" aria-live="polite">
          {formatWallDays(days[0], days.at(-1) ?? days[0], t.locale)}
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={t("tasks.planEarlier")} disabled={!earlier} onClick={earlier}>
          <ChevronLeft strokeWidth={1.75} aria-hidden />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label={t("tasks.planLater")} onClick={later}>
          <ChevronRight strokeWidth={1.75} aria-hidden />
        </Button>
      </div>
      <DayGrid days={days} {...grid} />
      {retry && <LoadError variant="inline" onRetry={retry} />}
    </>
  );
}
