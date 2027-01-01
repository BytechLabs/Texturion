"use client";

import { useCallback, useEffect, useState } from "react";

import { SiteLink } from "@/components/marketing/site-link";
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
 * tap each, same size); "Decline" stores denied and the Consent Mode v2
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

/* This stylesheet mounts only while a choice is outstanding. Keep both
   answers equally prominent and leave the last links reachable. */
const CSS = `
html { scroll-padding-bottom: 5rem; }
.frcc-bar ~ footer { padding-bottom: 5rem; }
.frcc-bar ~ main { --consent-lift: 3rem; }
@media (max-aspect-ratio: 1/1) {
  .frcc-bar ~ main { --consent-scale: .92; }
}
@media (max-aspect-ratio: 1/1) and (min-aspect-ratio: 4/5) {
  .frcc-bar ~ main { --consent-scale: .83; }
}
.frcc-bar {
  container: consent / inline-size;
  z-index: 35;
  background: var(--fr-frost);
  color: var(--fr-ink);
  border-top: 1px solid color-mix(in srgb, currentColor 19%, transparent);
  padding-bottom: env(safe-area-inset-bottom);
  max-height: 70svh;
  overflow-y: auto;
}
.frcc-card {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: .5rem var(--site-gutter);
  gap: 1.9rem;
  line-height: 1.2;
  letter-spacing: -.014em;
}
.frcc-card a {
  margin-left: .25rem;
  text-decoration: underline;
  text-underline-offset: .16em;
}
.frcc-card div {
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex-shrink: 0;
  gap: .5rem;
}
.frcc-card button {
  min-height: 2.75rem;
  padding: .25rem 1rem;
  border: 1px solid color-mix(in srgb, currentColor 48%, transparent);
  border-radius: 999px;
  font-weight: 560;
  font-size: .9375rem;
  cursor: pointer;
}
.frcc-card button:is(:hover,:focus-visible) {
  color: var(--fr-on-olive);
  background-color: var(--fr-olive);
}
.frcc-card :focus-visible {
  outline: 2px solid var(--fr-ink);
  outline-offset: 2px;
}
@container consent (width < 46rem) {
  .frcc-card { gap: .65rem; padding: .45rem max(.8rem, 3.1vw); font-size: .91rem; }
  .frcc-card div { gap: .34rem; }
  .frcc-card button { padding-inline: .74rem; font-size: inherit; }
  .frcc-card a { margin-left: 0; }
}
@container consent (width < 22.5rem) {
  .frcc-card { font-size: .84rem; }
  .frcc-card button { padding-inline: .43rem; }
}
@container consent (width < 20rem) {
  .frcc-card { flex-direction: column; align-items: stretch; }
  .frcc-card button { overflow-wrap: anywhere; }
}
@media (aspect-ratio > 1/1) and (max-height: 34rem) {
  .frcc-card { padding-block: .125rem; }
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
      className="frcc-bar fixed inset-x-0 bottom-0"
    >
      <style>{CSS}</style>
      <div className="frcc-card">
        <p>
          {copy.bannerQuestion}{" "}
          <SiteLink
            href={locale === "fr-CA" ? "/fr/temoins" : "/legal/cookies"}
            aria-label={copy.policyLink}
          >
            {copy.details}
          </SiteLink>
        </p>
        <div>
          <button type="button" onClick={() => choose("granted")}>
            {copy.accept}
          </button>
          <button type="button" onClick={() => choose("denied")}>
            {copy.decline}
          </button>
        </div>
      </div>
    </div>
  );
}
