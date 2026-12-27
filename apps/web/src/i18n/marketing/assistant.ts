import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /features/assistant say: a leaking water heater, three drafts, and the task made from it. */
export const assistantEn = {
  metaTitle: "Lou, the assistant that drafts and never sends",
  metaDescription:
    "Lou drafts replies for you to edit, writes voicemails down so you can read them, and fills in a job's address and due date from the customer's own words. A person always sends. Included on every plan.",
  visualIncoming:
    "Hi, my water heater is leaking all over the basement floor. Can somebody come today? I'm at 114 Bishop St.",
  visualDrafts: "Lou's drafts",
  visualDraftToday: "Yes, we can come today. What time suits you?",
  visualDraftPhoto:
    "Sorry to hear that. Can you shut off the water at the tank and text us a photo?",
  visualDraftLater: "Thanks for the address. We'll check our day and text you a time.",
  taskHeading: "New task",
  taskTitle: "Water heater leaking",
  taskDue: "Due today",
  taskAddress: "114 Bishop St",
  taskCreate: "Create task",
} as const;

export const assistantFr: Translated<typeof assistantEn> = {
  metaTitle: "Lou, l'adjoint qui rédige et n'envoie jamais",
  metaDescription:
    "Lou rédige des réponses que vous modifiez, écrit les messages vocaux pour que vous puissiez les lire, et remplit l'adresse et l'échéance d'un travail à partir des mots mêmes du client. Une personne envoie toujours. Inclus dans tous les forfaits.",
  visualIncoming:
    "Bonjour, mon chauffe-eau coule partout sur le plancher du sous-sol. Quelqu'un peut passer aujourd'hui\u00A0? Je suis au 114, rue Bishop.",
  visualDrafts: "Les propositions de Lou",
  visualDraftToday: "Oui, on peut passer aujourd'hui. Quelle heure vous convient\u00A0?",
  visualDraftPhoto:
    "Désolé d'apprendre ça. Pouvez-vous fermer l'eau au réservoir et nous envoyer une photo\u00A0?",
  visualDraftLater:
    "Merci pour l'adresse. On regarde notre journée et on vous revient avec une heure.",
  taskHeading: "Nouvelle tâche",
  taskTitle: "Chauffe-eau qui coule",
  taskDue: "Échéance : aujourd'hui",
  taskAddress: "114, rue Bishop",
  taskCreate: "Créer la tâche",
};

export const ASSISTANT_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Lou writes the reply. You press Send.",
    line: "Lou is the assistant inside Loonext. It drafts your texts and writes things down for you. Nothing it writes reaches a customer until somebody on your crew sends it.",
    shows: "A customer's text about a leaking water heater, and three replies Lou wrote for you to choose from",
    parts: [
      {
        title: "The address is already filled in.",
        body: "Make a task from a text, and Lou copies in the address and the day the customer wrote. You check it and save.",
        shows: "A new task with the day, the customer and the address filled in",
      },
    ],
    points: [
      {
        title: "Read your voicemails",
        body: "Lou writes out what the caller said, so you can read it on a noisy job.",
      },
      {
        title: "Catch up on a long conversation",
        body: "Lou lists what the customer asked, what your crew said and what is still open.",
      },
      {
        title: "Say your notes after a call",
        body: "Tell Lou what happened, and it types the note. It records only you.",
      },
      {
        title: "Switch off what you don't want",
        body: "Each of these has its own switch.",
      },
    ],
    questions: [
      {
        q: "Does Lou know what we do?",
        a: 'Only what you tell it. Write one sentence, such as "We paint houses in Calgary", and Lou uses it in its drafts. Without it, Lou never says what you offer.',
      },
      {
        q: "Do our messages train an AI?",
        a: "No. We don't use your texts or voicemails to train anything, and neither does Cloudflare, the company that runs Lou's AI for us.",
      },
      {
        q: "Is there a limit?",
        a: "Yes, a monthly one for each thing Lou does. If you reach one, that part stops until the 1st and you pay nothing more.",
      },
    ],
  },
  "fr-CA": {
    title: "Lou rédige la réponse. Vous l'envoyez.",
    line: "Lou est l'adjoint intégré à Loonext. Il rédige vos textos et prend des notes pour vous. Rien de ce qu'il écrit n'arrive à un client avant que votre équipe l'envoie.",
    shows: "Le texto d'un client au sujet d'un chauffe-eau qui coule, et trois réponses de Lou au choix",
    parts: [
      {
        title: "L'adresse est déjà remplie.",
        body: "Créez une tâche à partir d'un texto, et Lou y met l'adresse et la date que le client a écrites. Vous vérifiez, puis vous enregistrez.",
        shows: "Une nouvelle tâche avec la date, le client et l'adresse déjà remplis",
      },
    ],
    points: [
      {
        title: "Lisez vos messages vocaux",
        body: "Lou met par écrit ce que la personne a dit. Vous le lisez même sur un chantier bruyant.",
      },
      {
        title: "Rattrapez une longue conversation",
        body: "Lou indique ce que le client a demandé, ce que l'équipe a répondu et ce qui reste à régler.",
      },
      {
        title: "Dictez vos notes après un appel",
        body: "Dites à Lou ce qui s'est passé, et il tape la note. Il n'enregistre que vous.",
      },
      {
        title: "Désactivez ce que vous ne voulez pas",
        body: "Chacune de ces fonctions a son propre interrupteur.",
      },
    ],
    questions: [
      {
        q: "Est-ce que Lou sait ce qu'on fait ?",
        a: "Seulement ce que vous lui dites. Écrivez une phrase, comme « Nous peignons des maisons à Calgary », et Lou s'en sert dans ses réponses. Sans elle, il ne dit jamais ce que vous offrez.",
      },
      {
        q: "Nos messages servent-ils à entraîner une IA ?",
        a: "Non. Nous n'utilisons ni vos textos ni vos messages vocaux pour entraîner quoi que ce soit, et Cloudflare, l'entreprise qui fait tourner l'IA de Lou pour nous, non plus.",
      },
      {
        q: "Y a-t-il une limite ?",
        a: "Oui, une par mois pour chaque fonction. Si vous l'atteignez, cette fonction s'arrête jusqu'au 1er, et vous ne payez rien de plus.",
      },
    ],
  },
};

const ASSISTANT_COPY = { en: assistantEn, "fr-CA": assistantFr } as const;

export type AssistantCopy = typeof assistantEn | typeof assistantFr;

export function assistantCopy(locale: MarketingLocale = "en"): AssistantCopy {
  return ASSISTANT_COPY[locale] ?? assistantEn;
}
