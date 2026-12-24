import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { undoableToast } from "@/components/ui/optimistic-undo";
import type { Translate } from "@/i18n/translate";
import { useT } from "@/i18n/provider";
import { apiFetch } from "@/lib/api/client";
import { keys } from "@/lib/api/keys";
import type { BusinessHours } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

import { dayFromKey, dayKey } from "./views/calendar-create";

export const WEEK_DAYS = 7;
/** Two weeks are loaded, so a booking can run into the next one. */
const LOADED_DAYS = 14;
/** How long a task is booked for when nobody has said. */
const USUAL_MINUTES = 120;
const DAY_MINUTES = 24 * 60;

export interface PlannerWarning {
  reason: "overlap" | "off" | "hours" | "travel" | "window";
  minutes?: number;
  title?: string;
}

/** Dates and times are the workspace's own: "2026-12-24", "13:00". */
export interface PlannerBooking {
  id: string;
  task_id: string;
  assignee_id: string;
  date: string;
  start: string;
  end: string;
  warning: PlannerWarning | null;
}

export interface PlannerPerson {
  id: string;
  name: string | null;
  hours: BusinessHours;
  own_hours: boolean;
  days: Record<string, { off: boolean; start: string; end: string; free: string }>;
}

export interface PlannerTask {
  id: string;
  title: string;
  due: string | null;
  done: boolean;
  booked: boolean;
  minutes: number | null;
  assignee_ids: string[];
}

export interface PlannerWeek {
  today: string;
  days: string[];
  people: PlannerPerson[];
  tasks: PlannerTask[];
  bookings: PlannerBooking[];
  more_tasks: boolean;
}

type SavedBooking = Omit<PlannerBooking, "warning">;

export interface BookingChange {
  save: SavedBooking[];
  remove: string[];
  /** Only in what the server returns for Undo: who was on each task before. */
  assignees?: { task_id: string; assignee_ids: string[] }[];
}

/** What the booking form holds when it is sent. */
export interface BookingChoice {
  taskId: string;
  assigneeIds: string[];
  dates: string[];
  start: string;
  end: string;
}

export function shiftDay(date: string, days: number): string {
  const day = dayFromKey(date);
  day.setDate(day.getDate() + days);
  return dayKey(day);
}

export function mondayOf(date: string): string {
  return shiftDay(date, -((dayFromKey(date).getDay() + 6) % WEEK_DAYS));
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

/** One day starts when the person is next free. Several days are whole working days. */
export function usualTimes(week: PlannerWeek, task: PlannerTask | undefined, assigneeId: string | undefined, dates: string[]) {
  const [first] = dates.toSorted();
  const day = week.people.find((person) => person.id === assigneeId)?.days[first];
  if (!day) return { start: "08:00", end: "10:00" };
  if (dates.length > 1) return { start: day.start, end: day.end };
  return { start: day.free, end: addMinutes(day.free, task?.minutes ?? USUAL_MINUTES) };
}

/** The first day this person still has time in, looking from `from`. */
export function nextWorkingDay(week: PlannerWeek, assigneeId: string | undefined, from: string): string {
  const person = week.people.find((candidate) => candidate.id === assigneeId) ?? week.people[0];
  return week.days.find((date) => {
    const day = person?.days[date];
    return date >= from && day && !day.off && day.free < day.end;
  }) ?? from;
}

/** One booking per person per day. A booking already there is changed rather than doubled. */
export function changeFor(week: PlannerWeek, choice: BookingChoice, editing?: PlannerBooking): BookingChange {
  const stays = editing && choice.assigneeIds.includes(editing.assignee_id) && choice.dates.includes(editing.date);
  let spareId = editing && !stays ? editing.id : null;
  const save = choice.dates.flatMap((date) => choice.assigneeIds.map((assignee_id) => {
    const booked = (candidate: PlannerBooking) =>
      candidate.task_id === choice.taskId && candidate.assignee_id === assignee_id && candidate.date === date;
    let id = editing && booked(editing) ? editing.id : week.bookings.find(booked)?.id;
    if (!id && spareId) {
      id = spareId;
      spareId = null;
    }
    return { id: id ?? crypto.randomUUID(), task_id: choice.taskId, assignee_id, date, start: choice.start, end: choice.end };
  }));
  return { save, remove: spareId ? [spareId] : [] };
}

export function warningText(warning: PlannerWarning, t: Translate): string {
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
  }
}

function applied(week: PlannerWeek, change: BookingChange): PlannerWeek {
  const replaced = new Set([...change.remove, ...change.save.map((booking) => booking.id)]);
  const booked = new Set(change.save.map((booking) => booking.task_id));
  return {
    ...week,
    tasks: week.tasks.map((task) => (booked.has(task.id) ? { ...task, booked: true } : task)),
    bookings: [
      ...week.bookings.filter((booking) => !replaced.has(booking.id)),
      ...change.save.map((booking) => ({ ...booking, warning: null })),
    ].toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)),
  };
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

/** Saves straight away: the week changes at once, and Undo puts it back. */
export function useSaveBookings(monday: string, task?: string) {
  const t = useT();
  const { companyId } = useActiveCompany();
  const client = useQueryClient();
  const queryKey = keys.tasks.plannerWeek(companyId, monday, task);
  const mutation = useMutation({
    mutationFn: (change: BookingChange) => apiFetch<{ week: PlannerWeek; undo: BookingChange }>("/v1/planner/bookings", {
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
      void client.invalidateQueries({ queryKey: keys.tasks.lists(companyId) });
      void client.invalidateQueries({ queryKey: keys.tasks.details(companyId) });
    },
  });

  function save(change: BookingChange, message: string) {
    mutation.mutate(change, {
      onSuccess: ({ week, undo }) => {
        const saved = new Set(change.save.map((booking) => booking.id));
        const warning = week.bookings.find((booking) => saved.has(booking.id) && booking.warning)?.warning;
        undoableToast({
          message: warning ? `${message} ${warningText(warning, t)}.` : message,
          undoLabel: t("thread.undo"),
          onUndo: () => mutation.mutate(undo),
        });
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
