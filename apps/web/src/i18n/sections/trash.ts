/**
 * The words for deleting records and the Trash they wait in (#691).
 *
 * Two promises are repeated wherever they apply, because they are the two
 * things people assume wrongly: a text that was already sent stays on the
 * customer's phone, and an opt-out (STOP) outlives every delete.
 */
import type { Translated } from "../translated";

export const trashEn = {
  // Shared
  restored: "Restored",
  restoredOneMissed: "Restored. One scheduled text missed its send time.",
  restoredManyMissed: "Restored. {count} scheduled texts missed their send times.",
  restoreFailed: "Couldn't restore that. Try again in a moment.",
  keep: "Keep it",
  moveToTrash: "Move to Trash",
  linkedJobErase: "Task #{number} is linked to this record. If you keep a task, its date, crew, comments and files stay. Its title, description and address are cleared when this record is permanently erased.",
  linkedJobLoadFailed: "Couldn't check the linked task.",
  linkedJob: "Linked task #{number}",
  includesJob: "Includes task #{number}",

  // Message
  deleteMessage: "Delete message",
  deleteNote: "Delete note",
  deleteMessageOnly: "Delete text only",
  deleteMessageAndJob: "Delete text and task",
  deleteNoteOnly: "Delete note only",
  deleteNoteAndJob: "Delete note and task",
  messageDeleted: "Message moved to Trash",
  messageDeletedSent:
    "Message moved to Trash. Removed from Loonext only; the customer still has the text.",
  noteDeleted: "Note moved to Trash",
  messageDeleteFailed: "Couldn't delete that message. Try again in a moment.",

  // Conversation
  deleteConversation: "Delete conversation",
  deleteConversationTitle: "Delete this conversation?",
  deleteConversationsTitle: "Delete {count} conversations?",
  deleteConversationBody:
    "Messages, calls, and tasks go to the Trash for 30 days. Scheduled texts and reminders stop while the conversation is there. Texts you already sent stay on the customer's phone. If the customer texted STOP, that stays on record.",
  conversationDeleted: "Conversation moved to Trash",
  conversationsDeleted: "{count} conversations moved to Trash",
  conversationDeleteFailed:
    "Couldn't delete the conversation. Try again in a moment.",
  conversationsDeletedPartial:
    "{done} of {total} conversations moved to Trash. The rest couldn't be deleted.",
  bulkDelete: "Delete",

  // Calls
  callActionsAria: "Actions for the call from {name}",
  deleteCall: "Delete call",
  deleteCallOnly: "Delete call only",
  deleteCallAndJob: "Delete call and task",
  deleteVoicemail: "Delete voicemail",
  callDeleted: "Call moved to Trash",
  voicemailDeleted: "Voicemail moved to Trash. The call stays in your log.",
  callDeleteFailed: "Couldn't delete the call. Try again in a moment.",
  voicemailDeleteFailed: "Couldn't delete the voicemail. Try again in a moment.",

  // Trash page
  navLink: "Trash",
  title: "Trash",
  /** #710: on a delete toast, beside Undo. */
  viewTrash: "View Trash",
  description:
    "Deleted conversations, messages, calls and voicemails wait here for 30 days, then they're erased for good.",
  noAccess: "Only people who can delete records can open the Trash.",
  loadFailed: "Couldn't load the Trash.",
  emptyTitle: "The Trash is empty",
  emptyBody:
    "When someone deletes a conversation, message, call or voicemail, it waits here for 30 days.",
  kindConversation: "Conversation",
  kindMessage: "Message",
  kindNote: "Note",
  kindCall: "Call",
  kindVoicemail: "Voicemail",
  kindContact: "Contact",
  contactDeleted: "Contact moved to Trash",
  unknownContact: "Unknown contact",
  messageCountOne: "{count} message",
  messageCountMany: "{count} messages",
  messageOutbound: "Sent to them",
  messageInbound: "From them",
  noSnippet: "No text",
  callOutcomeAnswered: "Answered",
  callOutcomeMissed: "Missed",
  callOutcomeVoicemail: "Went to voicemail",
  callWithVoicemail: "Includes a voicemail",
  voicemailLength: "{seconds}s voicemail",
  deletedByLine: "Deleted {when} by {who}",
  deletedByUnknown: "Deleted {when}",
  someone: "someone",
  you: "you",
  daysLeftMany: "{count} days left",
  daysLeftOne: "1 day left",
  daysLeftToday: "Erased within a day",
  restore: "Restore",
  restoring: "Restoring…",
  deleteForever: "Delete forever",
  loadMore: "Show more",
  loadingMore: "Loading…",
  deleteForeverTitle: "Delete this forever?",
  deleteForeverBody:
    "{what} will be erased now, along with its recordings, photos and transcripts. This can't be undone and nobody can restore it. Opt-outs and billing records are kept.",
  deleteForeverType: "Type {word} to confirm",
  confirmWord: "DELETE",
  deleteForeverConfirm: "Delete forever",
  deleteForeverWorking: "Deleting…",
  deletedForever: "Deleted forever",
  deleteForeverFailed: "Couldn't delete that. Try again in a moment.",

  // Audit sentences (Settings > History)
  auditActionDeleted: "Deleted a record",
  auditActionRestored: "Restored from the Trash",
  auditActionPurged: "Erased for good",
  auditDeleted: "{who} deleted {what}",
  auditRestored: "{who} restored {what} from the Trash",
  auditPurgedByExpiry: "{what} was erased after 30 days in the Trash",
  auditPurgedByPerson: "{who} erased {what} for good",
  auditTargetMessage: "a message",
  auditTargetConversation: "a conversation",
  auditTargetCall: "a call",
  auditTargetVoicemail: "a voicemail",
  auditTargetContact: "a contact",
  auditTargetOther: "a record",
} as const;

export const trashFr: Translated<typeof trashEn> = {
  restored: "Restauré",
  restoredOneMissed: "Restauré. Un texto programmé a dépassé son heure d’envoi.",
  restoredManyMissed: "Restauré. {count} textos programmés ont dépassé leur heure d’envoi.",
  restoreFailed: "Impossible de restaurer. Réessayez dans un instant.",
  keep: "Le garder",
  moveToTrash: "Mettre à la corbeille",
  linkedJobErase: "La tâche nº {number} est liée à cet élément. Si vous conservez une tâche, sa date, son équipe, ses commentaires et ses fichiers restent. Son titre, sa description et son adresse sont effacés lors de la suppression définitive de cet élément.",
  linkedJobLoadFailed: "Impossible de vérifier la tâche liée.",
  linkedJob: "Tâche liée nº {number}",
  includesJob: "Inclut la tâche nº {number}",

  deleteMessage: "Supprimer le message",
  deleteNote: "Supprimer la note",
  deleteMessageOnly: "Supprimer le texto seulement",
  deleteMessageAndJob: "Supprimer le texto et la tâche",
  deleteNoteOnly: "Supprimer la note seulement",
  deleteNoteAndJob: "Supprimer la note et la tâche",
  messageDeleted: "Message mis à la corbeille",
  messageDeletedSent:
    "Message mis à la corbeille. Retiré de Loonext seulement; le client a toujours le texto.",
  noteDeleted: "Note mise à la corbeille",
  messageDeleteFailed:
    "Impossible de supprimer ce message. Réessayez dans un instant.",

  deleteConversation: "Supprimer la conversation",
  deleteConversationTitle: "Supprimer cette conversation?",
  deleteConversationsTitle: "Supprimer {count} conversations?",
  deleteConversationBody:
    "Les messages, les appels et les tâches vont à la corbeille pendant 30 jours. Les textos programmés et les rappels sont interrompus tant que la conversation s’y trouve. Les textos déjà envoyés restent sur le téléphone du client. Si le client a écrit STOP, cela reste au dossier.",
  conversationDeleted: "Conversation mise à la corbeille",
  conversationsDeleted: "{count} conversations mises à la corbeille",
  conversationDeleteFailed:
    "Impossible de supprimer la conversation. Réessayez dans un instant.",
  conversationsDeletedPartial:
    "{done} conversations sur {total} mises à la corbeille. Les autres n'ont pas pu être supprimées.",
  bulkDelete: "Supprimer",

  callActionsAria: "Actions pour l'appel de {name}",
  deleteCall: "Supprimer l'appel",
  deleteCallOnly: "Supprimer l’appel seulement",
  deleteCallAndJob: "Supprimer l’appel et la tâche",
  deleteVoicemail: "Supprimer le message vocal",
  callDeleted: "Appel mis à la corbeille",
  voicemailDeleted:
    "Message vocal mis à la corbeille. L'appel reste dans votre journal.",
  callDeleteFailed: "Impossible de supprimer l'appel. Réessayez dans un instant.",
  voicemailDeleteFailed:
    "Impossible de supprimer le message vocal. Réessayez dans un instant.",

  navLink: "Corbeille",
  title: "Corbeille",
  viewTrash: "Voir la corbeille",
  description:
    "Les conversations, messages, appels et messages vocaux supprimés attendent ici pendant 30 jours, puis ils sont effacés définitivement.",
  noAccess:
    "Seules les personnes qui peuvent supprimer des données peuvent ouvrir la corbeille.",
  loadFailed: "Impossible de charger la corbeille.",
  emptyTitle: "La corbeille est vide",
  emptyBody:
    "Quand quelqu'un supprime une conversation, un message, un appel ou un message vocal, il attend ici pendant 30 jours.",
  kindConversation: "Conversation",
  kindMessage: "Message",
  kindNote: "Note",
  kindCall: "Appel",
  kindVoicemail: "Message vocal",
  kindContact: "Contact",
  contactDeleted: "Contact déplacé dans la corbeille",
  unknownContact: "Contact inconnu",
  messageCountOne: "{count} message",
  messageCountMany: "{count} messages",
  messageOutbound: "Envoyé au client",
  messageInbound: "Reçu du client",
  noSnippet: "Aucun texte",
  callOutcomeAnswered: "Répondu",
  callOutcomeMissed: "Manqué",
  callOutcomeVoicemail: "Allé à la boîte vocale",
  callWithVoicemail: "Comprend un message vocal",
  voicemailLength: "Message vocal de {seconds} s",
  deletedByLine: "Supprimé {when} par {who}",
  deletedByUnknown: "Supprimé {when}",
  someone: "quelqu'un",
  you: "vous",
  daysLeftMany: "{count} jours restants",
  daysLeftOne: "1 jour restant",
  daysLeftToday: "Effacé d'ici un jour",
  restore: "Restaurer",
  restoring: "Restauration…",
  deleteForever: "Supprimer définitivement",
  loadMore: "Afficher plus",
  loadingMore: "Chargement…",
  deleteForeverTitle: "Supprimer définitivement?",
  deleteForeverBody:
    "{what} sera effacé maintenant, avec ses enregistrements, photos et transcriptions. Cette action est irréversible et personne ne pourra le restaurer. Les désabonnements et les dossiers de facturation sont conservés.",
  deleteForeverType: "Tapez {word} pour confirmer",
  confirmWord: "SUPPRIMER",
  deleteForeverConfirm: "Supprimer définitivement",
  deleteForeverWorking: "Suppression…",
  deletedForever: "Supprimé définitivement",
  deleteForeverFailed: "Impossible de supprimer. Réessayez dans un instant.",

  auditActionDeleted: "A supprimé un élément",
  auditActionRestored: "A restauré depuis la corbeille",
  auditActionPurged: "A effacé définitivement",
  auditDeleted: "{who} a supprimé {what}",
  auditRestored: "{who} a restauré {what} depuis la corbeille",
  auditPurgedByExpiry: "{what} a été effacé après 30 jours dans la corbeille",
  auditPurgedByPerson: "{who} a effacé définitivement {what}",
  auditTargetMessage: "un message",
  auditTargetConversation: "une conversation",
  auditTargetCall: "un appel",
  auditTargetVoicemail: "un message vocal",
  auditTargetContact: "un contact",
  auditTargetOther: "un élément",
};
