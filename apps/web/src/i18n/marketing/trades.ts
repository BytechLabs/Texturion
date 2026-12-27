import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/** The saved replies picture on the trade pages. */
export const tradesEn = {
  pickerHeading: "Saved replies",
  pickerSearch: "Search saved replies…",
  pickerSend: "Send",
} as const;

export const tradesFr: Translated<typeof tradesEn> = {
  pickerHeading: "Réponses enregistrées",
  pickerSearch: "Chercher une réponse…",
  pickerSend: "Envoyer",
};

const TRADES_COPY = {
  en: tradesEn,
  "fr-CA": tradesFr,
} as const;

export type TradesCopy = typeof tradesEn | typeof tradesFr;

export function tradesCopy(locale: MarketingLocale = "en"): TradesCopy {
  return TRADES_COPY[locale] ?? tradesEn;
}
