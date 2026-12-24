import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { deliverPush } from "../notifications/deliver";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import type { DispatchTask } from "./dispatch";
import { filterToTaskViewers } from "./notify";
import { TASK_NOTIFY_COPY } from "./notify-copy";

export interface UpcomingBooking {
  task_id: string;
  assignee_id: string;
  starts_at: string;
  ends_at: string;
}

/** Only bookings with somebody on them. */
export async function upcomingBookings(
  db: SupabaseClient, companyId: string, taskIds: string[],
): Promise<UpcomingBooking[]> {
  return unwrap<UpcomingBooking[]>(
    await db.from("task_schedule_blocks").select("task_id,assignee_id,starts_at,ends_at")
      .eq("company_id", companyId).in("task_id", taskIds).not("assignee_id", "is", null).gt("ends_at", new Date().toISOString())
      .order("starts_at"),
    "upcoming bookings",
  );
}

function startLabel(startsAt: string, timeZone: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(startsAt));
}

/** Tells everybody whose bookings on these tasks changed, except the person who changed them. */
export async function tellBooked(env: Env, db: SupabaseClient, change: {
  companyId: string;
  actorId: string;
  timezone: string;
  tasks: Pick<DispatchTask, "id" | "title" | "conversation_id">[];
  before: UpcomingBooking[];
  after: UpcomingBooking[];
}): Promise<void> {
  const { companyId, actorId, timezone, tasks, before, after } = change;
  for (const task of tasks) {
    const bookingsOf = (list: UpcomingBooking[], userId: string) =>
      list.filter((booking) => booking.task_id === task.id && booking.assignee_id === userId);
    const times = (list: UpcomingBooking[]) => list
      .map((booking) => `${Date.parse(booking.starts_at)}/${Date.parse(booking.ends_at)}`).toSorted().join(",");
    const people = new Set([...before, ...after].flatMap((booking) =>
      booking.task_id === task.id && booking.assignee_id !== actorId ? [booking.assignee_id] : []));
    const changed = [...people].filter((id) => times(bookingsOf(before, id)) !== times(bookingsOf(after, id)));
    for (const userId of await filterToTaskViewers(db, companyId, task.conversation_id ?? null, changed)) {
      const [first, ...rest] = bookingsOf(after, userId);
      const alert = (locale: Locale) => {
        const copy = TASK_NOTIFY_COPY[locale];
        return {
          title: first ? copy.bookedTitle(startLabel(first.starts_at, timezone, locale), rest.length) : copy.notBookedTitle,
          body: task.title,
          url: `${env.APP_ORIGIN}/tasks/${task.id}`,
        };
      };
      const failures: unknown[] = [];
      await deliverPush(env, db, {
        companyId, userIds: [userId], category: "tasks",
        content: { written: "people", companyId, withheld: (locale) => ({ body: TASK_NOTIFY_COPY[locale].withheldBody }) },
        web: alert, native: (locale) => ({ kind: "task_update", ...alert(locale) }),
        collapseKey: `dispatch:${task.id}`, failures,
      });
      if (failures.length > 0) {
        await reportHandledFailure(env, "booking-alert", new AggregateError(failures, "Booking alerts failed."));
      }
    }
  }
}
