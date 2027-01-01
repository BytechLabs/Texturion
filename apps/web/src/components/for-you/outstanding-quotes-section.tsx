"use client";

import { useState } from "react";

import { billingCurrencyOf, formatMoney, roleHasCapability } from "@loonext/shared";

import { firstMenuRows, MenuRow, MenuRowSign, undeliveredFirst } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import type { LineAction } from "@/components/thread/use-money";
import { useRecordYes } from "@/components/thread/use-record-yes";
import { useLocale, useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useRetryMessage } from "@/lib/api/messages";
import { useOutstandingQuotes, useRemindAboutQuote } from "@/lib/api/quotes";
import type { Quote } from "@/lib/api/quotes";
import { useActiveCompany } from "@/lib/company/provider";
import { contactDisplayName } from "@/lib/format/phone";

/**
 * #287: the quotes nobody has answered yet, oldest first: one sent this morning
 * needs nothing, one sent nine days ago is the one going cold. One that never
 * arrived comes before them all. Absent when
 * everything has been answered.
 */
export function OutstandingQuotesSection() {
  const { locale, t } = useLocale();
  const { role } = useActiveCompany();
  const canSend = roleHasCapability(role, "conversations.send");
  const quotes = useOutstandingQuotes();
  const remind = useRemindAboutQuote();
  const retry = useRetryMessage();
  const yes = useRecordYes();
  const [showAll, setShowAll] = useState(false);

  const waiting = undeliveredFirst(
    (quotes.data?.data ?? []).toSorted((a, b) => (a.sent_at ?? "\uFFFF").localeCompare(b.sent_at ?? "\uFFFF")),
  );
  const lost = waiting.filter((quote) => quote.failed_text).length;
  const rows = showAll ? waiting : firstMenuRows(waiting);
  if (rows.length === 0) return null;

  return (
    <Section label={t("quotes.outstandingTitle")} figure={waiting.length} failure={lost > 0 ? t("inbox.forYouLost", { count: lost }) : null}>
      {rows.map((quote) => {
        const currency = billingCurrencyOf(quote.currency);
        const name = quote.contact ? contactDisplayName(quote.contact, t) : null;
        const failed = quote.failed_text;
        const canRemind = !failed && (quote.allowed_actions?.includes("remind") ?? false);
        const sending = (remind.isPending && remind.variables === quote.id) ||
          (retry.isPending && retry.variables.messageId === failed?.message_id);
        const problem = (remind.variables === quote.id && remind.error) || (yes.triedId === quote.id && yes.error);
        const actions: LineAction[] = [];
        if (failed?.send_again && canSend) {
          const again = { conversationId: quote.conversation_id, messageId: failed.message_id };
          actions.push({ id: "again", label: t("thread.sendAgain"), onSelect: () => retry.mutate(again) });
        }
        if (canRemind) actions.push({ id: "remind", label: t("quotes.remind"), onSelect: () => remind.mutate(quote.id) });
        if (quote.allowed_actions?.includes("accept")) {
          actions.push({ id: "accept", label: t("quotes.markAccepted"), onSelect: () => void yes.record(quote, name ? t("quotes.nameSaidYes", { name }) : undefined) });
        }
        return (
          <MenuRow
            key={quote.id}
            conversationId={quote.conversation_id}
            title={name ?? quote.description}
            detail={name ? quote.description : null}
            amount={formatMoney(quote.amount_cents, currency, currency, locale)}
            note={sending ? t("quotes.sending") : <QuoteNote quote={quote} canRemind={canRemind} />}
            busy={sending || yes.busyId === quote.id}
            error={problem ? (problem instanceof ApiError ? problem.message : t("common.somethingWentWrong")) : null}
            actions={actions}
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
  if (quote.failed_text) return <MenuRowSign says={quote.failed_text.reminder ? "reminderLost" : "failed"} />;
  if (quote.reminded_at && !canRemind) return <MenuRowSign says="reminded" />;
  if (quote.effective_status === "viewed") return <MenuRowSign says="opened" />;
  return t("quotes.statusSent");
}
