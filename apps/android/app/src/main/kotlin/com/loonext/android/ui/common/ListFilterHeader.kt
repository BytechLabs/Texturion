package com.loonext.android.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.i18n.t

/**
 * The pieces a filterable list shares: the picker that says what is listed, the
 * Filter button, and the applied filters as removable chips while any is on.
 */

/** One saved view in the picker. */
data class ViewsMenuEntry(
    val id: String,
    val name: String,
    /** The queue badge, or null where the surface has none. */
    val count: Int? = null,
    val shared: Boolean = false,
    val isDefault: Boolean = false,
)

/** A list's saved views and what can be done with them. */
class ListViews(
    val entries: List<ViewsMenuEntry>,
    /** The saved view the filters on screen equal, if any. */
    val activeId: String?,
    /** True only when a filter is on and no saved view matches it. */
    val canSaveCurrent: Boolean,
    /** Sharing a view is workspace configuration, so it rides the capability the server gates it on. */
    val canShare: Boolean,
    /** False for somebody who works alone: there is nobody to share a view with. */
    val hasTeammates: Boolean = true,
    val onApply: (id: String) -> Unit,
    val onSaveCurrent: () -> Unit,
    val onDefault: (id: String?) -> Unit,
    val onRename: (id: String, name: String) -> Unit,
    val onShare: (id: String, shared: Boolean) -> Unit,
    val onDelete: (id: String) -> Unit,
)

/** The Filter button: an icon that says how many filters are on. */
@Composable
fun ListFilterButton(count: Int, onClick: () -> Unit) {
    val name = if (count > 0) {
        t("inbox.filterActionCount", "count" to count.toString())
    } else {
        t("inbox.filterAction")
    }
    Box {
        PaperIconButton(Icons.Outlined.Tune, name, onClick)
        if (count > 0) {
            CountPill(
                count,
                tone = CountPillTone.Primary,
                size = CountPillSize.Small,
                modifier = Modifier.align(Alignment.TopEnd).offset(x = 4.dp, y = (-4).dp),
            )
        }
    }
}

/**
 * What the list shows, in the weight of a title: the list's own queues, then the
 * saved views under a line. It is the screen's heading, named by [title].
 */
@Composable
fun <T> ListPicker(
    title: String,
    queues: List<SelectOption<T>>,
    selected: T,
    onSelect: (T) -> Unit,
    views: ListViews?,
    modifier: Modifier = Modifier,
) {
    val haptics = rememberHaptics()
    var open by remember { mutableStateOf(false) }
    var managing by remember { mutableStateOf(false) }
    val active = views?.entries?.firstOrNull { it.id == views.activeId }
    val shown = active?.name ?: queues.firstOrNull { it.value == selected }?.label.orEmpty()
    Box(modifier) {
        Row(
            Modifier
                .clip(MaterialTheme.shapes.small)
                .clickable {
                    haptics.tap()
                    open = true
                }
                .semantics(mergeDescendants = true) {
                    heading()
                    role = Role.DropdownList
                    contentDescription = "$title: $shown"
                }
                .heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                shown,
                style = MaterialTheme.typography.headlineMedium.copy(fontSize = 22.sp),
                color = MaterialTheme.colorScheme.onBackground,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            Icon(Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.size(IconSize.Default))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            fun choose(action: () -> Unit) {
                open = false
                action()
            }
            queues.forEach { queue ->
                PickerItem(queue.label, chosen = active == null && queue.value == selected) { choose { onSelect(queue.value) } }
            }
            if (views != null && (views.entries.isNotEmpty() || views.canSaveCurrent)) {
                HorizontalDivider()
                views.entries.forEach { view ->
                    PickerItem(view.name, chosen = view.id == views.activeId, count = view.count) { choose { views.onApply(view.id) } }
                }
                if (views.entries.isNotEmpty()) HorizontalDivider()
                if (views.canSaveCurrent) PickerItem(t("inbox.viewsSaveCurrent")) { choose(views.onSaveCurrent) }
                if (views.entries.isNotEmpty()) PickerItem(t("inbox.viewsManage")) { choose { managing = true } }
            }
        }
    }
    if (managing && views != null) ManageViewsSheet(views, onDismiss = { managing = false })
}

@Composable
private fun PickerItem(label: String, chosen: Boolean = false, count: Int? = null, onClick: () -> Unit) {
    DropdownMenuItem(
        text = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(label, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (count != null && count > 0) CountPill(count)
            }
        },
        trailingIcon = if (chosen) {
            { Icon(Icons.Outlined.Check, contentDescription = t("contactsTasks.selected"), modifier = Modifier.size(IconSize.Default)) }
        } else {
            null
        },
        modifier = Modifier.heightIn(min = 48.dp),
        onClick = onClick,
    )
}

/**
 * The saved views as rows, each with a menu: where the list opens, rename, share
 * and delete. A view the crew shares is not the person's to change unless they
 * can manage the workspace, and deleting one asks first because the crew opens it.
 */
@Composable
private fun ManageViewsSheet(views: ListViews, onDismiss: () -> Unit) {
    var renaming by remember { mutableStateOf<ViewsMenuEntry?>(null) }
    var deleting by remember { mutableStateOf<ViewsMenuEntry?>(null) }
    // Nothing is left to manage once the last one is deleted.
    LaunchedEffect(views.entries.isEmpty()) { if (views.entries.isEmpty()) onDismiss() }
    AppSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 22.dp)) {
            Text(
                t("inbox.viewsManage"),
                style = MaterialTheme.typography.headlineMedium.copy(fontSize = 21.sp),
                color = MaterialTheme.colorScheme.onBackground,
                modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 8.dp),
            )
            views.entries.forEach { view ->
                ManagedView(views, view, onRename = { renaming = view }, onDelete = { if (view.shared) deleting = view else views.onDelete(view.id) })
            }
        }
    }
    renaming?.let { entry ->
        var draft by remember(entry.id) { mutableStateOf(entry.name) }
        AlertDialog(
            onDismissRequest = { renaming = null },
            title = { Text(t("inbox.viewRenameTitle")) },
            text = {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { if (it.length <= 60) draft = it },
                    label = { Text(t("inbox.viewNameLabel")) },
                    singleLine = true,
                )
            },
            confirmButton = {
                Button(enabled = draft.isNotBlank(), onClick = {
                    views.onRename(entry.id, draft)
                    renaming = null
                }) { Text(t("common.save")) }
            },
            dismissButton = { SecondaryButton(onClick = { renaming = null }) { Text(t("common.cancel")) } },
        )
    }
    deleting?.let { entry ->
        ConfirmDialog(
            title = t("inbox.viewDeleteTitle"),
            body = t("inbox.viewDeleteBody", "name" to entry.name),
            confirmLabel = t("inbox.viewDeleteConfirm"),
            onConfirm = {
                views.onDelete(entry.id)
                deleting = null
            },
            onDismiss = {
                deleting = null
            },
            dismissLabel = t("inbox.viewDeleteKeep"),
        )
    }
}

/** One saved view. Pressing it opens what can be done with it. */
@Composable
private fun ManagedView(views: ListViews, view: ViewsMenuEntry, onRename: () -> Unit, onDelete: () -> Unit) {
    var menuOpen by remember { mutableStateOf(false) }
    val canChange = !view.shared || views.canShare
    val actions = buildList {
        add(LineAction(t(if (view.isDefault) "inbox.viewStopOpeningHere" else "inbox.viewOpenHereByDefault")) {
            views.onDefault(view.id.takeUnless { view.isDefault })
        })
        if (canChange) {
            add(LineAction(t("inbox.viewRename"), onSelect = onRename))
            if (views.canShare && views.hasTeammates) {
                add(LineAction(t(if (view.shared) "inbox.viewMakeMine" else "inbox.viewShareWithCrew")) { views.onShare(view.id, !view.shared) })
            }
            add(LineAction(t("common.delete"), destructive = true, onSelect = onDelete))
        }
    }
    val state = listOfNotNull(
        t("inbox.viewOpensHere").takeIf { view.isDefault },
        t("inbox.viewShared").takeIf { view.shared },
    ).joinToString(", ")
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .background(pickedRowColor(menuOpen, otherwise = Color.Transparent))
                .clickable(role = Role.Button) { menuOpen = true }
                .heightIn(min = 52.dp)
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(view.name, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                if (state.isNotEmpty()) {
                    Text(state, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Icon(
                Icons.Outlined.MoreVert,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        ActionMenu(menuOpen, onDismiss = { menuOpen = false }, actions = actions)
    }
}

/** One applied filter, removable. */
data class ActiveFilterChip(
    val label: String,
    val memberId: String? = null,
    /** What a screen reader calls it, for a chip that isn't a filter. */
    val removeLabel: String? = null,
    val onRemove: () -> Unit,
)

/**
 * The applied filters as one scrolling line of removable chips with "Clear all".
 * Nothing renders while no filter is applied.
 */
@Composable
fun ActiveFilterChips(
    chips: List<ActiveFilterChip>,
    onClearAll: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (chips.isEmpty()) return
    val haptics = rememberHaptics()
    Row(
        modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        chips.forEach { chip ->
            val removeName = chip.removeLabel ?: t("inbox.removeFilterAria", "label" to chip.label)
            Surface(
                onClick = {
                    haptics.tap()
                    chip.onRemove()
                },
                shape = CircleShape,
                color = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier
                    .touchTarget()
                    .asButton()
                    .semantics { contentDescription = removeName },
            ) {
                Row(
                    Modifier.padding(start = 12.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (chip.memberId != null) {
                        InitialsAvatar(chip.label, size = 18.dp, memberId = chip.memberId)
                    }
                    Text(
                        chip.label,
                        style = MaterialTheme.typography.labelLarge.copy(fontSize = 12.sp),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Icon(Icons.Outlined.Close, contentDescription = null, modifier = Modifier.size(IconSize.Small))
                }
            }
        }
        SecondaryButton(compact = true, onClick = {
            haptics.tap()
            onClearAll()
        }) {
            Text(t("inbox.clearAll"), style = MaterialTheme.typography.labelLarge)
        }
    }
}
