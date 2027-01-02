"use client";

import { CalendarOff, ChevronDown, ChevronLeft, ChevronRight, Hourglass, ListTodo, Plus, Repeat, TriangleAlert, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";

import { MemberAvatar } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RecordMenuItems } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatShortWeekday, formatWallDay, formatWallDays, formatWallTimes } from "@/lib/format/time";
import type { RecordAction, RecordSubAction } from "@/lib/record-actions/types";
import { cn } from "@/lib/utils";

import { mondayOf, shiftDay, WEEK_DAYS } from "./day-keys";
import { areAllOff, awayOn, bookedOn, namesOf, needsLook, pastDue, pickedText, rowsOf, tasksOffered, tasksToBook, visitOf, warningText } from "./planner-data";
import type { PlannerBooking, PlannerPerson, PlannerTask, PlannerWarning, PlannerWeek, TimeOff } from "./planner-data";
import { useTaskClock } from "./task-clock";

const TASK_MIME = "application/x-loonext-task";
const BOOKING_MIME = "application/x-loonext-booking";

export interface PlannerActions {
  /** False for somebody who can look but not book. */
  canBook: boolean;
  /** With no people it books a day nobody is going to yet. Without a day, the first one with room. */
  onBook: (people: string[], date?: string) => void;
  onOpen: (booking: PlannerBooking) => void;
  /** Moves everything on one of these days, or only what these people have. */
  onMoveDay: (dates: string[], people?: string[]) => void;
  /** Pushes what these people still have today back. */
  onLate: (people: string[]) => void;
  /** Whether this person's days off are theirs to change. */
  canSetOff: (person: PlannerPerson) => boolean;
  onTimeOff: (person: PlannerPerson) => void;
}

const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function bookingsOn(week: PlannerWeek, personId: string | null, date: string) {
  return week.bookings.filter((booking) => booking.assignee_id === personId && booking.date === date);
}

const canMove = (week: PlannerWeek, personId: string | null, date: string) =>
  bookedOn(week, date).some((booking) => booking.assignee_id === personId);

/** Several names. A line ends between two of them and not inside one. */
export function EachName({ people, last }: { people: readonly PlannerPerson[]; last?: ReactNode }) {
  const t = useT();
  const whole = people.length > 1 ? "inline-block max-w-full" : undefined;
  return (
    <>
      {people.slice(0, -1).map((person) => (
        <Fragment key={person.id}><span className={whole}>{namesOf([person], t)},</span>{" "}</Fragment>
      ))}
      <span className={whole}>{last ?? namesOf(people.slice(-1), t)}</span>
    </>
  );
}

/** Who shares a row, and behind their names what can be done for them. */
function RowNames({ people, note, actions, menuSide, className }: {
  people: PlannerPerson[];
  note?: string;
  actions: RecordAction[];
  menuSide?: "right";
  className?: string;
}) {
  const t = useT();
  const canOpen = actions.some(({ allowed }) => allowed);
  const last = namesOf(people.slice(-1), t);
  // The half of a double name counts, so it breaks at the hyphen.
  const lastWord = last.slice(Math.max(last.lastIndexOf(" "), last.lastIndexOf("-")) + 1);
  const isCrew = people.length > 1;
  const shape = cn("flex w-full min-w-0 items-center gap-2 text-left text-sm font-medium", className, isCrew && "items-start py-3");
  const content = (
    <>
      {isCrew
        ? <span className="grid h-5 w-[18px] shrink-0 place-items-center"><Users className="size-4 text-app-muted" strokeWidth={1.75} aria-hidden /></span>
        : <MemberAvatar name={last} memberId={people[0].id} />}
      <span className="min-w-0">
        <span className="block break-words">
          <EachName people={people} last={(
            <>
              {last.slice(0, last.length - lastWord.length)}
              {/* The arrow stays on the line of the last word. */}
              <span className={cn(canOpen && "whitespace-nowrap")}>
                {lastWord}
                {canOpen && <ChevronDown className="ml-1 inline size-4 align-[-3px] text-app-muted" strokeWidth={1.75} aria-hidden />}
              </span>
            </>
          )} />
        </span>
        {note && <span className="block text-[13px] font-normal text-app-muted">{note}</span>}
      </span>
    </>
  );
  if (!canOpen) return <p className={shape}>{content}</p>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(shape, "hover:bg-app-hover data-[state=open]:bg-app-hover", RING)}>
        {content}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={menuSide} align="start"><RecordMenuItems actions={actions} variant="dropdown" /></DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What can be done for the people in a row. */
function useRowActions(week: PlannerWeek, { canBook, onBook, onMoveDay, onLate, canSetOff, onTimeOff }: PlannerActions) {
  const t = useT();
  /** `date` is the only day on screen. `booked` are the days with a visit that can still move. */
  return (people: PlannerPerson[], booked: string[], date?: string): RecordAction[] => {
    const ids = people.map(({ id }) => id);
    const whose: RecordSubAction[] = people.filter(canSetOff).map((person) =>
      ({ id: person.id, label: namesOf([person], t), onSelect: () => onTimeOff(person) }));
    return [
      {
        id: "planBookTask", label: t("tasks.planBookTask"), group: "primary",
        allowed: canBook && !(date && people.some((person) => awayOn(person, date))), onSelect: () => onBook(ids, date),
      },
      {
        id: "planLate", label: t("tasks.planLate"), group: "primary",
        allowed: canBook && (date ?? week.today) === week.today && (week.can_run_late?.includes(ids[0]) ?? false), onSelect: () => onLate(ids),
      },
      {
        id: "planMoveVisits", label: t("tasks.planMoveVisits"), group: "primary",
        allowed: canBook && booked.length > 0, onSelect: () => onMoveDay(booked, ids),
      },
      {
        id: "planTimeOff", label: t("tasks.planTimeOff"), group: "primary", allowed: whose.length > 0,
        // One person's is opened by the line itself.
        ...(whose.length > 1 ? { submenu: whose } : { onSelect: whose.at(0)?.onSelect }),
      },
    ];
  };
}

/** Over the visits that still need somebody. */
function NobodyYet({ className }: { className?: string }) {
  const t = useT();
  return (
    <p className={cn("flex items-center gap-2 text-sm font-medium", className)}>
      <TriangleAlert className="size-4 shrink-0 text-warning" strokeWidth={2} aria-hidden />{t("tasks.planNobody")}
    </p>
  );
}

/** Somebody's day off. Striped, so nobody takes it for a day with nothing booked. Pressing it changes it. */
function AwayBand({ person, off, shownUntil, isBooked, onTimeOff, className }: {
  person: PlannerPerson;
  off: TimeOff;
  /** The last day on screen. The band says which days only if some of them come later. */
  shownUntil: string;
  /** Visits are still theirs that day, so somebody has to look at it. */
  isBooked: boolean;
  /** Absent for somebody who can't change it. */
  onTimeOff?: (person: PlannerPerson) => void;
  className?: string;
}) {
  const t = useT();
  const label = off.to > shownUntil ? t("tasks.planOffDays", { days: formatWallDays(off.from, off.to, t.locale) }) : t("tasks.planOff");
  const shape = cn("flex w-full text-left text-app-ink", className);
  const content = (
    // The words sit on a plain patch, so the stripes never run through them.
    <span className="min-w-0 rounded-md bg-app-inset px-1.5 py-1 break-words">
      {isBooked
        ? <TriangleAlert className="mr-1.5 inline size-4 align-[-3px] text-warning" strokeWidth={2} role="img" aria-label={t("tasks.planNeedsLook")} />
        : <CalendarOff className="mr-1.5 inline size-4 align-[-3px]" strokeWidth={1.75} aria-hidden />}
      {label}
    </span>
  );
  if (!onTimeOff) return <p className={shape}>{content}</p>;
  return (
    <button type="button" onClick={() => onTimeOff(person)} className={cn(shape, "transition-opacity hover:opacity-80", RING)}
      aria-label={[label, t("tasks.planTimeOffTitle", { name: person.name ?? t("tasks.teammate") }), isBooked && t("tasks.planNeedsLook")].filter(Boolean).join(", ")}>
      {content}
    </button>
  );
}

/** What is wrong with a visit. Without a `warning`, that nobody goes yet. */
export function WarningLine({ warning, className }: { warning?: PlannerWarning; className?: string }) {
  const t = useT();
  const clock = useTaskClock();
  return (
    <span className={cn("mt-0.5 flex items-start gap-1 text-[13px]", className)}>
      <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
      <span>{warning ? warningText(warning, clock, t) : t("tasks.planNobody")}</span>
    </span>
  );
}

function BookingCard({ booking, late, moves, task, isUnderOff, draggable, roomy, onOpen }: {
  booking: PlannerBooking;
  /** It comes after the task is due. */
  late: PlannerWarning | null;
  /** Who else in the row has the same visit. Dragging it takes them all along. */
  moves?: PlannerBooking[];
  task: PlannerTask;
  /** Their day off is said right above, for all of them. */
  isUnderOff: boolean;
  draggable: boolean;
  roomy?: boolean;
  onOpen: (booking: PlannerBooking) => void;
}) {
  const t = useT();
  const clock = useTaskClock();
  const warning = booking.warning ?? late;
  const shown = isUnderOff && warning?.reason === "off" ? null : warning;
  const time = formatWallTimes(booking.start, booking.end, t.locale);
  const place = task.place?.join(", ");
  return (
    <button type="button" draggable={draggable} title={roomy ? undefined : [task.title, place, time, warning && warningText(warning, clock, t)].filter(Boolean).join("\n")}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(BOOKING_MIME, (moves ?? [booking]).map(({ id }) => id).join(","));
      }}
      onClick={() => onOpen(booking)}
      className={cn(
        "block w-full rounded-md bg-app-tint text-left text-app-ink transition-colors hover:bg-app-tint-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        roomy ? "px-3 py-2.5" : "px-2 py-1.5",
      )}>
      <span className={cn("block text-app-muted tabular-nums", roomy ? "text-[13px]" : "text-[11px] leading-4 text-balance")}>
        {time}
        {task.repeats && <Repeat className="ml-1 inline size-3 align-[-1px]" strokeWidth={2} role="img" aria-label={t("tasks.repeats")} />}
      </span>
      <span className={cn("block break-words font-medium", roomy ? "text-sm" : "line-clamp-3 text-xs", task.done && "line-through")}>{task.title}</span>
      {/* A day of the week on a computer has room for one of the two. */}
      {place && <span className={cn("block text-app-muted", roomy ? "mt-0.5 text-[13px] break-words" : "truncate text-[11px] leading-4")}>{roomy ? place : task.place?.[0]}</span>}
      {shown && <WarningLine warning={shown} className={roomy ? undefined : "text-[11px] leading-4"} />}
    </button>
  );
}

/** The week on screen, the ones before and after it, and the way back to this one. */
export function WeekNav({ date, today, isWholeWeek = false, onDate, className }: {
  date: string;
  today: string;
  /** The whole week is in view, so any day in it is this week. */
  isWholeWeek?: boolean;
  onDate: (date: string) => void;
  className?: string;
}) {
  const t = useT();
  const monday = mondayOf(date);
  const isNow = isWholeWeek ? monday === mondayOf(today) : date === today;
  return (
    <div className={cn("flex items-center lg:gap-1", className)}>
      <Button variant="ghost" size="icon" aria-label={t("tasks.planPrevWeek")} onClick={() => onDate(shiftDay(date, -WEEK_DAYS))}>
        <ChevronLeft strokeWidth={1.75} aria-hidden />
      </Button>
      <span className="flex-1 text-center text-sm font-medium whitespace-nowrap tabular-nums lg:min-w-32">
        {formatWallDays(monday, shiftDay(monday, WEEK_DAYS - 1), t.locale)}
      </span>
      <Button variant="ghost" size="icon" aria-label={t("tasks.planNextWeek")} onClick={() => onDate(shiftDay(date, WEEK_DAYS))}>
        <ChevronRight strokeWidth={1.75} aria-hidden />
      </Button>
      {/* Always there, so the arrow beside it never moves from under a thumb. */}
      <Button variant="ghost" size="sm" className="ml-auto" disabled={isNow} onClick={() => onDate(today)}>{t("tasks.today")}</Button>
    </div>
  );
}

/** People down the side, days across. The first row is for visits nobody is going to yet. Drop a task or a booking on a day, or press an empty one. */
export function WeekGrid({ week, onDropTask, onMove, ...actions }: PlannerActions & {
  week: PlannerWeek;
  onDropTask: (taskId: string, people: string[], date: string) => void;
  onMove: (bookingIds: string[], people: string[], date: string) => void;
}) {
  const { canBook, onBook, onOpen, canSetOff, onTimeOff, onMoveDay } = actions;
  const t = useT();
  const actionsFor = useRowActions(week, actions);
  const [over, setOver] = useState<string | null>(null);
  const days = week.days.slice(0, WEEK_DAYS);
  const tasks = new Map(week.tasks.map((task) => [task.id, task]));
  const hasNobodyRow = days.some((date) => bookingsOn(week, null, date).length > 0);

  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      <table className="w-full table-fixed border-collapse text-left">
        <colgroup>
          <col className="w-40 xl:w-48" />
          {days.map((date) => <col key={date} />)}
        </colgroup>
        <thead>
          <tr className="border-b border-app-line">
            <th scope="col"><span className="sr-only">{t("tasks.planWho")}</span></th>
            {days.map((date) => (
              <th key={date} scope="col" className="p-1 align-top text-[13px] font-medium">
                <DayHeading date={date} today={week.today} onMove={canBook && bookedOn(week, date).length > 0 ? () => onMoveDay([date]) : undefined} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...(hasNobodyRow ? [[]] : []), ...rowsOf(week, days)].map((people) => {
            // Everybody in a row has the same week, so the first one's is everybody's.
            const person = people.at(0);
            const personId = person?.id ?? null;
            const ids = people.map(({ id }) => id);
            const booked = days.filter((date) => canMove(week, personId, date));
            return <tr key={personId ?? "nobody"} className="border-b border-app-line last:border-b-0">
              <th scope="row" className="p-1 align-top font-normal">
                {person
                  ? <RowNames people={people} className="min-h-11 rounded-app-ctrl p-2" actions={actionsFor(people, booked)} menuSide="right" />
                  : <NobodyYet className="p-2" />}
              </th>
              {days.map((date, index) => {
                const off = person && awayOn(person, date);
                /** The days off in a row on which visits are still theirs. */
                const left = off ? booked.filter((day) => off.from <= day && day <= off.to) : [];
                const isBooked = left.includes(date);
                // Said once for all of them, and again over the visits that are still theirs. The first of those has the button.
                const showsOff = off && (index === 0 || off.from === date || isBooked);
                const cell = `${personId}:${date}`;
                const day = formatWallDay(date, t.locale);
                const label = person
                  ? t("tasks.planBookOn", { name: namesOf(people, t), day })
                  : t("tasks.planBookNobodyOn", { day });
                return (
                  <td key={date} className={cn("relative p-1 align-top", person ? "h-24" : "h-14", person?.days[date]?.off && "app-hatch", over === cell && "outline-2 -outline-offset-2 outline-ring")}
                    onDragOver={(event) => {
                      if (!canBook || !event.dataTransfer.types.some((type) => type === TASK_MIME || type === BOOKING_MIME)) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setOver(cell);
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setOver(null);
                      const taskId = event.dataTransfer.getData(TASK_MIME);
                      const moved = event.dataTransfer.getData(BOOKING_MIME);
                      if (taskId) onDropTask(taskId, ids, date);
                      else if (moved) onMove(moved.split(","), ids, date);
                    }}>
                    {canBook && <button type="button" aria-label={label} onClick={() => onBook(ids, date)}
                      className="group absolute inset-0 flex items-end justify-center p-1.5 text-app-muted hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <Plus className="size-4 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" strokeWidth={1.75} aria-hidden />
                    </button>}
                    <div className="pointer-events-none relative space-y-1 pb-5 *:pointer-events-auto">
                      {showsOff && <AwayBand person={person} off={off} shownUntil={days.at(-1) ?? date} isBooked={isBooked} onTimeOff={canSetOff(person) ? onTimeOff : undefined}
                        className="text-xs" />}
                      {showsOff && canBook && left.at(0) === date && (
                        // Filled in the dark too, or the stripes would run through its words.
                        <Button variant="outline" size="sm" className="h-auto min-h-7 w-full dark:border-accent dark:bg-app-paper px-1.5 py-1 text-xs whitespace-normal" onClick={() => onMoveDay(left, ids)}>
                          {t("tasks.planMoveVisits")}
                        </Button>
                      )}
                      {bookingsOn(week, personId, date).map((booking) => {
                        const task = tasks.get(booking.task_id);
                        return task && <BookingCard key={booking.id} booking={booking} late={pastDue(week, booking)} task={task} isUnderOff={showsOff ?? false} draggable={canBook} onOpen={onOpen}
                          moves={visitOf(week, booking).filter(({ assignee_id }) => assignee_id === personId || ids.includes(assignee_id ?? ""))} />;
                      })}
                    </div>
                  </td>
                );
              })}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A day at the top of the week. With something booked it moves the whole day. */
function DayHeading({ date, today, onMove }: { date: string; today: string; onMove?: () => void }) {
  const t = useT();
  const weekday = formatShortWeekday(date, t.locale);
  const number = Number(date.slice(-2));
  const shown = (
    <span aria-hidden className={cn("inline-flex items-center gap-1.5", date !== today && "text-app-muted")}>
      {weekday}{" "}
      <span className={cn("tabular-nums", date === today && "grid size-6 place-items-center rounded-full text-xs ring-[1.5px] ring-current")}>
        {number}
      </span>
      {onMove && <ChevronDown className="size-3.5 shrink-0" strokeWidth={1.75} />}
    </span>
  );
  if (!onMove) return <span className="flex min-h-9 items-center px-1.5"><span className="sr-only">{formatWallDay(date, t.locale)}</span>{shown}</span>;
  return (
    // What is read out starts with the words on screen, for somebody who says them to press it.
    <button type="button" onClick={onMove} title={t("tasks.planMoveDay")} aria-label={`${weekday} ${number}, ${t("tasks.planMoveDay")}`}
      className={cn("flex min-h-9 w-full items-center rounded-app-ctrl px-1.5 text-left hover:bg-app-hover", RING)}>
      {shown}
    </button>
  );
}

/** One day at a time, for a phone. */
export function DayList({ week, date, onDate, ...actions }: PlannerActions & {
  week: PlannerWeek;
  date: string;
  onDate: (date: string) => void;
}) {
  const { canBook, onOpen, canSetOff, onTimeOff, onMoveDay } = actions;
  const t = useT();
  const actionsFor = useRowActions(week, actions);
  const tasks = new Map(week.tasks.map((task) => [task.id, task]));
  const nobodyYet = bookingsOn(week, null, date);
  const isAlone = week.people.length === 1;
  /** Somebody who never works this weekday, with nothing booked, is only a name at the end. */
  const isIdle = (person: PlannerPerson) => !isAlone && (person.days[date]?.off ?? false) &&
    !awayOn(person, date) && bookingsOn(week, person.id, date).length === 0;
  const idle = week.people.filter(isIdle);
  const canPlan = canBook || idle.some(canSetOff);
  const cards = (bookings: PlannerBooking[], isUnderOff = false) => bookings.map((booking) => {
    const task = tasks.get(booking.task_id);
    return task && <BookingCard key={booking.id} booking={booking} late={pastDue(week, booking)} task={task} isUnderOff={isUnderOff} draggable={false} roomy onOpen={onOpen} />;
  });
  return (
    <div className="space-y-3">
      <WeekNav date={date} today={week.today} onDate={onDate} className="-mx-2" />
      <WeekStrip week={week} date={date} onDate={onDate} />
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 className="text-base font-semibold first-letter:uppercase">{formatWallDay(date, t.locale)}</h2>
        {canBook && bookedOn(week, date).length > 0 && (
          <Button variant="outline" size="sm" onClick={() => onMoveDay([date])}>{t("tasks.planMoveDay")}</Button>
        )}
      </div>
      <ul className="divide-y divide-app-line-soft overflow-hidden rounded-app-card border border-app-line bg-app-paper">
        {nobodyYet.length > 0 && (
          <li className="space-y-2 px-4 pt-3 pb-4">
            <NobodyYet />
            {cards(nobodyYet)}
          </li>
        )}
        {rowsOf(week, [date]).filter(([person]) => !isIdle(person)).map((people) => {
          const [person] = people;
          const bookings = bookingsOn(week, person.id, date);
          const off = awayOn(person, date);
          const isBooked = canMove(week, person.id, date);
          return (
            <li key={person.id}>
              <RowNames people={people} className="min-h-12 gap-3 px-4 py-2"
                note={bookings.length === 0 && !off ? t("tasks.planNothing") : undefined}
                actions={actionsFor(people, isBooked ? [date] : [], date)} />
              {(off !== undefined || bookings.length > 0) && (
                <div className="space-y-2 px-4 pb-4">
                  {off && (
                    <div className="flex flex-wrap items-center gap-2">
                      <AwayBand person={person} off={off} shownUntil={date} isBooked={isBooked} onTimeOff={canSetOff(person) ? onTimeOff : undefined}
                        className="app-hatch min-h-11 w-auto min-w-36 flex-1 items-center rounded-md px-1.5 text-sm" />
                      {canBook && isBooked && (
                        <Button variant="outline" size="sm" onClick={() => onMoveDay([date], people.map(({ id }) => id))}>{t("tasks.planMoveVisits")}</Button>
                      )}
                    </div>
                  )}
                  {cards(bookings, off !== undefined)}
                </div>
              )}
            </li>
          );
        })}
        {idle.length > 0 && (
          <li>
            <NotWorking key={date} names={idle.map((person) => namesOf([person], t))}>
              {canPlan && idle.map((person) => (
                <RowNames key={person.id} people={[person]} className="min-h-12 gap-3 px-4 py-2" actions={actionsFor([person], [], date)} />
              ))}
            </NotWorking>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Who never works that day, in one line. It opens to the people, so what is behind a name is never out of reach. */
function NotWorking({ names, children }: { names: string[]; children: ReactNode }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const words = (
    <>
      <span aria-hidden className="grid h-5 w-8 shrink-0 place-items-center"><CalendarOff className="size-4" strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1">
        {isOpen ? t("tasks.planNeverWorks") : t("tasks.planNotWorking", { names: new Intl.ListFormat(t.locale, { style: "short", type: "unit" }).format(names) })}
      </span>
    </>
  );
  if (!children) return <p className="flex gap-3 px-4 py-3 text-sm text-app-muted">{words}</p>;
  return (
    <>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
        className={cn("flex w-full items-start gap-3 px-4 py-3 text-left text-sm text-app-muted hover:bg-app-hover", RING)}>
        {words}
        <ChevronDown className={cn("mt-0.5 size-4 shrink-0 transition-transform", isOpen && "rotate-180")} strokeWidth={1.75} aria-hidden />
      </button>
      {isOpen && children}
    </>
  );
}

/** Seven days to choose from, with a dot on the ones that have something booked. */
function WeekStrip({ week, date, onDate }: { week: PlannerWeek; date: string; onDate: (date: string) => void }) {
  const t = useT();
  return (
    <div className="grid grid-cols-7 gap-1">
      {week.days.slice(0, WEEK_DAYS).map((day) => {
        const isChosen = day === date;
        const isBooked = week.bookings.some((booking) => booking.date === day);
        const isEverybodyOff = areAllOff(week.people, day);
        return (
          <button key={day} type="button" aria-pressed={isChosen} aria-current={day === week.today ? "date" : undefined} onClick={() => onDate(day)}
            className={cn(
              "flex h-14 flex-col items-center justify-center rounded-app-ctrl text-sm font-medium tabular-nums",
              RING,
              isChosen ? "bg-primary text-primary-foreground" : "text-app-ink hover:bg-app-hover",
              !isChosen && isEverybodyOff && "app-hatch",
              !isChosen && day === week.today && "ring-[1.5px] ring-inset ring-app-ink",
            )}>
            <span className={cn("text-[11px] font-normal", !isChosen && "text-app-muted")}>{formatShortWeekday(day, t.locale)}</span>
            {` ${Number(day.slice(-2))}`}
            {needsLook(week, day)
              ? <TriangleAlert className={cn("size-3", !isChosen && "text-warning")} strokeWidth={2.5} role="img" aria-label={t("tasks.planNeedsLook")} />
              : <span aria-hidden className="grid size-3 place-items-center"><span className={cn("size-1 rounded-full", isBooked && "bg-current")} /></span>}
          </button>
        );
      })}
    </div>
  );
}

const isOverdue = (task: PlannerTask, today: string) => task.due !== null && task.due < today;

/** What to know about a task without a day. Amber when it is somebody's turn. */
function SignedLine({ icon: Sign, isLate = false, children }: { icon: LucideIcon; isLate?: boolean; children: string }) {
  return (
    <span className={cn("flex items-start gap-1.5 text-[13px]", isLate ? "text-warning" : "text-app-muted")}>
      <Sign className="mt-0.5 size-4 shrink-0" strokeWidth={isLate ? 2 : 1.75} aria-hidden />
      {children}
    </span>
  );
}

/** Whose turn it is once a customer was texted times: theirs until they answer. */
function OfferLine({ pickedAt, name }: { pickedAt: string | null; name?: string | null }) {
  const t = useT();
  const clock = useTaskClock();
  if (pickedAt === null) {
    return <SignedLine icon={Hourglass}>{name ? t("tasks.planPicking", { name }) : t("tasks.offerWaiting")}</SignedLine>;
  }
  return <SignedLine icon={TriangleAlert} isLate>{pickedText(pickedAt, name, clock, t)}</SignedLine>;
}

/** The day a task is due, with the triangle once that has passed. Or what its customer has to do with the day. */
export function DueLine({ task, today }: { task: PlannerTask; today: string }) {
  const t = useT();
  if (task.offer) return <OfferLine pickedAt={task.offer.picked_at} name={task.customer_text?.customer} />;
  const isLate = isOverdue(task, today);
  const date = isLate ? task.due : (task.last_day ?? task.due);
  if (!date) return null;
  const day = formatScheduleDay(date, t.locale);
  if (isLate) return <SignedLine icon={TriangleAlert} isLate>{t("inbox.forYouWhyOverdueSince", { when: day })}</SignedLine>;
  const visited = date < today ? "tasks.planLastVisit" : "tasks.planBookedUntil";
  return <span className="block text-[13px] text-app-muted">{t(task.last_day ? visited : "tasks.planDue", { day })}</span>;
}

/** What is waiting for a day, one line until it is pressed, with the customers who are picking one below it. Absent when nothing waits. */
export function ToBookLine({ week, onBookAll, onPick }: {
  week: PlannerWeek;
  onBookAll: () => void;
  onPick: (task: PlannerTask) => void;
}) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const waiting = tasksToBook(week);
  const offered = tasksOffered(week);
  const counted = waiting.length > 0 ? waiting : offered;
  if (counted.length === 0) return null;
  const isOne = counted.length === 1;
  const isLate = waiting.some((task) => Boolean(task.offer) || isOverdue(task, week.today));
  const Sign = waiting.length > 0 ? ListTodo : Hourglass;
  const [one, many] = waiting.length > 0
    ? ["tasks.planWaitingOne", "tasks.planWaitingMany"] as const
    : ["tasks.planPickingOne", "tasks.planPickingMany"] as const;
  return (
    <section className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      <div className="flex items-center gap-2 pr-3">
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
          className={cn("flex min-h-13 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left text-[15px] font-semibold", RING)}>
          {isLate
            ? <TriangleAlert className="size-5 shrink-0 text-warning" strokeWidth={1.75} role="img" aria-label={t("tasks.planNeedsLook")} />
            : <Sign className="size-5 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />}
          <span className="min-w-0">{t(isOne ? one : many, { count: counted.length })}</span>
          <ChevronDown className={cn("size-4 shrink-0 text-app-muted transition-transform", isOpen && "rotate-180")} strokeWidth={1.75} aria-hidden />
        </button>
        {waiting.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => (isOne && !waiting[0].goes_on && !waiting[0].offer ? onPick(waiting[0]) : onBookAll())}>
            {t(isOne ? "tasks.planBook" : "tasks.planBookAll")}
          </Button>
        )}
      </div>
      {isOpen && (
        <ul className="divide-y divide-app-line-soft border-t border-app-line-soft lg:grid lg:grid-cols-3 lg:divide-y-0">
          {[...waiting, ...offered].map((task) => (
            <WaitingTask key={task.id} task={task} today={week.today} onPick={onPick} startsRow={task === offered[0]} />
          ))}
          {week.more_tasks && <li className="px-4 py-2.5 text-[13px] text-app-muted">{t("tasks.planMoreTasks")}</li>}
        </ul>
      )}
    </section>
  );
}

function WaitingTask({ task, today, onPick, startsRow }: {
  task: PlannerTask;
  today: string;
  onPick: (task: PlannerTask) => void;
  startsRow: boolean;
}) {
  return (
    <li className={startsRow ? "lg:col-start-1" : undefined}>
      <button type="button" draggable={!task.offer} onClick={() => onPick(task)}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(TASK_MIME, task.id);
        }}
        className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-app-hover lg:cursor-grab", RING)}>
        <span className="min-w-0 flex-1 lg:flex-none">
          <span className="block break-words text-sm font-medium">{task.title}</span>
          <DueLine task={task} today={today} />
        </span>
        <ChevronRight className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
      </button>
    </li>
  );
}
