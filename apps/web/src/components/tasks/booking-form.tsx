"use client";

import { CalendarOff, ChevronRight, MoreHorizontal, Repeat, TriangleAlert } from "lucide-react";
import { useReducer, useRef, useState } from "react";

import { FEWEST_OFFERED_TIMES, MOST_OFFERED_TIMES } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchablePicker } from "@/components/ui/searchable-picker";
import { SELECT_TRIGGER_CLASS } from "@/components/ui/select";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { formatScheduleDay } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { BookingDaysGrid } from "./booking-days-grid";
import { AddButton } from "./field-row";
import { OfferTimes } from "./offer-times";
import { addMinutes, areAllOff, clashOf, hasWork, isKept, minutesBetween, nextWorkingDay, standIn, tasksOffered, tasksToBook, timesInPlan, useBookingDays, usualTimes, visitOf, visitsLeft, withVisits, workingDayAfter } from "./planner-data";
import type { BookingChoice, FilledVisit, PlannerBooking, PlannerPerson, PlannerWarning, PlannerWeek } from "./planner-data";
import { DueLine, WarningLine } from "./planner-views";
import { useZoneElsewhere } from "./task-clock";
import { repeatSummary, USUAL_REPEATS } from "./task-planning";

const NEVER = "never";

export interface BookingStart {
  taskId?: string;
  /** Whose row it was made in. Empty for nobody yet. */
  assigneeIds?: string[];
  /** The day pressed. Without one, the first day with time left from `from` on. */
  date?: string;
  from?: string;
  booking?: PlannerBooking;
  /** The visit another day comes after: the same people, for the same hours. */
  after?: PlannerBooking;
  /** When a list that isn't saved yet has it, or nothing when it found no room. With a `booking` it moves there. */
  planned?: { dates: string[]; start: string; end: string; warning?: PlannerWarning | null } | null;
}

const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

/** What comes up after a press is seen on a small phone too, where it would stand behind the button. */
const show = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });

/** Who a booking starts with: the only person there is, else the row it was made in, else the people on the task. */
function likelyPeople(week: PlannerWeek, { booking, after, assigneeIds, taskId, planned }: BookingStart): string[] {
  if (week.people.length === 1) return [week.people[0].id];
  const like = planned ? undefined : booking ?? after;
  if (like) return visitOf(week, like).flatMap((visit) => visit.assignee_id ?? []);
  if (assigneeIds) return assigneeIds;
  const known = new Set(week.people.map((person) => person.id));
  return week.tasks.find((task) => task.id === taskId)?.assignee_ids.filter((id) => known.has(id)) ?? [];
}

export function BookingForm({ week: opened, start, besides, saving = false, onBook, onRemove, onOpenTask, onClose }: {
  week: PlannerWeek;
  start: BookingStart;
  /** The visits that are about to be booked with this one. */
  besides?: readonly FilledVisit[];
  saving?: boolean;
  /** `taskId` is what was typed when it's a new task. `week` has every day that was looked at. */
  onBook: (choice: BookingChoice, week: PlannerWeek) => void;
  /** Left out for a visit that isn't booked. */
  onRemove?: (bookings: PlannerBooking[], later: boolean) => void;
  /** Left out where it would lead away from something that isn't saved, or to the page right behind this. */
  onOpenTask?: (taskId: string) => void;
  /** The customer was asked instead, so there is nothing to book yet. Left out where nothing is saved yet, so nobody is asked. */
  onClose?: () => void;
}) {
  const t = useT();
  const zone = useZoneElsewhere();
  const whoRef = useRef<HTMLFieldSetElement>(null);
  const nameOf = (person: PlannerPerson) => person.name ?? t("tasks.teammate");
  const editing = start.booking;
  const { planned } = start;
  const shown = useBookingDays(opened);
  const week = besides ? withVisits(shown.all, besides) : shown.all;
  const isInPlan = planned !== undefined;
  /** A visit already booked is moved: another day or person takes the place of the one chosen. */
  const [adding, setAdding] = useState(!editing || isInPlan);
  /** One that is only planned moves to another day too, unless the job has several. */
  const addsDays = adding && (!isInPlan || (planned?.dates.length ?? 0) > 1);
  const [taskId, setTaskId] = useState(editing?.task_id ?? start.taskId ?? "");
  const [people, setPeople] = useState(() => likelyPeople(week, start));
  const [dates, setDates] = useState(() => planned?.dates ??
    [editing?.date ?? start.date ?? (start.after ? workingDayAfter(week, people[0], start.after.date) : nextWorkingDay(week, people[0], start.from))]);
  const like = isInPlan ? (addsDays ? planned : null) : editing ?? start.after;
  const [typedTimes, setTypedTimes] = useState(like ? { start: like.start, end: like.end } : null);
  const [later, setLater] = useState(false);
  const [repeatKey, setRepeatKey] = useState<string>(NEVER);
  const [choosesRepeat, setChoosesRepeat] = useState(false);
  /** The customer picks the time instead (D277). What was chosen here is still here after "Back". */
  const [offering, setOffering] = useState(false);
  const filledIn = JSON.stringify([people, dates, typedTimes, later, repeatKey]);
  const [opensWith] = useReducer((first: string) => first, filledIn);
  /** With something to save, nothing here leads away from it. */
  const changed = filledIn !== opensWith;
  const several = adding || likelyPeople(week, start).length > 1;

  /** The ones still to book, late first. What has a day already comes up when it is searched for. */
  const choices = [...tasksToBook(week), ...tasksOffered(week), ...week.tasks.filter(({ booked, goes_on, done }) => booked && !goes_on && !done)].map((candidate) => {
    const next = candidate.booked && week.bookings.find((booking) => booking.task_id === candidate.id && booking.date >= week.today);
    return {
      value: candidate.id, label: candidate.title, isOnlyFound: candidate.booked && !candidate.goes_on,
      description: next ? t("tasks.bookedWhen", { when: formatScheduleDay(next.date, t.locale) }) : <DueLine task={candidate} today={week.today} />,
    };
  });
  const task = week.tasks.find((candidate) => candidate.id === taskId);
  const agreed = task?.offer?.picked ? { task_id: task.id, ...task.offer.picked } : undefined;
  const times = typedTimes ?? (planned
    ? timesInPlan(week, { ...planned, assigneeIds: start.assigneeIds ?? [], booking: editing ?? agreed }, people, dates)
    : usualTimes(week, task, people[0], dates));
  const chosen = week.people.filter((person) => people.includes(person.id));
  /** What can be added to this visit. The task's own page adds a day itself. */
  const addsDay = onOpenTask !== undefined;
  /** Its own page has the repeat of a task that is booked already. */
  const asksRepeat = !isInPlan && !start.after && (!editing || addsDay);
  const more = week.people.length > 1 ? (addsDay ? "tasks.planAddDayOrPerson" : "tasks.planAddPerson") : (addsDay && "tasks.planAddDay");
  /** How a task that already repeats does it is changed on its own page. */
  const repeat = task?.repeats ? undefined : USUAL_REPEATS.find(({ label }) => label === repeatKey);
  const visit = editing ? visitOf(week, editing) : [];
  const left = visitsLeft(week, visit);
  /** The drive there is only known to the server, so what it said counts until something changes. */
  const isAsPlanned = JSON.stringify([people, dates, times.start, times.end]) ===
    JSON.stringify([start.assigneeIds, planned?.dates, planned?.start, planned?.end]);
  const choice = { taskId, assigneeIds: people, dates, ...times };
  const clash = isAsPlanned && planned?.warning ? planned.warning : clashOf(week, choice, visit);
  const swap = clash && standIn(week, choice);
  /** What the form was opened for. Its name leads to its own page. */
  const named = start.taskId || editing ? task : undefined;
  const saveLabel = editing ? "common.save" : "tasks.planBook";
  const loaded = dates.every((date) => week.days.includes(date));
  const canOffer = onClose && !editing && task?.customer_text && !task.booked && !task.done && !repeat;
  const ready = loaded && taskId !== "" && dates.length > 0 && times.start !== "" && times.end !== "" &&
    times.start !== times.end;

  if (offering && task && onClose) {
    const days = dates.toSorted();
    return (
      <OfferTimes week={week} task={task} people={people} minutes={minutesBetween(times.start, times.end)}
        times={days.length >= FEWEST_OFFERED_TIMES && days.length <= MOST_OFFERED_TIMES ? days.map((date) => ({ date, ...times })) : undefined}
        onBack={() => setOffering(false)} onSent={onClose} />
    );
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader isPinned>
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">
          {named && !changed && onOpenTask ? (
            <button type="button" title={t("tasks.planOpenTask")} onClick={() => onOpenTask(named.id)}
              className="rounded-sm text-inherit hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              {named.title}<ChevronRight className="ml-1 inline size-4 align-[-2px] text-app-muted" strokeWidth={1.75} aria-hidden />
            </button>
          ) : named?.title ?? t("tasks.planBookTask")}
        </DialogTitle>
        {named?.place?.length ? <p className="text-sm text-app-muted">{named.place.join(", ")}</p> : null}
        <DialogDescription className="sr-only">{t("tasks.planFormAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        if (ready) onBook({ taskId, assigneeIds: people, dates: dates.toSorted(), start: times.start, end: times.end, ...(later && { later }), ...(repeat && { repeat }) }, shown.all);
      }}>
        {!start.taskId && !editing && (
          <div className="space-y-1.5">
            <Label htmlFor="booking-task">{t("tasks.columnTask")}</Label>
            <SearchablePicker id="booking-task" value={taskId} onValueChange={(value) => {
              setTaskId(value);
              setPeople(likelyPeople(week, { ...start, taskId: value }));
            }} allowCustom openAtStart placeholder={t("tasks.planTaskPlaceholder")} searchPlaceholder={t("tasks.planTaskSearch")}
              options={choices} />
          </div>
        )}
        {week.people.length > 1 && (
          <fieldset ref={whoRef} className="min-w-0 space-y-1.5">
            <legend className="text-sm font-medium">{t("tasks.planWho")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {week.people.map((person) => (
                <ChoiceChip key={person.id} data-person={person.id} chosen={people.includes(person.id)} aria-pressed={people.includes(person.id)}
                  className="min-h-9 px-3 text-[13px]" onClick={() => setPeople(several ? toggled(people, person.id) : [person.id])}>
                  {nameOf(person)}
                  {dates.length > 0 && dates.every((date) => person.days[date]?.off)
                    ? <CalendarOff className="size-3.5" strokeWidth={1.75} role="img" aria-label={t("tasks.planOff")} />
                    // The warning says what is wrong, and with several going this says for whom.
                    : people.length > 1 && people.includes(person.id) && isKept(week, choice, person.id) &&
                      <TriangleAlert className="size-3.5" strokeWidth={1.75} role="img" aria-label={t("tasks.planNeedsLook")} />}
                </ChoiceChip>
              ))}
              <ChoiceChip chosen={people.length === 0} aria-pressed={people.length === 0}
                className="min-h-9 px-3 text-[13px]" onClick={() => setPeople([])}>
                {t("tasks.planNobody")}
              </ChoiceChip>
            </div>
          </fieldset>
        )}
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="sr-only">{t("tasks.planDays")}</legend>
          <BookingDaysGrid
            shown={shown}
            chosen={dates}
            today={week.today}
            onPick={(date) => setDates(addsDays ? toggled(dates, date) : [date])}
            isOff={(date) => areAllOff(chosen.length > 0 ? chosen : week.people, date)}
            isBooked={(date) => hasWork(week, chosen.map(({ id }) => id), date, taskId)}
            isDisabled={(date) => date < week.today && !dates.includes(date) && date !== start.date}
          />
        </fieldset>
        <div className="grid gap-3 min-[360px]:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="booking-start">{t("tasks.planFrom")}</Label>
            <Input id="booking-start" type="time" required value={times.start} onChange={(event) => {
              const next = event.target.value;
              // The length stays the same when the start moves.
              setTypedTimes({ start: next, end: next && times.start && times.end ? addMinutes(next, minutesBetween(times.start, times.end)) : times.end });
            }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="booking-end">{t("tasks.planTo")}</Label>
            <Input id="booking-end" type="time" required value={times.end}
              onChange={(event) => setTypedTimes({ start: times.start, end: event.target.value })} />
          </div>
          {zone && <p className="-mt-1 text-sm text-app-muted min-[360px]:col-span-2">{zone}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 empty:hidden min-[360px]:col-span-2">
            <div role="status" className="empty:hidden">{clash && <div ref={show}><WarningLine warning={clash} className="mt-0" /></div>}</div>
            {swap && (
              <Button ref={show} type="button" variant="outline" size="sm" className="h-auto min-h-8 max-w-full py-1 whitespace-normal" onClick={() => {
                // They go at the same time, and the next one can be pressed right away.
                setTypedTimes(times);
                setPeople(people.map((id) => id === swap.instead.id ? swap.goes.id : id));
                whoRef.current?.querySelector<HTMLElement>(`[data-person="${swap.goes.id}"]`)?.focus();
              }}>
                {people.length > 1
                  ? t("tasks.planReplaceOneWith", { who: nameOf(swap.instead), name: nameOf(swap.goes) })
                  : t("tasks.planReplaceWith", { name: nameOf(swap.goes) })}
              </Button>
            )}
          </div>
        </div>
        {task?.repeats
          ? onOpenTask && <button type="button" disabled={changed} onClick={() => onOpenTask(task.id)}
              className={cn(SELECT_TRIGGER_CLASS, "min-h-9 w-full text-left whitespace-normal hover:bg-app-hover")}>
              {task.repeat ? repeatSummary(task.repeat, t) : t("tasks.repeats")}
              <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          : asksRepeat && (choosesRepeat ? <div className="space-y-1.5">
              <Label htmlFor="booking-repeat">{t("tasks.repeat")}</Label>
              <SimpleSelect id="booking-repeat" value={repeatKey} onValueChange={setRepeatKey} options={[
                { value: NEVER, label: t("tasks.repeatEndsNever") }, ...USUAL_REPEATS.map(({ label }) => ({ value: label, label: t(label) })),
              ]} />
            </div> : <AddButton icon={Repeat} className="-ml-2 px-2 text-app-muted" onClick={() => setChoosesRepeat(true)}>{t("tasks.repeat")}</AddButton>)}
        <DialogFooter isPinned className="flex-row flex-wrap items-center gap-2 sm:justify-between">
          {editing && !isInPlan && task?.repeats && (
            <label className="flex min-h-9 w-full items-center gap-2 text-sm">
              <Checkbox checked={later} onCheckedChange={(checked) => setLater(checked === true)} />
              {t("tasks.planLaterToo")}
            </label>
          )}
          {editing && task && onRemove ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" disabled={saving} aria-label={t("thread.moreActions")}>
                  <MoreHorizontal strokeWidth={1.75} aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {!adding && more && <DropdownMenuItem onSelect={() => setAdding(true)}>{t(more)}</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => onRemove(visit, false)}>{t("tasks.planRemove")}</DropdownMenuItem>
                {task.repeats && <DropdownMenuItem onSelect={() => onRemove(visit, true)}>{t("tasks.planRemoveLater")}</DropdownMenuItem>}
                {!task.repeats && left.count > 1 && <DropdownMenuItem onSelect={() => onRemove(left.bookings, false)}>
                  {t("tasks.planRemoveAll", { count: left.count })}
                </DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {canOffer && (
            <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-none" disabled={saving} onClick={() => setOffering(true)}>
              {t("tasks.offerInstead")}
            </Button>
          )}
          <Button type="submit" size="sm" className={cn("flex-1 sm:flex-none", isInPlan && "sm:ml-auto")} disabled={!ready || saving}>{t(isInPlan ? "tasks.planUseTime" : saveLabel)}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
