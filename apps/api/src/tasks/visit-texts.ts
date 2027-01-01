import type { SupabaseClient } from "@supabase/supabase-js";

import { resolveDestinationClock } from "../messaging/destination-clock";
import { unwrapOptional } from "../routes/core/http";
import type { DispatchTask } from "./dispatch";

/** On whose clock the customer of each task reads when their visit is. */
export async function visitTexts(
  db: SupabaseClient, companyId: string, tasks: Pick<DispatchTask, "id" | "conversation_id">[], isLate = false,
) {
  const texts = await Promise.all(tasks.map(async (task) => {
    if (!task.conversation_id) return null;
    const conversation = unwrapOptional<{ contact_phone_e164: string | null; contacts: { timezone: string | null } | null }>(
      await db.from("conversations").select("contact_phone_e164,contacts(timezone)")
        .eq("company_id", companyId).eq("id", task.conversation_id).maybeSingle(),
      "customer to tell",
    );
    if (!conversation?.contact_phone_e164) return null;
    const { timezone, source } = await resolveDestinationClock(db, {
      companyId, phoneE164: conversation.contact_phone_e164, contactTimezone: conversation.contacts?.timezone ?? null,
    });
    return { task_id: task.id, clock_timezone: timezone, clock_source: source, ...(isLate && { late: true }) };
  }));
  return texts.filter((text) => text !== null);
}
