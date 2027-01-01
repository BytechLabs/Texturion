/**
 * #287 — the words a quote's status is read in, in both languages.
 *
 * Its own file rather than another block in `inbox`, for the reason that
 * file's own header gives: one file per surface, so a translator working
 * through a screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape, so a key added to one and forgotten in
 * the other fails `tsc` rather than surfacing as its own name to a French
 * reader.
 *
 * These exist from the first commit of the feature rather than being
 * retrofitted. #228 spent a long time converting sentences that were written
 * in English first and translated afterwards, and the cheapest moment to name
 * a key is before anything renders it.
 *
 * A note on register. `sent` and `viewed` are what the CREW sees about their
 * own offer, so they are written from the business's side: "Waiting" says what
 * the owner is doing about it, where "Sent" would only say what already
 * happened. `viewed` is the one worth having at all — knowing the customer
 * opened it and has still not answered is the difference between chasing and
 * waiting.
 */
import type { Translated } from "../translated";

export const quotesEn = {
  statusDraft: "Not sent",
  statusSent: "Not opened yet",
  statusViewed: "Opened, no answer",
  statusAccepted: "Said yes",
  statusDeclined: "Said no",
  statusWithdrawn: "Withdrawn",
  withdraw: "Withdraw",
  withdrawTitle: "Withdraw this quote?",
  withdrawDetail: "The customer will no longer be able to accept it.",
  undoAcceptance: "Undo their yes",
  undoAcceptanceDetail: "The quote goes back to how it was.",
  markAccepted: "They said yes",
  nameSaidYes: "{name} said yes",
  markDeclined: "They said no",
  declineReason: "Why they said no",
  declineCrewDetail: "The customer will no longer be able to accept this quote.",
  decisionFailed: "Could not update the quote.",
  declineAction: "Not right now",
  declinedTitle: "Quote declined",
  declinedDetail: "{business} can see your decision.",
  declineCustomerFailed: "Could not decline this quote. Contact {business} to let them know.",
  deleteDraft: "Delete quote",
  deleteDraftDetail: "This removes the unsent quote from the conversation.",
  editDraftFailed: "Could not save the quote draft.",
  deleteDraftFailed: "Could not delete the quote draft.",
  withdrawFailed: "Could not withdraw this quote.",
  withdrawnTitle: "The business withdrew this quote",
  withdrawnDetail: "Get in touch with the business if you’d like a new quote.",
  statusExpired: "Expired",
  /* #287 — the page a homeowner opens. The WORKSPACE's language, because
     there is no session here and nothing knows who is holding the phone;
     the business wrote the quote, so the business's language is the honest
     default. */
  unavailableTitle: "This quote isn't available",
  unavailableDetail: "The link may have expired, or the business may have withdrawn it. Text them back and they can send a new one.",
  acceptedTitle: "Accepted. {business} has been told.",
  customerPageTitle: "Quote",
  acceptedDetail: "You accepted {amount} for {description}",
  acceptAction: "Accept this quote",
  acceptNameLabel: "Your name",
  acceptNameRequired: "Enter your name to accept this quote.",
  accepting: "Accepting…",
  priceHolds: "This price holds until {date}.",
  pricesHold: "These prices hold until {date}.",
  acceptFailed: "That didn't go through. The quote may have just expired or been withdrawn. Text {business} and they can sort it.",
  noLongerOpen: "This quote is no longer open. Text {business} if you would still like the work done.",
  /* #287 — the crew-facing strip. `sendFor` carries the amount because SEND
     is the customer-visible act that binds a price; a button reading only
     "Send" can be pressed without the figure in your eye. */
  /* #287 — the queue an owner opens every morning. "Waiting on an answer",
     not "outstanding": the second is an accountant's word for the same thing
     and says nothing about what to do next. */
  outstandingTitle: "Quotes to follow up",
  showAll: "Show all {count}",
  /* D223 — the customer gets a text, so the button says so. */
  remind: "Send a reminder",
  reminded: "Reminded",
  reminderLost: "Reminder not delivered",
  /* D290 — the ones that go out by themselves. */
  remindChoice: "Remind them after {first} and {last} days",
  reminderOn: "reminder {day}",
  stopReminders: "Stop reminders",
  remindersStopped: "Reminders stopped",
  opened: "Opened",
  change: "Change",
  quoteAgain: "Quote again",
  replaces: "Sending this withdraws the quote they have now.",
  bookWork: "Book the work",
  lineFor: "Quote for {amount}",
  booked: "Booked",
  sendQuote: "Send quote",
  replacedTitle: "There's a newer quote",
  replacedDetail: "Open the link in the latest text from the business.",
  /* #287 — accepted, then paid, without retyping the figure. */
  askForPayment: "Ask for payment",
  newQuote: "New quote",
  quoteFor: "Quote for {name}",
  sendFor: "Send for {amount}",
  /* D282: several prices, and the customer picks one. */
  addPrice: "Add another price",
  priceName: "Option",
  priceNameOf: "Name of price {number}",
  priceAmountOf: "Amount of price {number}",
  removePrice: "Remove price {number}",
  needPriceNames: "Give each price a name. The customer picks between them.",
  priceRange: "{low} to {high}",
  leadSaidNoToPrices: "Said no to every price",
  whichPrice: "Which price did they say yes to?",
  choosePrice: "Choose a price",
  acceptPrice: "Accept {amount}",
  sending: "Sending…",
  saveDraft: "Save draft",
  saving: "Saving…",
  amountLabel: "Amount",
  descriptionLabel: "The work",
  expiresInDays: "The price holds for {days} days.",
  pricesExpireInDays: "The prices hold for {days} days.",
  needAmount: "Put a number in, and make it more than zero.",
  needDescription: "Say what the work is. The customer sees this.",
  needContact: "This conversation has no contact yet, so there is nobody to quote.",
  createFailed: "That did not save. Try again.",
} as const;

export const quotesFr: Translated<typeof quotesEn> = {
  statusDraft: "Pas envoyée",
  statusSent: "Pas encore ouverte",
  statusViewed: "Ouverte, sans réponse",
  statusAccepted: "A dit oui",
  statusDeclined: "A dit non",
  statusWithdrawn: "Retirée",
  withdraw: "Retirer",
  withdrawTitle: "Retirer cette soumission ?",
  withdrawDetail: "Le client ne pourra plus l’accepter.",
  undoAcceptance: "Annuler son oui",
  undoAcceptanceDetail: "La soumission redevient comme avant.",
  markAccepted: "Le client a dit oui",
  nameSaidYes: "{name} a dit oui",
  markDeclined: "Le client a dit non",
  declineReason: "Raison du non",
  declineCrewDetail: "Le client ne pourra plus accepter cette soumission.",
  decisionFailed: "Impossible de mettre à jour la soumission.",
  declineAction: "Pas pour le moment",
  declinedTitle: "Soumission refusée",
  declinedDetail: "{business} peut consulter votre réponse.",
  declineCustomerFailed: "Impossible de refuser cette soumission. Communiquez avec {business} pour lui faire part de votre réponse.",
  deleteDraft: "Supprimer la soumission",
  deleteDraftDetail: "La soumission non envoyée sera retirée de la conversation.",
  editDraftFailed: "Impossible d’enregistrer le brouillon de la soumission.",
  deleteDraftFailed: "Impossible de supprimer le brouillon de la soumission.",
  withdrawFailed: "Impossible de retirer cette soumission.",
  withdrawnTitle: "L’entreprise a retiré cette soumission",
  withdrawnDetail: "Communiquez avec l’entreprise si vous souhaitez une nouvelle soumission.",
  statusExpired: "Expirée",
  unavailableTitle: "Cette soumission n'est pas disponible",
  unavailableDetail: "Le lien a peut-être expiré, ou l'entreprise l'a retiré. Répondez-leur par texto et ils pourront en envoyer un nouveau.",
  acceptedTitle: "Accepté. {business} en a été informé.",
  customerPageTitle: "Soumission",
  acceptedDetail: "Vous avez accepté {amount} pour {description}",
  acceptAction: "Accepter cette soumission",
  acceptNameLabel: "Votre nom",
  acceptNameRequired: "Entrez votre nom pour accepter cette soumission.",
  accepting: "Acceptation…",
  priceHolds: "Ce prix tient jusqu'au {date}.",
  pricesHold: "Ces prix tiennent jusqu'au {date}.",
  acceptFailed: "Cela n'a pas fonctionné. La soumission vient peut-être d'expirer ou d'être retirée. Écrivez à {business} et ils pourront arranger cela.",
  noLongerOpen: "Cette soumission n'est plus ouverte. Écrivez à {business} si vous souhaitez toujours faire réaliser les travaux.",
  outstandingTitle: "Soumissions à relancer",
  showAll: "Tout afficher ({count})",
  remind: "Envoyer un rappel",
  reminded: "Rappel envoyé",
  reminderLost: "Rappel non livré",
  remindChoice: "Envoyer un rappel après {first} et {last} jours",
  reminderOn: "rappel {day}",
  stopReminders: "Arrêter les rappels",
  remindersStopped: "Rappels arrêtés",
  opened: "Ouverte",
  change: "Modifier",
  quoteAgain: "Refaire la soumission",
  replaces: "L'envoi de cette soumission retire celle que le client a déjà.",
  bookWork: "Planifier le travail",
  lineFor: "Soumission de {amount}",
  booked: "Planifié",
  sendQuote: "Envoyer la soumission",
  replacedTitle: "Il y a une soumission plus récente",
  replacedDetail: "Ouvrez le lien dans le dernier texto de l'entreprise.",
  askForPayment: "Demander le paiement",
  newQuote: "Faire une soumission",
  quoteFor: "Soumission pour {name}",
  sendFor: "Envoyer pour {amount}",
  addPrice: "Ajouter un autre prix",
  priceName: "Option",
  priceNameOf: "Nom du prix {number}",
  priceAmountOf: "Montant du prix {number}",
  removePrice: "Retirer le prix {number}",
  needPriceNames: "Donnez un nom à chaque prix. Le client choisit entre eux.",
  priceRange: "{low} à {high}",
  leadSaidNoToPrices: "A dit non à tous les prix",
  whichPrice: "À quel prix le client a-t-il dit oui ?",
  choosePrice: "Choisissez un prix",
  acceptPrice: "Accepter {amount}",
  sending: "Envoi…",
  saveDraft: "Enregistrer le brouillon",
  saving: "Enregistrement…",
  amountLabel: "Montant",
  descriptionLabel: "Les travaux",
  expiresInDays: "Le prix tient pendant {days} jours.",
  pricesExpireInDays: "Les prix tiennent pendant {days} jours.",
  needAmount: "Inscrivez un montant supérieur à zéro.",
  needDescription: "Précisez les travaux. Le client voit cette ligne.",
  needContact: "Cette conversation n'a pas encore de contact, il n'y a donc personne à qui envoyer une soumission.",
  createFailed: "L'enregistrement a échoué. Réessayez.",
};
