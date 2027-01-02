"use client";

import { useState } from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import type { Task, TaskVisit } from "@/lib/api/types";
import { browserTimezone, zonedWallClock } from "@/lib/format/time";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import { dayKey, mondayOf, todayInZone } from "./day-keys";
import { bookedMessage, changeFor, removalOf, usePlannerWeek, useSaveBookings, visitOf } from "./planner-data";
import type { TaskClock } from "./task-clock";
import { hasVisitAhead } from "./task-when";
import { useTaskDrawer } from "./use-task-drawer";

/** When a visit starts, on the business's clock. */
export interface VisitStart {
  /** Its booking, where that is known: two people can start at the same time and finish at another. */
  id?: string;
  date: string;
  time: string;
}

/** The visit a task has ahead of it. One that is over stays as it was, and the next is booked. */
export function visitAhead(task: Pick<Task, "scheduled_at" | "done">, clock: TaskClock): VisitStart | undefined {
  return task.scheduled_at && !task.done && hasVisitAhead(task, clock) ? visitStart({ starts_at: task.scheduled_at }, clock) : undefined;
}

export function visitStart({ id, starts_at }: Pick<TaskVisit, "id" | "starts_at">, clock: TaskClock): VisitStart | undefined {
  const wall = zonedWallClock(starts_at, clock.timeZone ?? browserTimezone() ?? "UTC");
  return wall ? { id, date: wall.date, time: [wall.hour, wall.minute].map((part) => String(part).padStart(2, "0")).join(":") } : undefined;
}

/** Books a task, or changes its visit, over the page it was found on. So the customer is still there afterwards. */
export function BookTaskDialog({ taskId, title, visit, after, isOnItsPage = false, onClose }: {
  taskId: string;
  /** Its name, where it is known before the week is. */
  title?: string;
  /** The visit to change. Without one, the task is booked. */
  visit?: VisitStart;
  /** The last visit of a job that needs another day. */
  after?: VisitStart;
  /** Its own page is right behind this, so nothing here leads to it. */
  isOnItsPage?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const company = useCompany();
  const { openTask } = useTaskDrawer();
  const near = visit ?? after;
  const monday = mondayOf(near?.date ?? dayKey(todayInZone(new Date(), company.data?.timezone ?? browserTimezone() ?? "UTC")));
  const week = usePlannerWeek(monday, taskId);
  const { save, saving } = useSaveBookings(monday, taskId);
  /** What is being changed stays the same while this is open, whatever the week says next. */
  const [start, setStart] = useState<BookingStart | null>(null);
  if (start === null && week.data) {
    const booking = near && week.data.bookings.find((item) => (near.id ? item.id === near.id : item.task_id === taskId && item.date === near.date && item.start === near.time));
    // Somebody may have moved it. Then there is no visit here to change, and it can be booked.
    if (booking) setStart(visit ? { booking } : { taskId, after: booking });
    else if (!near || !week.isFetching) setStart({ taskId });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      {week.data && start ? (
        <BookingForm
          week={week.data}
          start={start}
          saving={saving}
          onBook={(choice, days) => save({ ...changeFor(days, choice, start.booking && visitOf(days, start.booking)), texts: [choice.taskId] }, bookedMessage(t, days, choice, start.booking), onClose)}
          onRemove={(bookings, later) => save(removalOf(bookings, later), t("tasks.planRemoved"), onClose)}
          onOpenTask={isOnItsPage ? undefined : (id) => {
            onClose();
            openTask(id);
          }}
          onClose={onClose}
        />
      ) : (
        <DialogContent>
          <DialogHeader><DialogTitle>{title ?? t("tasks.planBookTask")}</DialogTitle></DialogHeader>
          {week.isError
            ? <LoadError variant="inline" message={t("tasks.planLoadFailed")} onRetry={() => void week.refetch()} />
            : <ListSkeleton rows={3} />}
        </DialogContent>
      )}
    </Dialog>
  );
}
