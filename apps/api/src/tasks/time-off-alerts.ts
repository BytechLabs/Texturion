import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { deliverPush } from "../notifications/deliver";
import { THREAD_PUSH_COPY } from "../notifications/thread-copy";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { TASK_NOTIFY_COPY } from "./notify-copy";

export interface TimeOff {
  companyId: string;
  actorId: string;
  /** Who is off. */
  assigneeId: string;
  from: string;
  to: string;
}

function daysLabel(from: string, to: string, locale: Locale): string {
  const days = new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric",
  });
  const [first, last] = [from, to].map((day) => new Date(`${day}T00:00:00Z`));
  return from === to ? days.format(first) : TASK_NOTIFY_COPY[locale].daysThrough(days.format(first), days.format(last));
}

/**
 * Tells whoever plans the work that somebody will be away, or tells the person
 * when somebody else put it in. `visits` is null when the days were taken back.
 */
export async function tellTimeOff(env: Env, db: SupabaseClient, off: TimeOff, visits: number | null): Promise<void> {
  const { companyId, actorId, assigneeId, from, to } = off;
  const isOwn = actorId === assigneeId;
  const [saved, managers, people] = await Promise.all([
    db.from("member_time_off").select("id").eq("company_id", companyId).eq("user_id", assigneeId)
      .eq("starts_on", from).eq("ends_on", to).limit(1)
      .then((result) => unwrap<{ id: string }[]>(result, "time off")),
    db.from("company_members").select("user_id").eq("company_id", companyId).is("deactivated_at", null)
      .in("role", MEMBER_ROLES.filter((role) => roleHasCapability(role, "settings.manage"))).neq("user_id", actorId)
      .then((result) => unwrap<{ user_id: string }[]>(result, "people who plan the work")),
    db.from("profiles").select("display_name").eq("user_id", assigneeId).limit(1)
      .then((result) => unwrap<{ display_name: string | null }[]>(result, "name of who is off")),
  ]);
  // Undone before anybody was told.
  if ((saved.length > 0) !== (visits !== null)) return;
  const userIds = isOwn ? managers.map(({ user_id }) => user_id) : [assigneeId];
  if (userIds.length === 0) return;

  const name = people[0]?.display_name?.trim();
  const alert = (locale: Locale) => {
    const copy = TASK_NOTIFY_COPY[locale];
    const who = isOwn ? name || THREAD_PUSH_COPY[locale].teammateFallback : null;
    const when = daysLabel(from, to, locale);
    return {
      title: visits === null ? copy.workingAgainTitle(who, when) : copy.offTitle(who, when),
      body: visits === null ? copy.openPlannerBody : copy.offBody(visits),
      url: `${env.APP_ORIGIN}/tasks/planner?day=${from}`,
    };
  };
  const failures: unknown[] = [];
  await deliverPush(env, db, {
    companyId, userIds, category: "tasks", content: { written: "us" },
    web: alert, native: (locale) => ({ kind: "task_update", ...alert(locale) }),
    collapseKey: `time-off:${assigneeId}:${from}`, failures,
  });
  if (failures.length > 0) {
    await reportHandledFailure(env, "time-off-alert", new AggregateError(failures, "Time off alerts failed."));
  }
}
