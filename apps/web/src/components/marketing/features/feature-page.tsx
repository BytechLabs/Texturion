/** The questions and the closing band that the comparison pages and the blog share. */

import type { ReactNode } from "react";

import { CtaButton, FrSection } from "@/components/marketing/fr";
import { SIGNUP_HREF } from "@/components/marketing/nav-links";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { navCopy } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";

export function FeatureFaq({
  id,
  heading,
  faqs,
}: {
  id?: string;
  heading: ReactNode;
  faqs: { q: string; a: ReactNode }[];
}) {
  return (
    <FrSection id={id}>
      <div className="mx-auto max-w-3xl">
        <h2 className="fr-h2 text-[color:var(--fr-ink)]">{heading}</h2>
        <div className="mt-10 space-y-3">
          {faqs.map((item) => (
            <details
              key={item.q}
              className="group rounded-xl bg-[color:var(--fr-frost)] px-5"
            >
              <summary className="font-body-mkt flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-[16px] font-semibold text-[color:var(--fr-ink)] [&::-webkit-details-marker]:hidden">
                {item.q}
                <span
                  className="shrink-0 text-[color:var(--fr-ink-55)] transition-transform duration-200 ease-out group-open:rotate-45"
                  aria-hidden
                >
                  +
                </span>
              </summary>
              <div className="font-body-mkt pb-5 pr-8 text-[15px] leading-relaxed text-[color:var(--fr-ink-70)]">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      </div>
    </FrSection>
  );
}

export function FeatureCta({
  heading,
  sub,
  locale = "en",
}: {
  heading: ReactNode;
  sub: ReactNode;
  locale?: MarketingLocale;
}) {
  return (
    <FrSection ground="frost">
      <div className="mx-auto max-w-3xl text-center">
        <h2 className="fr-h2 text-[color:var(--fr-ink)]">{heading}</h2>
        <p className="fr-body mx-auto mt-5 max-w-xl text-[color:var(--fr-ink-70)]">
          {sub}
        </p>
        <div className="mt-8 flex justify-center">
          <CtaButton href={appLink(SIGNUP_HREF, locale)} size="lg">
            {navCopy(locale).ctaPrimary}
          </CtaButton>
        </div>
      </div>
    </FrSection>
  );
}
