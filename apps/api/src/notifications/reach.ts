/** Who hears about a customer who belongs to one person, when that person can't help today. */
import { companyLocalDate, companySettingDefault } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { canTextConversation } from "../auth/conversation-audience";
import type { ConversationViewer } from "../auth/conversation-audience";
import { MAX_EMAIL_RECIPIENTS_PER_CLAIM } from "../billing/plans";

/** The ones of these people with a phone or browser an alert about this workspace reaches. */
export async function reachedByPush(
  db: SupabaseClient,
  companyId: string,
  userIds: string[],
): Promise<Set<string>> {
  const reads = await Promise.all([
    db.from("notification_prefs").select("user_id").eq("company_id", companyId)
      .in("user_id", userIds).eq("push_enabled", false),
    db.from("push_subscriptions").select("user_id").in("user_id", userIds)
      .contains("push_workspaces", [companyId]),
    db.from("device_push_tokens").select("user_id").in("user_id", userIds)
      .contains("push_workspaces", [companyId]),
  ]);
  const error = reads.find((read) => read.error)?.error;
  if (error) throw new Error(`push reach lookup failed: ${error.message}`);
  const [off, browsers, phones] = reads.map((read) => new Set((read.data ?? []).map(({ user_id }) => user_id)));
  return new Set(userIds.filter((id) => !off.has(id) && (browsers.has(id) || phones.has(id))));
}

/**
 * One message emails a few people at most, whatever the size of the crew. First come the
 * ones no alert reaches: for them the email is all there is.
 */
export async function firstToEmail(db: SupabaseClient, companyId: string, userIds: string[]): Promise<string[]> {
  if (userIds.length <= MAX_EMAIL_RECIPIENTS_PER_CLAIM) return userIds;
  const pushed = await reachedByPush(db, companyId, userIds).catch((error: unknown) => {
    console.error(`email order lookup failed: ${String(error)}`);
    return new Set<string>();
  });
  return userIds.toSorted((a, b) => Number(pushed.has(a)) - Number(pushed.has(b)))
    .slice(0, MAX_EMAIL_RECIPIENTS_PER_CLAIM);
}

/**
 * Whoever a customer's message or call is for: the person it is assigned to, or everybody
 * who sees the conversation. Somebody who is off today, can't answer from this number or
 * hears no alert is no answer, so then the rest of the crew hears too (D347). A lookup
 * that fails tells everybody: one alert too many is better than none.
 */
export async function whoHears(
  db: SupabaseClient,
  input: { companyId: string; assigneeId: string | null; viewers: ConversationViewer[]; emailToo: boolean },
): Promise<string[]> {
  const everybody = input.viewers.map(({ user_id }) => user_id);
  const assignee = input.viewers.find(({ user_id }) => user_id === input.assigneeId);
  if (!assignee || !canTextConversation(assignee)) return everybody;
  const { companyId } = input;
  const { user_id } = assignee;
  try {
    const [company, email, pushed] = await Promise.all([
      db.from("companies").select("timezone").eq("id", companyId).limit(1),
      input.emailToo
        ? db.from("notification_prefs").select("user_id").eq("company_id", companyId)
          .eq("user_id", user_id).eq("email_enabled", false).limit(1)
        : null,
      reachedByPush(db, companyId, [user_id]),
    ]);
    const error = company.error ?? email?.error;
    if (error) throw new Error(error.message);
    const emailed = email !== null && (email.data ?? []).length === 0;
    if (!emailed && !pushed.has(user_id)) return everybody;
    const today = companyLocalDate(company.data?.[0]?.timezone ?? companySettingDefault("timezone"), new Date());
    const off = await db.from("member_time_off").select("id").eq("company_id", companyId).eq("user_id", user_id)
      .lte("starts_on", today).gte("ends_on", today).limit(1);
    if (off.error) throw new Error(off.error.message);
    return (off.data ?? []).length > 0 ? everybody : [user_id];
  } catch (error) {
    console.error(`assignee reach lookup failed: ${String(error)}`);
    return everybody;
  }
}
