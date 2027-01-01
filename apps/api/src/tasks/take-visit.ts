import type { SupabaseClient } from "@supabase/supabase-js";

import { companySettingDefault, WORK_UNDER_WAY_MINUTES } from "@loonext/shared";

import { unwrap, unwrapOptional } from "../routes/core/http";
import { localDay } from "./booking-alerts";
import { visitsOf } from "./visits-ahead";
import type { TaskBooking } from "./visits-ahead";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface Booked extends TaskBooking {
  task_id: string;
  locked: boolean;
  /** Set when it is at the customer's address. */
  address_key: string | null;
}

/**
 * Whoever tells a customer that they are on their way goes to today's visit, when nobody
 * was chosen for it (D307). The task said "nobody yet" while somebody was driving there, and
 * the office sent a second person. It only fills an empty place, and never guesses: with two
 * visits nobody is on, or one that is already theirs, it leaves everything as it is.
 */
export async function takeVisit(db: SupabaseClient, ask: {
  companyId: string;
  userId: string;
  conversationId: string;
  now: Date;
}): Promise<string | null> {
  const { companyId, userId, conversationId } = ask;
  const now = ask.now.getTime();
  const [companyRead, bookedRead] = await Promise.all([
    db.from("companies").select("timezone").eq("id", companyId).maybeSingle(),
    db
      .from("task_schedule_blocks")
      .select("id,task_id,assignee_id,starts_at,ends_at,locked,address_key,member:company_members(deactivated_at),task:tasks!inner(conversation_id,deleted_at)")
      .eq("company_id", companyId)
      .eq("task.conversation_id", conversationId)
      .is("task.deleted_at", null)
      .gt("ends_at", ask.now.toISOString())
      .lt("starts_at", new Date(now + DAY).toISOString())
      .limit(50),
  ]);
  const company = unwrapOptional<{ timezone: string | null }>(companyRead, "company clock");
  const zone = company?.timezone ?? companySettingDefault("timezone");
  const today = (unwrap<unknown>(bookedRead, "visits of today") as Booked[]).filter(({ starts_at }) =>
    now - Date.parse(starts_at) < WORK_UNDER_WAY_MINUTES * MINUTE &&
    localDay(starts_at, zone) === localDay(ask.now.toISOString(), zone));
  const visits = visitsOf(today);
  const [empty, another] = visits.filter((visit) => visit.assignee_ids.length === 0);
  if (!empty || another || visits.some((visit) => visit.assignee_ids.includes(userId))) return null;

  const booking = today.find(({ id }) => id === empty.id);
  if (!booking) return null;
  const isVisit = booking.address_key !== null;
  const saved = unwrap<{ outcome: string }>(
    await db.rpc("api_planner_save", {
      p_company_id: companyId,
      p_actor_id: userId,
      p_blocks: [{
        id: booking.id, task_id: booking.task_id, assignee_id: userId, starts_at: booking.starts_at, ends_at: booking.ends_at,
        visit: isVisit, confirm_address: isVisit, locked: booking.locked, updated_at: null, remove: false, reschedule: true,
      }],
      p_crews: [],
    }),
    "take a visit",
  );
  // Refused when it was deleted a moment ago. The text is out, and says enough by itself.
  return saved.outcome === "ok" ? booking.task_id : null;
}
