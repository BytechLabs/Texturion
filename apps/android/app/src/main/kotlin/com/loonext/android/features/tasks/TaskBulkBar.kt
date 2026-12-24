package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BulkTasksResult
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.features.inbox.bulkResultMessage
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.OutlinedButton
import com.loonext.android.ui.common.announcesChanges

private val BUTTON_PADDING = PaddingValues(horizontal = 16.dp)

private enum class BulkChoice { People, Priority, Tags, Delete }

/** What to do with the [picked] tasks. It takes the place of the filters, so the list stays put. */
@Composable
internal fun TaskBulkBar(
    picked: List<Task>,
    openTasks: List<Task>,
    /** Null in a one-person workspace, where nothing is assigned. */
    people: List<Member>?,
    meUserId: String,
    canDelete: Boolean,
    saving: Boolean,
    loadTags: suspend () -> List<Tag>,
    onSelectAll: () -> Unit,
    onCancel: () -> Unit,
    onChange: (BulkTaskChange) -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    var choosing by remember { mutableStateOf<BulkChoice?>(null) }
    val pickedIds = picked.map { it.id }.toSet()
    val canAct = picked.isNotEmpty() && !saving

    fun send(change: BulkTaskChange) {
        choosing = null
        onChange(change)
    }

    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    t("contactsTasks.selectedCount", "count" to "${picked.size}"),
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.announcesChanges(),
                )
                if (openTasks.any { it.id !in pickedIds }) {
                    LinkButton(onClick = onSelectAll) {
                        Text(t("contactsTasks.selectAll", "count" to "${openTasks.size}"))
                    }
                }
            }
            // A text button pads its word by 12dp, so this ends the word at the margin.
            LinkButton(onClick = onCancel, Modifier.offset(x = 12.dp)) { Text(t("common.cancel")) }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = { send(BulkTaskChange("mark_done")) },
                enabled = canAct,
                contentPadding = BUTTON_PADDING,
            ) { Text(t("contactsTasks.bulkMarkDone")) }
            if (people != null) {
                OutlinedButton(
                    onClick = { choosing = BulkChoice.People },
                    enabled = canAct,
                    contentPadding = BUTTON_PADDING,
                ) { Text(t("contactsTasks.assign")) }
            }
            Box {
                OutlinedButton(
                    onClick = { menuOpen = true },
                    enabled = canAct,
                    contentPadding = BUTTON_PADDING,
                ) { Text(t("thread.more")) }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    @Composable
                    fun Item(label: String, onClick: () -> Unit) = DropdownMenuItem(
                        text = { Text(label) },
                        onClick = {
                            menuOpen = false
                            onClick()
                        },
                    )
                    Item(t("contactsTasks.markNotDone")) { send(BulkTaskChange("mark_undone")) }
                    if (people != null) {
                        Item(t("contactsTasks.unassign")) { send(BulkTaskChange("assign", unassign = true)) }
                    }
                    Item(t("contactsTasks.bulkSetPriority")) { choosing = BulkChoice.Priority }
                    Item(t("contactsTasks.labels")) { choosing = BulkChoice.Tags }
                    if (canDelete) Item(t("common.delete")) { choosing = BulkChoice.Delete }
                }
            }
        }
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
    fun say(key: String) = AppStrings.translate(locale, key)
    val (one, many) = when (change.action) {
        "mark_done" -> "contactsTasks.bulkMarkedDoneOne" to "contactsTasks.bulkMarkedDoneMany"
        "mark_undone" -> "contactsTasks.bulkMarkedNotDoneOne" to "contactsTasks.bulkMarkedNotDoneMany"
        "delete" -> "contactsTasks.bulkDeletedOne" to "contactsTasks.bulkDeletedMany"
        "assign" -> if (change.unassign) {
            "contactsTasks.bulkUnassignedOne" to "contactsTasks.bulkUnassignedMany"
        } else {
            "contactsTasks.bulkAssignedOne" to "contactsTasks.bulkAssignedMany"
        }
        else -> "contactsTasks.bulkUpdatedOne" to "contactsTasks.bulkUpdatedMany"
    }
    return bulkResultMessage(
        verb = say(one),
        verbMany = say(many),
        applied = result.applied.size,
        failed = result.failed.size,
        matched = result.matched,
        capped = result.capped,
        nounOne = say("contactsTasks.bulkTaskOne"),
        nounMany = say("contactsTasks.bulkTaskMany"),
        locale = locale,
    )
}
