import type { SupabaseClient } from "@supabase/supabase-js";

import { nextSendableInstant, resolveDestinationClock } from "../messaging/destination-clock";
import { unwrapOptional } from "../routes/core/http";
import type { DispatchTask } from "./dispatch";

/** Long enough to stop the text, or to move the visit once more. */
const DELAY_MS = 10 * 60_000;

/** When a text about a visit booked now goes out. Never at night, where the customer is. */
export function visitTextSendAt(now: number, timeZone: string, region: string | null): Date {
  const soon = new Date(now + DELAY_MS);
  return nextSendableInstant(timeZone, region, soon) ?? soon;
}

/** When, and on whose clock, the customer of each task is told about its visit. */
export async function visitTexts(
  db: SupabaseClient, companyId: string, tasks: Pick<DispatchTask, "id" | "conversation_id">[],
) {
  const texts = await Promise.all(tasks.map(async (task) => {
    if (!task.conversation_id) return null;
    const conversation = unwrapOptional<{ contact_phone_e164: string | null; contacts: { timezone: string | null } | null }>(
      await db.from("conversations").select("contact_phone_e164,contacts(timezone)")
        .eq("company_id", companyId).eq("id", task.conversation_id).maybeSingle(),
      "customer to tell",
    );
    if (!conversation?.contact_phone_e164) return null;
    const { timezone, source, region } = await resolveDestinationClock(db, {
      companyId, phoneE164: conversation.contact_phone_e164, contactTimezone: conversation.contacts?.timezone ?? null,
    });
    return {
      task_id: task.id, send_at: visitTextSendAt(Date.now(), timezone, region).toISOString(),
      clock_timezone: timezone, clock_source: source,
    };
  }));
  return texts.filter((text) => text !== null);
}
