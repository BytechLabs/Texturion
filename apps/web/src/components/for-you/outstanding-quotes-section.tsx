"use client";

import { useState } from "react";

import { billingCurrencyOf, formatMoney } from "@loonext/shared";

import { MONEY_ROWS_SHOWN, MoneyRow, MoneyRowSign } from "@/components/for-you/money-row";
import { Section } from "@/components/for-you/section";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useLocale } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useOutstandingQuotes, useRemindAboutQuote } from "@/lib/api/quotes";
import type { Quote } from "@/lib/api/quotes";
import { contactDisplayName } from "@/lib/format/phone";

/**
 * #287: the quotes nobody has answered yet, oldest first: one sent this morning
 * needs nothing, one sent nine days ago is the one going cold. Absent when
 * everything has been answered.
 */
export function OutstandingQuotesSection() {
  const { locale, t } = useLocale();
  const quotes = useOutstandingQuotes();
  const remind = useRemindAboutQuote();
  const [showAll, setShowAll] = useState(false);

  const waiting = (quotes.data?.data ?? [])
    .toSorted((a, b) => (a.sent_at ?? "\uFFFF").localeCompare(b.sent_at ?? "\uFFFF"));
  const rows = showAll ? waiting : waiting.slice(0, MONEY_ROWS_SHOWN);
  if (rows.length === 0) return null;

  return (
    <Section label={t("quotes.outstandingTitle")}>
      {rows.map((quote) => {
        const currency = billingCurrencyOf(quote.currency);
        const canRemind = quote.allowed_actions?.includes("remind") ?? false;
        const sending = remind.isPending && remind.variables === quote.id;
        return (
          <MoneyRow
            key={quote.id}
            conversationId={quote.conversation_id}
            name={quote.contact ? contactDisplayName(quote.contact) : null}
            detail={quote.description}
            amount={formatMoney(quote.amount_cents, currency, currency, locale)}
            note={sending ? t("quotes.sending") : <QuoteNote quote={quote} canRemind={canRemind} />}
            busy={sending}
            error={remind.isError && remind.variables === quote.id
              ? (remind.error instanceof ApiError ? remind.error.message : t("common.somethingWentWrong"))
              : null}
            actions={canRemind
              ? [{ id: "remind", label: t("quotes.remind"), onSelect: () => remind.mutate(quote.id) }]
              : []}
          />
        );
      })}
      {waiting.length > rows.length && (
        <div className="px-1 py-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            {t("quotes.showAll", { count: String(waiting.length) })}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** What decides whether to chase: that they were reminded, that they opened it, or how long ago it went out. */
function QuoteNote({ quote, canRemind }: { quote: Quote; canRemind: boolean }) {
  if (quote.reminded_at && !canRemind) return <MoneyRowSign says="reminded" />;
  if (quote.effective_status === "viewed") return <MoneyRowSign says="opened" />;
  return <Timestamp at={quote.sent_at} style="short" />;
}
