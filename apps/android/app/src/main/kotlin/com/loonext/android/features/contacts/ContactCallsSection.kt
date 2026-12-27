package com.loonext.android.features.contacts

import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadError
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
import androidx.compose.material.icons.outlined.Call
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.calls.NewVoicemail
import com.loonext.android.features.calls.VoicemailFirstWords
import com.loonext.android.features.calls.callOutcomeLabel
import com.loonext.android.features.calls.foldCalls
import com.loonext.android.features.calls.isNewVoicemail
import com.loonext.android.features.calls.playsInRow
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.features.calls.directionIcon
import com.loonext.android.features.calls.callsToReturn
import com.loonext.android.features.calls.isActionableMiss
import com.loonext.android.features.calls.missedInk
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.valueOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * The customer's calls, newest first, behind one line of their page, in the calls list's rules:
 * a new voicemail plays where it stands. Nothing at all when there are none.
 */
@Composable
internal fun ContactCallsFold(
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    contactId: String,
    /** Nobody calls a blocked number back, so nothing of theirs is marked. */
    blocked: Boolean,
    onOpenCall: ((sessionId: String) -> Unit)?,
) {
    val repo = remember(graph) { CallsRepository(graph.api) }
    var refreshKey by remember(contactId) { mutableIntStateOf(0) }
    var loadingMore by remember(contactId) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    // Reading the first page again keeps the older pages somebody has already loaded.
    val cacheKey = CacheKeys.contactCalls(companyId, contactId)
    val state = rememberCacheFirst(graph.storeCache, cacheKey, refreshKey) {
        mergeContactCallsFirstPage(
            graph.storeCache.flowOf<ContactCallsLog>(cacheKey).value,
            mutations.calls(companyId, contactId),
        )
    }
    LaunchedEffect(contactId) {
        graph.realtime.events.collect { if (it.event == "call.updated") refreshKey++ }
    }
    LaunchedEffect(contactId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    ResyncOnResume(contactId) { refreshKey++ }

    fun loadMore(log: ContactCallsLog) {
        loadingMore = true
        scope.launch {
            try {
                val page = mutations.calls(companyId, contactId, cursor = log.nextCursor)
                // The first page may have been read again since the press.
                val base = graph.storeCache.flowOf<ContactCallsLog>(cacheKey).value ?: log
                graph.storeCache.put(cacheKey, appendContactCallsPage(base, page))
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                // What is loaded stays, and so does the button.
            } finally {
                loadingMore = false
            }
        }
    }

    val log = state.valueOrNull()
    if (state is LoadState.Loading || log?.calls?.isEmpty() == true) return
    ContactFold(t("contactsTasks.callsSection")) {
        if (state is LoadState.Failed) {
            LoadError(state.message, onRetry = { refreshKey++ }, Modifier.padding(horizontal = CONTACT_SIDE), variant = LoadErrorVariant.Inline)
        }
        if (log == null) return@ContactFold
        var showsAll by rememberSaveable { mutableStateOf(false) }
        val toReturn = remember(log.calls) { callsToReturn(log.calls) }
        val rows = remember(log.calls) { foldCalls(log.calls) }
        cappedRows(rows, showsAll).forEach { (call, times) ->
            key(call.id) {
                ContactCallRow(
                    call = call,
                    times = times,
                    repo = repo,
                    companyId = companyId,
                    onOpen = onOpenCall?.let { go -> { go(call.call_session_id) } },
                    waits = call.id in toReturn,
                    blocked = blocked,
                )
            }
        }
        if (!showsAll && rows.size > CONTACT_LIST_CAP) {
            ShowAllButton(rows.size) { showsAll = true }
        } else if (log.nextCursor != null) {
            SecondaryButton(
                onClick = { loadMore(log) },
                Modifier.padding(horizontal = CONTACT_SIDE),
                enabled = !loadingMore,
                compact = true,
            ) { Text(t(if (loadingMore) "contactsTasks.loading" else "contactsTasks.showMore")) }
        }
    }
}

/** How a call went and when. Pressing it opens the call's page. */
@Composable
private fun ContactCallRow(
    call: Call,
    times: Int,
    repo: CallsRepository,
    companyId: String,
    onOpen: (() -> Unit)?,
    /** False when they have a newer call to return, so only that one is red. */
    waits: Boolean,
    blocked: Boolean,
) {
    val miss = waits && isActionableMiss(call) && !blocked
    val fresh = isNewVoicemail(call) && !blocked
    val plays = playsInRow(call, fresh) && !blocked
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (onOpen == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onOpen))
            .heightIn(min = 48.dp)
            .padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(CONTACT_ICON_COLUMN), contentAlignment = Alignment.Center) {
                Icon(
                    directionIcon(call),
                    contentDescription = null,
                    tint = if (miss) missedInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Large),
                )
            }
            Column {
                Text(
                    if (fresh) {
                        t("shell.callHistoryNewVoicemail")
                    } else {
                        callOutcomeLabel(call, LocalAppLocale.current, withReason = !blocked, times = times)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = if (fresh) FontWeight.SemiBold else null,
                    color = if (miss) missedInk() else MaterialTheme.colorScheme.onSurface,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Timestamp(
                        call.started_at,
                        style = TimestampFormat.Style.LONG,
                        textStyle = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (fresh) AttentionDot(size = 8.dp)
                }
            }
        }
        // Below, so the icon stays beside the first two lines.
        if (!plays) VoicemailFirstWords(call, Modifier.padding(start = CONTACT_ICON_COLUMN))
    }
    if (plays) {
        NewVoicemail(
            call,
            repo,
            companyId,
            onRowTap = onOpen,
            Modifier.padding(start = CONTACT_SIDE + CONTACT_ICON_COLUMN, end = CONTACT_SIDE, bottom = 12.dp),
        )
    }
}
