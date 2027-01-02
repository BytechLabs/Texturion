import { firstOf } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { getDb } from "../db";
import type { Env } from "../env";
import { deliverPush } from "../notifications/deliver";
import { withoutLeadingZero } from "../notifications/when";
import { unwrap } from "../routes/core/http";
import { dueNoticeLink } from "./due-notice";
import { TASK_DUE_COPY } from "./due-notice-copy";
import { filterToTaskViewers } from "./notify";
import { VISIT_NOTICE_COPY } from "./visit-notice-copy";

const TITLE_LENGTH = 80;

interface VisitNotice {
  kind: "starting" | "over";
  company_id: string;
  task_id: string;
  user_id: string;
  starts_at: string;
  title: string;
  address: string | null;
  conversation_id: string | null;
  timezone: string;
}

function clock(instant: string, timeZone: string, locale: Locale): string {
  return withoutLeadingZero(new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", { timeZone, hour: "numeric", minute: "2-digit" })
    .format(new Date(instant)));
}

/**
 * Tells everybody booked on a visit that it starts in the next half hour, and
 * asks once about a visit that ended with its task still open. The database
 * marks what it hands out, so nobody hears twice.
 */
export async function notifyVisitsJob(env: Env, now: Date = new Date()): Promise<void> {
  const db = getDb(env);
  const claimed = unwrap<VisitNotice[]>(await db.rpc("claim_visit_notices", { p_now: now.toISOString() }), "visit notices");
  const visits = new Map<string, VisitNotice[]>();
  for (const notice of claimed) {
    const key = [notice.kind, notice.task_id, notice.starts_at].join("/");
    visits.set(key, [...visits.get(key) ?? [], notice]);
  }

  const failures: unknown[] = [];
  for (const crew of visits.values()) {
    const [visit] = crew;
    try {
      const userIds = await filterToTaskViewers(db, visit.company_id, visit.conversation_id, crew.map(({ user_id }) => user_id));
      if (userIds.length === 0) continue;
      const alert = (locale: Locale) => {
        const copy = VISIT_NOTICE_COPY[locale];
        const starts = copy.startsAt(clock(visit.starts_at, visit.timezone, locale));
        return {
          title: firstOf(visit.title.trim(), TITLE_LENGTH) || TASK_DUE_COPY[locale].fallbackTitle,
          body: visit.kind === "over" ? copy.isItDone : [starts, visit.address].filter(Boolean).join("\n"),
          url: dueNoticeLink(env.APP_ORIGIN, { id: visit.task_id, conversation_id: visit.conversation_id }),
        };
      };
      await deliverPush(env, db, {
        category: visit.kind === "over" ? "tasks" : "assignments",
        companyId: visit.company_id, userIds,
        content: {
          written: "people", companyId: visit.company_id,
          withheld: (locale) => {
            const copy = VISIT_NOTICE_COPY[locale];
            return visit.kind === "over"
              ? { title: copy.overWithheldTitle }
              : { title: copy.startingWithheldTitle, body: copy.startsAt(clock(visit.starts_at, visit.timezone, locale)) };
          },
        },
        web: alert,
        native: (locale) => ({ kind: "task_due", ...alert(locale) }),
        // Replaces the reminder about the same task's due time rather than stacking.
        collapseKey: `task:${visit.task_id}`,
        failures,
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, `visit notices: ${failures.length} step(s) failed`);
}
