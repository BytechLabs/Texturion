import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const tasksEn = {
  metaTitle: "Turn a text or a call into a job",
  metaDescription:
    "Promote any customer message or call into a task with an owner, an address and a due date, still linked to what they said. See the crew's work in one list and book people in Planner. One flat price for the crew.",
} as const;

export const tasksFr: Translated<typeof tasksEn> = {
  metaTitle: "Transformez un texto ou un appel en travail",
  metaDescription:
    "Transformez n'importe quel message ou appel de client en tâche avec un responsable, une adresse et une échéance, toujours liée à ce qu'il a dit. Voyez le travail de l'équipe dans une seule liste et planifiez les personnes dans le Planificateur. Un seul prix fixe pour toute l'équipe.",
};

export const TASKS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Turn a text into a task.",
    line: "Hold the text, press Make a task, and choose who goes and when. What the customer wrote stays with it.",
    shows: "Maria asks about a faucet. The menu on her text offers Make a task.",
    parts: [
      {
        title: "See who goes where each day.",
        body: "Book one person or several. If somebody is off or already booked, the Planner says so.",
        shows: "Tuesday in the Planner. Dana has a snow clearing job and Sam is painting an upstairs hall.",
      },
    ],
    points: [
      {
        title: "Repeat visits book themselves",
        body: "Book the first Tuesday, and the next ones are booked with the same people at the same time.",
      },
      {
        title: "Quote it in the conversation",
        body: "Text the price. The customer opens it and accepts it, and your crew gets an alert.",
      },
      {
        title: "Photos stay with the task",
        body: "Add them as you work, then send the customer a link to see them.",
      },
      {
        title: "Directions for the day",
        body: "Open the day's stops in Google Maps, in the order they're booked.",
      },
    ],
    questions: [
      {
        q: "Can a phone call become a task too?",
        a: "Yes, an answered call or a voicemail, the same way.",
      },
      {
        q: "Does it do invoices or time sheets?",
        a: "No. Keep the program you use for those.",
      },
    ],
  },
  "fr-CA": {
    title: "Transformez un texto en tâche.",
    line: "Gardez le doigt sur le texto, touchez Créer une tâche, puis choisissez qui y va et quand. Ce que le client a écrit reste avec elle.",
    shows: "Maria pose une question sur un robinet. Le menu du texto permet de créer une tâche.",
    parts: [
      {
        title: "Voyez qui va où chaque jour.",
        body: "Planifiez une ou plusieurs personnes. Si quelqu'un est en congé ou déjà pris, le Planificateur vous le dit.",
        shows: "Dans le planificateur de lundi, Dana a vérifié le stock et Sam doit commander le chauffe-eau.",
      },
    ],
    points: [
      {
        title: "Les visites récurrentes se planifient seules",
        body: "Planifiez le premier mardi, et les suivants le sont aussi, avec les mêmes personnes à la même heure.",
      },
      {
        title: "La soumission dans la conversation",
        body: "Envoyez le prix par texto. Le client l'ouvre et l'accepte, et votre équipe reçoit une alerte.",
      },
      {
        title: "Les photos restent avec la tâche",
        body: "Ajoutez-les au fur et à mesure, puis envoyez au client un lien pour les voir.",
      },
      {
        title: "L'itinéraire de la journée",
        body: "Ouvrez les arrêts du jour dans Google Maps, dans l'ordre où ils sont planifiés.",
      },
    ],
    questions: [
      {
        q: "Un appel peut-il aussi devenir une tâche ?",
        a: "Oui, un appel pris ou un message vocal, de la même façon.",
      },
      {
        q: "Est-ce que ça fait les factures ou les feuilles de temps ?",
        a: "Non. Gardez le logiciel que vous utilisez pour ça.",
      },
    ],
  },
};
