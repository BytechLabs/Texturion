"use client";

import Link from "next/link";
import { useState } from "react";

import { formatMoney } from "@loonext/shared";

import { Section } from "@/components/for-you/section";
import { MarkPaidMenu } from "@/components/thread/mark-paid-menu";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useLocale } from "@/i18n/provider";
import { useMoneyOwed } from "@/lib/api/payments";
import { contactDisplayName } from "@/lib/format/phone";

const OWED_LIMIT = 6;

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
  const rows = showAll ? all : all.slice(0, OWED_LIMIT);
  if (rows.length === 0) return null;

  const total = (owed.data?.totals ?? [])
    .map(({ amount_cents, currency }) => formatMoney(amount_cents, currency, currency, locale))
    .join(" + ");

  return (
    <Section label={t("payments.owedTitle")} count={owed.data?.total}>
      <p className="border-b border-app-line-soft px-3 py-2.5 text-[15px] font-semibold tabular-nums">
        {t("payments.owedTotal", { amount: total })}
      </p>
      {rows.map((row) => {
        const amount = formatMoney(row.amount_cents, row.currency, row.currency, locale);
        const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
        const sending = actions.remindingId === row.id;
        return (
          <div
            key={row.id}
            className="flex flex-wrap items-center justify-end gap-x-2 pr-3 text-[13px] transition-colors duration-150 ease-out hover:bg-app-hover"
          >
            <Link
              href={`/inbox/${row.conversation_id}`}
              className="flex min-w-0 flex-1 basis-60 items-center gap-2.5 py-2.5 pl-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{contactDisplayName(row.contact, t)}</span>
                <span className="block truncate text-app-muted">{row.description}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-medium tabular-nums">{amount}</span>
                <span className="block text-[12px] text-app-muted-2">
                  <Timestamp at={row.created_at} style="short" />
                </span>
              </span>
            </Link>
            <span className="mb-2.5 flex items-center gap-2 sm:mb-0">
              {(can("remind") || sending) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => actions.remind(row)}
                  disabled={actions.busyId !== null}
                >
                  {t(sending ? "quotes.sending" : "quotes.remind")}
                </Button>
              )}
              {row.reminded_at && !can("remind") && !sending && (
                <span className="text-[12px] text-app-muted-2">{t("quotes.reminded")}</span>
              )}
              {can("mark_paid") && (
                <MarkPaidMenu
                  about={{ amount, description: row.description }}
                  disabled={actions.busyId === row.id}
                  onPick={(way) => actions.markPaid(row, way)}
                />
              )}
            </span>
          </div>
        );
      })}
      {all.length > rows.length && (
        <div className="px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            {t("quotes.showAll", { count: String(all.length) })}
          </Button>
        </div>
      )}
    </Section>
  );
}
