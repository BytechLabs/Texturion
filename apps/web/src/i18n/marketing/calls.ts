import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const callsEn = {
  metaTitle: "Calls and voicemail on your business number",
  metaDescription:
    "Incoming calls ring your whole crew in the app, so whoever is free answers. Missed callers leave a voicemail you can read, and get a text back if you turn it on. Included on every plan, at one flat price for the team.",
  example: "Shared inbox",
  answer: "Answer as {name}",
  pickedUp: "{name} answered",
  pickedUpStatus: "{name} answered. The other phones stopped ringing.",
  phone: "{name}’s phone",
  replay: "Try again",
  justNow: "Now",
  visualIncoming: "Incoming call",
  history: "A missed call from Maria and a call from Priya answered by Sam Rivera.",
} as const;

export const callsFr: Translated<typeof callsEn> = {
  metaTitle: "Appels et messagerie vocale sur votre numéro d'entreprise",
  metaDescription:
    "Les appels entrants sonnent chez toute votre équipe dans l'application, alors la personne libre répond. Si personne ne répond, le client laisse un message que vous pouvez lire et reçoit un texto, si vous l'activez. Inclus dans tous les forfaits, à un seul prix fixe pour l'équipe.",
  example: "Boîte partagée",
  answer: "{name} répond",
  pickedUp: "{name} a répondu",
  pickedUpStatus: "{name} a répondu. Les autres téléphones ne sonnent plus.",
  phone: "Téléphone de {name}",
  replay: "Réessayer",
  justNow: "À l’instant",
  visualIncoming: "Appel entrant",
  history: "La liste des appels reçus, passés et manqués, avec leur durée.",
};

export const CALLS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Team calling.",
    line: "A customer calls the number on your van. Every phone rings until someone picks up. Try answering as a teammate.",
    shows: "One example call from Ray Delgado on three teammates’ phones",
    parts: [
      {
        title: "See who picked up.",
        body: "The call shows up in everyone’s history with the name of the teammate who answered. You can check before calling back.",
        shows: "The team’s call history in Loonext",
      },
    ],
    points: [
      {
        title: "Read the voicemail",
        body: "When nobody can answer, the caller leaves a message, and you read it instead of listening.",
      },
      {
        title: "Text back a missed call",
        body: "Turn it on, and a caller nobody answered gets your text right away.",
      },
      {
        title: "Your cell number stays private",
        body: "You call customers from Loonext, and they see the business number.",
      },
      {
        title: "Hand the call over",
        body: "Transfer the call to a teammate who has Loonext open. The customer stays on the line.",
      },
    ],
    questions: [
      {
        q: "Does it ring my own phone?",
        a: "Yes, in Loonext, on every phone and computer where you're signed in. Allow notifications, and your phone tells you about a call while Loonext is closed. Calls don't forward to a cell number.",
      },
      {
        q: "What if two customers call at once?",
        a: "A number takes one call at a time. The second caller gets your voicemail.",
      },
      {
        q: "How many minutes do we get?",
        a: "The amount is in our fair use policy. It covers calls in and out, and ringing doesn't count.",
      },
      {
        q: "Are calls recorded?",
        a: "No. Only a voicemail is, because the caller chose to leave it.",
      },
    ],
  },
  "fr-CA": {
    title: "Appels en équipe.",
    line: "Un client compose le numéro sur votre camionnette. Tous les téléphones sonnent jusqu’à ce que quelqu’un réponde. Essayez avec un membre de l’équipe.",
    shows: "Un exemple d’appel de Ray Delgado sur les téléphones de trois collègues",
    parts: [
      {
        title: "Voyez qui a répondu.",
        body: "Le nom du collègue qui a répondu apparaît dans l’historique des appels de toute l’équipe. Vous pouvez le vérifier avant de rappeler.",
        shows: "L’historique des appels de l’équipe dans Loonext",
      },
    ],
    points: [
      {
        title: "Lisez le message vocal",
        body: "Quand personne ne peut répondre, le client laisse un message, et vous le lisez sans avoir à l'écouter.",
      },
      {
        title: "Un texto après un appel manqué",
        body: "Activez-le, et quand personne ne répond, le client reçoit votre texto tout de suite.",
      },
      {
        title: "Votre cellulaire reste privé",
        body: "Vous appelez vos clients dans Loonext, et ils voient le numéro de l'entreprise.",
      },
      {
        title: "Passez l'appel à un collègue",
        body: "Transférez l’appel à un collègue qui a Loonext ouvert. Le client reste en ligne.",
      },
    ],
    questions: [
      {
        q: "Est-ce que ça sonne sur mon propre téléphone ?",
        a: "Oui, dans Loonext, sur chaque téléphone et chaque ordinateur où vous êtes connecté. Autorisez les notifications, et votre téléphone vous avertit d'un appel même quand Loonext est fermé. Les appels ne sont pas renvoyés vers un numéro de cellulaire.",
      },
      {
        q: "Et si deux clients appellent en même temps ?",
        a: "Un numéro prend un appel à la fois. Le deuxième client tombe sur votre messagerie vocale.",
      },
      {
        q: "Combien de minutes avons-nous ?",
        a: "Le nombre est dans notre politique d'utilisation équitable. Il couvre les appels reçus et faits, et la sonnerie ne compte pas.",
      },
      {
        q: "Les appels sont-ils enregistrés ?",
        a: "Non. Seul un message vocal l'est, parce que la personne a choisi de le laisser.",
      },
    ],
  },
};

const CALLS_COPY = { en: callsEn, "fr-CA": callsFr } as const;

export type CallsCopy = typeof callsEn | typeof callsFr;

export function callsCopy(locale: MarketingLocale = "en"): CallsCopy {
  return CALLS_COPY[locale] ?? callsEn;
}
