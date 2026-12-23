"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { clientEnv } from "@/public-env";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { consentCopy } from "@/i18n/marketing/consent";

import { CONSENT_CHANGE_EVENT, readStoredConsent, saveConsentChoice } from './consent';
import type { ConsentChoice } from './consent';

/**
 * The cookie consent banner (#124), mounted by the (marketing) layout and
 * gated on NEXT_PUBLIC_GTM_ID exactly like the GTM loader: no tag manager, no
 * banner — dev, CI, and previews stay banner-free, and the no-JS render never
 * shows it (with JS off the tag manager never loads, so there is nothing to
 * consent to).
 *
 * Shown only while no choice is stored. Both answers carry equal weight (one
 * tap each, same size); "No thanks" stores denied and the Consent Mode v2
 * default stays denied, so tags with consent checks set nothing. The banner
 * OVERLAYS (fixed, bottom) — it never inserts into the page flow, so it can
 * never shift layout (BLUEPRINT §11 CLS law). On a phone it stays short enough
 * to leave the hero's main button uncovered and tappable.
 *
 * SSR renders nothing (open starts false and effects only run client-side),
 * so hydration always matches and crawlers never see the banner. The
 * `initialOpen` prop exists so tests can render the open state with
 * renderToStaticMarkup; production never passes it.
 */

/* Banner CSS, prefix "frcc-". One inert style block, unlayered so the base
   declarations beat Tailwind utilities. White card on the card shadow (the
   site's only shadow); cobalt CTA + frost quiet button per §4 Buttons; the
   only transitions are reduced-motion gated. */
const CSS = `
.frcc-card {
  box-shadow: var(--fr-shadow-card);
}
.frcc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 2.75rem;
  padding: 0 0.75rem;
  border-radius: 999px;
  white-space: nowrap;
  font-size: 0.875rem;
  font-weight: 600;
}
.frcc-btn:focus-visible,
.frcc-link:focus-visible {
  outline: 2px solid var(--fr-olive);
  outline-offset: 2px;
}
.frcc-btn-yes {
  background-color: var(--fr-olive);
  color: var(--fr-on-olive);
}
.frcc-btn-yes:hover {
  background-color: var(--fr-olive-deep);
}
.frcc-btn-no {
  background-color: var(--fr-frost);
  color: var(--fr-ink);
}
.frcc-btn-no:hover {
  background-color: var(--fr-olive-wash);
}
.frcc-link {
  color: var(--fr-olive);
  text-decoration: underline;
  text-underline-offset: 2px;
  border-radius: 2px;
}
@media (min-width: 40rem) {
  .frcc-btn {
    padding: 0 1.25rem;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .frcc-btn {
    transition: background-color 200ms ease-out;
  }
}
`;

export function ConsentBanner({
  initialOpen,
  locale = "en",
}: {
  initialOpen?: boolean;
  locale?: MarketingLocale;
}) {
  // Env gate before any hooks: builds without GTM render nothing, ever.
  if (!clientEnv.NEXT_PUBLIC_GTM_ID) return null;
  return <ConsentBannerInner initialOpen={initialOpen} locale={locale} />;
}

function ConsentBannerInner({
  initialOpen = false,
  locale,
}: {
  initialOpen?: boolean;
  locale: MarketingLocale;
}) {
  const copy = consentCopy(locale);
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    // No stored choice → ask. A choice saved by ANY consent surface (this
    // banner, or the /legal/cookies preferences control in another part of
    // the page) closes the banner via the shared change event.
    if (readStoredConsent(document.cookie) === null) setOpen(true);
    const onChange = () => setOpen(false);
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
  }, []);

  const choose = useCallback((choice: ConsentChoice) => {
    saveConsentChoice(window, choice);
    setOpen(false);
  }, []);

  if (!open) return null;

  return (
    <div
      role="region"
      aria-label={copy.bannerAria}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-2 pb-2 sm:px-6 sm:pb-6"
    >
      <style>{CSS}</style>
      <div className="frcc-card pointer-events-auto mx-auto w-full max-w-4xl rounded-2xl bg-[color:var(--fr-card)] p-2.5 sm:p-5 md:flex md:items-center md:gap-6">
        <p className="font-body-mkt text-[13px] leading-snug text-[color:var(--fr-ink-70)] sm:text-sm sm:leading-relaxed md:flex-1">
          <strong className="font-semibold text-[color:var(--fr-ink)]">
            {copy.bannerTitle}
          </strong>{" "}
          {copy.bannerBody}{" "}
          <Link
            href={locale === "fr-CA" ? "/fr/temoins" : "/legal/cookies"}
            className="frcc-link"
          >
            {copy.policyLink}
          </Link>
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-4 md:mt-0 md:shrink-0">
          <button
            type="button"
            className="frcc-btn frcc-btn-yes"
            onClick={() => choose("granted")}
          >
            {copy.allow}
          </button>
          <button
            type="button"
            className="frcc-btn frcc-btn-no"
            onClick={() => choose("denied")}
          >
            {copy.deny}
          </button>
        </div>
      </div>
    </div>
  );
}
