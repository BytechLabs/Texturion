import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const sharedInboxEn = {
  metaTitle: "Shared text inbox for the whole crew",
  metaDescription:
    "Every customer text, in one inbox the whole crew can see. Assign one owner per conversation, reply from any phone, search everything. One flat price for the team.",
  listDrainSnippet: "Basement floor drain is backing up again",
  example: "See a private note",
  listNguyen: "Nguyen family",
  listHenderson: "The Hendersons",
} as const;

export const sharedInboxFr: Translated<typeof sharedInboxEn> = {
  metaTitle: "Boîte de réception partagée pour toute l'équipe",
  metaDescription:
    "Chaque texto de client, dans une seule boîte que toute l'équipe voit. Attribuez un responsable par conversation, répondez depuis n'importe quel téléphone, cherchez dans tout. Un seul prix fixe pour l'équipe.",
  listDrainSnippet: "Le drain de plancher du sous-sol refoule encore",
  example: "Voir une note privée",
  listNguyen: "Famille Nguyen",
  listHenderson: "Les Henderson",
};

export const SHARED_INBOX_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Shared inbox.",
    line: "Calls, photos and texts stay together for each customer. Anyone on your team can pick up the conversation.",
    shows: "Open conversations with texts about a leaking faucet and an estimate, each assigned to a teammate.",
    parts: [
      {
        title: "Notes the customer never sees.",
        body: "Gate codes, what to charge, what went wrong last time. Write it right in the conversation, and only your crew can read it.",
        shows: "Sam leaves a private note about a water heater quote in the conversation with Maria.",
      },
      {
        title: "Find the quote from March.",
        body: "Search your team’s texts by name, number or a word you remember. Try “heater” or “drain”.",
        shows: "Search sample messages to find an earlier quote for the Hendersons.",
      },
    ],
    points: [
      {
        title: "See who’s replying",
        body: "Put one person's name on a conversation. You also see when a teammate is already writing a reply.",
      },
      {
        title: "When somebody leaves",
        body: "Their conversations and jobs go to whoever you pick. The number and the customers stay with your business.",
      },
      {
        title: "A text button for your website",
        body: "A visitor leaves a number and a question, and it lands in this same inbox.",
      },
    ],
    questions: [
      {
        q: "Does everybody's phone go off for every text?",
        a: "No. Each person chooses which alerts they get, and the hours when their phone stays quiet.",
      },
      {
        q: "Do customers know several people are answering?",
        a: "No. They see one business number and an ordinary text conversation.",
      },
    ],
  },
  "fr-CA": {
    title: "Boîte partagée.",
    line: "Appels, photos et textos restent ensemble pour chaque client. Un collègue peut reprendre la conversation à tout moment.",
    shows: "Les filtres de la boîte de réception permettent de voir les conversations ouvertes, fermées ou en attente de réponse.",
    parts: [
      {
        title: "Des notes que le client ne voit jamais.",
        body: "Le code de la barrière, le prix à demander, ce qui a mal tourné la dernière fois. Écrivez-le dans la conversation : seule votre équipe peut le lire.",
        shows: "Une note privée en préparation dans la conversation de Maria indique où trouver la vanne du chauffe-eau.",
      },
      {
        title: "Retrouvez la soumission de mars.",
        body: "Cherchez un nom, un numéro ou un mot dans les textos de l’équipe. Essayez « chauffe-eau » ou « drain ».",
        shows: "Cherchez dans les textos d’exemple pour retrouver une soumission envoyée aux Henderson.",
      },
    ],
    points: [
      {
        title: "Voyez qui répond",
        body: "Mettez le nom d'une personne sur la conversation. Vous voyez aussi quand un collègue est déjà en train de répondre.",
      },
      {
        title: "Quand quelqu'un quitte l'équipe",
        body: "Ses conversations et ses travaux passent à la personne que vous choisissez. Le numéro et les clients restent à votre entreprise.",
      },
      {
        title: "Un bouton de texto pour votre site Web",
        body: "Un visiteur laisse son numéro et sa question, et le tout arrive dans la même boîte.",
      },
    ],
    questions: [
      {
        q: "Est-ce que tous les téléphones sonnent à chaque texto ?",
        a: "Non. Chacun choisit les alertes qu'il reçoit et les heures où son téléphone reste silencieux.",
      },
      {
        q: "Les clients savent-ils que plusieurs personnes répondent ?",
        a: "Non. Ils voient un seul numéro d'entreprise et une conversation par texto ordinaire.",
      },
    ],
  },
};

const SHARED_INBOX_COPY = { en: sharedInboxEn, "fr-CA": sharedInboxFr } as const;

export type SharedInboxCopy = typeof sharedInboxEn | typeof sharedInboxFr;

export function sharedInboxCopy(locale: MarketingLocale = "en"): SharedInboxCopy {
  return SHARED_INBOX_COPY[locale] ?? sharedInboxEn;
}
