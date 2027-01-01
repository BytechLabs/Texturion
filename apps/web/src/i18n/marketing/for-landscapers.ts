import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/landscapers say: a locked gate in the morning, and three saved replies. */
export const landscapersEn = {
  metaTitle: "Texting software for landscapers",
  metaDescription:
    "A business number for your landscaping crew: quote from a photo, send weather reschedules down a whole route, and keep every gate code where the crew can see it. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptGateAsk: "Morning Diane, it's Greenline. The crew's at your side gate for the mowing and it's locked. Is there a code we should use?",
  scriptCodeReply: "So sorry! Code is 2580. While they're there, could you add the back beds this week? They're getting away from us.",
  scriptNote: "Saving 2580 to her contact so nobody's stuck at that gate again. Sofia, walk the back beds after the mow and price the cleanup",
  scriptReply: "We're in, thanks Diane. I'll look at the back beds after the mowing and text you a price this afternoon. If it works for you, we'll do them Thursday.",
  replyPhotoName: "Photo request",
  replyPhotoText: "Happy to price that. Can you text a few photos of the yard and the rough size?",
  replySeasonName: "Back for the season",
  replySeasonText: "It's almost mowing season. Want your lawn done every two weeks again this year? Reply yes and you're back on the list.",
  replyWeatherName: "Rain day",
  replyWeatherText: "It's raining, so we'll mow Wednesday, not Tuesday. Let us know if that doesn't work.",
} as const;

export const landscapersFr: Translated<typeof landscapersEn> = {
  metaTitle: "Logiciel de textos pour paysagistes",
  metaDescription:
    "Une seule ligne d'affaires pour votre équipe de paysagement : soumissionnez à partir d'une photo, envoyez les reports pour la météo à toute une tournée, et gardez chaque code de barrière là où l'équipe le voit. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptGateAsk: "Bonjour Diane, ici Greenline. L'équipe est à votre barrière de côté pour la tonte et elle est verrouillée. Y a-t-il un code ?",
  scriptCodeReply: "Désolée ! Le code est 2580. Pendant qu'ils sont là, pourriez-vous ajouter les plates-bandes d'en arrière cette semaine ? On n'y arrive plus.",
  scriptNote: "J'enregistre le 2580 sur son contact pour que personne ne reste pris à cette barrière. Sofia, regarde les plates-bandes après la tonte et prépare un prix",
  scriptReply: "On est entrés, merci Diane. Je regarde les plates-bandes après la tonte et je vous écris un prix cet après-midi. Si ça vous convient, on les fait jeudi.",
  replyPhotoName: "Demande de photos",
  replyPhotoText: "Avec plaisir. Pouvez-vous nous envoyer quelques photos du terrain et sa grandeur approximative ? On vous revient avec un prix.",
  replySeasonName: "Retour pour la saison",
  replySeasonText: "La saison de la tonte approche. Voulez-vous qu'on revienne aux deux semaines cette année ? Répondez oui et vous êtes de retour sur la liste.",
  replyWeatherName: "Jour de pluie",
  replyWeatherText: "Il pleut, alors on passera tondre mercredi au lieu de mardi. Dites-nous si ça ne convient pas.",
};

export const LANDSCAPERS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "One number for every yard you look after.",
    line: "Customers text the gate code, a photo of the beds or one more job. Every crew sees it, and nobody waits in the driveway.",
    shows: "A conversation from a locked gate at 7:15 AM: a call nobody answered, the code by text, and a request to add the back beds",
    parts: [
      {
        title: "The texts you send every spring.",
        body: "Ask for photos of the yard, bring a customer back for the season, explain a rain day. Type them once in March, and pick them from a list all season.",
        shows: "Three saved replies written for a landscaper",
      },
    ],
    points: [
      {
        title: "Rain moves the whole day",
        body: "Move every visit to the next working day at once. Press Send, and customers who knew the old time get the new one.",
      },
      {
        title: "Price it from a photo",
        body: "Read the size of the job from your phone, and drive out only for the big ones.",
      },
      {
        title: "Show the finished yard",
        body: "Send a link to the before and after photos. The customer sees the work without being home.",
      },
      {
        title: "One customer, many addresses",
        body: "A property manager is one customer in your list, with every building's address on the same page.",
      },
    ],
    questions: [
      {
        q: "Can we text all our customers at once?",
        a: "No. Mass texts get a number blocked, so each text goes to one customer. Pick the saved reply, press Send, and go on to the next.",
      },
      {
        q: "What happens when our summer help leaves?",
        a: "You remove them, and they can't open your conversations any more. Their visits go to whoever you pick, at the same times.",
      },
    ],
  },
  "fr-CA": {
    title: "Un seul numéro pour tous vos terrains.",
    line: "Les clients envoient le code de la barrière, une photo des plates-bandes ou une job de plus. Chaque équipe le voit, et personne n'attend dans l'entrée.",
    shows: "Une conversation devant une barrière verrouillée à 7 h 15 : un appel sans réponse, le code par texto et une demande pour les plates-bandes d'en arrière",
    parts: [
      {
        title: "Les textos que vous envoyez chaque printemps.",
        body: "Demandez des photos du terrain, ramenez un client pour la saison, annoncez un jour de pluie. Écrivez-les une fois en mars, puis choisissez-les dans une liste toute la saison.",
        shows: "Trois réponses enregistrées écrites pour un paysagiste",
      },
    ],
    points: [
      {
        title: "La pluie déplace toute la journée",
        body: "Remettez toutes les visites au prochain jour ouvrable d'un seul coup. Touchez ensuite Envoyer, et les clients qui connaissaient l'ancienne heure reçoivent la nouvelle par texto.",
      },
      {
        title: "Donnez un prix d'après une photo",
        body: "Voyez la grandeur de la job sur votre téléphone, et déplacez-vous seulement pour les grosses.",
      },
      {
        title: "Montrez le terrain fini",
        body: "Envoyez un lien vers les photos avant et après. Le client voit le travail sans être à la maison.",
      },
      {
        title: "Un client, plusieurs adresses",
        body: "Un gestionnaire d'immeubles est un seul client dans votre liste, avec l'adresse de chaque immeuble sur la même page.",
      },
    ],
    questions: [
      {
        q: "Peut-on écrire à tous nos clients en même temps ?",
        a: "Non. Les envois de masse font bloquer un numéro, alors chaque texto va à un seul client. Choisissez la réponse enregistrée, touchez Envoyer et passez au suivant.",
      },
      {
        q: "Que se passe-t-il quand nos employés d'été partent ?",
        a: "Vous les retirez, et ils ne peuvent plus ouvrir vos conversations. Leurs visites vont à la personne que vous choisissez, aux mêmes heures.",
      },
    ],
  },
};

const LANDSCAPERS_COPY = { en: landscapersEn, "fr-CA": landscapersFr } as const;

export type LandscapersCopy = typeof landscapersEn | typeof landscapersFr;

export function landscapersCopy(locale: MarketingLocale = "en"): LandscapersCopy {
  return LANDSCAPERS_COPY[locale] ?? landscapersEn;
}
