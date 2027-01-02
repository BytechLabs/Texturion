"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatMoney, roleHasCapability } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";

import { firstMenuRows, MenuRow, MenuRowSign, undeliveredFirst } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { answerDay, isLate, paidWays } from "@/components/thread/payment-lines";
import type { LineAction } from "@/components/thread/use-money";
import { useBillWork, useCanCharge } from "@/components/thread/to-bill";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { useLocale } from "@/i18n/provider";
import { useRetryMessage } from "@/lib/api/messages";
import { useMoneyOwed } from "@/lib/api/payments";
import type { WorkToBill } from "@/lib/api/payments";
import { useActiveCompany } from "@/lib/company/provider";
import { contactDisplayName } from "@/lib/format/phone";
import { threadHref } from "@/lib/inbox/thread-href";
import { useNow } from "@/lib/use-now";

const DAY_MS = 86_400_000;

/**
 * Who still owes money, with what to do about it: they paid, or they need a
 * reminder (D259). Finished work nobody asked the money for stands above it,
 * because the customer doesn't know yet (D338). A dispute to answer is first: its
 * money is gone if nobody does in time (D365). Absent when everybody has paid.
 */
export function MoneyOwedSection() {
  const { locale, t } = useLocale();
  const owed = useMoneyOwed();
  const actions = usePaymentActions();
  const retry = useRetryMessage();
  const bill = useBillWork();
  const router = useRouter();
  const { role } = useActiveCompany();
  const canSend = roleHasCapability(role, "conversations.send");
  const [showAll, setShowAll] = useState(false);
  const now = useNow();

  const toBill = owed.data?.to_bill ?? [];
  const canCharge = useCanCharge(canSend && toBill.length > 0);
  const payments = undeliveredFirst(owed.data?.data ?? []);
  const toAnswer = owed.data?.to_answer ?? [];
  const all = [...toAnswer, ...payments.filter((row) => row.failed_text), ...toBill, ...payments.filter((row) => !row.failed_text)];
  const rows = showAll ? all : firstMenuRows(all);
  if (rows.length === 0) return null;

  const total = addedUp([...(owed.data?.totals ?? []), ...toBill])
    .map(({ amount_cents, currency }) => formatMoney(amount_cents, currency, currency, locale))
    .join(" + ");
  const late = payments.filter((row) => isLate(row, now)).length;
  const lost = payments.filter((row) => row.failed_text).length;

  const waysToBill = (work: WorkToBill): LineAction[] => [
    ...(canCharge ? [{ id: "ask", label: t("quotes.askForPayment"), onSelect: () => router.push(threadHref(work.conversation_id, { askFor: work.quote_id })) }] : []),
    ...bill.ways(work),
  ];

  return (
    <Section
      label={t("payments.owedTitle")}
      figure={total || undefined}
      alert={[
        toAnswer.length > 0 && t("inbox.forYouDisputed", { count: toAnswer.length }),
        toBill.length > 0 && t("inbox.forYouToBill", { count: toBill.length }),
        late > 0 && t("inbox.forYouLate", { count: late }),
      ].filter(Boolean).join(", ") || null}
      failure={lost > 0 ? t("inbox.forYouLost", { count: lost }) : null}
    >
      {rows.map((row) => {
        if ("quote_id" in row) {
          return (
            <MenuRow
              key={row.quote_id}
              conversationId={row.conversation_id}
              title={contactDisplayName(row.contact, t)}
              detail={row.description}
              amount={formatMoney(row.amount_cents, row.currency, row.currency, locale)}
              note={<MenuRowSign says="unbilled" />}
              busy={bill.busyId === row.quote_id}
              actions={row.can_ask ? waysToBill(row) : []}
            />
          );
        }
        const answerBy = row.dispute?.answer_by;
        if (answerBy) {
          return (
            <MenuRow
              key={row.id}
              conversationId={row.conversation_id}
              title={contactDisplayName(row.contact, t)}
              detail={t("payments.stateDisputed")}
              amount={formatMoney(row.amount_cents, row.currency, row.currency, locale)}
              note={<span className="font-medium text-warning">{t("payments.answerBy", { date: answerDay(answerBy, locale) })}</span>}
              busy={false}
              actions={[]}
            />
          );
        }
        const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
        const days = Math.max(1, Math.floor((now - Date.parse(row.created_at)) / DAY_MS));
        const isRowLate = isLate(row, now);
        const since = isRowLate && (
          <span className="font-medium text-warning">
            {t(days === 1 ? "payments.forDay" : "payments.forDays", { days: String(days) })}
          </span>
        );
        const reminded = row.reminded_at && !can("remind") ? <MenuRowSign says="reminded" isLate={isRowLate} /> : since || <MenuRowSign says="waiting" />;
        // They never got the request, so a reminder of it says nothing. It is sent again instead.
        const failed = row.failed_text;
        const said = failed ? <MenuRowSign says={failed.reminder ? "reminderLost" : "failed"} /> : reminded;
        const sendingAgain = retry.isPending && retry.variables.messageId === failed?.message_id;
        const choices: LineAction[] = [];
        if (failed?.send_again && canSend) {
          const again = { conversationId: row.conversation_id, messageId: failed.message_id };
          choices.push({ id: "again", label: t("thread.sendAgain"), onSelect: () => retry.mutate(again) });
        }
        if (can("remind") && !failed) {
          choices.push({ id: "remind", label: t("quotes.remind"), onSelect: () => actions.remind(row) });
        }
        if (can("mark_paid")) choices.push(...paidWays(t, (way) => actions.markPaid(row, way)));
        return (
          <MenuRow
            key={row.id}
            conversationId={row.conversation_id}
            title={contactDisplayName(row.contact, t)}
            detail={row.description}
            amount={formatMoney(row.amount_cents, row.currency, row.currency, locale)}
            note={sendingAgain || actions.remindingId === row.id ? t("quotes.sending") : said}
            busy={sendingAgain || actions.busyId === row.id}
            actions={choices}
          />
        );
      })}
      {all.length > rows.length && <ShowAll count={all.length} onShow={() => setShowAll(true)} />}
    </Section>
  );
}

/** One sum for each currency. */
function addedUp(amounts: readonly { currency: BillingCurrency; amount_cents: number }[]) {
  const sums = new Map<BillingCurrency, number>();
  for (const { currency, amount_cents } of amounts) sums.set(currency, (sums.get(currency) ?? 0) + amount_cents);
  return [...sums].map(([currency, amount_cents]) => ({ currency, amount_cents }));
}
