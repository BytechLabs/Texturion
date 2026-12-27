import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/plumbers say: one evening's conversation, and three saved replies. */
export const plumbersEn = {
  metaTitle: "Texting software for plumbers",
  metaDescription:
    "A business number for your plumbing crew: customers text photos or call, anyone on the team answers, nothing gets missed. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptTextBack:
    "Sorry we missed your call, this is Reyes Plumbing. Text us right here and someone will get back to you tonight.",
  scriptInbound:
    "Hey, our basement floor drain is backing up when the washing machine runs. How soon could someone look at it?",
  scriptPhotoLabel: "Backed-up floor drain",
  scriptNote:
    "Second backup on that street this month. Dale, bring the auger and the camera",
  scriptQuote:
    "Hi Marcus, Dale from Reyes Plumbing. From your photo that looks like a main line clog, we can be there tomorrow at 8am. It's $180 for the auger service, and we'll quote anything bigger before touching it. Want the 8am?",
  scriptBooked: "Booked. See you at 8",
  replyOnMyWayName: "On my way",
  replyOnMyWayText: "On my way. Should be with you in about 20 minutes.",
  replyPhotoName: "Photo request",
  replyPhotoText:
    "Can you text us a photo of the problem, and one of the shutoff valve if you can find it? It helps us bring the right parts.",
  replyQuoteName: "Quote follow-up",
  replyQuoteText:
    "Hi, just checking you received our quote. Happy to answer any questions, and if the timing's not right, no pressure.",
} as const;

export const plumbersFr: Translated<typeof plumbersEn> = {
  metaTitle: "Logiciel de textos pour plombiers",
  metaDescription:
    "Une seule ligne d'affaires pour votre équipe de plomberie : les clients envoient des photos ou appellent, n'importe qui dans l'équipe répond, rien ne se perd. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptTextBack:
    "Désolés d'avoir manqué votre appel, ici Reyes Plumbing. Écrivez-nous ici même et quelqu'un vous reviendra ce soir.",
  scriptInbound:
    "Bonjour, notre drain de plancher de sous-sol refoule quand la laveuse fonctionne. Dans combien de temps quelqu'un pourrait regarder ça ?",
  scriptPhotoLabel: "Drain de plancher qui refoule",
  scriptNote:
    "Deuxième refoulement sur cette rue ce mois-ci. Dale, apporte la tarière et la caméra",
  scriptQuote:
    "Bonjour Marcus, Dale de Reyes Plumbing. D'après votre photo, ça ressemble à un bouchon dans la conduite principale ; on peut être là demain à 8 h. C'est 180 $ pour le service de tarière, et on soumissionne tout ce qui est plus gros avant d'y toucher. Vous voulez le 8 h ?",
  scriptBooked: "Réservé. On se voit à 8 h",
  replyOnMyWayName: "En route",
  replyOnMyWayText:
    "En route. On devrait être chez vous dans une vingtaine de minutes.",
  replyPhotoName: "Demande de photo",
  replyPhotoText:
    "Pouvez-vous nous envoyer une photo du problème, et une de la valve d'arrêt si vous la trouvez ? Ça nous aide à apporter les bonnes pièces.",
  replyQuoteName: "Relance de soumission",
  replyQuoteText:
    "Bonjour, je vérifie simplement que vous avez reçu notre soumission. Content de répondre à vos questions, et si le moment ne convient pas, aucune pression.",
};

export const PLUMBERS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "One inbox for the whole plumbing crew.",
    line: "Customers text a photo of the leak, or they call. It reaches every tech at once, and whoever is free answers.",
    shows:
      "A conversation about a backed-up basement drain: a missed call at 9 PM, a photo, a note to the crew, and a booking for 8 AM",
    parts: [
      {
        title: "Your usual texts, in two taps.",
        body: "On my way, send us a photo, did you get our quote. Save each one once, and the whole crew has it.",
        shows: "Three saved replies written for a plumber",
      },
    ],
    points: [
      {
        title: "See the job before you go",
        body: "A photo of the shutoff tells you which parts to bring, and it's free to receive.",
      },
      {
        title: "Follow up on quotes",
        body: "Tag the water heater swap Quote sent, and find it again on Monday.",
      },
      {
        title: "Nights are quiet",
        body: "Each person picks their own alerts, so only the tech on call hears the 9 PM text.",
      },
      {
        title: "The number stays yours",
        body: "When a tech moves on, the number and every conversation stay with the business.",
      },
    ],
    questions: [
      {
        q: "My techs aren't tech people. Will they use it?",
        a: "If they can text, they can use it. They open a link on their phone, add their name and choose a password.",
      },
      {
        q: "We're two guys and a van. Is it too much for us?",
        a: "No. It's one number, one list of conversations and your saved replies. Add the next person when you hire them.",
      },
    ],
  },
  "fr-CA": {
    title: "Une seule boîte pour toute l'équipe de plomberie.",
    line: "Les clients envoient une photo de la fuite, ou ils appellent. Chaque technicien le voit en même temps, et celui qui est libre répond.",
    shows:
      "Une conversation sur un drain de sous-sol qui refoule : un appel manqué à 21 h, une photo, une note à l'équipe et un rendez-vous à 8 h",
    parts: [
      {
        title: "Vos textos habituels, en deux touches.",
        body: "En route, envoyez-nous une photo, avez-vous reçu la soumission. Enregistrez chacun une fois, et toute l'équipe l'a.",
        shows: "Trois réponses enregistrées écrites pour un plombier",
      },
    ],
    points: [
      {
        title: "Voyez la job avant de partir",
        body: "Une photo de la valve d'arrêt vous dit quelles pièces apporter, et la recevoir est gratuit.",
      },
      {
        title: "Relancez vos soumissions",
        body: "Mettez l'étiquette Soumission envoyée sur le chauffe-eau, et retrouvez-le le lundi.",
      },
      {
        title: "Les soirées sont tranquilles",
        body: "Chacun choisit ses alertes : seul le technicien de garde entend le texto de 21 h.",
      },
      {
        title: "Le numéro reste à vous",
        body: "Quand un technicien part, le numéro et toutes les conversations restent à l'entreprise.",
      },
    ],
    questions: [
      {
        q: "Mes techniciens n'aiment pas la technologie. Vont-ils s'en servir ?",
        a: "S'ils savent texter, ils savent s'en servir. Ils ouvrent un lien sur leur téléphone, entrent leur nom et choisissent un mot de passe.",
      },
      {
        q: "On est deux gars et une camionnette. Est-ce trop pour nous ?",
        a: "Non. C'est un numéro, une liste de conversations et vos réponses enregistrées. Ajoutez la prochaine personne quand vous l'embauchez.",
      },
    ],
  },
};

const PLUMBERS_COPY = { en: plumbersEn, "fr-CA": plumbersFr } as const;

export type PlumbersCopy = typeof plumbersEn | typeof plumbersFr;

export function plumbersCopy(locale: MarketingLocale = "en"): PlumbersCopy {
  return PLUMBERS_COPY[locale] ?? plumbersEn;
}
