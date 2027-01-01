import { nextQuoteReminderAt } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { resolveDestinationClock } from "./destination-clock";

/** The first reminder still ahead for a quote, on the clock of whoever it went to. */
export async function quoteReminderAfter(
  db: SupabaseClient,
  quote: { company_id: string; sent_at: string; expires_at: string },
  destination: { phoneE164: string; contactTimezone: string | null },
  after: Date,
): Promise<string | null> {
  const clock = await resolveDestinationClock(db, { companyId: quote.company_id, ...destination, atUtc: after });
  return nextQuoteReminderAt(quote, clock.timezone, after)?.toISOString() ?? null;
}

/**
 * Plan the first reminder of a quote that is out, if whoever wrote it asked for
 * them. Returns when it goes. The customer has the quote by now, so a failure
 * here must not make its send look failed: callers report it and carry on.
 */
export async function planQuoteReminders(
  db: SupabaseClient,
  companyId: string,
  quoteId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const { data, error } = await db
    .from("quotes")
    .select("company_id,auto_remind,sent_at,expires_at,conversations(contact_phone_e164,contacts(timezone))")
    .eq("company_id", companyId)
    .eq("id", quoteId)
    .in("status", ["sent", "viewed"])
    .maybeSingle();
  if (error) throw new Error(`quote reminder plan: ${error.message}`);
  const quote = data as unknown as {
    company_id: string;
    auto_remind: boolean;
    sent_at: string | null;
    expires_at: string;
    conversations: { contact_phone_e164: string | null; contacts: { timezone: string | null } | null } | null;
  } | null;
  const phoneE164 = quote?.conversations?.contact_phone_e164;
  if (!quote?.auto_remind || !quote.sent_at || !phoneE164) return null;

  const next = await quoteReminderAfter(
    db,
    { company_id: quote.company_id, sent_at: quote.sent_at, expires_at: quote.expires_at },
    { phoneE164, contactTimezone: quote.conversations?.contacts?.timezone ?? null },
    now,
  );
  const saved = await db.from("quotes").update({ next_reminder_at: next, reminding_at: null })
    .eq("company_id", companyId).eq("id", quoteId).in("status", ["sent", "viewed"]);
  if (saved.error) throw new Error(`quote reminder plan: ${saved.error.message}`);
  return next;
}
