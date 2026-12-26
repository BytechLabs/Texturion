"use client";

import { useState } from "react";

import { billingCurrencyOf, formatMoney } from "@loonext/shared";

import { firstMenuRows, MenuRow, MenuRowSign } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { useLocale, useT } from "@/i18n/provider";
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
  const rows = showAll ? waiting : firstMenuRows(waiting);
  if (rows.length === 0) return null;

  return (
    <Section label={t("quotes.outstandingTitle")} figure={waiting.length}>
      {rows.map((quote) => {
        const currency = billingCurrencyOf(quote.currency);
        const canRemind = !quote.failed_text && (quote.allowed_actions?.includes("remind") ?? false);
        const sending = remind.isPending && remind.variables === quote.id;
        return (
          <MenuRow
            key={quote.id}
            conversationId={quote.conversation_id}
            title={quote.contact ? contactDisplayName(quote.contact, t) : quote.description}
            detail={quote.contact ? quote.description : null}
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
      {waiting.length > rows.length && <ShowAll count={waiting.length} onShow={() => setShowAll(true)} />}
    </Section>
  );
}

/** What decides whether to chase: that it never arrived, that they were reminded, that they opened it, or that they haven't yet. */
function QuoteNote({ quote, canRemind }: { quote: Quote; canRemind: boolean }) {
  const t = useT();
  if (quote.failed_text) return <MenuRowSign says="failed" />;
  if (quote.reminded_at && !canRemind) return <MenuRowSign says="reminded" />;
  if (quote.effective_status === "viewed") return <MenuRowSign says="opened" />;
  return t("quotes.statusSent");
}
