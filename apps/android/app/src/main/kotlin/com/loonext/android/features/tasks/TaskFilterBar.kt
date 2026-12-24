package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ListFilterButton
import com.loonext.android.ui.common.SearchField
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.asHeading

/** Search, whose tasks, and the filter menu. [teammates] is null in a one-person workspace. */
@Composable
internal fun TaskFilterBar(
    search: String,
    onSearch: (String) -> Unit,
    filters: TaskListFilters,
    onChange: (TaskListFilters) -> Unit,
    teammates: List<Member>?,
    tags: List<Tag>,
    modifier: Modifier = Modifier,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SearchField(
                value = search,
                onValueChange = onSearch,
                placeholder = t("contactsTasks.searchTasks"),
                clearLabel = t("contactsTasks.clearSearch"),
                maxLength = TASK_SEARCH_MAX,
                modifier = Modifier.weight(1f),
            )
            TaskFilterMenu(filters, onChange, tags)
        }
        if (teammates != null) {
            SelectField(
                options = listOf(
                    SelectOption(ASSIGNEE_ALL, t("contactsTasks.everyone")),
                    SelectOption(ASSIGNEE_ME, t("contactsTasks.justMe")),
                ) + teammates.map {
                    SelectOption(it.user_id, it.display_name.ifBlank { t("contactsTasks.teammate") })
                } + SelectOption(ASSIGNEE_NONE, t("contactsTasks.unassigned")),
                selected = filters.assignee,
                onSelect = { onChange(filters.copy(assignee = it)) },
                label = t("contactsTasks.assignee"),
            )
        }
    }
}

@Composable
private fun TaskFilterMenu(filters: TaskListFilters, onChange: (TaskListFilters) -> Unit, tags: List<Tag>) {
    var open by remember { mutableStateOf(false) }
    // The button is drawn 3dp inside its touch target, so this puts its edge under the header's.
    Box(Modifier.offset(x = 3.dp)) {
        ListFilterButton(count = filters.menuCount, onClick = { open = true })
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            TaskFilterItems(filters, onChange, tags, onClear = {
                open = false
                onChange(filters.copy(priorities = emptySet(), tagId = null))
            })
        }
    }
}

@Composable
internal fun TaskFilterItems(
    filters: TaskListFilters,
    onChange: (TaskListFilters) -> Unit,
    tags: List<Tag>,
    onClear: () -> Unit,
) {
    MenuHeading(t("contactsTasks.priority"))
    for (priority in listOf(TaskPriority.URGENT, TaskPriority.HIGH)) {
        val on = priority in filters.priorities
        CheckItem(t(TaskPriority.labelKey(priority)), on) {
            onChange(filters.copy(priorities = if (on) filters.priorities - priority else filters.priorities + priority))
        }
    }
    if (tags.isNotEmpty()) MenuHeading(t("contactsTasks.labels"))
    for (tag in tags) {
        val on = tag.id == filters.tagId
        CheckItem(tag.name, on) { onChange(filters.copy(tagId = tag.id.takeUnless { on })) }
    }
    if (filters.menuCount > 0) {
        DropdownMenuItem(
            text = { Text(t("contactsTasks.clearFilters"), color = MaterialTheme.colorScheme.secondary) },
            onClick = onClear,
        )
    }
}

@Composable
private fun MenuHeading(text: String) = Text(
    text,
    style = MaterialTheme.typography.labelMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 4.dp).asHeading(),
)

@Composable
private fun CheckItem(label: String, on: Boolean, onClick: () -> Unit) = DropdownMenuItem(
    text = { Text(label) },
    trailingIcon = {
        if (on) Icon(Icons.Outlined.Check, contentDescription = null, modifier = Modifier.size(IconSize.Default))
    },
    modifier = Modifier.heightIn(min = 48.dp).semantics {
        role = Role.Checkbox
        toggleableState = ToggleableState(on)
    },
    onClick = onClick,
)
