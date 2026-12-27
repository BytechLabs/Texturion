/**
 * D277: a customer is texted two or three times for a visit and answers with
 * the number of one. Everything the customer reads is written here, so the text
 * they choose from and the one that confirms it name the same time in the same words.
 */
import type { Locale } from "./locale";

export const FEWEST_OFFERED_TIMES = 2;
export const MOST_OFFERED_TIMES = 3;

export interface VisitOfferTexts {
  /** The text with the times, numbered from 1. */
  text: string;
  /** What the customer hears once they pick each one, in the same order. */
  booked: string[];
}

const OFFER_SMS: Record<Locale, (business: string, why: string, times: string) => string> = {
  en: (business, why, times) => `${business}: ${why} Reply with the number that suits you.\n${times}`,
  "fr-CA": (business, why, times) => `${business} : ${why} Répondez avec le numéro de votre choix.\n${times}`,
};

/** How long after the last visit this one was planned, for work that comes back. */
export interface ComesBackEvery {
  every: number;
  unit: "day" | "week" | "month" | "year";
}

/** A visit that comes back, by its months. Any other is "your next visit". */
const COMES_BACK: Record<Locale, Partial<Record<number, string>>> = {
  en: { 3: "3-month visit", 6: "6-month visit", 12: "yearly visit" },
  "fr-CA": { 3: "visite trimestrielle", 6: "visite semestrielle", 12: "visite annuelle" },
};

/** After months without a word a customer should read why they are asked, so that comes first. */
function whyWords(locale: Locale, comesBack: ComesBackEvery | null): string {
  if (!comesBack) return locale === "fr-CA" ? "quand pouvons-nous passer?" : "when can we come by?";
  const { every, unit } = comesBack;
  const months = { day: 0, week: 0, month: every, year: every * 12 }[unit];
  const visit = COMES_BACK[locale][months];
  return locale === "fr-CA"
    ? `c'est le moment de votre ${visit ?? "prochaine visite"}.`
    : `it's time for your ${visit ?? "next visit"}.`;
}

const BOOKED_SMS: Record<Locale, (business: string, when: string) => string> = {
  en: (business, when) => `You're booked with ${business} for ${when}. Reply here if you need a different time.`,
  "fr-CA": (business, when) =>
    `Votre rendez-vous avec ${business} est le ${when}. Répondez à ce texto si ce moment ne vous convient pas.`,
};

/** Newer runtimes put a narrow space before "AM", which would double what a text costs. */
const plainSpaces = (text: string) => text.replaceAll(/[\u202F\u00A0]/g, " ");

function timeWords(at: Date, timeZone: string, locale: Locale, isLong: boolean): string {
  const length = isLong ? "long" : "short";
  const day = new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone, weekday: length, month: length, day: "numeric",
  }).format(at);
  const time = new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone, hour: "numeric", minute: "2-digit",
  }).format(at);
  return plainSpaces(locale === "fr-CA" ? `${day} à ${time}` : `${day} at ${time}`);
}

function zoneWords(at: Date, timeZone: string, locale: Locale): string {
  const name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "longGeneric" })
    .formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? timeZone;
  return `, ${plainSpaces(name)}`;
}

/**
 * `timeZone` is the customer's, like every other text about a visit. When the
 * business is on another clock, the zone is said too.
 */
export function visitOfferTexts(args: {
  locale: Locale;
  businessName: string;
  startsAt: string[];
  timeZone: string;
  businessTimeZone: string;
  /** Only when it was done before. */
  comesBack?: ComesBackEvery | null;
}): VisitOfferTexts {
  const { locale, timeZone, businessTimeZone } = args;
  const business = args.businessName.trim();
  const starts = args.startsAt.map((at) => new Date(at));
  const isElsewhere = starts.some((at) =>
    timeWords(at, timeZone, locale, false) !== timeWords(at, businessTimeZone, locale, false));
  const words = (at: Date, isLong: boolean) =>
    timeWords(at, timeZone, locale, isLong) + (isElsewhere ? zoneWords(at, timeZone, locale) : "");
  const lines = starts.map((at, index) => `${index + 1}: ${words(at, false)}`).join("\n");
  return {
    text: OFFER_SMS[locale](business, whyWords(locale, args.comesBack ?? null), lines),
    booked: starts.map((at) => BOOKED_SMS[locale](business, words(at, true))),
  };
}

/**
 * The number in a text that is nothing else: "2", "#2", "2." or "Option 2".
 * "2 bathrooms" and "1 pm?" are for a person to read, and so is "No 2", which
 * is a number in French and can be a no in English.
 */
export function parsePickedNumber(body: string): number | null {
  const match = /^(?:(?:option|choix|number|numéro)\s*|#\s*)?([1-5])[\uFE0F\u20E3]*\s*[.!)]*$/iu.exec(body.trim());
  return match ? Number(match[1]) : null;
}
