import type { MarketingLocale } from "./footer";

export const priceCopy = {
  en: {
    fairUsePolicy: "fair use policy",
    headlineSuffix: "/mo · the whole crew, up to {seats}",
  },
  "fr-CA": {
    fairUsePolicy: "politique d'utilisation équitable",
    headlineSuffix: "/mois · toute l’équipe, jusqu’à {seats} personnes",
  },
} as const satisfies Record<MarketingLocale, {
  fairUsePolicy: string;
  headlineSuffix: string;
}>;
