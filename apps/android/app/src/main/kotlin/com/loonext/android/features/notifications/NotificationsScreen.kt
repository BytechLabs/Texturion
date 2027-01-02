package com.loonext.android.features.notifications

import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.BesideOrUnder
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.IconSize
import androidx.compose.material.icons.outlined.NotificationsNone
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.RefreshBox
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import com.loonext.android.core.model.AlertPause
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.AssignmentInd
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.NotificationType
import com.loonext.android.core.model.Page
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.stepsAside
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberListFromTop
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme
import java.time.ZoneId
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

/**
 * The derived notifications feed (D24): what happened and when, newest first, with the texts of
 * one conversation on one day as one row. Pressing a row marks what it stands for read and opens
 * it. The unread count stays live via the company realtime channel plus a slow poll.
 *
 * #176 cache-first: the accumulated feed (CacheKeys.notifications) and the
 * badge (CacheKeys.unreadNotifications, shared with the For You bell, the
 * shell avatar dot, and the account sheet, #201) render instantly from
 * StoreCache on every return visit and revalidate silently; the only spinner
 * is the true first in-process fetch.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun NotificationsScreen(
    graph: AppGraph,
    companyId: String,
    /** #358: whose read state this screen cares about. The read.* events ride
     *  the company topic, so a colleague's reading must be ignored. */
    meUserId: String,
    modifier: Modifier = Modifier,
    onOpenConversation: (conversationId: String, messageId: String?) -> Unit,
    onOpenTask: (taskId: String) -> Unit,
    onOpenWebhooks: () -> Unit,
) {
    val repo = remember(graph) { NotificationsFeedRepository(graph.api) }
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val haptics = rememberHaptics()
    // #228: read once IN composition, so the snackbars below — which run on
    // appScope, outside any composition — can still speak the reader's language.
    val locale = LocalAppLocale.current

    var loadingMore by remember(companyId) { mutableStateOf(false) }
    var refreshKey by remember(companyId) { mutableStateOf(0) }
    var refreshing by remember(companyId) { mutableStateOf(false) }

    // #201: the mark bookkeeping (in-flight POSTs, per-item reads, watermark)
    // lives on the graph, not in composition. Tapping a row navigates away
    // and unmounts this screen while its POST survives on appScope; guards
    // that died with the composition let the fresh instance's first refetch
    // repaint pre-mark server state.
    val readState = remember(companyId) { graph.notificationsReadState.forCompany(companyId) }
    // A failed POST can settle after navigation disposes this screen; the
    // rollback writes are safe (StoreCache flows, not composition state) but
    // the snackbar is not, so late failures skip it instead of suspending on
    // a host nothing renders.
    var mounted by remember { mutableStateOf(true) }
    DisposableEffect(Unit) { onDispose { mounted = false } }

    // #176 cache-first: the ACCUMULATED feed (first page + any loaded older
    // pages) is the cached value, so a return visit paints everything it had
    // instantly; mutations and pagination write through this flow.
    val feedFlow = remember(companyId) {
        graph.storeCache.flowOf<Page<NotificationItem>>(CacheKeys.notifications(companyId))
    }
    // The badge shares its key with the For You bell, the shell avatar dot,
    // and the account sheet (#201), so writing the count here is what keeps
    // every dot honest. #358 added a read.* broadcast, so a mark on ANOTHER
    // device now reaches this screen too — the local watermark still wins
    // while this device's own mark is in flight.
    val unreadFlow = remember(companyId) {
        graph.storeCache.flowOf<Int>(CacheKeys.unreadNotifications(companyId))
    }
    val unreadCount = unreadFlow.collectAsState().value ?: 0
    // #343: whether the workspace's daily notification allowance is spent. It
    // rides the badge poll below, so it costs nothing extra.
    var alertPause by remember(companyId) { mutableStateOf<AlertPause?>(null) }
    val feed = feedFlow.collectAsState().value
    val items = feed?.data.orEmpty()
    val nextCursor = feed?.next_cursor

    // First page. Realtime events bump refreshKey and trim back to page 1
    // (web reconnect parity); a background miss keeps shown data
    // (rememberCacheFirst semantics), and Loading can only ever be the true
    // first in-process fetch.
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.notifications(companyId),
        refreshKey = refreshKey,
    ) {
        repo.feed(companyId).let { page ->
            page.copy(data = readState.withLocalReads(page.data))
        }
    }

    // Badge refresh on first show and every realtime tick (same cadence the
    // old feed effect carried); ignored while a mark POST is in flight.
    LaunchedEffect(companyId, refreshKey) {
        runCatching { repo.unreadCount(companyId) }
            .onSuccess {
                readState.offerServerCount(unreadFlow, it.count)
                alertPause = it.alert_pause
            }
    }

    // The feed is derived from messages/conversations/tasks/calls — any of
    // those moving can add an item or change the badge.
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            // #358: `read.` is this person's own read state moving, probably
            // on another device. Filtered to them: the event rides the company
            // topic, so without the check every member would refetch whenever
            // anybody opened a thread.
            val mine = event.event.startsWith("read.") &&
                event.payload["user_id"]?.jsonPrimitive?.contentOrNull == meUserId
            if (mine ||
                event.event.startsWith("message.") ||
                event.event.startsWith("conversation.") ||
                event.event.startsWith("task.") ||
                event.event.startsWith("call.")
            ) {
                refreshKey++
            }
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    // #215: heal a queue-moving frame missed while backgrounded/blurred by
    // revalidating on return to the foreground.
    ResyncOnResume(companyId) { refreshKey++ }
    // Badge poll — ONLY a drift-correction backstop for anything realtime does
    // not broadcast. Realtime is the live path, so this ran every 60s forever on
    // every foregrounded app purely to re-confirm a number that was almost always
    // already correct. Five minutes keeps the backstop honest at a fifth of the
    // requests (Workers bill per request); a genuinely missed count also self-
    // heals on the next broadcast or away-resync.
    LaunchedEffect(companyId) {
        while (true) {
            delay(5 * 60_000L)
            runCatching { repo.unreadCount(companyId) }
                .onSuccess { readState.offerServerCount(unreadFlow, it.count) }
        }
    }

    /** One notification, or the texts one row stands for. */
    fun markRead(unread: List<NotificationItem>) {
        if (unread.isEmpty()) return
        val ids = unread.map { it.id }.toSet()
        val previousCount = unreadCount
        // #188: truly per-item now — flip ONLY the tapped row, never advance
        // the watermark (that marked everything older read too).
        readState.localReadIds += ids
        feedFlow.value?.let { f ->
            feedFlow.value = f.copy(
                data = f.data.map {
                    if (it.id in ids) it.copy(unread = false) else it
                },
            )
        }
        unreadFlow.value = (previousCount - ids.size).coerceAtLeast(0)
        readState.beginMark()
        // appScope, not the composable scope: the tap navigates away
        // immediately, and a composition-scoped launch would cancel the POST
        // mid-flight — the other half of the "tapping never marks it read" bug.
        graph.appScope.launch {
            try {
                unread.forEach { repo.markReadItem(companyId, it.id, it.created_at) }
            } catch (_: Exception) {
                readState.localReadIds -= ids
                feedFlow.value?.let { f ->
                    feedFlow.value = f.copy(
                        data = f.data.map {
                            if (it.id in ids) it.copy(unread = true) else it
                        },
                    )
                }
                unreadFlow.value = previousCount
                if (mounted) {
                    snackbar.showSnackbar(
                        AppStrings.translate(locale, "contactsTasks.notifMarkOneFailed"),
                    )
                }
            } finally {
                // When the LAST in-flight mark settles, run one guarded
                // reconcile: mark endpoints emit no realtime event, so no
                // later tick would correct any drift.
                if (readState.settleMark()) {
                    runCatching { repo.unreadCount(companyId) }
                        .onSuccess { readState.offerServerCount(unreadFlow, it.count) }
                }
            }
        }
    }

    fun markAllRead() {
        val previousFeed = feedFlow.value
        if (unreadCount == 0 && previousFeed?.data.orEmpty().none { it.unread }) return
        haptics.confirm()
        val previousCount = unreadCount
        val previousWatermark = readState.localWatermark
        if (previousFeed != null) {
            feedFlow.value = previousFeed.copy(
                data = previousFeed.data.map { if (it.unread) it.copy(unread = false) else it },
            )
        }
        unreadFlow.value = 0
        readState.beginMark()
        // appScope for the same reason markRead uses it: backing out of
        // the overlay cancels a composition-scoped launch mid-POST, and the
        // catch rollback would resurrect every dot while the server watermark
        // never advanced.
        graph.appScope.launch {
            try {
                val result = repo.markAllRead(companyId)
                readState.localWatermark =
                    advanceWatermark(readState.localWatermark, result.last_seen_at)
                // Silent revalidate so the cached feed reconciles with the
                // server; withLocalReads keeps the advance applied meanwhile.
                refreshKey++
            } catch (_: Exception) {
                if (previousFeed != null) feedFlow.value = previousFeed
                unreadFlow.value = previousCount
                readState.localWatermark = previousWatermark
                if (mounted) {
                    snackbar.showSnackbar(
                        AppStrings.translate(locale, "contactsTasks.notifMarkAllFailed"),
                    )
                }
            } finally {
                if (readState.settleMark()) {
                    runCatching { repo.unreadCount(companyId) }
                        .onSuccess { readState.offerServerCount(unreadFlow, it.count) }
                }
            }
        }
    }

    // Pull-to-refresh: the same page-1 revalidate a realtime tick performs
    // (trim back to page 1, badge refetch), awaited here only so the
    // indicator settles honestly. Data on screen never blanks.
    fun manualRefresh() {
        if (refreshing) return
        refreshing = true
        scope.launch {
            try {
                val page = repo.feed(companyId)
                feedFlow.value = page.copy(data = readState.withLocalReads(page.data))
                runCatching { repo.unreadCount(companyId) }
                    .onSuccess { readState.offerServerCount(unreadFlow, it.count) }
            } catch (_: Exception) {
                snackbar.showSnackbar(
                    AppStrings.translate(locale, "contactsTasks.notifRefreshFailed"),
                )
            } finally {
                refreshing = false
            }
        }
    }

    fun loadOlder() {
        val startFeed = feedFlow.value ?: return
        val cursor = startFeed.next_cursor ?: return
        if (loadingMore) return
        loadingMore = true
        scope.launch {
            try {
                val page = repo.feed(companyId, cursor = cursor)
                // Append to whatever is cached NOW (a quiet revalidate may
                // have landed) so the accumulated list is what a return
                // visit repaints.
                val base = feedFlow.value ?: startFeed
                feedFlow.value = base.copy(
                    data = (base.data + readState.withLocalReads(page.data))
                        .distinctBy { "${it.type}:${it.id}" },
                    next_cursor = page.next_cursor,
                )
            } catch (_: Exception) {
                snackbar.showSnackbar(
                    AppStrings.translate(locale, "contactsTasks.notifLoadOlderFailed"),
                )
            } finally {
                loadingMore = false
            }
        }
    }

    Box(modifier.fillMaxSize()) {
        when (val current = state) {
            is LoadState.Loading ->
                // First-fetch stand-in in the real bell grammar: one paper
                // card of rows below where the actions row sits.
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(horizontal = 18.dp),
                ) {
                    Spacer(Modifier.height(48.dp))
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surface,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        SkeletonList(rows = 8, avatar = false, lines = 1)
                    }
                }

            is LoadState.Failed -> LoadError(
                current.message,
                onRetry = { refreshKey++ },
            )

            is LoadState.Ready -> RefreshBox(
                isRefreshing = refreshing,
                onRefresh = ::manualRefresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(horizontal = 18.dp),
                ) {
                    // Keeps its space, so nothing moves when the last one is read.
                    SecondaryButton(
                        onClick = ::markAllRead,
                        compact = true,
                        modifier = Modifier
                            .align(Alignment.End)
                            .stepsAside(unreadCount == 0 && items.none { it.unread }),
                    ) {
                        Text(t("contactsTasks.notifReadAll"))
                    }

                    // #343: before the list AND before the caught-up state —
                    // "all caught up" is the exact wrong thing to read when
                    // alerts have been switched off underneath you.
                    NotificationPauseNotice(alertPause)

                    val groups = remember(items) { groupNotifications(items) }
                    if (groups.isEmpty()) {
                        EmptyState(
                            title = t("contactsTasks.notifCaughtUp"),
                            icon = Icons.Outlined.NotificationsNone,
                        )
                    } else {
                        Surface(
                            shape = MaterialTheme.shapes.large,
                            color = MaterialTheme.colorScheme.surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f, fill = false),
                        ) {
                            LazyColumn(
                                state = rememberListFromTop(groups.first().newest.id),
                                contentPadding = PaddingValues(bottom = 4.dp),
                            ) {
                                itemsIndexed(
                                    groups,
                                    key = { _, group -> "${group.newest.type}:${group.newest.id}" },
                                ) { index, group ->
                                    Column(Modifier.animateItem()) {
                                        if (index > 0) RowDivider()
                                        NotificationRow(
                                            group,
                                            onTap = {
                                                haptics.tap()
                                                markRead(group.unread)
                                                when (val target = notificationTarget(group.newest)) {
                                                    is NotificationTarget.Task ->
                                                        onOpenTask(target.taskId)
                                                    NotificationTarget.Webhooks -> onOpenWebhooks()
                                                    is NotificationTarget.Thread ->
                                                        onOpenConversation(
                                                            target.conversationId,
                                                            target.messageId,
                                                        )
                                                    null -> Unit
                                                }
                                            },
                                        )
                                    }
                                }
                                if (nextCursor != null) {
                                    item(key = "show-older") {
                                        Box(
                                            Modifier
                                                .animateItem()
                                                .fillMaxWidth()
                                                .padding(vertical = 6.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            SecondaryButton(
                                                onClick = ::loadOlder,
                                                enabled = !loadingMore,
                                                compact = true,
                                            ) {
                                                Text(
                                                    if (loadingMore) {
                                                        t("contactsTasks.notifLoadingOlder")
                                                    } else {
                                                        t("contactsTasks.notifShowOlder")
                                                    },
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }
}

/** A dot when it is new, what happened, and when. */
@Composable
internal fun NotificationRow(group: NotificationGroup, onTap: () -> Unit) {
    val item = group.newest
    val isUnread = group.unread.isNotEmpty()
    // Read outside the semantics lambda, which is not composition.
    val readState = t(if (isUnread) "contactsTasks.notifStateUnread" else "contactsTasks.notifStateRead")
    val summary = summaryFor(group, LocalAppLocale.current)
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = notificationTarget(item) != null, role = Role.Button, onClick = onTap)
            .semantics { stateDescription = readState }
            .heightIn(min = 56.dp)
            .padding(start = 10.dp, end = 15.dp, top = 4.dp, bottom = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AttentionDot(Modifier.alpha(if (isUnread) 1f else 0f))
        Icon(
            iconFor(item.type),
            contentDescription = null,
            tint = colors.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Small),
        )
        BesideOrUnder(
            trail = {
                Timestamp(
                    item.created_at,
                    textStyle = MaterialTheme.typography.labelSmall,
                    color = colors.onSurfaceVariant,
                )
            },
            modifier = Modifier.weight(1f),
            gap = 10.dp,
        ) { place ->
            CopyablePhoneNumber(
                item.contact?.phone_e164?.takeIf { summary.contains(formatPhone(it)) },
                label = summary,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    fontWeight = if (isUnread) FontWeight.SemiBold else FontWeight.Normal,
                ),
                color = if (isUnread) colors.onSurface else colors.onSurfaceVariant,
                maxLines = if (isLargeText()) 4 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = place,
            )
        }
    }
}

/** One-line summaries, mirroring the web bell popover copy exactly. */
private fun summaryFor(group: NotificationGroup, locale: String?): String {
    val row = group.newest
    val count = "count" to "${group.count}"
    val who = row.contact?.let { it.name ?: formatPhone(it.phone_e164) }
    fun say(key: String, named: String) =
        who?.let { AppStrings.translate(locale, named, mapOf("who" to it, count)) }
            ?: AppStrings.translate(locale, key, mapOf(count))
    return when (row.type) {
        NotificationType.INBOUND_MESSAGE ->
            if (group.count > 1) {
                say("contactsTasks.notifNewMessagesMany", "contactsTasks.notifNewMessagesManyFrom")
            } else {
                say("contactsTasks.notifNewMessage", "contactsTasks.notifNewMessageFrom")
            }

        NotificationType.ASSIGNED ->
            say("contactsTasks.notifAssigned", "contactsTasks.notifAssignedFrom")

        NotificationType.TASK_ASSIGNED ->
            say("contactsTasks.notifTaskAssigned", "contactsTasks.notifTaskAssignedFrom")

        NotificationType.MISSED_CALL ->
            say("contactsTasks.notifMissedCall", "contactsTasks.notifMissedCallFrom")

        NotificationType.MENTION ->
            say("contactsTasks.notifMention", "contactsTasks.notifMentionFrom")

        NotificationType.WEBHOOK_DISABLED -> AppStrings.translate(locale, "contactsTasks.notifWebhookDisabled")

        // A type added server-side after this build shipped — show something
        // honest instead of crashing or hiding it.
        else -> say("contactsTasks.notifUpdate", "contactsTasks.notifUpdateFrom")
    }
}

private fun iconFor(type: String): ImageVector = when (type) {
    NotificationType.INBOUND_MESSAGE -> Icons.Outlined.ChatBubbleOutline
    NotificationType.ASSIGNED -> Icons.Outlined.AssignmentInd
    NotificationType.TASK_ASSIGNED -> Icons.Outlined.Checklist
    NotificationType.MISSED_CALL -> Icons.Outlined.PhoneMissed
    NotificationType.MENTION -> Icons.Outlined.AlternateEmail
    else -> Icons.Outlined.Notifications
}

/**
 * #343 — "your notifications are paused", said to the crew rather than only to
 * the owner.
 *
 * At the workspace's daily ceiling, alerts stop reaching every member while an
 * email goes to the owner alone. A tech's phone simply goes quiet, and the
 * reasonable inference from that side is that the business had a slow
 * afternoon. Same failure shape as a spam thread absorbing messages (#342) and
 * a queue count that stopped at the page size (#306).
 *
 * Renders nothing on almost every day. A notice, not an alarm — it never
 * carries a badge of its own, because a workspace at its ceiling is already
 * getting fewer notifications and does not need another one about it.
 */
@Composable
private fun NotificationPauseNotice(pause: AlertPause?) {
    if (pause == null || !pause.anyPaused) return

    // Only the emails: this phone still rings, so the sentence says only what stops.
    val key = if (pause.push_paused) "contactsTasks.notifPaused" else "contactsTasks.notifPausedEmail"
    val locale = LocalAppLocale.current
    val tomorrow = t("contactsTasks.onTomorrow")
    val body = timedText(
        label = { iso ->
            parseServerTime(iso)?.let { TimestampFormat.clock(it, ZoneId.systemDefault(), locale) } ?: tomorrow
        },
    ) { time -> t(key, "when" to time(pause.resets_at)) }

    // Amber, not red: nothing is wrong.
    val isDark = isDarkTheme()
    Surface(
        shape = MaterialTheme.shapes.large,
        color = if (isDark) BrandColor.DarkAmberBg else BrandColor.AmberBg,
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 8.dp),
    ) {
        Text(
            body.visible,
            style = MaterialTheme.typography.bodySmall,
            color = if (isDark) BrandColor.DarkAmber else BrandColor.Amber,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp).spokenAs(body),
        )
    }
}
