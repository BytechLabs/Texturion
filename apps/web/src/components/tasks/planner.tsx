"use client";

import { roleHasCapability } from "@loonext/shared";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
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
import { browserTimezone, formatScheduleDay, formatWallDays } from "@/lib/format/time";
import { replaceSearch } from "@/lib/url/search-state";
import { cn } from "@/lib/utils";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import { dayKey, mondayOf, shiftDay, todayInZone, WEEK_DAYS } from "./day-keys";
import { FillWeekForm } from "./fill-week-form";
import { MoveDayForm } from "./move-day-form";
import { changeFor, tasksToBook, usePlannerWeek, useSaveBookings, useSaveHours, useTimeOff, usualTimes, visitOf } from "./planner-data";
import type { BookingChoice, PlannerBooking, PlannerPerson, PlannerTask, PlannerWeek, TimeOff } from "./planner-data";
import { DayList, ToBook, ToBookLine, WeekGrid } from "./planner-views";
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
  const today = dayKey(todayInZone(new Date(), company.data?.timezone ?? browserTimezone() ?? "UTC"));
  const asked = search.get("day");
  const date = asked && DATE.test(asked) ? asked : today;
  const monday = mondayOf(date);
  const askedTask = search.get("book") ?? undefined;

  const query = usePlannerWeek(monday, askedTask);
  const { save, saving } = useSaveBookings(monday, askedTask);
  const timeOff = useTimeOff(monday, askedTask);
  const saveHours = useSaveHours(monday, askedTask);
  const createTask = useCreateTask(NO_CONVERSATION);
  const [form, setForm] = useState<BookingStart | null>(() => (askedTask ? { taskId: askedTask } : null));
  const [filling, setFilling] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  /** Whose days off are open. Undefined is nobody chosen yet. */
  const [offFor, setOffFor] = useState<{ personId?: string } | null>(null);
  const [hoursFor, setHoursFor] = useState<PlannerPerson | null>(null);
  const week = query.data;

  const goTo = (day: string) => replaceSearch(day === today ? "" : `?day=${day}`);
  const nameOf = (id: string) => week?.people.find((person) => person.id === id)?.name ?? t("tasks.teammate");

  function bookedMessage(people: string[], dates: string[]) {
    const when = dates.length === 1 ? formatScheduleDay(dates[0], t.locale) : t("tasks.planDayCount", { count: dates.length });
    if (people.length === 0) return t("tasks.planBookedNobody", { when });
    return t("tasks.planBooked", {
      who: new Intl.ListFormat(t.locale, { style: "long", type: "conjunction" }).format(people.map(nameOf)), when,
    });
  }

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
    save(changeFor(days, { ...choice, taskId }, form?.booking && visitOf(days, form.booking)), bookedMessage(choice.assigneeIds, choice.dates));
    setForm(null);
    goTo(choice.dates[0]);
  }

  function dropTask(taskId: string, personId: string | null, day: string) {
    if (!week) return;
    const task = week.tasks.find((candidate) => candidate.id === taskId);
    const assigneeIds = personId ? [personId] : [];
    const times = usualTimes(week, task, assigneeIds[0], [day]);
    save(changeFor(week, { taskId, assigneeIds, dates: [day], ...times }), bookedMessage(assigneeIds, [day]));
  }

  function move(bookingId: string, personId: string | null, day: string) {
    const booking = week?.bookings.find((candidate) => candidate.id === bookingId);
    if (!week || !booking || (booking.assignee_id === personId && booking.date === day)) return;
    const assigneeIds = personId ? [personId] : [];
    const choice = { taskId: booking.task_id, assigneeIds, dates: [day], start: booking.start, end: booking.end };
    save(changeFor(week, choice, [booking]), bookedMessage(assigneeIds, [day]));
  }

  function remove(bookings: PlannerBooking[], later: boolean) {
    save({ save: [], remove: bookings.map((booking) => booking.id), ...(later && { later }) }, t("tasks.planRemoved"));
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
  const canSetAnyOff = week?.people.some(canSetOff) ?? false;
  const toBook = week && {
    week, canBook, onBookAll: () => setFilling(true),
    onPick: (task: PlannerTask) => (canBook ? setForm({ taskId: task.id, from: date < today ? today : date }) : openTask(task.id)),
  };
  const hasWaiting = week !== undefined && tasksToBook(week).length > 0;

  const actions = {
    canBook,
    onBook: (assigneeId: string | null, day: string) => setForm({ assigneeId, date: day }),
    onOpen: (booking: PlannerBooking) => (canBook ? setForm({ booking }) : openTask(booking.task_id)),
    onMoveDay: setMoving,
    canSetOff,
    onTimeOff: (person?: PlannerPerson) => setOffFor({ personId: person?.id }),
  };

  return (
    <PageFrame className="space-y-5">
      <PageHeader title={t("tasks.planner")}
        views={
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="icon" aria-label={t("tasks.planPrevWeek")} onClick={() => goTo(shiftDay(date, -WEEK_DAYS))}>
              <ChevronLeft strokeWidth={1.75} aria-hidden />
            </Button>
            <span className="min-w-32 text-center text-sm font-medium tabular-nums">
              {formatWallDays(monday, shiftDay(monday, WEEK_DAYS - 1), t.locale)}
            </span>
            <Button variant="ghost" size="icon" aria-label={t("tasks.planNextWeek")} onClick={() => goTo(shiftDay(date, WEEK_DAYS))}>
              <ChevronRight strokeWidth={1.75} aria-hidden />
            </Button>
            {date !== today && <Button variant="ghost" size="sm" onClick={() => goTo(today)}>{t("tasks.today")}</Button>}
          </div>
        }
        secondary={canSetAnyOff && <Button variant="outline" size="sm" className="hidden lg:inline-flex" onClick={() => setOffFor({})}>
          {t("tasks.planTimeOff")}
        </Button>}
        primary={canBook && <Button size="sm" disabled={!week} onClick={() => setForm({ from: date < today ? today : date })}>
          <Plus strokeWidth={1.75} aria-hidden />{t("tasks.planBookTask")}
        </Button>}
      />
      {query.isError && !week && <LoadError message={t("tasks.planLoadFailed")} onRetry={() => void query.refetch()} />}
      {!week && !query.isError && <ListSkeleton rows={6} />}
      {week && toBook && (
        <div data-planner className={cn("grid items-start gap-4", hasWaiting && "xl:grid-cols-[14rem_minmax(0,1fr)]")}>
          <div className="xl:hidden"><ToBookLine {...toBook} /></div>
          {hasWaiting && <div className="hidden xl:block"><ToBook {...toBook} /></div>}
          <div className="hidden min-w-0 lg:block">
            <WeekGrid week={week} {...actions} onDropTask={dropTask} onMove={move} />
          </div>
          <div className="min-w-0 lg:hidden"><DayList week={week} date={date} {...actions} onDate={goTo} /></div>
        </div>
      )}
      <Dialog open={form !== null && week !== undefined} onOpenChange={(open) => { if (!open) setForm(null); }}>
        {form && week && <BookingForm key={form.booking?.id ?? form.taskId ?? "new"} week={week} start={form} saving={saving || createTask.isPending}
          onBook={(choice, days) => void book(choice, days)} onRemove={remove}
          onOpenTask={(taskId) => { setForm(null); openTask(taskId); }} />}
      </Dialog>
      <Dialog open={filling && week !== undefined} onOpenChange={setFilling}>
        {filling && week && <FillWeekForm week={week} from={monday < today ? today : monday} saving={saving} onBook={(change, message) => {
          save(change, message);
          setFilling(false);
        }} />}
      </Dialog>
      <Dialog open={moving !== null && week !== undefined} onOpenChange={(open) => { if (!open) setMoving(null); }}>
        {moving && week && <MoveDayForm week={week} date={moving} saving={saving} onMove={(change, message) => {
          save(change, message);
          setMoving(null);
        }} />}
      </Dialog>
      <Dialog open={offFor !== null && week !== undefined} onOpenChange={(open) => { if (!open) setOffFor(null); }}>
        {offFor && week && <TimeOffForm week={week} people={week.people.filter(canSetOff)}
          startWith={offFor.personId ?? me.data?.user_id} saving={timeOff.saving}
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
