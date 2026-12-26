"use client";

import { Plus, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { MemberAvatar } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { formatScheduleDay, formatShortWeekday, formatWallDay, formatWallTimes } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { WEEK_DAYS } from "./day-keys";
import { bookedOn, tasksToBook, warningText } from "./planner-data";
import type { PlannerBooking, PlannerPerson, PlannerTask, PlannerWeek } from "./planner-data";

const TASK_MIME = "application/x-loonext-task";
const BOOKING_MIME = "application/x-loonext-booking";

export interface PlannerActions {
  /** False for somebody who can look but not book. */
  canBook: boolean;
  /** Null books a day nobody is going to yet. */
  onBook: (personId: string | null, date: string) => void;
  onOpen: (booking: PlannerBooking) => void;
  /** Moves everything on a day. */
  onMoveDay: (date: string) => void;
  /** Whether this person's days off are theirs to change. */
  canSetOff: (person: PlannerPerson) => boolean;
  onTimeOff: (person: PlannerPerson) => void;
}

function bookingsOn(week: PlannerWeek, personId: string | null, date: string) {
  return week.bookings.filter((booking) => booking.assignee_id === personId && booking.date === date);
}

function PersonName({ person }: { person: PlannerPerson }) {
  const t = useT();
  const name = person.name ?? t("tasks.teammate");
  return (
    <p className="flex min-w-0 items-start gap-2 text-sm font-medium">
      <MemberAvatar name={name} memberId={person.id} className="mt-px" />
      <span className="min-w-0 break-words">{name}</span>
    </p>
  );
}

function TimeOffButton({ person, onTimeOff, className, variant }: {
  person: PlannerPerson;
  onTimeOff: (person: PlannerPerson) => void;
  className: string;
  variant: "link" | "secondary";
}) {
  const t = useT();
  return (
    <Button variant={variant} size="sm" className={cn("font-normal", variant === "link" && "text-app-muted", className)} onClick={() => onTimeOff(person)}
      aria-label={t("tasks.planTimeOffTitle", { name: person.name ?? t("tasks.teammate") })}>{t("tasks.planTimeOff")}</Button>
  );
}

function BookingCard({ booking, task, draggable, roomy, onOpen }: {
  booking: PlannerBooking;
  task: PlannerTask;
  draggable: boolean;
  roomy?: boolean;
  onOpen: (booking: PlannerBooking) => void;
}) {
  const t = useT();
  const warning = booking.warning && warningText(booking.warning, t);
  const time = formatWallTimes(booking.start, booking.end, t.locale);
  return (
    <button type="button" draggable={draggable} title={roomy ? undefined : [task.title, time, warning].filter(Boolean).join("\n")}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(BOOKING_MIME, booking.id);
      }}
      onClick={() => onOpen(booking)}
      className={cn(
        "block w-full rounded-md bg-app-tint text-left text-app-ink transition-colors hover:bg-app-tint-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        roomy ? "px-3 py-2.5" : "px-2 py-1.5",
      )}>
      <span className={cn("block text-app-muted tabular-nums", roomy ? "text-[13px]" : "text-[11px] leading-4")}>{time}</span>
      <span className={cn("block break-words font-medium", roomy ? "text-sm" : "line-clamp-3 text-xs", task.done && "line-through")}>{task.title}</span>
      {warning && <span className={cn("mt-0.5 flex items-start gap-1", roomy ? "text-[13px]" : "text-[11px] leading-4")}>
        <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" strokeWidth={2} aria-hidden />
        <span className={cn(!roomy && "line-clamp-2")}>{warning}</span>
      </span>}
    </button>
  );
}

/** People down the side, days across. The first row is for visits nobody is going to yet. Drop a task or a booking on a day, or press an empty one. */
export function WeekGrid({ week, canBook, onBook, onOpen, canSetOff, onTimeOff, onMoveDay, onDropTask, onMove }: PlannerActions & {
  week: PlannerWeek;
  onDropTask: (taskId: string, personId: string | null, date: string) => void;
  onMove: (bookingId: string, personId: string | null, date: string) => void;
}) {
  const t = useT();
  const [over, setOver] = useState<string | null>(null);
  const days = week.days.slice(0, WEEK_DAYS);
  const tasks = new Map(week.tasks.map((task) => [task.id, task]));
  const quiet = (date: string) =>
    week.people.every((person) => person.days[date]?.off) && !week.bookings.some((booking) => booking.date === date);
  const hasNobodyRow = (canBook && week.people.length > 1) || days.some((date) => bookingsOn(week, null, date).length > 0);

  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      <table className="w-full table-fixed border-collapse text-left">
        <colgroup>
          <col className="w-32" />
          {days.map((date) => <col key={date} className={cn(quiet(date) && "w-14")} />)}
        </colgroup>
        <thead>
          <tr className="border-b border-app-line">
            <th scope="col"><span className="sr-only">{t("tasks.planWho")}</span></th>
            {days.map((date) => (
              <th key={date} scope="col" className="px-2 py-2.5 align-top text-[13px] font-medium">
                <span className="sr-only">{formatWallDay(date, t.locale)}</span>
                <span aria-hidden className={cn("inline-flex items-center gap-1.5", date !== week.today && "text-app-muted")}>
                  {formatShortWeekday(date, t.locale)}
                  <span className={cn("tabular-nums", date === week.today &&
                    "grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground")}>
                    {Number(date.slice(-2))}
                  </span>
                </span>
                {canBook && bookedOn(week, date).length > 0 && (
                  <Button variant="link" size="sm" className="block h-6 p-0 text-xs font-normal text-app-muted" onClick={() => onMoveDay(date)}
                    aria-label={t("tasks.planMoveDayTitle", { day: formatWallDay(date, t.locale) })}>{t("tasks.planMove")}</Button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...(hasNobodyRow ? [null] : []), ...week.people].map((person) => (
            <tr key={person?.id ?? "nobody"} className="border-b border-app-line last:border-b-0">
              <th scope="row" className="p-3 align-top font-normal">
                {person ? <PersonName person={person} /> : <p className="text-sm font-medium">{t("tasks.planNobody")}</p>}
                {person && canSetOff(person) && <TimeOffButton person={person} onTimeOff={onTimeOff} variant="link" className="h-auto p-0 pl-[26px] text-xs" />}
              </th>
              {days.map((date) => {
                const personId = person?.id ?? null;
                const cell = `${personId}:${date}`;
                const day = formatWallDay(date, t.locale);
                const label = person
                  ? t("tasks.planBookOn", { name: person.name ?? t("tasks.teammate"), day })
                  : t("tasks.planBookNobodyOn", { day });
                return (
                  <td key={date} className={cn("relative p-1 align-top", person ? "h-24" : "h-14", person?.days[date]?.off && "bg-app-inset", over === cell && "outline-2 -outline-offset-2 outline-ring")}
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
                      const bookingId = event.dataTransfer.getData(BOOKING_MIME);
                      if (taskId) onDropTask(taskId, personId, date);
                      else if (bookingId) onMove(bookingId, personId, date);
                    }}>
                    {canBook && <button type="button" aria-label={label} onClick={() => onBook(personId, date)}
                      className="group absolute inset-0 flex items-end justify-center p-1.5 text-app-muted hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <Plus className="size-4 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" strokeWidth={1.75} aria-hidden />
                    </button>}
                    <div className="pointer-events-none relative space-y-1 pb-5 *:pointer-events-auto">
                      {bookingsOn(week, personId, date).map((booking) => {
                        const task = tasks.get(booking.task_id);
                        return task && <BookingCard key={booking.id} booking={booking} task={task} draggable={canBook} onOpen={onOpen} />;
                      })}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One day at a time, for a phone. */
export function DayList({ week, date, canBook, onDate, onBook, onOpen, canSetOff, onTimeOff, onMoveDay }: PlannerActions & {
  week: PlannerWeek;
  date: string;
  onDate: (date: string) => void;
}) {
  const t = useT();
  const tasks = new Map(week.tasks.map((task) => [task.id, task]));
  const nobodyYet = bookingsOn(week, null, date);
  const card = (booking: PlannerBooking) => {
    const task = tasks.get(booking.task_id);
    return task && <BookingCard key={booking.id} booking={booking} task={task} draggable={false} roomy onOpen={onOpen} />;
  };
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-7 gap-1">
        {week.days.slice(0, WEEK_DAYS).map((day) => {
          const booked = week.bookings.some((booking) => booking.date === day);
          return (
            <button key={day} type="button" aria-pressed={day === date} onClick={() => onDate(day)}
              className={cn(
                "flex h-14 flex-col items-center justify-center rounded-app-ctrl text-sm font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                day === date ? "bg-primary text-primary-foreground" : "text-app-ink hover:bg-app-hover",
              )}>
              <span className={cn("text-[11px] font-normal", day !== date && "text-app-muted")}>{formatShortWeekday(day, t.locale)}</span>
              {` ${Number(day.slice(-2))}`}
              <span aria-hidden className={cn("mt-0.5 size-1 rounded-full", booked && "bg-current")} />
            </button>
          );
        })}
      </div>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 className="text-base font-semibold first-letter:uppercase">{formatWallDay(date, t.locale)}</h2>
        {canBook && bookedOn(week, date).length > 0 && (
          <Button variant="outline" size="sm" onClick={() => onMoveDay(date)}>{t("tasks.planMoveDay")}</Button>
        )}
      </div>
      <ul className="space-y-5">
        {nobodyYet.length > 0 && (
          <li className="space-y-2">
            <p className="flex min-h-9 items-center text-sm font-medium">{t("tasks.planNobody")}</p>
            {nobodyYet.map(card)}
          </li>
        )}
        {week.people.map((person) => {
          const bookings = bookingsOn(week, person.id, date);
          const name = person.name ?? t("tasks.teammate");
          return (
            <li key={person.id} className="space-y-2">
              <div className="flex min-h-9 items-center gap-1">
                <PersonName person={person} />
                {canSetOff(person) && <TimeOffButton person={person} onTimeOff={onTimeOff} variant="secondary" className="ml-auto" />}
                {canBook && <Button variant="ghost" size="icon" className={cn(!canSetOff(person) && "ml-auto")} aria-label={t("tasks.planBookOn", { name, day: formatWallDay(date, t.locale) })}
                  onClick={() => onBook(person.id, date)}><Plus strokeWidth={1.75} aria-hidden /></Button>}
              </div>
              {bookings.length === 0 && <p className="text-sm text-app-muted">{t(person.days[date]?.off ? "tasks.planOff" : "tasks.planNothing")}</p>}
              {bookings.map(card)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ToBook({ week, canBook, onBookAll, onPick }: {
  week: PlannerWeek;
  canBook: boolean;
  onBookAll: () => void;
  onPick: (task: PlannerTask) => void;
}) {
  const t = useT();
  const waiting = tasksToBook(week);
  return (
    <section aria-labelledby="planner-to-book">
      <div className="flex min-h-9 items-center justify-between gap-2 pb-2">
        <h2 id="planner-to-book" className="text-sm font-semibold">{t("tasks.planToBook")}</h2>
        {canBook && waiting.length > 1 && (
          <Button variant="outline" size="sm" onClick={onBookAll}>{t("tasks.planBookAll")}</Button>
        )}
      </div>
      {waiting.length === 0 && <p className="text-sm text-app-muted">{t("tasks.planAllBooked")}</p>}
      <ul className="space-y-1.5 xl:max-h-[calc(100dvh-10rem)] xl:overflow-y-auto">
        {waiting.map((task) => (
          <li key={task.id}>
            <button type="button" draggable={canBook} onClick={() => onPick(task)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(TASK_MIME, task.id);
              }}
              className={cn("block w-full rounded-md bg-app-paper px-3 py-2 text-left hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", canBook && "lg:cursor-grab")}>
              <span className="block break-words text-sm font-medium">{task.title}</span>
              {task.due && <span className={cn("block text-[13px]", task.due < week.today ? "text-warning" : "text-app-muted")}>
                {t("tasks.planDue", { day: formatScheduleDay(task.due, t.locale) })}
              </span>}
            </button>
          </li>
        ))}
      </ul>
      {week.more_tasks && <p className="pt-2 text-[13px] text-app-muted">{t("tasks.planMoreTasks")}</p>}
    </section>
  );
}
