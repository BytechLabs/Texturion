import { billingCurrencyOf, estimateSegments, quoteReminderSms, resolveLocale } from "@loonext/shared";
import type { MessageAutomation, QuoteOption, quoteSms } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { ApiError } from "../http/errors";
import { mintPublicLink } from "../public-links/tokens";
import { unwrap } from "../routes/core/http";
import { dispatchOutbound, gateOutboundSend, runPreSendGates } from "./send";
import type { MessageRow } from "./types";

/** What a quote's text is written from. */
export interface QuoteToText {
  id: string;
  conversation_id: string;
  amount_cents: number;
  currency: string;
  description: string;
  options?: readonly QuoteOption[] | null;
  expires_at: string;
}

/** What the send needs about the thread: who it goes to, and from where. */
export interface QuoteSendView {
  id: string;
  contact_phone_e164: string;
  /** #228: the customer's own language, when they have one. */
  contacts: { locale: string | null; timezone: string | null } | null;
  phone_numbers: { number_e164: string | null; status: string };
  companies: { name: string; locale: string | null; owner_user_id: string };
}

/** The thread a quote goes into, and the number it goes out from. */
export async function loadQuoteSendView(
  db: SupabaseClient,
  companyId: string,
  conversationId: string,
): Promise<{ view: QuoteSendView; fromNumber: string }> {
  const [view] = unwrap<unknown>(
    await db
      .from("conversations")
      .select(
        "id,contact_phone_e164,phone_numbers(number_e164,status)," +
          // #228: the two rungs of the customer's language — their own
          // setting, then the workspace's. Read here rather than derived
          // later, because the text is composed from this one row.
          "companies(name,locale,owner_user_id),contacts(locale,timezone)",
      )
      .eq("company_id", companyId)
      .eq("id", conversationId)
      .limit(1),
    "quote send conversation",
  ) as QuoteSendView[];
  if (!view) throw new ApiError("not_found", "no such conversation");
  const fromNumber = view.phone_numbers.number_e164;
  if (!fromNumber || view.phone_numbers.status !== "active") {
    throw new ApiError("conflict", "This conversation's number can't send texts right now.", { key: "apiRefusals.conversationNumberCantText" });
  }
  return { view, fromNumber };
}

/** What a quote's text says, the first one or a reminder, with a link of its own. */
export async function mintQuoteText(
  db: SupabaseClient,
  args: { appOrigin: string; companyId: string; actorUserId: string; row: QuoteToText; view: QuoteSendView },
  compose: typeof quoteSms,
): Promise<string> {
  const { row, view } = args;
  const link = await mintPublicLink(db, {
    companyId: args.companyId,
    purpose: "quote_view",
    subjectType: "quote",
    subjectId: row.id,
    expiresAt: new Date(row.expires_at),
    actorUserId: args.actorUserId,
  });
  return compose({
    // #228: what the CUSTOMER reads, not what the crew does. A quote is the
    // first thing many of these people ever receive from the business, and
    // an English sentence around a French workspace's price is the version
    // of this feature that gets forwarded to a competitor.
    locale: resolveLocale(view.contacts?.locale ?? null, view.companies.locale ?? null),
    businessName: view.companies.name,
    amountCents: row.amount_cents,
    currency: billingCurrencyOf(row.currency),
    description: row.description,
    prices: row.options?.length,
    // The carrier receives the live link. The app and integrations see a placeholder.
    url: `${args.appOrigin.replace(/\/$/, "")}/q/${link.token}`,
  });
}

/**
 * Text the customer a reminder about a quote, pressed by somebody or sent by
 * itself. `gone` is false when the carrier refused it. The gates run before
 * `claim`, which says whether this reminder is still ours to send.
 */
export async function textQuoteReminder(
  env: Env,
  db: SupabaseClient,
  args: {
    companyId: string;
    row: QuoteToText;
    view: QuoteSendView;
    fromNumber: string;
    senderUserId: string;
    idempotencyKey: string;
    automation?: MessageAutomation;
    claim?: () => Promise<boolean>;
  },
): Promise<{ claimed: false } | { claimed: true; gone: boolean; message: MessageRow }> {
  const { companyId, row, view, senderUserId } = args;
  const clearance = await runPreSendGates(env, companyId, view.contact_phone_e164);
  if (args.claim && !(await args.claim())) return { claimed: false };
  const text = await mintQuoteText(
    db,
    { appOrigin: env.APP_ORIGIN, companyId, actorUserId: senderUserId, row, view },
    quoteReminderSms,
  );
  const { message, existing } = await gateOutboundSend(db, {
    env,
    companyId,
    conversationId: row.conversation_id,
    senderUserId,
    body: text,
    idempotencyKey: args.idempotencyKey,
    segmentsEstimate: estimateSegments(text).segments,
    automation: args.automation,
  });
  // Said before it goes, so a refusal the moment after finds the quote it belongs to.
  unwrap(
    await db.from("quotes").update({ reminder_message_id: message.id })
      .eq("company_id", companyId).eq("id", row.id).select("id"),
    "quote reminder text",
  );
  // An earlier run got this far. The sweep of interrupted texts has it from there.
  if (existing) return { claimed: true, gone: message.status !== "failed", message };
  const dispatched = await dispatchOutbound(env, db, message, {
    from: args.fromNumber,
    to: view.contact_phone_e164,
    text,
    mediaUrls: [],
    clearance,
  });
  return { claimed: true, gone: Boolean(dispatched.telnyx_message_id), message: dispatched };
}
