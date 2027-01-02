"use client";

import { MessageCircleOff, Repeat } from "lucide-react";

import { useT } from "@/i18n/provider";
import { formatWallTimes } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import type { DayMove } from "./planner-data";
import { WarningLine } from "./planner-views";

interface Moved {
  visit: Omit<DayMove["visits"][number], "ids">;
  /** Who goes, when that isn't plain from what was chosen. */
  names: string[];
  repeats?: boolean;
  /** Said where the day isn't plain. */
  day?: string;
  /** Somebody else goes, so the names are what is new. The time is too only when it changed. */
  isShared?: boolean;
}

export function MovedVisit(moved: Moved) {
  return <div className="rounded-md bg-app-tint px-3 py-2.5 text-app-ink"><WhereItLands {...moved} /></div>;
}

/** Where one visit lands, before it is saved: the new time, and the one it had when that has to change. */
export function WhereItLands({ visit, names, repeats = false, day, isShared = false }: Moved) {
  const t = useT();
  const strong = "font-medium text-app-ink";
  const isMoved = visit.was !== null || day !== undefined;
  return (
    <>
      <span className="block break-words text-sm font-medium">{visit.title}</span>
      <span className="flex flex-wrap gap-x-2 text-[13px] text-app-muted tabular-nums">
        <span>
          <span className={cn("inline-block first-letter:uppercase", (isMoved || !isShared) && strong)}>{[day, formatWallTimes(visit.start, visit.end, t.locale)].filter(Boolean).join(", ")}</span>
          {!visit.was && names.length > 0 && <>, <span className={cn(isShared && strong)}>{names.join(", ")}</span></>}
          {repeats && <Repeat className="ml-1 inline size-3 align-[-1px]" strokeWidth={2} role="img" aria-label={t("tasks.repeats")} />}
        </span>
        {visit.was && <span>{t("tasks.planWas", { time: formatWallTimes(visit.was.start, visit.was.end, t.locale) })}</span>}
      </span>
      {visit.was && names.length > 0 && <span className={cn("block text-[13px] text-app-muted", isShared && strong)}>{names.join(", ")}</span>}
      {visit.assignee_ids.length === 0 && <WarningLine />}
      {visit.warning && <WarningLine warning={visit.warning} />}
      {visit.untold && (
        <span className="mt-0.5 flex items-start gap-1 text-[13px]">
          <MessageCircleOff className="mt-0.5 size-3 shrink-0" strokeWidth={2} aria-hidden />
          {t("tasks.planLateUntold", { name: visit.customer ?? t("tasks.planTheCustomer") })}
        </span>
      )}
    </>
  );
}
