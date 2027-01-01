import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  formatMoney,
  PLAN_NUMBERS,
  PLAN_PRICE_CENTS,
  PLAN_SEATS,
  US_REGISTRATION_FEE_CENTS,
} from "@loonext/shared";

import { metadata } from "@/app/(marketing)/page";
import { metadata as frenchMetadata } from "@/app/(marketing-fr)/fr/page";
import { CountryProvider } from "@/components/marketing/country";
import type { Country } from "@/components/marketing/country";
import { Lettering } from "@/components/marketing/hero/lettering";
import { HomePageBody } from "@/components/marketing/home-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { homeCopy } from "@/i18n/marketing/home";
import { inboxExample } from "@/i18n/marketing/inbox-example";
import { pricingCopy } from "@/i18n/marketing/pricing";
import { miscEn, miscFr } from "@/i18n/sections/misc";
import { PLAN_MODULE_CARDS } from "@/lib/api/types";
import { APP_LINKS, appLink, LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { faqsForCountry } from "./faq";
import { FirstWeekTimeline } from "./first-week-timeline";
import { TheDeal } from "./the-deal";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-golos-mock", className: "font-golos-mock" }),
}));

function render(country: Country, locale: MarketingLocale, node = <HomePageBody locale={locale} />) {
  return renderToStaticMarkup(
    <CountryProvider initialCountry={country} locale={locale}>
      {node}
    </CountryProvider>,
  );
}

describe.each(["en", "fr-CA"] as const)("home page in %s", (locale) => {
  const page = render("us", locale);
  const words = homeCopy(locale);
  const inbox = inboxExample[locale];

  it("uses the label from the number step in both transfer answers", () => {
    const { numbersUseOwn } = locale === "fr-CA" ? miscFr : miscEn;
    expect(words.faqNumberA).toContain(numbersUseOwn);
    expect(pricingCopy(locale).faqPortA).toContain(numbersUseOwn);
  });

  it("leads with the shared business line, calls and a direct signup path", () => {
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(page).toContain(words.titleStart);
    expect(page).toContain(words.titleEnd);
    const hero = page.slice(page.indexOf("data-exchange"), page.indexOf('id="inbox"'));
    expect(hero).toContain(words.intro);
    expect(hero).toContain(words.callIntro);
    expect(hero).not.toContain("Lou");
    expect(hero).toContain('href="#inbox"');
    expect(hero).toContain('href="#see-it-work"');
    expect(hero).toContain(`href="${appLink(APP_LINKS.signup, locale)}"`);
    expect(hero).toContain('type="image/avif"');
    expect(hero.match(/data-webp="\/site\/line-portrait\.webp"/g)).toHaveLength(2);
    expect(hero.match(/data-webp="\/site\/line\.webp"/g)).toHaveLength(2);
    expect(hero).toContain('fetchPriority="high"');
    expect(hero.indexOf("<h1")).toBeLessThan(hero.indexOf("data-bill"));
    expect(hero.indexOf('href="#see-it-work"')).toBeLessThan(hero.indexOf("data-mount"));
    // Let the browser start the receiver even if the stream stalls inside the lettering.
    const lettering = renderToStaticMarkup(<Lettering locale={locale} />);
    expect(hero.slice(hero.indexOf("</picture>"))).toContain(lettering);
    expect(hero).toMatch(/<canvas[^>]*aria-hidden="true"/);
    expect(hero).toContain("line-portrait.avif");
  });

  it("leads the inbox with expandable app captures and reserves their size", () => {
    expect(page).toContain("data-screens=\"\"");
    const desktop = locale === "fr-CA" ? "inbox-desktop-fr" : "inbox-desktop";
    const phone = locale === "fr-CA" ? "inbox-phone-fr" : "inbox-phone";
    const images = [...page.matchAll(/<img[^>]*src="\/site\/screens\/([a-z-]+)\.webp"[^>]*>/g)];
    expect(images.map(([, name]) => name)).toEqual([desktop, phone]);
    for (const [image, name] of images) {
      expect(image).toMatch(/width="\d+" height="\d+"/);
      expect(image).toContain('loading="lazy"');
      expect(page).toContain(`href="/site/screens/${name}.webp"`);
    }
  });

  it("names the customer photo on both sides of the handoff before it downloads", () => {
    const label = locale === "fr-CA" ? "Thermostat affichant E4" : "Thermostat showing E4";
    const example = page.slice(page.indexOf("data-example"), page.indexOf('id="deal"'));
    const images = [...example.matchAll(/<img[^>]*src="\/site\/thermostat\.webp"[^>]*>/g)];
    expect(images).toHaveLength(2);
    expect(example.split(`role="img" aria-label="${label}"`)).toHaveLength(3);
    for (const [image] of images) {
      expect(image).toContain('loading="lazy"');
      expect(image).toContain('alt=""');
    }
  });

  it("renders both sides of a handoff before hydration without an audio demo", () => {
    expect(page).toContain("app-scope");
    expect(page).toContain(inbox.example);
    expect(page).toContain(inbox.read);
    const example = page.slice(page.indexOf("data-example"), page.indexOf('id="deal"'));
    const [first] = inbox.threads;
    expect(example.split(first.message)).toHaveLength(3);
    expect(example.split(first.note)).toHaveLength(2);
    expect(example).toContain(inbox.business);
    expect(page).not.toMatch(/<audio|\.mp3|\.vtt/);
    expect(page).not.toMatch(
      /autoplay|animate-(pulse|ping|spin)|fake review|stock photo|placeholder metric/i,
    );
    expect(page).toContain(`href="${localizedPath(LIVE_ROUTES.featuresCalls, locale)}"`);
    expect(page).toContain(`href="${localizedPath(LIVE_ROUTES.featuresSharedInbox, locale)}"`);
  });

  it("renders unique stops for every section and resolves all internal links", () => {
    for (const id of ["see-it-work", "inbox", "steps", "math", "deal", "rules", "faq", "start"]) {
      expect(page.split(`id="${id}"`)).toHaveLength(2);
    }
    const live = new Set([
      ...Object.values(LIVE_ROUTES).map((href) => localizedPath(href, locale)),
      APP_LINKS.login,
      APP_LINKS.signup,
    ]);
    const anchors = [...page.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((match) => match[1]);
    expect(anchors.length).toBeGreaterThan(12);
    function resolves(href: string) {
      if (/^\/site\/screens\/[a-z-]+\.webp$/.test(href)) return existsSync(`public${href}`);
      if (href.startsWith("#")) return page.includes(`id="${href.slice(1)}"`);
      return live.has(new URL(href, "https://loonext.com").pathname);
    }
    for (const href of anchors) {
      expect(resolves(href), href).toBe(true);
    }
  });

  it.each(["us", "ca"] as const)(
    "quotes the billed USD rate for %s with local activation terms",
    (country) => {
      const deal = render(country, locale, <TheDeal locale={locale} />);
      const audience = country === "ca" ? "cad" : "usd";
      const money = (cents: number) => formatMoney(cents, "usd", audience, locale);
      for (const plan of ["starter", "pro"] as const) {
        const price = PLAN_PRICE_CENTS.usd[plan];
        expect(deal).toContain(money(price));
        expect(deal).toContain(words.planSeats.replace("{seats}", String(PLAN_SEATS[plan])));
        const number = PLAN_NUMBERS[plan];
        expect(deal).toContain(
          (number === 1 ? words.planOneNumber : words.planTwoNumbers).replace("{count}", String(number)),
        );
        expect(deal).toContain(appLink(APP_LINKS.signupForPlan(plan), locale).replaceAll("&", "&amp;"));
        const total = money(price + US_REGISTRATION_FEE_CENTS.usd);
        expect(deal.includes(total)).toBe(country === "us");
      }
      expect(deal).toContain(country === "us" ? words.activationUs : words.activationCa);
      expect(deal).not.toContain(country === "us" ? words.activationCa : words.activationUs);
      expect(deal.includes(words.feeStart)).toBe(country === "us");
      expect(deal).not.toMatch(/money.back|garantie de remboursement/i);
      const faqs = faqsForCountry(country, locale);
      expect(faqs.some(({ q }) => q === words.faqUsQ)).toBe(country === "ca");
      expect(faqs.some(({ q }) => q === words.faqLouQ)).toBe(true);
      expect(
        render(country, locale, <FirstWeekTimeline locale={locale} />).includes(words.timelineReviewLabel),
      ).toBe(country === "us");
    },
  );

  it("keeps plan claims in sync with fair use and the add-on catalogue", () => {
    expect(PLAN_MODULE_CARDS.map((card) => card.id)).not.toContain("mms");
    const regional = PLAN_MODULE_CARDS.find((card) => card.id === "regions_ca");
    expect(regional).toBeDefined();
    expect(page).not.toContain(regional?.label);
    expect(page).toContain("photos");
    expect(page).not.toMatch(
      /unlimited|segments|Picture messages|counts as three texts|Extra storage|included storage/i,
    );
    expect(page).not.toMatch(/\b2[, ]?500\b|\b6[, ]?000\b|\d(\.\d+)?¢|\bGB\b/);
    expect(page).toContain(`href="${localizedPath(LIVE_ROUTES.fairUse, locale)}"`);
    expect(words.faqOverageA).toMatch(/80 ?%.*100 ?%/);
    expect(words.faqOverageA).toMatch(/spending cap|plafond/);
    expect(page).not.toMatch(/[—–]/);
  });
});

it("keeps the canonical domain and the public copy consistent across sharing surfaces", () => {
  expect(metadata.alternates?.canonical).toBe("https://loonext.com");
  expect(frenchMetadata.alternates?.canonical).toBe("https://loonext.com/fr");
  for (const [meta, locale] of [
    [metadata, "en"],
    [frenchMetadata, "fr-CA"],
  ] as const) {
    const copy = homeCopy(locale);
    expect(meta.description).toContain(copy.metaDescription);
    expect(meta.openGraph?.description).toContain(copy.ogDescription);
    expect(meta.openGraph?.title).toBe(copy.ogTitle);
    expect(meta.openGraph?.description).not.toContain("Lou");
    expect(JSON.stringify(meta)).not.toMatch(/\{seats\}|[—–]|loonext\.app/);
  }
});
