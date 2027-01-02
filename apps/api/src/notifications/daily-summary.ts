/**
 * #297 — one notification a day, saying where things stand.
 *
 * "An owner does not want every event; they want to know how the day went —
 * what came in, what is still unanswered, what is due tomorrow. That is one
 * notification a day and it is probably the most-read thing we could send."
 *
 * THE NUMBERS COME FROM `api_for_you`, NOT FROM A SECOND SET OF COUNTS. That
 * RPC is what the home screen already renders, so the summary and the app can
 * never disagree — and a summary that said "3 waiting" over a screen showing 5
 * would destroy the credibility of both in one morning.
 *
 * IDEMPOTENT ON THE MEMBER'S OWN CALENDAR DAY. `summary_sent_on` stores their
 * LOCAL date: comparing instants would send a second summary to anybody whose
 * midnight falls differently from the server's, which is most of the customer
 * base.
 */
import { digestLine, SUMMARY_TITLE, summaryLine } from '@loonext/shared';
import type { Locale } from '@loonext/shared';

import { resolveNumberAccess } from "../auth/number-access";
import { getDb } from "../db";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { deliverPush } from "./deliver";

/** Task rows read per member to count what is overdue or due today. */
const SUMMARY_TASK_ROWS = 100;

/** How many members one tick will summarise. */
const MAX_PER_TICK = 50;

export interface DailySummarySummary {
  considered: number;
  sent: number;
}

interface SummaryRow {
  user_id: string;
  company_id: string;
  timezone: string;
  summary_date: string;
}

interface HeldNotification {
  category: string;
  conversation_id: string | null;
  conversations: { phone_number_id: string } | null;
}

/** The member's local date and minutes-since-midnight, or null. */
export function localClock(
  timezone: string,
  at: Date,
): { date: string; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(at);
    const get = (type: string) =>
      parts.find((part) => part.type === type)?.value;
    const year = get("year");
    const month = get("month");
    const day = get("day");
    const hour = get("hour");
    const minute = get("minute");
    if (!year || !month || !day || hour === undefined || minute === undefined) {
      return null;
    }
    return {
      date: `${year}-${month}-${day}`,
      minutes: (Number(hour) % 24) * 60 + Number(minute),
    };
  } catch {
    return null;
  }
}

/** What a `my_tasks` row says about when the task happens. */
interface TaskDates {
  overdue?: boolean;
  due_at?: string | null;
  due_on?: string | null;
  scheduled_at?: string | null;
}

/**
 * #689 D: how many of this member's open tasks are overdue, due or scheduled by
 * the end of THEIR day. `my_tasks` is every open task assigned to them, dated or
 * not, so its total is not "due"; an undated to-do is not due today, and neither
 * is one that was due earlier and is booked for a later day (D327: not overdue).
 */
export function tasksNeedingToday(
  rows: TaskDates[],
  timezone: string,
  today: string,
): number {
  let count = 0;
  for (const row of rows) {
    const [dueDay, visitDay] = [row.due_at, row.scheduled_at].map((at) =>
      at ? localClock(timezone, new Date(at))?.date : undefined);
    const isDueToday = row.due_on === today || dueDay === today;
    if (row.overdue === true || isDueToday || (visitDay && visitDay <= today)) count += 1;
  }
  return count;
}

/**
 * Send the summary to everybody whose chosen time has arrived.
 *
 * Best-effort per member: one workspace's dead tokens must not stop the next
 * person's summary. A member whose row cannot be read or whose clock cannot be
 * resolved is SKIPPED rather than sent to — the opposite of the notification
 * paths' usual bias, and deliberately: this is a scheduled, optional courtesy,
 * and sending it at the wrong hour is worse than not sending it. It will go
 * tomorrow.
 */
export async function runDailySummary(
  env: Env,
  now = new Date(),
): Promise<DailySummarySummary> {
  const db = getDb(env);
  const summary: DailySummarySummary = { considered: 0, sent: 0 };

  const { data, error } = await db.rpc("api_due_daily_summaries", {
    p_now: now.toISOString(),
    p_limit: MAX_PER_TICK,
  });
  if (error) throw new Error(`daily summary lookup failed: ${error.message}`);

  const rows = (data ?? []) as unknown as SummaryRow[];
  summary.considered = rows.length;

  for (const row of rows) {
    try {
      // Claim the day BEFORE sending. A push that fails leaves the day
      // claimed, which is the right trade: this is one optional notification,
      // and retrying it every fifteen minutes until a dead device comes back
      // would turn a courtesy into a nuisance.
      const claim = await db
        .from("notification_prefs")
        .update({ summary_sent_on: row.summary_date })
        .eq("user_id", row.user_id)
        .eq("company_id", row.company_id)
        .eq("push_enabled", true)
        .not("summary_at", "is", null)
        .or(`summary_sent_on.is.null,summary_sent_on.lt.${row.summary_date}`)
        .select("user_id");
      if (claim.error || (claim.data ?? []).length === 0) continue;

      // #106: the counts must exclude numbers this member cannot see, or the
      // summary reports work they are not allowed to know exists. The role is
      // its own read because `notification_prefs` and `company_members` have
      // no foreign key between them, so PostgREST cannot embed one in the
      // other — the same limitation the satisfaction report hit with profiles.
      const members = await db
        .from("company_members")
        .select("role")
        .eq("company_id", row.company_id)
        .eq("user_id", row.user_id)
        .limit(1);
      const role = (members.data)?.[0]?.role;
      // No membership row means they left the workspace between the two reads.
      // Skipping is the only safe answer: `resolveNumberAccess` would need a
      // role to deny anything, and defaulting one would be inventing access.
      if (members.error || !role) continue;

      const access = await resolveNumberAccess(db, {
        companyId: row.company_id,
        userId: row.user_id,
        role,
      });

      const { data: forYou, error: forYouError } = await db.rpc("api_for_you", {
        p_company_id: row.company_id,
        p_user_id: row.user_id,
        p_now: now.toISOString(),
        // Enough to count today's tasks: the RPC puts the soonest first.
        p_limit: SUMMARY_TASK_ROWS,
        p_hidden_number_ids: access.hiddenNumberIds,
      });
      if (forYouError) throw new Error(forYouError.message);

      const result = forYou as {
        totals?: Record<string, number>;
        my_tasks?: TaskDates[];
      } | null;
      const counts = {
        // Somebody no one has taken yet waits just as much, and so does a customer of
        // somebody who is off today.
        waiting: (result?.totals?.waiting_on_you ?? 0) + (result?.totals?.triage_conversations ?? 0) +
          (result?.totals?.covering ?? 0),
        tasks: tasksNeedingToday(
          result?.my_tasks ?? [], row.timezone, localClock(row.timezone, now)?.date ?? row.summary_date,
        ),
      };
      const held = await db.from("pending_notifications").delete()
        .eq("company_id", row.company_id)
        .eq("user_id", row.user_id)
        .eq("delivery_kind", "summary")
        .lte("deliver_at", now.toISOString())
        .select("category,conversation_id,conversations(phone_number_id)");
      if (held.error) throw new Error(held.error.message);
      const hidden = new Set(access.hiddenNumberIds);
      const activityCounts = new Map<string, number>();
      const messageConversations = new Set<string>();
      for (const notification of (held.data ?? []) as unknown as HeldNotification[]) {
        if (notification.conversations && hidden.has(notification.conversations.phone_number_id)) continue;
        const { category, conversation_id: conversationId } = notification;
        activityCounts.set(category, (activityCounts.get(category) ?? 0) + 1);
        if (conversationId && (category === "messages_mine" || category === "messages_all")) {
          messageConversations.add(conversationId);
        }
      }
      const url = `${env.APP_ORIGIN}/for-you`;
      // #228: composed PER READER. The counts come off one RPC and mean the
      // same thing in either language; the sentence that reports them does
      // not, and this is the notification most likely to be the only one
      // somebody reads all day.
      const summaryPush = (locale: Locale) => {
        const status = summaryLine(counts, locale);
        const activity = digestLine(activityCounts, messageConversations.size, locale);
        return { title: SUMMARY_TITLE[locale], body: activity ? `${status} ${activity}.` : status, url };
      };

      const failures: unknown[] = [];
      await deliverPush(env, db, {
        companyId: row.company_id,
        // The summary IS the quiet setting's output. Sending it under any
        // member-facing category would let the volume control silence the
        // thing a member turned the volume control on to receive.
        category: "operational",
        failures,
        userIds: [row.user_id],
        // #430: a count, not content. The whole point of a summary is that it
        // says how much without saying what.
        content: { written: "us" },
        collapseKey: `summary:${row.user_id}`,
        web: summaryPush,
        native: (locale) => ({ kind: "summary", ...summaryPush(locale) }),
      });
      if (failures.length > 0) {
        console.error(
          `daily summary: ${failures.length} push(es) failed for ${row.user_id}`,
        );
      }
      summary.sent += 1;
    } catch (error_) {
      void reportHandledFailure(env, "notification-daily-summary", error_, {
        ids: { company_id: row.company_id },
      });
    }
  }

  return summary;
}
