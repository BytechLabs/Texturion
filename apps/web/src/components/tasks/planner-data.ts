import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import type { Translate } from "@/i18n/translate";
import { useT } from "@/i18n/provider";
import { apiFetch } from "@/lib/api/client";
import { keys } from "@/lib/api/keys";
import { sendEach } from "@/lib/api/send-each";
import type { BusinessHours, TaskRepeat, TextOffer } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatScheduleDay, formatWallTimes } from "@/lib/format/time";

import { askToText } from "./ask-to-text";
import { mondayOf, shiftDay } from "./day-keys";
import type { TaskClock } from "./task-clock";
import type { RepeatUnit } from "./task-planning";
import { formatWhen, visitWhen } from "./task-when";

/** Two weeks are loaded, so a booking can run into the next one. */
export const LOADED_DAYS = 14;
/** How long a task is booked for when nobody has said. */
const USUAL_MINUTES = 120;
const DAY_MINUTES = 24 * 60;
/** What the server leaves out when it looks for somebody's next free time. */
const SHORTEST_GAP = 60;

export interface PlannerWarning {
  /** `due` and `picked` are said here, the others by the server. */
  reason: "overlap" | "off" | "hours" | "travel" | "window" | "offered" | "due" | "picked";
  minutes?: number;
  title?: string;
  due?: string;
  /** Who may still pick this time, for `offered`. */
  customer?: string | null;
  /** The time the customer chose, where the visit goes to another one. */
  picked?: { at: string; name?: string | null };
}

/** Dates and times are the workspace's own: "2026-12-24", "13:00". */
export interface PlannerBooking {
  id: string;
  task_id: string;
  /** Null when nobody is going yet. */
  assignee_id: string | null;
  date: string;
  start: string;
  end: string;
  warning: PlannerWarning | null;
}

/** Whole days, both ends included. */
export interface TimeOff {
  id: string;
  from: string;
  to: string;
}

export interface PlannerPerson {
  id: string;
  name: string | null;
  hours: BusinessHours;
  own_hours: boolean;
  /** Days they are away, from today or the first day loaded on. */
  time_off: TimeOff[];
  /** `rest` is a weekend nobody said they work. */
  days: Record<string, { off: boolean; rest?: boolean; start: string; end: string; free: string }>;
}

export interface PlannerTask {
  id: string;
  title: string;
  /** Whose it is and where, as far as is known. */
  place?: string[];
  due: string | null;
  done: boolean;
  booked: boolean;
  /** It ran for several days the week before and has nothing booked since, so it is waiting too. */
  goes_on?: boolean;
  /** The day of its last visit, while it waits for the next one. */
  last_day?: string | null;
  /** It is booked again by itself each time it comes round. */
  repeats: boolean;
  /** How it repeats. */
  repeat: TaskRepeat | null;
  /**
   * Its customer was texted times. `picked_at` is the one they chose, when somebody has to look at it, and `picked` the
   * visit that makes. An older server doesn't say.
   */
  offer?: { picked_at: string | null; picked: Pick<PlannerBooking, "date" | "start" | "end"> | null } | null;
  /** Null when there is no customer to text. */
  customer_text?: { customer: string | null } | null;
  minutes: number | null;
  assignee_ids: string[];
}

export interface PlannerWeek {
  today: string;
  /** Today, or the next day with work in it once today has none left. An older server doesn't say. */
  opens_on?: string;
  days: string[];
  people: PlannerPerson[];
  tasks: PlannerTask[];
  bookings: PlannerBooking[];
  /** Times that are out with a customer who hasn't answered. An older server doesn't say. */
  held?: (Pick<PlannerBooking, "task_id" | "date" | "start" | "end"> & { assignee_id: string; customer: string | null })[];
  /** Whoever has a visit today they can still be late for. An older server doesn't say. */
  can_run_late?: string[];
  more_tasks: boolean;
}

type SavedBooking = Omit<PlannerBooking, "warning">;

export interface BookingChange {
  save: SavedBooking[];
  remove: string[];
  /** Only in what the server returns for Undo: who was on each task before. */
  assignees?: { task_id: string; assignee_ids: string[] }[];
  reminders?: { task_id: string; on: boolean }[];
  /** Tasks whose customer can be texted about the visit. The answer has the texts, for somebody to send. */
  texts?: string[];
  /** They are told that somebody runs late, and at once. */
  late?: boolean;
  /** Do the same to the visits after this one, for a task that repeats. */
  later?: boolean;
  /** Make the task repeat from this visit. Without a unit, only in Undo: the task stops and is due when it was before. */
  repeat?: { task_id: string; unit?: RepeatUnit; every?: number; due_on?: string | null; due_at?: string | null };
  /** Only in Undo, sent back as it came: what each repeat said before, and when that was saved. */
  series?: unknown;
  saved_at?: string;
}

interface SavedBookings {
  week: PlannerWeek;
  /** The first problem with what was saved, on whichever day it is. */
  warning: PlannerWarning | null;
  offers: TextOffer[];
  /** Every time the task repeats is now booked like this. */
  repeated: boolean;
  undo: BookingChange;
}

/** Where a day's visits land when the day is moved, worked out by the server. */
export interface DayMove {
  to: string;
  visits: {
    /** The bookings it is made of, one for each person. */
    ids: string[];
    task_id: string;
    title: string;
    date: string;
    start: string;
    end: string;
    /** The time it had, when it has to change. */
    was: { start: string; end: string } | null;
    assignee_ids: string[];
    warning: PlannerWarning | null;
    /** When somebody runs late: no text reaches this customer. */
    untold?: boolean;
    customer?: string | null;
  }[];
  save: SavedBooking[];
  remove: string[];
  /** Tasks whose customer is told about the change. */
  texts: string[];
  /** Days with no room for any of the visits. */
  full?: string[];
}

/** A day, a time and somebody for every task still to book, worked out by the server. */
export interface FilledVisit {
  task_id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  assignee_ids: string[];
  /** The same weekday, hours and people as in the last week this job ran. */
  carried?: boolean;
}

export interface FilledWeek {
  /** Who the tasks nobody is on went to. Null when every task already has somebody. */
  people: string[] | null;
  visits: FilledVisit[];
  save: SavedBooking[];
  /** Tasks whose customer is told they are booked. */
  texts: string[];
  /** How many tasks there was no room for. */
  left: number;
}

/** What the booking form holds when it is sent. */
export interface BookingChoice {
  taskId: string;
  /** Empty when nobody is going yet. */
  assigneeIds: string[];
  dates: string[];
  start: string;
  end: string;
  /** Whether the visits after this one change too. */
  later?: boolean;
  /** How often the task happens again, when that was chosen here. */
  repeat?: { unit: RepeatUnit; every: number };
}

function minutesOf(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function addMinutes(time: string, minutes: number): string {
  const total = (minutesOf(time) + minutes) % DAY_MINUTES;
  return [Math.floor(total / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

export function minutesBetween(start: string, end: string): number {
  return (minutesOf(end) - minutesOf(start) + DAY_MINUTES) % DAY_MINUTES;
}

/** With nobody chosen, anybody's time counts. */
function whoseTime(week: PlannerWeek, assigneeId: string | undefined): PlannerPerson[] {
  return assigneeId ? week.people.filter((person) => person.id === assigneeId) : week.people;
}

/** One day starts when the person is next free, or anybody is with nobody going yet. Several days are whole working days. */
export function usualTimes(week: PlannerWeek, task: PlannerTask | undefined, assigneeId: string | undefined, dates: string[]) {
  const [first] = dates.toSorted();
  const [day] = whoseTime(week, assigneeId).map(({ days }) => days[first]).filter(Boolean)
    .toSorted((a, b) => Number(a.off) - Number(b.off) || a.free.localeCompare(b.free));
  if (!day) return { start: "08:00", end: "10:00" };
  if (dates.length > 1) return { start: day.start, end: day.end };
  return { start: day.free, end: addMinutes(day.free, task?.minutes ?? USUAL_MINUTES) };
}

/** When a visit was worked out for, and who goes. */
export interface PlannedVisit {
  dates: string[];
  start: string;
  end: string;
  assigneeIds: string[];
  /** One that is booked already and moves, or that the customer picked. */
  booking?: Pick<PlannerBooking, "task_id" | "start" | "end">;
}

/**
 * The time that was worked out, also when somebody goes along. On another day, or with somebody else, a visit that moves
 * keeps the time it is booked for, unless somebody is busy then and another time is free. Anything else gets the time
 * that is free then.
 */
export function timesInPlan(week: PlannerWeek, planned: PlannedVisit, people: string[], dates: string[]) {
  const { start, end, booking } = planned;
  if (dates[0] === planned.dates[0] && (people.length === 0 || people[0] === planned.assigneeIds[0])) return { start, end };
  const { start: free } = usualTimes(week, undefined, people[0], dates);
  const next = { start: free, end: addMinutes(free, minutesBetween(start, end)) };
  if (booking) {
    const own = { start: booking.start, end: booking.end };
    const clashAt = (times: typeof own) => clashOf(week, { taskId: booking.task_id, assigneeIds: people, dates, ...times })?.reason;
    // The customer said yes to this time, so another one has to solve something.
    if (clashAt(own) !== "overlap" || ["overlap", "hours"].includes(clashAt(next) ?? "")) return own;
  }
  return next;
}

/** The first day this person still has time in, from `from` or today on. A day of rest counts only when it is `from`. */
export function nextWorkingDay(week: PlannerWeek, assigneeId: string | undefined, from?: string): string {
  const people = whoseTime(week, assigneeId);
  const first = from ?? week.today;
  return week.days.find((date) => date >= first && people.some(({ days }) => {
    const day = days[date];
    return day && !day.off && (!day.rest || date === from) && day.free < day.end;
  })) ?? first;
}

/** The first day after `date` that this person still has time in. */
export function workingDayAfter(week: PlannerWeek, assigneeId: string | undefined, date: string): string {
  return nextWorkingDay({ ...week, today: shiftDay(date, 1) }, assigneeId);
}

/** Everybody booked on the same task at the same time: one visit, which is moved and changed together. */
export function visitOf(week: PlannerWeek, booking: PlannerBooking): PlannerBooking[] {
  if (booking.assignee_id === null) return [booking];
  return week.bookings.filter((other) => other.id === booking.id || (other.assignee_id !== null &&
    other.task_id === booking.task_id && other.date === booking.date && other.start === booking.start && other.end === booking.end));
}

/** All that can be taken off with a visit: it, and every one of the task's from today on. */
export function visitsLeft(week: PlannerWeek, visit: readonly PlannerBooking[]): { bookings: PlannerBooking[]; count: number } {
  const bookings = week.bookings.filter((booking) => visit.includes(booking) || (booking.task_id === visit[0]?.task_id && booking.date >= week.today));
  return { bookings, count: bookings.filter((booking) => visitOf(week, booking)[0].id === booking.id).length };
}

/** From midnight, and past it when the end is the next morning. */
function spanOf({ start, end }: { start: string; end: string }): { from: number; until: number } {
  const from = minutesOf(start);
  return { from, until: from + minutesBetween(start, end) };
}

/**
 * A visit after the day its task is due, while that day can still be met. Moving one of a task that
 * repeats breaks no promise: the repeat made its due date.
 */
export function pastDue(week: PlannerWeek, { task_id, date }: Pick<PlannerBooking, "task_id" | "date">): PlannerWarning | null {
  const task = week.tasks.find(({ id }) => id === task_id);
  if (!task?.due || task.done || task.repeats || task.due < week.today || date <= task.due) return null;
  return { reason: "due", due: task.due };
}

type VisitChoice = Pick<BookingChoice, "taskId" | "assigneeIds" | "dates" | "start" | "end">;

/**
 * What is wrong with a booking while it is being made. The drive there and the
 * customer's own hours are only known to the server, so for a visit nobody has
 * changed yet its own warning counts.
 */
export function clashOf(
  week: PlannerWeek,
  choice: VisitChoice,
  editing: PlannerBooking[] = [],
): PlannerWarning | null {
  const { taskId, assigneeIds, dates, start, end } = choice;
  if (!start || !end) return null;
  const isAsBooked = editing.length > 0 && editing.length === Math.max(assigneeIds.length, 1) && dates.length === 1 &&
    editing.every((visit) => visit.date === dates[0] && visit.start === start && visit.end === end &&
      (visit.assignee_id === null ? assigneeIds.length === 0 : assigneeIds.includes(visit.assignee_id)));
  const late = pastDue(week, { task_id: taskId, date: dates.toSorted().at(-1) ?? "" });
  if (isAsBooked) return editing.find(({ warning }) => warning)?.warning ?? late;
  const { from, until } = spanOf({ start, end });
  const going = week.people.filter(({ id }) => assigneeIds.includes(id));
  const taskOf = (booking: PlannerBooking) => week.tasks.find(({ id }) => id === booking.task_id);
  for (const date of dates.filter((day) => day >= week.today).toSorted()) {
    for (const { id, hours, days } of going) {
      const other = week.bookings.find((booking) => {
        const its = spanOf(booking);
        return booking.assignee_id === id && booking.date === date && booking.task_id !== taskId && its.from < until &&
          its.until > from && !taskOf(booking)?.done;
      });
      if (other) return { reason: "overlap", title: taskOf(other)?.title };
      const day = days[date];
      if (day?.off) return { reason: "off" };
      const open = day && Object.values(hours).some(Boolean) ? spanOf(day) : null;
      if (open && (from < open.from || until > open.until)) return { reason: "hours" };
    }
  }
  const held = week.held?.find((time) => {
    const its = spanOf(time);
    return assigneeIds.includes(time.assignee_id) && dates.includes(time.date) && time.task_id !== taskId &&
      its.from < until && its.until > from;
  });
  if (held) return { reason: "offered", customer: held.customer };
  const { offer, customer_text: customer } = week.tasks.find(({ id }) => id === taskId) ?? {};
  const picked = offer?.picked;
  if (offer?.picked_at && picked && (dates.length !== 1 || dates[0] !== picked.date || start !== picked.start)) {
    return { reason: "picked", picked: { at: offer.picked_at, name: customer?.customer } };
  }
  return late;
}

/** What keeps somebody from going, and nobody else. */
const THEIR_OWN = new Set<string | undefined>(["overlap", "off", "hours", "offered"] satisfies PlannerWarning["reason"][]);

/** Whether something keeps this person from going then. */
export const isKept = (week: PlannerWeek, choice: VisitChoice, id: string) =>
  THEIR_OWN.has(clashOf(week, { ...choice, assigneeIds: [id] })?.reason);

/**
 * Who can go at the same time in place of the one the warning is about: somebody on the task, else whoever goes on
 * visits, with the least to do on those days.
 */
export function standIn(week: PlannerWeek, choice: VisitChoice): { goes: PlannerPerson; instead: PlannerPerson } | null {
  const clash = clashOf(week, choice);
  const instead = THEIR_OWN.has(clash?.reason) ? week.people.find(({ id }) => {
    const own = choice.assigneeIds.includes(id) ? clashOf(week, { ...choice, assigneeIds: [id] }) : null;
    return own?.reason === clash?.reason && own?.title === clash?.title && own?.customer === clash?.customer;
  }) : undefined;
  if (!instead) return null;
  const onTask = week.tasks.find(({ id }) => id === choice.taskId)?.assignee_ids ?? [];
  const visitsOf = ({ id }: PlannerPerson) => week.bookings.filter(({ assignee_id }) => assignee_id === id);
  const first = (is: (person: PlannerPerson) => boolean) => (a: PlannerPerson, b: PlannerPerson) => Number(is(b)) - Number(is(a));
  const isOnTask = first(({ id }) => onTask.includes(id));
  const goesOnVisits = first((person) => visitsOf(person).length > 0);
  const minutesOn = (person: PlannerPerson) => visitsOf(person).filter(({ date }) => choice.dates.includes(date))
    .reduce((sum, { start, end }) => sum + minutesBetween(start, end), 0);
  const [goes] = week.people.filter(({ id }) => !choice.assigneeIds.includes(id) && !isKept(week, choice, id))
    .toSorted((a, b) => isOnTask(a, b) || goesOnVisits(a, b) || minutesOn(a) - minutesOn(b));
  return goes ? { goes, instead } : null;
}

/** One booking per person per day. A booking already there is changed rather than doubled, and one with nobody on it is filled first. */
export function changeFor(week: PlannerWeek, choice: BookingChoice, editing: PlannerBooking[] = []): BookingChange {
  const going: (string | null)[] = choice.assigneeIds.length > 0 ? choice.assigneeIds : [null];
  const edited = new Set(editing.map((booking) => booking.id));
  const spare = editing.filter((booking) => !going.includes(booking.assignee_id) || !choice.dates.includes(booking.date));
  /** A booking that is no longer needed where it was: the person's own first. */
  const reuse = (assigneeId: string | null) => {
    const own = spare.findIndex((booking) => booking.assignee_id === assigneeId);
    return spare.splice(Math.max(own, 0), 1).at(0)?.id;
  };
  const save = choice.dates.flatMap((date) => {
    const sameDay = week.bookings.filter((booking) => booking.task_id === choice.taskId && booking.date === date);
    const open = sameDay.filter((booking) => booking.assignee_id === null && !edited.has(booking.id));
    return going.map((assignee_id) => {
      const booked = (candidate: PlannerBooking) => candidate.assignee_id === assignee_id && candidate.date === date;
      const id = (editing.find(booked) ?? sameDay.find(booked) ?? open.shift())?.id ?? reuse(assignee_id);
      return { id: id ?? crypto.randomUUID(), task_id: choice.taskId, assignee_id, date, start: choice.start, end: choice.end };
    });
  });
  const { later, repeat } = choice;
  return {
    save, remove: spare.map((booking) => booking.id),
    ...(later && { later }),
    ...(repeat && { repeat: { task_id: choice.taskId, unit: repeat.unit, every: repeat.every } }),
  };
}

/** Takes visits off. With `later`, the ones after them go too. */
export function removalOf(bookings: PlannerBooking[], later: boolean): BookingChange {
  return { save: [], remove: bookings.map((booking) => booking.id), ...(later && { later }) };
}

/** What a customer answered. With a name where nothing else says whose it is. A time never breaks in the middle. */
export function pickedText(at: string, name: string | null | undefined, clock: TaskClock, t: Translate): string {
  const when = formatWhen(visitWhen(at, clock), clock, t).replaceAll(" ", "\u00A0");
  return name ? t("tasks.planPicked", { name, when }) : t("tasks.offerPicked", { when });
}

export function warningText(warning: PlannerWarning, clock: TaskClock, t: Translate): string {
  switch (warning.reason) {
    case "overlap": {
      return t("tasks.planWarnOverlap", { title: warning.title ?? "" });
    }
    case "off": {
      return t("tasks.planWarnOff");
    }
    case "hours": {
      return t("tasks.planWarnHours");
    }
    case "travel": {
      return t("tasks.planWarnTravel", { minutes: warning.minutes ?? 0 });
    }
    case "window": {
      return t("tasks.planWarnWindow");
    }
    case "offered": {
      return warning.customer ? t("tasks.planWarnOffered", { name: warning.customer }) : t("tasks.planWarnOfferedSomebody");
    }
    case "due": {
      return t("tasks.planWarnDue", { day: formatScheduleDay(warning.due ?? "", t.locale) });
    }
    case "picked": {
      return warning.picked ? pickedText(warning.picked.at, warning.picked.name, clock, t) : "";
    }
  }
}

/** The days off this one is part of. A weekday they never work isn't one. */
export function awayOn(person: PlannerPerson, date: string): TimeOff | undefined {
  return person.time_off.find(({ from, to }) => from <= date && date <= to);
}

/**
 * People whose days here are exactly the same share a row, so a crew on one task is
 * said once. Somebody who is free or away has their own. The apps do the same, and
 * `vectors/planner-rows.json` holds the cases.
 */
export function rowsOf(week: PlannerWeek, dates: string[]): PlannerPerson[][] {
  const rows = new Map<string, PlannerPerson[]>();
  for (const person of week.people) {
    const visits = week.bookings.filter((booking) => booking.assignee_id === person.id && dates.includes(booking.date));
    const isOwn = visits.length === 0 || dates.some((date) => awayOn(person, date));
    const key = isOwn ? person.id : JSON.stringify([
      dates.map((date) => person.days[date]?.off ?? false),
      visits.map(({ task_id, date, start, end, warning }) =>
        [date, start, end, task_id, warning?.reason, warning?.minutes, warning?.title, warning?.customer].join("\n")).toSorted(),
    ]);
    rows.set(key, [...rows.get(key) ?? [], person]);
  }
  return [...rows.values()];
}

/** "Sam, Mia" */
export function namesOf(people: readonly PlannerPerson[], t: Translate): string {
  return people.map(({ name }) => name ?? t("tasks.teammate")).join(", ");
}

/** Whether nobody of these can work that day. One of them being off is said beside their name, and on their visit. */
export function areAllOff(people: readonly PlannerPerson[], date: string): boolean {
  return people.length > 0 && people.every((person) => person.days[date]?.off ?? false);
}

/**
 * Whether something booked that day still needs somebody, or a problem looked at.
 * An hour outside the working day, or one a customer may still pick, was chosen knowing that: the visit says it.
 */
export function needsLook(week: PlannerWeek, date: string): boolean {
  return bookedOn(week, date).some(({ warning, assignee_id }) => assignee_id === null || (warning !== null && !["hours", "offered"].includes(warning.reason)));
}

/** Tasks without a day, the first ones due first. */
const withoutDay = (week: PlannerWeek): PlannerTask[] =>
  week.tasks.filter((task) => !task.done && (!task.booked || task.goes_on))
    .toSorted((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

/** Its customer still has to answer. */
const isPicking = ({ offer }: PlannerTask) => Boolean(offer) && offer?.picked_at === null;

/** Tasks that wait for somebody to give them a day, a customer's answer first. */
export const tasksToBook = (week: PlannerWeek) => withoutDay(week).filter((task) => !isPicking(task))
  .toSorted((a, b) => Number(Boolean(b.offer)) - Number(Boolean(a.offer)));

/** Tasks whose day is up to the customer. */
export const tasksOffered = (week: PlannerWeek) => withoutDay(week).filter((task) => isPicking(task));

/** A job's visits, once for each hours and people, with the first and the last of the days in a row. */
export function visitRuns(visits: readonly FilledVisit[]): { visit: FilledVisit; runs: [first: string, last: string][] }[] {
  const alike = new Map<string, { visit: FilledVisit; runs: [string, string][] }>();
  for (const visit of visits) {
    const key = [visit.start, visit.end, ...visit.assignee_ids].join(" ");
    const runs: [string, string][] = alike.get(key)?.runs ?? [];
    const run = runs.at(-1);
    if (run && shiftDay(run[1], 1) === visit.date) run[1] = visit.date;
    else runs.push([visit.date, visit.date]);
    alike.set(key, { visit, runs });
  }
  return [...alike.values()];
}

function applied(week: PlannerWeek, change: BookingChange): PlannerWeek {
  const replaced = new Set([...change.remove, ...change.save.map((booking) => booking.id)]);
  const booked = new Set(change.save.map((booking) => booking.task_id));
  return {
    ...week,
    tasks: week.tasks.map((task) => (booked.has(task.id) ? { ...task, booked: true, goes_on: false } : task)),
    bookings: [
      ...week.bookings.filter((booking) => !replaced.has(booking.id)),
      ...change.save.map((booking) => ({ ...booking, warning: null })),
    ].toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)),
  };
}

/** "Booked Sam for Thu, Jan 2.", "Booked for Thu, Jan 2." for somebody who works alone, or where the visit in `was` went: "Moved to Thu, Jan 2, 9 – 11 AM." */
export function bookedMessage(
  t: Translate, week: PlannerWeek, { assigneeIds, dates, start, end }: Omit<BookingChoice, "taskId">, was?: PlannerBooking,
): string {
  if (was && dates.length === 1 && (was.date !== dates[0] || was.start !== start || was.end !== end)) {
    return t("tasks.planMoved", { when: `${formatScheduleDay(dates[0], t.locale)}, ${formatWallTimes(start, end, t.locale)}` });
  }
  const when = dates.length === 1 ? formatScheduleDay(dates[0], t.locale) : t("tasks.planDayCount", { count: dates.length });
  if (assigneeIds.length === 0) return t("tasks.planBookedNobody", { when });
  if (week.people.length === 1 && assigneeIds[0] === week.people[0].id) return t("tasks.planBookedAlone", { when });
  const names = assigneeIds.map((id) => week.people.find((person) => person.id === id)?.name ?? t("tasks.teammate"));
  return t("tasks.planBooked", { who: new Intl.ListFormat(t.locale, { style: "long", type: "conjunction" }).format(names), when });
}

export function usePlannerWeek(monday: string, task?: string) {
  const { companyId } = useActiveCompany();
  return useQuery({
    queryKey: keys.tasks.plannerWeek(companyId, monday, task),
    queryFn: ({ signal }) => apiFetch<PlannerWeek>("/v1/planner", {
      companyId, searchParams: { day: monday, days: LOADED_DAYS, task }, signal,
    }),
  });
}

/** `week` with the days of `more` added, so a booking can be made in any of them. */
export function withDaysOf(week: PlannerWeek, more: PlannerWeek[]): PlannerWeek {
  const loaded = [week, ...more];
  return {
    ...week,
    days: [...new Set(loaded.flatMap(({ days }) => days))],
    people: week.people.map((person) => ({
      ...person,
      days: Object.fromEntries(loaded.flatMap(({ people }) =>
        Object.entries(people.find(({ id }) => id === person.id)?.days ?? {}))),
    })),
    bookings: [...new Map(loaded.flatMap(({ bookings }) => bookings).map((booking) => [booking.id, booking])).values()],
  };
}

/** The days a booking form shows, two weeks at a time, starting with the week it was opened from. */
export function useBookingDays(week: PlannerWeek) {
  const { companyId } = useActiveCompany();
  const [from, setFrom] = useState(week.days[0]);
  const [visited, setVisited] = useState<string[]>([]);
  const queries = useQueries({
    queries: visited.map((day) => ({
      queryKey: keys.tasks.plannerWeek(companyId, day),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiFetch<PlannerWeek>("/v1/planner", {
        companyId, searchParams: { day, days: LOADED_DAYS }, signal,
      }),
    })),
  });
  const goTo = (day: string) => {
    setFrom(day);
    if (day !== week.days[0] && !visited.includes(day)) setVisited([...visited, day]);
  };
  const failed = queries.filter((query) => query.isError && !query.data);
  return {
    /** Every day loaded so far. */
    all: withDaysOf(week, queries.flatMap((query) => query.data ?? [])),
    days: Array.from({ length: LOADED_DAYS }, (_, index) => shiftDay(from, index)),
    earlier: from > mondayOf(week.today) ? () => goTo(shiftDay(from, -LOADED_DAYS)) : undefined,
    later: () => goTo(shiftDay(from, LOADED_DAYS)),
    retry: failed.length > 0 ? () => { for (const query of failed) void query.refetch(); } : undefined,
  };
}

/** `week` as if these visits were booked too, so that the next one finds its time beside them. */
export function withVisits(week: PlannerWeek, visits: readonly FilledVisit[]): PlannerWeek {
  const added = visits.flatMap(({ task_id, date, start, end, assignee_ids }) => assignee_ids.map((assignee_id): PlannerBooking =>
    ({ id: `${task_id}/${date}/${start}/${assignee_id}`, task_id, assignee_id, date, start, end, warning: null })));
  const bookings = [...week.bookings, ...added];
  const nextFree = (id: string, date: string, { end, free: earliest }: PlannerPerson["days"][string]) => {
    let free = minutesOf(earliest);
    const theirs = bookings.filter((booking) => booking.assignee_id === id && booking.date === date).map(spanOf);
    for (const { from, until } of theirs.toSorted((a, b) => a.from - b.from)) {
      if (until <= free) continue;
      if (from - free >= SHORTEST_GAP) break;
      free = until;
    }
    return free > minutesOf(end) - SHORTEST_GAP ? earliest : addMinutes("00:00", free);
  };
  return {
    ...week, bookings,
    people: week.people.map((person) => ({
      ...person,
      days: Object.fromEntries(Object.entries(person.days).map(([date, day]) =>
        [date, added.some((booking) => booking.assignee_id === person.id && booking.date === date) ? { ...day, free: nextFree(person.id, date, day) } : day])),
    })),
  };
}

/** Whether any of these people has something that day, or anybody when nobody is named. The task's own visits always count. */
export function hasWork(week: PlannerWeek, people: readonly string[], date: string, taskId?: string): boolean {
  return week.bookings.some((booking) => booking.date === date &&
    (people.length === 0 || booking.task_id === taskId || people.includes(booking.assignee_id ?? "")));
}

/** Visits that can still move off this day. */
export function bookedOn(week: PlannerWeek, date: string): PlannerBooking[] {
  if (date < week.today) return [];
  const done = new Set(week.tasks.flatMap((task) => (task.done ? [task.id] : [])));
  return week.bookings.filter((booking) => booking.date === date && !done.has(booking.task_id));
}

export function useDayMove(ask: { from: string; to?: string; person?: string; give_to?: string; share?: true; keep?: string }) {
  const { companyId } = useActiveCompany();
  return useQuery({
    queryKey: [...keys.tasks.plannerWeeks(companyId), "move", ask],
    queryFn: ({ signal }) => apiFetch<DayMove>("/v1/planner/move", { companyId, searchParams: ask, signal }),
    placeholderData: keepPreviousData,
    // What it says is about to be saved, so it is always asked again.
    staleTime: 0,
    gcTime: 0,
  });
}

/** Where today's visits of somebody land when they are this many minutes late. */
export function useRunningLate(person: string, by: string) {
  const { companyId } = useActiveCompany();
  return useQuery({
    queryKey: [...keys.tasks.plannerWeeks(companyId), "late", person, by],
    queryFn: ({ signal }) => apiFetch<DayMove>("/v1/planner/late", { companyId, searchParams: { person, by }, signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useFilledWeek(from: string, people: string[] | undefined) {
  const { companyId } = useActiveCompany();
  return useQuery({
    queryKey: [...keys.tasks.plannerWeeks(companyId), "fill", from, people],
    queryFn: ({ signal }) => apiFetch<FilledWeek>("/v1/planner/fill", {
      companyId, searchParams: { from, people: people?.join(","), carry: true }, signal,
    }),
    placeholderData: keepPreviousData,
    // What it says is about to be saved, so it is always asked again.
    staleTime: 0,
    gcTime: 0,
  });
}

/** Saves straight away: the week changes at once, and Undo puts it back. */
export function useSaveBookings(monday: string, task?: string) {
  const t = useT();
  const { companyId } = useActiveCompany();
  const client = useQueryClient();
  const queryKey = keys.tasks.plannerWeek(companyId, monday, task);
  const mutation = useMutation({
    mutationFn: (change: BookingChange) => apiFetch<SavedBookings>("/v1/planner/bookings", {
      companyId, method: "PUT", body: { day: monday, days: LOADED_DAYS, task, ...change },
    }),
    onMutate: async (change) => {
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData<PlannerWeek>(queryKey);
      if (before) client.setQueryData(queryKey, applied(before, change));
      return { before };
    },
    onError: (error, _change, context) => {
      if (context?.before) client.setQueryData(queryKey, context.before);
      toast.error(error instanceof Error ? error.message : t("tasks.updateFailed"));
    },
    onSuccess: ({ week }) => {
      client.setQueryData(queryKey, week);
      // The page goes to the day that was booked, which may be in another week.
      void client.invalidateQueries({ queryKey: keys.tasks.plannerWeeks(companyId) });
      void client.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
      void client.invalidateQueries({ queryKey: keys.tasks.details(companyId) });
      // The customer's conversation says what is booked, and which yes still has no day.
      void client.invalidateQueries({ queryKey: keys.tasks.checklists(companyId) });
      void client.invalidateQueries({ queryKey: keys.quotes.all(companyId) });
    },
  });

  function save(change: BookingChange, message: string, onSaved?: () => void) {
    sendEach(mutation, change, {
      onSuccess: ({ offers, repeated, undo }) => {
        onSaved?.();
        // What was taken off is only in what puts it back.
        const tasks = [...change.save, ...undo.save].map(({ task_id }) => task_id);
        askToText({ tasks, offers, t, done: {
          // A problem with it is said on the visit itself, which is now in view.
          message: [message, repeated && t("tasks.planEveryTime")].filter(Boolean).join(" "),
          undoLabel: t("thread.undo"),
          onUndo: () => sendEach(mutation, undo, { onSuccess: ({ offers: again }) => askToText({ tasks, offers: again, t }) }),
        } });
      },
    });
  }

  return { save, saving: mutation.isPending };
}

export function useSaveHours(monday: string, task?: string) {
  const { companyId } = useActiveCompany();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { assignee_id: string; hours: BusinessHours | null }) =>
      apiFetch<PlannerWeek>("/v1/planner/hours", {
        companyId, method: "PUT", body: { day: monday, days: LOADED_DAYS, task, ...input },
      }),
    onSuccess: (week) => client.setQueryData(keys.tasks.plannerWeek(companyId, monday, task), week),
  });
}

/** Pressing a day picks it. Pressing a later one takes every day up to it, and the next press starts again. */
export function daysPicked(picked: string[], day: string): string[] {
  const [first] = picked;
  if (picked.length !== 1 || day < first) return [day];
  const days = [first];
  while (days[days.length - 1] < day) days.push(shiftDay(days[days.length - 1], 1));
  return day === first ? [] : days;
}

type SavedTimeOff = { week: PlannerWeek; id: string; visits: number; first_visit: string | null };

/** Saves days off and takes them back. Undo does the other one before anybody is told. */
export function useTimeOff(monday: string, task?: string) {
  const t = useT();
  const { companyId } = useActiveCompany();
  const client = useQueryClient();
  const span = { day: monday, days: LOADED_DAYS, task };
  const show = ({ week }: { week: PlannerWeek }) => {
    client.setQueryData(keys.tasks.plannerWeek(companyId, monday, task), week);
    void client.invalidateQueries({ queryKey: keys.tasks.plannerWeeks(companyId) });
    // Their customers are everybody's while they are off (D350).
    void client.invalidateQueries({ queryKey: keys.forYou(companyId) });
  };
  const onError = (error: Error) => toast.error(error.message || t("tasks.updateFailed"));
  const add = useMutation({
    mutationFn: (off: { assignee_id: string; from: string; to: string; undo?: boolean }) =>
      apiFetch<SavedTimeOff>("/v1/planner/time-off", { companyId, method: "POST", body: { ...span, ...off } }),
    onSuccess: show, onError,
  });
  const remove = useMutation({
    mutationFn: ({ id, undo }: { id: string; undo?: boolean }) =>
      apiFetch<{ week: PlannerWeek }>(`/v1/planner/time-off/${id}`, { companyId, method: "DELETE", searchParams: { ...span, undo } }),
    onSuccess: show, onError,
  });
  return { add, remove, saving: add.isPending || remove.isPending };
}
