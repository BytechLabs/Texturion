package com.loonext.android.features.calls

import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SkeletonList
import android.media.AudioAttributes
import android.media.MediaPlayer
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import com.loonext.android.ui.common.CallActionId
import com.loonext.android.ui.common.CallActionsInput
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.callActions
import com.loonext.android.ui.common.rememberExactTime
import com.loonext.android.ui.common.visible
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Message
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Dialpad
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.PhoneCallback
import androidx.compose.material.icons.outlined.PhoneForwarded
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.data.StoreCache
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.VOICEMAIL_INTAKE_SOURCE_KEY
import com.loonext.android.core.model.VoicemailIntake
import com.loonext.android.core.model.lines
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.contacts.CreateContactSheet
import com.loonext.android.features.contacts.device.ContentResolverDeviceContacts
import com.loonext.android.features.contacts.device.DialerCandidate
import com.loonext.android.features.contacts.device.MatchSource
import com.loonext.android.features.contacts.device.rankDialerCandidates
import com.loonext.android.features.contacts.device.deviceDialerCandidates
import com.loonext.android.features.settings.TrashSource
import com.loonext.android.features.settings.TrashSourceDialog
import com.loonext.android.BuildConfig
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.newTaskFromCall
import com.loonext.android.telephony.CallPhase
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.telephony.SoftphoneStatus
import com.loonext.android.ui.common.AiOrb
import com.loonext.android.ui.common.AiOrbState
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.VoicemailTranscript
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.SwipeAction
import com.loonext.android.ui.common.SwipeActionRow
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.loonext.android.ui.common.asToggleButton

/**
 * #228: a catalogue KEY rather than the word. The choice is
 * `rememberSaveable`d by name and the filterKey rides the cache, so a
 * translated word stored here would be resolved once and outlive the reader.
 */
private enum class CallsFilter(
    val labelKey: String,
    val outcome: String?,
    val filterKey: String,
) {
    All("contactsTasks.filterAll", null, "default"),
    Missed("contactsTasks.filterMissed", CallOutcome.MISSED, "missed"),
    Voicemail("contactsTasks.filterVoicemail", CallOutcome.VOICEMAIL, "voicemail"),
}

/**
 * The cached call-log aggregate (#176): the ACCUMULATED pages plus the cursor
 * to fetch more, so returning to the screen (or to a previously-used filter)
 * restores everything the user had loaded. Internal so the shell warmer can
 * replay the default fetch.
 */
internal data class CallsLog(
    val calls: List<Call>,
    val nextCursor: String?,
)

/**
 * First-page fetch that MERGES with already-cached deeper pages: the fresh
 * first page wins, then the older accumulated tail is kept (deduped by id),
 * so a silent revalidate never collapses what the user scrolled to.
 */
internal suspend fun fetchCallsLog(
    cache: StoreCache,
    repo: CallsRepository,
    companyId: String,
    outcome: String?,
    cacheKey: String,
    reason: String? = null,
    phoneLineId: String? = null,
): CallsLog {
    val page = repo.calls(companyId, outcome = outcome, reason = reason, phoneLineId = phoneLineId)
    val cached = cache.flowOf<CallsLog>(cacheKey).value
    if (cached == null || cached.calls.size <= page.data.size) {
        return CallsLog(page.data, page.next_cursor)
    }
    val fresh = page.data.map { it.id }.toSet()
    return CallsLog(
        page.data + cached.calls.filter { it.id !in fresh },
        cached.nextCursor,
    )
}

/**
 * /calls — softphone status line, the #210 Ongoing card (who holds which
 * line right now, pinned above the rail), All|Missed|Voicemail log
 * (cursor-paged, grouped by day), outcome rows, voicemail playback, realtime
 * call.updated refresh, and the dialer (spec 25). Registering the softphone
 * here (and in [CallsOverlay]) is what makes this member ring-eligible.
 */
@Composable
fun CallsScreen(
    graph: AppGraph,
    companyId: String,
    me: Me,
    modifier: Modifier = Modifier,
    openConversation: (String) -> Unit = {},
    /** #459: text the number on the keypad instead of calling it. */
    onComposeTo: (phone: String) -> Unit = {},
    /** #459: open a contact the dialer matched. */
    onOpenContact: (contactId: String) -> Unit = {},
    /** #459: leave the keypad for the contacts list. */
    onOpenContacts: () -> Unit = {},
    /** #734: a row's Details action, by the call's carrier session id. */
    onOpenCall: (sessionId: String) -> Unit = {},
    onOpenAiSettings: () -> Unit = {},
    phoneLineId: String? = null,
) {
    val context = LocalContext.current
    val manager = remember(graph) { SoftphoneManager.get(context, graph.api) }
    val repo = remember(graph) { CallsRepository(graph.api) }
    val softphone by manager.state.collectAsStateWithLifecycle()

    LaunchedEffect(companyId, me.display_name) {
        manager.start(companyId, me.display_name)
    }

    val haptics = rememberHaptics()
    // #228: the day headings are built outside composition, from this.
    val logLocale = LocalAppLocale.current
    var filter by rememberSaveable { mutableStateOf(CallsFilter.All) }
    // #725: a setting's "See them" narrows the log to one reason; the chip clears it.
    var reason by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        graph.pendingCallReason.collect { requested ->
            if (requested != null) {
                reason = requested.takeIf(::isCallReasonFilter)
                filter = CallsFilter.All
                graph.pendingCallReason.value = null
            }
        }
    }
    var loadingMore by remember { mutableStateOf(false) }
    var refreshKey by remember { mutableStateOf(0) }
    var offerVoicemailIntake by remember(companyId) { mutableStateOf(false) }
    val isOwner = me.memberships.any { it.company_id == companyId && it.role == "owner" }
    LaunchedEffect(companyId, isOwner, refreshKey) {
        offerVoicemailIntake = isOwner &&
            runCatching { graph.aiRepo.getAiSettings(companyId).voicemail_intake }.getOrNull() == false
    }
    var refreshing by remember { mutableStateOf(false) }
    var dialerOpen by rememberSaveable { mutableStateOf(false) }
    var dialerPrefill by rememberSaveable { mutableStateOf("") }
    var addContactPrefill by rememberSaveable { mutableStateOf<String?>(null) }
    // #734: the call whose "Make a task" sheet is open (from the row's menu).
    var taskCall by remember { mutableStateOf<Call?>(null) }
    val contactsRepo = remember(graph) { com.loonext.android.core.data.ContactsRepository(graph.api) }
    val scope = rememberCoroutineScope()

    // #183 parts 1-2: the device address book, read behind an interface so the
    // correlation is testable. Loaded ONCE into an in-memory candidate snapshot
    // when contacts access is granted; the dialer correlates against it on every
    // keystroke with no repeat ContentResolver reads. Absent permission → empty,
    // and the dialer degrades to app-only correlation.
    val deviceContacts = remember(context) { ContentResolverDeviceContacts(context) }
    var contactsGranted by remember { mutableStateOf(deviceContacts.hasPermission()) }
    var deviceCandidates by remember { mutableStateOf<List<DialerCandidate>>(emptyList()) }
    LaunchedEffect(contactsGranted) {
        if (contactsGranted) {
            deviceCandidates = deviceDialerCandidates(
                runCatching { deviceContacts.loadContacts() }.getOrDefault(emptyList()),
            )
            // #183 part 3: (re)establish the Connected-Apps account + rows
            // whenever contacts access is live — covers a re-sign-in where the
            // permission persisted but the account was torn down at sign-out.
            // Idempotent: ensure() no-ops when the account already exists.
            graph.enableContactsIntegration()
        }
    }
    // #183 part 3: a "Call with Loonext" tap in the system Contacts app routes
    // here via the pendingDial bus — open the dialer prefilled with that number.
    LaunchedEffect(Unit) {
        graph.pendingDial.collect { number ->
            if (number != null) {
                dialerPrefill = number
                dialerOpen = true
                graph.pendingDial.value = null
            }
        }
    }

    // #176 cache-first: each filter is its own key, so a revisit (or a return
    // to a previously-used filter) paints instantly from StoreCache while the
    // first page revalidates silently; only a never-fetched filter may show
    // the loading state.
    fun logKey(filter: CallsFilter, reason: String? = null): String = CacheKeys.calls(
        companyId,
        filter.filterKey + reason?.let { ":$it" }.orEmpty() + phoneLineId?.let { "/line/$it" }.orEmpty(),
    )
    val cacheKey = logKey(filter, reason)
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = cacheKey,
        refreshKey = refreshKey,
    ) {
        try {
            fetchCallsLog(graph.storeCache, repo, companyId, filter.outcome, cacheKey, reason, phoneLineId)
        } finally {
            refreshing = false
        }
    }
    // Realtime: the calls table's DB trigger broadcasts call.updated (ID-only)
    // on every session change — refetch the first page; ditto on re-join.
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            if (event.event == "call.updated") refreshKey++
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    // #215: heal a call.updated frame missed while backgrounded/blurred by
    // revalidating on return to the foreground.
    ResyncOnResume(companyId) { refreshKey++ }

    // #210: ongoing (outcome-null) rows always derive from the All-filter
    // payload — an outcome= filter can never return them — so the pinned card
    // stays truthful whatever filter pill is active.
    val defaultCallsKey = logKey(CallsFilter.All)
    val defaultLog by remember(defaultCallsKey) {
        graph.storeCache.flowOf<CallsLog>(defaultCallsKey)
    }.collectAsStateWithLifecycle()
    val ongoing = remember(defaultLog) { ongoingCalls(defaultLog?.calls ?: emptyList()) }

    // While a narrower filter is active, realtime/reconnect/pull bumps of
    // refreshKey only revalidate that filter's key above — replay the All
    // fetch too so the card clears the moment a call resolves.
    LaunchedEffect(companyId, refreshKey, filter, phoneLineId) {
        if (filter != CallsFilter.All) {
            runCatching {
                graph.storeCache.put(
                    defaultCallsKey,
                    fetchCallsLog(graph.storeCache, repo, companyId, null, defaultCallsKey, phoneLineId = phoneLineId),
                )
            }
        }
    }

    // Roster for "who answered" (#210): the same member list the inbox tab
    // already caches under inboxMembers — filled here from the existing
    // GET /v1/members read only if an ongoing call needs a name first.
    val membersFlow = remember(companyId) {
        graph.storeCache.flowOf<List<Member>>(CacheKeys.inboxMembers(companyId))
    }
    val members by membersFlow.collectAsStateWithLifecycle()
    LaunchedEffect(companyId, ongoing.isNotEmpty()) {
        if (ongoing.isNotEmpty() && membersFlow.value == null) {
            runCatching { membersFlow.value = repo.members(companyId).data }
        }
    }

    // #196: the missed-call text-back hint at the foot of the log must reflect
    // the REAL setting, never claim it fires when it is off. Prefer the live
    // settings-cache value (Settings writes it on every toggle, same process)
    // and fall back to the hydrated me.company; both are cache reads, no fetch.
    // Unknown (neither present yet) hides the hint - the honest default.
    val settingsCompany by remember(companyId) {
        graph.storeCache.flowOf<CompanyView>(CacheKeys.settingsHome(companyId))
    }.collectAsStateWithLifecycle()
    val textBackOn = (settingsCompany ?: me.company)?.mctb_enabled == true

    val canDelete = canDeleteRecords(
        me.memberships.firstOrNull { it.company_id == companyId }?.role,
    )
    val snackbar = remember { SnackbarHostState() }
    var deletingCall by remember(companyId) { mutableStateOf<Call?>(null) }
    fun editLogs(edit: (List<Call>) -> List<Call>) {
        CallsFilter.entries.forEach { f ->
            val key = logKey(f)
            val cached = graph.storeCache.flowOf<CallsLog>(key).value ?: return@forEach
            graph.storeCache.put(key, cached.copy(calls = edit(cached.calls)))
        }
    }
    fun say(
        text: String,
        undoLabel: String? = null,
        trashLabel: String? = null,
        undo: (() -> Unit)? = null,
    ) {
        scope.launch {
            if (undoLabel != null) {
                snackbar.showUndo(text, undoLabel, trashLabel) { undo?.invoke() }
            } else {
                snackbar.showSnackbar(text)
            }
        }
    }
    fun restore(call: Call, voicemail: Boolean) {
        scope.launch {
            try {
                if (voicemail) {
                    repo.deletion.restoreVoicemail(companyId, call.id)
                    editLogs { logs -> logs.map { if (it.id == call.id) call else it } }
                } else {
                    repo.deletion.restoreCall(companyId, call.id)
                    editLogs { logs -> reinsertCall(logs, call) }
                }
                refreshKey++
            } catch (cause: Exception) {
                say(AppStrings.translate(logLocale, "contactsTasks.deleteRestoreFailed", emptyMap()))
            }
        }
    }
    fun delete(call: Call, voicemail: Boolean, includeTasks: Boolean = false) {
        scope.launch {
            try {
                if (voicemail) {
                    repo.deletion.deleteVoicemail(companyId, call.id)
                    editLogs { logs -> withoutVoicemail(logs, call.id) }
                } else {
                    repo.deletion.deleteCall(companyId, call.id, includeTasks)
                    editLogs { logs -> withoutCall(logs, call.id) }
                }
                refreshKey++
                say(
                    AppStrings.translate(
                        logLocale,
                        if (voicemail) "contactsTasks.voicemailDeleted" else "contactsTasks.callDeleted",
                        emptyMap(),
                    ),
                    undoLabel = AppStrings.translate(logLocale, "contactsTasks.deleteUndo", emptyMap()),
                    trashLabel = AppStrings.translate(logLocale, "trash.viewTrash", emptyMap()),
                ) { restore(call, voicemail) }
            } catch (cause: Exception) {
                say(cause.userMessage(logLocale))
            }
        }
    }

    // #734: Message opens the conversation, or starts a new text to the number.
    fun messageCall(call: Call) {
        val conversationId = call.conversation_id
        val number = call.caller_e164?.takeIf { it.isNotBlank() }
        when {
            conversationId != null -> openConversation(conversationId)
            number != null -> onComposeTo(number)
        }
    }
    // Call back goes through the dialer prefilled with the number.
    fun callBack(call: Call) {
        call.caller_e164?.takeIf { it.isNotBlank() }?.let { number ->
            dialerPrefill = number.filter { it.isDigit() }
            dialerOpen = true
        }
    }

    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            run {
                // The tab's single title row (#203: Calls is ONE surface, the
                // pager tab - no pushed route variant exists anymore).
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                    verticalAlignment = Alignment.Bottom,
                ) {
                    ScreenTitle(t("contactsTasks.callsSection"))
                    Spacer(Modifier.width(9.dp))
                    SoftphoneStatusLine(
                        status = softphone.status,
                        // #195 F7: a ring is on screen but the socket is down —
                        // the line must say so instead of pretending all is well.
                        ringPresented = softphone.calls.any {
                            it.phase == CallPhase.RINGING && !it.silenced
                        },
                        onRetry = manager::retryNow,
                        modifier = Modifier.padding(bottom = 7.dp),
                    )
                }
            }

            // #210: who is holding which line RIGHT NOW — pinned above the
            // filter rail whenever the company has in-flight call rows;
            // absent entirely when it has none.
            if (ongoing.isNotEmpty()) {
                OngoingCallsCard(
                    calls = ongoing,
                    members = members ?: emptyList(),
                    numbers = me.company?.numbers ?: emptyList(),
                    openConversation = openConversation,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 18.dp, end = 18.dp, top = 12.dp),
                )
            }

            SegmentedControl(
                segments = CallsFilter.entries.map { Segment(it, t(it.labelKey)) },
                selected = filter,
                onSelect = { filter = it },
                fill = true,
                modifier = Modifier.padding(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 4.dp),
            )
            reason?.let { active ->
                ReasonChip(
                    label = callReasonLabel(active, logLocale),
                    onRemove = {
                        haptics.tap()
                        reason = null
                    },
                    modifier = Modifier.padding(start = 18.dp, end = 18.dp, bottom = 4.dp),
                )
            }
            RefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    refreshing = true
                    refreshKey++
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
            ) {
            when (val current = state) {
                is LoadState.Loading -> CallLogSkeleton()
                is LoadState.Failed -> LoadError(current.message, onRetry = { refreshKey++ })
                is LoadState.Ready -> {
                    // #210: in-flight rows live in the pinned Ongoing card,
                    // not the log; each drops back in here the moment its
                    // outcome is stamped.
                    val resolved =
                        remember(current.value.calls) { resolvedCalls(current.value.calls) }
                    if (resolved.isEmpty()) {
                        Box(
                            Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState()),
                            contentAlignment = Alignment.Center,
                        ) {
                            // With an ongoing call pinned above, "No calls
                            // yet" would contradict the screen — stay quiet.
                            if (ongoing.isEmpty()) {
                                EmptyState(
                                    title = when (filter) {
                                        CallsFilter.Missed ->
                                            t("contactsTasks.noMissedCalls")

                                        CallsFilter.Voicemail ->
                                            t("contactsTasks.noVoicemails")

                                        CallsFilter.All ->
                                            t("contactsTasks.noCallsYetLog")
                                    },
                                    icon = Icons.Outlined.Call,
                                )
                            }
                        }
                    } else {
                        val groups =
                            remember(resolved, logLocale) { groupByDay(resolved, logLocale) }
                        LazyColumn(
                            Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(
                                start = 18.dp,
                                end = 18.dp,
                                top = 6.dp,
                                bottom = 24.dp,
                            ),
                        ) {
                            groups.forEach { (label, calls) ->
                                item(key = "hdr-$label") {
                                    SectionHeader(
                                        label,
                                        Modifier
                                            .animateItem()
                                            .padding(top = 10.dp),
                                        count = calls.size,
                                    )
                                }
                                item(key = "card-$label") {
                                    PaperCard(
                                        Modifier
                                            .fillMaxWidth()
                                            .animateItem(),
                                    ) {
                                        calls.forEachIndexed { index, call ->
                                            key(call.id) {
                                                CallRow(
                                                    call = call,
                                                    repo = repo,
                                                    companyId = companyId,
                                                    onOpenAiSettings = onOpenAiSettings.takeIf { offerVoicemailIntake },
                                                    // #734: one primary action inline; a tap on the row
                                                    // opens the call's details, never the conversation.
                                                    onOpen = { onOpenCall(call.call_session_id) },
                                                    onRowAction = { rowAction ->
                                                        when (rowAction) {
                                                            CallRowAction.MESSAGE -> messageCall(call)
                                                            CallRowAction.CALL_BACK -> callBack(call)
                                                        }
                                                    },
                                                    // #712: the call's one action list. The row's more button
                                                    // and its long-press both draw it.
                                                    actions = callActions(
                                                        CallActionsInput(
                                                            hasConversation = call.conversation_id != null,
                                                            hasContact = call.contact_id != null,
                                                            callerE164 = call.caller_e164,
                                                            hasVoicemail = call.outcome == CallOutcome.VOICEMAIL &&
                                                                (call.voicemail_seconds ?: 0) > 0,
                                                            canDelete = canDelete,
                                                            canMakeTask = call.outcome == CallOutcome.ANSWERED &&
                                                                call.conversation_id != null,
                                                            canOpenDetails = true,
                                                            allowedActions = call.allowed_actions,
                                                        ),
                                                    ),
                                                    onAction = { actionId ->
                                                        when (actionId) {
                                                            CallActionId.CONTACT ->
                                                                call.contact_id?.let(onOpenContact)
                                                            CallActionId.ADD_CONTACT ->
                                                                addContactPrefill = call.caller_e164
                                                            CallActionId.TASK -> taskCall = call
                                                            CallActionId.DETAILS -> onOpenCall(call.call_session_id)
                                                            CallActionId.CALL_BACK -> callBack(call)
                                                            CallActionId.TEXT -> messageCall(call)
                                                            CallActionId.DELETE_VOICEMAIL -> delete(call, voicemail = true)
                                                            CallActionId.DELETE_CALL -> deletingCall = call
                                                        }
                                                    },
                                                )
                                                if (index < calls.lastIndex) RowDivider()
                                            }
                                        }
                                    }
                                }
                            }
                            if (current.value.nextCursor != null) {
                                item(key = "load-more") {
                                    Box(
                                        Modifier
                                            .animateItem()
                                            .fillMaxWidth()
                                            .padding(vertical = 8.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        if (loadingMore) {
                                            LoadingIndicator()
                                        } else {
                                            SecondaryButton(compact = true, onClick = {
                                                val cursor = current.value.nextCursor
                                                    ?: return@SecondaryButton
                                                loadingMore = true
                                                val key = cacheKey
                                                val outcome = filter.outcome
                                                val onlyReason = reason
                                                scope.launch {
                                                    try {
                                                        val page = repo.calls(
                                                            companyId,
                                                            outcome = outcome,
                                                            cursor = cursor,
                                                            reason = onlyReason,
                                                            phoneLineId = phoneLineId,
                                                        )
                                                        // Append onto whatever the cache
                                                        // holds NOW (a silent revalidate
                                                        // may have landed since the tap).
                                                        val base = graph.storeCache
                                                            .flowOf<CallsLog>(key).value
                                                            ?: current.value
                                                        val seen =
                                                            base.calls.map { it.id }.toSet()
                                                        graph.storeCache.put(
                                                            key,
                                                            CallsLog(
                                                                base.calls + page.data.filter {
                                                                    it.id !in seen
                                                                },
                                                                page.next_cursor,
                                                            ),
                                                        )
                                                    } catch (_: Exception) {
                                                        // Keep what's loaded; button stays.
                                                    } finally {
                                                        loadingMore = false
                                                    }
                                                }
                                            }) { Text(t("contactsTasks.loadMore")) }
                                        }
                                    }
                                }
                            }
                            // #196: only shown when the missed-call text-back is
                            // actually enabled - the hint must never claim an
                            // automatic reply that a disabled setting will not send.
                            if (textBackOn) {
                                item(key = "auto-text-hint") {
                                    Box(
                                        Modifier
                                            .animateItem()
                                            .fillMaxWidth()
                                            .padding(top = 14.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Surface(
                                            shape = CircleShape,
                                            color = MaterialTheme.colorScheme.surfaceContainerHigh,
                                        ) {
                                            Text(
                                                t("contactsTasks.missedCallAutoText"),
                                                fontSize = 11.sp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.padding(
                                                    horizontal = 14.dp,
                                                    vertical = 7.dp,
                                                ),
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

        // #732: Dial is the tab's one main action, the shared button.
        MainActionButton(
            icon = Icons.Outlined.Dialpad,
            contentDescription = t("contactsTasks.dialANumber"),
            onClick = {
                dialerPrefill = ""
                dialerOpen = true
            },
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 18.dp, bottom = 10.dp),
        )
        // #691: the Undo for a delete rides here, clear of the dial button.
        AppSnackbarHost(
            snackbar,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 72.dp),
        )
    }

    deletingCall?.let { call ->
        TrashSourceDialog(
            repository = repo.deletion,
            companyId = companyId,
            id = call.id,
            source = TrashSource.CALL,
            onDismiss = { deletingCall = null },
            onConfirm = { includeTasks ->
                deletingCall = null
                delete(call, voicemail = false, includeTasks = includeTasks)
            },
        )
    }
    if (dialerOpen) {
        DialerSheet(
            manager = manager,
            numbers = (me.company?.numbers ?: emptyList()).filter {
                it.status == NumberStatus.ACTIVE && it.number_e164 != null
            },
            onDismiss = { dialerOpen = false },
            initialDigits = dialerPrefill,
            lookupMatches = { typed ->
                // #183 part 2 + #459: correlate typed digits with the crew's
                // saved contacts AND the device address book, in ONE pure
                // matcher. App candidates go first so they win ties; device
                // candidates supplement from the in-memory snapshot.
                //
                // `t9 = true` is what makes the keypad a NAME search: the
                // server matches contact names by their keypad letters, and the
                // matcher below does the same for the device book, which never
                // leaves the phone.
                val app = runCatching {
                    contactsRepo.contacts(companyId, q = typed, limit = 10, t9 = true)
                        .data.map { c ->
                            DialerCandidate(
                                name = c.name,
                                number = c.phone_e164,
                                source = MatchSource.APP,
                                contactId = c.id,
                            )
                        }
                }.getOrDefault(emptyList())
                rankDialerCandidates(typed, app + deviceCandidates)
            },
            onMessage = onComposeTo,
            onOpenContact = onOpenContact,
            onOpenContacts = onOpenContacts,
            deviceContactsGranted = contactsGranted,
            // Flipping this triggers the LaunchedEffect above, which loads
            // device candidates AND stands up the Connected-Apps rows (part 3).
            onDeviceContactsGranted = { contactsGranted = true },
            onAddContact = { e164 ->
                dialerOpen = false
                addContactPrefill = e164
            },
        )
    }

    taskCall?.let { picked ->
        picked.conversation_id?.let { conversationId ->
            NewTaskSheet(
                graph = graph,
                companyId = companyId,
                start = remember(picked) {
                    newTaskFromCall(
                        callerName = callerDisplayName(picked, logLocale),
                        conversationId = conversationId,
                        callId = picked.id,
                        sessionId = null,
                        voicemail = null,
                        locale = logLocale,
                    )
                },
                onDismiss = { taskCall = null },
            )
        }
    }
    addContactPrefill?.let { prefill ->
        CreateContactSheet(
            mutations = remember(graph) { ContactMutations(graph.api, BuildConfig.API_URL) },
            companyId = companyId,
            onCreated = { addContactPrefill = null },
            onDismiss = { addContactPrefill = null },
            prefillPhone = prefill,
        )
    }
}

/** "Ready to ring" beside the title — one calm line, tap retries when down. */
@Composable
private fun SoftphoneStatusLine(
    status: SoftphoneStatus,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    ringPresented: Boolean = false,
) {
    val haptics = rememberHaptics()
    val coral = if (isSystemInDarkTheme()) BrandColor.DarkCoral else BrandColor.Coral
    val (label, dot, text) = when {
        // #195 F7: a ring is presented but the socket is NOT ready — honest
        // over reassuring (an answer right now may stall or fail).
        ringPresented && status != SoftphoneStatus.READY -> Triple(
            t("contactsTasks.reconnectingLine"),
            MaterialTheme.colorScheme.outline,
            MaterialTheme.colorScheme.onSurfaceVariant,
        )

        status == SoftphoneStatus.READY -> Triple(
            t("contactsTasks.readyToRing"),
            BrandColor.LimeBright,
            MaterialTheme.colorScheme.secondary,
        )

        status == SoftphoneStatus.CONNECTING -> Triple(
            t("contactsTasks.connecting"),
            MaterialTheme.colorScheme.outline,
            MaterialTheme.colorScheme.onSurfaceVariant,
        )

        else -> Triple(
            t("contactsTasks.offlineRetry"),
            coral,
            MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    LineStatusRow(
        text = label,
        dot = dot,
        textColor = text,
        modifier = modifier.clickable(
            enabled = status == SoftphoneStatus.DISCONNECTED,
            onClick = {
                haptics.tap()
                onRetry()
            },
        ),
    )
}

/**
 * #210: the Ongoing card — the founder's "who is on my line?" answer. Rows
 * stack when several calls run at once (each business line can hold one);
 * the whole section is absent when nothing is in flight.
 */
@Composable
private fun OngoingCallsCard(
    calls: List<Call>,
    members: List<Member>,
    numbers: List<PhoneNumberSummary>,
    openConversation: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier) {
        SectionHeader(t("contactsTasks.ongoing"), count = calls.size.takeIf { it > 1 })
        PaperCard(Modifier.fillMaxWidth()) {
            calls.forEachIndexed { index, call ->
                key(call.id) {
                    OngoingCallRow(
                        call = call,
                        members = members,
                        numbers = numbers,
                        openConversation = openConversation,
                    )
                    if (index < calls.lastIndex) RowDivider()
                }
            }
        }
    }
}

/**
 * One live line: caller identity, the member holding it (or "Ringing…"
 * before anyone does), the business number when the company owns more than
 * one, and — for answered calls — the live talk timer. Tapping opens the
 * caller's conversation when one exists.
 */
@Composable
private fun OngoingCallRow(
    call: Call,
    members: List<Member>,
    numbers: List<PhoneNumberSummary>,
    openConversation: (String) -> Unit,
) {
    val haptics = rememberHaptics()
    val coral = if (isSystemInDarkTheme()) BrandColor.DarkCoral else BrandColor.Coral
    val name = callerDisplayName(call, LocalAppLocale.current)
    val phase = ongoingPhase(call)
    val status = ongoingStatusLabel(
        phase,
        memberDisplayName(call.answered_by_user_id, members),
        LocalAppLocale.current,
    )
    val numberLabel = ongoingNumberLabel(call.phone_number_id, numbers)
    val conversationId = call.conversation_id
    Row(
        Modifier
            .fillMaxWidth()
            .then(
                if (conversationId != null) {
                    Modifier.clickable {
                        haptics.tap()
                        openConversation(conversationId)
                    }
                } else {
                    Modifier
                },
            )
            .padding(start = 15.dp, end = 15.dp, top = 11.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        InitialsAvatar(knownCaller(call), size = 38.dp)
        Column(Modifier.weight(1f)) {
            Text(
                name,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(
                Modifier.padding(top = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                // #566: the number chip FIRST and at its own size, same as the
                // log row below — it is the one fixed thing on this line, and a
                // zero-weight sibling measured after an unbounded status Text
                // gets whatever is left, which for "With <display_name>" (capped
                // at 80 chars, routes/me.ts) is nothing.
                numberLabel?.let { label ->
                    Surface(
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.surfaceContainer,
                    ) {
                        Text(
                            label,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }
                // The card's one tinted element — the same coral the log
                // reserves for its live/urgent accents. #566: `maxLines = 1`
                // already stopped it wrapping, but with no weight it was measured
                // first and claimed the whole line; the weight is what makes it
                // the element that gives way.
                Text(
                    status,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = coral,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
            }
        }
        if (ongoingShowsTimer(phase)) {
            OngoingTicker(anchorIso = ongoingAnchorIso(call), color = coral)
        } else {
            AttentionDot()
        }
    }
}

/**
 * The one thing that moves every second — isolated so the tick recomposes
 * exactly this Text, never the card or the list behind it (#210).
 */
@Composable
private fun OngoingTicker(anchorIso: String, color: Color, modifier: Modifier = Modifier) {
    val anchorMs = remember(anchorIso) {
        runCatching { Instant.parse(anchorIso).toEpochMilli() }.getOrNull()
    } ?: return
    var elapsedMs by remember(anchorIso) {
        mutableStateOf((System.currentTimeMillis() - anchorMs).coerceAtLeast(0L))
    }
    LaunchedEffect(anchorMs) {
        while (true) {
            elapsedMs = (System.currentTimeMillis() - anchorMs).coerceAtLeast(0L)
            delay(1_000)
        }
    }
    Text(
        formatTimer(elapsedMs),
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        color = color,
        modifier = modifier,
    )
}


@Composable
internal fun CallRow(
    call: Call,
    repo: CallsRepository,
    companyId: String,
    /** #734: a tap on the row opens the call's details. */
    onOpen: () -> Unit,
    /** #734: the one inline action, chosen by the call, and what it does. */
    onRowAction: (CallRowAction) -> Unit,
    /** #712: this call's action list, and what to do with the id that was chosen. */
    actions: List<RecordAction>,
    onAction: (String) -> Unit,
    onOpenAiSettings: (() -> Unit)? = null,
) {
    val primary = callPrimaryAction(call)
    val onMessage = if (callCanMessage(call)) {
        { onRowAction(CallRowAction.MESSAGE) }
    } else {
        null
    }
    val onDialBack = if (callCanCallBack(call)) {
        { onRowAction(CallRowAction.CALL_BACK) }
    } else {
        null
    }
    val name = callerDisplayName(call, LocalAppLocale.current)
    val haptics = rememberHaptics()
    val coral = if (isSystemInDarkTheme()) BrandColor.DarkCoral else BrandColor.Coral
    var menuOpen by remember { mutableStateOf(false) }
    val hasMenu = actions.visible().isNotEmpty()
    Box {
    Column(
        Modifier
            .fillMaxWidth()
            .then(
                run {
                    Modifier.combinedClickable(
                        // #734: a tap opens the call's details.
                        onClick = onOpen,
                        // #712: long-press is the same menu as the more button. The
                        // time's own long-press yields to it, so the menu leads with it.
                        onLongClick = if (hasMenu) {
                            {
                                haptics.tick()
                                menuOpen = true
                            }
                        } else {
                            null
                        },
                        onLongClickLabel = if (hasMenu) t("recordMenu.moreActions") else null,
                    )
                },
            ),
    ) {
        // #185 swipe shortcuts, on the row surface only (the voicemail player
        // below stays outside so its scrubber keeps its own horizontal drags).
        // Right = call back through the same dialer-prefill path as the circle
        // (absent when there is no callable number; the dialer's existing
        // offline handling still applies). Left = text back, the same
        // conversation the row tap already opens. Both remain reachable by
        // tap, so the swipe is a shortcut, never the only door.
        SwipeActionRow(
            modifier = Modifier.fillMaxWidth(),
            startAction = onDialBack?.let { dial ->
                SwipeAction(
                    icon = Icons.Outlined.Call,
                    label = t("contactsTasks.callBack"),
                    tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    container = MaterialTheme.colorScheme.secondaryContainer,
                    onCommit = {
                        haptics.confirm()
                        dial()
                    },
                )
            },
            endAction = onMessage?.let { open ->
                SwipeAction(
                    icon = Icons.AutoMirrored.Outlined.Message,
                    label = t("contactsTasks.textBack"),
                    tint = MaterialTheme.colorScheme.onTertiaryContainer,
                    container = MaterialTheme.colorScheme.tertiaryContainer,
                    onCommit = {
                        haptics.tap()
                        open()
                    },
                )
            },
        ) {
            Row(
                Modifier.padding(start = 15.dp, end = 4.dp, top = 2.dp, bottom = 10.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                // Level with the name line, which the 44dp menu button makes tall.
                InitialsAvatar(knownCaller(call), size = 38.dp, modifier = Modifier.padding(top = 5.dp))
                Column(Modifier.weight(1f)) {
                    // Name left; the date and the menu trail on the same line, as on
                    // the web, so the outcome line below runs the full width.
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            name,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).copyPhoneNumberOnHold(
                                call.caller_e164.takeIf { call.contact_name.isNullOrBlank() && call.caller_name.isNullOrBlank() },
                                onOpen,
                            ),
                        )
                        Timestamp(
                            call.started_at,
                            pressable = !hasMenu,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            // #566: one line, never wrapped. `relativeTime` emits
                            // "now"/"5m"/"3h"/"3d" and, past a week, "Jul 16" or
                            // "Jul 16 2025", and none of those reads better broken in two.
                            // It sits on the name line, trailing, so the outcome line
                            // below keeps the full width.
                            maxLines = 1,
                            softWrap = false,
                        )
                        if (primary != null) {
                            // #734: the one inline action, a full 48dp target with
                            // its name (and whose it is) spoken.
                            Box(
                                Modifier
                                    .size(48.dp)
                                    .clip(CircleShape)
                                    .clickable {
                                        haptics.tap()
                                        onRowAction(primary)
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    callRowActionIcon(primary),
                                    contentDescription = t(
                                        callRowActionLabelKey(primary),
                                        "name" to name,
                                    ),
                                    tint = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.size(IconSize.Default),
                                )
                            }
                        }
                        if (hasMenu) {
                            Box(
                                Modifier
                                    .size(44.dp)
                                    .clip(CircleShape)
                                    .clickable {
                                        haptics.tap()
                                        menuOpen = true
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    Icons.Outlined.MoreHoriz,
                                    contentDescription = t(
                                        "contactsTasks.callMoreActions",
                                        "name" to name,
                                    ),
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(IconSize.Default),
                                )
                            }
                        }
                    }
                    Row(
                        Modifier.padding(top = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            directionIcon(call),
                            contentDescription = null,
                            tint = if (isActionableMiss(call)) {
                                coral
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            modifier = Modifier.size(IconSize.Small),
                        )
                        // #566: the screening pill comes BEFORE the outcome and
                        // never yields. It used to be the last child of a plain
                        // Row, so non-weighted measure order gave it whatever the
                        // unbounded `callOutcomeLabel` left over — often nothing —
                        // and "Spam likely" collapsed into a tall sliver beside a
                        // three-line label. It is also a judgement about the
                        // CALLER rather than about how the call went, so it reads
                        // first: it says whether the rest of the line is worth
                        // reading. Fixed content ("Spam likely"), so it is safe to
                        // let it take its intrinsic width.
                        screeningLabel(call.screening_result, call.caller_name)?.let { label ->
                            Surface(
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.surfaceContainer,
                            ) {
                                Text(
                                    label,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(
                                        horizontal = 8.dp,
                                        vertical = 2.dp,
                                    ),
                                )
                            }
                        }
                        Text(
                            callOutcomeLabel(call, LocalAppLocale.current),
                            fontSize = 11.5.sp,
                            // Coral for the actionable inbound miss — the row's one
                            // tinted element; everything else stays quiet.
                            fontWeight = if (isActionableMiss(call)) {
                                FontWeight.SemiBold
                            } else {
                                FontWeight.Normal
                            },
                            color = if (isActionableMiss(call)) {
                                coral
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            // #566: THE one element allowed to yield, and the only
                            // one that can be long — "Answered by <display_name> ·
                            // 4m 32s" reaches ~100 characters. Unbounded it wrapped to
                            // three lines and starved the pill above, so it is capped.
                            // #725: the cap is two lines, not one, because this line now
                            // carries WHY the call ended ("Nobody answered in time"),
                            // and a reason cut to "Nobody answe…" is no reason. The date
                            // moved up to the name line, so the line has the full width
                            // and two lines is rarely needed; the row stays compact.
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                    }
                }
            }
        }
        if (call.outcome == CallOutcome.VOICEMAIL && (call.voicemail_seconds ?: 0) > 0) {
            VoicemailPlayerRow(
                repo = repo,
                companyId = companyId,
                sessionId = call.call_session_id,
                seconds = call.voicemail_seconds ?: 0,
                transcriptShown = !call.voicemail_transcript.isNullOrBlank(),
            )
            // #367: the two lines that answer "do I need to call back", ABOVE
            // the transcript they were read out of. A shortcut printed after the
            // thing it shortens is not one.
            VoicemailIntakeSummary(call.voicemail_intake)
            if (onOpenAiSettings != null && call.voicemail_intake.lines().isEmpty()) {
                SecondaryButton(onClick = onOpenAiSettings, compact = true) { Text(t("settings.aiVoicemailIntake")) }
            }
            // What it says, for the times playing it is not an option: on a
            // roof, in a truck, next to a running compressor. The player stays
            // above it: the recording is the record, this is the shortcut.
            call.voicemail_transcript?.takeIf { it.isNotBlank() }?.let { transcript ->
                VoicemailTranscript(
                    transcript,
                    // Inside this row's own clickable Column — without forwarding,
                    // combinedClickable would eat the tap that opens the thread.
                    modifier = Modifier.padding(
                        start = 64.dp,
                        end = 15.dp,
                        bottom = 10.dp,
                    ),
                )
            }
        }
    }
    RecordMenu(
        expanded = menuOpen,
        onDismiss = { menuOpen = false },
        actions = actions,
        onSelect = { actionId, _ -> onAction(actionId) },
        exactTime = rememberExactTime(call.started_at),
    )
    }
}

private fun callRowActionIcon(action: CallRowAction): ImageVector = when (action) {
    CallRowAction.MESSAGE -> Icons.AutoMirrored.Outlined.Message
    CallRowAction.CALL_BACK -> Icons.Outlined.Call
}

/** #725: the removable chip for the reason the log is narrowed to. */
@Composable
private fun ReasonChip(label: String, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.secondaryContainer,
        modifier = modifier,
    ) {
        Row(
            Modifier.padding(start = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                label,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
            )
            Box(
                Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .clickable(onClick = onRemove),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Outlined.Close,
                    contentDescription = t("inbox.removeFilterAria", "label" to label),
                    tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        }
    }
}

/**
 * #367 depth (1) — what the caller said, above the transcript it came from.
 *
 * Rows for present fields only, never a labelled blank: `lines()` enforces that
 * for all three clients, because a blank "Address" reads as "we looked and the
 * caller gave none", which is a claim we cannot make.
 *
 * The Lou mark plus "From the voicemail" is PORTAL-UX §3.1 — the card names the
 * signal that placed it. The mark says a machine did this, the label says where
 * it read it, and the transcript directly below is what makes both checkable.
 *
 * Indented to the same 64.dp text column the transcript uses, so the whole
 * voicemail block reads as one thing rather than three stacked ones.
 */
@Composable
internal fun VoicemailIntakeSummary(intake: VoicemailIntake?) {
    val lines = intake.lines(LocalAppLocale.current)
    if (lines.isEmpty()) return
    Column(
        modifier = Modifier.padding(start = 64.dp, end = 15.dp, bottom = 6.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
            modifier = Modifier.padding(bottom = 3.dp),
        ) {
            AiOrb(state = AiOrbState.Idle, size = 11.dp)
            Text(
                t(VOICEMAIL_INTAKE_SOURCE_KEY),
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        lines.forEach { line ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // Fixed label column so the values share one left edge: four
                // ragged ones is four things to read instead of one.
                Text(
                    line.label,
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.width(66.dp),
                )
                Text(
                    line.value,
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        }
    }
}

private fun directionIcon(call: Call): ImageVector = when {
    call.direction == "outbound" -> Icons.Outlined.PhoneForwarded
    call.outcome == CallOutcome.MISSED -> Icons.Outlined.PhoneMissed
    else -> Icons.Outlined.PhoneCallback
}

/** Newest-first log → ordered day buckets ("Today", "Yesterday", "Jul 8"). */
private fun groupByDay(
    calls: List<Call>,
    locale: String? = null,
): List<Pair<String, List<Call>>> {
    val today = LocalDate.now()
    val groups = LinkedHashMap<String, MutableList<Call>>()
    calls.forEach { call ->
        groups.getOrPut(dayLabel(call.started_at, today, locale)) { mutableListOf() }.add(call)
    }
    return groups.map { (label, list) -> label to list }
}

private fun dayLabel(iso: String, today: LocalDate, locale: String? = null): String {
    val date = runCatching {
        Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalDate()
    }.getOrNull() ?: return AppStrings.translate(locale, "contactsTasks.earlier")
    return when {
        date == today -> AppStrings.translate(locale, "contactsTasks.today")
        date == today.minusDays(1) ->
            AppStrings.translate(locale, "contactsTasks.yesterday")
        date.year == today.year -> date.format(DateTimeFormatter.ofPattern("MMM d"))
        else -> date.format(DateTimeFormatter.ofPattern("MMM d yyyy"))
    }
}

/**
 * Inline voicemail playback pill (spec 25): ink play disc, scrubber, tabular
 * length. Mints the 1h signed URL on demand (never cached), streams via
 * android.media.MediaPlayer with seek + live progress.
 */
@Composable
internal fun VoicemailPlayerRow(
    repo: CallsRepository,
    companyId: String,
    sessionId: String,
    seconds: Int,
    /** The row above already prints the words, so the player must not repeat them. */
    transcriptShown: Boolean,
    /**
     * The enclosing call row's tap action. Forwarded to the backfilled transcript
     * below, whose long-press-to-copy would otherwise consume it (#566).
     */
    onRowTap: (() -> Unit)? = null,
) {
    var backfilledTranscript by remember(sessionId) { mutableStateOf<String?>(null) }
    var player by remember(sessionId) { mutableStateOf<MediaPlayer?>(null) }
    var preparing by remember(sessionId) { mutableStateOf(false) }
    var playing by remember(sessionId) { mutableStateOf(false) }
    var positionMs by remember(sessionId) { mutableStateOf(0) }
    var durationMs by remember(sessionId) { mutableStateOf(seconds * 1000) }
    var error by remember(sessionId) { mutableStateOf<String?>(null) }
    var scrubbing by remember(sessionId) { mutableStateOf(false) }
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    // #228: the fetch below is a coroutine, and the failure it reports is read
    // on this row.
    val locale = LocalAppLocale.current
    // The MediaPlayer callbacks below are not composition.
    val playbackFailed = AppStrings.translate(
        LocalAppLocale.current,
        "contactsTasks.voicemailPlayFailed",
    )

    DisposableEffect(sessionId) {
        onDispose {
            runCatching { player?.release() }
            player = null
        }
    }
    LaunchedEffect(playing, scrubbing) {
        while (playing && !scrubbing) {
            positionMs = runCatching { player?.currentPosition ?: 0 }.getOrDefault(0)
            delay(200)
        }
    }

    fun beginPlayback() {
        error = null
        preparing = true
        scope.launch {
            val playback = try {
                repo.voicemail(companyId, sessionId)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
                preparing = false
                return@launch
            }
            if (!transcriptShown) {
                backfilledTranscript = playback.transcript?.takeIf { it.isNotBlank() }
            }
            runCatching { player?.release() }
            val next = MediaPlayer()
            player = next
            try {
                next.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                next.setDataSource(playback.url)
                next.setOnPreparedListener {
                    durationMs = if (it.duration > 0) it.duration else seconds * 1000
                    it.start()
                    preparing = false
                    playing = true
                }
                next.setOnCompletionListener {
                    playing = false
                    positionMs = durationMs
                }
                next.setOnErrorListener { _, _, _ ->
                    error = playbackFailed
                    playing = false
                    preparing = false
                    true
                }
                next.prepareAsync()
            } catch (_: Exception) {
                error = playbackFailed
                preparing = false
            }
        }
    }

    Column(Modifier.padding(start = 64.dp, end = 15.dp, bottom = 12.dp)) {
        Surface(
            shape = CircleShape,
            color = MaterialTheme.colorScheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                val playInteraction = remember(sessionId) { MutableInteractionSource() }
                Surface(
                    onClick = {
                        val current = player
                        when {
                            preparing -> Unit
                            playing -> {
                                haptics.tap()
                                runCatching { current?.pause() }
                                playing = false
                            }

                            current != null -> {
                                haptics.tap()
                                // Replaying a finished clip restarts from the top.
                                if (positionMs >= durationMs) {
                                    runCatching { current.seekTo(0) }
                                    positionMs = 0
                                }
                                runCatching { current.start() }
                                playing = true
                            }

                            else -> {
                                haptics.tap()
                                beginPlayback()
                            }
                        }
                    },
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    interactionSource = playInteraction,
                    modifier = Modifier
                        .size(28.dp)
                        .pressScale(playInteraction),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (preparing) {
                            LoadingIndicator(Modifier.size(14.dp))
                        } else {
                            AnimatedContent(
                                targetState = playing,
                                label = "vmPlayPause",
                            ) { isPlaying ->
                                Icon(
                                    if (isPlaying) {
                                        Icons.Outlined.Pause
                                    } else {
                                        Icons.Outlined.PlayArrow
                                    },
                                    contentDescription = if (isPlaying) {
                                        t("contactsTasks.pauseVoicemail")
                                    } else {
                                        t("contactsTasks.playVoicemail")
                                    },
                                    modifier = Modifier.size(IconSize.Small),
                                )
                            }
                        }
                    }
                }
                // The bar waves while audio is audible; paused/idle keeps the
                // scrubber so seek stays one gesture away (#194).
                Box(
                    Modifier
                        .weight(1f)
                        .height(44.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (playing && !scrubbing) {
                        LinearWavyProgressIndicator(
                            progress = {
                                (
                                    positionMs.toFloat() /
                                        durationMs.toFloat().coerceAtLeast(1f)
                                    ).coerceIn(0f, 1f)
                            },
                            color = MaterialTheme.colorScheme.primary,
                            trackColor =
                            MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        Slider(
                            value = positionMs.toFloat()
                                .coerceIn(0f, durationMs.toFloat().coerceAtLeast(1f)),
                            onValueChange = {
                                scrubbing = true
                                positionMs = it.toInt()
                            },
                            onValueChangeFinished = {
                                scrubbing = false
                                haptics.tick()
                                runCatching { player?.seekTo(positionMs) }
                            },
                            valueRange = 0f..durationMs.toFloat().coerceAtLeast(1f),
                            enabled = player != null,
                            colors = SliderDefaults.colors(
                                thumbColor = MaterialTheme.colorScheme.primary,
                                activeTrackColor = MaterialTheme.colorScheme.primary,
                                inactiveTrackColor =
                                MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                                disabledThumbColor = MaterialTheme.colorScheme.outline,
                                disabledActiveTrackColor = MaterialTheme.colorScheme.outline,
                                disabledInactiveTrackColor =
                                MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Text(
                    "${formatTimer(positionMs.toLong())} / ${formatVoicemailLength(seconds)}",
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        error?.let {
            Text(
                it,
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        backfilledTranscript?.let {
            VoicemailTranscript(
                it,
                onRowTap = onRowTap,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

/**
 * First-fetch stand-in in the log's own grammar (#194): two shimmering
 * day groups — header caption + carded avatar rows. Failed states and
 * cached repaints never see this.
 */
@Composable
private fun CallLogSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp),
    ) {
        SkeletonBlock(
            width = 72.dp,
            height = 10.dp,
            modifier = Modifier.padding(top = 16.dp, bottom = 7.dp, start = 6.dp),
        )
        PaperCard(Modifier.fillMaxWidth()) {
            SkeletonList(rows = 3)
        }
        SkeletonBlock(
            width = 72.dp,
            height = 10.dp,
            modifier = Modifier.padding(top = 18.dp, bottom = 7.dp, start = 6.dp),
        )
        PaperCard(Modifier.fillMaxWidth()) {
            SkeletonList(rows = 4)
        }
    }
}

