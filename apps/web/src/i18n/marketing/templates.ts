import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/**
 * What the pictures on /features/templates-and-tags say. The tag has the name
 * the app gives it, in each language, so people find it.
 */
export const templatesEn = {
  metaTitle: "Saved replies and tags that match how you sell",
  metaDescription:
    "Write your on-my-way and quote-follow-up texts once, send them in two taps with the / shortcut. Tag conversations quote sent, scheduled, won. Mark texts done in the conversation.",
  visualOnMyWay: "On my way",
  visualOnMyWayBody:
    "On my way. We should be with you in about 20 minutes.",
  visualPhoto: "Photo request",
  visualPhotoBody:
    "Can you text us a photo of the problem, and one of the space around it?",
  visualFollowUp: "Quote follow-up",
  visualFollowUpBody:
    "Just checking you received our quote. Any questions, text us here.",
  tagQuoteSent: "Quote sent",
  tagHeater: "You: Here's the quote for the water heater swap",
  tagBathroom: "You: The quote for the upstairs bathroom is ready",
  tagSink: "You: Replacing the kitchen sink comes to $240",
  tagTuesday: "Tue",
  tagFriday: "Fri",
} as const;

export const templatesFr: Translated<typeof templatesEn> = {
  metaTitle: "Réponses enregistrées et étiquettes qui suivent votre façon de vendre",
  metaDescription:
    "Écrivez une fois vos textos « en route » et vos relances de soumission, envoyez-les en deux touches avec le raccourci /. Étiquetez les conversations soumission envoyée, planifié, gagné. Marquez les textos comme terminés dans le fil.",
  visualOnMyWay: "En route",
  visualOnMyWayBody:
    "On est en route. On devrait être chez vous dans une vingtaine de minutes.",
  visualPhoto: "Demande de photo",
  visualPhotoBody:
    "Pouvez-vous nous envoyer une photo du problème, et une de l'espace autour ?",
  visualFollowUp: "Relance de soumission",
  visualFollowUpBody:
    "Avez-vous bien reçu notre soumission ? Si vous avez des questions, écrivez-nous ici.",
  tagQuoteSent: "Soumission envoyée",
  tagHeater: "Vous : Voici la soumission pour le chauffe-eau",
  tagBathroom: "Vous : La soumission pour la salle de bain est prête",
  tagSink: "Vous : Changer l'évier de la cuisine coûterait 240 $",
  tagTuesday: "mar.",
  tagFriday: "ven.",
};

export const TEMPLATES_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Stop retyping the same five texts.",
    line: "Save your on-my-way, your quote follow-up and your booking text once. Anyone on the crew sends them in two taps.",
    shows: "Three saved replies above the message box, with the first one picked",
    parts: [
      {
        title: "Track quotes with tags.",
        body: "Tag a conversation Quote sent. On Monday, filter by that tag and see everyone who hasn't answered. Rename the tags or add your own.",
        shows: "Three conversations tagged Quote sent",
      },
    ],
    points: [
      {
        title: "The name fills itself in",
        body: "Write a reply once, and each customer reads it with their own name.",
      },
      {
        title: "One list for the crew",
        body: "Everyone sends from the same saved replies, so your business sounds like one business.",
      },
    ],
    questions: [
      {
        q: "Can I change a saved reply before it goes?",
        a: "Yes. It drops into the message box, and you change what you like before you press Send.",
      },
      {
        q: "Does Loonext ever text a customer by itself?",
        a: "Yes: a rating question after a job and a reply to URGENT, unless you switch them off. A reply while you're closed, a text after a missed call and reminders start off.",
      },
    ],
  },
  "fr-CA": {
    title: "Arrêtez de retaper les cinq mêmes textos.",
    line: "Enregistrez une fois votre « en route », votre relance de soumission et votre texto de rendez-vous. Toute l'équipe les envoie en deux touches.",
    shows: "Trois réponses enregistrées au-dessus du champ de message, la première choisie",
    parts: [
      {
        title: "Suivez vos soumissions avec des étiquettes.",
        body: "Mettez l'étiquette Soumission envoyée sur une conversation. Le lundi, filtrez par cette étiquette pour voir qui n'a pas répondu. Renommez les étiquettes ou ajoutez les vôtres.",
        shows: "Trois conversations étiquetées Soumission envoyée",
      },
    ],
    points: [
      {
        title: "Le nom se remplit tout seul",
        body: "Écrivez une réponse une fois, et chaque client la lit avec son propre nom.",
      },
      {
        title: "Une seule liste pour l'équipe",
        body: "Tout le monde envoie les mêmes réponses enregistrées, et votre entreprise parle d'une seule voix.",
      },
    ],
    questions: [
      {
        q: "Puis-je modifier une réponse enregistrée avant de l'envoyer ?",
        a: "Oui. Elle se place dans le champ de message, et vous changez ce que vous voulez avant de toucher Envoyer.",
      },
      {
        q: "Est-ce que Loonext écrit parfois tout seul à un client ?",
        a: "Oui : une question après un travail et une réponse à URGENT, sauf si vous les désactivez. La réponse quand vous êtes fermés, le texto après un appel manqué et les rappels sont désactivés au départ.",
      },
    ],
  },
};

const TEMPLATES_COPY = {
  en: templatesEn,
  "fr-CA": templatesFr,
} as const;

export type TemplatesCopy = typeof templatesEn | typeof templatesFr;

export function templatesCopy(locale: MarketingLocale = "en"): TemplatesCopy {
  return TEMPLATES_COPY[locale] ?? templatesEn;
}
