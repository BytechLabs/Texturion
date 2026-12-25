/**
 * #243 — the words the webhooks section says, in both languages.
 *
 * Its own file rather than another block in `settingsMore`, for the reason
 * that file's own header gives: one file per surface, so a translator working
 * through a screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape, so a key added to one and forgotten in
 * the other fails `tsc` rather than surfacing as its own name to a French
 * reader.
 *
 * A note on register. This screen has two readers — the owner who was told to
 * "connect it to the scheduling app", and the integrator they hired — and the
 * copy is written for the first. So it says "your other apps" rather than
 * "consumers", "address" rather than "URL" where it can, and it explains the
 * signing secret as what it is for rather than what it is.
 */
import type { Translated } from "../translated";

export const webhooksEn = {
  navWebhooks: "Connections",
  navWebhooksDesc: "Send what happens here to your other apps",

  title: "Connections",
  intro:
    "Send what happens here to your other apps, such as a scheduling or " +
    "accounting tool.",
  developerGuide: "Instructions for your developer",
  developerGuidePage: "https://loonext.com/developers",

  /* The list */
  empty: "Nothing is connected yet.",
  emptyBody:
    "Add your app's address and we'll send it what happens here. You can " +
    "test it before anything real goes out.",
  addAction: "Add a connection",
  capReached:
    "You've reached the limit of {count} connections. Remove one to add another.",
  loadFailed: "Couldn't load your connections. Try again.",

  /* One endpoint */
  statusNeverUsed: "Not used yet",
  statusFailing: "Failing",
  statusPaused: "Paused",
  statusStopped: "Stopped",
  lastSuccess: "Last delivered {when}",
  failingBody:
    "The last attempt was refused. We'll keep trying, with longer gaps in " +
    "between.",
  stoppedBody:
    "This address refused too many deliveries in a row, so we stopped " +
    "sending to it. Everything since then has been missed. Change the " +
    "address, or turn it back on once it works again.",
  resumeAction: "Turn back on",
  pauseAction: "Pause",

  /* Add / edit */
  addTitle: "Add a connection",
  editTitle: "Edit connection",
  editAction: "Edit",
  urlLabel: "Where should we send it?",
  nameLabel: "Name (optional)",
  namePlaceholder: "Scheduling tool",
  eventsLabel: "What should we send?",
  sendEverything: "Send everything that happens",
  saveAction: "Save",
  cancelAction: "Cancel",
  savingAction: "Saving…",
  saved: "Saved",
  savedAndOn: "Saved. We're sending again.",

  /* The one-time secret */
  secretTitle: "Copy your signing key now",
  secretBody:
    "Your app uses it to check that a delivery really came from us. We " +
    "can't show it again. If you lose it, create a new one, and this one " +
    "stops working.",
  secretCopy: "Copy",
  secretCopied: "Copied",
  secretDone: "I've saved it",

  /* Test */
  testAction: "Send a test",
  testSending: "Sending…",
  testOk: "Your app answered. This connection works.",
  testRefused: "Your app answered {status}. It's reachable, but it refused this.",
  testUnreachable: "We couldn't reach that address at all.",
  testTimeout: "That address took too long to answer.",

  /* Rotate */
  rotateAction: "Create a new signing key",
  rotateTitle: "Create a new signing key?",
  rotateBody:
    "The current key stops working immediately, and deliveries will be " +
    "refused until your app is updated with the new one.",
  rotateConfirm: "Create a new key",

  /* Delete */
  deleteAction: "Remove",
  deleteTitle: "Remove this connection?",
  deleteBody:
    "We'll stop sending to {url}. Anything that app does with these events " +
    "will stop happening.",
  deleteConfirm: "Remove it",
  keepIt: "Keep it",

  /* Deliveries */
  deliveriesAction: "Recent deliveries",
  deliveriesTitle: "Recent deliveries",
  deliveriesHide: "Hide",
  deliveriesMore: "Show more",
  deliveriesEmpty: "Nothing has been sent to this address yet.",
  deliveryPending: "Waiting to retry",
  deliverySucceeded: "Delivered",
  deliveryFailed: "Gave up",
  deliveryDelivering: "Sending",
  deliveryAnswered: "Your app answered {status}.",

  /* Event names */
  "event.messageReceived": "A customer texts you",
  "event.messageSent": "You text a customer",
  "event.messageFailed": "A text doesn't go through",
  "event.callCompleted": "A call ends",
  "event.voicemailReceived": "Somebody leaves a voicemail",
  "event.taskCreated": "A task is added",
  "event.taskCompleted": "A task is finished",
  "event.contactCreated": "A new customer is added",
  "event.contactDeleted": "A customer is erased",
  "event.messageDeleted": "A message is deleted",
  "event.conversationDeleted": "A conversation is deleted",
  "event.callDeleted": "A call or voicemail is deleted",
  "event.paymentPaid": "A payment is received",
  "event.paymentRefunded": "A payment is refunded",
  "event.quoteAccepted": "A quote is accepted",

  /* Why an address was refused */
  "urlError.notAUrl": "That doesn't look like a web address.",
  "urlError.notHttps":
    "The address has to start with https://. With http, somebody else could " +
    "read your customers' messages on the way.",
  "urlError.otherPort": "The address can't include a port number, like :8443. Use the standard https address.",
  "urlError.privateHost": "That address is inside a private network, so we can't reach it from the internet.",
  "urlError.loopbackHost": "That address points back at the machine making the request, so nothing would receive it.",
  "urlError.ourOwnHost": "That address points back at us.",
  "urlError.hasCredentials":
    "Take the username and password out of the address. The signing key is " +
    "how we prove it's us.",
  "urlError.tooLong": "That address is too long.",
} as const;

export const webhooksFr: Translated<typeof webhooksEn> = {
  navWebhooks: "Connexions",
  navWebhooksDesc: "Envoyez ce qui se passe ici à vos autres applications",

  title: "Connexions",
  intro:
    "Envoyez ce qui se passe ici à vos autres applications, comme un outil " +
    "de planification ou de comptabilité.",
  developerGuide: "Instructions pour votre développeur",
  developerGuidePage: "https://loonext.com/fr/developpeurs",

  empty: "Rien n'est connecté pour l'instant.",
  emptyBody:
    "Ajoutez l'adresse de votre application et nous lui enverrons ce qui se " +
    "passe ici. Vous pouvez faire un test avant tout envoi réel.",
  addAction: "Ajouter une connexion",
  capReached:
    "Vous avez atteint la limite de {count} connexions. Retirez-en une pour " +
    "en ajouter une autre.",
  loadFailed: "Impossible de charger vos connexions. Réessayez.",

  statusNeverUsed: "Pas encore utilisée",
  statusFailing: "En échec",
  statusPaused: "En pause",
  statusStopped: "Arrêtée",
  lastSuccess: "Dernière livraison {when}",
  failingBody:
    "La dernière tentative a été refusée. Nous continuerons d'essayer, à " +
    "intervalles plus longs.",
  stoppedBody:
    "Cette adresse a refusé trop de livraisons d'affilée, alors nous avons " +
    "arrêté d'y envoyer. Tout ce qui a suivi a été manqué. Changez " +
    "l'adresse, ou réactivez la connexion quand l'adresse fonctionnera de " +
    "nouveau.",
  resumeAction: "Réactiver",
  pauseAction: "Mettre en pause",

  addTitle: "Ajouter une connexion",
  editTitle: "Modifier la connexion",
  editAction: "Modifier",
  urlLabel: "Où devons-nous l'envoyer ?",
  nameLabel: "Nom (facultatif)",
  namePlaceholder: "Outil de planification",
  eventsLabel: "Qu'est-ce qu'on envoie ?",
  sendEverything: "Envoyer tout ce qui se passe",
  saveAction: "Enregistrer",
  cancelAction: "Annuler",
  savingAction: "Enregistrement…",
  saved: "Enregistré",
  savedAndOn: "Enregistré. Les envois ont repris.",

  secretTitle: "Copiez votre clé de signature maintenant",
  secretBody:
    "Votre application s'en sert pour vérifier qu'une livraison vient bien " +
    "de nous. Nous ne pourrons plus vous la montrer. Si vous la perdez, " +
    "créez-en une nouvelle, et celle-ci cessera de fonctionner.",
  secretCopy: "Copier",
  secretCopied: "Copiée",
  secretDone: "Je l'ai enregistrée",

  testAction: "Envoyer un test",
  testSending: "Envoi…",
  testOk: "Votre application a répondu. Cette connexion fonctionne.",
  testRefused:
    "Votre application a répondu {status}. Elle est joignable, mais elle a " +
    "refusé ceci.",
  testUnreachable: "Nous n'avons pas pu joindre cette adresse du tout.",
  testTimeout: "Cette adresse a mis trop de temps à répondre.",

  rotateAction: "Créer une nouvelle clé de signature",
  rotateTitle: "Créer une nouvelle clé de signature ?",
  rotateBody:
    "La clé actuelle cesse de fonctionner immédiatement, et les livraisons " +
    "seront refusées tant que votre application n'aura pas la nouvelle.",
  rotateConfirm: "Créer une nouvelle clé",

  deleteAction: "Retirer",
  deleteTitle: "Retirer cette connexion ?",
  deleteBody:
    "Nous cesserons d'envoyer à {url}. Tout ce que cette application fait " +
    "avec ces événements cessera de se produire.",
  deleteConfirm: "La retirer",
  keepIt: "La garder",

  deliveriesAction: "Livraisons récentes",
  deliveriesTitle: "Livraisons récentes",
  deliveriesHide: "Masquer",
  deliveriesMore: "Afficher plus",
  deliveriesEmpty: "Rien n'a encore été envoyé à cette adresse.",
  deliveryPending: "En attente de reprise",
  deliverySucceeded: "Livré",
  deliveryFailed: "Abandonné",
  deliveryDelivering: "Envoi en cours",
  deliveryAnswered: "Votre application a répondu {status}.",

  "event.messageReceived": "Un client vous écrit",
  "event.messageSent": "Vous écrivez à un client",
  "event.messageFailed": "Un message ne passe pas",
  "event.callCompleted": "Un appel se termine",
  "event.voicemailReceived": "Quelqu'un laisse un message vocal",
  "event.taskCreated": "Une tâche est ajoutée",
  "event.taskCompleted": "Une tâche est terminée",
  "event.contactCreated": "Un nouveau client est ajouté",
  "event.contactDeleted": "Les données d’un client sont effacées",
  "event.messageDeleted": "Un message est supprimé",
  "event.conversationDeleted": "Une conversation est supprimée",
  "event.callDeleted": "Un appel ou un message vocal est supprimé",
  "event.paymentPaid": "Un paiement est reçu",
  "event.paymentRefunded": "Un paiement est remboursé",
  "event.quoteAccepted": "Un devis est accepté",

  "urlError.notAUrl": "Ça ne ressemble pas à une adresse web.",
  "urlError.notHttps":
    "L'adresse doit commencer par https://. Avec http, quelqu'un d'autre " +
    "pourrait lire les messages de vos clients en chemin.",
  "urlError.otherPort":
    "L'adresse ne peut pas contenir de numéro de port, comme :8443. Utilisez " +
    "l'adresse https standard.",
  "urlError.privateHost":
    "Cette adresse se trouve dans un réseau privé, alors nous ne pouvons pas " +
    "la joindre depuis Internet.",
  "urlError.loopbackHost":
    "Cette adresse pointe vers la machine qui fait la demande, alors " +
    "personne ne recevrait rien.",
  "urlError.ourOwnHost": "Cette adresse pointe vers nous.",
  "urlError.hasCredentials":
    "Retirez le nom d'utilisateur et le mot de passe de l'adresse. La clé " +
    "de signature prouve que c'est bien nous.",
  "urlError.tooLong": "Cette adresse est trop longue.",
};
