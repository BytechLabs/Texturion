import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /features/compliance say: a customer who texts STOP, and the question before a late text. */
export const complianceEn = {
  metaTitle: "Compliance built in: registration, opt-outs, consent",
  metaDescription:
    "We register your business with the US phone companies at signup, honor STOP instantly, and record consent with a name and a date. Helps you follow TCPA and CASL.",
  optOutSent:
    "Hi Jordan, it's Reyes Plumbing. Your next furnace check is due. Want to book it?",
  optOutEvent: "Opted out of texting",
  optOutBlocked:
    "This customer texted STOP. Only they can undo it, by texting START to your number.",
  quietPrompt: "It's 9:14 PM for this customer.",
  quietAsk: "Send anyway?",
  quietWait: "Wait",
  quietSend: "Send",
} as const;

export const complianceFr: Translated<typeof complianceEn> = {
  metaTitle: "La conformité intégrée : enregistrement, retraits, consentement",
  metaDescription:
    "Nous enregistrons votre entreprise auprès des compagnies de téléphone américaines à l'inscription, nous honorons ARRÊT et STOP instantanément, et nous consignons le consentement avec un nom et une date. Vous aide à respecter la LCAP et la TCPA.",
  optOutSent:
    "Bonjour Jordan, ici Reyes Plumbing. L'entretien de votre fournaise approche. Voulez-vous prendre rendez-vous ?",
  optOutEvent: "Désabonné des textos",
  optOutBlocked:
    "Ce client a texté STOP. Lui seul peut l'annuler, en textant START à votre numéro.",
  quietPrompt: "Il est 21 h 14 chez ce client.",
  quietAsk: "Envoyer quand même ?",
  quietWait: "Attendre",
  quietSend: "Envoyer",
};

export const COMPLIANCE_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Loonext helps you follow the texting rules.",
    line: "It blocks texts to customers who say stop, keeps a record of who agreed to hear from you, and asks before you text somebody late at night.",
    shows: "A customer texts STOP, and Loonext blocks every text to them after that",
    parts: [
      {
        title: "It asks before a late text.",
        body: "Write to somebody new between 8 PM and 8 AM, their time, and Loonext checks with you first. Replies go out at any hour.",
        shows: "Loonext says it is 9:14 PM for the customer and asks whether to send anyway",
      },
      {
        title: "You can show who agreed.",
        body: "A customer who texts or calls first is noted with the date. When you write first, Loonext notes who did and when.",
        shows: "Two customers, each with how and when they agreed to get texts",
      },
    ],
    points: [
      {
        title: "Stop in their own words",
        body: 'When a customer writes "please stop texting me", Loonext points it out, and one press blocks them.',
      },
      {
        title: "No reminders at night",
        body: "An automatic reminder never reaches a customer between 8 PM and 8 AM their time.",
      },
    ],
    questions: [
      {
        q: "Which words stop the texts?",
        a: "STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT and ARRET, with or without the accent. Your texts to that customer are blocked until they text START.",
      },
      {
        q: "Can we text all our customers at once?",
        a: "No. You text one customer at a time, and bought or rented lists aren't allowed.",
      },
      {
        q: "Does this make us legal?",
        a: {
          us: "No. It helps you follow the TCPA, the US law on texting. You still have to text only people who agreed, and only a lawyer can tell you if you've done enough.",
          ca: "No. It helps you follow CASL, Canada's anti-spam law. You still have to text only people who agreed, and only a lawyer can tell you if you've done enough.",
        },
      },
    ],
  },
  "fr-CA": {
    title: "Loonext vous aide à respecter les règles des textos.",
    line: "Il bloque les textos aux clients qui disent d'arrêter, garde une trace de qui a accepté d'en recevoir, et vous avertit avant un texto tard le soir.",
    shows: "Un client écrit STOP, et Loonext bloque ensuite tous les textos vers lui",
    parts: [
      {
        title: "Une question avant un texto tardif.",
        body: "Écrivez à quelqu'un de nouveau entre 20 h et 8 h, à son heure, et Loonext vous demande d'abord si vous êtes sûr. Les réponses partent à toute heure.",
        shows: "Loonext indique qu'il est 21 h 14 chez le client et demande s'il faut envoyer quand même",
      },
      {
        title: "Vous pouvez montrer qui a accepté.",
        body: "Un client qui écrit ou appelle en premier est noté avec la date. Quand vous écrivez en premier, Loonext note qui l'a fait et quand.",
        shows: "Deux clients, avec la façon et la date où chacun a accepté de recevoir des textos",
      },
    ],
    points: [
      {
        title: "Une demande d'arrêt dans leurs mots",
        body: "Quand un client écrit « arrêtez de me texter », Loonext vous le signale, et une touche suffit pour le bloquer.",
      },
      {
        title: "Aucun rappel la nuit",
        body: "Un rappel automatique n'arrive jamais chez un client entre 20 h et 8 h, à son heure.",
      },
    ],
    questions: [
      {
        q: "Quels mots arrêtent les textos ?",
        a: "ARRET, avec ou sans accent, STOP, STOPALL, UNSUBSCRIBE, CANCEL, END et QUIT. Vos textos à ce client sont bloqués jusqu'à ce qu'il écrive START.",
      },
      {
        q: "Peut-on écrire à tous nos clients d'un coup ?",
        a: "Non. Vous écrivez à un client à la fois, et les listes achetées ou louées sont interdites.",
      },
      {
        q: "Est-ce que ça nous rend conformes à la loi ?",
        a: {
          us: "Non. Loonext vous aide à respecter la TCPA, la loi américaine sur les textos. C'est à vous de n'écrire qu'aux gens qui ont accepté, et seul un avocat peut vous dire si vous en faites assez.",
          ca: "Non. Loonext vous aide à respecter la LCAP, la loi canadienne anti-pourriel. C'est à vous de n'écrire qu'aux gens qui ont accepté, et seul un avocat peut vous dire si vous en faites assez.",
        },
      },
    ],
  },
};

const COMPLIANCE_COPY = { en: complianceEn, "fr-CA": complianceFr } as const;

export type ComplianceCopy = typeof complianceEn | typeof complianceFr;

export function complianceCopy(locale: MarketingLocale = "en"): ComplianceCopy {
  return COMPLIANCE_COPY[locale] ?? complianceEn;
}
