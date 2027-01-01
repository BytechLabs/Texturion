package com.loonext.android.core.i18n

/**
 * #735: the Trash screen's words, in both languages. Copied from web's
 * `apps/web/src/i18n/sections/trash.ts` so the clients say the same thing.
 * "trash.viewTrash" lives with the delete notices in [ThreadStrings].
 */
object TrashStrings : AppStrings.Section {
    override val en = mapOf(
        "trash.restored" to
            "Restored",
        "trash.restoredOneMissed" to "Restored. One scheduled text missed its send time.",
        "trash.restoredManyMissed" to "Restored. {count} scheduled texts missed their send times.",
        "trash.restoreFailed" to
            "Couldn't restore that. Try again in a moment.",
        "trash.keep" to
            "Keep it",
        "trash.moveToTrash" to "Move to Trash",
        "trash.sourceDeleteBody" to "You can restore this item from Trash for 30 days.",
        "trash.linkedJobErase" to "Task #{number} is linked to this record. If you keep a task, its date, crew, comments and files stay. Its title, description and address are cleared when this record is permanently erased.",
        "trash.linkedJobLoadFailed" to "Couldn't check the linked task.",
        "trash.retryLinkedJob" to "Try again",
        "trash.linkedJob" to "Linked task #{number}",
        "trash.includesJob" to "Includes task #{number}",
        "trash.linkedTask" to "Linked to the task “{title}”",
        "trash.includesTask" to "Includes the task “{title}”",
        "trash.includesLaterOne" to "Includes the one after it",
        "trash.includesLaterMany" to "Includes the {count} after it",
        "trash.deleteMessage" to "Delete message",
        "trash.deleteMessageOnly" to "Delete text only",
        "trash.deleteMessageAndJob" to "Delete text and task",
        "trash.deleteNote" to "Delete note",
        "trash.deleteNoteOnly" to "Delete note only",
        "trash.deleteNoteAndJob" to "Delete note and task",
        "trash.deleteCall" to "Delete call",
        "trash.deleteCallOnly" to "Delete call only",
        "trash.deleteCallAndJob" to "Delete call and task",
        "trash.description" to
            "Deleted items stay here for 30 days, then they're erased for good.",
        "trash.loadFailed" to
            "Couldn't load the Trash.",
        "trash.emptyTitle" to
            "The Trash is empty",
        "trash.kindConversation" to
            "Conversation",
        "trash.kindMessage" to
            "Message",
        "trash.kindNote" to
            "Note",
        "trash.kindCall" to
            "Call",
        "trash.kindContact" to "Contact",
        "trash.kindFile" to "File",
        "trash.kindPhoto" to "Photo",
        "trash.kindTask" to "Task",
        "trash.contactDeleted" to "Contact moved to Trash",
        "trash.kindVoicemail" to
            "Voicemail",
        "trash.unknownContact" to
            "Unknown contact",
        "trash.messageCountOne" to
            "{count} message",
        "trash.messageCountMany" to
            "{count} messages",
        "trash.noSnippet" to
            "No text",
        "trash.quoted" to "“{text}”",
        "trash.callOutcomeAnswered" to
            "Answered",
        "trash.callOutcomeMissed" to
            "Missed",
        "trash.callOutcomeVoicemail" to
            "Went to voicemail",
        "trash.callWithVoicemail" to
            "Includes a voicemail",
        "trash.voicemailLength" to
            "Voicemail, {duration}",
        "trash.deletedByLine" to
            "Deleted {when} by {who}",
        "trash.deletedByUnknown" to
            "Deleted {when}",
        "trash.someone" to "someone",
        "trash.you" to
            "you",
        "trash.daysLeftMany" to
            "{count} days left",
        "trash.daysLeftOne" to
            "1 day left",
        "trash.daysLeftToday" to
            "Erased within a day",
        "trash.restore" to
            "Restore",
        "trash.restoring" to
            "Restoring…",
        "trash.deleteForever" to
            "Delete forever",
        "trash.loadMore" to
            "Show more",
        "trash.loadingMore" to
            "Loading…",
        "trash.deleteForeverTitle" to
            "Delete this forever?",
        "trash.purgeConversation" to "This conversation with {who} can't be brought back.",
        "trash.purgeMessageFrom" to "This message from {who} can't be brought back.",
        "trash.purgeMessageTo" to "This message to {who} can't be brought back.",
        "trash.purgeNote" to "This note about {who} can't be brought back.",
        "trash.purgeCall" to "This call with {who} can't be brought back.",
        "trash.purgeVoicemail" to "This voicemail from {who} can't be brought back.",
        "trash.purgeContact" to "The contact {who} can't be brought back.",
        "trash.purgePhoto" to "This photo can't be brought back.",
        "trash.purgeFile" to "The file “{name}” can't be brought back.",
        "trash.purgeTask" to "The task “{title}” can't be brought back.",
        "trash.purgeUnnamed" to "This can't be brought back.",
        "trash.deleteForeverConfirm" to
            "Delete forever",
        "trash.deletedForever" to
            "Deleted forever",
        "trash.deleteForeverFailed" to
            "Couldn't delete that. Try again in a moment.",
    )

    override val frCA = mapOf(
        "trash.restored" to
            "Restauré",
        "trash.restoredOneMissed" to "Restauré. Un texto programmé a dépassé son heure d’envoi.",
        "trash.restoredManyMissed" to "Restauré. {count} textos programmés ont dépassé leur heure d’envoi.",
        "trash.restoreFailed" to
            "Impossible de restaurer. Réessayez dans un instant.",
        "trash.keep" to
            "Le garder",
        "trash.moveToTrash" to "Mettre à la corbeille",
        "trash.sourceDeleteBody" to "Vous pouvez restaurer cet élément depuis la corbeille pendant 30 jours.",
        "trash.linkedJobErase" to "La tâche nº {number} est liée à cet élément. Si vous conservez une tâche, sa date, son équipe, ses commentaires et ses fichiers restent. Son titre, sa description et son adresse sont effacés lors de la suppression définitive de cet élément.",
        "trash.linkedJobLoadFailed" to "Impossible de vérifier la tâche liée.",
        "trash.retryLinkedJob" to "Réessayer",
        "trash.linkedJob" to "Tâche liée nº {number}",
        "trash.includesJob" to "Inclut la tâche nº {number}",
        "trash.linkedTask" to "Lié à la tâche « {title} »",
        "trash.includesTask" to "Inclut la tâche « {title} »",
        "trash.includesLaterOne" to "Inclut la suivante",
        "trash.includesLaterMany" to "Inclut les {count} suivantes",
        "trash.deleteMessage" to "Supprimer le message",
        "trash.deleteMessageOnly" to "Supprimer le texto seulement",
        "trash.deleteMessageAndJob" to "Supprimer le texto et la tâche",
        "trash.deleteNote" to "Supprimer la note",
        "trash.deleteNoteOnly" to "Supprimer la note seulement",
        "trash.deleteNoteAndJob" to "Supprimer la note et la tâche",
        "trash.deleteCall" to "Supprimer l’appel",
        "trash.deleteCallOnly" to "Supprimer l’appel seulement",
        "trash.deleteCallAndJob" to "Supprimer l’appel et la tâche",
        "trash.description" to
            "Les éléments supprimés restent ici pendant 30 jours, puis ils sont effacés définitivement.",
        "trash.loadFailed" to
            "Impossible de charger la corbeille.",
        "trash.emptyTitle" to
            "La corbeille est vide",
        "trash.kindConversation" to
            "Conversation",
        "trash.kindMessage" to
            "Message",
        "trash.kindNote" to
            "Note",
        "trash.kindCall" to
            "Appel",
        "trash.kindContact" to "Contact",
        "trash.kindFile" to "Fichier",
        "trash.kindPhoto" to "Photo",
        "trash.kindTask" to "Tâche",
        "trash.contactDeleted" to "Client déplacé dans la corbeille",
        "trash.kindVoicemail" to
            "Message vocal",
        "trash.unknownContact" to
            "Contact inconnu",
        "trash.messageCountOne" to
            "{count} message",
        "trash.messageCountMany" to
            "{count} messages",
        "trash.noSnippet" to
            "Aucun texte",
        "trash.quoted" to "« {text} »",
        "trash.callOutcomeAnswered" to
            "Répondu",
        "trash.callOutcomeMissed" to
            "Manqué",
        "trash.callOutcomeVoicemail" to
            "Allé à la messagerie vocale",
        "trash.callWithVoicemail" to
            "Comprend un message vocal",
        "trash.voicemailLength" to
            "Message vocal, {duration}",
        "trash.deletedByLine" to
            "Supprimé {when} par {who}",
        "trash.deletedByUnknown" to
            "Supprimé {when}",
        "trash.someone" to "quelqu'un",
        "trash.you" to
            "vous",
        "trash.daysLeftMany" to
            "{count} jours restants",
        "trash.daysLeftOne" to
            "1 jour restant",
        "trash.daysLeftToday" to
            "Effacé d'ici un jour",
        "trash.restore" to
            "Restaurer",
        "trash.restoring" to
            "Restauration…",
        "trash.deleteForever" to
            "Supprimer définitivement",
        "trash.loadMore" to
            "Afficher plus",
        "trash.loadingMore" to
            "Chargement…",
        "trash.deleteForeverTitle" to
            "Supprimer définitivement?",
        "trash.purgeConversation" to "Cette conversation avec {who} ne pourra pas être récupérée.",
        "trash.purgeMessageFrom" to "Ce message de {who} ne pourra pas être récupéré.",
        "trash.purgeMessageTo" to "Ce message à {who} ne pourra pas être récupéré.",
        "trash.purgeNote" to "Cette note sur {who} ne pourra pas être récupérée.",
        "trash.purgeCall" to "Cet appel avec {who} ne pourra pas être récupéré.",
        "trash.purgeVoicemail" to "Ce message vocal de {who} ne pourra pas être récupéré.",
        "trash.purgeContact" to "Le client {who} ne pourra pas être récupéré.",
        "trash.purgePhoto" to "Cette photo ne pourra pas être récupérée.",
        "trash.purgeFile" to "Le fichier « {name} » ne pourra pas être récupéré.",
        "trash.purgeTask" to "La tâche « {title} » ne pourra pas être récupérée.",
        "trash.purgeUnnamed" to "Cet élément ne pourra pas être récupéré.",
        "trash.deleteForeverConfirm" to
            "Supprimer définitivement",
        "trash.deletedForever" to
            "Supprimé définitivement",
        "trash.deleteForeverFailed" to
            "Impossible de supprimer. Réessayez dans un instant.",
    )
}
