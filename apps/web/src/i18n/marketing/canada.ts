import { formatMoney, US_REGISTRATION_FEE_CENTS } from "@loonext/shared";

import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What search engines show for /canada. */
export const canadaEn = {
  metaTitle: "Business texting in Canada: text customers today",
  metaDescription:
    "Canadian crews text customers the day they sign up. No US carrier registration to wait on, local numbers in every province, CASL-aware consent records. One flat price for the crew, billed in US dollars.",
} as const;

export const canadaFr: Translated<typeof canadaEn> = {
  metaTitle: "Textos d'entreprise au Canada : écrivez à vos clients dès aujourd'hui",
  metaDescription:
    "Les équipes canadiennes écrivent à leurs clients le jour de leur inscription. Aucune inscription auprès des transporteurs américains à attendre, des numéros locaux dans chaque province, des consentements notés selon la LCAP. Un seul prix fixe pour toute l’équipe, facturé en dollars américains.",
};

const usFee = (locale: MarketingLocale) =>
  formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", "cad", locale);

export const CANADA_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "A local number in every province.",
    line: "Pick one in your area code, add your crew, and call and text your customers from it.",
    shows: "Choosing a Toronto number: 437 typed in the search box",
    parts: [
      {
        title: "A record of who said yes.",
        body: "CASL, Canada's anti-spam law, requires a customer's consent before you text them. Loonext notes who gave it and when. Asking for it is still up to you.",
        shows: "Two customers: one texted first on June 12, and Priya recorded the other's consent on July 2",
      },
    ],
    points: [
      {
        title: "French and English",
        body: "Use the app in either one. Our standard automatic texts follow each customer's language.",
      },
      {
        title: "STOP and ARRÊT both work",
        body: "Either word stops your texts to that customer right away.",
      },
      {
        title: "Bring the number you have",
        body: "Moving your Canadian number here is free, and it keeps working while it moves.",
      },
    ],
    questions: [
      {
        q: "Where is our customers' information kept?",
        a: "In the United States, with photos and other files in eastern North America. Our privacy policy explains what that means under PIPEDA and Quebec's Law 25.",
      },
      {
        q: "Do we pay in Canadian dollars?",
        a: "No. Prices are in US dollars, plus tax where it applies. Your card issuer may convert the charge, so your statement can change with the exchange rate.",
      },
      {
        q: "Can we text customers in the United States?",
        a: {
          us: "Yes. Turn it on in Settings when you need it, and the US phone companies approve your business first.",
          ca: `Yes. Turn it on in Settings when you need it. The US phone companies approve your business first, which takes about a week and costs ${usFee("en")} once.`,
        },
      },
    ],
  },
  "fr-CA": {
    title: "Un numéro local dans chaque province.",
    line: "Choisissez-en un dans votre indicatif régional, ajoutez votre équipe, puis appelez vos clients et écrivez-leur avec ce numéro.",
    shows: "Le choix d'un numéro de Toronto : 437 dans la recherche",
    parts: [
      {
        title: "Une trace de qui a dit oui.",
        body: "La loi canadienne anti-pourriel (LCAP) exige le consentement d'un client avant que vous lui écriviez. Loonext note qui l'a donné et quand. C'est à vous de le demander.",
        shows: "Deux clients : l'une a écrit en premier le 12 juin, et Priya a noté le consentement de l'autre le 2 juillet",
      },
    ],
    points: [
      {
        title: "En français et en anglais",
        body: "Utilisez l'application dans l'une ou l'autre. Nos textos automatiques standards suivent la langue de chaque client.",
      },
      {
        title: "ARRÊT et STOP fonctionnent",
        body: "L'un ou l'autre mot arrête tout de suite vos textos à ce client.",
      },
      {
        title: "Apportez votre numéro actuel",
        body: "Le transfert de votre numéro canadien est gratuit, et il continue de fonctionner pendant ce temps.",
      },
    ],
    questions: [
      {
        q: "Où sont gardés les renseignements de nos clients ?",
        a: "Aux États-Unis, et les photos et autres fichiers dans l'est de l'Amérique du Nord. Notre politique de confidentialité explique ce que ça veut dire selon la LPRPDE et la Loi 25 du Québec.",
      },
      {
        q: "Est-ce qu'on paie en dollars canadiens ?",
        a: "Non. Les prix sont en dollars américains, plus les taxes applicables. L'émetteur de votre carte peut convertir le montant, et votre relevé peut donc varier avec le taux de change.",
      },
      {
        q: "Peut-on écrire à des clients aux États-Unis ?",
        a: {
          us: "Oui. Activez-le dans les paramètres quand vous en avez besoin. Les compagnies de téléphone américaines approuvent d'abord votre entreprise.",
          ca: `Oui. Activez-le dans les paramètres quand vous en avez besoin. Les compagnies de téléphone américaines approuvent d'abord votre entreprise, ce qui prend environ une semaine et coûte ${usFee("fr-CA")} une seule fois.`,
        },
      },
    ],
  },
};

const CANADA_COPY = { en: canadaEn, "fr-CA": canadaFr } as const;

export type CanadaCopy = typeof canadaEn | typeof canadaFr;

export function canadaCopy(locale: MarketingLocale = "en"): CanadaCopy {
  return CANADA_COPY[locale] ?? canadaEn;
}
