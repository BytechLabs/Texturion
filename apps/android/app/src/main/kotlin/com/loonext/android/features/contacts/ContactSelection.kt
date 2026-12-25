package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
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
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private const val MERGE_ACTION = "merge"
private const val DELETE_ACTION = "delete"

/** The contacts picked on the list, and the changes made to all of them at once. */
@Stable
internal class ContactSelection(
    private val mutations: ContactMutations,
    private val deletion: RecordDeletionRepository,
    private val companyId: String,
    private val scope: CoroutineScope,
    private val snackbar: SnackbarHostState,
    private val locale: String,
    private val onChanged: () -> Unit,
) {
    var ids by mutableStateOf<Set<String>>(emptySet())
        private set

    var isWorking by mutableStateOf(false)
        private set

    fun toggle(id: String) {
        ids = if (id in ids) ids - id else ids + id
    }

    fun select(contacts: List<Contact>) {
        ids = contacts.map { it.id }.toSet()
    }

    fun clear() {
        ids = emptySet()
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
        scope.launch {
            isWorking = true
            val changed = try {
                apply()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                snackbar.showSnackbar(cause.userMessage(locale))
                return@launch
            } finally {
                isWorking = false
            }
            clear()
            onChanged()
            if (changed.isEmpty()) {
                snackbar.showSnackbar(AppStrings.translate(locale, "contactsTasks.bulkFailed"))
            } else {
                offerUndo(message(changed.size)) { undo(changed) }
            }
        }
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

/** What can be done to the picked contacts. Shown only while some are. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ContactSelectionBar(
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
    /** The menu of the one contact picked, the same one its own page has. */
    menuForOne: @Composable (contact: Contact, expanded: Boolean, onDismiss: () -> Unit) -> Unit,
) {
    val haptics = rememberHaptics()
    val busy = selection.isWorking || exporting
    val single = picked.singleOrNull()
    var menuOpen by remember { mutableStateOf(false) }
    var choosingTags by remember { mutableStateOf(false) }
    var confirmingDelete by remember { mutableStateOf(false) }
    val actionsForMany = listOf(
        RecordAction(
            MERGE_ACTION, "contactsTasks.merge", ActionGroup.STATE,
            allowed = canMerge && picked.size == 2,
        ),
        RecordAction(
            DELETE_ACTION, "common.delete", ActionGroup.DANGER,
            allowed = canDelete, destructive = true,
        ),
    )

    Surface(
        color = MaterialTheme.colorScheme.secondaryContainer,
        shape = RoundedCornerShape(22.dp),
        modifier = Modifier.padding(bottom = 10.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = selection::clear, enabled = !busy) {
                    Icon(Icons.Outlined.Close, contentDescription = t("inbox.bulkClearSelectionAria"))
                }
                Text(
                    t("contactsTasks.contactsSelected", "count" to "${picked.size}"),
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.weight(1f).announcesChanges(),
                )
                if (busy) LoadingIndicator()
                if (single != null || actionsForMany.any { it.allowed }) {
                    Box {
                        IconButton(onClick = { menuOpen = true }, enabled = !busy) {
                            Icon(
                                Icons.Outlined.MoreVert,
                                contentDescription = if (single != null) {
                                    t(
                                        "recordMenu.moreActionsFor",
                                        "name" to (single.name?.ifBlank { null } ?: formatPhone(single.phone_e164)),
                                    )
                                } else {
                                    t("inbox.bulkMoreAria")
                                },
                            )
                        }
                        if (single != null) {
                            menuForOne(single, menuOpen) { menuOpen = false }
                        } else {
                            RecordMenu(
                                expanded = menuOpen,
                                onDismiss = { menuOpen = false },
                                actions = actionsForMany,
                                onSelect = { actionId, _ ->
                                    when (actionId) {
                                        MERGE_ACTION -> onMerge(pairOf(picked[0], picked[1]))
                                        DELETE_ACTION -> confirmingDelete = true
                                    }
                                },
                            )
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (canTag && tags.isNotEmpty()) {
                    SecondaryButton(onClick = { choosingTags = true }, enabled = !busy) {
                        Text(t("contactsTasks.labels"))
                    }
                }
                if (canExport) {
                    SecondaryButton(onClick = onExport, enabled = !busy) { Text(t("contactsTasks.exportCsv")) }
                }
                if (picked.size < shown.size) {
                    SecondaryButton(onClick = { selection.select(shown) }, enabled = !busy) {
                        Text(t("contactsTasks.selectAllContacts", "count" to "${shown.size}"))
                    }
                }
            }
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
