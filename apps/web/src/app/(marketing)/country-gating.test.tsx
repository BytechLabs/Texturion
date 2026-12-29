/**
 * Country-gating regression guard for the shared marketing surfaces that were
 * missed in the first country split (owner ruling v1: a US visitor sees only
 * the US story, a Canadian only the CA story, and nothing pairs the two).
 *
 * Each page is rendered under the site-wide provider pinned to a country, and
 * we assert the country-specific onboarding/pricing copy that used to render
 * unconditionally now appears in its own mode only: the US carrier wait / the
 * one-time registration fee for a US visitor, the same-day / no-registration
 * story for a Canadian, never both. Deliberately NOT asserted: the comparison
 * ledgers' one-time-registration-fee methodology notes (compare page-data.ts),
 * which are factual competitor-comparison data that legitimately state both.
 *
 * The feature, trade and country pages are checked in page/public-pages.test.tsx.
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CountryProvider } from "@/components/marketing/country";
// #242: /status is now an async server component (it reads the live incident
// line from KV), and this sweep renders synchronously. The country gating lives
// entirely in the content component, so that is what gets rendered here — the
// async shell only fetches the feed.
import { StatusContent } from "@/components/marketing/status-content";
import { pricingEn } from "@/i18n/marketing/pricing";
import { EMPTY_STATUS_FEED } from "@/lib/marketing/status-feed";
import CompareIndexPage from "@/app/(marketing)/compare/page";
import HeymarketPage from "@/app/(marketing)/compare/heymarket/page";
import QuoPage from "@/app/(marketing)/compare/quo/page";
import PricingPage from "@/app/(marketing)/pricing/page";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-golos-mock", className: "font-golos-mock" }),
}));



const us = (node: ReactNode) =>
  renderToStaticMarkup(
    <CountryProvider initialCountry="us">{node}</CountryProvider>,
  );
const ca = (node: ReactNode) =>
  renderToStaticMarkup(
    <CountryProvider initialCountry="ca">{node}</CountryProvider>,
  );

describe("sweep verify: each newly-gated surface is clean in both modes", () => {
  it("status", () => {
    const u = us(<StatusContent feed={EMPTY_STATUS_FEED} />);
    expect(u).toContain("carrier approval");
    expect(u).not.toContain("no registration to wait on");

    const c = ca(<StatusContent feed={EMPTY_STATUS_FEED} />);
    expect(c).toContain("no registration to wait on");
    expect(c).not.toContain("carrier approval");
    expect(c).not.toContain("3 to 7");
  });

  it("compare index", () => {
    const u = us(<CompareIndexPage />);
    expect(u).toContain(
      "texting US numbers turns on once the phone companies approve you",
    );
    expect(u).not.toContain(
      "Texting Canadian customers works the day you sign up, with no registration to wait on",
    );

    const c = ca(<CompareIndexPage />);
    expect(c).toContain(
      "Texting Canadian customers works the day you sign up, with no registration to wait on",
    );
    expect(c).not.toContain("texting US numbers turns on once the phone");
  });

  it("compare/heymarket", () => {
    const u = us(<HeymarketPage />);
    expect(u).toContain("US texting turns on in 3 to 7 business days");

    const c = ca(<HeymarketPage />);
    expect(c).toContain("Texting Canadian customers works the day you sign up");
    expect(c).not.toContain("US carrier registration applies at every provider");
    expect(c).not.toContain("US texting turns on in 3 to 7 business days");
  });

  it("compare/quo", () => {
    const u = us(<QuoPage />);
    expect(u).toContain("rather one flat bill than per-user math");

    const c = ca(<QuoPage />);
    expect(c).toContain(
      "Canadian texting works the day you sign up, with no registration wait",
    );
    expect(c).not.toContain("rather one flat bill than per-user math");
  });

  it("pricing", () => {
    const u = us(<PricingPage />);
    expect(u).toContain(pricingEn.builderFirstMonth);
    expect(u).toContain(pricingEn.builderRegLine);
    expect(u).not.toContain(pricingEn.ledgerNoRegisterTerm);

    const c = ca(<PricingPage />);
    expect(c).toContain(pricingEn.ledgerNoRegisterTerm);
    expect(c).not.toContain(pricingEn.builderFirstMonth);
    expect(c).not.toContain(pricingEn.builderRegLine);
  });
});
