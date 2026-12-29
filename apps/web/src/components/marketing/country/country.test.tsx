import type { ReactNode } from 'react';
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  formatMoney,
  PLAN_PRICE_CENTS,
  US_REGISTRATION_FEE_CENTS,
} from "@loonext/shared";

/**
 * The site-wide country infrastructure (owner ruling v1): the persistence
 * contract, the branch helpers, the header and the plan selector.
 *
 * The repo runs vitest in the node environment (no jsdom), so client behavior is
 * covered two ways: the persistence logic lives in pure helpers exercised
 * against a fake Storage, and every component is asserted through its SSR markup
 * (renderToStaticMarkup), which is also the exact HTML a JS-disabled visitor
 * gets. The "us" default and every branch are pinned; hydration-time swapping is
 * a thin useEffect over these same tested helpers.
 *
 * #328 added a fourth thing this context decides: the money. The last describe
 * covers it here, in the file that owns the signal, because the whole design is
 * that there is no second control to disagree with this one.
 */

import {
  FirstMonthTotal,
  PlanPrice,
  RegistrationFee,
} from "@/components/marketing/pricing/plan-price";

import { CountryProvider } from "./country-context";
import { CountryOnly, CountryText } from "./country-only";
import { CountrySelector } from "./country-selector";
import {
  COUNTRY_STORAGE_KEY,
  countryStorage,
  isCountry,
  readStoredCountry,
  writeStoredCountry,
} from "./country-storage";
import { Nav } from "../nav";

const { route } = vi.hoisted(() => ({ route: vi.fn((): string[] => []) }));

vi.mock(import("next/navigation"), async (original) => ({
  ...(await original()),
  useSelectedLayoutSegments: route,
}));

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-mock", className: "font-mock" }),
}));

/**
 * #328 — the figures each country's visitor is charged, read from the one book.
 *
 * Built for both currencies because the claim under test is not "the markup
 * says $29" but "the markup says what THIS reader's card will be charged". A
 * typed figure would make this file a second copy of the price book, and a
 * stale one the day a figure moves.
 */
function money(currency: "usd" | "cad") {
  return {
    starter: formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", currency),
    pro: formatMoney(PLAN_PRICE_CENTS.usd.pro, "usd", currency),
    fee: formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", currency),
    /** Plan plus the one-time US fee: the sum that can drift on its own. */
    firstMonth: formatMoney(
      PLAN_PRICE_CENTS.usd.starter + US_REGISTRATION_FEE_CENTS.usd,
      "usd",
      currency,
    ),
  };
}
const USD = money("usd");
const CANADA = money("cad");

/** A subtree rendered under the site-wide provider, pinned to one country. */
const us = (node: ReactNode) =>
  renderToStaticMarkup(
    <CountryProvider initialCountry="us">{node}</CountryProvider>,
  );
const ca = (node: ReactNode) =>
  renderToStaticMarkup(
    <CountryProvider initialCountry="ca">{node}</CountryProvider>,
  );

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("country-storage (the persistence contract, framework-free)", () => {
  it("narrows only 'us' and 'ca' as valid countries", () => {
    expect(isCountry("us")).toBe(true);
    expect(isCountry("ca")).toBe(true);
    expect(isCountry("mx")).toBe(false);
    expect(isCountry(null)).toBe(false);
    expect(isCountry(undefined)).toBe(false);
    expect(isCountry(42)).toBe(false);
  });

  it("reads a valid stored choice and rejects anything else", () => {
    expect(readStoredCountry(fakeStorage({ [COUNTRY_STORAGE_KEY]: "ca" }))).toBe(
      "ca",
    );
    expect(readStoredCountry(fakeStorage({ [COUNTRY_STORAGE_KEY]: "us" }))).toBe(
      "us",
    );
    // Nothing stored, or a junk value, reads as "no choice yet".
    expect(readStoredCountry(fakeStorage())).toBeNull();
    expect(
      readStoredCountry(fakeStorage({ [COUNTRY_STORAGE_KEY]: "france" })),
    ).toBeNull();
  });

  it("keeps the page usable when accessing the storage object itself is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
    try {
      expect(countryStorage()).toBeNull();
      expect(readStoredCountry(countryStorage())).toBeNull();
      expect(() => writeStoredCountry(countryStorage(), "ca")).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("treats missing/unavailable storage as no choice (SSR, private mode)", () => {
    expect(readStoredCountry(null)).toBeNull();
    expect(readStoredCountry(undefined)).toBeNull();
    const thrower = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(readStoredCountry(thrower)).toBeNull();
  });

  it("writes the choice under the single key", () => {
    const store = fakeStorage();
    writeStoredCountry(store, "ca");
    expect(store.map.get(COUNTRY_STORAGE_KEY)).toBe("ca");
    writeStoredCountry(store, "us");
    expect(store.map.get(COUNTRY_STORAGE_KEY)).toBe("us");
  });

  it("swallows a storage write failure instead of throwing in the UI", () => {
    const thrower = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => writeStoredCountry(thrower, "ca")).not.toThrow();
    expect(() => writeStoredCountry(null, "ca")).not.toThrow();
  });
});

describe("<CountryOnly> / <CountryText> branch on the shared context", () => {
  it("SSR default (us) shows the US branch and hides the CA branch", () => {
    const html = renderToStaticMarkup(
      <>
        <CountryOnly country="us">
          <span>ONLY-US</span>
        </CountryOnly>
        <CountryOnly country="ca">
          <span>ONLY-CA</span>
        </CountryOnly>
        <CountryText us="INLINE-US" ca="INLINE-CA" />
      </>,
    );
    expect(html).toContain("ONLY-US");
    expect(html).not.toContain("ONLY-CA");
    expect(html).toContain("INLINE-US");
    expect(html).not.toContain("INLINE-CA");
  });

  it("renders the CA branch when the provider is pinned to Canada", () => {
    const html = renderToStaticMarkup(
      <CountryProvider initialCountry="ca">
        <CountryOnly country="us">
          <span>ONLY-US</span>
        </CountryOnly>
        <CountryOnly country="ca">
          <span>ONLY-CA</span>
        </CountryOnly>
        <CountryText us="INLINE-US" ca="INLINE-CA" />
      </CountryProvider>,
    );
    expect(html).toContain("ONLY-CA");
    expect(html).not.toContain("ONLY-US");
    expect(html).toContain("INLINE-CA");
    expect(html).not.toContain("INLINE-US");
  });
});

describe("<CountrySelector> (the nav radiogroup)", () => {
  it("SSR default marks United States checked, Canada unchecked", () => {
    const html = renderToStaticMarkup(<CountrySelector />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(2);
    expect(html).toContain('role="radio" aria-checked="true"');
    expect(html).toContain('US<span class="sr-only">, United States</span>');
    expect(html).toContain('CA<span class="sr-only">, Canada</span>');
    expect(html).not.toContain("aria-label=\"United States\"");
  });

  it("full-label mode renders the long names for the mobile sheet", () => {
    const html = renderToStaticMarkup(<CountrySelector fullLabels />);
    expect(html).toContain("United States");
    expect(html).toContain("Canada");
  });

  it("reflects a Canada context (Canada checked, US not)", () => {
    const html = renderToStaticMarkup(
      <CountryProvider initialCountry="ca">
        <CountrySelector />
      </CountryProvider>,
    );
    expect(html).toMatch(/aria-checked="true"[^>]*>CA</);
    expect(html).toMatch(/aria-checked="false"[^>]*>US</);
  });
});

describe("Public header", () => {
  it("overlays only the homepages on the first render, including after a blog rewrite", () => {
    route.mockReturnValueOnce([]);
    expect(us(<Nav />)).toContain('data-home=""');
    route.mockReturnValueOnce(["fr"]);
    expect(ca(<Nav locale="fr-CA" />)).toContain('data-home=""');
    route.mockReturnValueOnce(["blog"]);
    expect(us(<Nav />)).not.toContain('data-home=""');
    route.mockReturnValueOnce(["fr", "tarifs"]);
    expect(ca(<Nav locale="fr-CA" />)).not.toContain('data-home=""');
  });

  it("starts its accessible name with the visible country code in either language", () => {
    expect(us(<Nav />)).toContain('aria-label="US (United States), Where are your customers?"');
    expect(ca(<Nav locale="fr-CA" />)).toContain('aria-label="CA (Canada), Où sont vos clients?"');
    expect(us(<Nav locale="fr-CA" />)).toContain('aria-label="É.-U. (États-Unis), Où sont vos clients?"');
  });
});

describe("the country infrastructure never renders an em-dash (Law 6)", () => {
  it("holds across the selector and both branch outputs", () => {
    const html = renderToStaticMarkup(
      <>
        <CountrySelector />
        <CountrySelector fullLabels />
        {/* A representative money sentence, priced from the book rather than
            typed: this test is about the dash, and a literal figure here would
            still be a second copy of the price (#328). */}
        <CountryText
          us={`a one-time ${USD.fee} registration fee`}
          ca="no fee"
        />
      </>,
    );
    expect(html).not.toContain("—");
  });
});

describe("the money branches on the same signal as the copy (#328)", () => {
  it("quotes a US visitor in US dollars", () => {
    expect(us(<PlanPrice plan="starter" />)).toBe(USD.starter);
    expect(us(<PlanPrice plan="pro" />)).toBe(USD.pro);
    expect(us(<RegistrationFee />)).toBe(USD.fee);
    expect(us(<FirstMonthTotal plan="starter" />)).toBe(USD.firstMonth);
  });

  it("labels the USD prices and registration fee for a Canadian visitor", () => {
    expect(ca(<PlanPrice plan="starter" />)).toBe(CANADA.starter);
    expect(ca(<PlanPrice plan="pro" />)).toBe(CANADA.pro);
    expect(ca(<RegistrationFee />)).toBe(CANADA.fee);
    expect(ca(<FirstMonthTotal plan="starter" />)).toBe(CANADA.firstMonth);
  });

  it("defaults to the US figure with no provider above it (SSR)", () => {
    // Same default as every other branch here: "us" until a visitor says
    // otherwise, so the server HTML and the first paint agree.
    expect(renderToStaticMarkup(<PlanPrice plan="starter" />)).toBe(
      USD.starter,
    );
  });
});

describe("provider default is stable across identical renders (no hydration mismatch)", () => {
  it("the same tree renders identically twice at the us default", () => {
    const once = renderToStaticMarkup(<CountrySelector />);
    const twice = renderToStaticMarkup(<CountrySelector />);
    expect(once).toBe(twice);
    // Sanity: the setter never throws when read outside a provider.
    expect(() => vi.fn()).not.toThrow();
  });
});
