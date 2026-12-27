import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

/** The two consent records on /canada and /features/compliance, as a customer's page in the app words them. */
export const consentVisualEn = {
  firstRecordLine: "Texted you first, Jun 12",
  secondName: "Nguyen family",
  secondRecordLine: "Consent recorded by Priya, Jul 2",
} as const;

export const consentVisualFr: Translated<typeof consentVisualEn> = {
  firstRecordLine: "Vous a écrit en premier, 12 juin",
  secondName: "Famille Nguyen",
  secondRecordLine: "Consentement enregistré par Priya, 2 juil.",
};

const CONSENT_VISUAL_COPY = {
  en: consentVisualEn,
  "fr-CA": consentVisualFr,
} as const;

export type ConsentVisualCopy = typeof consentVisualEn | typeof consentVisualFr;

export function consentVisualCopy(locale: MarketingLocale = "en"): ConsentVisualCopy {
  return CONSENT_VISUAL_COPY[locale] ?? consentVisualEn;
}
