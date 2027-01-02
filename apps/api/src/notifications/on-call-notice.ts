import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { deliverPush } from "./deliver";
import { ON_CALL_NOTICE_COPY } from "./on-call-notice-copy";
import { whenFor } from "./when";

export interface OnCallShiftRow {
  id: string;
  user_id: string;
  starts_at: string;
  ends_at: string;
}

interface StartedShift {
  id: string;
  company_id: string;
  user_id: string;
  ends_at: string;
  timezone: string;
}

async function tell(
  env: Env, db: SupabaseClient, companyId: string, shift: { id: string; user_id: string },
  words: (locale: Locale) => { title: string; body: string },
): Promise<void> {
  const alert = (locale: Locale) => ({ ...words(locale), url: `${env.APP_ORIGIN}/settings/business-hours#on-call` });
  const failures: unknown[] = [];
  await deliverPush(env, db, {
    companyId, userIds: [shift.user_id], category: "assignments", content: { written: "us" },
    web: alert,
    // A kind the apps know already: theirs is the channel for work that is given to you.
    native: (locale) => ({ kind: "task_update", ...alert(locale) }),
    // "You're on call now" takes the place of what said it was coming.
    collapseKey: `on-call:${shift.id}`, failures,
  });
  if (failures.length > 0) {
    await reportHandledFailure(env, "on-call-notice", new AggregateError(failures, "On-call notices failed."));
  }
}

/** Tells everybody the phone has just passed to, once each: their shift started, or the one over it ended. */
async function tellWhoeverIsOnCallNow(
  env: Env, db: SupabaseClient, now: Date, just?: { companyId: string; actorId: string },
): Promise<string[]> {
  const started = unwrap<StartedShift[]>(
    await db.rpc("claim_on_call_starts", { p_now: now.toISOString(), p_company_id: just?.companyId ?? null }),
    "on-call starts",
  );
  const sent = await Promise.allSettled(
    // Nobody hears about what they did themselves just now.
    started.filter((shift) => shift.user_id !== just?.actorId).map((shift) => tell(env, db, shift.company_id, shift, (locale) => {
      const copy = ON_CALL_NOTICE_COPY[locale];
      return { title: copy.nowTitle, body: copy.until(whenFor(shift.ends_at, shift.timezone, locale)) };
    })),
  );
  const failures = sent.flatMap((result) => result.status === "rejected" ? [result.reason as unknown] : []);
  if (failures.length > 0) throw new AggregateError(failures, `on-call starts: ${failures.length} notice(s) failed`);
  return started.map((shift) => shift.user_id);
}

export async function notifyOnCallJob(env: Env, now: Date = new Date()): Promise<void> {
  await tellWhoeverIsOnCallNow(env, getDb(env), now);
}

/** Each shift from the moment its person is rung, and only those that are rung at all (D368). */
export async function onCallRota(db: SupabaseClient, companyId: string): Promise<OnCallShiftRow[]> {
  return unwrap<OnCallShiftRow[]>(await db.rpc("api_on_call_rota", { p_company_id: companyId }), "on-call shifts");
}

const within = (inner: OnCallShiftRow, outer: OnCallShiftRow) => inner.user_id === outer.user_id &&
  Date.parse(outer.starts_at) <= Date.parse(inner.starts_at) && Date.parse(outer.ends_at) >= Date.parse(inner.ends_at);

/**
 * After somebody was put on call or taken off. Giving a night to one person can take it from
 * another, so what counts is who is on the list now and wasn't `before`, and the other way round.
 */
export async function tellOnCallChanged(env: Env, db: SupabaseClient, change: {
  companyId: string;
  actorId: string;
  before: OnCallShiftRow[];
}): Promise<void> {
  const { companyId, actorId, before } = change;
  const now = new Date();
  const onCallNow = await tellWhoeverIsOnCallNow(env, db, now, { companyId, actorId });
  const [after, [company]] = await Promise.all([
    onCallRota(db, companyId),
    db.from("companies").select("timezone").eq("id", companyId).limit(1)
      .then((result) => unwrap<{ timezone: string }[]>(result, "the workspace's clock")),
  ]);
  const isAhead = (shift: OnCallShiftRow) => Date.parse(shift.starts_at) > now.getTime();
  const missingFrom = (list: OnCallShiftRow[]) => (shift: OnCallShiftRow) => !list.some(({ id }) => id === shift.id);

  const news = [
    // One that has begun was said above, as what it is: on call now.
    ...after.filter(missingFrom(before)).filter(isAhead).map((shift) => ({ shift, title: "plannedTitle" as const })),
    ...before.filter(missingFrom(after))
      .filter((shift) => Date.parse(shift.ends_at) > now.getTime() && !after.some((other) => within(shift, other)))
      .filter((shift) => isAhead(shift) || !onCallNow.includes(shift.user_id))
      .map((shift) => ({ shift, title: "removedTitle" as const })),
  ];
  for (const { shift, title } of news) {
    if (shift.user_id === actorId) continue;
    await tell(env, db, companyId, shift, (locale) => {
      const copy = ON_CALL_NOTICE_COPY[locale];
      if (!isAhead(shift)) return { title: copy.endedTitle, body: copy.endedBody };
      const [start, end] = [shift.starts_at, shift.ends_at].map((at) => whenFor(at, company.timezone, locale));
      return { title: copy[title], body: copy.fromTo(start, end) };
    });
  }
}
