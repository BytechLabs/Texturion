"use client";

import { useState } from "react";

import { formatMoney } from "@loonext/shared";

import { MONEY_ROWS_SHOWN, MoneyRow, MoneyRowSign } from "@/components/for-you/money-row";
import { Section } from "@/components/for-you/section";
import { paidWays } from "@/components/thread/payment-lines";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useLocale } from "@/i18n/provider";
import { useMoneyOwed } from "@/lib/api/payments";
import { contactDisplayName } from "@/lib/format/phone";

/**
 * Who still owes money, oldest first, with what to do about it: they paid, or
 * they need a reminder (D228). Absent when everybody has paid.
 */
export function MoneyOwedSection() {
  const { locale, t } = useLocale();
  const owed = useMoneyOwed();
  const actions = usePaymentActions();
  const [showAll, setShowAll] = useState(false);

  const all = owed.data?.data ?? [];
  const rows = showAll ? all : all.slice(0, MONEY_ROWS_SHOWN);
  if (rows.length === 0) return null;

  const total = (owed.data?.totals ?? [])
    .map(({ amount_cents, currency }) => formatMoney(amount_cents, currency, currency, locale))
    .join(" + ");

  return (
    <Section label={t("payments.owedTitle")} note={total}>
      {rows.map((row) => {
        const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
        const sending = actions.remindingId === row.id;
        return (
          <MoneyRow
            key={row.id}
            conversationId={row.conversation_id}
            name={contactDisplayName(row.contact, t)}
            detail={row.description}
            amount={formatMoney(row.amount_cents, row.currency, row.currency, locale)}
            note={sending
              ? t("quotes.sending")
              : (row.reminded_at && !can("remind") ? <MoneyRowSign says="reminded" /> : <Timestamp at={row.created_at} style="short" />)}
            busy={actions.busyId === row.id}
            actions={[
              ...(can("mark_paid") ? paidWays(t, (way) => actions.markPaid(row, way)) : []),
              ...(can("remind") ? [{ id: "remind", label: t("quotes.remind"), onSelect: () => actions.remind(row) }] : []),
            ]}
          />
        );
      })}
      {all.length > rows.length && (
        <div className="px-1 py-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            {t("quotes.showAll", { count: String(all.length) })}
          </Button>
        </div>
      )}
    </Section>
  );
}
