"use client";

import { formatMoney } from "@loonext/shared";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useBuyPrepaidYear, usePrepayOffer } from "@/lib/api/billing";
import { ApiError } from "@/lib/api/error";

/** Both amounts come from one server answer, so they are in the same currency. */
export function prepaidYearFigures(priceCents: number, monthlyCents: number, months: number) {
  const monthlyTotalCents = monthlyCents * months;
  return {
    monthlyTotalCents,
    savingCents: monthlyTotalCents - priceCents,
    perDayCents: Math.round(priceCents / 365),
  };
}

/**
 * Paying for a year up front (D107). The server decides who may, so this shows nothing
 * until it has said yes, and no error when it can't be asked: it is only an offer.
 * `canBuy` is false for a plan that is ending; a year already paid for still shows.
 */
export function PrepaidYearCard({ canBuy }: { canBuy: boolean }) {
  const t = useT();
  const hasPaid = useSearchParams().get("prepay") === "success";
  const offer = usePrepayOffer(true, { untilPaid: hasPaid }).data;
  const buy = useBuyPrepaidYear();
  const [error, setError] = useState<string | null>(null);

  if (!offer) return null;

  if (offer.open) {
    const date = new Date(offer.open.granted_through).toLocaleDateString(t.locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    return (
      <SettingsCard id="prepaid-year" title={t("settingsMore.prepaidYearOpenTitle", { date })}>
        <p className="text-sm text-muted-foreground">{t("settingsMore.prepaidYearExtras")}</p>
      </SettingsCard>
    );
  }

  if (hasPaid) {
    return (
      <SettingsCard id="prepaid-year" title={t("settingsMore.prepaidYearTitle")}>
        <p role="status" className="text-sm text-muted-foreground">
          {t("settingsMore.prepaidYearPaid")}
        </p>
      </SettingsCard>
    );
  }

  const { eligible, price_cents: priceCents, monthly_cents: monthlyCents, currency, months } = offer;
  if (!canBuy || !eligible || priceCents === null || monthlyCents === null) return null;
  const figures = prepaidYearFigures(priceCents, monthlyCents, months);
  if (figures.savingCents <= 0) return null;
  const money = (cents: number) => formatMoney(cents, currency, currency, t.locale);

  function pay() {
    setError(null);
    buy.mutate(undefined, {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (cause) =>
        setError(cause instanceof ApiError ? cause.message : t("settingsMore.didNotGoThrough")),
    });
  }

  return (
    <SettingsCard id="prepaid-year" title={t("settingsMore.prepaidYearTitle")}>
      <div className="space-y-3">
        <p className="text-sm">
          {t("settingsMore.prepaidYearOffer", {
            price: money(priceCents),
            monthly: money(figures.monthlyTotalCents),
            months,
            perDay: money(figures.perDayCents),
            saving: money(figures.savingCents),
          })}
        </p>
        <p className="text-sm text-muted-foreground">{t("settingsMore.prepaidYearExtras")}</p>
        <Button variant="outline" onClick={pay} disabled={buy.isPending}>
          {t("settingsMore.prepaidYearPayAction", { price: money(priceCents) })}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}
