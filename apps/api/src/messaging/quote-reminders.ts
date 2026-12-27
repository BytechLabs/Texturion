import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";
import { ApiError } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { nextSendableInstant, resolveDestinationClock } from "./destination-clock";
import { quoteReminderAfter } from "./quote-reminder-plan";
import { loadQuoteSendView, textQuoteReminder } from "./quote-texts";
import type { QuoteToText } from "./quote-texts";

const CLAIM_LIMIT = 50;
/** One that came to nothing, such as a paused workspace, is tried again this much later. */
const LEASE_SECONDS = 30 * 60;
/** And given up for the next one after this long. "Still open" days late is worse than nothing. */
const TOO_LATE_MS = 24 * 60 * 60 * 1000;
/** Nobody hears from the business twice in a day because of this. */
const QUIET_AFTER_A_TEXT_MS = 20 * 60 * 60 * 1000;

interface DueQuote extends QuoteToText {
  company_id: string;
  created_by: string | null;
  sent_at: string;
  next_reminder_at: string;
}

/** Text the customers whose quotes remind them by themselves (D290). */
export async function runQuoteReminderJob(
  env: Env,
  now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<number> {
  const due = unwrap<DueQuote[]>(
    await db.rpc("api_claim_due_quote_reminders", {
      p_now: now.toISOString(),
      p_limit: CLAIM_LIMIT,
      p_lease_seconds: LEASE_SECONDS,
    }),
    "claim due quote reminders",
  );
  let sent = 0;
  for (const quote of due) {
    try {
      if (await remind(env, db, quote, now)) sent += 1;
    } catch (error) {
      // The lease runs out and it is tried again. Only what isn't a rule of ours is news.
      if (error instanceof ApiError) {
        if (error.code === "recipient_opted_out") await plan(db, quote, null);
        continue;
      }
      void reportHandledFailure(env, "quote-reminder", error, { ids: { quoteId: quote.id } });
    }
  }
  return sent;
}

async function remind(env: Env, db: SupabaseClient, quote: DueQuote, now: Date): Promise<boolean> {
  const { view, fromNumber } = await loadQuoteSendView(db, quote.company_id, quote.conversation_id);
  const destination = {
    phoneE164: view.contact_phone_e164,
    contactTimezone: view.contacts?.timezone ?? null,
  };
  const later = (after: Date) => quoteReminderAfter(db, quote, destination, after);

  if (now.getTime() - Date.parse(quote.next_reminder_at) > TOO_LATE_MS) {
    await plan(db, quote, await later(now));
    return false;
  }

  const texted = unwrap<{ id: string }[]>(
    await db.from("messages").select("id")
      .eq("company_id", quote.company_id)
      .eq("conversation_id", quote.conversation_id)
      .eq("direction", "outbound")
      .neq("status", "failed")
      .gt("created_at", new Date(now.getTime() - QUIET_AFTER_A_TEXT_MS).toISOString())
      .limit(1),
    "recent text to the customer",
  );
  if (texted.length > 0) {
    await plan(db, quote, await later(now));
    return false;
  }

  const clock = await resolveDestinationClock(db, { companyId: quote.company_id, ...destination, atUtc: now });
  const opensAt = clock.quiet ? nextSendableInstant(clock.timezone, clock.region, now) : null;
  if (opensAt) {
    await plan(db, quote, opensAt.toISOString());
    return false;
  }

  const result = await textQuoteReminder(env, db, {
    companyId: quote.company_id,
    row: quote,
    view,
    fromNumber,
    senderUserId: quote.created_by ?? view.companies.owner_user_id,
    idempotencyKey: `quote-reminder:${quote.id}:${quote.next_reminder_at}`,
    automation: "quote_reminder",
    claim: () => isStillWaiting(db, quote),
  });
  if (!result.claimed) return false;
  const { gone } = result;
  // One that failed waits in the conversation, and the quote is back with the crew.
  await plan(db, quote, gone ? await later(now) : null, gone ? { reminded_at: now.toISOString() } : {});
  return gone;
}

/** The customer may have written, or answered, since this run picked it up. */
async function isStillWaiting(db: SupabaseClient, quote: DueQuote): Promise<boolean> {
  const rows = unwrap<{ id: string }[]>(
    await db.from("quotes").select("id")
      .eq("company_id", quote.company_id).eq("id", quote.id).in("status", ["sent", "viewed"])
      .eq("next_reminder_at", quote.next_reminder_at),
    "quote still waiting",
  );
  return rows.length > 0;
}

/** Say when the next one goes, unless somebody changed that while this ran. */
async function plan(
  db: SupabaseClient,
  quote: DueQuote,
  next: string | null,
  also: { reminded_at?: string } = {},
): Promise<void> {
  unwrap(
    await db.from("quotes").update({ next_reminder_at: next, reminding_at: null, ...also })
      .eq("company_id", quote.company_id).eq("id", quote.id)
      .eq("next_reminder_at", quote.next_reminder_at)
      .select("id"),
    "plan quote reminder",
  );
}
