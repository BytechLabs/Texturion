"use client";

import { useState } from "react";

import { formatMoney, roleHasCapability } from "@loonext/shared";

import { firstMenuRows, MenuRow, MenuRowSign, undeliveredFirst } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { isLate, paidWays } from "@/components/thread/payment-lines";
import type { LineAction } from "@/components/thread/use-money";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { useLocale } from "@/i18n/provider";
import { useRetryMessage } from "@/lib/api/messages";
import { useMoneyOwed } from "@/lib/api/payments";
import { useActiveCompany } from "@/lib/company/provider";
import { contactDisplayName } from "@/lib/format/phone";
import { useNow } from "@/lib/use-now";

const DAY_MS = 86_400_000;

/**
 * Who still owes money, oldest first, with what to do about it: they paid, or
 * they need a reminder (D259). Absent when everybody has paid.
 */
export function MoneyOwedSection() {
  const { locale, t } = useLocale();
  const owed = useMoneyOwed();
  const actions = usePaymentActions();
  const retry = useRetryMessage();
  const { role } = useActiveCompany();
  const canSend = roleHasCapability(role, "conversations.send");
  const [showAll, setShowAll] = useState(false);
  const now = useNow();

  const all = undeliveredFirst(owed.data?.data ?? []);
  const rows = showAll ? all : firstMenuRows(all);
  if (rows.length === 0) return null;

  const total = (owed.data?.totals ?? [])
    .map(({ amount_cents, currency }) => formatMoney(amount_cents, currency, currency, locale))
    .join(" + ");
  const late = all.filter((row) => isLate(row, now)).length;
  const lost = all.filter((row) => row.failed_text).length;

  return (
    <Section
      label={t("payments.owedTitle")}
      figure={total}
      alert={late > 0 ? t("inbox.forYouLate", { count: late }) : null}
      failure={lost > 0 ? t("inbox.forYouLost", { count: lost }) : null}
    >
      {rows.map((row) => {
        const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
        const days = Math.max(1, Math.floor((now - Date.parse(row.created_at)) / DAY_MS));
        const isRowLate = isLate(row, now);
        const since = isRowLate && (
          <span className="font-medium text-warning">
            {t(days === 1 ? "payments.forDay" : "payments.forDays", { days: String(days) })}
          </span>
        );
        const reminded = row.reminded_at && !can("remind") ? <MenuRowSign says="reminded" isLate={isRowLate} /> : since;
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
