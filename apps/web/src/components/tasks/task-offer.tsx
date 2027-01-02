"use client";

import { CalendarClock, Hourglass, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { pickedTime, useEndOffer } from "@/lib/api/visit-offers";
import type { VisitOffer } from "@/lib/api/visit-offers";
import { cn } from "@/lib/utils";

import { FieldRow } from "./field-row";
import type { TaskClock } from "./task-clock";
import { formatWhen, upperFirst, visitWhen } from "./task-when";
import { useBookPickedTime } from "./use-book-picked";

/** Somebody who goes has something else then. */
export function NotFree({ className }: { className?: string }) {
  const t = useT();
  return <TimeWarning className={className}>{t("tasks.offerBusy")}</TimeWarning>;
}

/** What is wrong with a time the customer can pick, under it. */
export function TimeWarning({ className, children }: { className?: string; children: string }) {
  return (
    <span className={cn("flex items-start gap-1 text-[13px]", className)}>
      <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
      {children}
    </span>
  );
}

/** Where the visit goes on a task: the times its customer can pick from, or the one they picked (D277). */
export function TaskOffer({ offer, clock, canBook }: { offer: VisitOffer; clock: TaskClock; canBook: boolean }) {
  const t = useT();
  const [stopping, setStopping] = useState(false);
  const { book, isBooking } = useBookPickedTime();
  const end = useEndOffer();
  const picked = pickedTime(offer);
  // On another clock than the reader's, the zone is said once, after the last.
  const when = (at: string, signed = true) => formatWhen(visitWhen(at, clock), clock, t, { signed });

  if (picked) {
    return (
      // Not free then: "Book a time" below it has other times and other people.
      <FieldRow icon={CalendarClock} action={canBook && !offer.clash && (
        <Button type="button" size="sm" disabled={isBooking} onClick={() => book(offer.id)}>{t("tasks.offerBook")}</Button>
      )}>
        <div className="px-2 py-2 text-base md:text-sm">
          <p>{t("tasks.offerPicked", { when: when(picked.starts_at) })}</p>
          {offer.clash && <NotFree />}
        </div>
      </FieldRow>
    );
  }
  return (
    <FieldRow icon={Hourglass} action={canBook && (
      <Button type="button" variant="ghost" size="icon-sm" className="text-app-muted" aria-label={t("tasks.offerStop")} title={t("tasks.offerStop")} onClick={() => setStopping(true)}>
        <X strokeWidth={1.75} aria-hidden />
      </Button>
    )}>
      <div className="px-2 py-2 text-base md:text-sm">
        <p>{t("tasks.offerWaiting")}</p>
        <p className="text-[13px] text-app-muted">{upperFirst(offer.times.map(({ starts_at }, index) => when(starts_at, index === offer.times.length - 1)).join(", "))}</p>
      </div>
      <ConfirmDialog
        open={stopping}
        onOpenChange={setStopping}
        title={t("tasks.offerStopTitle")}
        description={t("tasks.offerStopDetail")}
        confirmLabel={t("tasks.offerStop")}
        pending={end.isPending}
        onConfirm={() => end.mutate(offer.id, { onSuccess: () => setStopping(false), onError: (error) => toast.error(error.message) })}
      />
    </FieldRow>
  );
}
