package com.loonext.android.core.i18n

/**
 * #243 — the words the Connections section says, in both languages.
 *
 * The copy is the web catalogue's, character for character
 * (`apps/web/src/i18n/sections/webhooks.ts`). Not paraphrased: three clients
 * saying almost the same thing in slightly different words is how a customer
 * on two devices ends up unsure whether they are looking at the same feature,
 * and it is how a translator ends up reviewing the same sentence three times.
 *
 * The register is the one `CommonStrings` sets out: Quebec French,
 * VOUVOIEMENT, accents spelled normally, a normal space before `?`.
 *
 * Two things about this surface in particular:
 *
 * - **It is written for the owner, not the integrator.** Both open it, but only
 *   one of them gives up. So: "your other apps" rather than "consumers",
 *   "address" rather than "URL", and the signing key explained by what it is
 *   FOR rather than what it is.
 * - **The event names are sentences, not identifiers.** `message.received` is
 *   the wire name and appears nowhere a person reads; what they see is "A
 *   customer texts you". The mapping is derived in shared code, so a new event
 *   arrives here as a missing key rather than as a raw identifier on screen.
 */
object WebhooksStrings : AppStrings.Section {
    override val en = mapOf(
        "webhooks.navWebhooks" to "Connections",
        "webhooks.navWebhooksDesc" to "Send what happens here to your other apps",

        "webhooks.title" to "Connections",
        "webhooks.intro" to
            "Send what happens here to your other apps, such as a scheduling or " +
            "accounting tool.",
        "webhooks.developerGuide" to "Instructions for your developer",
        "webhooks.developerGuidePage" to "https://loonext.com/developers",

        "webhooks.empty" to "Nothing is connected yet.",
        "webhooks.emptyBody" to
            "Add your app's address and we'll send it what happens here. You can test " +
            "it before anything real goes out.",
        "webhooks.addAction" to "Add a connection",
        "webhooks.capReached" to
            "You've reached the limit of {count} connections. Remove one to add another.",
        "webhooks.loadFailed" to "Couldn't load your connections. Try again.",

        "webhooks.statusNeverUsed" to "Not used yet",
        "webhooks.statusFailing" to "Retrying",
        "webhooks.statusPaused" to "Paused",
        "webhooks.statusStopped" to "Stopped",
        "webhooks.lastSuccess" to "Last delivered {when}",
        "webhooks.failingBody" to
            "The last attempt was refused. We'll keep trying, with longer gaps in " +
            "between.",
        "webhooks.stoppedBody" to
            "Your app refused too many deliveries, so we stopped. What happened " +
            "since then wasn't sent.",
        "webhooks.resumeAction" to "Turn back on",
        "webhooks.pauseAction" to "Pause",

        "webhooks.addTitle" to "Add a connection",
        "webhooks.editTitle" to "Edit connection",
        "webhooks.editAction" to "Edit",
        "webhooks.changeAddress" to "Change the address",
        "webhooks.urlLabel" to "Where should we send it?",
        "webhooks.nameLabel" to "Name (optional)",
        "webhooks.namePlaceholder" to "Scheduling tool",
        "webhooks.eventsLabel" to "What should we send?",
        "webhooks.everything" to "Everything",
        "webhooks.eventsSome" to "{count} of {total}",
        "webhooks.sendEverything" to "Send everything that happens",
        "webhooks.saveAction" to "Save",
        "webhooks.cancelAction" to "Cancel",
        "webhooks.savingAction" to "Saving…",
        "webhooks.saved" to "Saved",
        "webhooks.savedAndOn" to "Saved. We're sending again.",

        "webhooks.secretTitle" to "Copy your signing key now",
        "webhooks.secretBody" to
            "Your app uses it to check that a delivery really came from us. We can't " +
            "show it again. If you lose it, create a new one, and this one stops " +
            "working.",
        "webhooks.secretCopy" to "Copy",
        "webhooks.secretCopied" to "Copied",
        "webhooks.secretDone" to "I've saved it",

        "webhooks.testAction" to "Send a test",
        "webhooks.testSending" to "Sending…",
        "webhooks.testOk" to "Your app answered. This connection works.",
        "webhooks.testRefused" to
            "Your app answered {status}. It's reachable, but it refused this.",
        "webhooks.testUnreachable" to "We couldn't reach that address at all.",
        "webhooks.testTimeout" to "That address took too long to answer.",

        "webhooks.rotateAction" to "Create a new signing key",
        "webhooks.rotateTitle" to "Create a new signing key?",
        "webhooks.rotateBody" to
            "The current key stops working immediately, and deliveries will be " +
            "refused until your app is updated with the new one.",
        "webhooks.rotateConfirm" to "Create a new key",

        "webhooks.deleteAction" to "Remove",
        "webhooks.deleteTitle" to "Remove “{name}”?",
        "webhooks.deleteBody" to "That app will get nothing more from Loonext.",
        "webhooks.deleteConfirm" to "Remove it",
        "webhooks.keepIt" to "Keep it",

        "webhooks.deliveriesAction" to "Recent deliveries",
        "webhooks.deliveriesTitle" to "Recent deliveries",
        "webhooks.deliveriesMore" to "Show more",
        "webhooks.deliveriesEmpty" to "Nothing has been sent to this address yet.",
        "webhooks.deliveryPending" to "Waiting to retry",
        "webhooks.deliveryFailed" to "Gave up",
        "webhooks.deliveryDelivering" to "Sending",
        "webhooks.deliveryAnswered" to "Your app answered {status}.",

        "webhooks.event.messageReceived" to "A customer texts you",
        "webhooks.event.messageSent" to "You text a customer",
        "webhooks.event.messageFailed" to "A text doesn't go through",
        "webhooks.event.callCompleted" to "A call ends",
        "webhooks.event.voicemailReceived" to "Somebody leaves a voicemail",
        "webhooks.event.taskCreated" to "A task is added",
        "webhooks.event.taskCompleted" to "A task is finished",
        "webhooks.event.contactCreated" to "A new customer is added",
        "webhooks.event.contactDeleted" to "A customer is erased",
        "webhooks.event.messageDeleted" to "A message is deleted",
        "webhooks.event.conversationDeleted" to "A conversation is deleted",
        "webhooks.event.callDeleted" to "A call or voicemail is deleted",
        "webhooks.event.paymentPaid" to "A payment is received",
        "webhooks.event.paymentRefunded" to "A payment is refunded",
        "webhooks.event.quoteAccepted" to "A quote is accepted",

        "webhooks.urlError.notAUrl" to "That doesn't look like a web address.",
        "webhooks.urlError.notHttps" to
            "The address has to start with https://. With http, somebody else could " +
            "read your customers' messages on the way.",
        "webhooks.urlError.otherPort" to
            "We can't send to an address with a number like :8443 in it. Take the number out.",
        "webhooks.urlError.privateHost" to
            "That address is inside a private network, so we can't reach it from " +
            "the internet.",
        "webhooks.urlError.loopbackHost" to
            "That address points back at the machine making the request, so nothing " +
            "would receive it.",
        "webhooks.urlError.ourOwnHost" to "That address points back at us.",
        "webhooks.urlError.hasCredentials" to
            "Take the username and password out of the address. The signing key is " +
            "how we prove it's us.",
        "webhooks.urlError.tooLong" to "That address is too long.",
    )

    override val frCA = mapOf(
        "webhooks.navWebhooks" to "Connexions",
        "webhooks.navWebhooksDesc" to
            "Envoyez ce qui se passe ici à vos autres applications",

        "webhooks.title" to "Connexions",
        "webhooks.intro" to
            "Envoyez ce qui se passe ici à vos autres applications, comme un outil de " +
            "planification ou de comptabilité.",
        "webhooks.developerGuide" to "Instructions pour votre développeur",
        "webhooks.developerGuidePage" to "https://loonext.com/fr/developpeurs",

        "webhooks.empty" to "Rien n'est connecté pour l'instant.",
        "webhooks.emptyBody" to
            "Ajoutez l'adresse de votre application et nous lui enverrons ce qui se " +
            "passe ici. Vous pouvez faire un test avant tout envoi réel.",
        "webhooks.addAction" to "Ajouter une connexion",
        "webhooks.capReached" to
            "Vous avez atteint la limite de {count} connexions. Retirez-en une pour " +
            "en ajouter une autre.",
        "webhooks.loadFailed" to "Impossible de charger vos connexions. Réessayez.",

        "webhooks.statusNeverUsed" to "Pas encore utilisée",
        "webhooks.statusFailing" to "Nouvel essai",
        "webhooks.statusPaused" to "En pause",
        "webhooks.statusStopped" to "Arrêtée",
        "webhooks.lastSuccess" to "Dernière livraison {when}",
        "webhooks.failingBody" to
            "La dernière tentative a été refusée. Nous continuerons d'essayer, à " +
            "intervalles plus longs.",
        "webhooks.stoppedBody" to
            "Votre application a refusé trop d'envois et nous avons arrêté. Ce qui " +
            "s'est passé depuis n'a pas été envoyé.",
        "webhooks.resumeAction" to "Réactiver",
        "webhooks.pauseAction" to "Mettre en pause",

        "webhooks.addTitle" to "Ajouter une connexion",
        "webhooks.editTitle" to "Modifier la connexion",
        "webhooks.editAction" to "Modifier",
        "webhooks.changeAddress" to "Changer l'adresse",
        "webhooks.urlLabel" to "Où devons-nous l'envoyer ?",
        "webhooks.nameLabel" to "Nom (facultatif)",
        "webhooks.namePlaceholder" to "Outil de planification",
        "webhooks.eventsLabel" to "Qu'est-ce qu'on envoie ?",
        "webhooks.everything" to "Tout",
        "webhooks.eventsSome" to "{count} sur {total}",
        "webhooks.sendEverything" to "Envoyer tout ce qui se passe",
        "webhooks.saveAction" to "Enregistrer",
        "webhooks.cancelAction" to "Annuler",
        "webhooks.savingAction" to "Enregistrement…",
        "webhooks.saved" to "Enregistré",
        "webhooks.savedAndOn" to "Enregistré. Les envois ont repris.",

        "webhooks.secretTitle" to "Copiez votre clé de signature maintenant",
        "webhooks.secretBody" to
            "Votre application s'en sert pour vérifier qu'une livraison vient bien de " +
            "nous. Nous ne pourrons plus vous la montrer. Si vous la perdez, " +
            "créez-en une nouvelle, et celle-ci cessera de fonctionner.",
        "webhooks.secretCopy" to "Copier",
        "webhooks.secretCopied" to "Copiée",
        "webhooks.secretDone" to "Je l'ai enregistrée",

        "webhooks.testAction" to "Envoyer un test",
        "webhooks.testSending" to "Envoi…",
        "webhooks.testOk" to "Votre application a répondu. Cette connexion fonctionne.",
        "webhooks.testRefused" to
            "Votre application a répondu {status}. Elle est joignable, mais elle a " +
            "refusé ceci.",
        "webhooks.testUnreachable" to
            "Nous n'avons pas pu joindre cette adresse du tout.",
        "webhooks.testTimeout" to "Cette adresse a mis trop de temps à répondre.",

        "webhooks.rotateAction" to "Créer une nouvelle clé de signature",
        "webhooks.rotateTitle" to "Créer une nouvelle clé de signature ?",
        "webhooks.rotateBody" to
            "La clé actuelle cesse de fonctionner immédiatement, et les livraisons " +
            "seront refusées tant que votre application n'aura pas la nouvelle.",
        "webhooks.rotateConfirm" to "Créer une nouvelle clé",

        "webhooks.deleteAction" to "Retirer",
        "webhooks.deleteTitle" to "Retirer « {name} » ?",
        "webhooks.deleteBody" to "Cette application ne recevra plus rien de Loonext.",
        "webhooks.deleteConfirm" to "La retirer",
        "webhooks.keepIt" to "La garder",

        "webhooks.deliveriesAction" to "Livraisons récentes",
        "webhooks.deliveriesTitle" to "Livraisons récentes",
        "webhooks.deliveriesMore" to "Afficher plus",
        "webhooks.deliveriesEmpty" to "Rien n'a encore été envoyé à cette adresse.",
        "webhooks.deliveryPending" to "En attente de reprise",
        "webhooks.deliveryFailed" to "Abandonné",
        "webhooks.deliveryDelivering" to "Envoi en cours",
        "webhooks.deliveryAnswered" to "Votre application a répondu {status}.",

        "webhooks.event.messageReceived" to "Un client vous écrit",
        "webhooks.event.messageSent" to "Vous écrivez à un client",
        "webhooks.event.messageFailed" to "Un message ne passe pas",
        "webhooks.event.callCompleted" to "Un appel se termine",
        "webhooks.event.voicemailReceived" to "Quelqu'un laisse un message vocal",
        "webhooks.event.taskCreated" to "Une tâche est ajoutée",
        "webhooks.event.taskCompleted" to "Une tâche est terminée",
        "webhooks.event.contactCreated" to "Un nouveau client est ajouté",
        "webhooks.event.contactDeleted" to "Les données d’un client sont effacées",
        "webhooks.event.messageDeleted" to "Un message est supprimé",
        "webhooks.event.conversationDeleted" to "Une conversation est supprimée",
        "webhooks.event.callDeleted" to "Un appel ou un message vocal est supprimé",
        "webhooks.event.paymentPaid" to "Un paiement est reçu",
        "webhooks.event.paymentRefunded" to "Un paiement est remboursé",
        "webhooks.event.quoteAccepted" to "Un devis est accepté",

        "webhooks.urlError.notAUrl" to "Ça ne ressemble pas à une adresse web.",
        "webhooks.urlError.notHttps" to
            "L'adresse doit commencer par https://. Avec http, quelqu'un d'autre " +
            "pourrait lire les messages de vos clients en chemin.",
        "webhooks.urlError.otherPort" to
            "Nous ne pouvons pas envoyer à une adresse qui contient un numéro comme :8443. Retirez ce numéro.",
        "webhooks.urlError.privateHost" to
            "Cette adresse se trouve dans un réseau privé, alors nous ne pouvons " +
            "pas la joindre depuis Internet.",
        "webhooks.urlError.loopbackHost" to
            "Cette adresse pointe vers la machine qui fait la demande, alors " +
            "personne ne recevrait rien.",
        "webhooks.urlError.ourOwnHost" to "Cette adresse pointe vers nous.",
        "webhooks.urlError.hasCredentials" to
            "Retirez le nom d'utilisateur et le mot de passe de l'adresse. La clé de " +
            "signature prouve que c'est bien nous.",
        "webhooks.urlError.tooLong" to "Cette adresse est trop longue.",
    )
}
