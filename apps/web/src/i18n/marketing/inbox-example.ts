import type { MarketingLocale } from "./footer";

export type MessagePhoto = {
  of: "thermostat" | "drain";
  label: string;
};

type Exchange = {
  from: string;
  photo?: MessagePhoto;
  message: string;
  reply: string;
  note: string;
  handoff: string;
  recap: string;
};

export interface InboxWords {
  title: string;
  intro: string;
  tryInbox: string;
  showApp: string;
  desktop: string;
  phone: string;
  team: string;
  customer: string;
  teamShort: string;
  customerShort: string;
  inbox: string;
  example: string;
  business: string;
  answered: string;
  note: string;
  assigned: string;
  read: string;
  back: string;
  summary: string;
  lou: string;
  calling: string;
  more: string;
  tryIt: string;
  threads: Exchange[];
}

export const inboxExample: Record<MarketingLocale, InboxWords> = {
  en: {
    title: "Shared inbox.",
    intro:
      "See who picked up. Leave a private note. A teammate can text back from the same number.",
    tryInbox: "Try a handoff",
    showApp: "See the app",
    desktop: "Loonext on a computer. Sam’s note about the water heater sits above Maria’s texts and calls.",
    phone: "Maria’s conversation on a phone. A teammate has scheduled a text for 8 AM her time.",
    team: "Team inbox",
    customer: "Customer’s phone",
    teamShort: "Team",
    customerShort: "Customer",
    inbox: "Inbox",
    example: "Example inbox",
    business: "Park Home Services",
    answered: "Alex answered the call",
    note: "Private note from Alex",
    assigned: "Assigned to Sam",
    read: "Lou’s summary",
    back: "Conversation",
    summary: "Example summary",
    lou: "Meet Lou, your AI agent",
    calling: "How calls work",
    more: "Explore the shared inbox",
    tryIt: "Try it yourself",
    threads: [
      {
        from: "Robin Hill",
        photo: { of: "thermostat", label: "Thermostat showing E4" },
        message: "Here’s the code. Can you come today?",
        reply: "Thanks! I’ll see who’s nearby.",
        note: "Sam, use the side gate. The front steps are out.",
        handoff: "I’m nearby. Would 3 today work?",
        recap:
          "Robin sent a photo of the thermostat and asked for a visit today. Sam offered 3 PM and is waiting to hear back.",
      },
      {
        from: "Kai Martin",
        photo: { of: "drain", label: "Water pooling above a floor drain" },
        message: "It’s backing up again. Is tomorrow possible?",
        reply: "We can do tomorrow morning.",
        note: "Sam, take the short drain snake. It’s tight down there.",
        handoff: "I can be there between 8 and 9.",
        recap:
          "Kai’s drain is backing up again. The team offered a visit tomorrow morning between 8 and 9.",
      },
      {
        from: "Leah Davis",
        message: "I’m stuck at work. Could we move Friday’s service to Monday?",
        reply: "Sure, let’s find a time.",
        note: "Sam, you’re already on this street Monday morning.",
        handoff: "How about Monday at 11?",
        recap:
          "Leah asked to move Friday’s service to Monday. Sam suggested 11 AM. The new time is still open.",
      },
    ],
  },
  "fr-CA": {
    title: "Boîte partagée.",
    intro:
      "Voyez qui a répondu, laissez une note privée et passez le relais sans changer de numéro.",
    tryInbox: "Essayer le relais",
    showApp: "Voir l’app",
    desktop: "Sur l’ordinateur, la note de Sam sur le chauffe-eau précède les appels et textos de Maria.",
    phone: "Sur le téléphone, un membre de l’équipe ajoute une note privée à la conversation de Maria.",
    team: "Votre équipe",
    customer: "Téléphone du client",
    teamShort: "Équipe",
    customerShort: "Client",
    inbox: "Boîte",
    example: "Exemple de boîte",
    business: "Services du Parc",
    answered: "Alex a pris l’appel",
    note: "Note privée d’Alex",
    assigned: "Assignée à Sam",
    read: "Résumé de Lou",
    back: "Conversation",
    summary: "Exemple de résumé",
    lou: "Découvrir Lou, votre agent IA",
    calling: "Les appels en équipe",
    more: "Explorer la boîte partagée",
    tryIt: "Essayez par vous-même",
    threads: [
      {
        from: "Robin Hill",
        photo: { of: "thermostat", label: "Thermostat affichant E4" },
        message: "Voici le code. Pouvez-vous passer aujourd’hui?",
        reply: "Merci! Je vérifie qui est près de chez vous.",
        note: "Sam, passe par le côté. Le perron est en travaux.",
        handoff: "Je suis à côté. Vers 15 h, ça vous va?",
        recap:
          "Robin a envoyé une photo du thermostat et demande une visite aujourd’hui. Sam propose 15 h et attend la réponse.",
      },
      {
        from: "Kai Martin",
        photo: { of: "drain", label: "Eau qui s’accumule au-dessus du drain" },
        message: "Le drain refoule encore. Pourriez-vous passer demain?",
        reply: "On peut passer demain matin.",
        note: "Sam, prends le petit furet. Il y a peu de place.",
        handoff: "Je peux passer entre 8 h et 9 h.",
        recap: "Le drain de Kai refoule encore. L’équipe propose de passer demain matin entre 8 h et 9 h.",
      },
      {
        from: "Leah Davis",
        message: "Je dois travailler vendredi. On peut déplacer l’entretien à lundi?",
        reply: "Oui, je regarde les disponibilités.",
        note: "Sam, tu seras déjà sur cette rue lundi matin.",
        handoff: "Est-ce que lundi à 11 h vous irait?",
        recap:
          "Leah veut reporter l’entretien de vendredi à lundi. Sam propose 11 h et attend la confirmation.",
      },
    ],
  },
};
