package com.loonext.android.features.contacts

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.Task
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.features.activity.ActivityFailed
import com.loonext.android.features.activity.ActivityRecordType
import com.loonext.android.features.activity.ActivityRow
import com.loonext.android.features.activity.ShowEarlier
import com.loonext.android.features.activity.rememberActivityPages
import com.loonext.android.features.tasks.TaskListFilters
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.tasks.TaskStatus
import com.loonext.android.features.tasks.TaskWhen
import com.loonext.android.features.tasks.groupTasks
import com.loonext.android.features.tasks.isOverdue
import com.loonext.android.features.tasks.latestOfEach
import com.loonext.android.features.tasks.newestFirst
import com.loonext.android.features.tasks.taskListKey
import com.loonext.android.features.tasks.taskTiming
import com.loonext.android.features.tasks.taskWhen
import com.loonext.android.features.thread.FoldButton
import com.loonext.android.features.thread.FoldRow
import com.loonext.android.features.thread.statusLabel
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.valueOrNull
import com.loonext.android.features.tasks.warningInk
import java.time.ZonedDateTime
import kotlinx.coroutines.launch

/** Rows a list on the contact page shows before "Show all". */
internal const val CONTACT_LIST_CAP = 5

internal fun <T> cappedRows(rows: List<T>, showAll: Boolean): List<T> =
    if (showAll) rows else rows.take(CONTACT_LIST_CAP)

@Composable
internal fun ShowAllButton(count: Int, onClick: () -> Unit) {
    SecondaryButton(onClick, Modifier.padding(horizontal = CONTACT_SIDE), compact = true) {
        Text(t("contactsTasks.showAll", "count" to "$count"))
    }
}

/** Their tasks, in the order and the words of the Tasks list. Nothing at all when there are none. */
@Composable
internal fun ContactTasksSection(
    graph: AppGraph,
    companyId: String,
    contactId: String,
    /** Bumped when a task was made for them on this page. */
    reloadKey: Int,
    onOpenTask: (String) -> Unit,
) {
    val mutations = remember(graph) { TaskMutations(graph.api) }
    val filters = remember(contactId) { TaskListFilters(contactId = contactId) }
    var refreshKey by remember(contactId) { mutableIntStateOf(0) }
    val open = rememberCacheFirst(graph.storeCache, taskListKey(companyId, filters, TaskStatus.OPEN), refreshKey + reloadKey) {
        mutations.openTasks(companyId, filters)
    }
    val done = rememberCacheFirst(graph.storeCache, taskListKey(companyId, filters, TaskStatus.DONE), refreshKey + reloadKey) {
        mutations.list(companyId, filters, TaskStatus.DONE)
    }
    LaunchedEffect(contactId) {
        graph.realtime.events.collect { if (it.event == "task.changed") refreshKey++ }
    }
    LaunchedEffect(contactId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    ResyncOnResume(contactId) { refreshKey++ }

    if (open is LoadState.Failed) {
        ContactHeading(t("thread.workTasks"))
        LoadError(open.message, onRetry = { refreshKey++ }, Modifier.padding(horizontal = CONTACT_SIDE), variant = LoadErrorVariant.Inline)
        return
    }
    // Both lists are waited for, so a page with only done tasks doesn't grow a heading twice.
    val openTasks = open.valueOrNull()?.data ?: return
    val doneTasks = done.valueOrNull()?.data ?: if (done is LoadState.Failed) emptyList() else return
    if (openTasks.isEmpty() && doneTasks.isEmpty()) return

    val zone = LocalWorkspaceZone.current
    val now = remember(openTasks, zone) { ZonedDateTime.now(zone) }
    val rows = remember(openTasks, now) { groupTasks(openTasks, now).flatMap { it.rows } }
    var showsAll by rememberSaveable(contactId) { mutableStateOf(false) }
    var showsDone by rememberSaveable(contactId) { mutableStateOf(false) }
    ContactHeading(t("thread.workTasks"))
    cappedRows(rows, showsAll).forEach { (task, time) -> TaskLine(task, time, now, onOpenTask) }
    if (!showsAll && rows.size > CONTACT_LIST_CAP) ShowAllButton(rows.size) { showsAll = true }
    if (doneTasks.isNotEmpty()) {
        FoldButton(
            if (showsDone) t("thread.hideDone") else t("thread.showDone", "count" to "${doneTasks.size}"),
            showsDone,
            side = CONTACT_SIDE,
        ) { showsDone = !showsDone }
        if (showsDone) doneTasks.forEach { TaskLine(it, taskWhen(it, now), now, onOpenTask) }
    }
}

@Composable
private fun TaskLine(task: Task, time: TaskWhen?, now: ZonedDateTime, onOpen: (String) -> Unit) {
    val timing = time?.takeUnless { task.done }?.let { taskTiming(it, now, LocalAppLocale.current, isOverdue(task, now)) }
    val finished = t("taskLinks.chipFinished", "label" to task.title)
    PressableLine(onClick = { onOpen(task.id) }) {
        Text(
            task.title,
            style = MaterialTheme.typography.bodyMedium,
            color = if (task.done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            textDecoration = TextDecoration.LineThrough.takeIf { task.done },
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            // The line through it can't be heard.
            modifier = if (task.done) Modifier.semantics { contentDescription = finished } else Modifier,
        )
        if (timing != null) {
            Text(
                timing.visible.replaceFirstChar { it.uppercase() },
                style = MaterialTheme.typography.bodySmall,
                color = if (isOverdue(task, now)) warningInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.spokenAs(timing),
            )
        }
    }
}

@Composable
private fun PressableLine(onClick: () -> Unit, content: @Composable () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) { content() }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** One line of the contact page that opens the list it names where it stands. */
@Composable
internal fun ContactFold(title: String, content: @Composable () -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    FoldRow(title, open, style = MaterialTheme.typography.titleSmall, side = CONTACT_SIDE) { open = !open }
    if (open) content()
}

/** Every conversation they have. With only one, the button at the top of the page opens it. */
@Composable
internal fun ContactConversationsFold(conversations: List<ConversationListItem>, onOpen: (String) -> Unit) {
    if (conversations.size < 2) return
    ContactFold(t("contactsTasks.conversationsSection")) {
        var showsAll by rememberSaveable { mutableStateOf(false) }
        cappedRows(conversations, showsAll).forEach { row ->
            val status = statusLabel(row.status, LocalAppLocale.current)
            val line = timedText { time -> "$status, ${time(row.last_message_at)}" }
            PressableLine(onClick = { onOpen(row.id) }) {
                Text(
                    row.last_message?.body?.replace('\n', ' ')?.trim()?.ifEmpty { null } ?: t("thread.conversationFallback"),
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    line.visible,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.spokenAs(line),
                )
            }
        }
        if (!showsAll && conversations.size > CONTACT_LIST_CAP) ShowAllButton(conversations.size) { showsAll = true }
    }
}

/** Everything that happened with them, newest first. */
@Composable
internal fun ContactHistoryFold(
    graph: AppGraph,
    companyId: String,
    contactId: String,
    nameOf: (String?) -> String?,
    onOpenConversation: ((String) -> Unit)?,
    onOpenTask: ((String) -> Unit)?,
) {
    val pages = rememberActivityPages(graph, companyId, ActivityRecordType.CONTACT, contactId, reloadKey = 0)
    val scope = rememberCoroutineScope()
    val items = remember(pages.items) { latestOfEach(newestFirst(pages.items.orEmpty()), ofContact = true) }
    if (items.isEmpty() && !pages.failed) return
    ContactFold(t("thread.whatHappened")) {
        if (pages.failed) {
            ActivityFailed(onRetry = { scope.launch { pages.load() } }, Modifier.padding(horizontal = CONTACT_SIDE))
        }
        items.forEach { item ->
            key(item.id) {
                ActivityRow(
                    item = item,
                    recordType = ActivityRecordType.CONTACT,
                    recordId = contactId,
                    nameOf = nameOf,
                    onOpenConversation = onOpenConversation?.let { go -> { id, _ -> go(id) } },
                    onOpenTask = onOpenTask,
                    onOpenContact = null,
                    modifier = Modifier.padding(PaddingValues(start = CONTACT_SIDE, end = CONTACT_SIDE, top = 8.dp, bottom = 8.dp)),
                    iconColumn = CONTACT_ICON_COLUMN,
                )
            }
        }
        if (pages.hasEarlier) ShowEarlier(pages.loadingEarlier) { scope.launch { pages.loadEarlier() } }
    }
}

/** The icon of a call or of something that happened, and the space before its words. */
internal val CONTACT_ICON_COLUMN = 32.dp
