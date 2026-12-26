package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BulkTasksResult
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.features.inbox.bulkResultMessage
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SelectionBar
import com.loonext.android.ui.common.SelectionMainAction

private enum class BulkChoice { People, Priority, Tags, Delete }

private object BulkTaskMenu {
    const val SELECT_ALL = "select-all"
    const val ASSIGN = "assign"
    const val UNASSIGN = "unassign"
    const val PRIORITY = "priority"
    const val TAGS = "tags"
    const val NOT_DONE = "not-done"
    const val DELETE = "delete"
}

/** What to do with the [picked] tasks. */
@Composable
internal fun BoxScope.TaskBulkBar(
    picked: List<Task>,
    openTasks: List<Task>,
    /** Null in a one-person workspace, where nothing is assigned. */
    people: List<Member>?,
    meUserId: String,
    canDelete: Boolean,
    saving: Boolean,
    loadTags: suspend () -> List<Tag>,
    onSelectAll: () -> Unit,
    onLeave: () -> Unit,
    onChange: (BulkTaskChange) -> Unit,
    onHeight: (Dp) -> Unit,
    modifier: Modifier = Modifier,
) {
    var choosing by remember { mutableStateOf<BulkChoice?>(null) }
    val pickedIds = picked.map { it.id }.toSet()
    val hasPicked = picked.isNotEmpty()

    fun send(change: BulkTaskChange) {
        choosing = null
        onChange(change)
    }

    SelectionBar(
        count = picked.size,
        onLeave = onLeave,
        onHeight = onHeight,
        modifier = modifier,
        main = SelectionMainAction(t("contactsTasks.bulkMarkDone"), Icons.Outlined.Check, hasPicked) { send(BulkTaskChange("mark_done")) },
        isBusy = saving,
    ) { isOpen, onDismiss ->
        fun action(id: String, labelKey: String, allowed: Boolean = true) =
            RecordAction(id, labelKey, ActionGroup.STATE, allowed = hasPicked && allowed)
        RecordMenu(
            expanded = isOpen,
            onDismiss = onDismiss,
            actions = listOf(
                RecordAction(
                    BulkTaskMenu.SELECT_ALL, "contactsTasks.selectAll", ActionGroup.PRIMARY,
                    allowed = openTasks.any { it.id !in pickedIds }, count = openTasks.size,
                ),
                action(BulkTaskMenu.ASSIGN, "contactsTasks.assign", allowed = people != null),
                action(BulkTaskMenu.UNASSIGN, "contactsTasks.unassign", allowed = people != null),
                action(BulkTaskMenu.PRIORITY, "contactsTasks.bulkSetPriority"),
                action(BulkTaskMenu.TAGS, "contactsTasks.labels"),
                action(BulkTaskMenu.NOT_DONE, "contactsTasks.markNotDone", allowed = picked.any { it.done }),
                RecordAction(
                    BulkTaskMenu.DELETE, "common.delete", ActionGroup.DANGER,
                    allowed = hasPicked && canDelete, destructive = true,
                ),
            ),
            onSelect = { actionId, _ ->
                when (actionId) {
                    BulkTaskMenu.SELECT_ALL -> onSelectAll()
                    BulkTaskMenu.ASSIGN -> choosing = BulkChoice.People
                    BulkTaskMenu.UNASSIGN -> send(BulkTaskChange("assign", unassign = true))
                    BulkTaskMenu.PRIORITY -> choosing = BulkChoice.Priority
                    BulkTaskMenu.TAGS -> choosing = BulkChoice.Tags
                    BulkTaskMenu.NOT_DONE -> send(BulkTaskChange("mark_undone"))
                    BulkTaskMenu.DELETE -> choosing = BulkChoice.Delete
                }
            },
        )
    }

    when (choosing) {
        BulkChoice.People -> MultiMemberPickerSheet(
            members = people.orEmpty(),
            meUserId = meUserId,
            selected = emptyList(),
            allowEmpty = false,
            onApply = { send(BulkTaskChange("assign", assigneeIds = it)) },
            onDismiss = { choosing = null },
        )

        BulkChoice.Priority -> PrioritySheet(
            title = t("contactsTasks.bulkSetPriority"),
            selected = null,
            onPick = { send(BulkTaskChange("set_priority", priority = it)) },
            onDismiss = { choosing = null },
        )

        BulkChoice.Tags -> BulkLabelSheet(
            title = t("contactsTasks.labels"),
            loadTags = loadTags,
            selectedLabelIds = picked.map { task -> task.labels.map { it.id } },
            onAdd = { send(BulkTaskChange("add_label", tagId = it.id)) },
            onRemove = { send(BulkTaskChange("remove_label", tagId = it.id)) },
            onDismiss = { choosing = null },
        )

        BulkChoice.Delete -> ConfirmDialog(
            title = t("contactsTasks.bulkDeleteTitle"),
            body = t("contactsTasks.bulkDeleteBody"),
            confirmLabel = t("common.delete"),
            destructive = true,
            onConfirm = { send(BulkTaskChange("delete")) },
            onDismiss = { choosing = null },
        )

        null -> Unit
    }
}

/** What a bulk change did, in the server's own numbers. */
internal fun bulkTaskMessage(change: BulkTaskChange, result: BulkTasksResult, locale: String): String {
    val (one, many) = when (change.action) {
        "mark_done" -> "contactsTasks.bulkMarkedDoneOne" to "contactsTasks.bulkMarkedDoneMany"
        "mark_undone" -> "contactsTasks.bulkMarkedNotDoneOne" to "contactsTasks.bulkMarkedNotDoneMany"
        "delete" -> "contactsTasks.bulkDeletedOne" to "contactsTasks.bulkDeletedMany"
        "assign" -> if (change.unassign) {
            "contactsTasks.bulkUnassignedOne" to "contactsTasks.bulkUnassignedMany"
        } else {
            "contactsTasks.bulkAssignedOne" to "contactsTasks.bulkAssignedMany"
        }
        "set_priority" -> "contactsTasks.bulkPrioritySetOne" to "contactsTasks.bulkPrioritySetMany"
        "add_label" -> "contactsTasks.bulkLabelAddedOne" to "contactsTasks.bulkLabelAddedMany"
        else -> "contactsTasks.bulkLabelRemovedOne" to "contactsTasks.bulkLabelRemovedMany"
    }
    return bulkResultMessage(
        one = one,
        many = many,
        applied = result.applied.size,
        failed = result.failed.size,
        matched = result.matched,
        capped = result.capped,
        locale = locale,
    )
}
