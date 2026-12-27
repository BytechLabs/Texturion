"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { browserTimezone } from "@/lib/format/time";

import { BookingForm } from "./booking-form";
import { dayKey, mondayOf, todayInZone } from "./day-keys";
import { bookedMessage, changeFor, usePlannerWeek, useSaveBookings } from "./planner-data";
import { useTaskDrawer } from "./use-task-drawer";

/** Books a task over the page it was found on, so the customer is still there afterwards. */
export function BookTaskDialog({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const t = useT();
  const company = useCompany();
  const { openTask } = useTaskDrawer();
  const monday = mondayOf(dayKey(todayInZone(new Date(), company.data?.timezone ?? browserTimezone() ?? "UTC")));
  const week = usePlannerWeek(monday, taskId);
  const { save, saving } = useSaveBookings(monday, taskId);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      {week.data ? (
        <BookingForm
          week={week.data}
          start={{ taskId }}
          saving={saving}
          onBook={(choice, days) => save(changeFor(days, choice), bookedMessage(t, days, choice), onClose)}
          // Nothing is booked yet, so there is nothing to take off.
          onRemove={() => {}}
          onOpenTask={(id) => {
            onClose();
            openTask(id);
          }}
        />
      ) : (
        <DialogContent>
          <DialogHeader><DialogTitle>{t("tasks.planBookTask")}</DialogTitle></DialogHeader>
          {week.isError
            ? <LoadError variant="inline" message={t("tasks.planLoadFailed")} onRetry={() => void week.refetch()} />
            : <ListSkeleton rows={3} />}
        </DialogContent>
      )}
    </Dialog>
  );
}
