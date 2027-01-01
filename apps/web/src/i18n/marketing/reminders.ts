import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the picture on /features/reminders says: a reminder and its answer in the conversation. */
export const remindersEn = {
  metaTitle: "Appointment reminder texts for booked jobs",
  metaDescription:
    "Schedule up to two reminder texts before a booked job and see customer confirmations in your shared Loonext inbox.",
  reminder:
    "Hi Alex, reminder that Reyes Plumbing is booked for Thursday at 10 AM. Reply C to confirm, or let us know if you need a different time.",
  confirmed: "They confirmed the appointment",
} as const;

export const remindersFr: Translated<typeof remindersEn> = {
  metaTitle: "Rappels par texto pour les rendez-vous planifiés",
  metaDescription:
    "Planifiez jusqu’à deux textos de rappel avant un rendez-vous et voyez les confirmations dans la boîte partagée de Loonext.",
  reminder:
    "Bonjour Alex, rappel : Reyes Plumbing est prévu chez vous jeudi à 10 h. Répondez C pour confirmer, ou dites-nous si un autre moment vous convient mieux.",
  confirmed: "Le client a confirmé le rendez-vous",
};

export const REMINDERS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Text customers before every visit.",
    line: "Loonext sends the reminder from your business number. The customer replies C to confirm, and the whole crew sees it.",
    shows:
      "A reminder text about Thursday at 10 AM, the customer's reply C, and a line saying the appointment is confirmed",
    parts: [
      {
        title: "Choose when to send reminders.",
        body: "In Automatic texts, turn on appointment reminders and write your message. Send up to two per visit, from two days to an hour before.",
        shows: "Automatic texts in Loonext. Appointment reminders are off until you turn them on.",
      },
    ],
    points: [
      {
        title: "You choose which jobs",
        body: "Reminders are on for a job that came from a customer's text or call. One switch on the task turns them off.",
      },
      {
        title: "Customers hear about changes",
        body: "Move a visit, and the text with the new time is written for you. It goes out when you press Send.",
      },
      {
        title: "Never at night",
        body: "A reminder that would land at night goes out earlier, by the customer's own clock.",
      },
    ],
    questions: [
      {
        q: "What if the customer needs another day?",
        a: "They write back like to any text, and your crew answers from the inbox. The next reminder waits until you send it.",
      },
      {
        q: "Do reminders go out by themselves?",
        a: "Yes, once you turn them on. Anyone who texted STOP gets none.",
      },
    ],
  },
  "fr-CA": {
    title: "Un texto au client avant chaque visite.",
    line: "Loonext envoie le rappel depuis votre numéro d'entreprise. Le client répond C pour confirmer, et toute l'équipe le voit.",
    shows:
      "Un rappel par texto pour jeudi à 10 h, la réponse C du client et une ligne qui dit que le rendez-vous est confirmé",
    parts: [
      {
        title: "Choisissez quand envoyer vos rappels.",
        body: "Dans Textos automatiques, activez les rappels de rendez-vous et rédigez votre message. Vous pouvez en envoyer deux par visite, de deux jours à une heure avant.",
        shows: "Dans les réglages des textos automatiques de Loonext, les rappels de rendez-vous sont désactivés par défaut.",
      },
    ],
    points: [
      {
        title: "Vous choisissez pour quels travaux",
        body: "Les rappels sont activés pour un travail qui vient d'un texto ou d'un appel du client. Un bouton sur la tâche les désactive.",
      },
      {
        title: "Les clients savent quand ça change",
        body: "Déplacez une visite, et le texto avec la nouvelle heure est déjà écrit. Il part quand vous touchez Envoyer.",
      },
      {
        title: "Jamais la nuit",
        body: "Un rappel qui tomberait la nuit part plus tôt, à l'heure du client.",
      },
    ],
    questions: [
      {
        q: "Et si le client veut un autre jour ?",
        a: "Il répond comme à n'importe quel texto, et votre équipe lui écrit depuis la boîte de réception. Le prochain rappel attend que vous l'envoyiez.",
      },
      {
        q: "Est-ce que les rappels partent tout seuls ?",
        a: "Oui, une fois que vous les avez activés. Une personne qui a répondu STOP n'en reçoit aucun.",
      },
    ],
  },
};

const REMINDERS_COPY = { en: remindersEn, "fr-CA": remindersFr } as const;

export type RemindersCopy = typeof remindersEn | typeof remindersFr;

export function remindersCopy(locale: MarketingLocale = "en"): RemindersCopy {
  return REMINDERS_COPY[locale] ?? remindersEn;
}
