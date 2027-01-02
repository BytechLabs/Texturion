"use client";

import { roleHasCapability } from "@loonext/shared";
import { Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useMe } from "@/lib/api/me";
import { useCreateTask } from "@/lib/api/tasks";
import type { BusinessHours } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { browserTimezone } from "@/lib/format/time";
import { replaceSearch } from "@/lib/url/search-state";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import { dayKey, mondayOf, todayInZone } from "./day-keys";
import { FillWeekForm } from "./fill-week-form";
import { MoveDayForm } from "./move-day-form";
import { bookedMessage, changeFor, removalOf, usePlannerWeek, useSaveBookings, useSaveHours, useTimeOff, usualTimes, visitOf } from "./planner-data";
import type { BookingChoice, PlannerBooking, PlannerPerson, PlannerWeek, TimeOff } from "./planner-data";
import { DayList, ToBookLine, WeekGrid, WeekNav } from "./planner-views";
import { RunningLateDialog } from "./running-late-dialog";
import { useZoneElsewhere } from "./task-clock";
import { NO_CONVERSATION } from "./task-format";
import { TimeOffForm } from "./time-off-form";
import { useTaskDrawer } from "./use-task-drawer";
import { WorkingHoursForm } from "./working-hours-form";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function Planner() {
  const t = useT();
  const company = useCompany();
  const me = useMe();
  const search = useSearchParams();
  const { role } = useActiveCompany();
  const { openTask } = useTaskDrawer();
  const canBook = roleHasCapability(role, "conversations.note");
  const canSetHours = roleHasCapability(role, "settings.manage");
  const timeZone = company.data?.timezone;
  const zone = useZoneElsewhere();
  const now = new Date();
  const today = dayKey(todayInZone(now, timeZone ?? browserTimezone() ?? "UTC"));
  const asked = search.get("day");
  const askedDay = asked && DATE.test(asked) ? asked : null;
  /** The day it opened on, which stays while it is open. Null until the first answer says. */
  const [start, setStart] = useState<string | null>(null);
  const date = askedDay ?? start ?? today;
  const monday = mondayOf(date);

  const query = usePlannerWeek(monday);
  if (start === null && query.data) setStart(askedDay ? today : query.data.opens_on ?? today);
  const { save, saving } = useSaveBookings(monday);
  const timeOff = useTimeOff(monday);
  const saveHours = useSaveHours(monday);
  const createTask = useCreateTask(NO_CONVERSATION);
  const [form, setForm] = useState<BookingStart | null>(null);
  const [filling, setFilling] = useState(false);
  const [moving, setMoving] = useState<{ dates: string[]; people?: string[] } | null>(null);
  const [late, setLate] = useState<string[] | null>(null);
  const [offFor, setOffFor] = useState<PlannerPerson | null>(null);
  const [hoursFor, setHoursFor] = useState<PlannerPerson | null>(null);
  const week = query.data;

  const goTo = (day: string) => replaceSearch(day === (start ?? today) ? "" : `?day=${day}`);

  async function book(choice: BookingChoice, days: PlannerWeek) {
    let { taskId } = choice;
    if (!days.tasks.some((task) => task.id === taskId)) {
      try {
        taskId = (await createTask.mutateAsync({ title: taskId })).id;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("tasks.updateFailed"));
        return;
      }
    }
    const change = changeFor(days, { ...choice, taskId }, form?.booking && visitOf(days, form.booking));
    save({ ...change, texts: [taskId] }, bookedMessage(t, days, choice, form?.booking));
    setForm(null);
    goTo(choice.dates[0]);
  }

  function dropTask(taskId: string, assigneeIds: string[], day: string) {
    if (!week) return;
    const task = week.tasks.find((candidate) => candidate.id === taskId);
    const times = usualTimes(week, task, assigneeIds[0], [day]);
    const choice = { taskId, assigneeIds, dates: [day], ...times };
    save(changeFor(week, choice), bookedMessage(t, week, choice));
  }

  function move(bookingIds: string[], assigneeIds: string[], day: string) {
    const bookings = week?.bookings.filter(({ id }) => bookingIds.includes(id)) ?? [];
    const booking = bookings.at(0);
    if (!week || !booking) return;
    const goesTo = booking.assignee_id === null ? assigneeIds.length === 0 : assigneeIds.includes(booking.assignee_id);
    if (goesTo && booking.date === day) return;
    const choice = { taskId: booking.task_id, assigneeIds, dates: [day], start: booking.start, end: booking.end };
    save(changeFor(week, choice, bookings), bookedMessage(t, week, choice, booking));
  }

  function remove(bookings: PlannerBooking[], later: boolean) {
    save(removalOf(bookings, later), t("tasks.planRemoved"));
    setForm(null);
  }

  function storeHours(hours: BusinessHours | null) {
    if (!hoursFor) return;
    saveHours.mutate({ assignee_id: hoursFor.id, hours }, {
      onSuccess: () => setHoursFor(null),
      onError: (error) => toast.error(error instanceof Error ? error.message : t("tasks.updateFailed")),
    });
  }

  async function saveTimeOff(assigneeId: string, from: string, to: string) {
    const { id, visits, first_visit } = await timeOff.add.mutateAsync({ assignee_id: assigneeId, from, to });
    setOffFor(null);
    // The visits left behind say so, beside the button that moves them.
    if (first_visit) goTo(first_visit);
    undoableToast({
      message: [t("tasks.planTimeOffSaved"), visits > 0 && t(visits === 1 ? "tasks.planStillBookedOne" : "tasks.planStillBookedMany", { count: visits })]
        .filter(Boolean).join(" "),
      undoLabel: t("thread.undo"), onUndo: () => timeOff.remove.mutate({ id, undo: true }),
    });
  }

  async function removeTimeOff(assigneeId: string, { id, from, to }: TimeOff) {
    await timeOff.remove.mutateAsync({ id });
    undoableToast({
      message: t("tasks.planTimeOffRemoved"), undoLabel: t("thread.undo"),
      onUndo: () => timeOff.add.mutate({ assignee_id: assigneeId, from, to, undo: true }),
    });
  }

  const canSetOff = (person: PlannerPerson) => canSetHours || person.id === me.data?.user_id;
  const actions = {
    canBook,
    onBook: (assigneeIds: string[], day?: string) => setForm(day ? { assigneeIds, date: day } : { assigneeIds, from: date < today ? today : date }),
    onOpen: (booking: PlannerBooking) => (canBook ? setForm({ booking }) : openTask(booking.task_id)),
    onMoveDay: (dates: string[], people?: string[]) => setMoving({ dates, people }),
    onLate: setLate,
    canSetOff,
    onTimeOff: setOffFor,
  };

  return (
    <PageFrame className="space-y-5">
      <PageHeader title={t("tasks.planner")}
        description={zone}
        views={<WeekNav date={date} today={today} isWholeWeek onDate={goTo} className="hidden lg:flex" />}
        primary={canBook && <Button size="sm" disabled={!week} onClick={() => setForm({ from: date < today ? today : date })}>
          <Plus strokeWidth={1.75} aria-hidden />{t("tasks.planBookTask")}
        </Button>}
      />
      {query.isError && !week && <LoadError message={t("tasks.planLoadFailed")} onRetry={() => void query.refetch()} />}
      {!week && !query.isError && <ListSkeleton rows={6} />}
      {week && (
        <div data-planner className="space-y-4">
          {canBook && <ToBookLine week={week} onBookAll={() => setFilling(true)}
            onPick={(task) => setForm({ taskId: task.id, from: date < today ? today : date })} />}
          <div className="hidden lg:block">
            <WeekGrid week={week} {...actions} onDropTask={dropTask} onMove={move} />
          </div>
          <div className="lg:hidden"><DayList week={week} date={date} {...actions} onDate={goTo} /></div>
        </div>
      )}
      <Dialog open={form !== null && week !== undefined} onOpenChange={(open) => { if (!open) setForm(null); }}>
        {form && week && <BookingForm key={form.booking?.id ?? form.taskId ?? "new"} week={week} start={form} saving={saving || createTask.isPending}
          onBook={(choice, days) => void book(choice, days)} onRemove={remove}
          onOpenTask={(taskId) => { setForm(null); openTask(taskId); }} onClose={() => setForm(null)} />}
      </Dialog>
      <Dialog open={filling && week !== undefined} onOpenChange={setFilling}>
        {filling && week && <FillWeekForm week={week} from={monday < today ? today : monday} saving={saving} onBook={(change, message) => {
          save(change, message);
          setFilling(false);
        }} />}
      </Dialog>
      <Dialog open={moving !== null && week !== undefined} onOpenChange={(open) => { if (!open) setMoving(null); }}>
        {moving && week && <MoveDayForm week={week} {...moving} saving={saving} onMove={(change, message) => {
          save(change, message);
          setMoving(null);
        }} />}
      </Dialog>
      {late && <RunningLateDialog people={late} onClose={() => setLate(null)} />}
      <Dialog open={offFor !== null && week !== undefined} onOpenChange={(open) => { if (!open) setOffFor(null); }}>
        {offFor && week && <TimeOffForm week={week} people={week.people.filter(canSetOff)}
          startWith={offFor.id} saving={timeOff.saving}
          onSave={(person, from, to) => void saveTimeOff(person.id, from, to).catch(() => {})}
          onRemove={(person, off) => void removeTimeOff(person.id, off).catch(() => {})}
          onHours={canSetHours ? (person) => {
            setHoursFor(person);
            setOffFor(null);
          } : undefined} />}
      </Dialog>
      <Dialog open={hoursFor !== null} onOpenChange={(open) => { if (!open) setHoursFor(null); }}>
        {hoursFor && <WorkingHoursForm person={hoursFor} saving={saveHours.isPending} onSave={storeHours} />}
      </Dialog>
    </PageFrame>
  );
}
