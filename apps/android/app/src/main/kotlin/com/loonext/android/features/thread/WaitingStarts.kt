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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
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
import com.loonext.android.features.tasks.TASK_CIRCLE
import com.loonext.android.features.tasks.TASK_SIDE
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.asHeading
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.launch

private val DELETE = listOf(RecordAction("delete", "common.delete", ActionGroup.DANGER, destructive = true))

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
                WaitingGroup(heading, kind) {
                    group.forEachIndexed { index, row ->
                        if (index > 0 && kind == QueuedKind.FIRST_TEXT) RowDivider()
                        WaitingStart(
                            row,
                            onRetry = { graph.appScope.launch { graph.outbox.retry(row.localId) } },
                            onDelete = { graph.appScope.launch { graph.outbox.store.remove(row.localId) } },
                        )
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

/** It goes by itself, so it offers nothing until it is pressed. One that was refused offers the next step. */
@Composable
private fun WaitingStart(row: QueuedSend, onRetry: () -> Unit, onDelete: () -> Unit) {
    var deleting by rememberSaveable(row.localId) { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    val isText = row.kind == QueuedKind.FIRST_TEXT
    val sign = if (row.blocked) Icons.Outlined.ErrorOutline else Icons.Outlined.WifiOff
    val color = if (row.blocked) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClickLabel = t("thread.more")) { menuOpen = true }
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
                    // The list under it says the same about a first text with a time.
                    row.goesAt?.takeUnless { row.blocked }?.atZone(ZoneId.systemDefault())
                        ?.let { t("inbox.rowScheduledFor", "when" to sendAtLabel(it, LocalAppLocale.current)) } ?: row.body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (row.blocked) {
                Text(row.lastError.orEmpty(), style = MaterialTheme.typography.bodySmall, color = color)
                SecondaryButton(onClick = onRetry, compact = true) {
                    Text(
                        t(
                            when {
                                row.goesAt?.isBefore(Instant.now()) == true -> "thread.sendNow"
                                row.asksAboutNight -> "thread.sendAnyway"
                                else -> "common.retry"
                            },
                        ),
                    )
                }
            }
        }
        RecordMenu(
            expanded = menuOpen,
            onDismiss = { menuOpen = false },
            actions = DELETE,
            onSelect = { _, _ -> deleting = true },
        )
    }
    if (deleting) {
        ConfirmDialog(
            title = t(if (isText) "thread.deleteTextTitle" else "thread.deleteKeptTaskTitle"),
            body = t(if (isText) "thread.deleteKeptTextBody" else "thread.deleteKeptTaskBody"),
            confirmLabel = t("common.delete"),
            onConfirm = {
                deleting = false
                onDelete()
            },
            onDismiss = { deleting = false },
            destructive = true,
            dismissLabel = t("thread.keepIt"),
        )
    }
}
