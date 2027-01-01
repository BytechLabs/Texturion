import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const templatesEn = {
  metaTitle: "Saved replies and tags that match how you sell",
  metaDescription:
    "Write your on-my-way and quote-follow-up texts once, send them in two taps with the / shortcut. Tag conversations quote sent, scheduled, won. Mark texts done in the conversation.",
} as const;

export const templatesFr: Translated<typeof templatesEn> = {
  metaTitle: "Réponses enregistrées et étiquettes qui suivent votre façon de vendre",
  metaDescription:
    "Écrivez une fois vos textos « en route » et vos relances de soumission, envoyez-les en deux touches avec le raccourci /. Étiquetez les conversations soumission envoyée, planifié, gagné. Marquez les textos comme terminés dans le fil.",
};

export const TEMPLATES_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Stop retyping the same five texts.",
    line: "Save your on-my-way, your quote follow-up and your booking text once. Anyone on the crew sends them in two taps.",
    shows: "The team selects “On my way” from three saved replies in Maria’s conversation.",
    parts: [
      {
        title: "Track quotes with tags.",
        body: "Tag a conversation Quote sent. On Monday, filter by that tag and see everyone who hasn't answered. Rename the tags or add your own.",
        shows: "The team’s saved replies and tags, including Quote sent, Scheduled and Won.",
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
        q: "Which texts go out automatically?",
        a: "Only replies to STOP and HELP are on by default. You can turn on replies to urgent messages and missed calls, after-hours replies, reminders and requests for a rating after a job.",
      },
    ],
  },
  "fr-CA": {
    title: "Arrêtez de retaper les cinq mêmes textos.",
    line: "Enregistrez une fois votre « en route », votre relance de soumission et votre texto de rendez-vous. Toute l'équipe les envoie en deux touches.",
    shows: "L’équipe choisit la réponse « En route » dans la conversation de Maria.",
    parts: [
      {
        title: "Suivez vos soumissions avec des étiquettes.",
        body: "Mettez l'étiquette Soumission envoyée sur une conversation. Le lundi, filtrez par cette étiquette pour voir qui n'a pas répondu. Renommez les étiquettes ou ajoutez les vôtres.",
        shows: "Les réponses enregistrées et les étiquettes de l’équipe, dont Soumission envoyée et Planifié.",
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
        q: "Quels textos sont envoyés automatiquement?",
        a: "Loonext répond à STOP et à HELP. Les autres textos automatiques sont désactivés au départ. Vous pouvez activer les réponses aux urgences et aux appels manqués, les messages d’absence, les rappels et les demandes d’évaluation après un travail.",
      },
    ],
  },
};
