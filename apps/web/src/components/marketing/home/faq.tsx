import { currencyForCountry, formatMoney, US_REGISTRATION_FEE_CENTS } from "@loonext/shared";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { CountryOnly, CountryText } from "@/components/marketing/country";
import type { Country } from "@/components/marketing/country";
import { FairUseText } from "@/components/marketing/fair-use-text";
import { Question } from "@/components/marketing/fr/question";
import { MissedTextCalculatorStatic } from "@/components/marketing/interactive/missed-text-calculator-static";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill, homeCopy } from "@/i18n/marketing/home";
import { LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import styles from "./home.module.css";
import { LazyMissedTextCalculator } from "./lazy-islands";

export function faqsForCountry(country: Country, locale: MarketingLocale = "en") {
  const copy = homeCopy(locale);
  const registration = formatMoney(
    US_REGISTRATION_FEE_CENTS.usd,
    "usd",
    currencyForCountry(country),
    locale,
  );
  return [
    { q: copy.faqNumberQ, a: `${copy.faqNumberA} ${copy.faqNumberLandline}` },
    { q: copy.faqCallsQ, a: copy.faqCallsA },
    { q: copy.faqLouQ, a: copy.faqLouA },
    ...(country === "ca" ? [{ q: copy.faqUsQ, a: fill(copy.faqUsA, { registration }) }] : []),
    { q: copy.faqCountQ, a: copy.faqCountA },
    { q: copy.faqOverageQ, a: copy.faqOverageA },
    { q: copy.faqCancelQ, a: copy.faqCancelA },
  ];
}

export function Faq({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = homeCopy(locale);
  return (
    <section id="faq" className={styles.faq}>
      <div className={styles.answers}>
        <div>
          <h2>{copy.faqTitle}</h2>
          <Link href={localizedPath(LIVE_ROUTES.contact, locale)} className={styles.link}>
            {copy.contact}
            <ArrowUpRight size={20} strokeWidth={1.7} aria-hidden />
          </Link>
        </div>
        <div>
          {(["us", "ca"] as const).map((country) => (
            <CountryOnly country={country} key={country}>
              {faqsForCountry(country, locale).map(({ q, a }) => (
                <Question key={q} title={q}>
                  <FairUseText text={a} locale={locale} />
                </Question>
              ))}
            </CountryOnly>
          ))}
          <Question title={copy.mathTitle} id="math">
            <LazyMissedTextCalculator
              locale={locale}
              fallback={<MissedTextCalculatorStatic locale={locale} />}
            />
          </Question>
          <div id="rules">
            <CountryText
              us={
                <Link href={localizedPath(LIVE_ROUTES.featuresCompliance, locale)} className={styles.link}>
                  {copy.rulesLinkUs}
                  <ArrowUpRight size={20} strokeWidth={1.7} aria-hidden />
                </Link>
              }
              ca={
                <Link href={localizedPath(LIVE_ROUTES.canada, locale)} className={styles.link}>
                  {copy.rulesLinkCa}
                  <ArrowUpRight size={20} strokeWidth={1.7} aria-hidden />
                </Link>
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}
