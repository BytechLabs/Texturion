import { PLAN_NUMBERS, PLAN_SEATS } from "@loonext/shared";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { CountryOnly, CountrySelector, CountryText } from "@/components/marketing/country";
import { FairUseText } from "@/components/marketing/fair-use-text";
import { signupHref } from "@/components/marketing/pricing/plan-math";
import { FirstMonthTotal, PlanPrice, RegistrationFee } from "@/components/marketing/pricing/plan-price";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill, homeCopy } from "@/i18n/marketing/home";
import type { PlanId } from "@/lib/api/types";
import { appLink, LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { PhoneArt } from "../phone-art";
import styles from "./home.module.css";

export function TheDeal({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = homeCopy(locale);
  return (
    <section id="deal" className={styles.deal}>
      <div className={styles.planHeading}>
        <div>
          <h2>{copy.dealTitle}</h2>
          <p>
            <FairUseText text={copy.dealSub} locale={locale} />
          </p>
        </div>
        <CountrySelector locale={locale} fullLabels className="noscript:hidden" />
      </div>
      <PlanRows locale={locale} showPricingLink />
    </section>
  );
}

/** The same plan choices remain real links when the interactive builder is unavailable. */
export function PlanRows({
  locale,
  showPricingLink = false,
}: {
  locale: MarketingLocale;
  showPricingLink?: boolean;
}) {
  const copy = homeCopy(locale);
  const choose = (plan: PlanId) => (
    <Link href={appLink(signupHref({ plan, addons: [] }), locale)} className={styles.choose}>
      {plan === "starter" ? copy.planStarterCta : copy.planProCta}
      <ArrowUpRight size={20} strokeWidth={1.7} aria-hidden />
    </Link>
  );
  return (
    <>
      <ul className={styles.plans}>
        {(["starter", "pro"] as const).map((plan) => (
          <li key={plan}>
            <div className={styles.key} aria-hidden="true">
              <PhoneArt name={plan === "starter" ? "key-star" : "key-hash"} />
            </div>
            <h3>{plan === "starter" ? "Starter" : "Pro"}</h3>
            <div className={styles.includes}>
              <p>{fill(copy.planSeats, { seats: String(PLAN_SEATS[plan]) })}</p>
              <p>
                {fill(PLAN_NUMBERS[plan] === 1 ? copy.planOneNumber : copy.planTwoNumbers, {
                  count: String(PLAN_NUMBERS[plan]),
                })}
              </p>
            </div>
            <div className={styles.cost}>
              <strong>
                <PlanPrice plan={plan} />
              </strong>
              <span>{copy.dealMonthly}</span>
              <CountryOnly country="us">
                <p>
                  {copy.dealFirstMonth} <FirstMonthTotal plan={plan} />
                </p>
              </CountryOnly>
            </div>
            {choose(plan)}
          </li>
        ))}
      </ul>
      <div className={styles.terms} id={showPricingLink ? "steps" : undefined}>
        <p>
          <CountryText
            us={
              <>
                {copy.feeStart} <RegistrationFee /> {copy.feeEnd} {copy.activationUs}
              </>
            }
            ca={copy.activationCa}
          />
        </p>
        {showPricingLink && (
          <Link href={localizedPath(LIVE_ROUTES.pricing, locale)} className={styles.link}>
            {copy.dealSeePricing}
            <ArrowUpRight size={20} strokeWidth={1.7} aria-hidden />
          </Link>
        )}
      </div>
    </>
  );
}
