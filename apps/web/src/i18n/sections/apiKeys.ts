/**
 * #243 — the words the API keys section says, in both languages.
 *
 * ## The one place this screen deliberately disagrees with its neighbour
 *
 * Connections opens its form with every event ticked, because subscribing to
 * nothing is a mistake and eight empty boxes is where somebody gives up. This
 * screen opens with only the READ scopes ticked, and the copy says so out loud
 * — because the same Smart Default reasoning points the other way when the
 * default is a permission. A key that can write everything by default is a
 * key nobody chose the reach of.
 *
 * The reads are still a default rather than an empty form: reporting and
 * syncing are what a first integration does, and somebody who needs writing
 * knows they do.
 *
 * ## Register
 *
 * Written for the owner who was told to "get an API key", not the developer
 * they hired. So: "key", "what it can do", "last used" — and the token is
 * explained by what happens if it leaks rather than by what it is.
 */
import type { Translated } from "../translated";

export const apiKeysEn = {
  navApiKeys: "API keys",
  navApiKeysDesc: "Let another app read or update this workspace",

  title: "API keys",
  intro:
    "Let another app read or update this workspace. Give each app its own " +
    "key, so you can switch one off without stopping the others.",

  /* The list */
  empty: "No keys yet.",
  createAction: "Create a key",
  capReached:
    "You've reached the limit of {count} active keys. Switch one off to " +
    "create another.",
  loadFailed: "Couldn't load your keys. Try again.",

  /* One key */
  lastUsed: "Last used {when}",
  neverUsed: "Never used",
  revoked: "Switched off",

  /* Create */
  createTitle: "Create a key",
  nameLabel: "What is this key for?",
  namePlaceholder: "Scheduling tool",
  scopesLabel: "What should it be able to do?",
  scopesHint:
    "Reading is on to start with. Turn on only what the app needs: anyone " +
    "who gets hold of the key can do everything that's turned on.",
  saveAction: "Create key",
  savingAction: "Creating…",
  cancelAction: "Cancel",

  /* The one-time token */
  tokenTitle: "Copy your key now",
  tokenBody:
    "We can only show it once. Paste it into the other app before you close " +
    "this. If you lose it, switch this key off and create another.",
  tokenCopy: "Copy",
  tokenCopied: "Copied",
  tokenDone: "I've saved it",

  /* Revoke */
  revokeAction: "Switch off",
  revokeTitle: "Switch off this key?",
  revokeBody:
    "Whatever uses it stops working right away. A key can't be turned back " +
    "on, so you would create a new one and update the other app.",
  revokeUsedWarning:
    "It was last used {when}, so an app probably still needs it.",
  revokeConfirm: "Switch it off",
  keepIt: "Keep it",

  /* Scope names, said as what the key can do */
  "scope.conversationsRead": "See conversations",
  "scope.messagesRead": "Read messages in a conversation",
  "scope.messagesSend": "Send texts to your customers",
  "scope.contactsRead": "See your customer list",
  "scope.contactsWrite": "Add and update customers",
  "scope.tasksRead": "See tasks",
  "scope.tasksWrite": "Add and update tasks",
  "scope.webhooksManage": "Set up its own connections",
} as const;

export const apiKeysFr: Translated<typeof apiKeysEn> = {
  navApiKeys: "Clés API",
  navApiKeysDesc: "Permettez à une autre application de lire ou modifier cet espace",

  title: "Clés API",
  intro:
    "Permettez à une autre application de lire ou modifier cet espace. " +
    "Donnez à chaque application sa propre clé, pour pouvoir en désactiver " +
    "une sans arrêter les autres.",

  empty: "Aucune clé pour l'instant.",
  createAction: "Créer une clé",
  capReached:
    "Vous avez atteint la limite de {count} clés actives. Désactivez-en une " +
    "pour en créer une autre.",
  loadFailed: "Impossible de charger vos clés. Réessayez.",

  lastUsed: "Dernière utilisation {when}",
  neverUsed: "Jamais utilisée",
  revoked: "Désactivées",

  createTitle: "Créer une clé",
  nameLabel: "À quoi sert cette clé ?",
  namePlaceholder: "Outil de planification",
  scopesLabel: "Qu'est-ce qu'elle devrait pouvoir faire ?",
  scopesHint:
    "La lecture est activée au départ. N'activez que ce dont l'application " +
    "a besoin : quiconque obtient la clé peut faire tout ce qui est activé.",
  saveAction: "Créer la clé",
  savingAction: "Création…",
  cancelAction: "Annuler",

  tokenTitle: "Copiez votre clé maintenant",
  tokenBody:
    "Nous ne pouvons la montrer qu'une fois. Collez-la dans l'autre " +
    "application avant de fermer. Si vous la perdez, désactivez cette clé " +
    "et créez-en une autre.",
  tokenCopy: "Copier",
  tokenCopied: "Copiée",
  tokenDone: "Je l'ai enregistrée",

  revokeAction: "Désactiver",
  revokeTitle: "Désactiver cette clé ?",
  revokeBody:
    "Ce qui l'utilise cesse de fonctionner immédiatement. Une clé ne peut " +
    "pas être réactivée : il faudrait en créer une nouvelle et mettre à " +
    "jour l'autre application.",
  revokeUsedWarning:
    "Dernière utilisation : {when}. Une application en a probablement " +
    "encore besoin.",
  revokeConfirm: "La désactiver",
  keepIt: "La garder",

  "scope.conversationsRead": "Voir les conversations",
  "scope.messagesRead": "Lire les messages d'une conversation",
  "scope.messagesSend": "Envoyer des messages à vos clients",
  "scope.contactsRead": "Voir votre liste de clients",
  "scope.contactsWrite": "Ajouter et modifier des clients",
  "scope.tasksRead": "Voir les tâches",
  "scope.tasksWrite": "Ajouter et modifier des tâches",
  "scope.webhooksManage": "Configurer ses propres connexions",
};
