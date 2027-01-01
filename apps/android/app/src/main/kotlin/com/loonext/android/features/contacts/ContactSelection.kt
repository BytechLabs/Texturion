package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactMergeResult
import com.loonext.android.core.model.DuplicatePair
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.TrashKind
import com.loonext.android.features.tasks.BulkLabelSheet
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.Saves
import com.loonext.android.ui.common.SelectionBar
import com.loonext.android.ui.common.SelectionMainAction
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private const val SELECT_ALL_ACTION = "select-all"
private const val EXPORT_ACTION = "export-csv"
private const val MERGE_ACTION = "merge"
private const val DELETE_ACTION = "delete"

/** What a list adds to the menu of the one contact picked in it. */
internal class ContactMenuExtras(val actions: List<RecordAction>, val onSelect: (actionId: String) -> Unit)

/** The contacts picked on the list, and the changes made to all of them at once. */
@Stable
internal class ContactSelection(
    private val mutations: ContactMutations,
    private val deletion: RecordDeletionRepository,
    private val companyId: String,
    private val scope: CoroutineScope,
    private val saves: Saves,
    private val snackbar: SnackbarHostState,
    private val locale: String,
    private val onChanged: () -> Unit,
) {
    var ids by mutableStateOf<Set<String>>(emptySet())
        private set

    /** Stays true with nothing picked, until somebody leaves. */
    var isPicking by mutableStateOf(false)
        private set

    var isWorking by mutableStateOf(false)
        private set

    fun start() {
        isPicking = true
    }

    fun toggle(id: String) {
        isPicking = true
        ids = if (id in ids) ids - id else ids + id
    }

    fun select(contacts: List<Contact>) {
        isPicking = true
        ids = contacts.map { it.id }.toSet()
    }

    fun clear() {
        ids = emptySet()
        isPicking = false
    }

    fun changeTag(contacts: List<Contact>, tag: Tag, isAdding: Boolean) = change(
        apply = { mutations.changeTag(companyId, contacts.map { it.id }, tag.id, isAdding) },
        message = { count ->
            if (isAdding) {
                say("contactsTasks.contactsTaggedOne", "contactsTasks.contactsTaggedMany", count, "tag" to tag.name)
            } else {
                say("contactsTasks.contactsUntaggedOne", "contactsTasks.contactsUntaggedMany", count, "tag" to tag.name)
            }
        },
        undo = { changed -> mutations.changeTag(companyId, changed, tag.id, !isAdding) },
    )

    fun delete(contacts: List<Contact>) = change(
        apply = { mutations.deleteAll(companyId, contacts.map { it.id }) },
        message = { count -> say("trash.contactDeleted", "contactsTasks.contactsDeletedMany", count) },
        undo = { deleted -> deleted.forEach { deletion.restore(companyId, TrashKind.CONTACT, it) } },
    )

    fun merged(result: ContactMergeResult, foldedId: String) {
        clear()
        onChanged()
        scope.launch {
            offerUndo(
                // A merge can leave the kept contact opted out when it was not before.
                message = AppStrings.translate(
                    locale,
                    if (result.opted_out) "contactsTasks.mergedOptedOut" else "contactsTasks.merged",
                ),
                undoneMessage = AppStrings.translate(locale, "contactsTasks.mergedUndone"),
            ) {
                mutations.unmerge(companyId, foldedId)
            }
        }
    }

    /** [apply] and [undo] deal in the ids that really changed, so an undo never touches the others. */
    private fun change(
        apply: suspend () -> List<String>,
        message: (count: Int) -> String,
        undo: suspend (changed: List<String>) -> Unit,
    ) {
        saves.launch {
            isWorking = true
            val changed = try {
                apply()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), ::show)
                return@launch
            } finally {
                isWorking = false
            }
            clear()
            onChanged()
            if (changed.isEmpty()) {
                saves.say(AppStrings.translate(locale, "contactsTasks.bulkFailed"), ::show)
            } else if (saves.isOpen) {
                scope.launch { offerUndo(message(changed.size)) { undo(changed) } }
            } else {
                saves.say(message(changed.size), ::show)
            }
        }
    }

    private fun show(message: String) {
        scope.launch { snackbar.showSnackbar(message) }
    }

    private suspend fun offerUndo(message: String, undoneMessage: String? = null, undo: suspend () -> Unit) {
        snackbar.showUndo(message, AppStrings.translate(locale, "inbox.undo")) {
            val problem = try {
                undo()
                null
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                cause.userMessage(locale)
            }
            onChanged()
            (problem ?: undoneMessage)?.let { snackbar.showSnackbar(it) }
        }
    }

    private fun say(one: String, many: String, count: Int, vararg vars: Pair<String, String>) =
        AppStrings.translate(locale, if (count == 1) one else many, mapOf("count" to "$count", *vars))
}

/** What can be done to the picked contacts. Shown while somebody is picking. */
@Composable
internal fun BoxScope.ContactSelectionBar(
    selection: ContactSelection,
    picked: List<Contact>,
    shown: List<Contact>,
    tags: List<Tag>,
    canTag: Boolean,
    canMerge: Boolean,
    canDelete: Boolean,
    canExport: Boolean,
    exporting: Boolean,
    onExport: () -> Unit,
    onMerge: (DuplicatePair) -> Unit,
    onHeight: (Dp) -> Unit,
    modifier: Modifier = Modifier,
    /** The one contact picked has its own menu, with this list's actions added. */
    menuForOne: @Composable (contact: Contact, extras: ContactMenuExtras, isOpen: Boolean, onDismiss: () -> Unit) -> Unit,
) {
    val haptics = rememberHaptics()
    val single = picked.singleOrNull()
    var choosingTags by remember { mutableStateOf(false) }
    var confirmingDelete by remember { mutableStateOf(false) }
    val listActions = listOf(
        RecordAction(
            SELECT_ALL_ACTION, "contactsTasks.selectAll", ActionGroup.PRIMARY,
            allowed = picked.size < shown.size, count = shown.size,
        ),
        RecordAction(
            EXPORT_ACTION, "contactsTasks.exportAction", ActionGroup.PRIMARY,
            allowed = canExport && picked.isNotEmpty(),
        ),
        RecordAction(
            MERGE_ACTION, "contactsTasks.merge", ActionGroup.STATE,
            allowed = canMerge && picked.size == 2,
        ),
        RecordAction(
            DELETE_ACTION, "common.delete", ActionGroup.DANGER,
            // One contact's own menu has its own Delete.
            allowed = canDelete && picked.size > 1, destructive = true,
        ),
    )
    fun run(actionId: String) {
        when (actionId) {
            SELECT_ALL_ACTION -> selection.select(shown)
            EXPORT_ACTION -> onExport()
            MERGE_ACTION -> onMerge(pairOf(picked[0], picked[1]))
            DELETE_ACTION -> confirmingDelete = true
        }
    }

    SelectionBar(
        count = picked.size,
        onLeave = selection::clear,
        onHeight = onHeight,
        modifier = modifier,
        main = SelectionMainAction(t("contactsTasks.labels"), Icons.Outlined.Sell, isEnabled = picked.isNotEmpty()) { choosingTags = true }
            .takeIf { canTag && tags.isNotEmpty() },
        isBusy = selection.isWorking || exporting,
        menuLabel = single?.let {
            t("recordMenu.moreActionsFor", "name" to (it.name?.ifBlank { null } ?: formatPhone(it.phone_e164)))
        },
        hasMenu = single != null || listActions.any { it.allowed },
    ) { isOpen, onDismiss ->
        if (single != null) {
            menuForOne(single, ContactMenuExtras(listActions, ::run), isOpen, onDismiss)
        } else {
            RecordMenu(
                expanded = isOpen,
                onDismiss = onDismiss,
                actions = listActions,
                onSelect = { actionId, _ -> run(actionId) },
            )
        }
    }

    if (choosingTags) {
        fun change(tag: Tag, isAdding: Boolean) {
            choosingTags = false
            selection.changeTag(picked, tag, isAdding)
        }
        BulkLabelSheet(
            title = t("contactsTasks.labels"),
            loadTags = { tags },
            selectedLabelIds = picked.map { contact -> contact.tags.map { it.id } },
            onAdd = { change(it, isAdding = true) },
            onRemove = { change(it, isAdding = false) },
            onDismiss = { choosingTags = false },
        )
    }
    if (confirmingDelete) {
        ConfirmDialog(
            title = t("contactsTasks.deleteContactsTitle", "count" to "${picked.size}"),
            body = t("contactsTasks.deleteContactsBody"),
            confirmLabel = t("common.delete"),
            destructive = true,
            onConfirm = {
                haptics.reject()
                confirmingDelete = false
                selection.delete(picked)
            },
            onDismiss = { confirmingDelete = false },
        )
    }
}

private fun pairOf(a: Contact, b: Contact) = DuplicatePair(
    contact_a = a.id,
    name_a = a.name,
    phone_a = a.phone_e164,
    contact_b = b.id,
    name_b = b.name,
    phone_b = b.phone_e164,
    reason = "",
)
