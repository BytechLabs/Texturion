"use client";

import { TriangleAlert } from "lucide-react";
import { useState } from "react";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany } from "@/lib/company/provider";
import { browserTimezone } from "@/lib/format/time";

import { dayKey, mondayOf, todayInZone } from "./day-keys";
import { MovedVisit } from "./moved-visit";
import { useRunningLate, useSaveBookings } from "./planner-data";

const DELAYS = ["30", "60", "120"] as const;

function delayLabel(delay: (typeof DELAYS)[number], t: Translate): string {
  if (delay === "30") return t("tasks.planLateMinutes", { count: delay });
  return delay === "60" ? t("tasks.planLateHour") : t("tasks.planLateHours", { count: Number(delay) / 60 });
}

/** Pushes what somebody still has today back, shows the new times first, and tells the customers (D309). */
export function RunningLateDialog({ people, onClose }: {
  /** Who is late. Of several, all have the same visits. */
  people: string[];
  onClose: () => void;
}) {
  const t = useT();
  const { userId } = useActiveCompany();
  const company = useCompany();
  const names = useMemberNames();
  const [by, setBy] = useState<(typeof DELAYS)[number]>(DELAYS[0]);
  const [text, setText] = useState(true);
  const { data: move, isError, isPlaceholderData, refetch } = useRunningLate(people[0], by);
  const { save, saving } = useSaveBookings(mondayOf(dayKey(todayInZone(new Date(), company.data?.timezone ?? browserTimezone() ?? "UTC"))));
  const nameOf = (id: string) => names.get(id) ?? t("tasks.teammate");
  const isReady = move !== undefined && !isPlaceholderData && move.save.length > 0;

  function submit() {
    if (!move || !isReady) return;
    const visits = move.visits.length;
    const texts = text ? move.texts.length : 0;
    save({
      save: move.save, remove: [],
      ...(text ? { texts: move.texts, late: true } : { reminders: move.texts.map((task_id) => ({ task_id, on: false })) }),
    }, [
      t(visits === 1 ? "tasks.planLateSavedOne" : "tasks.planLateSavedMany", { count: visits }),
      texts > 0 && t(texts === 1 ? "tasks.planLateTextOne" : "tasks.planLateTextMany", { count: texts }),
    ].filter(Boolean).join(" "), onClose);
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("tasks.planLate")}</DialogTitle>
          {people.some((id) => id !== userId) && <p className="text-sm text-app-muted">{people.map(nameOf).join(", ")}</p>}
          <DialogDescription className="sr-only">{t("tasks.planLateAria")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <SegmentedControl fill value={by} onChange={setBy} ariaLabel={t("tasks.planLateBy")}
            options={DELAYS.map((delay) => ({ value: delay, label: delayLabel(delay, t) }))} />
          {isError && <LoadError variant="inline" onRetry={() => void refetch()} />}
          {!move && !isError && <ListSkeleton rows={2} />}
          {move && !isError && (
            <ul aria-label={t("tasks.planNewTimes")} aria-busy={isPlaceholderData} className="space-y-1.5">
              {move.visits.map((visit) => (
                <li key={`${visit.task_id}/${visit.start}`}>
                  <MovedVisit visit={visit} names={visit.assignee_ids.every((id) => people.includes(id)) ? [] : visit.assignee_ids.map(nameOf)} />
                </li>
              ))}
              {move.visits.length === 0 && <li className="text-sm text-app-muted">{t("tasks.planLateNone")}</li>}
            </ul>
          )}
          {move && !isError && (move.untold ?? []).length > 0 && (
            <p className="-mt-2 flex items-start gap-1.5 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
              {t("tasks.planLateUntold", { names: (move.untold ?? []).join(", ") })}
            </p>
          )}
          <DialogFooter isPinned className="flex-col">
            {move && move.texts.length > 0 && (
              <label className="mr-auto flex min-h-9 items-center gap-2 text-sm">
                <Checkbox checked={text} onCheckedChange={(checked) => setText(checked === true)} />
                {t("tasks.planLateText")}
              </label>
            )}
            <Button type="submit" size="sm" disabled={!isReady || saving}>{t("tasks.planLateMove")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
