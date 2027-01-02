"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";
import { ignoreSecondClick } from "@/lib/second-click";

import { BookingDaysGrid } from "./booking-days-grid";
import { BookingForm } from "./booking-form";
import { WhereItLands } from "./moved-visit";
import { areAllOff, awayOn, bookedOn, changeFor, clashOf, hasWork, pastDue, useBookingDays, useDayMove, visitOf, withVisits } from "./planner-data";
import type { BookingChange, BookingChoice, DayMove, PlannerBooking, PlannerWarning, PlannerWeek } from "./planner-data";
import { EachName } from "./planner-views";
import { showVisit, VisitRow } from "./visit-row";

const EVERYBODY = "everybody";
const WHOEVER_IS_FREE = "free";

/** One visit of the day, with everybody who goes to it. */
type Crew = [first: PlannerBooking, ...rest: PlannerBooking[]];

const isCrew = (bookings: PlannerBooking[]): bookings is Crew => bookings.length > 0;
const idsOf = (crews: Crew[]) => crews.flatMap((crew) => crew.map(({ id }) => id));

/**
 * Moves everything on one day, or gives one person's day to somebody else, showing where each visit lands first.
 * Any of them can stay, or go somewhere else. Somebody who is off that day has theirs go to whoever is free.
 */
export function MoveDayForm({ week: opened, dates, people, saving, onMove, onClose }: {
  week: PlannerWeek;
  /** The day to move. Of several, it is chosen here. */
  dates: string[];
  /** Whose visits, when it was opened from their row. They all have the same ones. */
  people?: string[];
  saving: boolean;
  onMove: (change: BookingChange, message: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const shown = useBookingDays(opened);
  const week = shown.all;
  /** With several days, the one they are off comes first. */
  const [date, setDate] = useState(dates.find((day) => opened.people.some((one) => people?.includes(one.id) && awayOn(one, day))) ?? dates[0]);
  const bookings = bookedOn(opened, date);
  const busy = opened.people.filter(({ id }) => (people?.includes(id) ?? true) && bookings.some((booking) => booking.assignee_id === id));
  const isOnePerson = busy.length === 1 && (people !== undefined || bookings.every((booking) => booking.assignee_id !== null));
  const [person, setPerson] = useState(isOnePerson ? busy[0].id : undefined);
  /** Who goes, when somebody chose. */
  const [who, setWho] = useState<string>();
  const [to, setTo] = useState<string>();
  /** The visits that stay, each by its first booking. */
  const [kept, setKept] = useState<string[]>([]);
  /** What somebody chose instead for a visit, with every day that was looked at for it. */
  const [chosen, setChosen] = useState<Record<string, { choice: BookingChoice; days: PlannerWeek }>>({});
  const [changing, setChanging] = useState<Crew | null>(null);
  /** The one that was changed last, so the list comes back where it was left. */
  const [returnTo, setReturnTo] = useState<string>();
  const isAway = opened.people.some((one) => one.id === person && awayOn(one, date)) &&
    opened.people.some((other) => other.id !== person && !other.days[date]?.off);
  const isShared = person !== undefined && (who === WHOEVER_IS_FREE || (who === undefined && isAway));
  const giveTo = isShared || who === person ? undefined : who;
  const { data: move, isError, isPlaceholderData, refetch } = useDayMove({
    from: date, to, person: person ?? people?.[0], give_to: giveTo, ...(isShared && { share: true as const }), ...(kept.length > 0 && { keep: kept.join(",") }),
  });

  const nameOf = (id: string | undefined) => week.people.find((candidate) => candidate.id === id)?.name ?? t("tasks.teammate");
  const going = isShared ? undefined : giveTo ?? person;
  /** Nobody is named on a visit when only those chosen above go to it. A line ends between two names and not inside one. */
  const namesOn = (ids: string[]) =>
    (week.people.length === 1 || (!isShared && ids.every((id) => (going ? id === going : people?.includes(id)))) ? [] : ids.map((id) => nameOf(id).replaceAll(" ", "\u00A0")));
  const working = week.people.filter(({ id }) => isShared || (going ? id === going : busy.some((candidate) => candidate.id === id)));

  /** In the order of the day, which stays the same whatever is pressed. */
  const crews = bookings.filter((booking) => visitOf(opened, booking)[0].id === booking.id)
    .map((booking) => visitOf(opened, booking)).filter(isCrew)
    .filter((crew) => person === undefined || crew.some((booking) => booking.assignee_id === person))
    .filter((crew) => people === undefined || crew.some((booking) => people.includes(booking.assignee_id ?? "")))
    .toSorted(([a], [b]) => a.start.localeCompare(b.start));
  const taskOf = ([{ task_id }]: Crew) => opened.tasks.find(({ id }) => id === task_id);
  const isKept = ([{ id }]: Crew) => kept.includes(id);
  const places = crews.map((crew) => ({ crew, visit: placeOf(crew) }));
  const moving = places.flatMap(({ crew, visit }) => (visit && !isKept(crew) ? [{ crew, visit }] : []));
  /** What is still being worked out keeps its place, and one that is over by now has none. */
  const rows = places.filter(({ crew, visit }) => visit !== undefined || isKept(crew) || isPlaceholderData);
  /** The day marked in the grid isn't said again. A visit it has no room for goes to another, maybe past the days on screen. */
  const isElsewhere = ({ date: day }: { date: string }) => day !== (to ?? move?.to) || !week.days.includes(day);
  /** Nobody gave one of them to somebody else again. */
  const givesAll = giveTo !== undefined && moving.every(({ crew, visit }) => !(crew[0].id in chosen) || visit.assignee_ids.includes(giveTo));

  function placeOf(crew: Crew): Omit<DayMove["visits"][number], "ids"> | undefined {
    const [{ id, start, end }] = crew;
    const own = chosen[id]?.choice;
    if (!own) return move?.visits.find(({ ids }) => ids.includes(id));
    return {
      task_id: own.taskId, title: taskOf(crew)?.title ?? "", date: own.dates[0], start: own.start, end: own.end, assignee_ids: own.assigneeIds,
      was: own.start === start && own.end === end ? null : { start, end }, warning: null,
    };
  }

  /** The week as it will be for this visit, with the others where they go. */
  const without = (days: PlannerWeek, crew: Crew) => {
    const others = moving.filter((other) => other.crew[0].id !== crew[0].id);
    const gone = new Set(idsOf(others.map((other) => other.crew)));
    return { week: { ...days, bookings: days.bookings.filter(({ id }) => !gone.has(id)) }, besides: others.map(({ visit }) => visit) };
  };

  function warningOf(crew: Crew, visit: NonNullable<ReturnType<typeof placeOf>>): PlannerWarning | null {
    const own = chosen[crew[0].id];
    if (!own) return visit.warning ?? pastDue(week, visit);
    const { week: days, besides } = without(own.days, crew);
    return clashOf(withVisits(days, besides), own.choice, crew);
  }

  /** What was worked out, with what somebody chose instead. */
  function change(): BookingChange {
    const mine = moving.flatMap(({ crew }) => {
      const own = chosen[crew[0].id];
      return own ? [{ crew, ...changeFor(own.days, own.choice, crew) }] : [];
    });
    const replaced = new Set(idsOf(mine.map(({ crew }) => crew)));
    return {
      save: [...(move?.save ?? []).filter(({ id }) => !replaced.has(id)), ...mine.flatMap(({ save }) => save)],
      remove: [...(move?.remove ?? []).filter((id) => !replaced.has(id)), ...mine.flatMap(({ remove }) => remove)],
      texts: [...new Set([...move?.texts ?? [], ...mine.map(({ crew }) => crew[0].task_id)])],
    };
  }
  const { save, remove, texts } = change();
  const isReady = move !== undefined && !isPlaceholderData && save.length + remove.length > 0;

  function heading() {
    if (!people) return t("tasks.planMoveDayTitle", { day: formatWallDay(date, t.locale) });
    return isOnePerson ? t("tasks.planMoveVisitsTitle", { name: nameOf(people[0]) }) : t("tasks.planMoveVisits");
  }

  function buttonWords() {
    if (!giveTo) return t("tasks.planMove");
    return givesAll ? t("tasks.planGiveTo", { name: nameOf(giveTo) }) : t("common.save");
  }

  function submit() {
    if (!isReady) return;
    const days = moving.map(({ visit }) => visit.date).toSorted();
    const [first, last] = [days[0], days.at(-1) ?? days[0]];
    const moved = t("tasks.planMoved", { when: first === last ? formatScheduleDay(first, t.locale) : formatWallDays(first, last, t.locale) });
    const given = givesAll ? t("tasks.planGiven", { name: nameOf(giveTo) }) : t("common.saved");
    onMove({ save, remove, texts }, giveTo || isShared ? given : moved);
  }

  /** Another day to move, or somebody else's visits: nothing chosen so far is about those. */
  function startOver() {
    setWho(undefined);
    setChosen({});
    setKept([]);
  }

  function backToList() {
    setReturnTo(changing?.[0].id);
    setChanging(null);
  }

  function form(crew: Crew) {
    const [booking] = crew;
    const visit = isKept(crew) ? undefined : placeOf(crew);
    const { date: day, start, end } = visit ?? booking;
    const { week: days, besides } = without(opened, crew);
    const booked = crew.flatMap(({ assignee_id }) => assignee_id ?? []);
    /** Put back where it is, it stays. */
    const isThere = (choice: BookingChoice) => choice.dates[0] === date && choice.start === booking.start && choice.end === booking.end &&
      choice.assigneeIds.length === booked.length && choice.assigneeIds.every((id) => booked.includes(id));
    return (
      <BookingForm key={booking.id} week={days} besides={besides} start={{
        booking, assigneeIds: visit?.assignee_ids ?? booked,
        planned: { dates: [day], start, end, warning: visit?.warning },
      }} onBook={(choice, looked) => {
        const others = kept.filter((id) => id !== booking.id);
        if (isThere(choice)) setKept([...others, booking.id]);
        else {
          setChosen({ ...chosen, [booking.id]: { choice, days: looked } });
          setKept(others);
        }
        backToList();
      }} />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => {
      if (open) return;
      if (changing) backToList();
      else onClose();
    }}>
      {changing ? form(changing) : (
        <DialogContent className="sm:max-w-md" onOpenAutoFocus={(event) => showVisit(event, returnTo)}>
          <DialogHeader isPinned>
            <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">
              {heading()}
            </DialogTitle>
            {people && !isOnePerson && <p className="text-sm"><EachName people={busy} /></p>}
            {people && dates.length === 1 && <p className="text-sm text-app-muted first-letter:uppercase">{formatWallDay(date, t.locale)}</p>}
            <DialogDescription className="sr-only">{t("tasks.planMoveAria")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
            {dates.length > 1 && (
              <div className="space-y-1.5">
                <Label htmlFor="move-from">{t("tasks.planMoveFrom")}</Label>
                <SimpleSelect id="move-from" value={date} options={dates.map((day) => ({ value: day, label: formatWallDay(day, t.locale) }))}
                  onValueChange={(day) => { setDate(day); setTo(undefined); startOver(); }} />
              </div>
            )}
            <div className="grid gap-3 min-[360px]:grid-flow-col min-[360px]:auto-cols-fr empty:hidden">
              {!people && !isOnePerson && busy.length > 0 && (
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="move-whose">{t("tasks.planWhose")}</Label>
                  <SimpleSelect id="move-whose" value={person ?? EVERYBODY} options={[
                    { value: EVERYBODY, label: t("tasks.planEverybody") }, ...busy.map(({ id }) => ({ value: id, label: nameOf(id) })),
                  ]} onValueChange={(id) => { setPerson(id === EVERYBODY ? undefined : id); startOver(); }} />
                </div>
              )}
              {person !== undefined && week.people.length > 1 && (
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="move-who-goes">{t("tasks.planWhoGoes")}</Label>
                  <SimpleSelect id="move-who-goes" value={going ?? WHOEVER_IS_FREE} onValueChange={(id) => { setWho(id); setChosen({}); }} options={[
                    { value: person, label: nameOf(person) }, { value: WHOEVER_IS_FREE, label: t("tasks.planWhoeverIsFree") },
                    ...week.people.filter(({ id }) => id !== person).map(({ id }) => ({ value: id, label: nameOf(id) })),
                  ]} />
                </div>
              )}
            </div>
            <fieldset className="min-w-0 space-y-1.5">
              <legend className="sr-only">{t("tasks.planDays")}</legend>
              <BookingDaysGrid shown={shown} chosen={move ? [to ?? move.to] : []} today={week.today} onPick={setTo}
                isOff={(day) => areAllOff(working, day)}
                isBooked={(day) => hasWork(week, working.map(({ id }) => id), day)}
                isDisabled={(day) => day < week.today || (day === date && !giveTo && !isShared) || (move?.full?.includes(day) ?? false)} />
            </fieldset>
            {isError && <LoadError variant="inline" onRetry={() => void refetch()} />}
            {!move && !isError && <ListSkeleton rows={bookings.length} />}
            {move && !isError && (
              <ul aria-label={t("tasks.planNewTimes")} aria-busy={isPlaceholderData} className="space-y-1.5">
                {rows.map(({ crew, visit }) => {
                  const [{ id, start, end }] = crew;
                  const title = visit?.title ?? taskOf(crew)?.title ?? "";
                  const stays = isKept(crew);
                  return (
                    <VisitRow key={id} id={id} title={title} isOn={!stays} onOpen={() => setChanging(crew)}
                      onToggle={rows.length > 1 ? (isOn) => setKept(isOn ? kept.filter((other) => other !== id) : [...kept, id]) : undefined}>
                      {visit && !stays ? (
                        <WhereItLands visit={{ ...visit, warning: warningOf(crew, visit) }} names={namesOn(visit.assignee_ids)}
                          repeats={taskOf(crew)?.repeats} isShared={isShared} day={isElsewhere(visit) ? formatScheduleDay(visit.date, t.locale) : undefined} />
                      ) : (
                        <>
                          <span className="block break-words text-sm font-medium">{title}</span>
                          <span className="block text-[13px] text-app-muted tabular-nums">
                            {stays ? [
                              t("tasks.planStays", { when: formatWallTimes(start, end, t.locale) }),
                              ...namesOn(crew.flatMap(({ assignee_id }) => assignee_id ?? [])),
                            ].join(", ") : formatWallTimes(start, end, t.locale)}
                          </span>
                        </>
                      )}
                    </VisitRow>
                  );
                })}
                {rows.length === 0 && <li className="text-sm text-app-muted">{t("tasks.planMoveNone")}</li>}
              </ul>
            )}
            <DialogFooter isPinned className="flex-col">
              <Button type="submit" size="sm" disabled={!isReady || saving} onClick={ignoreSecondClick}>
                {buttonWords()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
