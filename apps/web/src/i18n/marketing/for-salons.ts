import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/salons say: a client running late, and three saved replies. */
export const salonsEn = {
  metaTitle: "Texting software for salons",
  metaDescription:
    "A business number for the whole floor: confirm appointments, fill cancellations from the waitlist, and follow up after the big color. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptInbound: "So sorry, I'm stuck at work and running about 30 minutes late for my 11:30 color with Jess. Should I still come in?",
  scriptNote: "Jess has a cut at 12:30, so she can't wait. Maya's free from noon and has done Bri's color before",
  scriptReply: "Hi Bri, no stress, it's Maya. Jess is booked right after you, so I'll do your color at noon. Same service, same price, and I have the notes from your last visit. See you at 12?",
  scriptThanks: "You're a lifesaver. See you at 12!",
  replyWaitlistName: "Open spot",
  replyWaitlistText: "A 3 PM spot just opened up tomorrow. Want it? Text me back and it's yours.",
  replyConfirmName: "Appointment tomorrow",
  replyConfirmText: "Hi! See you tomorrow at 2 PM. Reply YES to confirm, or tell us if you need another time.",
  replyConsultName: "Photo of the look",
  replyConsultText: "Love that idea! Can you text a photo of the look, and one of your hair today? We'll tell you the time and the price.",
} as const;

export const salonsFr: Translated<typeof salonsEn> = {
  metaTitle: "Logiciel de textos pour salons de coiffure",
  metaDescription:
    "Une seule ligne d'affaires pour tout le plancher : confirmez les rendez-vous, remplissez les annulations à partir de la liste d'attente, et faites un suivi après la grosse coloration. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptInbound: "Désolée, je suis prise au travail et j'ai environ 30 minutes de retard pour ma coloration de 11 h 30 avec Jess. Est-ce que je viens quand même ?",
  scriptNote: "Jess a une coupe à 12 h 30, elle ne peut pas attendre. Maya est libre à partir de midi et a déjà fait la coloration de Bri",
  scriptReply: "Bonjour Bri, pas de stress, c'est Maya. Jess a une cliente juste après vous, alors je fais votre coloration à midi. Même service, même prix, et j'ai les notes de votre dernière visite. On se voit à midi ?",
  scriptThanks: "Vous me sauvez la vie. À midi !",
  replyWaitlistName: "Place libre",
  replyWaitlistText: "Une place vient de se libérer demain à 15 h. La voulez-vous ? Répondez-moi et elle est à vous.",
  replyConfirmName: "Rendez-vous demain",
  replyConfirmText: "Bonjour ! On vous attend demain à 14 h. Répondez OUI pour confirmer, ou dites-nous si vous préférez une autre heure.",
  replyConsultName: "Photo du look",
  replyConsultText: "J'adore l'idée ! Pouvez-vous nous envoyer une photo du look, et une de vos cheveux aujourd'hui ? On vous dira le temps et le prix.",
};

export const SALONS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Any stylist can answer for the salon.",
    line: "Clients text or call the salon, and it shows on every stylist's phone. Whoever has free hands answers, while you finish the foils.",
    shows: "A conversation at 11:20 AM: a client running late for her color, a note between stylists, and a new time at noon",
    parts: [
      {
        title: "Fill the chair when someone cancels.",
        body: "Your 3 PM isn't coming. Pick the saved offer and send it to a client who wanted that time.",
        shows: "Three saved replies written for a salon",
      },
    ],
    points: [
      {
        title: "The color formula is written down",
        body: "Keep the mix on the client's page. When Jess is away, Maya gets the same shade.",
      },
      {
        title: "Missed calls get a text",
        body: "Turn it on, and a caller you missed gets a text asking what they need.",
      },
      {
        title: "See the look first",
        body: "Clients send the picture they have in mind, so you book enough time and say the price before they sit down.",
      },
      {
        title: "An answer when you're closed",
        body: "Set your hours, turn it on and write the reply. Say when you open on Tuesday.",
      },
    ],
    questions: [
      {
        q: "Does it replace our booking app?",
        a: "No. Clients can't pick a time online here. They text or call, somebody on the floor answers, and you keep the app you use.",
      },
      {
        q: "Can each stylist find their own clients?",
        a: "Yes. Give a conversation to its stylist, and they find it under Mine. The rest of the salon still sees it and can help.",
      },
    ],
  },
  "fr-CA": {
    title: "Chaque styliste peut répondre pour le salon.",
    line: "Les clientes écrivent ou appellent au salon, et ça s'affiche sur le téléphone de chaque styliste. Celle qui a les mains libres répond, pendant que vous finissez les mèches.",
    shows: "Une conversation à 11 h 20 : une cliente en retard pour sa coloration, une note entre stylistes et une nouvelle heure à midi",
    parts: [
      {
        title: "Comblez les places annulées.",
        body: "Votre cliente de 15 h ne viendra pas. Choisissez l'offre enregistrée et envoyez-la à une cliente qui voulait cette heure.",
        shows: "Trois réponses enregistrées écrites pour un salon",
      },
    ],
    points: [
      {
        title: "La formule de couleur est notée",
        body: "Gardez le mélange sur la fiche de la cliente. Quand Jess est en congé, Maya obtient la même teinte.",
      },
      {
        title: "Un appel manqué reçoit un texto",
        body: "Activez-le, et si personne ne répond, la cliente reçoit un texto qui lui demande ce qu'elle veut.",
      },
      {
        title: "Voyez le look avant",
        body: "Les clientes envoient la photo de ce qu'elles veulent. Vous réservez assez de temps et vous dites le prix avant qu'elles s'assoient.",
      },
      {
        title: "Une réponse pendant votre congé",
        body: "Écrivez ce que les clientes reçoivent quand vous êtes fermés, comme l'heure d'ouverture du mardi.",
      },
    ],
    questions: [
      {
        q: "Est-ce que ça remplace notre application de réservation ?",
        a: "Non. Les clientes ne peuvent pas choisir une heure en ligne ici. Elles écrivent ou appellent, quelqu'un au salon répond, et vous gardez l'application que vous avez.",
      },
      {
        q: "Chaque styliste peut-elle trouver ses propres clientes ?",
        a: "Oui. Donnez une conversation à sa styliste, et elle la trouve sous « Les miennes ». Le reste du salon la voit encore et peut aider.",
      },
    ],
  },
};

const SALONS_COPY = { en: salonsEn, "fr-CA": salonsFr } as const;

export type SalonsCopy = typeof salonsEn | typeof salonsFr;

export function salonsCopy(locale: MarketingLocale = "en"): SalonsCopy {
  return SALONS_COPY[locale] ?? salonsEn;
}
