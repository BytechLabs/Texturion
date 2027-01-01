import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const consentEn = {
  bannerAria: "Cookie choices",
  bannerQuestion: "Allow cookies for analytics and ads?",
  policyLink: "Details about cookies",
  details: "Details",
  accept: "Allow",
  decline: "Decline",
  allow: "Allow cookies",
  deny: "No thanks",
  preferencesGranted: "Your current choice: cookies allowed.",
  preferencesDenied: "Your current choice: no optional cookies.",
  preferencesUnset:
    "You have not made a choice yet, so no optional cookies are set.",
} as const;

export const consentFr: Translated<typeof consentEn> = {
  bannerAria: "Choix concernant les témoins",
  bannerQuestion: "Témoins d’analyse et de publicité ?",
  policyLink: "Détails sur les témoins",
  details: "Détails",
  accept: "Accepter",
  decline: "Refuser",
  allow: "Autoriser les témoins",
  deny: "Non merci",
  preferencesGranted: "Votre choix actuel : témoins autorisés.",
  preferencesDenied: "Votre choix actuel : aucun témoin facultatif.",
  preferencesUnset:
    "Vous n'avez pas encore fait de choix; aucun témoin facultatif n'est donc utilisé.",
};

const COPY = { en: consentEn, "fr-CA": consentFr } as const;

export function consentCopy(locale: MarketingLocale = "en") {
  return COPY[locale] ?? consentEn;
}
