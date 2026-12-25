"use client";

import Link from "next/link";
import { useState } from "react";

import { billingCurrencyOf, formatMoney } from "@loonext/shared";

import { Section } from "@/components/for-you/section";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useLocale } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useOutstandingQuotes, useRemindAboutQuote } from "@/lib/api/quotes";
import { contactDisplayName } from "@/lib/format/phone";

/** #287: a morning's worth, until somebody asks for the rest. */
const OUTSTANDING_QUOTES_LIMIT = 6;

/**
 * #287 — the quotes nobody has answered yet, oldest first: one sent this
 * morning needs nothing, one sent nine days ago is the one going cold.
 *
 * The person comes first, because that is who gets called. "Send a reminder"
 * texts the customer, so nobody has to remember to chase (D221).
 */
export function OutstandingQuotesSection() {
  const { locale, t } = useLocale();
  const quotes = useOutstandingQuotes();
  const remind = useRemindAboutQuote();
  const [showAll, setShowAll] = useState(false);

  const waiting = (quotes.data?.data ?? [])
    .toSorted((a, b) => (a.sent_at ?? "\uFFFF").localeCompare(b.sent_at ?? "\uFFFF"));
  const rows = showAll ? waiting : waiting.slice(0, OUTSTANDING_QUOTES_LIMIT);

  // Absent entirely when nothing is waiting. A workspace that has answered
  // everything is told nothing, the same way the measures disappear rather
  // than showing an encouraging zero.
  if (rows.length === 0) return null;

  return (
    <Section label={t("quotes.outstandingTitle")} count={quotes.data?.total ?? waiting.length}>
      {rows.map((quote) => {
        const currency = billingCurrencyOf(quote.currency);
        const sending = remind.isPending && remind.variables === quote.id;
        const failed = remind.isError && remind.variables === quote.id;
        return (
          <div key={quote.id} className="text-[13px] transition-colors duration-150 ease-out hover:bg-app-hover">
            <div className="flex flex-wrap items-center justify-end gap-x-2.5 pr-3">
              <Link
                href={`/inbox/${quote.conversation_id}`}
                className="flex min-w-0 flex-1 basis-60 items-center gap-2.5 py-2.5 pl-3"
              >
                <span className="min-w-0 flex-1">
                  {quote.contact && (
                    <span className="block truncate font-medium">{contactDisplayName(quote.contact)}</span>
                  )}
                  <span className="block truncate text-app-muted">{quote.description}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-medium tabular-nums">
                    {formatMoney(quote.amount_cents, currency, currency, locale)}
                  </span>
                  {/* WHEN it went out, not when it expires: that is what decides whether to chase. */}
                  <span className="block text-[12px] text-app-muted-2">
                    <Timestamp at={quote.sent_at} style="short" />
                  </span>
                </span>
              </Link>
              {quote.allowed_actions?.includes("remind") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mb-2.5 sm:mb-0"
                  onClick={() => remind.mutate(quote.id)}
                  disabled={remind.isPending}
                >
                  {t(sending ? "quotes.sending" : "quotes.remind")}
                </Button>
              )}
              {quote.reminded_at && !quote.allowed_actions?.includes("remind") && (
                <span className="mb-2.5 text-[12px] text-app-muted-2 sm:mb-0">{t("quotes.reminded")}</span>
              )}
            </div>
            {failed && (
              <p role="alert" className="px-3 pb-2.5 text-destructive">
                {remind.error instanceof ApiError ? remind.error.message : t("common.somethingWentWrong")}
              </p>
            )}
          </div>
        );
      })}
      {waiting.length > rows.length && (
        <div className="px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            {t("quotes.showAll", { count: String(waiting.length) })}
          </Button>
        </div>
      )}
    </Section>
  );
}
