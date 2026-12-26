package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PickedMark
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.pickedRowColor
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.spokenAs
import java.time.ZonedDateTime

private const val GROUP_PREVIEW = 20
private val HEADING_GAP = 20.dp

/** Lines a text button's words up with the headings. */
private val BUTTON_INSET = 6.dp

/** What every row can do, whichever task it shows. */
internal class TaskRowActions(
    /** Off in a one-person workspace, where every task is theirs. */
    val showPeople: Boolean,
    val memberName: (String?) -> String?,
    val onOpen: (Task) -> Unit,
    val onToggleDone: (Task, Boolean) -> Unit,
    val onAssign: (Task) -> Unit,
    val onToggleSelected: (Task) -> Unit,
    val menu: @Composable (task: Task, expanded: Boolean, onDismiss: () -> Unit) -> Unit,
)

/** Open tasks under the day they fall on, then the finished ones when [showDone] is on. */
@Composable
internal fun TaskList(
    tasks: List<Task>,
    now: ZonedDateTime,
    /** The picked ids, or null outside of selecting. */
    selection: Set<String>?,
    /** Whether the list is one person's day, which is a route they can drive. */
    directions: Boolean,
    /** Given when a search or filter is what left the list empty. */
    onShowAll: (() -> Unit)?,
    showDone: Boolean,
    onShowDone: (Boolean) -> Unit,
    done: LoadState<Page<Task>>,
    loadingMore: Boolean,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
    actions: TaskRowActions,
    modifier: Modifier = Modifier,
    /** How much of the foot of the list the selection bar covers. */
    barHeight: Dp = 0.dp,
) {
    val groups = remember(tasks, now) { groupTasks(tasks, now) }
    var opened by remember { mutableStateOf(emptySet<TaskGroup>()) }

    LazyColumn(modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = maxOf(96.dp, barHeight))) {
        if (tasks.isEmpty()) item(key = "empty") { EmptyTasks(onShowAll) }
        for ((group, rows) in groups) {
            val shown = if (group in opened) rows else rows.take(GROUP_PREVIEW)
            val namedDay = group == TaskGroup.Today || group == TaskGroup.Tomorrow
            item(key = "heading-$group") {
                GroupHeading(
                    t(group.labelKey),
                    stops = if (directions && namedDay) routeStops(rows.map { it.task }) else emptyList(),
                    Modifier.animateItem(),
                )
            }
            items(shown, key = { "open-${it.task.id}" }) { (task, time) ->
                TaskListRow(
                    task = task,
                    time = time,
                    now = now,
                    underHeading = namedDay,
                    selected = selection?.contains(task.id),
                    actions = actions,
                    modifier = Modifier.animateItem(),
                )
            }
            if (shown.size < rows.size) {
                item(key = "more-$group") {
                    SecondaryButton(onClick = { opened = opened + group }, Modifier.padding(start = TASK_SIDE), compact = true) {
                        Text(t("contactsTasks.showMoreTasks", "count" to "${rows.size - shown.size}"))
                    }
                }
            }
        }
        if (showDone) {
            item(key = "heading-done") { GroupHeading(t("contactsTasks.tabDone"), stops = emptyList()) }
            doneRows(done, loadingMore, onLoadMore, onRetry) { task ->
                TaskListRow(
                    task = task,
                    time = null,
                    now = now,
                    selected = selection?.contains(task.id),
                    actions = actions,
                    modifier = Modifier.animateItem(),
                )
            }
        }
        item(key = "toggle-done") {
            SecondaryButton(
                onClick = { onShowDone(!showDone) },
                Modifier.padding(start = TASK_SIDE, top = 12.dp).animateItem(),
                compact = true,
            ) { Text(t(if (showDone) "contactsTasks.hideDone" else "contactsTasks.showDone")) }
        }
    }
}

private fun LazyListScope.doneRows(
    done: LoadState<Page<Task>>,
    loadingMore: Boolean,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
    row: @Composable LazyItemScope.(Task) -> Unit,
) {
    when (done) {
        is LoadState.Loading -> item(key = "done-loading") { RowsSkeleton(rows = 3) }
        is LoadState.Failed -> item(key = "done-failed") { LoadError(done.message, onRetry) }
        is LoadState.Ready -> {
            if (done.value.data.isEmpty()) {
                item(key = "done-none") {
                    Text(
                        t("contactsTasks.nothingDone"),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = TASK_SIDE, vertical = 12.dp),
                    )
                }
            }
            items(done.value.data, key = { "done-${it.id}" }, itemContent = row)
            if (done.value.next_cursor != null) {
                item(key = "done-more") {
                    SecondaryButton(onLoadMore, Modifier.padding(start = TASK_SIDE), enabled = !loadingMore, compact = true) {
                        Text(t(if (loadingMore) "contactsTasks.loading" else "contactsTasks.loadMore"))
                    }
                }
            }
        }
    }
}

@Composable
private fun GroupHeading(label: String, stops: List<String>, modifier: Modifier = Modifier) {
    val links = LocalUriHandler.current
    Row(
        modifier.fillMaxWidth().padding(start = TASK_SIDE, end = BUTTON_INSET, top = HEADING_GAP).heightIn(min = TASK_TOUCH),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f).asHeading())
        if (stops.isNotEmpty()) {
            SecondaryButton(onClick = { runCatching { links.openUri(routeHref(stops)) } }, compact = true) {
                Text(
                    if (stops.size > MAX_ROUTE_STOPS) {
                        t("contactsTasks.directionsFirst", "count" to "$MAX_ROUTE_STOPS")
                    } else {
                        t("contactsTasks.directions")
                    },
                )
            }
        }
    }
}

/** One task. [selected] is null outside of selecting, when the row opens the task. */
@Composable
internal fun TaskListRow(
    task: Task,
    time: TaskWhen?,
    now: ZonedDateTime,
    actions: TaskRowActions,
    modifier: Modifier = Modifier,
    underHeading: Boolean = false,
    selected: Boolean? = null,
) {
    val haptics = rememberHaptics()
    var menuOpen by remember { mutableStateOf(false) }
    val press = if (selected == null) {
        Modifier.combinedClickable(
            onLongClickLabel = t("recordMenu.moreActionsFor", "name" to task.title),
            onLongClick = {
                haptics.tap()
                menuOpen = true
            },
            onClick = { actions.onOpen(task) },
        )
    } else {
        Modifier.toggleable(selected, role = Role.Checkbox) { actions.onToggleSelected(task) }
    }
    Box(modifier) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(pickedRowColor(selected == true, otherwise = Color.Transparent))
                .then(press)
                .padding(start = TASK_ROW_START),
        ) {
            if (selected == null) {
                DoneCircle(
                    done = task.done,
                    onToggle = { actions.onToggleDone(task, it) },
                    enabled = task.doneToggleAllowed(),
                )
            } else {
                PickedMark(selected, TASK_TOUCH)
            }
            // The first line of the title sits level with the circle at any text size.
            val line = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.lineHeight.toDp() }
            Column(
                Modifier
                    .weight(1f)
                    .padding(
                        top = ((TASK_TOUCH - line) / 2).coerceAtLeast(0.dp),
                        bottom = 10.dp,
                        end = if (actions.showPeople) 12.dp else TASK_SIDE,
                    ),
            ) {
                Text(
                    task.title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textDecoration = TextDecoration.LineThrough.takeIf { task.done },
                    color = if (task.done) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.onBackground
                    },
                )
                RowDetails(task, time, now, underHeading)
            }
            if (actions.showPeople) {
                RowPeople(
                    task,
                    names = taskAssigneeNames(task.assigneeIdList, task.assignees, actions.memberName),
                    onAssign = { actions.onAssign(task) }.takeIf { selected == null },
                    Modifier.align(Alignment.CenterVertically),
                )
            }
        }
        actions.menu(task, menuOpen) { menuOpen = false }
    }
}

@Composable
private fun RowDetails(task: Task, time: TaskWhen?, now: ZonedDateTime, underHeading: Boolean) {
    val locale = LocalAppLocale.current
    val timing = time?.takeUnless { task.done }?.let { timingText(it, now, locale, underHeading) }
    val customer = task.contact?.name?.ifBlank { null } ?: task.call?.let { taskCallerName(it, locale) }
    val place = listOfNotNull(customer, task.addr_street?.ifBlank { null }).joinToString(", ")
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        if (timing != null) {
            Text(
                timing.visible,
                style = MaterialTheme.typography.bodySmall,
                color = if (isOverdue(task, now)) warningInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.spokenAs(timing),
            )
        }
        if (place.isNotEmpty()) {
            Text(
                place,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (!task.done && task.checklist.isNotEmpty()) ChecklistProgress(task.checklist)
        TaskMarks(task)
    }
}

/** "9 AM" or "Due Fri 3 PM", read aloud with its full date. Null when the heading already said it. */
private fun timingText(time: TaskWhen, now: ZonedDateTime, locale: String, underHeading: Boolean): TimedText? {
    fun due(text: String) =
        if (time.booked) text else AppStrings.translate(locale, "contactsTasks.dueWhen", mapOf("when" to text))

    val shown = formatWhen(time, now, locale, underHeading).ifEmpty { return null }
    return TimedText(due(shown), due(exactWhen(time, locale)))
}

@Composable
private fun RowPeople(task: Task, names: List<String?>, onAssign: (() -> Unit)?, modifier: Modifier = Modifier) {
    if (names.isEmpty()) {
        // Keeps its place while tasks are being selected, so the rows don't move.
        val shown = if (onAssign == null) Modifier.alpha(0f).clearAndSetSemantics {} else Modifier
        SecondaryButton(
            onClick = onAssign ?: {},
            modifier = modifier.padding(end = TASK_SIDE).then(shown),
            enabled = onAssign != null,
            compact = true,
        ) { Text(t("contactsTasks.assign")) }
        return
    }
    val change = if (onAssign == null) {
        Modifier
    } else {
        Modifier.clickable(onClickLabel = t("contactsTasks.assignPeople"), role = Role.Button, onClick = onAssign)
    }
    Box(
        modifier.then(change).sizeIn(minWidth = TASK_TOUCH, minHeight = TASK_TOUCH).padding(end = TASK_SIDE),
        contentAlignment = Alignment.CenterEnd,
    ) {
        AssigneeStack(names, memberIds = task.assigneeIdList, ring = MaterialTheme.colorScheme.background)
    }
}

@Composable
private fun EmptyTasks(onShowAll: (() -> Unit)?) {
    if (onShowAll == null) {
        EmptyState(title = t("contactsTasks.emptyTitle"), description = t("contactsTasks.emptyBody"))
    } else {
        EmptyState(
            title = t("contactsTasks.emptyFiltered"),
            action = { SecondaryButton(onClick = onShowAll) { Text(t("contactsTasks.showAllTasks")) } },
        )
    }
}

/** One group, shaped like the list that replaces it. */
@Composable
internal fun TaskListSkeleton() = Column {
    Box(Modifier.padding(start = TASK_SIDE, top = HEADING_GAP).height(TASK_TOUCH), contentAlignment = Alignment.CenterStart) {
        SkeletonBlock(72.dp, 13.dp)
    }
    RowsSkeleton(rows = 8)
}

@Composable
private fun RowsSkeleton(rows: Int) =
    SkeletonList(rows = rows, avatarSize = TASK_CIRCLE, rowPadding = PaddingValues(horizontal = TASK_SIDE, vertical = 14.dp))
