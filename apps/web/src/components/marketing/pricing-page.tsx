import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { LazySegmentCounter } from "@/app/(marketing)/pricing/lazy-segment-counter";
import { faqs, ledger, ledgerCa, planFairUseNote, plansFor } from "@/app/(marketing)/pricing/pricing-data";
import { SegmentCounterStatic } from "@/app/(marketing)/pricing/segment-counter-static";
import { CountryOnly } from "@/components/marketing/country";
import { CtaButton, FrSection, PanelFrame } from "@/components/marketing/fr";
import { Question } from "@/components/marketing/fr/question";
import { FirstWeekTimeline } from "@/components/marketing/home/first-week-timeline";
import { PlanRows } from "@/components/marketing/home/the-deal";
import { CountryToggle } from "@/components/marketing/pricing/country-toggle";
import { HonestyLedger } from "@/components/marketing/pricing/honesty-ledger";
import { PlanBuilder } from "@/components/marketing/pricing/plan-builder";
import { JsonLd } from "@/components/marketing/ui/json-ld";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { pricingCopy } from "@/i18n/marketing/pricing";
import { breadcrumbJsonLd, softwareApplicationJsonLd } from "@/lib/marketing/seo";
import { LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import styles from "./pricing/builder.module.css";

const link = "frn-focus font-semibold underline underline-offset-4 hover:decoration-2";

export function PricingPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = pricingCopy(locale);
  return (
    <>
      <JsonLd
        data={[
          softwareApplicationJsonLd(),
          breadcrumbJsonLd([
            { name: copy.breadcrumbHome, path: localizedPath("/", locale) },
            { name: copy.breadcrumbSelf, path: localizedPath(LIVE_ROUTES.pricing, locale) },
          ]),
        ]}
      />
      <section id="build" className={styles.stage}>
        <div className={styles.heading}>
          <h1>{copy.h1}</h1>
          <p>{copy.heroSub}</p>
          <CountryToggle className="noscript:hidden" locale={locale} />
        </div>
        <div className={styles.quote}>
          <h2 className="sr-only">{copy.buildTitle}</h2>
          <div className="noscript:hidden">
            <PlanBuilder plans={plansFor("usd", locale)} locale={locale} />
          </div>
          <noscript>
            <PlanRows locale={locale} />
          </noscript>
          <p className={styles.change}>{copy.builderChangePlans}</p>
          <p className={styles.footnote}>
            {planFairUseNote(locale)}{" "}
            <Link href={`${localizedPath(LIVE_ROUTES.fairUse, locale)}#allowances`} className={link}>
              {copy.fairUseLink}
            </Link>
          </p>
        </div>
        <div className={styles.enterprise}>
          <div>
            <h2 className="fr-h3">{copy.enterpriseTitle}</h2>
            <p className="mt-2 text-lg text-[color:var(--fr-ink-70)]">{copy.enterpriseBody}</p>
          </div>
          <Link
            href={localizedPath(LIVE_ROUTES.contact, locale)}
            className="frn-focus inline-flex min-h-11 items-center gap-3 text-lg font-semibold underline-offset-4 hover:underline"
          >
            {copy.enterpriseCta}
            <ArrowRight size={20} aria-hidden />
          </Link>
        </div>
      </section>

      <FrSection
        ground="frost"
        containerClassName="grid grid-cols-1 items-start gap-8 lg:grid-cols-[4fr_7fr] lg:gap-[7%]"
      >
        <div>
          <h2 className="fr-h2">{copy.ledgerTitle}</h2>
          <FirstWeekTimeline className="mt-8" locale={locale} />
        </div>
        <div>
          <CountryOnly country="us">
            <HonestyLedger entries={ledger(locale)} locale={locale} />
          </CountryOnly>
          <CountryOnly country="ca">
            <HonestyLedger entries={ledgerCa(locale)} locale={locale} />
          </CountryOnly>
        </div>
      </FrSection>

      <FrSection containerClassName="grid grid-cols-1 gap-8 md:grid-cols-[4fr_7fr] md:gap-[6%]">
        <div>
          <h2 className="fr-h2">{copy.faqTitle}</h2>
          <Link
            href={localizedPath(LIVE_ROUTES.compareIndex, locale)}
            className={`${link} mt-4 inline-flex min-h-11 items-center`}
          >
            {copy.compareLink}
          </Link>
        </div>
        <div className="min-w-0 border-t border-[color:var(--fr-rule)]">
          {faqs(locale).map((item) => (
            <Question key={item.q} title={item.q}>
              {item.a}
            </Question>
          ))}
          <Question title={copy.segmentTitle}>
            <p className="mb-5">{copy.segmentBody}</p>
            <PanelFrame ariaLabel={copy.segmentAria}>
              <LazySegmentCounter locale={locale} fallback={<SegmentCounterStatic locale={locale} />} />
            </PanelFrame>
          </Question>
          <Question title={copy.leaveTitle}>
            <p>
              {copy.leaveCancel} {copy.leavePaid}
            </p>
            <p className="mt-3">
              {copy.leaveNumber} {copy.leavePerson}
            </p>
            <p className="mt-4">
              <Link href={localizedPath(LIVE_ROUTES.terms, locale)} className={link}>
                {copy.termsLink}
              </Link>
            </p>
          </Question>
        </div>
      </FrSection>
      <FrSection
        ground="ink"
        className={styles.close}
        containerClassName="flex flex-wrap items-center justify-between gap-6"
      >
        <h2 className="fr-h2">{copy.ctaTitle}</h2>
        <CtaButton
          href="#build"
          size="lg"
          className="gap-3 focus-visible:outline-[color:var(--fr-on-inverse)]"
        >
          {copy.buildTitle}
          <ArrowRight size={22} aria-hidden />
        </CtaButton>
      </FrSection>
    </>
  );
}
