import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const captchaEn = {
  aria: "Security check",
  running: "Running a quick security check…",
  needsYou: "Complete the check above to continue.",
  failed: "The security check didn't finish. Check your connection and try again.",
} as const;

export const captchaFr: Translated<typeof captchaEn> = {
  aria: "Vérification de sécurité",
  running: "Vérification de sécurité en cours…",
  needsYou: "Terminez la vérification ci-dessus pour continuer.",
  failed: "La vérification de sécurité n'a pas abouti. Vérifiez votre connexion et réessayez.",
};

export function captchaCopy(locale: MarketingLocale = "en"): Translated<typeof captchaEn> {
  return locale === "fr-CA" ? captchaFr : captchaEn;
}
