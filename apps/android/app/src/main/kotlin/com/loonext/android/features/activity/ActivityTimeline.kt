package com.loonext.android.features.activity

import com.loonext.android.ui.common.IconSize
import androidx.compose.foundation.clickable
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadError
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MergeType
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.Voicemail
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Page
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.thread.memberNames
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.rememberHaptics
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** #714: reads the one activity timeline, a page at a time, filtered by the server. */
class ActivityRepository(private val api: ApiClient) {
    suspend fun page(
        companyId: String,
        recordType: ActivityRecordType,
        recordId: String,
        category: ActivityCategory?,
        cursor: String? = null,
    ): Page<ActivityItem> = api.get(
        recordType.path(recordId),
        query = mapOf(
            "category" to category?.wire,
            "cursor" to cursor,
        ),
        companyId = companyId,
    )

    suspend fun members(companyId: String): Page<Member> = api.get(
        "/v1/members",
        query = mapOf("limit" to "100"),
        companyId = companyId,
    )
}

/** One record's activity, newest first, as far back as it has been read. */
@Stable
internal class ActivityPages(
    private val repo: ActivityRepository,
    private val companyId: String,
    private val recordType: ActivityRecordType,
    private val recordId: String,
) {
    var category by mutableStateOf<ActivityCategory?>(null)
        private set

    /** Null until the first page of [category] arrives. */
    var items by mutableStateOf<List<ActivityItem>?>(null)
        private set
    var failed by mutableStateOf(false)
        private set
    var loadingEarlier by mutableStateOf(false)
        private set
    private var nextCursor by mutableStateOf<String?>(null)
    val hasEarlier: Boolean get() = nextCursor != null

    /** The filter is the server's, so a new one starts from the newest page. */
    fun choose(next: ActivityCategory?) {
        if (category == next) return
        items = null
        failed = false
        category = next
    }

    suspend fun load() {
        try {
            val page = repo.page(companyId, recordType, recordId, category)
            items = page.data
            nextCursor = page.next_cursor
            failed = false
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            failed = items == null
        }
    }

    suspend fun loadEarlier() {
        val cursor = nextCursor ?: return
        val shown = items.orEmpty()
        loadingEarlier = true
        try {
            val page = repo.page(companyId, recordType, recordId, category, cursor)
            items = shown + page.data.filterNot { next -> shown.any { it.id == next.id } }
            nextCursor = page.next_cursor
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // Keep what is loaded; the button stays, so the retry is one tap.
        } finally {
            loadingEarlier = false
        }
    }
}

@Composable
internal fun rememberActivityPages(
    graph: AppGraph,
    companyId: String,
    recordType: ActivityRecordType,
    recordId: String,
    reloadKey: Int,
): ActivityPages {
    val pages = remember(recordType, recordId) {
        ActivityPages(ActivityRepository(graph.api), companyId, recordType, recordId)
    }
    var refreshKey by remember(pages) { mutableIntStateOf(0) }
    LaunchedEffect(pages, pages.category, refreshKey, reloadKey) { pages.load() }
    // A text lands, a call moves, a job changes: the same broadcasts the record's own screen hears.
    LaunchedEffect(pages) {
        graph.realtime.events.collect { event ->
            when (event.event) {
                "call.updated", "message.created", "conversation.updated", "task.changed" -> refreshKey++
            }
        }
    }
    LaunchedEffect(pages) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    return pages
}

/** A shorter list is read faster than it is filtered. */
private const val LONG_LIST_ROWS = 12

/**
 * #714: the ONE timeline every record uses (a customer, a job, a thread, a
 * call). The server writes the rows, so this only reads them: on a long list a
 * filter row
 * (All, Messages, Calls, Changes, applied by the server so paging stays right),
 * day groups, per row the sentence, who did it and when, and "Show earlier".
 * A port of `apps/web/src/components/activity/activity-timeline.tsx`.
 *
 * The caller supplies the heading, so a sheet and a screen can each frame it. A
 * call is the exception: it has no list, and so no heading, until more happened
 * than the call.
 * It is a plain column rather than a lazy list, so it sits inside whichever
 * scrolling container the surface already has.
 *
 * *Applying: Chunking (one list, four filters) and Zen of Clarity (an icon and
 * one sentence per row; the time and the actor underneath).*
 */
@Composable
fun ActivityTimeline(
    graph: AppGraph,
    companyId: String,
    recordType: ActivityRecordType,
    recordId: String,
    modifier: Modifier = Modifier,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)? = null,
    onOpenTask: ((taskId: String) -> Unit)? = null,
    onOpenContact: ((contactId: String) -> Unit)? = null,
    /** Bumped by a surface that changed the record and wants the timeline to catch up. */
    reloadKey: Int = 0,
) {
    val pages = rememberActivityPages(graph, companyId, recordType, recordId, reloadKey)
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    val names by produceState(emptyMap<String, String>(), companyId) {
        runCatching { ActivityRepository(graph.api).members(companyId) }
            .getOrNull()
            ?.let { value = memberNames(it.data) }
    }

    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val items = pages.items
        // A short list is read, so it has no filters and no day headings.
        val isLong = pages.category != null || pages.hasEarlier || items.orEmpty().size > LONG_LIST_ROWS
        if (recordType == ActivityRecordType.CALL) {
            // A call's first line is the call itself, which its page has just told.
            if (!pages.failed && !isLong && items.orEmpty().size < 2) return@Column
            SectionHeader(t("activity.heading"))
        }
        // A customer's page lists their conversations and calls beside this one.
        if (isLong && recordType != ActivityRecordType.CONTACT) {
            ActivityFilters(pages.category, onChoose = pages::choose, modifier = Modifier.padding(horizontal = 6.dp))
        }

        when {
            pages.failed -> ActivityFailed(onRetry = { scope.launch { pages.load() } })

            items == null -> PaperCard(Modifier.fillMaxWidth()) {
                SkeletonList(rows = 2, avatar = false)
            }

            items.isEmpty() -> ActivityEmpty(filtered = pages.category != null)

            else -> {
                val groups = remember(items, isLong) {
                    if (isLong) groupActivityByDay(items, ActivityItem::occurred_at) else listOf(null to items)
                }
                groups.forEachIndexed { groupIndex, (day, rows) ->
                    if (day != null) {
                        SectionHeader(
                            activityDayLabel(day, locale),
                            Modifier.padding(top = if (groupIndex == 0) 0.dp else 6.dp),
                        )
                    }
                    PaperCard(Modifier.fillMaxWidth()) {
                        rows.forEachIndexed { index, item ->
                            key(item.id) {
                                ActivityRow(
                                    item = item,
                                    recordType = recordType,
                                    recordId = recordId,
                                    nameOf = { names[it] },
                                    onOpenConversation = onOpenConversation,
                                    onOpenTask = onOpenTask,
                                    onOpenContact = onOpenContact,
                                )
                                if (index < rows.lastIndex) RowDivider()
                            }
                        }
                    }
                }
                if (pages.hasEarlier) {
                    ShowEarlier(
                        loading = pages.loadingEarlier,
                        onClick = {
                            haptics.tap()
                            scope.launch { pages.loadEarlier() }
                        },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ActivityFilters(
    chosen: ActivityCategory?,
    onChoose: (ActivityCategory?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = rememberHaptics()
    val filterLabel = t("activity.filterAria")
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.semantics { contentDescription = filterLabel },
    ) {
        ACTIVITY_FILTERS.forEach { (value, labelKey) ->
            ChoiceChip(
                label = t(labelKey),
                chosen = chosen == value,
                onClick = {
                    if (chosen != value) haptics.tap()
                    onChoose(value)
                },
            )
        }
    }
}

@Composable
internal fun ActivityFailed(onRetry: () -> Unit, modifier: Modifier = Modifier) {
    LoadError(
        modifier = modifier,
        message = t("activity.loadFailed") + ". " + t("activity.loadFailedDetail"),
        onRetry = onRetry,
        variant = LoadErrorVariant.Inline,
    )
}

@Composable
private fun ActivityEmpty(filtered: Boolean) {
    EmptyState(
        title = t(if (filtered) "activity.emptyFiltered" else "activity.empty"),
        description = if (filtered) null else t("activity.emptyDetail"),
        size = EmptyStateSize.Panel,
    )
}

@Composable
internal fun ShowEarlier(loading: Boolean, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
        if (loading) {
            LoadingIndicator(Modifier.size(28.dp))
        } else {
            SecondaryButton(onClick = onClick, compact = true) {
                Text(t("activity.showEarlier"))
            }
        }
    }
}

private fun iconFor(icon: ActivityIcon): ImageVector = when (icon) {
    ActivityIcon.TEXT -> Icons.Outlined.ChatBubbleOutline
    ActivityIcon.CALL -> Icons.Outlined.Call
    ActivityIcon.VOICEMAIL -> Icons.Outlined.Voicemail
    ActivityIcon.EDIT -> Icons.Outlined.Edit
    ActivityIcon.TAG -> Icons.Outlined.Sell
    ActivityIcon.PERSON -> Icons.Outlined.Person
    ActivityIcon.LINK -> Icons.Outlined.Link
    ActivityIcon.STOP -> Icons.Outlined.Block
    ActivityIcon.ADD -> Icons.Outlined.Add
    ActivityIcon.CHECK -> Icons.Outlined.CheckCircle
    ActivityIcon.REOPEN -> Icons.Outlined.Replay
    ActivityIcon.MERGE -> Icons.Outlined.MergeType
    ActivityIcon.TRASH -> Icons.Outlined.Delete
    ActivityIcon.MENTION -> Icons.Outlined.AlternateEmail
    ActivityIcon.CLOCK -> Icons.Outlined.Schedule
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ActivityRow(
    item: ActivityItem,
    recordType: ActivityRecordType,
    recordId: String,
    nameOf: (String?) -> String?,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenContact: ((contactId: String) -> Unit)?,
    modifier: Modifier = Modifier.padding(start = 2.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
    /** The icon is centred in this width and the words start after it. */
    iconColumn: Dp = 40.dp,
) {
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val line = activityLine(item, recordType, recordId, nameOf, locale)
    val go: (() -> Unit)? = when (val open = line.open) {
        is ActivityOpen.Thread -> onOpenConversation?.let { go -> { go(open.conversationId, open.messageId) } }
        is ActivityOpen.Task -> onOpenTask?.let { go -> { go(open.taskId) } }
        is ActivityOpen.Contact -> onOpenContact?.let { go -> { go(open.contactId) } }
        null -> null
    }
    Row(
        Modifier
            .fillMaxWidth()
            .then(
                // A row with nothing to open stays a plain row: a dead tap target is worse.
                if (go != null) {
                    Modifier.clickable {
                        haptics.tap()
                        go()
                    }
                } else {
                    Modifier
                },
            )
            .then(modifier),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(iconColumn), contentAlignment = Alignment.Center) {
            Icon(
                imageVector = iconFor(line.icon),
                contentDescription = null,
                modifier = Modifier.size(IconSize.Large),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Column(Modifier.weight(1f)) {
            Text(line.text, style = MaterialTheme.typography.bodyMedium)
            val small = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp)
            FlowRow {
                Text(
                    activityActor(item, nameOf, locale) + ", ",
                    style = small,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Timestamp(
                    item.occurred_at,
                    style = TimestampFormat.Style.LONG,
                    textStyle = small,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
