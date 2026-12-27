import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/hvac say: a morning without heat, and three saved replies. */
export const hvacEn = {
  metaTitle: "Texting software for HVAC companies",
  metaDescription:
    "A business number for your HVAC crew: triage the cold-snap surge, read the fault before you dispatch, and keep install quotes from going cold. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptTextBack: "Sorry we missed your call, this is Northline Heating. The shop opens at 7. Text us right here and we'll get straight back to you.",
  scriptInbound: "Furnace has been off since last night and the thermostat says E4. The house is freezing. Can someone come today?",
  scriptPhotoLabel: "Thermostat error E4",
  scriptNote: "E4 on that model is almost always the blower capacitor. Tariq, bring the capacitor kit and a filter",
  scriptReply: "Morning Greg, Tariq from Northline Heating. That error usually points to the blower, and I have the part on the van. I can be there by 9. The diagnostic is $120 and it goes toward the repair. Okay to head over?",
  scriptConfirm: "Yes please, 9 works. We're bundling up till then",
  replySeasonName: "Tune-up season",
  replySeasonText: "It's Northline Heating. Want us to check your furnace before the cold comes? Text us a day that works and we'll book it.",
  replyFilterName: "Filter reminder",
  replyFilterText: "Time to change your furnace filter. Not sure of the size? Send us a photo of the old one.",
  replyBookingName: "Booked",
  replyBookingText: "You're booked for Tuesday between 8 and 10. We'll text you when the tech is on the way.",
} as const;

export const hvacFr: Translated<typeof hvacEn> = {
  metaTitle: "Logiciel de textos pour entreprises de CVCA",
  metaDescription:
    "Une seule ligne d'affaires pour votre équipe de CVCA : triez la pointe des grands froids, lisez le code d'erreur avant de répartir, et empêchez les soumissions d'installation de refroidir. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptTextBack: "Désolés d'avoir manqué votre appel, ici Northline Heating. L'atelier ouvre à 7 h. Écrivez-nous ici même et on vous revient tout de suite.",
  scriptInbound: "La fournaise est arrêtée depuis hier soir et le thermostat affiche E4. On gèle dans la maison. Est-ce que quelqu'un peut venir aujourd'hui ?",
  scriptPhotoLabel: "Erreur E4 au thermostat",
  scriptNote: "Un E4 sur ce modèle, c'est presque toujours le condensateur du ventilateur. Tariq, apporte les condensateurs et un filtre",
  scriptReply: "Bonjour Greg, Tariq de Northline Heating. Cette erreur vient d'habitude du ventilateur, et j'ai la pièce dans la camionnette. Je peux être là pour 9 h. Le diagnostic est de 120 $, déduit de la réparation. Je peux passer ?",
  scriptConfirm: "Oui s'il vous plaît, 9 h ça marche. On s'emmitoufle en attendant",
  replySeasonName: "Saison des entretiens",
  replySeasonText: "Ici Northline Heating. Voulez-vous qu'on vérifie votre fournaise avant les grands froids ? Écrivez-nous un jour qui vous convient et on le réserve.",
  replyFilterName: "Rappel de filtre",
  replyFilterText: "C'est le temps de changer le filtre de votre fournaise. Pas certain du format ? Envoyez-nous une photo de l'ancien.",
  replyBookingName: "C'est réservé",
  replyBookingText: "C'est réservé pour mardi entre 8 h et 10 h. On vous écrit quand le technicien est en route.",
};

export const HVAC_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "Know the fault before you send a van.",
    line: "Customers text a photo of the thermostat, or they call. The office reads the error code and sends the tech who has the part.",
    shows: "A conversation about a house without heat: a missed call at 6:46 AM, a photo of error E4, a note about the part, and a visit at 9",
    parts: [
      {
        title: "Book tune-ups before the first cold night.",
        body: "Save the tune-up text once, then send it to last year's customers one by one. The filter reminder is in the same list.",
        shows: "Three saved replies written for a heating company",
      },
    ],
    points: [
      {
        title: "URGENT alerts everyone",
        body: "When a customer's text starts with URGENT, the whole crew gets an alert, day or night.",
      },
      {
        title: "One tech for each call",
        body: "Give the no-heat text to the closest tech. The others see who has it, so two vans don't pull up.",
      },
      {
        title: "The model number stays on file",
        body: "Write the furnace model and the filter size on the customer's page. Next winter, nobody has to go down and look.",
      },
      {
        title: "Yearly visits come back",
        body: "Set a tune-up to repeat every year, and next year's visit is booked with the same tech.",
      },
    ],
    questions: [
      {
        q: "Who gets woken up by a call at 3 AM?",
        a: "You decide. Put one tech on call, and set calls after hours to ring only their phone. With nobody on call, you can send them to voicemail and read what the customer said.",
      },
      {
        q: "Can we keep the number on our vans?",
        a: "Yes, if it's a local US or Canadian number. Moving it here is free, and it keeps working while it moves.",
      },
    ],
  },
  "fr-CA": {
    title: "Sachez ce qui est brisé avant de partir.",
    line: "Les clients envoient une photo du thermostat, ou ils appellent. Le bureau lit le code d'erreur et envoie le technicien qui a la pièce.",
    shows: "Une conversation sur une maison sans chauffage : un appel manqué à 6 h 46, une photo de l'erreur E4, une note sur la pièce et une visite à 9 h",
    parts: [
      {
        title: "Réservez les entretiens avant les grands froids.",
        body: "Enregistrez le texto d'entretien une fois, puis envoyez-le un par un à vos clients de l'an dernier. Le rappel de filtre est dans la même liste.",
        shows: "Trois réponses enregistrées écrites pour une entreprise de chauffage",
      },
    ],
    points: [
      {
        title: "URGENCE alerte tout le monde",
        body: "Quand le texto d'un client commence par URGENCE, toute l'équipe reçoit une alerte, jour et nuit.",
      },
      {
        title: "Un technicien par appel",
        body: "Donnez la panne de chauffage au technicien le plus proche. Les autres voient qui s'en occupe, et une seule camionnette se déplace.",
      },
      {
        title: "Le modèle reste au dossier",
        body: "Écrivez le modèle de la fournaise et le format du filtre sur la fiche du client. L'hiver prochain, personne n'a à descendre voir.",
      },
      {
        title: "Les visites annuelles reviennent",
        body: "Faites répéter un entretien chaque année, et la visite de l'an prochain est réservée avec le même technicien.",
      },
    ],
    questions: [
      {
        q: "Qui se fait réveiller par un appel à 3 h du matin ?",
        a: "C'est vous qui décidez. Mettez un technicien de garde, et faites sonner seulement son téléphone après les heures. Si personne n'est de garde, les appels peuvent aller à la messagerie vocale, et vous lisez ce que le client a dit.",
      },
      {
        q: "Peut-on garder le numéro sur nos camionnettes ?",
        a: "Oui, si c'est un numéro local canadien ou américain. Le transférer est gratuit, et il fonctionne pendant tout le transfert.",
      },
    ],
  },
};

const HVAC_COPY = { en: hvacEn, "fr-CA": hvacFr } as const;

export type HvacCopy = typeof hvacEn | typeof hvacFr;

export function hvacCopy(locale: MarketingLocale = "en"): HvacCopy {
  return HVAC_COPY[locale] ?? hvacEn;
}
