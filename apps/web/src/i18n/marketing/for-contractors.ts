import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/contractors say: a change to a kitchen, and three saved replies. */
export const contractorsEn = {
  metaTitle: "Texting software for contractors",
  metaDescription:
    "A business number for the client, the GC and the subs: change orders approved in writing, decisions on the record, and the job off your personal cell. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptVoicemail: "Morning, it's Karen at the Fairview house. We've changed our minds about the island counter. Call me before anything gets ordered.",
  scriptTextBack: "Sorry we missed your call, the crew is on site until 8. Text us right here and the office will answer.",
  scriptInbound: "Morning! We'd like the island in the walnut butcher block after all, not the laminate. Is it too late to change?",
  scriptNote: "That's the Fairview kitchen. The counters get measured Thursday, so there's still time",
  scriptReply: "Hi Karen, not too late. Walnut for the island adds $840 and two days. Reply approved and I'll write up the change order before Thursday.",
  scriptApproved: "Approved! Thank you for making that painless",
  replyChangeName: "Change order",
  replyChangeText: "We can make that change. It adds $___ and ___ days. Reply approved and we'll go ahead.",
  replyDecisionName: "Need a decision",
  replyDecisionText: "Before we go further, we need your choice of counter. Can you let us know by Wednesday, so we don't lose the delivery date?",
  replyWalkthroughName: "Final walkthrough",
  replyWalkthroughText: "We're nearly done. Can you walk through with us on Friday? We'll write down anything you spot and fix it before we leave.",
} as const;

export const contractorsFr: Translated<typeof contractorsEn> = {
  metaTitle: "Logiciel de textos pour entrepreneurs",
  metaDescription:
    "Une seule ligne d'affaires pour le client, l'entrepreneur général et les sous-traitants : des ordres de changement approuvés par écrit, des décisions au dossier, et la job sortie de votre cellulaire personnel. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptVoicemail: "Bonjour, c'est Karen, de la maison sur Fairview. On a changé d'idée pour le comptoir de l'îlot. Rappelez-moi avant de commander quoi que ce soit.",
  scriptTextBack: "Désolés d'avoir manqué votre appel, l'équipe est sur le chantier jusqu'à 8 h. Écrivez-nous ici même et le bureau vous répondra.",
  scriptInbound: "Bonjour ! Finalement, on aimerait l'îlot en bloc de boucher en noyer, pas en stratifié. Est-il trop tard pour changer ?",
  scriptNote: "C'est la cuisine sur Fairview. Les comptoirs se mesurent jeudi, alors on a encore le temps",
  scriptReply: "Bonjour Karen, il n'est pas trop tard. Le noyer pour l'îlot ajoute 840 $ et deux jours. Répondez « approuvé » et je rédige l'ordre de changement avant jeudi.",
  scriptApproved: "Approuvé ! Merci d'avoir rendu ça facile",
  replyChangeName: "Ordre de changement",
  replyChangeText: "On peut faire ce changement. Ça ajoute ___ $ et ___ jours. Répondez « approuvé » et on commence.",
  replyDecisionName: "Décision à prendre",
  replyDecisionText: "Avant d'aller plus loin, il nous faut votre choix de comptoir. Pouvez-vous nous le dire d'ici mercredi, pour garder la date de livraison ?",
  replyWalkthroughName: "Visite finale",
  replyWalkthroughText: "On a presque fini. Pouvez-vous faire le tour avec nous vendredi ? On note tout ce que vous remarquez et on le corrige avant de partir.",
};

export const CONTRACTORS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Get every change approved in writing.",
    line: "Homeowners text or call your business number. You answer with a price, they say yes, and the whole crew can read what was agreed.",
    shows: "A conversation about a kitchen island: a voicemail before 8 AM, a change request, a price of $840 and the homeowner's approval",
    parts: [
      {
        title: "The messages that keep a job moving.",
        body: "The price for a change, the decision you're waiting on, the final walkthrough. The words are saved, so you fill in the details and send.",
        shows: "Three saved replies written for a contractor",
      },
    ],
    points: [
      {
        title: "A price they can accept",
        body: "Send the amount with a link. The homeowner opens it and accepts under their own name.",
      },
      {
        title: "Check off what's handled",
        body: "Mark a text done, and a line goes through it. Everyone sees who did it and when.",
      },
      {
        title: "Subs use the same number",
        body: "The electrician asks when to start. Give the question to whoever runs that part of the job.",
      },
      {
        title: "Photos from before the drywall",
        body: "Pipes, wires, the framing you changed. Each photo stays in the homeowner's conversation with its date.",
      },
    ],
    questions: [
      {
        q: "What if a homeowner says they never approved it?",
        a: "Open the conversation. The request, your price and their yes are there, with the date and time. The owner can save it all as one page and send it to them.",
      },
      {
        q: "Can subs read what the homeowner writes?",
        a: "No. A sub texts your number like anyone else, and only gets your answers. Only the people you add to Loonext can read the conversations.",
      },
      {
        q: "Does it replace our estimating software?",
        a: "No. You can send a price for a job, but there are no line items and no invoices.",
      },
    ],
  },
  "fr-CA": {
    title: "Faites approuver chaque changement par écrit.",
    line: "Les propriétaires écrivent ou appellent à votre numéro d'entreprise. Vous répondez avec un prix, ils disent oui, et toute l'équipe peut lire ce qui a été convenu.",
    shows: "Une conversation sur un îlot de cuisine : un message vocal avant 8 h, une demande de changement, un prix de 840 $ et l'approbation de la propriétaire",
    parts: [
      {
        title: "Les messages qui font avancer le chantier.",
        body: "Le prix d'un changement, la décision que vous attendez, la visite finale. Les mots sont enregistrés : ajoutez les détails et envoyez.",
        shows: "Trois réponses enregistrées écrites pour un entrepreneur",
      },
    ],
    points: [
      {
        title: "Un prix qu'ils peuvent accepter",
        body: "Envoyez le montant avec un lien. Le propriétaire l'ouvre et accepte à son nom.",
      },
      {
        title: "Cochez ce qui est réglé",
        body: "Marquez un texto comme terminé, et il est barré. Tout le monde voit qui l'a fait et quand.",
      },
      {
        title: "Les sous-traitants écrivent au même numéro",
        body: "L'électricien demande quand commencer. Donnez la question à la personne qui mène cette partie du chantier.",
      },
      {
        title: "Des photos d'avant le gypse",
        body: "Les tuyaux, les fils, la charpente modifiée. Chaque photo reste dans la conversation du propriétaire, avec sa date.",
      },
    ],
    questions: [
      {
        q: "Et si un propriétaire dit qu'il n'a jamais approuvé ?",
        a: "Ouvrez la conversation. La demande, votre prix et son oui y sont, avec la date et l'heure. Le patron peut tout enregistrer en une seule page et la lui envoyer.",
      },
      {
        q: "Les sous-traitants peuvent-ils lire ce que le propriétaire écrit ?",
        a: "Non. Un sous-traitant écrit à votre numéro comme n'importe qui et reçoit seulement vos réponses. Seules les personnes que vous ajoutez à Loonext lisent les conversations.",
      },
      {
        q: "Est-ce que ça remplace notre logiciel d'estimation ?",
        a: "Non. Vous pouvez envoyer un prix pour une job, mais il n'y a ni estimation détaillée ni facture.",
      },
    ],
  },
};

const CONTRACTORS_COPY = { en: contractorsEn, "fr-CA": contractorsFr } as const;

export type ContractorsCopy = typeof contractorsEn | typeof contractorsFr;

export function contractorsCopy(locale: MarketingLocale = "en"): ContractorsCopy {
  return CONTRACTORS_COPY[locale] ?? contractorsEn;
}
