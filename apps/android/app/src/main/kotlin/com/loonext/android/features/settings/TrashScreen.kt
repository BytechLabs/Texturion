package com.loonext.android.features.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Message
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.InsertDriveFile
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Voicemail
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.data.TrashRepository
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.TrashItem
import com.loonext.android.core.model.TrashKind
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.tasks.askToText
import com.loonext.android.features.thread.memberNames
import com.loonext.android.features.thread.NoteYellow
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** What pressing a row opened. One at a time: Delete forever takes the sheet's place. */
private enum class TrashPanel { Details, Purge }

/**
 * #735: the Trash, natively. Everything deleted in the last 30 days, a line each,
 * the same as web's `trash-list.tsx`.
 *
 * Pressing a line opens what it was, with Restore as the one main action. It
 * reports "Restored", or the server's own sentence when it refuses (a message
 * whose conversation is still in the Trash). Delete forever asks first through
 * [ConfirmDialog], because nothing can bring it back.
 * *Applying: Ethical Friction, Loss Aversion.*
 *
 * The hosting route draws the title and the back button, so this draws neither.
 * Reached from the You sheet's Trash row and from every "View Trash" notice;
 * both are for roles with `records.delete`, which the API enforces as well.
 */
@Composable
fun TrashScreen(
    graph: AppGraph,
    companyId: String,
    meUserId: String,
    modifier: Modifier = Modifier,
) {
    val repo = remember(graph) { TrashRepository(graph.api) }
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val locale = LocalAppLocale.current
    val say: Say = { key, vars -> AppStrings.translate(locale, key, vars) }

    val key = CacheKeys.trash(companyId)
    val feedFlow = remember(key) { graph.storeCache.flowOf<Page<TrashItem>>(key) }
    val feed by feedFlow.collectAsState()
    var refreshKey by remember(companyId) { mutableStateOf(0) }
    val state = rememberCacheFirst(graph.storeCache, key, refreshKey) { repo.list(companyId) }

    var busy by remember(companyId) { mutableStateOf<String?>(null) }
    var loadingMore by remember(companyId) { mutableStateOf(false) }
    var opened by remember(companyId) { mutableStateOf<Pair<TrashPanel, TrashItem>?>(null) }
    var error by remember(companyId) { mutableStateOf<String?>(null) }
    val names by produceState(emptyMap<String, String>(), companyId) {
        runCatching { SettingsRepository(graph.api).members(companyId) }
            .onSuccess { value = memberNames(it.data, unnamed = say("trash.someone", emptyMap())) }
    }

    fun open(panel: TrashPanel, item: TrashItem) {
        error = null
        opened = panel to item
    }

    fun drop(item: TrashItem) {
        feedFlow.value = feedFlow.value?.let { page ->
            page.copy(data = page.data.filterNot { trashKey(it) == trashKey(item) })
        }
    }

    /** Runs [work] on one item. Closes it with a notice, or leaves it open with the reason. */
    fun act(item: TrashItem, work: suspend () -> String) {
        if (busy != null) return
        busy = trashKey(item)
        error = null
        scope.launch {
            // The sheet may have been swiped away by the time the answer comes.
            fun isOpen() = opened?.second?.let(::trashKey) == trashKey(item)
            val notice = try {
                work().also { drop(item) }
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                // The server wrote a 409's sentence ("Restore the conversation
                // first"), so the reader gets it, as on web.
                cause.userMessage(locale).also { if (isOpen()) error = it }
            }
            busy = null
            if (error == null) {
                if (isOpen()) opened = null
                snackbar.showSnackbar(notice)
            }
        }
    }

    fun loadMore(cursor: String) {
        loadingMore = true
        scope.launch {
            try {
                val next = repo.list(companyId, cursor)
                feedFlow.value = feedFlow.value?.let { page ->
                    val have = page.data.map(::trashKey).toSet()
                    Page(
                        data = page.data + next.data.filterNot { trashKey(it) in have },
                        next_cursor = next.next_cursor,
                    )
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                snackbar.showSnackbar(cause.userMessage(locale))
            }
            loadingMore = false
        }
    }

    Box(modifier.fillMaxSize()) {
        when (state) {
            LoadState.Loading -> SkeletonList(
                modifier = Modifier.padding(top = 8.dp),
                rows = 4,
                avatar = false,
            )

            is LoadState.Failed -> LoadError(
                message = say("trash.loadFailed", emptyMap()),
                onRetry = { refreshKey++ },
            )

            is LoadState.Ready -> {
                val page = feed ?: state.value
                if (page.data.isEmpty()) {
                    EmptyState(
                        title = t("trash.emptyTitle"),
                        description = t("trash.description"),
                        icon = Icons.Outlined.Delete,
                    )
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(
                            start = 16.dp, end = 16.dp, top = 4.dp, bottom = 24.dp,
                        ),
                    ) {
                        item(key = "intro") {
                            Text(
                                t("trash.description"),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(vertical = 4.dp),
                            )
                        }
                        itemsIndexed(page.data, key = { _, item -> trashKey(item) }) { index, item ->
                            if (index > 0) RowDivider()
                            TrashRow(item, onOpen = { open(TrashPanel.Details, item) })
                        }
                        page.next_cursor?.let { cursor ->
                            item(key = "more") {
                                SecondaryButton(
                                    onClick = { loadMore(cursor) },
                                    enabled = !loadingMore,
                                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                                    compact = true,
                                ) {
                                    Text(if (loadingMore) t("trash.loadingMore") else t("trash.loadMore"))
                                }
                            }
                        }
                    }
                }
            }
        }
        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(16.dp))
    }

    val (panel, item) = opened ?: return
    when (panel) {
        TrashPanel.Details -> TrashSheet(
            item = item,
            meUserId = meUserId,
            names = names,
            loadPhoto = { repo.photoUrl(companyId, item.id).url },
            busy = busy == trashKey(item),
            error = error,
            onRestore = {
                act(item) {
                    val restored = repo.restore(companyId, item)
                    graph.askToText(companyId, locale, listOf(item.id), restored.offers)
                    restored.notice(locale, "trash.restored")
                }
            },
            onPurge = { open(TrashPanel.Purge, item) },
            onDismiss = { opened = null },
        )
        TrashPanel.Purge -> ConfirmDialog(
            title = say("trash.deleteForeverTitle", emptyMap()),
            body = trashPurgeLabel(item, say),
            confirmLabel = say("trash.deleteForeverConfirm", emptyMap()),
            dismissLabel = say("trash.keep", emptyMap()),
            destructive = true,
            pending = busy == trashKey(item),
            error = error,
            onConfirm = {
                act(item) {
                    repo.purge(companyId, item)
                    say("trash.deletedForever", emptyMap())
                }
            },
            onDismiss = { opened = null },
        )
    }
}

private fun kindIcon(item: TrashItem): ImageVector = when (item.kind) {
    TrashKind.CONVERSATION -> Icons.Outlined.Forum
    TrashKind.MESSAGE ->
        if (item.message?.direction == "note") Icons.AutoMirrored.Outlined.StickyNote2
        else Icons.AutoMirrored.Outlined.Message
    TrashKind.CALL -> Icons.Outlined.Call
    TrashKind.VOICEMAIL -> Icons.Outlined.Voicemail
    TrashKind.CONTACT -> Icons.Outlined.Person
    TrashKind.FILE -> if (trashIsPhoto(item)) Icons.Outlined.Image else Icons.Outlined.InsertDriveFile
    TrashKind.TASK -> Icons.Outlined.Checklist
    else -> Icons.Outlined.Delete
}

/** The sign of a thing about to go, in the list and in what the row opens. */
@Composable
private fun LastDaySign(item: TrashItem, say: Say) =
    StatusPill(trashDaysLeftLabel(item.purge_after, say), PillTone.Warn, icon = Icons.Outlined.WarningAmber)

/** One deleted thing. Only one about to go has a sign; the rest say how many days they have. */
@Composable
private fun TrashRow(item: TrashItem, onOpen: () -> Unit) {
    val locale = LocalAppLocale.current
    val say: Say = { key, vars -> AppStrings.translate(locale, key, vars) }
    val who = trashWhoLabel(item, say)
    val left = trashDaysLeftLabel(item.purge_after, say)
    val isLastDay = trashDaysLeft(item.purge_after) == 0
    ItemRow(
        title = who,
        copyValue = trashNumberIn(who, item),
        detail = trashDetailLabel(item, say).takeIf { it.isNotEmpty() }?.let(::plain),
        detailLines = 1,
        value = left.takeUnless { isLastDay },
        leading = {
            Icon(
                kindIcon(item),
                contentDescription = trashKindLabel(item, say),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Large),
            )
        },
        state = if (isLastDay) ({ LastDaySign(item, say) }) else null,
        onOpen = onOpen,
    )
}

/** The photo itself. It takes no room when it can't be shown. */
@Composable
private fun TrashedPhoto(label: String, load: suspend () -> String) {
    var url by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        try {
            url = load()
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            failed = true
        }
    }
    if (failed) return
    AsyncImage(
        model = url,
        contentDescription = label,
        contentScale = ContentScale.Fit,
        onError = { if (url != null) failed = true },
        modifier = Modifier
            .fillMaxWidth()
            .height(224.dp)
            .padding(bottom = 12.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceContainerHigh),
    )
}

/** The deleted words, looking like what they were: a text, or the crew's own note. */
@Composable
private fun TrashedWords(words: String, isNote: Boolean) {
    Text(
        words,
        style = MaterialTheme.typography.bodyLarge,
        color = if (isNote) NoteYellow.ink() else MaterialTheme.colorScheme.onSurface,
        modifier = Modifier
            .padding(top = 8.dp, bottom = 4.dp)
            .background(
                if (isNote) NoteYellow.fill() else MaterialTheme.colorScheme.surfaceContainerHigh,
                MaterialTheme.shapes.medium,
            )
            .padding(horizontal = 14.dp, vertical = 10.dp),
    )
}

/** What one deleted thing was, and the way back. */
@Composable
private fun TrashSheet(
    item: TrashItem,
    meUserId: String,
    names: Map<String, String>,
    loadPhoto: suspend () -> String,
    busy: Boolean,
    error: String?,
    onRestore: () -> Unit,
    onPurge: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val say: Say = { key, vars -> AppStrings.translate(locale, key, vars) }
    val kind = trashKindLabel(item, say)
    val who = trashWhoLabel(item, say)
    val words = trashWords(item)
    val detail = trashDetailLabel(item, say)
    val linked = item.message?.linked_tasks ?: item.call?.linked_tasks.orEmpty()
    val deleted = timedText(label = { TimestampFormat.label(it, TimestampFormat.Style.CLOCK, locale) }) { time ->
        trashDeletedLine(item, meUserId, names, time(item.deleted_at), say)
    }

    SettingSheet(title = kind, onDismiss = onDismiss) {
        if (trashIsPhoto(item)) TrashedPhoto(kind, loadPhoto)
        if (trashDaysLeft(item.purge_after) == 0) {
            LastDaySign(item, say)
            Spacer(Modifier.height(8.dp))
        }
        // A file with no name, or a voicemail with no length, has only its kind to show.
        if (who != kind) {
            CopyablePhoneNumber(
                trashNumberIn(who, item),
                label = who,
                style = MaterialTheme.typography.bodyLarge,
            )
        }
        if (words != null) {
            TrashedWords(words, isNote = item.message?.direction == "note")
        } else if (detail.isNotEmpty() && detail != kind) {
            CopyablePhoneNumber(
                trashNumberIn(detail, item),
                label = detail,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        linked.forEach { job ->
            Text(
                trashTaskLabel(job, say),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        listOfNotNull(trashTimeLine(item, workspaceNow(), locale), trashLaterLine(item, say)).forEach { line ->
            Text(line, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp))
        }
        Text(
            deleted.visible,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp).spokenAs(deleted),
        )
        InlineError(error, Modifier.announcesChanges())
        Button(onClick = onRestore, enabled = !busy, modifier = Modifier.padding(top = 16.dp, bottom = 12.dp)) {
            Text(say(if (busy) "trash.restoring" else "trash.restore", emptyMap()))
        }
        RowDivider()
        ItemRow(say("trash.deleteForever", emptyMap()), enabled = !busy, onOpen = onPurge)
    }
}
