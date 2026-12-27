import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the picture on /features/calls says: a call ringing, a voicemail written out, and a call a teammate took. */
export const callsEn = {
  metaTitle: "Calls and voicemail on your business number",
  metaDescription:
    "Incoming calls ring your whole crew in the app, so whoever is free answers. Missed callers leave a voicemail you can read, and get a text back if you turn it on. Included on every plan, at one flat price for the team.",
  visualIncoming: "Incoming call",
  visualAnswer: "Answer",
  visualDecline: "Decline",
  visualVoicemailTime: "8:52 AM",
  visualLeftVoicemail: "Left a voicemail",
  visualPlay: "Play voicemail (31s)",
  visualTranscript:
    "Hi, it's Ray over on Bishop Street. My hot water's gone and I've got family in Friday. Could somebody come out Thursday? Same number back, thanks.",
  visualAnsweredTime: "8:15 AM",
  visualAnsweredBy: "Answered by Dale",
} as const;

export const callsFr: Translated<typeof callsEn> = {
  metaTitle: "Appels et messagerie vocale sur votre numéro d'entreprise",
  metaDescription:
    "Les appels entrants sonnent chez toute votre équipe dans l'application, alors la personne libre répond. Si personne ne répond, le client laisse un message que vous pouvez lire et reçoit un texto, si vous l'activez. Inclus dans tous les forfaits, à un seul prix fixe pour l'équipe.",
  visualIncoming: "Appel entrant",
  visualAnswer: "Répondre",
  visualDecline: "Refuser",
  visualVoicemailTime: "8 h 52",
  visualLeftVoicemail: "A laissé un message vocal",
  visualPlay: "Écouter le message vocal (31 s)",
  visualTranscript:
    "Bonjour, c'est Ray, sur la rue Bishop. Je n'ai plus d'eau chaude et j'ai de la visite vendredi. Est-ce que quelqu'un pourrait passer jeudi ? Rappelez à ce numéro, merci.",
  visualAnsweredTime: "8 h 15",
  visualAnsweredBy: "Répondu par Dale",
};

export const CALLS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Your number rings the whole crew.",
    line: "A customer calls the number on your van, and Loonext rings for everyone. Whoever answers first takes the call.",
    shows: "A call ringing in Loonext, above a voicemail written out as text and a call a teammate answered",
    parts: [],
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
        body: "Pass a caller to a teammate without anybody dialing again.",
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
    title: "Votre numéro sonne chez toute l'équipe.",
    line: "Un client appelle le numéro sur votre camionnette, et Loonext sonne chez tout le monde. La première personne qui répond prend l'appel.",
    shows: "Un appel qui sonne dans Loonext, au-dessus d'un message vocal mis par écrit et d'un appel pris par un collègue",
    parts: [],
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
        body: "Le client n'a pas à recomposer.",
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
