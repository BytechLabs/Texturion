import type { ReactNode } from 'react';
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  formatMoney,
  MERGE_FIELD_TOKENS,
  PLAN_PRICE_CENTS,
  US_REGISTRATION_FEE_CENTS,
} from "@loonext/shared";

import CleanersPage from "@/app/(marketing)/for/cleaners/page";
import ContractorsPage from "@/app/(marketing)/for/contractors/page";
import HvacPage from "@/app/(marketing)/for/hvac/page";
import LandscapersPage from "@/app/(marketing)/for/landscapers/page";
import PlumbersPage from "@/app/(marketing)/for/plumbers/page";
import SalonsPage from "@/app/(marketing)/for/salons/page";
import { CountryProvider } from "@/components/marketing/country";
import {
  PRIMARY_CTA_LABEL,
  SECONDARY_CTA_LABEL,
  SIGNUP_HREF,
} from "@/components/marketing/nav-links";

import {
  CLEANERS_SCRIPT, cleanersScript, CONTRACTORS_SCRIPT, contractorsScript, HVAC_SCRIPT, hvacScript,
  LANDSCAPERS_SCRIPT, landscapersScript, PLUMBERS_SCRIPT, plumbersScript, SALONS_SCRIPT, salonsScript,
} from './scripts';
import type { TradeScript } from './scripts';
import { SavedRepliesPicker } from "./saved-replies-picker";
import { THREAD_CAPTION } from "./trade-page";
import { TradeThread } from "./trade-thread";

/**
 * v4 "FIRST RESPONSE" trade-page guards (DESIGN-DIRECTION v4 §6 TRADE,
 * COPY-DECK v2 §/for/*, V4 coverage map): the six pages share a skeleton and
 * zero sentences; every page stages its own worst minute; the demos obey
 * Laws 1, 2, 6, and 11; and the billing facts render on every page.
 */

/**
 * #328 — the figures a trade page must quote, per currency, from the one book.
 *
 * Six pages carried "$29" as a literal, including one sentence that promised a
 * Canadian reader same-day Canadian texting and then quoted a US price. Typing
 * the figures here would rebuild that problem inside the test: the assertions
 * would keep passing after a price moved, and a Canadian branch could go on
 * showing the US number with nothing to notice.
 */
function money(currency: "usd" | "cad") {
  return {
    starter: formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", currency),
    pro: formatMoney(PLAN_PRICE_CENTS.usd.pro, "usd", currency),
    fee: formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", currency),
    /** Plan plus the one-time US fee: the only figure here that is a sum. */
    firstMonth: formatMoney(
      PLAN_PRICE_CENTS.usd.starter + US_REGISTRATION_FEE_CENTS.usd,
      "usd",
      currency,
    ),
  };
}
const USD = money("usd");
const CANADA = money("cad");

/** React's static-markup escaping, so deck strings compare verbatim. */
function esc(s: string): string {
  return s
    .replaceAll('&', "&amp;")
    .replaceAll('<', "&lt;")
    .replaceAll('>', "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll('\'', "&#x27;");
}

interface TradePageCase {
  name: string;
  /** The page element, kept so a test can re-render it under another country. */
  node: ReactNode;
  /** Coverage-map dateline, verbatim. */
  dateline: string;
  /** COPY-DECK v2 H1, verbatim. */
  h1: string;
  script: TradeScript;
}

interface PageUnderTest extends TradePageCase {
  /** The SSR markup: no provider, so the site-wide "us" default. */
  html: string;
}

const CASES: TradePageCase[] = [
  {
    name: "plumbers",
    node: <PlumbersPage />,
    dateline: "9:04 PM · BASEMENT DRAIN",
    h1: "One inbox for the whole plumbing crew.",
    script: PLUMBERS_SCRIPT,
  },
  {
    name: "hvac",
    node: <HvacPage />,
    dateline: "6:48 AM · NO HEAT",
    h1: "One inbox for the whole HVAC crew.",
    script: HVAC_SCRIPT,
  },
  {
    name: "landscapers",
    node: <LandscapersPage />,
    dateline: "7:15 AM · GATE LOCKED",
    h1: "One inbox for the whole landscaping crew.",
    script: LANDSCAPERS_SCRIPT,
  },
  {
    name: "cleaners",
    node: <CleanersPage />,
    dateline: "5:56 PM · KEY UNDER MAT?",
    h1: "One inbox for the whole cleaning crew.",
    script: CLEANERS_SCRIPT,
  },
  {
    name: "salons",
    node: <SalonsPage />,
    dateline: "11:20 AM · RUNNING LATE",
    h1: "A front desk, even if you don't have one.",
    script: SALONS_SCRIPT,
  },
  {
    name: "contractors",
    node: <ContractorsPage />,
    dateline: "8:02 AM · CHANGE ORDER",
    h1: "One inbox for the whole contracting crew.",
    script: CONTRACTORS_SCRIPT,
  },
];

const PAGES: PageUnderTest[] = CASES.map((page) => ({
  ...page,
  html: renderToStaticMarkup(page.node),
}));

describe("coverage map + deck copy (each trade's own worst minute)", () => {
  it.each(PAGES)("$name opens with its dateline and deck H1", (page) => {
    expect(page.html).toContain(esc(page.dateline));
    expect(page.html).toContain(esc(page.h1));
  });

  it("datelines and H1s are unique across the six pages (not templated)", () => {
    expect(new Set(PAGES.map((p) => p.dateline)).size).toBe(6);
    expect(new Set(PAGES.map((p) => p.h1)).size).toBe(6);
  });

  it("each page's scripted thread stages the dateline's exact minute", () => {
    for (const page of PAGES) {
      const [minute] = page.dateline.split(" · "); // e.g. "9:04 PM"
      const times = page.script.beats.flatMap((b) =>
        "time" in b ? [b.time] : [],
      );
      expect(times, `${page.name}: script misses ${minute}`).toContain(minute);
    }
  });

  it.each([
    [cleanersScript, "17 h 56"],
    [contractorsScript, "8 h 02"],
    [hvacScript, "6 h 48"],
    [landscapersScript, "7 h 15"],
    [plumbersScript, "21 h 04"],
    [salonsScript, "11 h 20"],
  ])("renders Canadian French clocks in the trade example", (script, time) => {
    const thread = renderToStaticMarkup(<TradeThread script={script("fr-CA")} locale="fr-CA" />);

    expect(thread).toContain(time);
    expect(thread).not.toMatch(/\d{1,2}:\d{2} [AP]M/);
  });

  it("script contacts and crews differ per trade (no find-and-replace pages)", () => {
    const contacts = PAGES.map((p) => p.script.contact.name);
    const numbers = PAGES.map((p) => p.script.contact.number);
    const assignees = PAGES.map((p) => p.script.assignee);
    expect(new Set(contacts).size).toBe(6);
    expect(new Set(numbers).size).toBe(6);
    expect(new Set(assignees).size).toBe(6);
  });
});

describe("Law 1: product demos render unlabeled, with no artifact talk", () => {
  it.each(PAGES)("$name attaches no demo-labeling chip and zero artifact talk", (page) => {
    // No demo-labeling chip is attached (owner amendment 2026-07-08).
    expect(page.html).not.toContain("EXAMPLE CONVERSATION");
    expect(page.html).not.toContain("SCRIPTED DEMO");
    // Purge sweep (V4-REDO-PLAN): the site never describes itself.
    expect(page.html).not.toMatch(
      /real interface|not a screenshot|stock photo|fake review|set in |built with next/i,
    );
    // The deck's thread caption, verbatim (purge item 5's replacement).
    expect(page.html).toContain(esc(THREAD_CAPTION));
  });

  it.each(PAGES)("$name aria-labels describe content, never the artifact", (page) => {
    const labels = [...page.html.matchAll(/aria-label="([^"]*)"/g)].map(
      (m) => m[1],
    );
    for (const label of labels) {
      expect(label).not.toMatch(/demo|interface|screenshot|scripted/i);
    }
  });
});

describe("Law 6: no em- or en-dashes anywhere in the rendered pages", () => {
  it.each(PAGES)("$name is dash-free", (page) => {
    expect(page.html).not.toContain("—"); // em
    expect(page.html).not.toContain("–"); // en
  });
});

describe("Law 2 + QA gate 4: app tokens inside the frames, cobalt outside", () => {
  it.each(PAGES)("$name wraps both product embeds in .app-scope", (page) => {
    expect(page.html.match(/app-scope/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("the thread depiction references no marketing --fr-* token", () => {
    for (const page of PAGES) {
      const html = renderToStaticMarkup(<TradeThread script={page.script} />);
      expect(html, `${page.name} thread leaks marketing tokens`).not.toContain(
        "--fr-",
      );
      expect(html).not.toContain("2740DE"); // cobalt never inside the frame
    }
  });

  it("the saved-replies picker depiction references no marketing --fr-* token", () => {
    const html = renderToStaticMarkup(
      <SavedRepliesPicker
        replies={[{ name: "On my way", text: "On my way." }]}
      />,
    );
    expect(html).not.toContain("--fr-");
    expect(html).not.toContain("2740DE");
  });
});

describe("Law 11: no fake liveness, no rasters, no added tab stops", () => {
  it.each(PAGES)("$name has no pulsing/live ornaments and no <img>", (page) => {
    expect(page.html).not.toMatch(/animate-(pulse|ping|spin|bounce)/);
    expect(page.html).not.toMatch(/\bonline\b|\btyping\b/i);
    expect(page.html).not.toContain("<img");
  });

  it("the demos add zero tab stops (no buttons/inputs inside the embeds)", () => {
    for (const page of PAGES) {
      const thread = renderToStaticMarkup(<TradeThread script={page.script} />);
      expect(thread).not.toMatch(/<(button|input|textarea|select|a) /);
    }
  });
});

describe("factual claims (Law 7): the billing truths render on every page", () => {
  it.each(PAGES)("$name carries the standard Truth Strip facts", (page) => {
    // Receiving is free on every plan; storage is free (#121: never an
    // "included storage" pool that implies a cap).
    expect(page.html).toContain(
      "Receiving texts is free and unlimited on every plan. Photos are free to receive and saved for you; storage is free.",
    );
    expect(page.html).not.toContain("included storage");
    // Owner ruling (2026-07-08): the registration Truth Strip is now
    // country-conditional. The SSR default is "us", so the static markup shows
    // ONLY the US registration arithmetic, never the paired Canada+US line and
    // never the Canada-only line.
    expect(page.html).toContain(
      "US shops register once with the phone companies before US texting turns on, usually 3 to 7 business days. The fee is a one-time " +
        `${USD.fee}, so your first month is ${USD.firstMonth}.`,
    );
    expect(page.html).not.toContain(
      "In Canada you text customers the same day, with no registration and no fee.",
    );
    expect(page.html).not.toContain(
      "Text your Canadian customers the same day your number is active.",
    );
    // The pricing snippet figure and the deck's pricing link line. #96/#121:
    // one line links the fair use policy, where the numbers live; the page never
    // pins a per-plan message count or a per-text ¢ rate.
    // The SSR default country is "us", so these are the US figures.
    expect(page.html).toContain(USD.starter);
    expect(page.html).toContain(USD.pro);
    expect(page.html).toContain("automated fair-use policy");
    expect(page.html).not.toContain("500 texts a month");
    expect(page.html).not.toMatch(/\b500\b|\b2,500\b/);
    expect(page.html).not.toMatch(/\d(\.\d+)?¢/);
    expect(page.html).not.toContain("three texts");
    expect(page.html).toContain('href="/legal/fair-use"');
    expect(page.html).toContain(
      "See full pricing",
    );
  });

  it.each(PAGES)("$name says how many people the price covers", (page) => {
    expect(page.html).toContain(`${USD.starter} a month, flat, for up to 3 people.`);
  });

  it.each(PAGES)("$name starts every sentence with a capital", (page) => {
    const texts = page.html.replaceAll(/<script.*?<\/script>/g, "").split(/<[^>]+>/);
    expect(texts.filter((text) => /\. [a-z]/.test(text))).toEqual([]);
  });

  it("the Canada branch shows the same-day story and never the US wait/fee", () => {
    // Deterministic branch render (CountryProvider.initialCountry), the same
    // mechanism the pricing tests use to exercise both countries.
    const html = renderToStaticMarkup(
      <CountryProvider initialCountry="ca">
        <PlumbersPage />
      </CountryProvider>,
    );
    expect(html).toContain(
      "Text your Canadian customers the same day your number is active. No registration, no fee, no wait.",
    );
    expect(html).not.toContain("3 to 7 business days");
    expect(html).not.toContain(USD.firstMonth);
    expect(html).not.toContain(CANADA.firstMonth);
    expect(html).not.toContain("EIN");
    // Still dash-free in the Canada branch.
    expect(html).not.toContain("—");
    expect(html).not.toContain("–");
  });

  it("labels USD prices on trade pages for Canadian visitors", () => {
    for (const page of PAGES) {
      const html = renderToStaticMarkup(
        <CountryProvider initialCountry="ca">{page.node}</CountryProvider>,
      );
      expect(html, `${page.name}: labels the USD Starter price`).toContain(
        CANADA.starter,
      );
      expect(html, `${page.name}: labels the USD Pro price`).toContain(CANADA.pro);
      expect(html.replaceAll(CANADA.starter, ""), page.name).not.toContain(
        USD.starter,
      );
      expect(html.replaceAll(CANADA.pro, ""), page.name).not.toContain(
        USD.pro,
      );
    }
  });

  it.each(PAGES)("$name uses the deck CTA labels and real hrefs", (page) => {
    expect(page.html).toContain(PRIMARY_CTA_LABEL);
    expect(page.html).toContain(SECONDARY_CTA_LABEL);
    expect(page.html).toContain(`href="${SIGNUP_HREF}"`);
    expect(page.html).toContain('href="/pricing"');
  });
});

describe("saved replies: real product semantics only", () => {
  it("every {token} in a depicted template is a REAL merge field", () => {
    // The product's merge-field substitution DROPS unknown {tokens} at send
    // time (packages/shared/src/merge-fields.ts), so depicting made-up
    // variables like {day} would show templates that break in the product.
    const supported = new Set<string>(MERGE_FIELD_TOKENS);
    for (const page of PAGES) {
      const bodies = [...page.html.matchAll(/\{([a-z_][a-z0-9_]*)\}/gi)];
      for (const m of bodies) {
        expect(
          supported.has(m[1]),
          `${page.name}: template variable {${m[1]}} is not a product merge field`,
        ).toBe(true);
      }
    }
  });

  it("each page depicts exactly six saved replies in the picker", () => {
    for (const page of PAGES) {
      // The picker's <ul> rows are the only list items on a trade page.
      const rows = (page.html.match(/<li/g) ?? []).length;
      expect(rows, `${page.name} depicts ${rows} replies, not 6`).toBe(6);
      expect(page.html).toContain("Saved replies");
    }
  });
});

describe("contractors: the D14 done state is depicted faithfully", () => {
  it("marks the change request done with strike + Done badge", () => {
    const html = renderToStaticMarkup(
      <TradeThread script={CONTRACTORS_SCRIPT} />,
    );
    expect(html).toContain("line-through");
    expect(html).toContain("Done");
    expect(CONTRACTORS_SCRIPT.doneIds).toContain("co-in-1");
  });

  it("renders the Canadian French badge and announces its detail", () => {
    const thread = renderToStaticMarkup(<TradeThread script={contractorsScript("fr-CA")} locale="fr-CA" />);

    expect(thread).toContain(">Terminé</span>");
    expect(thread).toContain("Terminé · Omar · 8 h 16");
    expect(thread).not.toContain(">Done</span>");
  });
});
