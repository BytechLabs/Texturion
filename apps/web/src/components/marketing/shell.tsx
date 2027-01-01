import { ConsentBanner } from "@/components/marketing/consent";
import { CountryProvider } from "@/components/marketing/country";
import { Footer } from "@/components/marketing/footer";
import { SiteLinks } from "@/components/marketing/site-link";
import { GoogleTagManager } from "@/components/marketing/google-tag-manager";
import { Nav } from "@/components/marketing/nav";
import { JsonLd } from "@/components/marketing/ui/json-ld";
import { RevealActivator } from "@/components/marketing/ui/reveal-activator";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { body, demo, display, line, mono } from "@/lib/marketing/fonts";
import { organizationJsonLd } from "@/lib/marketing/seo";

// Each public route group serves a root document in its own language.
// The common frame and the content it wraps use that same locale.
export function MarketingShell({
  locale = "en",
  children,
}: Readonly<{ locale?: MarketingLocale; children: React.ReactNode }>) {
  return (
    // Mounts --font-display / --font-body / --font-mono on the marketing
    // subtree only (the two-surfaces rule); the app keeps its own faces.
    // The wordmark (#206) and phones use a small subset of Golos.
    // Only visible app examples need the full character set.
    <div
      lang={locale}
      className={`mkt-scope ${display.variable} ${body.variable} ${mono.variable} ${line.variable} ${demo.variable} font-body-mkt flex min-h-svh flex-col`}
    >
      {/* No-JS fail-safe: reveal every scroll-reveal element when JS is off, so
          content is never permanently hidden without the RevealActivator. */}
      <noscript>
        <style>{`[data-reveal]{opacity:1 !important;transform:none !important;}`}</style>
      </noscript>
      {/* #124: Google Tag Manager — marketing pages only, gated on
          NEXT_PUBLIC_GTM_ID (off in dev/CI). Never mounted by the app groups.
          The ConsentBanner shares the same gate: it asks (once) whether GTM
          tags may set cookies, and the loader's Consent Mode v2 default stays
          denied until the visitor says yes. Overlay, never inserts (CLS 0). */}
      <GoogleTagManager />
      <SiteLinks>
        <ConsentBanner locale={locale} />
        <JsonLd data={organizationJsonLd()} />
        {/* One shared IntersectionObserver drives every [data-reveal] (§4). */}
        <RevealActivator />
        {/* One site-wide country (owner ruling v1): the header and home
            country controls, the branch helpers, and the /pricing toggle
            all read this single provider, so every surface moves the same state.
            A saved choice also applies across routes. */}
        <CountryProvider initialCountry={locale === "fr-CA" ? "ca" : "us"} locale={locale}>
          <Nav locale={locale} />
          {/* id="content" is the nav skip link's target; keep it in sync with
              nav.tsx's .frn-skip href. tabIndex={-1} makes it a programmatic
              focus target so activating the skip link actually moves focus (and
              the AT reading cursor) into the content across browsers. */}
          <main id="content" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          <Footer locale={locale} />
        </CountryProvider>
      </SiteLinks>
    </div>
  );
}
