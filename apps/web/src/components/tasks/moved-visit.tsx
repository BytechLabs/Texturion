"use client";

import { MessageCircleOff, Repeat, TriangleAlert } from "lucide-react";

import { useT } from "@/i18n/provider";
import { formatWallTimes } from "@/lib/format/time";

import type { DayMove } from "./planner-data";
import { WarningLine } from "./planner-views";

/** Where one visit lands, before it is saved: the new time, and the one it had when that has to change. */
export function MovedVisit({ visit, names, repeats = false }: {
  visit: DayMove["visits"][number];
  /** Who goes, when that isn't plain from what was chosen. */
  names: string[];
  repeats?: boolean;
}) {
  const t = useT();
  return (
    <div className="rounded-md bg-app-tint px-3 py-2.5 text-app-ink">
      <p className="break-words text-sm font-medium">{visit.title}</p>
      <p className="flex flex-wrap gap-x-2 text-[13px] text-app-muted tabular-nums">
        <span>
          <span className="font-medium text-app-ink">{formatWallTimes(visit.start, visit.end, t.locale)}</span>
          {!visit.was && names.map((name) => `, ${name}`)}
          {repeats && <Repeat className="ml-1 inline size-3 align-[-1px]" strokeWidth={2} role="img" aria-label={t("tasks.repeats")} />}
        </span>
        {visit.was && <span>{t("tasks.planWas", { time: formatWallTimes(visit.was.start, visit.was.end, t.locale) })}</span>}
      </p>
      {visit.was && names.length > 0 && <p className="text-[13px] text-app-muted">{names.join(", ")}</p>}
      {visit.assignee_ids.length === 0 && (
        <p className="mt-0.5 flex items-start gap-1 text-[13px]">
          <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
          {t("tasks.planNobody")}
        </p>
      )}
      {visit.warning && <WarningLine warning={visit.warning} />}
      {visit.untold && (
        <p className="mt-0.5 flex items-start gap-1 text-[13px]">
          <MessageCircleOff className="mt-0.5 size-3 shrink-0" strokeWidth={2} aria-hidden />
          {t("tasks.planLateUntold", { name: visit.customer ?? t("tasks.planTheCustomer") })}
        </p>
      )}
    </div>
  );
}
