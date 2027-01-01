import type { SupabaseClient } from "@supabase/supabase-js";

import { visitClock } from "../messaging/destination-clock";
import { unwrapOptional } from "../routes/core/http";
import type { DispatchTask } from "./dispatch";

/** On whose clock the text to the customer of each task says when their visit is. */
export async function visitTexts(
  db: SupabaseClient, companyId: string, tasks: Pick<DispatchTask, "id" | "conversation_id">[], isLate = false,
) {
  const texts = await Promise.all(tasks.map(async (task) => {
    if (!task.conversation_id) return null;
    const conversation = unwrapOptional<{ contact_phone_e164: string | null; contacts: { timezone: string | null } | null; companies: { timezone: string } }>(
      await db.from("conversations").select("contact_phone_e164,contacts(timezone),companies(timezone)")
        .eq("company_id", companyId).eq("id", task.conversation_id).maybeSingle(),
      "customer to tell",
    );
    if (!conversation?.contact_phone_e164) return null;
    const { timezone, source } = visitClock(conversation.contacts?.timezone, conversation.companies.timezone);
    return { task_id: task.id, clock_timezone: timezone, clock_source: source, ...(isLate && { late: true }) };
  }));
  return texts.filter((text) => text !== null);
}
