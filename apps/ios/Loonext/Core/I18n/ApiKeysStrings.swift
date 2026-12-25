import Foundation

/// #243 — the words the API keys section says, in both languages.
///
/// Generated from the Android catalogue (`core/i18n/ApiKeysStrings.kt`), which
/// was itself generated from the web's. Third client, and the third time that
/// route has paid for itself: hand-carrying the sentences is what produced the
/// parity gaps this repo keeps paying for, and a crew that switches devices
/// should not meet a different product.
///
/// ## The one place this screen disagrees with its neighbour
///
/// Connections opens its form with every event ticked. This one opens with only
/// the READ scopes ticked, and the copy says so — because the same Smart
/// Default reasoning points the other way when the default is a PERMISSION. A
/// key that can write everything by default is a key nobody chose the reach of.
enum ApiKeysStrings {
    static let section = AppStrings.Section(
        name: "ApiKeysStrings",
        en: [
            "apiKeys.navApiKeys": "API keys",
            "apiKeys.navApiKeysDesc": "Let another app read or update this workspace",
            "apiKeys.title": "API keys",
            "apiKeys.intro":
                "Let another app read or update this workspace. Give each app its own "
                + "key, so you can switch one off without stopping the others.",
            "apiKeys.empty": "No keys yet.",
            "apiKeys.createAction": "Create a key",
            "apiKeys.capReached":
                "You've reached the limit of {count} active keys. Switch one off to create "
                + "another.",
            "apiKeys.loadFailed": "Couldn't load your keys. Try again.",
            "apiKeys.lastUsed": "Last used {when}",
            "apiKeys.neverUsed": "Never used",
            "apiKeys.revoked": "Switched off",
            "apiKeys.createTitle": "Create a key",
            "apiKeys.nameLabel": "What is this key for?",
            "apiKeys.namePlaceholder": "Scheduling tool",
            "apiKeys.scopesLabel": "What should it be able to do?",
            "apiKeys.scopesHint":
                "Reading is on to start with. Turn on only what the app needs: anyone who "
                + "gets hold of the key can do everything that's turned on.",
            "apiKeys.saveAction": "Create key",
            "apiKeys.savingAction": "Creating…",
            "apiKeys.cancelAction": "Cancel",
            "apiKeys.tokenTitle": "Copy your key now",
            "apiKeys.tokenBody":
                "We can only show it once. Paste it into the other app before you close "
                + "this. If you lose it, switch this key off and create another.",
            "apiKeys.tokenCopy": "Copy",
            "apiKeys.tokenCopied": "Copied",
            "apiKeys.tokenDone": "I've saved it",
            "apiKeys.revokeAction": "Switch off",
            "apiKeys.revokeTitle": "Switch off this key?",
            "apiKeys.revokeBody":
                "Whatever uses it stops working right away. A key can't be turned back "
                + "on, so you would create a new one and update the other app.",
            "apiKeys.revokeUsedWarning":
                "It was last used {when}, so an app probably still needs it.",
            "apiKeys.revokeConfirm": "Switch it off",
            "apiKeys.keepIt": "Keep it",
            "apiKeys.scope.conversationsRead": "See conversations",
            "apiKeys.scope.messagesRead": "Read messages in a conversation",
            "apiKeys.scope.messagesSend": "Send texts to your customers",
            "apiKeys.scope.contactsRead": "See your customer list",
            "apiKeys.scope.contactsWrite": "Add and update customers",
            "apiKeys.scope.tasksRead": "See tasks",
            "apiKeys.scope.tasksWrite": "Add and update tasks",
            "apiKeys.scope.webhooksManage": "Set up its own connections",
        ],
        frCA: [
            "apiKeys.navApiKeys": "Clés API",
            "apiKeys.navApiKeysDesc":
                "Permettez à une autre application de lire ou modifier cet espace",
            "apiKeys.title": "Clés API",
            "apiKeys.intro":
                "Permettez à une autre application de lire ou modifier cet espace. Donnez "
                + "à chaque application sa propre clé, pour pouvoir en désactiver une sans "
                + "arrêter les autres.",
            "apiKeys.empty": "Aucune clé pour l'instant.",
            "apiKeys.createAction": "Créer une clé",
            "apiKeys.capReached":
                "Vous avez atteint la limite de {count} clés actives. Désactivez-en une "
                + "pour en créer une autre.",
            "apiKeys.loadFailed": "Impossible de charger vos clés. Réessayez.",
            "apiKeys.lastUsed": "Dernière utilisation {when}",
            "apiKeys.neverUsed": "Jamais utilisée",
            "apiKeys.revoked": "Désactivées",
            "apiKeys.createTitle": "Créer une clé",
            "apiKeys.nameLabel": "À quoi sert cette clé ?",
            "apiKeys.namePlaceholder": "Outil de planification",
            "apiKeys.scopesLabel": "Qu'est-ce qu'elle devrait pouvoir faire ?",
            "apiKeys.scopesHint":
                "La lecture est activée au départ. N'activez que ce dont l'application a "
                + "besoin : quiconque obtient la clé peut faire tout ce qui est activé.",
            "apiKeys.saveAction": "Créer la clé",
            "apiKeys.savingAction": "Création…",
            "apiKeys.cancelAction": "Annuler",
            "apiKeys.tokenTitle": "Copiez votre clé maintenant",
            "apiKeys.tokenBody":
                "Nous ne pouvons la montrer qu'une fois. Collez-la dans l'autre "
                + "application avant de fermer. Si vous la perdez, désactivez cette clé et "
                + "créez-en une autre.",
            "apiKeys.tokenCopy": "Copier",
            "apiKeys.tokenCopied": "Copiée",
            "apiKeys.tokenDone": "Je l'ai enregistrée",
            "apiKeys.revokeAction": "Désactiver",
            "apiKeys.revokeTitle": "Désactiver cette clé ?",
            "apiKeys.revokeBody":
                "Ce qui l'utilise cesse de fonctionner immédiatement. Une clé ne peut pas "
                + "être réactivée : il faudrait en créer une nouvelle et mettre à jour "
                + "l'autre application.",
            "apiKeys.revokeUsedWarning":
                "Dernière utilisation : {when}. Une application en a probablement encore "
                + "besoin.",
            "apiKeys.revokeConfirm": "La désactiver",
            "apiKeys.keepIt": "La garder",
            "apiKeys.scope.conversationsRead": "Voir les conversations",
            "apiKeys.scope.messagesRead": "Lire les messages d'une conversation",
            "apiKeys.scope.messagesSend": "Envoyer des messages à vos clients",
            "apiKeys.scope.contactsRead": "Voir votre liste de clients",
            "apiKeys.scope.contactsWrite": "Ajouter et modifier des clients",
            "apiKeys.scope.tasksRead": "Voir les tâches",
            "apiKeys.scope.tasksWrite": "Ajouter et modifier des tâches",
            "apiKeys.scope.webhooksManage": "Configurer ses propres connexions",
        ]
    )
}
