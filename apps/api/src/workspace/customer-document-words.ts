import type { Locale, mmsMediaKind } from "@loonext/shared";

export interface CustomerDocumentWords {
  title: (customer: string) => string;
  period: (first: string, last: string, timeZone: string) => string;
  nothing: string;
  automatic: (company: string) => string;
  voicemail: (transcript: string) => string;
  answered: (by: string | undefined) => string;
  wentToVoicemail: string;
  missed: string;
  called: string;
  undelivered: string;
  file: Record<ReturnType<typeof mmsMediaKind>, string>;
  photoMissing: string;
  tooMany: string;
  noDownloads: string;
  madeOn: (date: string) => string;
}

export const CUSTOMER_DOCUMENT_WORDS: Record<Locale, CustomerDocumentWords> = {
  en: {
    title: (customer) => `Texts and calls with ${customer}`,
    period: (first, last, timeZone) =>
      `${first === last ? first : `${first} to ${last}`}. Times are ${timeZone}.`,
    nothing: "No texts or calls on these dates.",
    automatic: (company) => `${company} (automatic)`,
    voicemail: (transcript) => `Left a voicemail: ${transcript}`,
    answered: (by) => (by ? `Called. ${by} answered.` : "Called. Answered."),
    wentToVoicemail: "Called. Went to voicemail.",
    missed: "Called. No answer.",
    called: "Called.",
    undelivered: "Not delivered",
    file: {
      image: "Photo",
      audio: "Recording",
      video: "Video",
      contact: "Contact card",
      calendar: "Calendar event",
      document: "Document",
      text: "Text file",
      file: "File",
    },
    photoMissing: "Photo that could not be loaded",
    tooMany: "Only the first 500 photos are shown. Choose shorter dates to see the rest.",
    noDownloads: "The photos are left out, because this workspace has used its downloads for this billing period.",
    madeOn: (date) => `Exported from Loonext on ${date}.`,
  },
  "fr-CA": {
    title: (customer) => `Textos et appels avec ${customer}`,
    period: (first, last, timeZone) =>
      `${first === last ? `Le ${first}` : `Du ${first} au ${last}`}. Fuseau horaire : ${timeZone}.`,
    nothing: "Aucun texto ni appel à ces dates.",
    automatic: (company) => `${company} (automatique)`,
    voicemail: (transcript) => `A laissé un message vocal : ${transcript}`,
    answered: (by) => (by ? `A appelé. ${by} a répondu.` : "A appelé. On a répondu."),
    wentToVoicemail: "A appelé. La messagerie vocale a répondu.",
    missed: "A appelé. Sans réponse.",
    called: "A appelé.",
    undelivered: "Non remis",
    file: {
      image: "Photo",
      audio: "Enregistrement",
      video: "Vidéo",
      contact: "Fiche de contact",
      calendar: "Événement de calendrier",
      document: "Document",
      text: "Fichier texte",
      file: "Fichier",
    },
    photoMissing: "Photo impossible à charger",
    tooMany: "Seules les 500 premières photos sont affichées. Choisissez des dates plus courtes pour voir les autres.",
    noDownloads: "Les photos ne sont pas incluses, car cet espace de travail a utilisé ses téléchargements pour cette période de facturation.",
    madeOn: (date) => `Exporté de Loonext le ${date}.`,
  },
};
