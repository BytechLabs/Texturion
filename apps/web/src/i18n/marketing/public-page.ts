import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/** Words that differ for a reader in the US and one in Canada, or don't. */
export type CountryWords = string | { us: string; ca: string };

/**
 * D258: what a feature, trade or country page says, and all it can say. English
 * and French fill the same places, and `public-pages.test.tsx` keeps each short.
 */
export interface PageWords {
  title: string;
  /** Who it helps and how. */
  line: string;
  /** What the picture beside it shows, for somebody who can't see it. */
  shows: string;
  /** Things worth a picture, two at most. */
  parts: readonly { title: string; body: string; shows: string }[];
  /** Things worth a sentence. */
  points: readonly { title: string; body: string }[];
  questions: readonly { q: string; a: CountryWords }[];
}

/**
 * What every one of these pages shares: the price, how soon texting starts and
 * the guarantee. A page never says them itself.
 */
export const publicPageEn = {
  home: "Home",
  priceAfterUs: "a month for up to 3 people, plus",
  priceFeeUs: "once to register for US texting.",
  priceAfterCa: "a month for up to 3 people.",
  seePricing: "See pricing",
  questions: "Questions",
  startQuestion: "How soon can we start?",
  startUs:
    "You can text US customers in about a week, once the phone companies approve your business. We send them the paperwork. Customers can call and text you today.",
  startCa:
    "Today. Pick a number, and call and text your Canadian customers right away. There's nothing to register.",
  seeAlso: "See also",
  closing: "Try it for 30 days.",
  closingUs: "Not for you? You get everything back, the registration fee too.",
  closingCa: "Not for you? We refund your first month in full.",
} as const;

export const publicPageFr: Translated<typeof publicPageEn> = {
  home: "Accueil",
  priceAfterUs: "par mois, jusqu'à 3 personnes, plus",
  priceFeeUs: "une seule fois pour l'enregistrement aux États-Unis.",
  priceAfterCa: "par mois, jusqu'à 3 personnes.",
  seePricing: "Voir les tarifs",
  questions: "Questions",
  startQuestion: "Quand peut-on commencer ?",
  startUs:
    "Vous pouvez écrire à vos clients américains dans une semaine environ, une fois votre entreprise approuvée par les compagnies de téléphone. On leur envoie les papiers. Vos clients peuvent vous appeler et vous écrire dès aujourd'hui.",
  startCa:
    "Aujourd'hui. Choisissez un numéro, puis appelez vos clients canadiens et écrivez-leur tout de suite. Il n'y a rien à enregistrer.",
  seeAlso: "Voir aussi",
  closing: "Essayez-le 30 jours.",
  closingUs: "Pas pour vous ? On vous rembourse tout, même les frais d'enregistrement.",
  closingCa: "Pas pour vous ? On vous rembourse le premier mois au complet.",
};

const COPY = { en: publicPageEn, "fr-CA": publicPageFr } as const;

export function publicPageCopy(
  locale: MarketingLocale = "en",
): typeof publicPageEn | typeof publicPageFr {
  return COPY[locale] ?? publicPageEn;
}

/** French puts a space before ? ! : ; and inside « ». It must never start a new line. */
export function keepMarks<T>(words: T): T {
  if (typeof words === "string") {
    return words.replaceAll(/ (?=[?!:;»])/g, "\u00A0").replaceAll("« ", "«\u00A0") as T;
  }
  if (Array.isArray(words)) return words.map((word) => keepMarks(word)) as T;
  if (words && typeof words === "object") {
    return Object.fromEntries(Object.entries(words).map(([key, value]) => [key, keepMarks(value)])) as T;
  }
  return words;
}
