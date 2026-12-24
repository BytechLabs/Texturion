package com.loonext.android.core.i18n

/**
 * #690 and #689: task numbers, references, links between tasks and saved task views.
 *
 * Same register as [ContactsTasksStrings]: Quebec French, vouvoiement, a space
 * before a colon. A reference is written `#T-142` and stays that way in both
 * languages: it is plain text in a note, not a word.
 */
object TaskLinksStrings : AppStrings.Section {
    override val en = mapOf(
        // The number and the chips.
        "taskLinks.numberLabel" to "Task {number}",
        "taskLinks.chipFinished" to "{label}, finished",
        // The picker that opens on #.
        "taskLinks.pickerEmpty" to "Nothing matches.",
        "taskLinks.pickerFailed" to "Could not search.",
        "taskLinks.pickerTask" to "Task",
        "taskLinks.pickerContact" to "Customer",
        "taskLinks.pickerConversation" to "Conversation",
        // The Links section of a task.
        "taskLinks.relBlockedBy" to "Blocked by",
        "taskLinks.relBlocks" to "Blocks",
        "taskLinks.relParent" to "Sub-task of",
        "taskLinks.relSubTask" to "Sub-tasks",
        "taskLinks.removeLink" to "Remove the link to {task}",
        "taskLinks.pickTaskTitle" to "Pick the other task",
        "taskLinks.searchTasks" to "Search by number or title",
        "taskLinks.linkLoop" to "That would make the two tasks wait on each other.",
        "taskLinks.linkHasParent" to "That task already has a parent.",
        // Tasks linked to a conversation or a customer.
        "taskLinks.linkedNone" to "No tasks are linked yet.",
        "taskLinks.linkedFailed" to "Could not load the linked tasks.",
        "taskLinks.howAnchored" to "Made from here",
        "taskLinks.howMentioned" to "Mentioned here",
        "taskLinks.howPointsAt" to "Points here",
        // Saved views.
        "taskViews.viewsNone" to "No saved views yet.",
    )

    override val frCA = mapOf(
        "taskLinks.numberLabel" to "Tâche {number}",
        "taskLinks.chipFinished" to "{label}, terminée",
        "taskLinks.pickerEmpty" to "Aucun résultat.",
        "taskLinks.pickerFailed" to "La recherche a échoué.",
        "taskLinks.pickerTask" to "Tâche",
        "taskLinks.pickerContact" to "Client",
        "taskLinks.pickerConversation" to "Conversation",
        "taskLinks.relBlockedBy" to "Bloquée par",
        "taskLinks.relBlocks" to "Bloque",
        "taskLinks.relParent" to "Sous-tâche de",
        "taskLinks.relSubTask" to "Sous-tâches",
        "taskLinks.removeLink" to "Retirer le lien avec {task}",
        "taskLinks.pickTaskTitle" to "Choisir l'autre tâche",
        "taskLinks.searchTasks" to "Chercher par numéro ou par titre",
        "taskLinks.linkLoop" to "Les deux tâches s'attendraient l'une l'autre.",
        "taskLinks.linkHasParent" to "Cette tâche a déjà un parent.",
        "taskLinks.linkedNone" to "Aucune tâche n'est liée pour l'instant.",
        "taskLinks.linkedFailed" to "Impossible de charger les tâches liées.",
        "taskLinks.howAnchored" to "Créée ici",
        "taskLinks.howMentioned" to "Mentionnée ici",
        "taskLinks.howPointsAt" to "Pointe ici",
        "taskViews.viewsNone" to "Aucune vue enregistrée pour l'instant.",
    )
}
