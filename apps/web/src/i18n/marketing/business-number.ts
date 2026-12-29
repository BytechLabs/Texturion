import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /features/business-number say: picking a number, and one on its way from another phone company. */
export const businessNumberEn = {
  metaTitle: "A local business number for texting, and it's yours",
  metaDescription:
    "Pick a local number in the area code you choose, usually live in a minute or two, or bring the number on your trucks. Porting is free. Two numbers on Pro. One flat monthly price.",
  pickerLabel: "Sample numbers in Austin, Texas",
  pickerArea: "Example area code for Toronto, Ontario",
  pickerMasked: "You'll get a (437) number",
  transferRequested: "Transfer requested",
  transferDate: "Switch-over date confirmed",
  transferSwitched: "Number switched",
  transferTexting: "Texting live",
  transferState: "Your number moves to Loonext on Thursday, January 14.",
} as const;

export const businessNumberFr: Translated<typeof businessNumberEn> = {
  metaTitle: "Un numéro d'entreprise local pour les textos, et il est à vous",
  metaDescription:
    "Choisissez un numéro local dans l'indicatif régional de votre choix, actif en général en une minute ou deux, ou apportez le numéro qui est sur vos camions. Le transfert est gratuit. Deux numéros sur Pro. Un seul prix fixe par mois.",
  pickerLabel: "Exemples de numéros à Austin, au Texas",
  pickerArea: "Exemple d’indicatif pour Toronto, en Ontario",
  pickerMasked: "Vous aurez un numéro en (437)",
  transferRequested: "Transfert demandé",
  transferDate: "Date de basculement confirmée",
  transferSwitched: "Numéro basculé",
  transferTexting: "Textos en service",
  transferState: "Votre numéro passe à Loonext le jeudi 14 janvier.",
};

export const BUSINESS_NUMBER_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Your business number.",
    line: "Pick a local number or bring the one you have. Your team takes calls and texts without giving out personal numbers.",
    shows: "Choosing a local number by its area code",
    parts: [
      {
        title: "Keep the number on your trucks.",
        body: "Send us a signed form and a recent phone bill. The move is free, and your number keeps working at your old phone company until the day it switches.",
        shows: "A number on its way to Loonext, with the date it switches",
      },
    ],
    points: [
      {
        title: "The number stays with you",
        body: "When somebody leaves the crew, the number and its conversations stay with the business.",
      },
      {
        title: "Your cell number stays private",
        body: "Customers see the business number when you call or text them from Loonext.",
      },
      {
        title: "Add a second number",
        body: "It's included on Pro and extra on Starter, with its own greeting and hours.",
      },
      {
        title: "Or keep your landline",
        body: "If yours qualifies, you text from it in Loonext, and calls stay with your phone company.",
      },
    ],
    questions: [
      {
        q: "Can I choose the area code?",
        a: "Yes. Enter your city or area code during setup. If there are no numbers left in that area code, check nearby options.",
      },
      {
        q: "Do we keep the number if we leave?",
        a: "Yes, if you move it to another phone company within 30 days of cancelling. After that it goes back to the phone company, and we can't get it back.",
      },
    ],
  },
  "fr-CA": {
    title: "Votre numéro d’entreprise.",
    line: "Gardez votre numéro ou choisissez un numéro local. Votre équipe reçoit appels et textos sans donner de numéro personnel.",
    shows: "Le choix d'un numéro local par son indicatif régional",
    parts: [
      {
        title: "Gardez le numéro sur vos camions.",
        body: "Envoyez-nous un formulaire signé et une facture de téléphone récente. Le transfert est gratuit, et votre numéro fonctionne chez votre ancien fournisseur jusqu'au jour du changement.",
        shows: "Un numéro en route vers Loonext, avec la date du changement",
      },
    ],
    points: [
      {
        title: "Le numéro reste à l'entreprise",
        body: "Quand quelqu'un quitte l'équipe, le numéro et ses conversations restent chez vous.",
      },
      {
        title: "Votre cellulaire reste privé",
        body: "Vos clients voient le numéro de l'entreprise quand vous les appelez ou leur écrivez dans Loonext.",
      },
      {
        title: "Ajoutez un deuxième numéro",
        body: "Il est compris avec Pro et en supplément avec Starter. Il a son propre accueil et ses propres heures.",
      },
      {
        title: "Ou gardez votre ligne fixe",
        body: "Si elle est admissible, vous envoyez vos textos de ce numéro dans Loonext, et les appels restent chez votre fournisseur.",
      },
    ],
    questions: [
      {
        q: "Puis-je choisir l'indicatif régional ?",
        a: "Oui. Entrez votre ville ou votre indicatif régional pendant la configuration. Si aucun numéro n’est disponible dans cet indicatif, regardez les options à proximité.",
      },
      {
        q: "Gardons-nous le numéro si nous partons ?",
        a: "Oui, si vous le transférez à un autre fournisseur dans les 30 jours suivant l'annulation. Ensuite, il retourne à la compagnie de téléphone, et nous ne pouvons plus le récupérer.",
      },
    ],
  },
};

const BUSINESS_NUMBER_COPY = { en: businessNumberEn, "fr-CA": businessNumberFr } as const;

export type BusinessNumberCopy = typeof businessNumberEn | typeof businessNumberFr;

export function businessNumberCopy(locale: MarketingLocale = "en"): BusinessNumberCopy {
  return BUSINESS_NUMBER_COPY[locale] ?? businessNumberEn;
}
