import { LanguageSwitch } from "@/components/marketing/language-switch";
import Link from "next/link";

import { businessIdentityLine } from "@/lib/marketing/business";
import { footerCopy } from '@/i18n/marketing/footer';
import type { MarketingLocale } from '@/i18n/marketing/footer';
import { COMPANY, COMPARE, LEGAL, PRODUCT, WHO_ITS_FOR } from "./page-links";
import type { FooterLinkItem } from "./page-links";
import { twinOf } from "@/lib/marketing/translated-pages";

/**
 * FOOTER (COPY-DECK v2 §F, DESIGN-DIRECTION v4 §4): the separate band,
 * "night outside the window", one of the site's two sanctioned dark
 * surfaces. Quiet links covering every route, the brand line, the conditional
 * identity line, and the sign-off.
 * Server component, zero JS, shared by every marketing page.
 *
 * #362 phase 8: the band rides `--fr-inverse`, not `--fr-ink`. Ink is TEXT and
 * flips light in dark mode; this band is a surface and stays dark in both, so
 * sharing one token would have inverted the footer and left every white link on
 * near-white. The link colours come from `--fr-on-inverse*` for the same
 * reason — a literal white reads as a decision nobody has to re-check, and on
 * the dark band it is the wrong one.
 *
 * Law 1: no credits of any kind (no fonts, no framework, nothing about what
 * the site does or doesn't fake). Identity line renders ONLY when ops has
 * supplied the real legal entity and mailing address; until then, nothing
 * (never a placeholder sentence).
 */

/* Footer CSS, prefix "frf-". ONE inert style block, unlayered so the base
   declarations beat Tailwind utilities. On the separate band: links at the
   quiet step, hover to full; focus = 2px outline in the on-band ink (the olive
   accent vanishes against this surface in both modes). The only transition
   (link color) is reduced-motion gated. */
const CSS = `
.frf-root {
  background-color: var(--fr-inverse);
  color: var(--fr-on-inverse);
}
.frf-link {
  color: var(--fr-on-inverse-70);
}
.frf-link:hover {
  color: var(--fr-on-inverse);
}
.frf-link:focus-visible,
.frf-mark:focus-visible {
  outline: 2px solid var(--fr-on-inverse);
  outline-offset: 2px;
  border-radius: 2px;
}
@media (prefers-reduced-motion: no-preference) {
  .frf-link {
    transition: color 200ms ease-out;
  }
}
`;

function LinkList({
  links,
  locale,
}: {
  links: FooterLinkItem[];
  locale: MarketingLocale;
}) {
  return (
    <ul className="mt-4 space-y-2.5">
      {links.map((link) => {
        const twin = locale === "fr-CA" ? twinOf(link.href) : undefined;
        const href = twin?.locale === "fr-CA" ? twin.path : link.href;
        return (
          <li key={`${link.label}-${href}`}>
            <Link
              href={href}
              prefetch={link.prefetch}
              className="frf-link font-body-mkt text-sm"
            >
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ColumnHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="fr-eyebrow text-[color:var(--fr-on-inverse-55)]">
      {children}
    </h2>
  );
}

export function Footer({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = footerCopy(locale);
  const home = locale === "fr-CA" ? "/fr" : "/";
  const year = new Date().getFullYear();
  const identity = businessIdentityLine();

  return (
    <footer className="frf-root">
      <style>{CSS}</style>
      <div className="mx-auto w-full max-w-[72rem] px-6 py-16 md:px-8 md:py-20">
        <div className="grid gap-x-8 gap-y-12 lg:grid-cols-12">
          {/* Brand block: the wordmark rule (#206, brand/README.md) — Golos
              Text SemiBold (var mounted by the marketing layout), second o in
              lime (the dark-surface accent on this ink band) — + the deck
              brand line. */}
          <div className="lg:col-span-3">
            <Link
              href={home}
              aria-label={copy.homeAria}
              className="frf-mark text-2xl font-semibold tracking-tight text-[color:var(--fr-on-inverse)] [font-family:var(--font-golos),system-ui,sans-serif]"
            >
              Lo<span className="text-[#B9CF57]">o</span>next
            </Link>
            <p className="font-body-mkt mt-3 max-w-xs text-sm leading-relaxed text-[color:var(--fr-on-inverse-70)]">
              {copy.brandLine}
            </p>
          </div>

          <nav aria-label={copy.headingProduct} className="lg:col-span-3">
            <ColumnHeading>{copy.headingProduct}</ColumnHeading>
            <LinkList links={PRODUCT(copy)} locale={locale} />
          </nav>

          <div className="space-y-12 lg:col-span-2">
            <nav aria-label={copy.headingWhoItsFor}>
              <ColumnHeading>{copy.headingWhoItsFor}</ColumnHeading>
              <LinkList links={WHO_ITS_FOR(copy)} locale={locale} />
            </nav>

            <nav aria-label={copy.headingCompare}>
              <ColumnHeading>{copy.headingCompare}</ColumnHeading>
              <LinkList links={COMPARE(copy)} locale={locale} />
            </nav>
          </div>

          <nav aria-label={copy.headingCompany} className="lg:col-span-2">
            <ColumnHeading>{copy.headingCompany}</ColumnHeading>
            <LinkList links={COMPANY(copy)} locale={locale} />
          </nav>

          <nav aria-label={copy.headingLegal} className="lg:col-span-2">
            <ColumnHeading>{copy.headingLegal}</ColumnHeading>
            <LinkList links={LEGAL(copy)} locale={locale} />
          </nav>
        </div>

        {/* Sign-off (deck §F). Identity line only when ops supplies it;
            until then, nothing renders (Law 1: never a placeholder). */}
        <div className="font-body-mkt mt-14 space-y-3 text-sm leading-relaxed">
          {identity ? (
            <p className="text-[color:var(--fr-on-inverse-70)]">
              {identity}
            </p>
          ) : null}
          <p className="text-[color:var(--fr-on-inverse-70)]">
            {copy.monthToMonth}
          </p>
          {/* D138 Rule 6 — renders nothing on a page with no French twin. */}
          <LanguageSwitch />
          <p className="text-[color:var(--fr-on-inverse-55)]">
            {copy.rights.replace("{year}", String(year))}
          </p>
        </div>
      </div>
    </footer>
  );
}
