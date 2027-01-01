import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  COMPANY_SETTING_DEFAULTS,
  formatMoney,
  MERGE_FIELD_TOKENS,
  PLAN_PRICE_CENTS,
  US_REGISTRATION_FEE_CENTS,
} from "@loonext/shared";

import { CountryProvider } from "@/components/marketing/country";
import { AssistantPageBody } from "@/components/marketing/assistant-page";
import { BusinessNumberPageBody } from "@/components/marketing/business-number-page";
import { CallsPageBody } from "@/components/marketing/calls-page";
import { CanadaPageBody } from "@/components/marketing/canada-page";
import { CleanersPageBody } from "@/components/marketing/cleaners-page";
import { CompliancePageBody } from "@/components/marketing/compliance-page";
import { ContactsPageBody } from "@/components/marketing/contacts-page";
import { ContractorsPageBody } from "@/components/marketing/contractors-page";
import { HvacPageBody } from "@/components/marketing/hvac-page";
import { LandscapersPageBody } from "@/components/marketing/landscapers-page";
import { PlumbersPageBody } from "@/components/marketing/plumbers-page";
import { RemindersPageBody } from "@/components/marketing/reminders-page";
import { SalonsPageBody } from "@/components/marketing/salons-page";
import { SharedInboxPageBody } from "@/components/marketing/shared-inbox-page";
import { TasksPageBody } from "@/components/marketing/tasks-page";
import { TemplatesPageBody } from "@/components/marketing/templates-page";
import { ASSISTANT_WORDS } from "@/i18n/marketing/assistant";
import { BUSINESS_NUMBER_WORDS } from "@/i18n/marketing/business-number";
import { CALLS_WORDS } from "@/i18n/marketing/calls";
import { CANADA_WORDS } from "@/i18n/marketing/canada";
import { COMPLIANCE_WORDS } from "@/i18n/marketing/compliance";
import { CONTACTS_WORDS } from "@/i18n/marketing/contacts";
import { CLEANERS_WORDS } from "@/i18n/marketing/for-cleaners";
import { CONTRACTORS_WORDS } from "@/i18n/marketing/for-contractors";
import { HVAC_WORDS } from "@/i18n/marketing/for-hvac";
import { LANDSCAPERS_WORDS } from "@/i18n/marketing/for-landscapers";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { PLUMBERS_WORDS } from "@/i18n/marketing/for-plumbers";
import { SALONS_WORDS } from "@/i18n/marketing/for-salons";
import { keepMarks, publicPageCopy } from "@/i18n/marketing/public-page";
import type { CountryWords, PageWords } from "@/i18n/marketing/public-page";
import { REMINDERS_WORDS } from "@/i18n/marketing/reminders";
import { SHARED_INBOX_WORDS } from "@/i18n/marketing/shared-inbox";
import { TASKS_WORDS } from "@/i18n/marketing/tasks";
import { TEMPLATES_WORDS } from "@/i18n/marketing/templates";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "font-golos-mock", className: "font-golos-mock" }),
}));

const PAGES = [
  ["assistant", ASSISTANT_WORDS, AssistantPageBody],
  ["business number", BUSINESS_NUMBER_WORDS, BusinessNumberPageBody],
  ["calls", CALLS_WORDS, CallsPageBody],
  ["Canada", CANADA_WORDS, CanadaPageBody],
  ["cleaners", CLEANERS_WORDS, CleanersPageBody],
  ["compliance", COMPLIANCE_WORDS, CompliancePageBody],
  ["contacts", CONTACTS_WORDS, ContactsPageBody],
  ["contractors", CONTRACTORS_WORDS, ContractorsPageBody],
  ["HVAC", HVAC_WORDS, HvacPageBody],
  ["landscapers", LANDSCAPERS_WORDS, LandscapersPageBody],
  ["plumbers", PLUMBERS_WORDS, PlumbersPageBody],
  ["reminders", REMINDERS_WORDS, RemindersPageBody],
  ["salons", SALONS_WORDS, SalonsPageBody],
  ["shared inbox", SHARED_INBOX_WORDS, SharedInboxPageBody],
  ["tasks", TASKS_WORDS, TasksPageBody],
  ["templates", TEMPLATES_WORDS, TemplatesPageBody],
] as const;

/** The most words each place may hold in English. French needs about a third more. */
const MOST = {
  title: 9,
  line: 30,
  partTitle: 8,
  partBody: 35,
  pointTitle: 6,
  pointBody: 25,
  question: 14,
  answer: 45,
};

const count = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const versions = (words: CountryWords) => (typeof words === "string" ? [words] : [words.us, words.ca]);

function tooLong(words: PageWords, share: number): string[] {
  const all: [keyof typeof MOST, string][] = [
    ["title", words.title],
    ["line", words.line],
    ...words.parts.flatMap((part): [keyof typeof MOST, string][] => [
      ["partTitle", part.title],
      ["partBody", part.body],
    ]),
    ...words.points.flatMap((point): [keyof typeof MOST, string][] => [
      ["pointTitle", point.title],
      ["pointBody", point.body],
    ]),
    ...words.questions.flatMap((item): [keyof typeof MOST, string][] => [
      ["question", item.q],
      ...versions(item.a).map((answer): [keyof typeof MOST, string] => ["answer", answer]),
    ]),
  ];
  return all.flatMap(([place, text]) => {
    const most = Math.ceil(MOST[place] * share);
    return count(text) > most ? [`${place} has ${count(text)} words, ${most} at most: ${text}`] : [];
  });
}

it("distinguishes carrier replies from optional automatic texts in both languages (D316)", () => {
  expect(COMPANY_SETTING_DEFAULTS.emergency_reply_enabled.value).toBe(false);
  expect(COMPANY_SETTING_DEFAULTS.rating_ask_enabled.value).toBe(false);
  const answer = (locale: MarketingLocale) => TEMPLATES_WORDS[locale].questions.find(
    ({ a }) => typeof a === "string" && a.includes("STOP") && a.includes("HELP"),
  )?.a;
  expect(answer("en")).toContain("Only replies to STOP and HELP are on by default");
  expect(answer("fr-CA")).toContain("Les autres textos automatiques sont désactivés au départ");
});

describe("feature, trade and country pages are short", () => {
  it.each(PAGES)("%s keeps to what each place may hold", (_name, words) => {
    expect(tooLong(words.en, 1)).toEqual([]);
    expect(tooLong(words["fr-CA"], 1.4)).toEqual([]);
    for (const { parts, points, questions } of [words.en, words["fr-CA"]]) {
      expect(parts.length).toBeLessThanOrEqual(2);
      expect(points.length).toBeLessThanOrEqual(4);
      expect(points.length).toBeGreaterThanOrEqual(2);
      expect(questions.length).toBeLessThanOrEqual(4);
    }
  });

  it.each(PAGES)("%s fills the same places in French", (_name, words) => {
    const shape = ({ parts, points, questions }: PageWords) => [
      parts.length,
      points.length,
      questions.map((item) => typeof item.a),
    ];
    expect(shape(words["fr-CA"])).toEqual(shape(words.en));
  });

  it("no two pages open with the same title", () => {
    for (const locale of ["en", "fr-CA"] as const) {
      expect(new Set(PAGES.map(([, words]) => words[locale].title)).size).toBe(PAGES.length);
    }
  });
});

const READERS = (["us", "ca"] as const).flatMap((country) =>
  (["en", "fr-CA"] as const).map((locale) => ({ country, locale })),
);

describe.each(READERS)("what a reader sees, $country in $locale", ({ country, locale }) => {
  const audience = country === "ca" ? "cad" : "usd";
  const price = formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", audience, locale);
  const fee = formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", audience, locale);
  const copy = keepMarks(publicPageCopy(locale));
  const rendered = PAGES.map(([name, , Page]) => ({
    name,
    html: renderToStaticMarkup(
      <CountryProvider initialCountry={country} locale={locale}>
        <Page locale={locale} />
      </CountryProvider>,
    ),
  }));

  // US readers read the fee once. In Canada only the Canada page names it,
  // where it says what texting people in the US takes.
  const fees = (name: string) => (country === "us" || name === "Canada" ? 1 : 0);
  // The two amounts can be the same, so the fee counts as a mention of both.
  const both = price === fee;

  it.each(rendered)("$name says the price, the US fee and how to stop once", ({ name, html }) => {
    expect(html.split(price)).toHaveLength(2 + (both ? fees(name) : 0));
    expect(html.split(fee)).toHaveLength(1 + fees(name) + (both ? 1 : 0));
    const text = html.replaceAll("&#x27;", "'");
    expect(text.split(copy.closingLine)).toHaveLength(2);
  });

  it.each(rendered)("$name gives no amounts of texts or minutes, and no dashes", ({ html }) => {
    expect(html).not.toMatch(/[—–]/);
    expect(html).not.toMatch(/\b2[,  \u202F]?500\b|\b6[,  \u202F]000\b/);
  });

  it.each(rendered)("$name shows the product, with codes it really fills in", ({ html }) => {
    expect(html).toContain("app-scope");
    expect(html).not.toMatch(/animate-(pulse|ping|spin|bounce)/);
    const known = new Set<string>(MERGE_FIELD_TOKENS);
    const codes = [...html.replaceAll(/<script.*?<\/script>/g, "").matchAll(/\{([a-z_]\w*)\}/gi)];
    expect(codes.map((code) => code[1]).filter((code) => !known.has(code))).toEqual([]);
  });

  it.each(rendered)("$name has one title and no labels above it", ({ html }) => {
    expect(html.split("<h1")).toHaveLength(2);
    expect(html).not.toContain("uppercase");
  });
});
