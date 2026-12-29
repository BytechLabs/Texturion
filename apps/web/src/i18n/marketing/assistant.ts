import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

export const assistantEn = {
  metaTitle: "Lou, the AI agent for your service team",
  metaDescription:
    "Catch up on conversations, draft a customer reply and turn a text into a job with Lou, the AI agent included in every Loonext plan.",
  summary: "Lou’s catch-up",
  asked: "Karen’s water heater is leaking. She asks for a visit before 4 PM.",
  originalAsk: "The water heater’s leaking. Could you come before 4? I have to pick up the kids.",
  promised: "Sam can get there between 2 and 3 PM.",
  originalPromise: "Hi Karen, it’s Sam. I can stop by between 2 and 3 today.",
  open: "Karen asked for a call on the way.",
  originalOpen: "That works. Can you call when you’re on your way? I’ll put the dog inside.",
  askExample: "Lou, who’s free tomorrow?",
} as const;

export const assistantFr: Translated<typeof assistantEn> = {
  metaTitle: "Lou, l’agent IA de votre équipe de service",
  metaDescription:
    "Retrouvez le fil, préparez une réponse et créez une tâche à partir d’un texto avec Lou, l’agent IA inclus dans tous les forfaits Loonext.",
  summary: "Résumé de Lou",
  asked: "Le chauffe-eau de Karen coule. Elle demande une visite avant 16 h.",
  originalAsk: "Le chauffe-eau coule. Pourriez-vous venir avant 16 h? Je dois aller chercher les enfants.",
  promised: "Sam peut passer entre 14 h et 15 h.",
  originalPromise: "Bonjour Karen, c’est Sam. Je peux passer entre 14 h et 15 h aujourd’hui.",
  open: "Karen demande un appel avant l’arrivée.",
  originalOpen: "Parfait. Pouvez-vous m’appeler quand vous serez en route? Je vais rentrer le chien.",
  askExample: "Lou, qui est libre demain?",
};

export const ASSISTANT_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Lou, your AI agent.",
    line: "Lou catches you up on a conversation, drafts a reply and turns a customer’s text into a task. Included in both plans.",
    shows:
      "A sample conversation with Karen Mullins, summarized by Lou. Open a line to read the original message.",
    parts: [
      {
        title: "Tell Lou about your business.",
        body: "If you take emergency calls until 10 PM, put that in your business description. Lou can use it to draft a reply when someone asks how late you work.",
        shows: "The Lou page with a Springfield plumber’s business description and six features the team can turn on or off.",
      },
      {
        title: "What’s next for Lou?",
        body: "We’re building Ask Lou to help you plan the day. Lou will check your inbox and schedule, find customers still waiting for a reply and suggest what to do next.",
        shows: "An example of a question the team is developing Ask Lou to answer.",
      },
    ],
    points: [
      {
        title: "Reply to a customer",
        body: "Lou drafts a text using the conversation so far. Pick a reply and put it in your own words.",
      },
      {
        title: "Set up the job",
        body: "Turn a text into a task. Lou fills in the address and due date from the customer’s message.",
      },
      {
        title: "Leave a voice note",
        body: "After the call, say “Call ahead so Karen can bring the dog inside.” Lou writes it down for the crew.",
      },
    ],
    questions: [
      {
        q: "Are our messages used to train AI?",
        a: "No. Neither Loonext nor our AI provider uses your texts or voicemails for training.",
      },
      {
        q: "Can I choose which features to use?",
        a: "Yes. Each Lou feature has its own switch in Settings.",
      },
      {
        q: "Are there usage limits?",
        a: "Yes. Each feature has a monthly allowance. If you reach it, that feature pauses until the first of the next month. There’s no extra charge.",
      },
    ],
  },
  "fr-CA": {
    title: "Lou, votre agent IA.",
    line: "Lou résume la conversation, propose une réponse et transforme le texto d’un client en tâche. Les deux forfaits incluent Lou.",
    shows:
      "Un exemple de conversation avec Karen Mullins, résumé par Lou. Ouvrez une ligne pour lire le message d’origine.",
    parts: [
      {
        title: "Décrivez votre entreprise à Lou.",
        body: "Vous prenez les appels d’urgence jusqu’à 22 h? Indiquez-le dans la description de votre entreprise. Lou peut s’en servir pour préparer une réponse quand un client vous demande vos heures.",
        shows: "Les réglages de Lou montrent les six fonctions et les heures d’urgence d’une entreprise de plomberie.",
      },
      {
        title: "La prochaine étape pour Lou",
        body: "On travaille sur une fonction pour planifier la journée avec Lou. Lou pourra consulter vos échanges et votre horaire, repérer les clients qui attendent une réponse et proposer la suite.",
        shows: "Une question à laquelle Lou pourra répondre avec la fonction en cours de développement.",
      },
    ],
    points: [
      {
        title: "Répondre à un client",
        body: "Lou rédige des réponses à partir de la conversation. Choisissez-en une et adaptez-la à votre façon.",
      },
      {
        title: "Préparer le travail",
        body: "Créez une tâche à partir d’un texto. Lou y inscrit l’adresse et la date que le client a indiquées.",
      },
      {
        title: "Dicter une note",
        body: "Après l’appel, dictez « Appelle en route pour que Karen fasse entrer le chien. » Lou en fait une note pour l’équipe.",
      },
    ],
    questions: [
      {
        q: "Nos messages servent-ils à entraîner une IA?",
        a: "Non. Ni Loonext ni notre fournisseur d’IA n’utilisent vos textos ou vos messages vocaux à des fins d’entraînement.",
      },
      {
        q: "Peut-on choisir les fonctions à utiliser?",
        a: "Oui. Vous pouvez activer ou désactiver chaque fonction de Lou dans les paramètres.",
      },
      {
        q: "Y a-t-il des limites d’utilisation?",
        a: "Oui, une limite mensuelle par fonction. Une fois la limite atteinte, cette fonction est suspendue jusqu’au premier du mois suivant, sans frais supplémentaires.",
      },
    ],
  },
};

export function assistantCopy(locale: MarketingLocale = "en") {
  return locale === "fr-CA" ? assistantFr : assistantEn;
}
