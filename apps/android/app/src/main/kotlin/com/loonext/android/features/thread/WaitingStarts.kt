package com.loonext.android.features.thread

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.features.tasks.TASK_CIRCLE
import com.loonext.android.features.tasks.TASK_SIDE
import com.loonext.android.features.tasks.TASK_TITLE_MAX
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.asHeading
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.launch

/** What a group shows before somebody asks for the rest, so the work under it stays in sight. */
private const val PREVIEW = 3

/** D351: first texts or new tasks this phone has kept. [onSent] is called when one has gone. */
@Composable
internal fun rememberWaitingStarts(
    graph: AppGraph,
    companyId: String,
    meUserId: String,
    kind: QueuedKind,
    onSent: () -> Unit,
): List<QueuedSend> {
    val rows by remember(graph) { graph.outbox.rows }.collectAsState(initial = emptyList())
    val sent by rememberUpdatedState(onSent)
    LaunchedEffect(graph, companyId, kind) {
        graph.outbox.deliveries.collect { if (it.row.kind == kind && it.row.companyId == companyId) sent() }
    }
    return remember(rows, companyId, meUserId, kind) {
        rows.filter { it.kind == kind && it.companyId == companyId && it.ownerUserId == meUserId }
            // One that was never tried is still on its way from the form.
            .filter { it.blocked || it.attempts > 0 }
            .sortedBy { it.createdAt }
    }
}

/** They stand over the list they will be in. */
@Composable
internal fun WaitingStarts(graph: AppGraph, rows: List<QueuedSend>, kind: QueuedKind) {
    val (refused, kept) = rows.partition { it.blocked }
    Column {
        listOf(t(if (kind == QueuedKind.TASK) "thread.taskNotAdded" else "thread.outboxNotSent") to refused, t("thread.noteWaiting") to kept)
            .filter { (_, group) -> group.isNotEmpty() }
            .forEach { (heading, group) ->
                var isOpen by rememberSaveable(heading) { mutableStateOf(false) }
                val shown = if (isOpen) group else group.take(PREVIEW)
                WaitingGroup(heading, kind) {
                    shown.forEachIndexed { index, row ->
                        if (index > 0 && kind == QueuedKind.FIRST_TEXT) RowDivider()
                        // One above that goes must not close what is open here.
                        key(row.localId) { WaitingStart(row, graph) }
                    }
                    if (shown.size < group.size) {
                        val start = if (kind == QueuedKind.TASK) TASK_SIDE else 16.dp
                        SecondaryButton(onClick = { isOpen = true }, Modifier.padding(start = start, bottom = 8.dp), compact = true) {
                            Text(t("contactsTasks.showMoreTasks", "count" to "${group.size - shown.size}"))
                        }
                    }
                }
            }
    }
}

/** It looks like the list under it: a card in the inbox, and plain rows with the tasks. */
@Composable
private fun WaitingGroup(heading: String, kind: QueuedKind, rows: @Composable () -> Unit) {
    if (kind == QueuedKind.TASK) {
        Text(
            heading,
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(start = TASK_SIDE, end = TASK_SIDE, top = 16.dp, bottom = 4.dp).announcesChanges().asHeading(),
        )
        rows()
    } else {
        SectionHeader(heading, Modifier.announcesChanges())
        PaperCard(Modifier.fillMaxWidth().padding(bottom = 14.dp)) { rows() }
    }
}

/**
 * It goes by itself, so it offers nothing. One that was refused says why. Pressing it opens the whole of it,
 * and what can be done is there: no thumb beside a row sends a text at night.
 */
@Composable
private fun WaitingStart(row: QueuedSend, graph: AppGraph) {
    val outbox = graph.outbox
    val isText = row.kind == QueuedKind.FIRST_TEXT
    var deleting by rememberSaveable(row.localId) { mutableStateOf(false) }
    var isOpen by rememberSaveable(row.localId) { mutableStateOf(false) }
    var editing by rememberSaveable(row.localId) { mutableStateOf(false) }
    val editLabel = t(if (isText) "thread.scheduledEditText" else "contactsTasks.edit")
    val sign = when {
        row.blocked -> Icons.Outlined.ErrorOutline
        // Once there is a signal it still waits for its time, as the inbox shows it then.
        row.goesAt != null -> Icons.Outlined.Schedule
        else -> Icons.Outlined.WifiOff
    }
    val color = if (row.blocked) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { isOpen = true }
            .padding(horizontal = if (isText) 16.dp else TASK_SIDE, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Where the list below has a face or a circle, level with the first line at any text size.
        val line = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.lineHeight.toDp() }
        Box(Modifier.width(if (isText) 40.dp else TASK_CIRCLE).heightIn(min = line), contentAlignment = Alignment.Center) {
            Icon(sign, contentDescription = null, tint = color, modifier = Modifier.size(IconSize.Default))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                row.title.orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (isText) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = if (isText) 1 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (isText) {
                Text(
                    row.body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            WaitingState(row)
        }
    }
    if (isOpen) {
        AppSheet(onDismissRequest = { isOpen = false }) {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
                Column(
                    Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(row.title.orEmpty(), style = MaterialTheme.typography.titleMedium, modifier = Modifier.asHeading())
                    if (row.body.isNotEmpty()) {
                        SelectionContainer { Text(row.body, style = MaterialTheme.typography.bodyLarge) }
                    }
                    if (row.media.isNotEmpty()) {
                        Text(
                            if (row.media.size == 1) t("thread.oneAttachment")
                            else t("thread.manyAttachments", "count" to "${row.media.size}"),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    WaitingState(row)
                }
                if (row.blocked) {
                    ActionRow(if (isText) Icons.AutoMirrored.Outlined.Send else Icons.Outlined.Refresh, t(nextStep(row))) {
                        isOpen = false
                        graph.appScope.launch { outbox.retry(row.localId) }
                    }
                }
                ActionRow(Icons.Outlined.Edit, editLabel) {
                    isOpen = false
                    editing = true
                }
                ActionRow(Icons.Outlined.DeleteOutline, t("common.delete"), destructive = true) {
                    isOpen = false
                    deleting = true
                }
            }
        }
    }
    if (editing) {
        DisposableEffect(row.localId) {
            outbox.hold(row.localId)
            onDispose { outbox.release(row.localId) }
        }
        EditWordsSheet(
            title = editLabel,
            was = if (isText) row.body else row.title.orEmpty(),
            save = { outbox.changeWords(row.localId, it) },
            onDismiss = {
                editing = false
                outbox.release(row.localId)
                graph.appScope.launch { outbox.flush() }
            },
            mayBeEmpty = row.media.isNotEmpty(),
            maxLength = if (isText) ScheduledSend.BODY_MAX else TASK_TITLE_MAX,
        )
    }
    if (deleting) {
        ConfirmDialog(
            title = t(if (isText) "thread.deleteTextTitle" else "thread.deleteKeptTaskTitle"),
            body = t(if (isText) "thread.deleteKeptTextBody" else "thread.deleteKeptTaskBody"),
            confirmLabel = t("common.delete"),
            onConfirm = {
                deleting = false
                graph.appScope.launch { outbox.store.remove(row.localId) }
            },
            onDismiss = { deleting = false },
            destructive = true,
            dismissLabel = t("thread.keepIt"),
        )
    }
}

/** Why it didn't go, or the time it was asked to go at. */
@Composable
private fun WaitingState(row: QueuedSend) {
    val goesAt = row.goesAt?.atZone(ZoneId.systemDefault())
    val (words, color) = when {
        row.blocked -> row.lastError.orEmpty() to MaterialTheme.colorScheme.error
        goesAt != null ->
            t("inbox.rowScheduledFor", "when" to sendAtLabel(goesAt, LocalAppLocale.current)) to
                MaterialTheme.colorScheme.onSurfaceVariant
        else -> return
    }
    Text(words, style = MaterialTheme.typography.bodySmall, color = color)
}

private fun nextStep(row: QueuedSend): String = when {
    row.goesAt?.isBefore(Instant.now()) == true -> "thread.sendNow"
    row.asksAboutNight -> "thread.sendAnyway"
    else -> "common.retry"
}
