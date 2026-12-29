"use client";

/**
 * The SITE-WIDE country context (owner ruling v1, 2026-07-08): one country for
 * the whole marketing app. A US visitor sees only the honest US story (10DLC,
 * the ~3 to 7 business day carrier wait, the one-time $29 fee); a Canadian
 * visitor sees only the Canada story (same-day texting, no registration, no
 * fee). Nothing pairs the two stories in the same copy.
 *
 * The header, home page and pricing controls share this provider.
 */

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import type { MarketingLocale } from "@/i18n/marketing/footer";

import { countryStorage, isCountry, readStoredCountry, writeStoredCountry } from "./country-storage";
import type { Country } from "./country-storage";

export { type Country } from './country-storage';

interface CountryContextValue {
  country: Country;
  locale: MarketingLocale;
  /** Set the country and persist the choice when storage is available. */
  setCountry: (country: Country) => void;
}

const CountryContext = createContext<CountryContextValue>({
  country: "us",
  locale: "en",
  setCountry: () => {},
});

export function CountryProvider({
  children,
  initialCountry = "us",
  locale = "en",
}: {
  children: ReactNode;
  initialCountry?: Country;
  locale?: MarketingLocale;
}) {
  const pathname = usePathname();
  const [chosenCountry, setChosenCountry] = useState<Country | null>(null);
  const pricing = pathname === "/pricing" || pathname === "/fr/tarifs";
  const [quoteCountry, setQuoteCountry] = useState<Country | null>(null);
  const country = (pricing ? quoteCountry : null) ?? chosenCountry ?? (pathname === "/canada" ? "ca" : initialCountry);

  // Opening someone else's quote should reproduce its registration fee
  // without changing the reader's saved country on other pages (D200).
  useEffect(() => {
    if (!pricing) return;
    function restoreQuote() {
      const market = new URLSearchParams(window.location.search).get("market");
      setQuoteCountry(isCountry(market) ? market : null);
    }
    restoreQuote();
    window.addEventListener("popstate", restoreQuote);
    return () => window.removeEventListener("popstate", restoreQuote);
  }, [pricing]);

  useEffect(() => {
    const stored = readStoredCountry(countryStorage());
    if (stored) setChosenCountry(stored);
  }, []);

  const setCountry = useCallback((next: Country) => {
    setChosenCountry(next);
    writeStoredCountry(countryStorage(), next);
    if (pricing) {
      setQuoteCountry(next);
      const url = new URL(window.location.href);
      url.searchParams.set("market", next);
      window.history.replaceState(null, "", url);
    }
  }, [pricing]);

  const value = useMemo(
    () => ({ country, locale, setCountry }),
    [country, locale, setCountry],
  );

  return (
    <CountryContext.Provider value={value}>{children}</CountryContext.Provider>
  );
}

/**
 * Read the current country, locale and setter. Returns the "us" default
 * outside a provider (it never throws), so any component that reads country
 * still renders standalone, e.g. in a unit test.
 */
export function useCountry(): CountryContextValue {
  return useContext(CountryContext);
}
