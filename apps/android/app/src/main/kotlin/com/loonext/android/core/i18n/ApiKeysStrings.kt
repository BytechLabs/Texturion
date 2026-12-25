package com.loonext.android.core.i18n

/**
 * #243 — the words the API keys section says, in both languages.
 *
 * Generated from the web catalogue (`apps/web/src/i18n/sections/apiKeys.ts`)
 * rather than hand-carried, for the reason the webhooks section records:
 * three clients saying almost the same thing in slightly different words is
 * how a customer on two devices ends up unsure they are looking at the same
 * feature, and how a translator ends up reviewing one sentence three times.
 *
 * ## The one place this screen disagrees with its neighbour
 *
 * Connections opens its form with every event ticked. This one opens with only
 * the READ scopes ticked, and the copy says so — because the same Smart
 * Default reasoning points the other way when the default is a PERMISSION. A
 * key that can write everything by default is a key nobody chose the reach of.
 */
object ApiKeysStrings : AppStrings.Section {
    override val en = mapOf(
        "apiKeys.navApiKeys" to "API keys",
        "apiKeys.navApiKeysDesc" to "Let another app read or update this workspace",
        "apiKeys.title" to "API keys",
        "apiKeys.intro" to
            "Let another app read or update this workspace. Give each app its own " +
            "key, so you can switch one off without stopping the others.",
        "apiKeys.empty" to "No keys yet.",
        "apiKeys.createAction" to "Create a key",
        "apiKeys.capReached" to
            "You've reached the limit of {count} active keys. Switch one off to " +
            "create another.",
        "apiKeys.loadFailed" to "Couldn't load your keys. Try again.",
        "apiKeys.lastUsed" to "Last used {when}",
        "apiKeys.neverUsed" to "Never used",
        "apiKeys.revoked" to "Switched off",
        "apiKeys.createTitle" to "Create a key",
        "apiKeys.nameLabel" to "What is this key for?",
        "apiKeys.namePlaceholder" to "Scheduling tool",
        "apiKeys.scopesLabel" to "What should it be able to do?",
        "apiKeys.scopesHint" to
            "Reading is on to start with. Turn on only what the app needs: anyone who " +
            "gets hold of the key can do everything that's turned on.",
        "apiKeys.saveAction" to "Create key",
        "apiKeys.savingAction" to "Creating…",
        "apiKeys.cancelAction" to "Cancel",
        "apiKeys.tokenTitle" to "Copy your key now",
        "apiKeys.tokenBody" to
            "We can only show it once. Paste it into the other app before you close " +
            "this. If you lose it, switch this key off and create another.",
        "apiKeys.tokenCopy" to "Copy",
        "apiKeys.tokenCopied" to "Copied",
        "apiKeys.tokenDone" to "I've saved it",
        "apiKeys.revokeAction" to "Switch off",
        "apiKeys.revokeTitle" to "Switch off this key?",
        "apiKeys.revokeBody" to
            "Whatever uses it stops working right away. A key can't be turned back " +
            "on, so you would create a new one and update the other app.",
        "apiKeys.revokeUsedWarning" to
            "It was last used {when}, so an app probably still needs it.",
        "apiKeys.revokeConfirm" to "Switch it off",
        "apiKeys.keepIt" to "Keep it",
        "apiKeys.scope.conversationsRead" to "See conversations",
        "apiKeys.scope.messagesRead" to "Read messages in a conversation",
        "apiKeys.scope.messagesSend" to "Send texts to your customers",
        "apiKeys.scope.contactsRead" to "See your customer list",
        "apiKeys.scope.contactsWrite" to "Add and update customers",
        "apiKeys.scope.tasksRead" to "See tasks",
        "apiKeys.scope.tasksWrite" to "Add and update tasks",
        "apiKeys.scope.webhooksManage" to "Set up its own connections",
    )

    override val frCA = mapOf(
        "apiKeys.navApiKeys" to "Clés API",
        "apiKeys.navApiKeysDesc" to
            "Permettez à une autre application de lire ou modifier cet espace",
        "apiKeys.title" to "Clés API",
        "apiKeys.intro" to
            "Permettez à une autre application de lire ou modifier cet espace. Donnez " +
            "à chaque application sa propre clé, pour pouvoir en désactiver une sans " +
            "arrêter les autres.",
        "apiKeys.empty" to "Aucune clé pour l'instant.",
        "apiKeys.createAction" to "Créer une clé",
        "apiKeys.capReached" to
            "Vous avez atteint la limite de {count} clés actives. Désactivez-en une " +
            "pour en créer une autre.",
        "apiKeys.loadFailed" to "Impossible de charger vos clés. Réessayez.",
        "apiKeys.lastUsed" to "Dernière utilisation {when}",
        "apiKeys.neverUsed" to "Jamais utilisée",
        "apiKeys.revoked" to "Désactivées",
        "apiKeys.createTitle" to "Créer une clé",
        "apiKeys.nameLabel" to "À quoi sert cette clé ?",
        "apiKeys.namePlaceholder" to "Outil de planification",
        "apiKeys.scopesLabel" to "Qu'est-ce qu'elle devrait pouvoir faire ?",
        "apiKeys.scopesHint" to
            "La lecture est activée au départ. N'activez que ce dont l'application a " +
            "besoin : quiconque obtient la clé peut faire tout ce qui est activé.",
        "apiKeys.saveAction" to "Créer la clé",
        "apiKeys.savingAction" to "Création…",
        "apiKeys.cancelAction" to "Annuler",
        "apiKeys.tokenTitle" to "Copiez votre clé maintenant",
        "apiKeys.tokenBody" to
            "Nous ne pouvons la montrer qu'une fois. Collez-la dans l'autre " +
            "application avant de fermer. Si vous la perdez, désactivez cette clé et " +
            "créez-en une autre.",
        "apiKeys.tokenCopy" to "Copier",
        "apiKeys.tokenCopied" to "Copiée",
        "apiKeys.tokenDone" to "Je l'ai enregistrée",
        "apiKeys.revokeAction" to "Désactiver",
        "apiKeys.revokeTitle" to "Désactiver cette clé ?",
        "apiKeys.revokeBody" to
            "Ce qui l'utilise cesse de fonctionner immédiatement. Une clé ne peut pas " +
            "être réactivée : il faudrait en créer une nouvelle et mettre à jour " +
            "l'autre application.",
        "apiKeys.revokeUsedWarning" to
            "Dernière utilisation : {when}. Une application en a probablement encore " +
            "besoin.",
        "apiKeys.revokeConfirm" to "La désactiver",
        "apiKeys.keepIt" to "La garder",
        "apiKeys.scope.conversationsRead" to "Voir les conversations",
        "apiKeys.scope.messagesRead" to "Lire les messages d'une conversation",
        "apiKeys.scope.messagesSend" to "Envoyer des messages à vos clients",
        "apiKeys.scope.contactsRead" to "Voir votre liste de clients",
        "apiKeys.scope.contactsWrite" to "Ajouter et modifier des clients",
        "apiKeys.scope.tasksRead" to "Voir les tâches",
        "apiKeys.scope.tasksWrite" to "Ajouter et modifier des tâches",
        "apiKeys.scope.webhooksManage" to "Configurer ses propres connexions",
    )
}
