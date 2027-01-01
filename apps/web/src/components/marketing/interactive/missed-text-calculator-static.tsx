import { formatMoney } from "@loonext/shared/public-site";
import type { BillingCurrency } from "@loonext/shared";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { homeCopy } from "@/i18n/marketing/home";

export const DEFAULT_ESTIMATE = { missed: 5, booked: 25, job: 250 };
export type Estimate = typeof DEFAULT_ESTIMATE;

// These figures are the visitor's own amounts in the selected market's currency.
export function estimateFields(values: Estimate, currency: BillingCurrency, locale: MarketingLocale) {
  const copy = homeCopy(locale);
  const money = (amount: number) => formatMoney(amount * 100, currency, currency, locale);
  return [
    { key: "missed", label: copy.mathMissed, max: 50, display: String(values.missed) },
    {
      key: "booked",
      label: copy.mathBooked,
      max: 100,
      display: (values.booked / 100).toLocaleString(locale, { style: "percent" }),
    },
    { key: "job", label: copy.mathJobValue, max: 5000, display: money(values.job) },
  ] as const;
}

export function MonthlyEstimate({
  values,
  currency,
  locale,
}: {
  values: Estimate;
  currency: BillingCurrency;
  locale: MarketingLocale;
}) {
  const copy = homeCopy(locale);
  const weeks = 4.33;
  const monthly = Math.round(values.missed * (values.booked / 100) * values.job * weeks);
  const fields = estimateFields(values, currency, locale);
  return (
    <div className="mt-5 border-t border-[color:var(--fr-rule)] pt-5">
      <p className="text-base" aria-live="polite" aria-atomic="true">
        {copy.mathThatsAbout}
        <span className="mt-2 flex flex-wrap items-baseline gap-x-2 text-[color:var(--fr-ink)]">
          <strong className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
            {formatMoney(monthly * 100, currency, currency, locale)}
          </strong>
          {copy.mathPerMonth}
        </span>
        {copy.mathLost}
      </p>
      <p className="mt-3 text-sm tabular-nums">
        {fields.map((field) => field.display).join(" × ")} × {copy.mathWeeks}
      </p>
      <p className="mt-2 text-[0.9375rem] leading-relaxed">{copy.mathNote}</p>
    </div>
  );
}

export function MissedTextCalculatorStatic({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  return (
    <div>
      <dl className="space-y-3 text-base">
        {estimateFields(DEFAULT_ESTIMATE, "usd", locale).map((field) => (
          <div className="flex min-h-20 items-center justify-between gap-3" key={field.key}>
            <dt>{field.label}</dt>
            <dd className="font-semibold tabular-nums">{field.display}</dd>
          </div>
        ))}
      </dl>
      <MonthlyEstimate values={DEFAULT_ESTIMATE} currency="usd" locale={locale} />
    </div>
  );
}
