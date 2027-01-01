import { BILLING_CURRENCIES, DEFAULT_BILLING_CURRENCY, formatMoney } from "@loonext/shared";
import type { BillingCurrency, Locale } from "@loonext/shared";

import type { Translate } from "@/i18n/translate";
import type { ConversationEvent, ConversationEventType } from "@/lib/api/types";

/** The quote events the timeline says, worded the same in Timeline.kt and Timeline.swift (D223). */
export const NARRATED_QUOTE_EVENT_TYPES = [
  "quote_sent",
  "quote_accepted",
  "quote_declined",
  "quote_withdrawn",
  "quote_acceptance_reverted",
] as const satisfies readonly ConversationEventType[];

export type NarratedQuoteEventType = (typeof NARRATED_QUOTE_EVENT_TYPES)[number];

function headline(type: NarratedQuoteEventType, byCrew: boolean, by: string, t: Translate): string {
  switch (type) {
    case "quote_sent": {
      return t("thread.sysQuoteSent", { by });
    }
    // The customer from their link, or somebody here who heard it on the phone.
    case "quote_accepted": {
      return byCrew ? t("thread.sysQuoteAcceptedBy", { by }) : t("thread.sysQuoteAccepted");
    }
    case "quote_declined": {
      return byCrew ? t("thread.sysQuoteDeclinedBy", { by }) : t("thread.sysQuoteDeclined");
    }
    case "quote_withdrawn": {
      return t("thread.sysQuoteWithdrawn", { by });
    }
    case "quote_acceptance_reverted": {
      return t("thread.sysQuoteReopened", { by });
    }
  }
}

export function quoteEventLine(
  event: ConversationEvent,
  type: NarratedQuoteEventType,
  by: string,
  t: Translate,
  locale: Locale,
): string {
  const line = headline(type, event.actor_user_id !== null, by, t);
  const { amount_cents: cents, highest_cents: highest, currency: raw, description } = event.payload;
  // Older rows and a reopened quote carry no figure, so the line stands alone.
  if (typeof cents !== "number" || !Number.isSafeInteger(cents) || typeof description !== "string") return line;
  const currency = (BILLING_CURRENCIES as readonly unknown[]).includes(raw)
    ? (raw as BillingCurrency)
    : DEFAULT_BILLING_CURRENCY;
  const money = (amount: number) => formatMoney(amount, currency, currency, locale);
  const amount = typeof highest === "number" && Number.isSafeInteger(highest) && highest > cents
    ? t("quotes.priceRange", { low: money(cents), high: money(highest) })
    : money(cents);
  return t("thread.sysQuoteDetail", { line, amount, description });
}
