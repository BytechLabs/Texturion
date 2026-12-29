"use client";

import { useId, useState } from "react";

import { usePriceAudience } from "@/components/marketing/pricing/plan-price";
import type { MarketingLocale } from "@/i18n/marketing/footer";

import { DEFAULT_ESTIMATE, estimateFields, MonthlyEstimate } from "./missed-text-calculator-static";
import type { Estimate } from "./missed-text-calculator-static";

export function MissedTextCalculator({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const [values, setValues] = useState<Estimate>(DEFAULT_ESTIMATE);
  const [empty, setEmpty] = useState<keyof Estimate | null>(null);
  const currency = usePriceAudience();
  const id = useId();

  return (
    <div>
      <div className="space-y-3">
        {estimateFields(values, currency, locale).map(({ key, label, max, display }) => {
          const value = values[key];
          const fieldId = `${id}-${key}`;
          const prefix = key === "job" && locale === "en";
          const suffix = key === "job" && locale === "fr-CA";
          function update(raw: string) {
            setEmpty(raw === "" ? key : null);
            const amount = Math.max(0, Math.min(max, Math.round(Number(raw))));
            setValues((previous) => ({ ...previous, [key]: amount }));
          }
          return (
            <div className="min-h-20 text-[color:var(--fr-ink)]" key={key}>
              <label htmlFor={fieldId} className="block text-base font-medium">
                {label}
              </label>
              <div className="mt-2 flex items-center gap-4">
                <input
                  id={fieldId}
                  type="range"
                  min={0}
                  max={max}
                  value={value}
                  aria-valuetext={display}
                  onChange={(event) => update(event.currentTarget.value)}
                  className="frn-focus h-11 min-w-0 flex-1 cursor-pointer accent-[color:var(--fr-olive)]"
                />
                <div className="flex h-11 w-28 items-center gap-1 rounded-lg border border-[color:var(--fr-ink-55)] bg-[color:var(--fr-card)] px-3 text-base tabular-nums focus-within:outline-2 focus-within:outline-offset-2">
                  {prefix && <span aria-hidden>$</span>}
                  <input
                    aria-label={label}
                    type="number"
                    min={0}
                    max={max}
                    inputMode="numeric"
                    value={empty === key ? "" : value}
                    onBlur={() => setEmpty(null)}
                    onChange={(event) => update(event.currentTarget.value)}
                    className="h-full min-w-0 flex-1 outline-none"
                  />
                  {suffix && <span aria-hidden>$</span>}
                  {key === "booked" && <span aria-hidden>%</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <MonthlyEstimate values={values} currency={currency} locale={locale} />
    </div>
  );
}
