import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";

export const threadDemoEn = {
  statusNew: "New",
  delivered: "Delivered",
  internalNote: "Private note from {name}",
  voicemail: "Voicemail",
  statusOpen: "Open",
  statusWaiting: "Waiting",
  statusClosed: "Closed",

  callNoAnswer: "Called, no answer",
  callYouCalled: "You called",
  callLeftVoicemail: "Left a voicemail",
  callWentToVoicemail: "Call went to voicemail",
  callMissed: "Missed call",
  callAnswered: "Call answered",
  missedCallTextBack:
    "This customer called and no one picked up, so we texted them back",
} as const;

export const threadDemoFr: Translated<typeof threadDemoEn> = {
  statusNew: "Nouveau",
  delivered: "Livré",
  internalNote: "{name} a laissé une note privée",
  voicemail: "Message vocal",
  statusOpen: "Ouvert",
  statusWaiting: "En attente",
  statusClosed: "Fermé",

  callNoAnswer: "Appelé, sans réponse",
  callYouCalled: "Vous avez appelé",
  callLeftVoicemail: "A laissé un message vocal",
  callWentToVoicemail: "L'appel est allé à la messagerie vocale",
  callMissed: "Appel manqué",
  callAnswered: "Appel répondu",
  missedCallTextBack:
    "Ce client a appelé et personne n'a répondu, alors on lui a écrit en retour",
};

const THREAD_DEMO_COPY = {
  en: threadDemoEn,
  "fr-CA": threadDemoFr,
} as const;

export type ThreadDemoCopy = typeof threadDemoEn | typeof threadDemoFr;

export function threadDemoCopy(
  locale: MarketingLocale = "en",
): ThreadDemoCopy {
  return THREAD_DEMO_COPY[locale] ?? threadDemoEn;
}
