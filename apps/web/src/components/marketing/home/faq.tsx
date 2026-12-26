import { fill, homeCopy, homeEn } from '@/i18n/marketing/home';
import type { HomeCopy } from '@/i18n/marketing/home';
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { currencyForCountry, formatMoney, US_REGISTRATION_FEE_CENTS } from '@loonext/shared';
import type { BillingCurrency } from '@loonext/shared';

import { CountryOnly } from '@/components/marketing/country';
import type { Country } from '@/components/marketing/country';
import { FairUseText } from "@/components/marketing/fair-use-text";
import { FrSection } from "@/components/marketing/fr";

/**
 * S11 · FAIR QUESTIONS (COPY-DECK v2), country-aware (owner ruling v1,
 * 2026-07-08). Conversion job: handle the remaining objections on this page so
 * nobody leaves to "think about it."
 *
 * Only what the page above hasn't answered: price, photos, the app and the US wait
 * are told where they come up. A Canadian also reads about turning on US texting
 * later, where the US fee and wait do apply.
 *
 * Native <details>/<summary> disclosures (§7: the FAQ works with zero JS),
 * drawn as white cards on the Frost band, separated by space and radius, no
 * hairline rules anywhere (Law 10). Numbers inside FAQ prose stay in the
 * body face (the §3 prose exception). No em-dashes.
 */

interface HomeFaq {
  q: string;
  a: string;
  /** When set, this entry renders only for the matching country. */
  only?: Country;
}

/** The question list for one currency; `faqsForCountry` picks which. */
function homeFaqs(
  audience: BillingCurrency,
  locale: MarketingLocale,
  copy: HomeCopy,
): readonly HomeFaq[] {
  const registration = formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", audience, locale);
  return [
    { q: copy.faqNumberQ, a: `${copy.faqNumberA} ${copy.faqNumberLandline}` },
    { q: copy.faqCallsQ, a: copy.faqCallsA },
    { q: copy.faqCountQ, a: copy.faqCountA },
    { q: copy.faqUsQ, a: fill(copy.faqUsA, { registration }), only: "ca" },
    { q: copy.faqOverageQ, a: copy.faqOverageA },
    { q: copy.faqCancelQ, a: copy.faqCancelA },
  ];
}

export const HOME_FAQS: readonly HomeFaq[] = homeFaqs("usd", "en", homeEn);

export function faqsForCountry(
  country: Country,
  locale: MarketingLocale = "en",
): { q: string; a: string }[] {
  return homeFaqs(currencyForCountry(country), locale, homeCopy(locale))
    .filter((f) => !f.only || f.only === country)
    .map(({ q, a }) => ({ q, a }));
}

/* Section CSS, prefix "frq-". One inert style block (repo pattern),
   unlayered on purpose so these base declarations beat Tailwind utilities.
   The only transitions (glyph turn + color) are gated behind
   prefers-reduced-motion: no-preference; without it, states swap instantly.
   No hairlines (Law 10): the rows are white cards on the Frost wash. */
const CSS = `
.frq-item summary {
  position: relative;
  list-style: none;
  cursor: pointer;
  padding: 1.125rem 3.25rem 1.125rem 1.375rem;
}
.frq-item summary::-webkit-details-marker {
  display: none;
}
/* CSS-only plus/minus: two bars; the vertical one lies down when open. */
.frq-item summary::before,
.frq-item summary::after {
  content: "";
  position: absolute;
  right: 1.375rem;
  top: calc(50% - 1px);
  width: 0.75rem;
  height: 2px;
  border-radius: 1px;
  background: var(--fr-ink-55);
}
.frq-item summary::after {
  transform: rotate(90deg);
}
.frq-item[open] > summary::after {
  transform: rotate(0deg);
}
.frq-item summary:hover::before,
.frq-item summary:hover::after,
.frq-item summary:focus-visible::before,
.frq-item summary:focus-visible::after {
  background: var(--fr-olive);
}
/* Light-ground focus: 2px cobalt outline, 2px offset (§7). */
.frq-item summary:focus-visible {
  outline: 2px solid var(--fr-olive);
  outline-offset: 2px;
  border-radius: 12px;
}
@media (prefers-reduced-motion: no-preference) {
  .frq-item summary::before,
  .frq-item summary::after {
    transition:
      transform 200ms ease-out,
      background-color 200ms ease-out;
  }
}
`;

function FaqList({
  items,
  locale,
}: {
  items: { q: string; a: string }[];
  locale: MarketingLocale;
}) {
  return (
    <>
      {items.map((item) => (
        <details key={item.q} className="frq-item fr-card rounded-xl">
          <summary className="font-body-mkt text-base font-semibold text-[color:var(--fr-ink)]">
            {item.q}
          </summary>
          <p className="font-body-mkt px-[1.375rem] pb-5 text-[0.9375rem] leading-[1.65] text-[color:var(--fr-ink-70)]">
            <FairUseText text={item.a} locale={locale} />
          </p>
        </details>
      ))}
    </>
  );
}

export function Faq({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = homeCopy(locale);
  return (
    <FrSection ground="frost" id="faq">
      <style>{CSS}</style>
      <h2 className="fr-h2 max-w-2xl">{copy.faqTitle}</h2>

      {/* The two lists never coexist: SSR renders the US set (the default), and
          a returning Canadian swaps to the Canada set after hydration. */}
      <div className="mx-auto mt-12 max-w-3xl space-y-3">
        <CountryOnly country="us">
          <FaqList items={faqsForCountry("us", locale)} locale={locale} />
        </CountryOnly>
        <CountryOnly country="ca">
          <FaqList items={faqsForCountry("ca", locale)} locale={locale} />
        </CountryOnly>
      </div>
    </FrSection>
  );
}
