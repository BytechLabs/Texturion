package com.loonext.android.features.tasks

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.WarningAmber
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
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
import com.loonext.android.core.model.TeammateVisit
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.IconSize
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
import com.loonext.android.ui.common.rememberListFromTop
import com.loonext.android.ui.common.spokenAs
import java.time.ZoneId
import java.time.ZonedDateTime

private const val GROUP_PREVIEW = 20
private val HEADING_GAP = 20.dp

/** Lines a text button's words up with the headings. */
private val BUTTON_INSET = 6.dp

/** What every row can do, whichever task it shows. */
internal class TaskRowActions(
    /** Off in a one-person workspace, where every task is theirs. */
    val showPeople: Boolean,
    /** Off for somebody who can only look. They see what is done, and nothing to tick. */
    val canWrite: Boolean,
    val memberName: (String?) -> String?,
    val onOpen: (Task) -> Unit,
    val onToggleDone: (Task, Boolean) -> Unit,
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
    /** Whether it is only somebody's own work that is done, and nothing was searched for. */
    isOnlyWhose: Boolean = false,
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
    /** New tasks that wait for a signal. */
    waiting: (@Composable () -> Unit)? = null,
) {
    val groups = remember(tasks, now) { groupTasks(tasks, now) }
    var opened by remember { mutableStateOf(emptySet<TaskGroup>()) }

    LazyColumn(
        modifier.fillMaxSize(),
        state = rememberListFromTop(if (waiting == null) groups.firstOrNull()?.group else "waiting"),
        contentPadding = PaddingValues(bottom = maxOf(96.dp, barHeight)),
    ) {
        if (waiting != null) item(key = "waiting") { waiting() }
        else if (tasks.isEmpty()) item(key = "empty") { EmptyTasks(onShowAll, isOnlyWhose) }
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
                    underHeading = namedDay || group == TaskGroup.Overdue,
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
    // Beside the day it was finished stands who did, and no longer who it was given to.
    val people = if (task.done) listOfNotNull(task.done_by_user_id) else task.assigneeIdList
    val showsCircle = selected != null || actions.canWrite || task.done
    val names = if (actions.showPeople) taskAssigneeNames(people, task.assignees, actions.memberName) else emptyList()
    Box(modifier) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(pickedRowColor(selected == true || menuOpen, otherwise = Color.Transparent))
                .then(press)
                .padding(start = if (showsCircle) TASK_ROW_START else TASK_SIDE),
        ) {
            if (!showsCircle) {
                Unit
            } else if (selected == null) {
                DoneCircle(
                    done = task.done,
                    onToggle = { actions.onToggleDone(task, it) },
                    enabled = actions.canWrite && task.doneToggleAllowed(),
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
                        end = if (names.isEmpty()) TASK_SIDE else 12.dp,
                    ),
            ) {
                Text(
                    task.title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textDecoration = TextDecoration.LineThrough.takeIf { task.done },
                    // Somebody else goes that day, so it steps back behind the reader's own visits.
                    color = if (task.done || task.teammate_visit != null) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.onBackground
                    },
                )
                RowDetails(task, time, now, underHeading)
            }
            if (names.isNotEmpty()) {
                Box(Modifier.align(Alignment.CenterVertically).padding(end = TASK_SIDE)) {
                    AssigneeStack(
                        names,
                        memberIds = people,
                        ring = MaterialTheme.colorScheme.background,
                        label = if (task.done) t("contactsTasks.doneBy", "name" to (names.first() ?: t("contactsTasks.teammate"))) else null,
                    )
                }
            }
        }
        actions.menu(task, menuOpen) { menuOpen = false }
    }
}

/** What is out of the ordinary about a visit: it comes after the due date, or the customer confirmed it. */
@Composable
private fun VisitSign(task: Task, now: ZonedDateTime) {
    val missed = dueBeforeVisit(task, now)
    if (missed == null && task.confirmed_at == null) return
    Icon(
        if (missed != null) Icons.Outlined.WarningAmber else Icons.Outlined.EventAvailable,
        contentDescription = missed?.let { warningText(PlannerWarning("due", due = it.toString()), LocalAppLocale.current) }
            ?: t("contactsTasks.confirmed"),
        tint = if (missed != null) warningInk() else MaterialTheme.colorScheme.primary,
        modifier = Modifier.size(IconSize.Small),
    )
}

@Composable
private fun RowDetails(task: Task, time: TaskWhen?, now: ZonedDateTime, underHeading: Boolean) {
    val locale = LocalAppLocale.current
    // While a visit is still to come, an old due date makes nothing late.
    val isLate = isOverdue(task, now) && time?.booked != true
    val timing = if (task.done) {
        doneTiming(task.done_at, now, locale, underHeading = true)
    } else {
        time?.let { taskTiming(it, now, locale, isLate, underHeading, teammate = task.teammate_visit, inItsWeek = true) }
    }
    val customer = taskCustomerName(task.contact, task.call, locale)
    val place = listOfNotNull(customer, task.addr_street?.ifBlank { null }).joinToString(", ")
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        if (timing != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (time?.booked == true && !task.done) VisitSign(task, now)
                Text(
                    timing.visible,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isLate) warningInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.spokenAs(timing),
                )
            }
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

/**
 * "9 AM", "Due Fri 3 PM" or "Was due Dec 24", read aloud with its full date. Under its own day "Due"
 * is enough: a bare time there is a visit, with somebody going. Under "Overdue" the date is.
 */
internal fun taskTiming(
    time: TaskWhen,
    now: ZonedDateTime,
    locale: String,
    isLate: Boolean,
    underHeading: Boolean = false,
    phone: ZoneId = ZoneId.systemDefault(),
    /** Whose visit it is, when it isn't the one of the person whose list this is. */
    teammate: TeammateVisit? = null,
    /** The heading above says which week. */
    inItsWeek: Boolean = false,
): TimedText {
    val key = if (isLate) "thread.leadWasDue" else "contactsTasks.dueWhen"
    fun due(text: String) = when {
        !time.booked -> AppStrings.translate(locale, key, mapOf("when" to text))
        teammate != null -> teammateTiming(teammate, text, locale)
        else -> text
    }

    val shown = formatWhen(time, now, locale, underHeading && !isLate, phone, inItsWeek = inItsWeek)
    val visible = when {
        shown.isEmpty() -> AppStrings.translate(locale, "contactsTasks.dueOnly")
        isLate && underHeading -> shown.replaceFirstChar { it.uppercase() }
        else -> due(shown)
    }
    return TimedText(visible, due(exactWhen(time, locale)))
}

/** The same where visits stand among other work, so they say what they are: "Booked Fri 9 AM", "Was booked Dec 22". */
internal fun namedTaskTiming(time: TaskWhen, now: ZonedDateTime, locale: String, isLate: Boolean): TimedText {
    if (!time.booked) return taskTiming(time, now, locale, isLate)
    val key = if (time.day < now.toLocalDate()) "thread.leadWasBooked" else "contactsTasks.bookedWhen"
    fun booked(text: String) = AppStrings.translate(locale, key, mapOf("when" to text))
    return TimedText(booked(formatWhen(time, now, locale)), booked(exactWhen(time, locale)))
}

/** "Done Dec 24", read aloud with its full date and time. Under "Done" the day is enough. */
internal fun doneTiming(doneAt: String?, now: ZonedDateTime, locale: String, underHeading: Boolean = false): TimedText? {
    val time = doneWhen(doneAt, now) ?: return null
    fun done(day: String) = AppStrings.translate(locale, "contactsTasks.doneWhen", mapOf("when" to day))

    val day = formatWhen(time.copy(at = null), now, locale)
    return TimedText(if (underHeading) day.replaceFirstChar { it.uppercase() } else done(day), done(exactWhen(time, locale)))
}

@Composable
private fun EmptyTasks(onShowAll: (() -> Unit)?, isOnlyWhose: Boolean) {
    if (onShowAll == null) {
        EmptyState(title = t("contactsTasks.emptyTitle"), description = t("contactsTasks.emptyBody"))
    } else {
        EmptyState(
            title = t(if (isOnlyWhose) "contactsTasks.emptyTitle" else "contactsTasks.emptyFiltered"),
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
