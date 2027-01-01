import { ArrowUp } from "lucide-react";

import { LanguageSwitch } from "@/components/marketing/language-switch";
import { SiteLink } from "@/components/marketing/site-link";
import { footerCopy } from "@/i18n/marketing/footer";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { businessIdentityLine } from "@/lib/marketing/business";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { FooterGroup } from "./footer-group";
import { COMPANY, COMPARE, LEGAL, PRODUCT, WHO_ITS_FOR } from "./page-links";
import type { FooterLinkItem } from "./page-links";

import style from "./footer.module.css";
import { PhoneArt } from "./phone-art";

export function Footer({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = footerCopy(locale);
  const identity = businessIdentityLine();
  const group = (label: string, links: FooterLinkItem[]) => (
    <FooterGroup label={label}>
      <ul className="space-y-1 pb-5 md:mt-4 md:space-y-1.5 md:pb-0">
        {links.map((link) => (
          <li key={link.href}>
            <SiteLink
              className="frf-link inline-flex min-h-10 items-center text-[0.9375rem] md:min-h-6"
              href={localizedPath(link.href, locale)}
              prefetch={link.prefetch}
            >
              {link.label}
            </SiteLink>
          </li>
        ))}
      </ul>
    </FooterGroup>
  );

  return (
    <footer
      id="site-links"
      className={`frf-root bg-[color:var(--fr-inverse)] text-[color:var(--fr-on-inverse)] ${style.root}`}
    >
      <div className={style.content}>
        <div className="grid gap-x-8 md:grid-cols-4 md:gap-y-12 lg:grid-cols-[1.25fr_1.25fr_1fr_1fr_1.1fr]">
          <div className="mb-5 md:col-span-4 md:mb-0 lg:col-span-1">
            <p className={style.line}>{copy.brandLine}</p>
            <a href="#content" className={`frf-link ${style.up}`}>
              {copy.top}
              <ArrowUp size={21} strokeWidth={1.7} aria-hidden />
            </a>
            <div className="mt-5">
              <LanguageSwitch />
            </div>
          </div>
          {group(copy.headingProduct, PRODUCT(copy))}
          <div className="md:space-y-10">
            {group(copy.headingWhoItsFor, WHO_ITS_FOR(copy))}
            {group(copy.headingCompare, COMPARE(copy))}
          </div>
          {group(copy.headingCompany, COMPANY(copy))}
          {group(copy.headingLegal, LEGAL(copy))}
        </div>
        <SiteLink
          href={localizedPath("/", locale)}
          className={`frf-mark ${style.signature}`}
          aria-label={copy.homeAria}
        >
          <span aria-hidden="true">
            L
            <span className={style.ring}>
              o<PhoneArt name="cord-ivory" />
            </span>
            <span className={style.ring}>
              o<PhoneArt name="cord-lime" />
            </span>
            next
          </span>
        </SiteLink>
        <div className={style.credits}>
          <p>{copy.rights.replace("{year}", String(new Date().getFullYear()))}</p>
          {identity && <p>{identity}</p>}
          <p>{copy.monthToMonth}</p>
        </div>
      </div>
    </footer>
  );
}
