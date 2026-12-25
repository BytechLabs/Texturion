import Foundation

/// #243 — the words the Connections section says, in both languages.
///
/// Derived mechanically from the Android catalogue
/// (`core/i18n/WebhooksStrings.kt`) rather than hand-ported, and its English is
/// character-for-character the web's. Hand-carrying 130 sentences to a third
/// client is exactly the shape that produced the parity gaps this repo keeps
/// paying for — a crew that switches devices should not meet a different
/// product, and a translator should not review one sentence three times.
///
/// Two things about this surface in particular:
///
/// - **It is written for the owner, not the integrator.** Both open it, but
///   only one of them gives up. So: "your other apps", "address", and the
///   signing key explained by what it is FOR rather than what it is.
/// - **The event names are sentences, not identifiers.** `message.received` is
///   the wire name and appears nowhere a person reads; what they see is "A
///   customer texts you".
enum WebhooksStrings {
    static let section = AppStrings.Section(
        name: "WebhooksStrings",
        en: [
            "webhooks.navWebhooks": "Connections",
            "webhooks.navWebhooksDesc": "Send what happens here to your other apps",
            "webhooks.title": "Connections",
            "webhooks.intro":
                "Send what happens here to your other apps, such as a scheduling or "
                + "accounting tool.",
            "webhooks.developerGuide": "Instructions for your developer",
            "webhooks.developerGuidePage": "https://loonext.com/developers",
            "webhooks.empty": "Nothing is connected yet.",
            "webhooks.emptyBody":
                "Add your app's address and we'll send it what happens here. You can test "
                + "it before anything real goes out.",
            "webhooks.addAction": "Add a connection",
            "webhooks.capReached":
                "You've reached the limit of {count} connections. Remove one to add "
                + "another.",
            "webhooks.loadFailed": "Couldn't load your connections. Try again.",
            "webhooks.statusNeverUsed": "Not used yet",
            "webhooks.statusFailing": "Failing",
            "webhooks.statusPaused": "Paused",
            "webhooks.statusStopped": "Stopped",
            "webhooks.lastSuccess": "Last delivered {when}",
            "webhooks.failingBody":
                "The last attempt was refused. We'll keep trying, with longer gaps in "
                + "between.",
            "webhooks.stoppedBody":
                "This address refused too many deliveries in a row, so we stopped sending "
                + "to it. Everything since then has been missed. Change the address, or "
                + "turn it back on once it works again.",
            "webhooks.resumeAction": "Turn back on",
            "webhooks.pauseAction": "Pause",
            "webhooks.addTitle": "Add a connection",
            "webhooks.editTitle": "Edit connection",
            "webhooks.editAction": "Edit",
            "webhooks.urlLabel": "Where should we send it?",
            "webhooks.nameLabel": "Name (optional)",
            "webhooks.namePlaceholder": "Scheduling tool",
            "webhooks.eventsLabel": "What should we send?",
            "webhooks.sendEverything": "Send everything that happens",
            "webhooks.saveAction": "Save",
            "webhooks.cancelAction": "Cancel",
            "webhooks.savingAction": "Saving…",
            "webhooks.saved": "Saved",
            "webhooks.savedAndOn": "Saved. We're sending again.",
            "webhooks.secretTitle": "Copy your signing key now",
            "webhooks.secretBody":
                "Your app uses it to check that a delivery really came from us. We can't "
                + "show it again. If you lose it, create a new one, and this one stops "
                + "working.",
            "webhooks.secretCopy": "Copy",
            "webhooks.secretCopied": "Copied",
            "webhooks.secretDone": "I've saved it",
            "webhooks.testAction": "Send a test",
            "webhooks.testSending": "Sending…",
            "webhooks.testOk": "Your app answered. This connection works.",
            "webhooks.testRefused":
                "Your app answered {status}. It's reachable, but it refused this.",
            "webhooks.testUnreachable": "We couldn't reach that address at all.",
            "webhooks.testTimeout": "That address took too long to answer.",
            "webhooks.rotateAction": "Create a new signing key",
            "webhooks.rotateTitle": "Create a new signing key?",
            "webhooks.rotateBody":
                "The current key stops working immediately, and deliveries will be refused "
                + "until your app is updated with the new one.",
            "webhooks.rotateConfirm": "Create a new key",
            "webhooks.deleteAction": "Remove",
            "webhooks.deleteTitle": "Remove this connection?",
            "webhooks.deleteBody":
                "We'll stop sending to {url}. Anything that app does with these events will "
                + "stop happening.",
            "webhooks.deleteConfirm": "Remove it",
            "webhooks.keepIt": "Keep it",
            "webhooks.deliveriesAction": "Recent deliveries",
            "webhooks.deliveriesTitle": "Recent deliveries",
            "webhooks.deliveriesHide": "Hide",
            "webhooks.deliveriesMore": "Show more",
            "webhooks.deliveriesEmpty": "Nothing has been sent to this address yet.",
            "webhooks.deliveryPending": "Waiting to retry",
            "webhooks.deliverySucceeded": "Delivered",
            "webhooks.deliveryFailed": "Gave up",
            "webhooks.deliveryDelivering": "Sending",
            "webhooks.deliveryAnswered": "Your app answered {status}.",
            "webhooks.event.messageReceived": "A customer texts you",
            "webhooks.event.messageSent": "You text a customer",
            "webhooks.event.messageFailed": "A text doesn't go through",
            "webhooks.event.callCompleted": "A call ends",
            "webhooks.event.voicemailReceived": "Somebody leaves a voicemail",
            "webhooks.event.taskCreated": "A task is added",
            "webhooks.event.taskCompleted": "A task is finished",
            "webhooks.event.contactCreated": "A new customer is added",
            "webhooks.event.contactDeleted": "A customer is erased",
            "webhooks.event.messageDeleted": "A message is deleted",
            "webhooks.event.conversationDeleted": "A conversation is deleted",
            "webhooks.event.callDeleted": "A call or voicemail is deleted",
            "webhooks.event.paymentPaid": "A payment is received",
            "webhooks.event.paymentRefunded": "A payment is refunded",
            "webhooks.event.quoteAccepted": "A quote is accepted",
            "webhooks.urlError.notAUrl": "That doesn't look like a web address.",
            "webhooks.urlError.notHttps":
                "The address has to start with https://. With http, somebody else could "
                + "read your customers' messages on the way.",
            "webhooks.urlError.otherPort":
                "The address can't include a port number, like :8443. Use the standard https address.",
            "webhooks.urlError.privateHost":
                "That address is inside a private network, so we can't reach it from the "
                + "internet.",
            "webhooks.urlError.loopbackHost":
                "That address points back at the machine making the request, so nothing "
                + "would receive it.",
            "webhooks.urlError.ourOwnHost": "That address points back at us.",
            "webhooks.urlError.hasCredentials":
                "Take the username and password out of the address. The signing key is "
                + "how we prove it's us.",
            "webhooks.urlError.tooLong": "That address is too long.",
        ],
        frCA: [
            "webhooks.navWebhooks": "Connexions",
            "webhooks.navWebhooksDesc": "Envoyez ce qui se passe ici à vos autres applications",
            "webhooks.title": "Connexions",
            "webhooks.intro":
                "Envoyez ce qui se passe ici à vos autres applications, comme un outil de "
                + "planification ou de comptabilité.",
            "webhooks.developerGuide": "Instructions pour votre développeur",
            "webhooks.developerGuidePage": "https://loonext.com/fr/developpeurs",
            "webhooks.empty": "Rien n'est connecté pour l'instant.",
            "webhooks.emptyBody":
                "Ajoutez l'adresse de votre application et nous lui enverrons ce qui se "
                + "passe ici. Vous pouvez faire un test avant tout envoi réel.",
            "webhooks.addAction": "Ajouter une connexion",
            "webhooks.capReached":
                "Vous avez atteint la limite de {count} connexions. Retirez-en une pour en "
                + "ajouter une autre.",
            "webhooks.loadFailed": "Impossible de charger vos connexions. Réessayez.",
            "webhooks.statusNeverUsed": "Pas encore utilisée",
            "webhooks.statusFailing": "En échec",
            "webhooks.statusPaused": "En pause",
            "webhooks.statusStopped": "Arrêtée",
            "webhooks.lastSuccess": "Dernière livraison {when}",
            "webhooks.failingBody":
                "La dernière tentative a été refusée. Nous continuerons d'essayer, à "
                + "intervalles plus longs.",
            "webhooks.stoppedBody":
                "Cette adresse a refusé trop de livraisons d'affilée, alors nous avons "
                + "arrêté d'y envoyer. Tout ce qui a suivi a été manqué. Changez l'adresse, "
                + "ou réactivez la connexion quand l'adresse fonctionnera de nouveau.",
            "webhooks.resumeAction": "Réactiver",
            "webhooks.pauseAction": "Mettre en pause",
            "webhooks.addTitle": "Ajouter une connexion",
            "webhooks.editTitle": "Modifier la connexion",
            "webhooks.editAction": "Modifier",
            "webhooks.urlLabel": "Où devons-nous l'envoyer ?",
            "webhooks.nameLabel": "Nom (facultatif)",
            "webhooks.namePlaceholder": "Outil de planification",
            "webhooks.eventsLabel": "Qu'est-ce qu'on envoie ?",
            "webhooks.sendEverything": "Envoyer tout ce qui se passe",
            "webhooks.saveAction": "Enregistrer",
            "webhooks.cancelAction": "Annuler",
            "webhooks.savingAction": "Enregistrement…",
            "webhooks.saved": "Enregistré",
            "webhooks.savedAndOn": "Enregistré. Les envois ont repris.",
            "webhooks.secretTitle": "Copiez votre clé de signature maintenant",
            "webhooks.secretBody":
                "Votre application s'en sert pour vérifier qu'une livraison vient bien de "
                + "nous. Nous ne pourrons plus vous la montrer. Si vous la perdez, "
                + "créez-en une nouvelle, et celle-ci cessera de fonctionner.",
            "webhooks.secretCopy": "Copier",
            "webhooks.secretCopied": "Copiée",
            "webhooks.secretDone": "Je l'ai enregistrée",
            "webhooks.testAction": "Envoyer un test",
            "webhooks.testSending": "Envoi…",
            "webhooks.testOk": "Votre application a répondu. Cette connexion fonctionne.",
            "webhooks.testRefused":
                "Votre application a répondu {status}. Elle est joignable, mais elle a "
                + "refusé ceci.",
            "webhooks.testUnreachable": "Nous n'avons pas pu joindre cette adresse du tout.",
            "webhooks.testTimeout": "Cette adresse a mis trop de temps à répondre.",
            "webhooks.rotateAction": "Créer une nouvelle clé de signature",
            "webhooks.rotateTitle": "Créer une nouvelle clé de signature ?",
            "webhooks.rotateBody":
                "La clé actuelle cesse de fonctionner immédiatement, et les livraisons "
                + "seront refusées tant que votre application n'aura pas la nouvelle.",
            "webhooks.rotateConfirm": "Créer une nouvelle clé",
            "webhooks.deleteAction": "Retirer",
            "webhooks.deleteTitle": "Retirer cette connexion ?",
            "webhooks.deleteBody":
                "Nous cesserons d'envoyer à {url}. Tout ce que cette application fait avec "
                + "ces événements cessera de se produire.",
            "webhooks.deleteConfirm": "La retirer",
            "webhooks.keepIt": "La garder",
            "webhooks.deliveriesAction": "Livraisons récentes",
            "webhooks.deliveriesTitle": "Livraisons récentes",
            "webhooks.deliveriesHide": "Masquer",
            "webhooks.deliveriesMore": "Afficher plus",
            "webhooks.deliveriesEmpty": "Rien n'a encore été envoyé à cette adresse.",
            "webhooks.deliveryPending": "En attente de reprise",
            "webhooks.deliverySucceeded": "Livré",
            "webhooks.deliveryFailed": "Abandonné",
            "webhooks.deliveryDelivering": "Envoi en cours",
            "webhooks.deliveryAnswered": "Votre application a répondu {status}.",
            "webhooks.event.messageReceived": "Un client vous écrit",
            "webhooks.event.messageSent": "Vous écrivez à un client",
            "webhooks.event.messageFailed": "Un message ne passe pas",
            "webhooks.event.callCompleted": "Un appel se termine",
            "webhooks.event.voicemailReceived": "Quelqu'un laisse un message vocal",
            "webhooks.event.taskCreated": "Une tâche est ajoutée",
            "webhooks.event.taskCompleted": "Une tâche est terminée",
            "webhooks.event.contactCreated": "Un nouveau client est ajouté",
            "webhooks.event.contactDeleted": "Les données d’un client sont effacées",
            "webhooks.event.messageDeleted": "Un message est supprimé",
            "webhooks.event.conversationDeleted": "Une conversation est supprimée",
            "webhooks.event.callDeleted": "Un appel ou un message vocal est supprimé",
            "webhooks.event.paymentPaid": "Un paiement est reçu",
            "webhooks.event.paymentRefunded": "Un paiement est remboursé",
            "webhooks.event.quoteAccepted": "Un devis est accepté",
            "webhooks.urlError.notAUrl": "Ça ne ressemble pas à une adresse web.",
            "webhooks.urlError.notHttps":
                "L'adresse doit commencer par https://. Avec http, quelqu'un d'autre "
                + "pourrait lire les messages de vos clients en chemin.",
            "webhooks.urlError.otherPort":
                "L'adresse ne peut pas contenir de numéro de port, comme :8443. Utilisez l'adresse https standard.",
            "webhooks.urlError.privateHost":
                "Cette adresse se trouve dans un réseau privé, alors nous ne pouvons pas la "
                + "joindre depuis Internet.",
            "webhooks.urlError.loopbackHost":
                "Cette adresse pointe vers la machine qui fait la demande, alors personne "
                + "ne recevrait rien.",
            "webhooks.urlError.ourOwnHost": "Cette adresse pointe vers nous.",
            "webhooks.urlError.hasCredentials":
                "Retirez le nom d'utilisateur et le mot de passe de l'adresse. La clé de "
                + "signature prouve que c'est bien nous.",
            "webhooks.urlError.tooLong": "Cette adresse est trop longue.",
        ]
    )
}
