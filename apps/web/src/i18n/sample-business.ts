import type { Locale } from "@loonext/shared";

/** What the sample business and its customers say. `replies` come back after each text, in order. */
const en = {
  business: "Cedar Street Plumbing",
  you: "Alex Martin",
  about: "Plumbing and drain repairs in Marin County. We come the same day for leaks.",
  tags: { quote: "Quote sent", booked: "Booked", regular: "Regular" },
  leak: {
    texts: ["Hi, our water heater is leaking all over the garage floor. Can somebody come today?"],
    address: "14 Larkmeadow Lane, San Rafael, CA",
    drafts: [
      "Hi Maria, yes, we can come today. Please turn off the water at the heater if you can.",
      "Hi Maria, sorry to hear that. Can you send us a photo of the heater?",
    ],
    replies: ["Thank you! I turned the water off. The side gate is open.", "Perfect, thank you so much."],
  },
  shower: {
    offer: "Hi Tom, it's Sam from Cedar Street. Your shower needs a new mixing valve. That's $240, fitted.",
    yes: "Let's do it. Is Thursday morning possible?",
    address: "208 Fernhollow Ave, San Rafael, CA",
    drafts: ["Hi Tom, Thursday morning works. We'll be there at 9."],
    replies: ["Great, see you then.", "Thanks!"],
    task: "Fit a new mixing valve",
  },
  boiler: {
    booked: "Hi Priya, Jo comes to check the boiler on {day} at 9. Is somebody there to let Jo in?",
    yes: "Thanks. The caretaker will be there.",
    note: "The boiler room key is with the caretaker, door 3.",
    business: "Hillcrest Apartments",
    address: "77 Quillstone Dr, Novato, CA",
    drafts: ["Thanks, Priya. See you at 9."],
    replies: ["Will do, thanks."],
    task: "Yearly boiler check",
    steps: ["Test the safety valve", "Clean the burner", "Write down the pressure"],
  },
  drain: {
    texts: ["Just tried to call you. Do you unclog drains? Our kitchen sink won't empty."],
    drafts: ["Hi Ben, sorry we missed your call. Yes, we do. What time works for you?"],
    replies: ["After 3 works best for us.", "OK, thank you!"],
  },
  done: {
    texts: ["All good now. Thanks for the quick work!"],
    address: "5 Otterbrook Ct, Novato, CA",
    drafts: ["Glad it works, Grace. Have a good week!"],
    replies: ["You're the best."],
    doneTask: "Unclog the bathroom drain",
    task: "Low pressure upstairs",
    tell: "Hi Grace, Sam comes on {day} at 10 to look at the low pressure upstairs.",
  },
  pickUp: "Pick up the new mixing valve",
  thanks: "Thank you! Talk to you soon.",
  tap: "Replace the garden tap",
  past: ["Install a dishwasher", "Repair the basement pump", "Replace two radiators", "Clear the main drain"],
  templates: [
    { name: "On our way", body: "We're on our way. See you soon!" },
    { name: "Ask for a photo", body: "Can you send us a photo of it? It helps us bring the right parts." },
  ],
};

const fr: typeof en = {
  business: "Plomberie Laurier",
  you: "Alex Martin",
  about: "Plomberie et drains à Laval. Pour une fuite, nous passons le jour même.",
  tags: { quote: "Soumission envoyée", booked: "Réservé", regular: "Client régulier" },
  leak: {
    texts: ["Bonjour, notre chauffe-eau coule partout dans le garage. Quelqu'un peut venir aujourd'hui?"],
    address: "14, rue des Merles-Bleus, Laval, QC",
    drafts: [
      "Bonjour Maria, oui, nous pouvons passer aujourd'hui. Fermez l'eau du chauffe-eau si vous le pouvez.",
      "Bonjour Maria, désolés pour vous. Pouvez-vous nous envoyer une photo du chauffe-eau?",
    ],
    replies: ["Merci! J'ai fermé l'eau. La porte de côté est ouverte.", "Parfait, merci beaucoup."],
  },
  shower: {
    offer: "Bonjour Tom, c'est Sam de Plomberie Laurier. Il faut une nouvelle valve pour votre douche. C'est 240 $, installation comprise.",
    yes: "On y va. Jeudi matin, c'est possible?",
    address: "208, avenue du Vieux-Ponton, Laval, QC",
    drafts: ["Bonjour Tom, jeudi matin nous convient. Nous serons là à 9 h."],
    replies: ["Super, à bientôt.", "Merci!"],
    task: "Poser une nouvelle valve de douche",
  },
  boiler: {
    booked: "Bonjour Priya, Jo passe vérifier la chaudière {day} à 9 h. Quelqu'un peut ouvrir?",
    yes: "Merci. Le concierge sera là.",
    note: "Le concierge a la clé de la chaufferie, porte 3.",
    business: "Appartements Bellevue",
    address: "77, montée des Trois-Loutres, Laval, QC",
    drafts: ["Merci Priya. Jo sera là à 9 h."],
    replies: ["C'est noté, merci."],
    task: "Vérification annuelle de la chaudière",
    steps: ["Tester la soupape de sûreté", "Nettoyer le brûleur", "Noter la pression"],
  },
  drain: {
    texts: ["Je viens d'essayer d'appeler. Débouchez-vous les drains? Notre évier de cuisine ne se vide plus."],
    drafts: ["Bonjour Ben, désolés d'avoir manqué votre appel. Oui, nous le faisons. Quelle heure vous convient?"],
    replies: ["Après 15 h, ce serait mieux pour nous.", "D'accord, merci!"],
  },
  done: {
    texts: ["Tout fonctionne. Merci d'être venus si vite!"],
    address: "5, croissant des Sarcelles-Grises, Laval, QC",
    drafts: ["Heureux que tout fonctionne, Grace. Bonne semaine!"],
    replies: ["Vous êtes les meilleurs."],
    doneTask: "Déboucher le drain de la salle de bain",
    task: "Faible pression à l'étage",
    tell: "Bonjour Grace, Sam passe {day} à 10 h pour la faible pression à l'étage.",
  },
  pickUp: "Aller chercher la nouvelle valve",
  thanks: "Merci! À bientôt.",
  tap: "Remplacer le robinet du jardin",
  past: ["Installer un lave-vaisselle", "Réparer la pompe du sous-sol", "Remplacer deux radiateurs", "Déboucher le drain principal"],
  templates: [
    { name: "En route", body: "Nous sommes en route. À tout de suite!" },
    { name: "Demander une photo", body: "Pouvez-vous nous envoyer une photo? Nous apporterons les bonnes pièces." },
  ],
};

export type TryWords = typeof en;
export const tryWords = (locale: Locale): TryWords => (locale === "fr-CA" ? fr : en);
