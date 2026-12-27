import type { Translated } from "../translated";

import type { MarketingLocale } from "./footer";
import type { PageWords } from "./public-page";

/** What the pictures on /for/cleaners say: a regular client's conversation, and three saved replies. */
export const cleanersEn = {
  metaTitle: "Texting software for cleaning companies",
  metaDescription:
    "A business number for your cleaning team: access notes, reschedules and add-ons on one timeline the whole crew can see. Texts, calls and voicemail, one flat monthly price, {claim}.",
  scriptInbound: "Thanks for taking my call. We're away Friday, so the key will be under the mat. The door code stopped working. And could we move Friday's clean to Monday?",
  scriptNote: "Saving the key note to her contact. Rosa, your Friday just opened up. Can you and Ana take her Monday between 10 and noon?",
  scriptReply: "Hi Nadia, Monday's no problem. Ana and I will be there between 10 and noon, and we'll text you when we've locked up. Anything you want us to focus on?",
  scriptConfirm: "Perfect. Just the oven if you have time. Thank you!",
  replyVisitName: "Visit confirmation",
  replyVisitText: "Hi! We're coming to clean tomorrow between 10 and noon. Text us here if anything's changed.",
  replyAddOnName: "Add-on offer",
  replyAddOnText: "We have a little extra time this visit. Want us to do the oven or the inside of the windows? It's $40 on top of the usual.",
  replyDoneName: "All done",
  replyDoneText: "All finished and locked up. If anything's not quite right, text us here and we'll come back to it.",
} as const;

export const cleanersFr: Translated<typeof cleanersEn> = {
  metaTitle: "Logiciel de textos pour entreprises de ménage",
  metaDescription:
    "Une seule ligne d'affaires pour votre équipe de ménage : les notes d'accès, les changements d'horaire et les extras sur une seule ligne du temps que toute l'équipe voit. Textos, appels et messagerie vocale, un seul prix mensuel fixe, {claim}.",
  scriptInbound: "Merci d'avoir pris mon appel. On est partis vendredi, alors la clé sera sous le paillasson. Le code de la porte ne marche plus. Et est-ce qu'on pourrait remettre le ménage de vendredi à lundi ?",
  scriptNote: "Je note la clé dans sa fiche. Rosa, ton vendredi vient de se libérer. Est-ce que toi et Ana pouvez la prendre lundi entre 10 h et midi ?",
  scriptReply: "Bonjour Nadia, lundi, aucun problème. Ana et moi serons là entre 10 h et midi, et on vous écrit une fois la porte barrée. Voulez-vous qu'on s'attarde à quelque chose ?",
  scriptConfirm: "Parfait. Juste le four si vous avez le temps. Merci !",
  replyVisitName: "Confirmation de visite",
  replyVisitText: "Bonjour ! On vient faire le ménage demain entre 10 h et midi. Écrivez-nous ici si quelque chose a changé.",
  replyAddOnName: "Proposition d'extra",
  replyAddOnText: "On a un peu de temps de plus cette fois-ci. Voulez-vous qu'on fasse le four ou l'intérieur des fenêtres ? C'est 40 $ de plus que d'habitude.",
  replyDoneName: "Terminé",
  replyDoneText: "Tout est fini et la porte est barrée. Si quelque chose ne va pas, écrivez-nous ici et on va s'en occuper.",
};

export const CLEANERS_WORDS: Record<MarketingLocale, PageWords> = {
  en: {
    title: "The whole team knows how to get in.",
    line: "Clients text or call one number about keys, alarm codes and changed days. Every cleaner sees it before they reach the door.",
    shows: "A conversation with a regular client: an answered call, a key under the mat at 5:56 PM, and Friday's clean moved to Monday",
    parts: [
      {
        title: "Confirm tomorrow's cleans tonight.",
        body: "Write the confirmation once, then pick it from the list for each home on tomorrow's route. The oven offer and the goodbye text are saved there too.",
        shows: "Three saved replies written for a cleaning company",
      },
    ],
    points: [
      {
        title: "Weekly cleans book themselves",
        body: "Book Tuesday's clean, set it to repeat, and the ones after it are booked too. Same cleaner, same time.",
      },
      {
        title: "Cover a sick day",
        body: "Give all of somebody's visits to another cleaner in one go. The times stay the same.",
      },
      {
        title: "Notes clients never see",
        body: "The cat that runs out, the marble that can't take vinegar. Write it on the client's page, and whoever covers the shift reads it.",
      },
      {
        title: "Personal numbers stay private",
        body: "Your cleaners answer from their own phones, and clients only see the business number.",
      },
    ],
    questions: [
      {
        q: "A client skips a week. Do we book everything again?",
        a: "No. Move or remove that one visit, and the later ones stay where they are.",
      },
      {
        q: "Do clients get a reminder before we come?",
        a: "Yes, if you turn it on. They get a text the day before and reply C to confirm. You see their answer in the conversation.",
      },
    ],
  },
  "fr-CA": {
    title: "Toute l'équipe sait comment entrer.",
    line: "Vos clients écrivent ou appellent à un seul numéro pour les clés, les codes d'alarme et les changements de jour. Chacun le voit avant d'arriver à la porte.",
    shows: "Une conversation avec une cliente régulière : un appel pris, une clé sous le paillasson à 17 h 56 et le ménage de vendredi remis à lundi",
    parts: [
      {
        title: "Confirmez ce soir les ménages de demain.",
        body: "Écrivez la confirmation une fois, puis choisissez-la dans la liste pour chaque maison de la tournée. L'offre pour le four et le texto de départ y sont aussi.",
        shows: "Trois réponses enregistrées écrites pour une entreprise de ménage",
      },
    ],
    points: [
      {
        title: "Les ménages réguliers se réservent seuls",
        body: "Planifiez le ménage du mardi, faites-le répéter, et les suivants sont réservés aussi. Même personne, même heure.",
      },
      {
        title: "Un employé malade est vite remplacé",
        body: "Donnez toutes ses visites à quelqu'un d'autre d'un seul coup. Les heures ne changent pas.",
      },
      {
        title: "Des notes que le client ne voit pas",
        body: "Le chat qui se sauve, le marbre qui ne supporte pas le vinaigre. Écrivez-le sur la fiche du client, et la personne de remplacement le voit.",
      },
      {
        title: "Les numéros personnels restent privés",
        body: "Vos employés répondent de leur propre téléphone, et les clients voient seulement le numéro de l'entreprise.",
      },
    ],
    questions: [
      {
        q: "Une cliente saute une semaine. Faut-il tout réserver de nouveau ?",
        a: "Non. Déplacez ou retirez cette visite-là, et les suivantes restent en place.",
      },
      {
        q: "Les clients reçoivent-ils un rappel avant notre visite ?",
        a: "Oui, si vous l'activez. Ils reçoivent un texto la veille et répondent C pour confirmer. Vous voyez leur réponse dans la conversation.",
      },
    ],
  },
};

const CLEANERS_COPY = { en: cleanersEn, "fr-CA": cleanersFr } as const;

export type CleanersCopy = typeof cleanersEn | typeof cleanersFr;

export function cleanersCopy(locale: MarketingLocale = "en"): CleanersCopy {
  return CLEANERS_COPY[locale] ?? cleanersEn;
}
