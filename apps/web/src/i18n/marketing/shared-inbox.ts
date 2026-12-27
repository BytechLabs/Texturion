import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /features/shared-inbox say: the inbox, and a conversation with a note in it. */
export const sharedInboxEn = {
  metaTitle: "Shared text inbox for the whole crew",
  metaDescription:
    "Every customer text, in one inbox the whole crew can see. Assign one owner per conversation, reply from any phone, search everything. One flat price for the team.",
  listOpen: "Open",
  listDrainSnippet: "Basement floor drain is backing up again",
  listKarenSnippet: "Tomorrow between 9 and 11 works. Thank you so much",
  listScheduled: "Scheduled",
  listQuoteSnippet: "You: Here's the quote for the water heater swap",
  listQuoteSent: "Quote sent",
  listGateSnippet: "Gate code is 4482, dog is friendly",
  listDoneSnippet: "You: All done, you're good to run the washer.",
  listTuesday: "Tue",
  listNguyen: "Nguyen family",
  listHenderson: "The Hendersons",
  noteAsk: "Hi, the pipe behind the garage is dripping again. Can somebody come Thursday?",
  noteBody: "Gate code is 4482, dog is friendly. Quote high, last visit ran long.",
  noteReply: "Marcus will be there Thursday at 9. He'll fix the drip and check the valve.",
} as const;

export const sharedInboxFr: Translated<typeof sharedInboxEn> = {
  metaTitle: "Boîte de réception partagée pour toute l'équipe",
  metaDescription:
    "Chaque texto de client, dans une seule boîte que toute l'équipe voit. Attribuez un responsable par conversation, répondez depuis n'importe quel téléphone, cherchez dans tout. Un seul prix fixe pour l'équipe.",
  listOpen: "Ouvertes",
  listDrainSnippet: "Le drain de plancher du sous-sol refoule encore",
  listKarenSnippet: "Demain entre 9 h et 11 h, ça marche. Merci beaucoup",
  listScheduled: "Planifié",
  listQuoteSnippet: "Vous : Voici la soumission pour le remplacement du chauffe-eau",
  listQuoteSent: "Soumission envoyée",
  listGateSnippet: "Le code de la barrière est 4482, le chien est gentil",
  listDoneSnippet: "Vous : C'est terminé, vous pouvez faire fonctionner la laveuse.",
  listTuesday: "mar.",
  listNguyen: "Famille Nguyen",
  listHenderson: "Les Henderson",
  noteAsk: "Bonjour, le tuyau derrière le garage coule encore. Quelqu'un peut passer jeudi ?",
  noteBody: "Le code de la barrière est 4482, le chien est gentil. Soumissionnez haut, la dernière visite a été longue.",
  noteReply: "Marcus sera là jeudi à 9 h. Il va réparer la fuite et vérifier la valve.",
};

export const SHARED_INBOX_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "The whole crew sees every customer text.",
    line: "Customers text or call one number, and it shows up on every crew member's phone. Whoever is free answers.",
    shows:
      "An inbox with five customers: one new text about a drain, a visit scheduled with Karen, and a quote sent to the Nguyen family",
    parts: [
      {
        title: "Notes the customer never sees.",
        body: "Gate codes, what to charge, what went wrong last time. Write it right in the conversation, and only your crew can read it.",
        shows: "A customer asks for a visit, Priya leaves the crew a note with the gate code, and the customer gets a time",
      },
    ],
    points: [
      {
        title: "Nobody answers twice",
        body: "Put one person's name on a conversation. You also see when a teammate is already writing a reply.",
      },
      {
        title: "Find what you quoted in March",
        body: "Search every text by name, by number, or by a word like valve.",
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
    title: "Toute l'équipe voit chaque texto de client.",
    line: "Les clients écrivent ou appellent à un seul numéro, et ça apparaît sur le téléphone de chacun dans l'équipe. La personne libre répond.",
    shows:
      "Une boîte de réception avec cinq clients : un nouveau texto au sujet d'un drain, une visite planifiée avec Karen et une soumission envoyée à la famille Nguyen",
    parts: [
      {
        title: "Des notes que le client ne voit jamais.",
        body: "Le code de la barrière, le prix à demander, ce qui a mal tourné la dernière fois. Écrivez-le dans la conversation : seule votre équipe peut le lire.",
        shows: "Un client demande une visite, Priya laisse à l'équipe une note avec le code de la barrière, et le client reçoit une heure",
      },
    ],
    points: [
      {
        title: "Personne ne répond en double",
        body: "Mettez le nom d'une personne sur la conversation. Vous voyez aussi quand un collègue est déjà en train de répondre.",
      },
      {
        title: "Retrouvez la soumission de mars",
        body: "Cherchez dans tous les textos par nom, par numéro ou par un mot comme valve.",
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
