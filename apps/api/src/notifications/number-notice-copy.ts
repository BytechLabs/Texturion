/** What the phone says when a number, or the US registration behind it, changes or needs somebody. */
import type { Locale } from "@loonext/shared";

export type NumberNoticeKind =
  | "registrationRejected"
  | "registrationSuspended"
  | "registrationReinstated"
  | "registrationReinstatedPaused"
  | "registrationCode"
  | "transferRejected"
  | "transferDate"
  | "transferTextingLate"
  | "transferCampaign"
  | "textingFailed"
  | "numberLeaving"
  | "numberLeft";

interface NoticeWords {
  title: string;
  body: string;
}

type NoticeCopy = Record<NumberNoticeKind, (number: string, date: string) => NoticeWords>;

const EN: NoticeCopy = {
  registrationRejected: () => ({
    title: "US texting needs a change",
    body: "The carriers sent your registration back. Open Loonext to fix it.",
  }),
  registrationSuspended: () => ({
    title: "Your US texts have stopped",
    body: "The carriers stopped them. We're sorting it out, and we'll tell you when they're back.",
  }),
  registrationReinstated: () => ({
    title: "Your US texts are back on",
    body: "The carriers cleared your registration. There's nothing you need to do.",
  }),
  registrationReinstatedPaused: () => ({
    title: "US texting is cleared again",
    body: "Texts send once you resume your plan.",
  }),
  registrationCode: () => ({
    title: "One step left for US texting",
    body: "Open Loonext and enter the code we texted you.",
  }),
  transferRejected: (number) => ({
    title: "Your number can't move yet",
    body: `Your old provider needs a change for ${number}. Open Loonext to fix it.`,
  }),
  transferDate: (number, date) => ({
    title: date === "" ? "Your number has a moving date" : `Your number moves on ${date}`,
    body: `${number} keeps working with your old provider until then.`,
  }),
  transferTextingLate: (number) => ({
    title: "Texting will take a little longer",
    body: `${number} has moved, but your old provider hasn't let its texting go. We're chasing them.`,
  }),
  transferCampaign: (number) => ({
    title: "One step left to start texting",
    body: `Ask your old texting provider to let go of ${number}.`,
  }),
  textingFailed: (number) => ({
    title: "We couldn't turn on texting",
    body: `Open Loonext to see what to do about ${number}.`,
  }),
  numberLeaving: (number) => ({
    title: "Somebody asked to move your number",
    body: `${number} may leave Loonext. If this wasn't you, write to us today.`,
  }),
  numberLeft: (number) => ({
    title: "Your number has left Loonext",
    body: `${number} is with another provider now. If this wasn't you, write to us today.`,
  }),
};

const FR: NoticeCopy = {
  registrationRejected: () => ({
    title: "Textos vers les É.-U. : à corriger",
    body: "Les fournisseurs ont renvoyé votre inscription. Ouvrez Loonext pour la corriger.",
  }),
  registrationSuspended: () => ({
    title: "Vos textos vers les É.-U. sont arrêtés",
    body: "Les fournisseurs les ont arrêtés. Nous nous en occupons et vous avertirons de leur retour.",
  }),
  registrationReinstated: () => ({
    title: "Vos textos vers les É.-U. repartent",
    body: "Les fournisseurs ont rétabli votre inscription. Vous n'avez rien à faire.",
  }),
  registrationReinstatedPaused: () => ({
    title: "Inscription américaine rétablie",
    body: "Les textos partiront à la reprise de votre forfait.",
  }),
  registrationCode: () => ({
    title: "Une étape reste pour les É.-U.",
    body: "Ouvrez Loonext et entrez le code reçu par texto.",
  }),
  transferRejected: (number) => ({
    title: "Votre numéro est bloqué en route",
    body: `Votre ancien fournisseur demande une correction pour ${number}. Ouvrez Loonext pour la faire.`,
  }),
  transferDate: (number, date) => ({
    title: date === "" ? "Date du transfert confirmée" : `Votre numéro arrive le ${date}`,
    body: `D'ici là, ${number} fonctionne toujours chez votre ancien fournisseur.`,
  }),
  transferTextingLate: (number) => ({
    title: "Les textos prendront plus de temps",
    body: `${number} est transféré, mais votre ancien fournisseur retient ses textos. Nous le relançons.`,
  }),
  transferCampaign: (number) => ({
    title: "Une étape reste avant de texter",
    body: `Demandez à votre ancien fournisseur de textos de libérer ${number}.`,
  }),
  textingFailed: (number) => ({
    title: "Les textos n'ont pas pu être activés",
    body: `Ouvrez Loonext pour voir quoi faire pour ${number}.`,
  }),
  numberLeaving: (number) => ({
    title: "On demande à transférer votre numéro",
    body: `${number} pourrait quitter Loonext. Si ce n'est pas vous, écrivez-nous aujourd'hui.`,
  }),
  numberLeft: (number) => ({
    title: "Votre numéro a quitté Loonext",
    body: `${number} est chez un autre fournisseur. Si ce n'est pas vous, écrivez-nous aujourd'hui.`,
  }),
};

const NUMBER_NOTICES: Record<Locale, NoticeCopy> = { en: EN, "fr-CA": FR };

/** The day a number moves, or "" when it isn't known. Carriers move numbers in the North American day, so UTC names the right date. */
export function dayOfMove(locale: Locale, day: string | null): string {
  const moment = day === null ? Number.NaN : Date.parse(day);
  return Number.isNaN(moment)
    ? ""
    : new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(moment);
}

/** `day` is when the number moves. */
export function numberNoticeWords(
  locale: Locale,
  kind: NumberNoticeKind,
  number = "",
  day: string | null = null,
): NoticeWords {
  return NUMBER_NOTICES[locale][kind](number, dayOfMove(locale, day));
}
