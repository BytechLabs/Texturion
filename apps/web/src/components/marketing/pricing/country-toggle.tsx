"use client";

/**
 * The COUNTRY TOGGLE for the /pricing plan section: United States (default) or
 * Canada, one clean tap. It branches the country-specific facts through the
 * country context (see country-context.tsx): the registration-fee line, the
 * "first month" math, and the activation-timeline card.
 *
 * A real segmented radiogroup: arrow keys move the selection and the active
 * segment is a cobalt pill (marketing chrome, §2). The receipt and the
 * timeline say what the choice changes.
 */

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { navCopy } from "@/i18n/marketing/nav";
import { pricingCopy } from '@/i18n/marketing/pricing';
import type { KeyboardEvent } from 'react';

import { cn } from "@/lib/utils";

import { COUNTRY_OPTIONS, useCountry } from './country-context';

export function CountryToggle({
  className,
  locale = "en",
}: {
  className?: string;
  locale?: MarketingLocale;
}) {
  const copy = pricingCopy(locale);
  const nav = navCopy(locale);
  const { country, setCountry } = useCountry();

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      setCountry(country === "us" ? "ca" : "us");
    }
  }

  return (
    <div className={className}>
      <p className="fr-eyebrow text-[color:var(--fr-ink-55)]">
        {copy.toggleTitle}
      </p>
      <div
        role="radiogroup"
        aria-label={copy.toggleAria}
        className="mt-3 inline-flex rounded-full bg-[color:var(--fr-frost)] p-1"
      >
        {COUNTRY_OPTIONS.map((option) => {
          const selected = option.id === country;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setCountry(option.id)}
              onKeyDown={onKeyDown}
              className={cn(
                "rounded-full px-4 py-2 text-[0.875rem] font-semibold transition-colors duration-200 ease-out",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]",
                selected
                  ? "bg-[color:var(--fr-olive)] text-[color:var(--fr-on-olive)]"
                  : "text-[color:var(--fr-ink-70)] hover:text-[color:var(--fr-ink)]",
              )}
            >
              {option.id === "us" ? nav.countryUS : nav.countryCanada}
            </button>
          );
        })}
      </div>
    </div>
  );
}
