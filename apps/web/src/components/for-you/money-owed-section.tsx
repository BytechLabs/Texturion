"use client";

import { useState } from "react";

import { formatMoney } from "@loonext/shared";

import { firstMenuRows, MenuRow, MenuRowSign } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { isLate, paidWays } from "@/components/thread/payment-lines";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { useLocale } from "@/i18n/provider";
import { useMoneyOwed } from "@/lib/api/payments";
import { contactDisplayName } from "@/lib/format/phone";
import { useNow } from "@/lib/use-now";

const DAY_MS = 86_400_000;

/**
 * Who still owes money, oldest first, with what to do about it: they paid, or
 * they need a reminder (D257). Absent when everybody has paid.
 */
export function MoneyOwedSection() {
  const { locale, t } = useLocale();
  const owed = useMoneyOwed();
  const actions = usePaymentActions();
  const [showAll, setShowAll] = useState(false);
  const now = useNow();

  const all = owed.data?.data ?? [];
  const rows = showAll ? all : firstMenuRows(all);
  if (rows.length === 0) return null;

  const total = (owed.data?.totals ?? [])
    .map(({ amount_cents, currency }) => formatMoney(amount_cents, currency, currency, locale))
    .join(" + ");
  const late = all.filter((row) => isLate(row, now)).length;

  return (
    <Section
      label={t("payments.owedTitle")}
      figure={total}
      alert={late > 0 ? t("inbox.forYouLate", { count: late }) : null}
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
        // They never got the request, so a reminder of it says nothing. Sending it again is in the conversation.
        const said = row.failed_text ? <MenuRowSign says="failed" /> : reminded;
        return (
          <MenuRow
            key={row.id}
            conversationId={row.conversation_id}
            title={contactDisplayName(row.contact, t)}
            detail={row.description}
            amount={formatMoney(row.amount_cents, row.currency, row.currency, locale)}
            note={actions.remindingId === row.id ? t("quotes.sending") : said}
            busy={actions.busyId === row.id}
            actions={[
              ...(can("remind") && !row.failed_text ? [{ id: "remind", label: t("quotes.remind"), onSelect: () => actions.remind(row) }] : []),
              ...(can("mark_paid") ? paidWays(t, (way) => actions.markPaid(row, way)) : []),
            ]}
          />
        );
      })}
      {all.length > rows.length && <ShowAll count={all.length} onShow={() => setShowAll(true)} />}
    </Section>
  );
}
