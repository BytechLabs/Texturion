package com.loonext.android.features.foryou

import androidx.compose.ui.platform.LocalDensity
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.inbox.messagePreview
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InitialsAvatar
import androidx.compose.material.icons.outlined.TaskAlt
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.RefreshBox
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import com.loonext.android.core.dashboard.QueueOrder
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.dashboard.DashboardPanels
import com.loonext.android.core.dashboard.LayoutEntry
import com.loonext.android.core.i18n.AppStrings
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.payments.paidWays
import androidx.compose.ui.semantics.Role
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import com.loonext.android.features.thread.ActionMenu
import com.loonext.android.features.thread.LineAction
import com.loonext.android.features.payments.MoneyOwed
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.thread.PAYMENT_UPDATED
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteStatus
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.ui.common.rememberCacheFirst
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.core.model.SatisfactionReport
import com.loonext.android.core.model.ReferralMoment
import com.loonext.android.core.model.ReferralsView
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.QueuedTask
import com.loonext.android.features.tasks.DoneCircle
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.calls.callOutcomeLabel
import com.loonext.android.features.calls.callerDisplayName
import com.loonext.android.features.calls.knownCaller
import com.loonext.android.features.calls.isActionableMiss
import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.features.shell.PhoneLineMenu
import com.loonext.android.features.shell.availableLines
import com.loonext.android.features.thread.ThreadScreen
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.DsChip
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import androidx.compose.runtime.rememberCoroutineScope
import com.loonext.android.core.model.SpamReviewItem
import com.loonext.android.core.model.forYouHeadlineWork
import com.loonext.android.core.model.spamReviewReason
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.time.ZonedDateTime
import com.loonext.android.ui.common.asButton
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics

/**
 * /for-you — the default landing: Unassigned (every member since #416),
 * Waiting on you,
 * My tasks, Unread, and Recent calls (D43: the mobile entry point into the
 * Calls surface). Realtime events refetch the queue; every row deep-links
 * into [ThreadScreen] in place (task rows open their conversation — task
 * detail itself is the Tasks tab's surface, #154).
 *
 * Paper & Olive pass (screens 19/29 + the screen-18 activation grammar):
 * identity avatar top-left, a 44dp paper-circle bell (coral dot when unread —
 * opens the notifications route above the shell), Bricolage "For you" heading with a
 * one-line summary, then each queue section as a radius-22 paper card of rows.
 *
 * [onOpenCalls] is the shell's navigation to the full Calls surface — the
 * "View all" affordance hides until the integrator wires it.
 * [onViewedConversationChanged] reports which thread this tab has open (null
 * when back on the queue) so the shell's inbound toast can suppress itself.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ForYouTab(
    graph: AppGraph,
    companyId: String,
    me: Me,
    modifier: Modifier = Modifier,
    onOpenCalls: (() -> Unit)? = null,
    onOpenThread: ((conversationId: String) -> Unit)? = null,
    /** #689: opens a task that has no conversation to open instead. */
    onOpenTask: ((taskId: String) -> Unit)? = null,
    onOpenNotifications: (() -> Unit)? = null,
    /**
     * #310/#503: the waiting-room card's doors.
     *
     * REQUIRED, and typed. Both were nullable-with-a-default and the settings
     * one was a bare String, which is how `Shell.kt` came to call this without
     * passing either: three buttons on the first surface a new workspace sees
     * invoked a null callback and did nothing at all. A default of null on a
     * navigation callback turns "nobody wired this" into a silent dead tap
     * instead of a compile error, so there is no default now.
     */
    onOpenContacts: () -> Unit,
    onOpenSettings: (SettingsSection) -> Unit,
    onOpenLeadSources: () -> Unit,
    /**
     * #508: the response-time card's "N leads nobody answered" row, into the
     * inbox filtered to exactly those. Required for the same reason as the two
     * above — this row shipped inert on both phones while web linked it.
     */
    onOpenUnanswered: () -> Unit,
    /** Opens another workspace, once an invite to it was accepted here. */
    onSwitchWorkspace: (companyId: String) -> Unit,
) {
    // Threads and notifications are ROUTES above the shell now (founder
    // mandate: nothing pushed shows the pill nav) — this tab is only ever the
    // For You list itself.
    // #176 cache-first: renders instantly from StoreCache on every visit after
    // the first in-process fetch; refreshKey bumps are always silent revalidation.
    var refreshKey by remember { mutableStateOf(0) }
    val lines = availableLines(me.company?.numbers.orEmpty())
    var lineId by rememberSaveable(companyId) { mutableStateOf<String?>(null) }
    val selectedLine = lines.firstOrNull { lines.size > 1 && it.id == lineId }
    val linePicker: (@Composable () -> Unit)? = if (lines.size > 1) {
        {
            PhoneLineMenu(
                numbers = lines,
                selected = selectedLine,
                allowAll = true,
                onSelect = { lineId = it },
                labelKey = "inbox.forYouQueuePhoneLine",
                allowCopy = false,
                allNumbersKey = "inbox.forYouAllNumbers",
            )
        }
    } else null
    // #342: the review strip's two answers are one-shot mutations; the strip
    // refetches itself afterwards rather than patching a cache by hand.
    val coroutines = rememberCoroutineScope()
    val queueKey = CacheKeys.forYou(companyId, selectedLine?.id)
    val state = key(queueKey) {
        rememberCacheFirst(graph.storeCache, queueKey, refreshKey) {
            graph.forYouRepo.forYou(companyId, selectedLine?.id)
        }
    }
    val scheduleDecisions = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.scheduleDecisions(companyId),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.scheduleDecisions(companyId).attention }

    val invites = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.MY_INVITES,
        refreshKey = refreshKey,
    ) { graph.settingsRepo.myInvites().data }

    // #239: the response-time report. Its own cache-first read rather than a
    // section of /v1/for-you, because it answers a different question (how are
    // we doing) from the queue (what needs doing) and it is windowed — folding
    // it in would make the whole queue refetch every time somebody switched
    // 7/30/90 days.
    var responseDays by remember { mutableStateOf(30) }
    val responseTime = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.responseTime(companyId, responseDays),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.responseTime(companyId, responseDays) }

    // #313: how customers rate the work. Shares the response-time window —
    // "how fast did we answer" and "did it land" are one question asked over
    // one period, and two independent window pickers on one screen is how a
    // crew ends up comparing a fortnight against a quarter without noticing.
    val satisfaction = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.satisfaction(companyId, responseDays),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.satisfaction(companyId, responseDays) }

    /*
     * #287 — money asked for and not yet answered.
     *
     * Filtered SERVER-side: "outstanding" folds in an expiry derived on read,
     * so a client filtering the full list would re-implement that rule — and
     * the list is capped, so it would start silently dropping quotes on a busy
     * workspace.
     */
    val outstandingQuotes = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.outstandingQuotes(companyId),
        refreshKey = refreshKey,
    ) { QuotesRepository(graph.api).outstanding(companyId) }

    // D230: who still owes money, with what to do about it.
    val moneyOwed = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.moneyOwed(companyId),
        refreshKey = refreshKey,
    ) { PaymentsRepository(graph.api).owed(companyId) }

    /** D223: the quote whose reminder is on its way out. */
    var remindingQuote by remember(companyId) { mutableStateOf<String?>(null) }

    // #354: quoted, won, still out. Its own cache-first read for the same
    // reason as the response time above, and fixed at 30 days — the pipeline
    // question is "how did this month's quotes do", not a window somebody
    // tunes.
    val pipeline = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.pipeline(companyId, 30),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.pipeline(companyId) }

    // #288: has this crew earned the referral ask? Only for somebody who could
    // collect the reward — the whole referrals router is behind billing.manage,
    // so asking on a tech's phone would be a 403 on every trip through the home
    // screen for a card they were never going to be shown.
    val canCollectReferral = MemberRole.has(
        me.memberships.firstOrNull { it.company_id == companyId }?.role,
        Capability.BILLING_MANAGE,
    )
    val referralMoment = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.referralMoment(companyId),
        refreshKey = refreshKey,
        enabled = canCollectReferral,
    ) { graph.forYouRepo.referralMoment(companyId) }
    // The link is a SECOND read, and only for a crew we are about to ask: reading
    // it mints a code.
    val referrals = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.referrals(companyId),
        refreshKey = refreshKey,
        enabled = (referralMoment as? LoadState.Ready)?.value?.ask == true,
    ) { graph.forYouRepo.referrals(companyId) }

    // #301: where this month's customers came from. Its own cache-first read
    // on the same 30-day window as the pipeline, and last of the four cards
    // because it answers a slower question — the three above it are about this
    // week's work, this one is about next month's spending.
    val leadSources = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.leadSources(companyId, 30),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.leadSources(companyId) }

    // #342: spam marks that do not look like spam. Empty on nearly every day,
    // and deliberately NOT a badge or a push — a signal you find, not one that
    // finds you.
    val spamReview = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.spamReview(companyId),
        refreshKey = refreshKey,
    ) { graph.forYouRepo.spamReview(companyId).data }

    // Recent calls (#165): the 3 newest sessions, refetched on the same
    // realtime ticks as the queue (call.updated is in the filter below).
    val callsRepo = remember(graph) { CallsRepository(graph.api) }
    val recentCalls = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.recentCalls(companyId),
        refreshKey = refreshKey,
    ) { callsRepo.calls(companyId, limit = 3).data }
    // Coral dot on the bell — refreshed on the same ticks (the feed derives
    // from message/task/call activity). A miss keeps the last known count.
    // #201: the refetch goes through the shared mark guards, so a tick that
    // lands during an in-flight mark POST can't write the pre-mark server
    // count back into the key every badge surface reads.
    val unreadState = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.unreadNotifications(companyId),
        refreshKey = refreshKey,
    ) {
        val readState = graph.notificationsReadState.forCompany(companyId)
        val fetched = graph.notificationsRepo.unreadCount(companyId).count
        // Cache read AFTER the fetch: a mark can start mid-request, and its
        // optimistic write is the value that must win.
        readState.reconcileFetched(
            cached = graph.storeCache
                .flowOf<Int>(CacheKeys.unreadNotifications(companyId)).value,
            fetched = fetched,
        )
    }
    val unreadNotifications = (unreadState as? LoadState.Ready)?.value ?: 0
    // Any conversation/task/call movement can change the queue — refetch quietly.
    LaunchedEffect(companyId, me.user_id) {
        graph.realtime.events.collect { event ->
            val ownRead = event.event == "read.conversation" &&
                (event.payload["user_id"] as? JsonPrimitive)?.contentOrNull == me.user_id
            if (event.event.startsWith("message.") ||
                event.event.startsWith("conversation.") ||
                event.event.startsWith("task.") ||
                event.event == PAYMENT_UPDATED ||
                event.event.startsWith("call.") || ownRead
            ) {
                refreshKey++
            }
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    // #215: heal a frame missed while backgrounded/blurred by revalidating on
    // return to the foreground.
    ResyncOnResume(companyId) { refreshKey++ }

    // #540: which panels this member has put away, from the membership already in
    // hand. Held locally as well as read from [me] because the toggle is
    // OPTIMISTIC — the sheet's switch has to move on the tap, not a round trip
    // later, and `me` is owned by the shell and will not refresh until the next
    // app load. Seeded per membership so a genuine refresh reseeds it.
    val membership = me.memberships.firstOrNull { it.company_id == companyId }
    val serverHidden = membership?.dashboard_hidden.orEmpty()
    var hidden by remember(companyId, serverHidden) { mutableStateOf(serverHidden) }
    // #736: the member's own arrangement, null for the default. Optimistic for
    // the same reason as the hidden set.
    val serverLayout = DashboardLayouts.normalise(membership?.dashboard_layout)
    var layout by remember(companyId, serverLayout) { mutableStateOf(serverLayout) }
    var editing by rememberSaveable { mutableStateOf(false) }
    var layoutFailed by remember { mutableStateOf(false) }
    var announcement by remember { mutableStateOf("") }

    // Pull-to-refresh rides the same silent refreshKey revalidation the
    // realtime ticks use (cache-first: rows never blank underneath); the
    // crest spins just long enough to acknowledge the gesture.
    var pullRefreshing by remember { mutableStateOf(false) }
    LaunchedEffect(pullRefreshing) {
        if (pullRefreshing) {
            delay(650)
            pullRefreshing = false
        }
    }
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val snackbar = remember { SnackbarHostState() }

    // #540: the whole set goes up, matching the route — the body describes the
    // screen they want rather than a delta against a state two devices may
    // disagree about. On failure the row goes back to exactly what it was, so a
    // dropped connection never leaves the phone showing a preference the server
    // has not got.
    fun saveHidden(next: List<String>) {
        val before = hidden
        val clean = DashboardPanels.normalise(next).map { it.id }
        if (clean == before) return
        hidden = clean
        coroutines.launch {
            runCatching { graph.meRepo.setDashboardHidden(companyId, clean) }
                .onFailure {
                    hidden = before
                    layoutFailed = true
                }
        }
    }

    // #736: every change saves at once. A failure puts the screen back exactly as
    // it was, so the phone never shows an arrangement the Worker has not got.
    fun saveLayout(next: DashboardLayout?, message: String) {
        val before = layout
        layout = next
        layoutFailed = false
        announcement = message
        coroutines.launch {
            runCatching { graph.meRepo.setDashboardLayout(companyId, next) }
                .onFailure {
                    layout = before
                    layoutFailed = true
                }
        }
    }

    val payments = remember(graph, companyId, locale) {
        PaymentChanger(
            repo = PaymentsRepository(graph.api),
            companyId = companyId,
            scope = coroutines,
            locale = locale,
            onNotice = { said -> coroutines.launch { snackbar.showSnackbar(said) } },
            onUndoable = { said, undo ->
                coroutines.launch {
                    snackbar.currentSnackbarData?.dismiss()
                    snackbar.showUndo(said, AppStrings.translate(locale, "thread.undo")) { undo() }
                }
            },
            onChanged = { refreshKey++ },
        )
    }

    fun setDone(task: ForYouTask, done: Boolean) {
        val before = graph.storeCache.flowOf<ForYou>(queueKey).value
        if (done) {
            haptics.confirm()
            before?.let { graph.storeCache.put(queueKey, it.withoutMyTask(task.task_id)) }
        }
        coroutines.launch {
            // Saved even when they leave this screen straight away.
            val failure = withContext(NonCancellable) {
                runCatching { graph.outbox.setTaskDone(companyId, task.task_id, task.message_id, done) }.exceptionOrNull()
            }
            if (failure != null) before?.let { graph.storeCache.put(queueKey, it) }
            refreshKey++
            snackbar.currentSnackbarData?.dismiss()
            if (failure != null) {
                snackbar.showSnackbar(failure.userMessage(locale))
            } else if (done) {
                val said = AppStrings.translate(locale, "contactsTasks.markedDone")
                snackbar.showUndo(said, AppStrings.translate(locale, "thread.undo")) { setDone(task, false) }
            }
        }
    }

    when (val current = state) {
        // First fetch only (#176 keeps every revisit cached): shimmer in the
        // queue-card grammar, not a spinner.
        is LoadState.Loading -> ForYouSkeleton(modifier, linePicker)
        is LoadState.Failed -> Column(modifier) {
            if (linePicker != null) {
                Column(Modifier.padding(horizontal = 18.dp, vertical = 8.dp)) {
                    ForYouTitle()
                    linePicker()
                }
            }
            LoadError(current.message, onRetry = { refreshKey++ }, Modifier.weight(1f))
        }
        is LoadState.Ready -> RefreshBox(
            isRefreshing = pullRefreshing,
            onRefresh = {
                haptics.tick()
                pullRefreshing = true
                refreshKey++
            },
            modifier = modifier,
        ) {
          Box(Modifier.fillMaxSize()) {
            val decisionPanel: (@Composable () -> Unit)? = when (val decisions = scheduleDecisions) {
                is LoadState.Ready -> if (decisions.value.isEmpty()) null else ({
                    androidx.compose.runtime.key(companyId) {
                        ScheduleDecisionsCard(
                            rows = decisions.value,
                            onResolve = { id, request ->
                                graph.forYouRepo.resolveScheduleDecision(companyId, id, request)
                                refreshKey++
                            },
                            onOpenTask = { onOpenTask?.invoke(it) },
                        )
                    }
                })
                is LoadState.Failed -> ({
                    LoadError(
                        message = t("calendarFeed.attentionLoadFailed"),
                        onRetry = { refreshKey++ },
                        variant = LoadErrorVariant.Inline,
                    )
                })
                LoadState.Loading -> null
            }
            val waitingInvites = (invites as? LoadState.Ready)?.value.orEmpty()
            ForYouList(
                forYou = current.value,
                invites = if (waitingInvites.isEmpty()) null else ({
                    WorkspaceInvitesCard(waitingInvites) { invite ->
                        val joined = graph.settingsRepo.acceptInvite(invite.id).company_id
                        graph.storeCache.put(CacheKeys.MY_INVITES, waitingInvites - invite)
                        onSwitchWorkspace(joined)
                    }
                }),
                linePicker = linePicker,
                lineFiltered = selectedLine != null,
                // #342: spam marks that do not look like spam.
                spamReview = (spamReview as? LoadState.Ready)?.value.orEmpty(),
                onAnswerSpamReview = { conversationId, notSpam ->
                    coroutines.launch {
                        runCatching {
                            graph.forYouRepo.answerSpamReview(
                                companyId, conversationId, notSpam,
                            )
                        }
                        refreshKey += 1
                    }
                },
                recentCalls = recentCalls,
                moneyOwed = (moneyOwed as? LoadState.Ready)?.value,
                payments = payments,
                // #287: money asked for and not yet answered.
                outstandingQuotes = (outstandingQuotes as? LoadState.Ready)?.value?.data.orEmpty(),
                outstandingQuoteTotal = (outstandingQuotes as? LoadState.Ready)?.value?.total,
                remindingQuote = remindingQuote,
                onRemindQuote = { quote ->
                    remindingQuote = quote.id
                    coroutines.launch {
                        try {
                            QuotesRepository(graph.api).remind(companyId, quote.id)
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            snackbar.showSnackbar(failure.userMessage(locale))
                        } finally {
                            remindingQuote = null
                            refreshKey += 1
                        }
                    }
                },
                // #239: the response-time report and its window.
                responseTime = (responseTime as? LoadState.Ready)?.value,
                responseDays = responseDays,
                onResponseWindow = { responseDays = it },
                // #313: null while it loads, same as its neighbour.
                satisfaction = (satisfaction as? LoadState.Ready)?.value,
                // #354: null while it loads, and the card says nothing.
                pipeline = (pipeline as? LoadState.Ready)?.value,
                leadSources = (leadSources as? LoadState.Ready)?.value,
                // #288: null while it loads or when this member could never
                // collect the reward, and the card renders nothing.
                referralMoment = (referralMoment as? LoadState.Ready)?.value,
                referrals = (referrals as? LoadState.Ready)?.value,
                onReferralAnswered = {
                    // Optimistic: the card goes on the tap, not a round trip
                    // later. In the cache, so it doesn't come back for a moment
                    // the next time this screen opens.
                    graph.storeCache.put(CacheKeys.referralMoment(companyId), ReferralMoment())
                    coroutines.launch {
                        runCatching { graph.forYouRepo.dismissReferralAsk(companyId) }
                    }
                },
                unreadNotifications = unreadNotifications,
                me = me,
                onOpenConversation = { onOpenThread?.invoke(it) },
                onOpenTask = { onOpenTask?.invoke(it) },
                onTaskDone = { setDone(it, true) },
                onOpenCalls = onOpenCalls,
                onOpenNotifications = { onOpenNotifications?.invoke() },
                onOpenContacts = onOpenContacts,
                onOpenSettings = onOpenSettings,
                onOpenLeadSources = onOpenLeadSources,
                onOpenUnanswered = onOpenUnanswered,
                // #540/#736: what this member has put away, how the page is
                // arranged, and the door to change it.
                hidden = hidden,
                layout = layout,
                editing = editing,
                layoutFailed = layoutFailed,
                onToggleEditing = { editing = !editing },
                onSaveLayout = ::saveLayout,
                onSaveHidden = ::saveHidden,
                onAnnounce = { announcement = it },
                scheduleDecisions = decisionPanel,
                modifier = Modifier.fillMaxSize(),
            )
            LayoutAnnouncement(announcement)
            AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
          }
        }
    }
}

@Composable
internal fun ForYouList(
    forYou: ForYou,
    spamReview: List<SpamReviewItem>,
    onAnswerSpamReview: (conversationId: String, notSpam: Boolean) -> Unit,
    recentCalls: LoadState<List<Call>>,
    /** D230: null while it loads, and the panel says nothing. */
    moneyOwed: MoneyOwed? = null,
    payments: PaymentChanger? = null,
    /** #287: already server-filtered to unanswered — see QuotesRepository. */
    outstandingQuotes: List<Quote>,
    outstandingQuoteTotal: Int? = null,
    /** D223: the quote whose reminder is on its way out. */
    remindingQuote: String?,
    onRemindQuote: (Quote) -> Unit,
    /** #239: null while it loads — the card says so rather than showing a zero. */
    responseTime: ResponseTimeReport?,
    responseDays: Int,
    onResponseWindow: (Int) -> Unit,
    /** #313: null while it loads — the card says so rather than showing a zero. */
    satisfaction: SatisfactionReport?,
    /** #354: null while it loads — the card renders nothing rather than zeroes. */
    pipeline: PipelineReportResponse?,
    /** #301: null while it loads, and the card says nothing either. */
    leadSources: LeadSourceReport?,
    referralMoment: ReferralMoment?,
    referrals: ReferralsView?,
    onReferralAnswered: () -> Unit,
    unreadNotifications: Int,
    me: Me,
    onOpenConversation: (String) -> Unit,
    onOpenTask: (String) -> Unit,
    onTaskDone: (ForYouTask) -> Unit,
    onOpenCalls: (() -> Unit)?,
    onOpenNotifications: () -> Unit,
    /** #310/#503: the waiting-room card's doors. Required — see ForYouTab. */
    onOpenContacts: () -> Unit,
    onOpenSettings: (SettingsSection) -> Unit,
    onOpenLeadSources: () -> Unit,
    /** #508: the response-time card's unanswered row. Required — see ForYouTab. */
    onOpenUnanswered: () -> Unit,
    /** #540: the panels this member has put away. Empty for almost everybody. */
    hidden: List<String>,
    /** #736: the stored arrangement, null for the default. */
    layout: DashboardLayout?,
    /** #736: the member is arranging the page. */
    editing: Boolean,
    layoutFailed: Boolean,
    onToggleEditing: () -> Unit,
    /** #736: saves at once; the string is what a screen reader hears. */
    onSaveLayout: (DashboardLayout?, String) -> Unit,
    onSaveHidden: (List<String>) -> Unit,
    /** #736: a spoken confirmation with nothing to save. */
    onAnnounce: (String) -> Unit,
    modifier: Modifier = Modifier,
    scheduleDecisions: (@Composable () -> Unit)? = null,
    invites: (@Composable () -> Unit)? = null,
    linePicker: (@Composable () -> Unit)? = null,
    lineFiltered: Boolean = false,
) {
    val locale = LocalAppLocale.current
    var allQuotes by remember { mutableStateOf(false) }
    // #306: what each section HOLDS, not how many rows came back. Counting the
    // rows meant a member 60 conversations behind read "20 things need you",
    // and the queue looked finished after twenty items — the product reassuring
    // the crew at exactly the moment it should alarm them. Falling back to the
    // row count keeps a build running ahead of the Worker on today's behaviour.
    val t = forYou.totals
    val waitingTotal = t?.waiting_on_you ?: forYou.waiting_on_you.size
    val tasksTotal = t?.my_tasks ?: forYou.my_tasks.size
    val triageConvTotal = t?.triage_conversations ?: forYou.triage?.conversations?.size ?: 0
    val triageTaskTotal = t?.triage_tasks ?: forYou.triage?.tasks?.size ?: 0
    val triageCount = triageConvTotal + triageTaskTotal
    val followUpTotal = t?.follow_ups ?: forYou.follow_ups.size
    val total = forYouHeadlineWork(forYou)

    LazyColumn(
        // Width is the SHELL's business, not this tab's: `Shell.kt` applies
        // `contentMaxWidth()` to every tab's content, capping at 640dp and
        // centring on tablets and foldables (#180). A second cap here was
        // briefly added and removed — see the note in DashboardScreenshotTest
        // about why a screenshot made it look necessary.
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 24.dp),
    ) {
        item(key = "header") {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                AvatarCircle(me.display_name.ifBlank { null }, size = 40.dp, fontSize = 13.sp)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // #736: quiet, and beside the bell that was already here.
                    // While arranging, the same place says "Done".
                    if (editing) {
                        SecondaryButton(
                            onClick = onToggleEditing,
                            compact = true,
                        ) { Text(t("inbox.forYouDoneEditing")) }
                    } else {
                        CircleIconButton(
                            icon = Icons.Outlined.Tune,
                            contentDescription = t("inbox.forYouEditLayout"),
                            onClick = onToggleEditing,
                        )
                    }
                    CircleIconButton(
                        icon = Icons.Outlined.Notifications,
                        contentDescription = t("inbox.forYouNotificationsAria"),
                        onClick = onOpenNotifications,
                        showDot = unreadNotifications > 0,
                    )
                }
            }
        }

        if (invites != null) {
            item(key = "workspace-invites") { invites() }
        }

        // #310: only while the carriers have it. Above the queue because during
        // the wait the queue is empty by definition — texting is what fills it,
        // and that is exactly what has not started yet.
        item(key = "while-you-wait") {
            WhileYouWait(
                company = me.company,
                onOpenContacts = onOpenContacts,
                onOpenTeam = { onOpenSettings(SettingsSection.Team) },
                onOpenHours = { onOpenSettings(SettingsSection.Hours) },
                modifier = Modifier.padding(top = 14.dp),
            )
        }

        item(key = "title") {
            Column(Modifier.padding(top = 15.dp)) {
                ForYouTitle()
                if (total > 0 || lineFiltered || scheduleDecisions == null) {
                    val summary = when (total) {
                        0 -> if (lineFiltered) "inbox.forYouLineEmpty" else "inbox.forYouAllCaughtUp"
                        1 -> if (lineFiltered) "inbox.forYouLineWorkOne" else "inbox.forYouWorkOne"
                        else -> if (lineFiltered) "inbox.forYouLineWorkMany" else "inbox.forYouWorkMany"
                    }
                    Text(
                        t(summary, "count" to total.toString()),
                        modifier = Modifier.padding(top = 5.dp),
                        style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                linePicker?.invoke()
            }
        }

        if (scheduleDecisions != null) {
            item(key = "schedule-decisions") { scheduleDecisions() }
        }

        // #342: before the caught-up well, because "you're all caught up" is
        // not true if somebody has been texting a thread nobody can see.
        if (spamReview.isNotEmpty()) {
            item(key = "spam-review") {
                QueueSection(
                    t("inbox.forYouSectionSpamReview"),
                    count = spamReview.size,
                    modifier = Modifier.animateItem(),
                ) {
                    spamReview.forEachIndexed { index, row ->
                        if (index > 0) RowDivider()
                        SpamReviewRow(
                            item = row,
                            onOpen = { onOpenConversation(row.conversation_id) },
                            onAnswer = { notSpam ->
                                onAnswerSpamReview(row.conversation_id, notSpam)
                            },
                        )
                    }
                }
            }
        }

        if (forYou.text_alerts.isNotEmpty()) {
            item(key = "text-alerts") {
                QueueSection(
                    t("inbox.forYouTextAlerts"),
                    count = forYou.text_alerts.size,
                    modifier = Modifier.animateItem(),
                ) {
                    forYou.text_alerts.forEachIndexed { index, row ->
                        if (index > 0) RowDivider()
                        val reason = t(
                            if (row.kind == "opt_out_hint") "inbox.forYouOptOutHint"
                            else "inbox.forYouTextFailed",
                        )
                        PersonRow(
                            name = row.contact.name ?: formatPhone(row.contact.phone_e164),
                            phoneNumber = row.contact.takeIf { it.name == null }?.phone_e164,
                            reason = TimedText(reason, reason),
                            onClick = { onOpenConversation(row.conversation_id) },
                        )
                    }
                }
            }
        }

        // The activation/empty variant (screen-18 grammar): a centered inset
        // well instead of the queue cards.
        if (total == 0 && !lineFiltered && scheduleDecisions == null) {
            item(key = "caught-up") { CaughtUpWell(Modifier.animateItem()) }
        }

        // #540: the urgency order the SHARED rule gives. It no longer orders
        // sections directly; it is what the DEFAULT layout follows, so a member
        // who never arranges the page keeps leading with whatever has gone wrong.
        val now = System.currentTimeMillis()
        // An unparseable stamp reads as "just now" rather than as ancient. The age
        // can therefore be younger than the truth and never older, which is the
        // safe direction for a number that decides what somebody looks at first.
        fun age(iso: String?): Long =
            parseServerTime(iso)?.let { (now - it.toEpochMilli()).coerceAtLeast(0L) } ?: 0L
        val queueOrder = QueueOrder.order(
            QueueOrder.Input(
                unassignedAges = (forYou.triage?.conversations?.map { age(it.last_message_at) }
                    ?: emptyList()) +
                    // A triage task carries no timestamp on this payload, so it
                    // counts towards the number without claiming an age.
                    (forYou.triage?.tasks?.map { 0L } ?: emptyList()),
                waiting = forYou.waiting_on_you.map {
                    QueueOrder.Row(age(it.last_message_at), it.has_overdue_task)
                },
                tasks = forYou.my_tasks.map {
                    QueueOrder.Row(it.due_at?.let(::age), it.overdue)
                },
            ),
        )

        // #736: the stored layout, else the default; then what the #540 hidden set
        // takes off. The page is exactly these panels, in this order.
        val effective = layout ?: DashboardLayouts.default(queueOrder)
        val shown = effective.panels.filterNot { DashboardLayouts.isHidden(hidden, it.id) }
        val onPage = shown.map { it.id }.toSet()

        // What each queue holds, for the line that says so when its panel is off the page.
        val queueCounts = mapOf(
            "follow_ups" to if (forYou.follow_ups.isNotEmpty()) followUpTotal else 0,
            "unassigned" to triageCount,
            "waiting" to if (forYou.waiting_on_you.isNotEmpty()) waitingTotal else 0,
            "tasks" to if (forYou.my_tasks.isNotEmpty()) tasksTotal else 0,
        )

        fun say(key: String, vararg vars: Pair<String, String>): String =
            AppStrings.translate(locale, key, vars.toMap())

        fun nameOf(id: String): String = DashboardLayouts.label(id, locale)

        fun moveBy(id: String, delta: Int) {
            val next = DashboardLayouts.move(effective, id, delta)
            if (next === effective) return
            onSaveLayout(
                next,
                say(
                    "inbox.forYouPanelMoved",
                    "panel" to nameOf(id),
                    "position" to (next.panels.indexOfFirst { it.id == id } + 1).toString(),
                    "count" to next.panels.size.toString(),
                ),
            )
        }

        fun cycleSize(id: String) {
            val current = effective.panels.firstOrNull { it.id == id } ?: return
            val size = DashboardLayouts.nextSize(current.size)
            onSaveLayout(
                DashboardLayouts.resize(effective, id, size),
                say(
                    "inbox.forYouPanelResized",
                    "panel" to nameOf(id),
                    "size" to DashboardLayouts.sizeLabel(size, locale),
                ),
            )
        }

        fun takeOff(id: String) {
            onSaveLayout(
                DashboardLayouts.remove(effective, id),
                say("inbox.forYouPanelRemoved", "panel" to nameOf(id)),
            )
            // The #540 set stays in step, so a client that only reads it agrees.
            if (DashboardLayouts.isHideable(id) && !hidden.contains(id)) {
                onSaveHidden(hidden + id)
            }
        }

        fun putBack(id: String) {
            val message = say("inbox.forYouPanelAdded", "panel" to nameOf(id))
            if (effective.panels.none { it.id == id }) {
                onSaveLayout(DashboardLayouts.add(effective, id), message)
            } else {
                onAnnounce(message)
            }
            if (DashboardLayouts.isHidden(hidden, id)) onSaveHidden(hidden.filter { it != id })
        }

        // Before the panels, so work the member took off the page is still said
        // out loud above everything else.
        DashboardLayouts.QUEUE_IDS
            .filter { it !in onPage && (queueCounts[it] ?: 0) > 0 }
            .forEach { id ->
                item(key = "off-page-$id") {
                    OffPageLine(
                        panel = nameOf(id),
                        count = queueCounts[id] ?: 0,
                        onShow = { putBack(id) },
                    )
                }
            }

        if (editing) {
            item(key = "layout-toolbar") {
                LayoutToolbar(
                    addable = DashboardLayouts.PANEL_IDS.filter { it !in onPage },
                    onAdd = ::putBack,
                    onReset = {
                        onSaveLayout(null, "")
                        if (hidden.isNotEmpty()) onSaveHidden(emptyList())
                    },
                    failed = layoutFailed,
                )
            }
        }

        /*
         * One item per panel, in the member's order. An empty panel takes no space
         * unless the page is being arranged, when it shows a stub so it can still
         * be moved or taken off.
         */
        fun panelItem(entry: LayoutEntry, hasContent: Boolean, body: @Composable () -> Unit) {
            if (!hasContent && !editing) return
            item(key = entry.id) {
                Column(Modifier.animateItem()) {
                    if (editing) {
                        PanelEditBar(
                            id = entry.id,
                            size = entry.size,
                            onMove = { moveBy(entry.id, it) },
                            onResize = { cycleSize(entry.id) },
                            onRemove = { takeOff(entry.id) },
                            // A panel with content carries its own heading, so the
                            // chrome names it only when the panel is empty.
                            showName = !hasContent,
                            modifier = Modifier.padding(top = 14.dp),
                        )
                    }
                    if (hasContent) body() else PanelEmptyStub()
                }
            }
        }

        /*
         * #287: oldest first, the opposite of every other list here and
         * deliberately: a quote sent this morning needs nothing, and one sent nine
         * days ago is the one going cold.
         */
        val everyQuote = outstandingQuotes.sortedWith(compareBy(nullsLast()) { it.sent_at })
        val waitingQuotes = if (allQuotes) everyQuote else everyQuote.take(MONEY_ROWS_SHOWN)

        shown.forEach { entry ->
            when (entry.id) {
                // NOT hideable: reminders the member set for themselves.
                "follow_ups" -> panelItem(entry, forYou.follow_ups.isNotEmpty()) {
                    QueueSection(t("inbox.forYouSectionChaseThese"), count = followUpTotal) {
                        forYou.follow_ups.forEachIndexed { index, row ->
                            if (index > 0) RowDivider()
                            PersonRow(
                                name = row.contact?.name
                                    ?: formatPhone(row.contact?.phone_e164),
                                phoneNumber = row.contact?.takeIf { it.name == null }?.phone_e164,
                                // The REASON, not the last-message time: it is what
                                // the member wrote down, and the only thing that
                                // makes the card actionable three days later.
                                reason = row.note?.takeIf { it.isNotBlank() }?.let { TimedText(it, it) }
                                    ?: timedText { time ->
                                        t("inbox.forYouWhyNoReply", "when" to time(row.last_message_at))
                                    },
                                lastMessageAt = row.last_message_at,
                                preview = messagePreview(row.last_message),
                                unread = row.unread,
                                onClick = { onOpenConversation(row.conversation_id) },
                            )
                        }
                    }
                }

                "unassigned" -> {
                    val triage = forYou.triage
                    panelItem(
                        entry,
                        triage != null && (triage.conversations.isNotEmpty() || triage.tasks.isNotEmpty()),
                    ) {
                        if (triage != null) {
                            // #416/D53: the whole crew's queue, and the word for it
                            // everywhere else in the product is "unassigned".
                            QueueSection(t("inbox.forYouSectionUnassigned"), count = triageCount) {
                                triage.conversations.forEachIndexed { index, row ->
                                    if (index > 0) RowDivider()
                                    PersonRow(
                                        name = row.contact?.name ?: formatPhone(row.contact?.phone_e164),
                                        phoneNumber = row.contact?.takeIf { it.name == null }?.phone_e164,
                                        lastMessageAt = row.last_message_at,
                                        preview = messagePreview(row.last_message),
                                        unread = row.unread,
                                        chipLabel = if (row.status == "new") t("inbox.forYouNewLead") else null,
                                        onClick = { onOpenConversation(row.conversation_id) },
                                    )
                                }
                                triage.tasks.forEachIndexed { index, row ->
                                    if (index > 0 || triage.conversations.isNotEmpty()) RowDivider()
                                    // #718: a task row opens the task.
                                    TaskQueueRow(row, onClick = { onOpenTask(row.task_id) })
                                }
                            }
                        }
                    }
                }

                "waiting" -> panelItem(entry, forYou.waiting_on_you.isNotEmpty()) {
                    QueueSection(t("inbox.forYouSectionWaiting"), count = waitingTotal) {
                        forYou.waiting_on_you.forEachIndexed { index, row ->
                            if (index > 0) RowDivider()
                            PersonRow(
                                name = row.contact?.name ?: formatPhone(row.contact?.phone_e164),
                                phoneNumber = row.contact?.takeIf { it.name == null }?.phone_e164,
                                lastMessageAt = row.last_message_at,
                                preview = messagePreview(row.last_message),
                                reason = t("inbox.forYouWhyOverdueTask")
                                    .takeIf { row.has_overdue_task }
                                    ?.let { TimedText(it, it) },
                                late = true,
                                unread = row.unread,
                                onClick = { onOpenConversation(row.conversation_id) },
                            )
                        }
                    }
                }

                "tasks" -> panelItem(entry, forYou.my_tasks.isNotEmpty()) {
                    QueueSection(t("inbox.forYouSectionTasks"), count = tasksTotal) {
                        forYou.my_tasks.forEachIndexed { index, row ->
                            if (index > 0) RowDivider()
                            // #718: a task row opens the task.
                            TaskQueueRow(
                                row,
                                onClick = { onOpenTask(row.task_id) },
                                onDone = { onTaskDone(row) },
                            )
                        }
                    }
                }

                "money_owed" -> panelItem(entry, moneyOwed?.data?.isNotEmpty() == true) {
                    moneyOwed?.let { MoneyOwedPanel(it, payments, onOpenConversation) }
                }

                "outstanding_quotes" -> panelItem(entry, waitingQuotes.isNotEmpty()) {
                    QueueSection(t("quotes.outstandingTitle")) {
                        waitingQuotes.forEachIndexed { index, quote ->
                            if (index > 0) RowDivider()
                            OutstandingQuoteRow(
                                quote = quote,
                                sending = remindingQuote == quote.id,
                                onOpen = { onOpenConversation(quote.conversation_id) },
                                onRemind = { onRemindQuote(quote) },
                            )
                        }
                        if (everyQuote.size > waitingQuotes.size) ShowAllRow(everyQuote.size) { allQuotes = true }
                    }
                }

                // Recent calls (#165/D43) - the mobile doorway into the Calls
                // surface. Nothing while there are no calls; an honest error line
                // when the log couldn't load.
                "recent_calls" -> panelItem(
                    entry,
                    recentCalls is LoadState.Failed ||
                        (recentCalls is LoadState.Ready && recentCalls.value.isNotEmpty()),
                ) {
                    when (recentCalls) {
                        is LoadState.Loading -> Unit
                        is LoadState.Failed -> Column(Modifier.padding(top = 14.dp)) {
                            RecentCallsHeader(onOpenCalls)
                            Text(
                                t("inbox.forYouCallsLoadFailed"),
                                style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(start = 6.dp, top = 2.dp),
                            )
                        }

                        is LoadState.Ready -> Column(Modifier.padding(top = 14.dp)) {
                            RecentCallsHeader(onOpenCalls)
                            PaperCard(Modifier.fillMaxWidth()) {
                                recentCalls.value.forEachIndexed { index, call ->
                                    if (index > 0) RowDivider()
                                    RecentCallRow(
                                        call = call,
                                        onClick = call.conversation_id?.let { id ->
                                            { onOpenConversation(id) }
                                        },
                                    )
                                }
                            }
                        }
                    }
                }

                // #239 - the claim we sell, measured.
                "response_time" -> panelItem(entry, true) {
                    ResponseTimeCard(
                        report = responseTime,
                        days = responseDays,
                        onWindow = onResponseWindow,
                        onOpenUnanswered = onOpenUnanswered,
                    )
                }

                // #354: absent entirely until there is something true to say.
                "pipeline" -> panelItem(entry, true) { PipelineCard(pipeline, onOpenConversation) }

                // #313: how fast you answered and whether it landed are one
                // thought; the member now decides whether they sit together.
                "satisfaction" -> panelItem(entry, true) {
                    SatisfactionCard(
                        report = satisfaction,
                        days = responseDays,
                        onWindow = onResponseWindow,
                        onOpenTask = onOpenTask,
                    )
                }

                // #301: the slower question - next month's spending.
                "lead_sources" -> panelItem(entry, true) {
                    LeadSourcesCard(
                        report = leadSources,
                        onSetUpSources = onOpenLeadSources,
                    )
                }
            }
        }

        // #288: after the work and the measures, so the ask lands as earned rather
        // than as an interruption. NOT one of the panels: it already has its own
        // "Not now", and a prompt with two ways to put it away is a prompt where
        // one of them stops being honoured.
        item(key = "referral-ask") {
            ReferralAskCard(
                moment = referralMoment,
                referrals = referrals,
                onAnswered = onReferralAnswered,
            )
        }
    }
}

/** A [SectionHeader] over a radius-22 paper card of rows. */
@Composable
internal fun QueueSection(
    label: String,
    count: Int? = null,
    modifier: Modifier = Modifier,
    /** What the rows add up to, where that says more than how many there are. */
    note: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.padding(top = 14.dp)) {
        SectionHeader(label, count = count, note = note)
        PaperCard(Modifier.fillMaxWidth()) { content() }
    }
}

/** A morning's worth, until somebody asks for the rest. */
private const val MONEY_ROWS_SHOWN = 3

/** Who, what for and how much. Pressing it says what can be done about it (D243). */
@Composable
private fun MoneyRow(
    name: String?,
    detail: String,
    amount: String,
    /** When it was asked for, or what has happened since. */
    since: String?,
    note: String?,
    busy: Boolean,
    onOpen: () -> Unit,
    /** What else can be done about it. With nothing here, pressing the row opens the conversation. */
    actions: List<LineAction>,
    /** Stands before [note], so it doesn't read as a date. */
    sign: ImageVector? = null,
) {
    val small = MaterialTheme.typography.bodySmall
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(enabled = !busy, role = Role.Button) { if (actions.isEmpty()) onOpen() else open = true }
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Two lines of their own, so a long note never cuts the name or number above it.
            Column(Modifier.weight(1f)) {
                val strong = MaterialTheme.typography.bodyMedium
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            name ?: detail,
                            style = strong,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (actions.isNotEmpty()) {
                            Icon(
                                Icons.Outlined.KeyboardArrowDown,
                                contentDescription = null,
                                tint = quiet,
                                modifier = Modifier.padding(start = 2.dp).size(IconSize.Small),
                            )
                        }
                    }
                    Text(amount, style = strong, fontWeight = FontWeight.Medium)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (name == null) "" else detail,
                        style = small,
                        color = quiet,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (note != null) {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                            sign?.let { Icon(it, contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Small)) }
                            Text(note, style = small, color = quiet)
                        }
                    } else {
                        // Once it has waited a day. The time of day decides nothing.
                        since?.takeIf { waitedADay(it) }?.let { Timestamp(it, textStyle = small, color = quiet) }
                    }
                }
            }
        }
        Box(Modifier.align(Alignment.BottomStart).padding(start = 16.dp)) {
            ActionMenu(open, { open = false }, actions + LineAction(t("payments.openConversation"), onSelect = onOpen))
        }
    }
}

private fun waitedADay(since: String): Boolean =
    parseServerTime(since)?.let { System.currentTimeMillis() - it.toEpochMilli() >= 86_400_000L } == true

@Composable
private fun ShowAllRow(count: Int, onClick: () -> Unit) {
    RowDivider()
    SecondaryButton(onClick = onClick, compact = true, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) {
        Text(t("quotes.showAll", "count" to count.toString()))
    }
}

/** One unanswered quote. "Send a reminder" texts the customer (D223). */
@Composable
internal fun OutstandingQuoteRow(
    quote: Quote,
    sending: Boolean,
    onOpen: () -> Unit,
    onRemind: () -> Unit,
) {
    val canRemind = quote.allowed_actions?.contains("remind") == true
    val reminded = quote.reminded_at != null && !canRemind
    val opened = quote.shownStatus(System.currentTimeMillis()) == QuoteStatus.VIEWED
    MoneyRow(
        name = quote.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) },
        detail = quote.description,
        amount = formatMoney(quote.amount_cents, quote.money, locale = LocalAppLocale.current),
        // The age, not the deadline: it decides whether to chase.
        since = quote.sent_at,
        note = when {
            sending -> t("quotes.sending")
            reminded -> t("quotes.reminded")
            opened -> t("quotes.opened")
            else -> null
        },
        sign = when {
            sending -> null
            reminded -> Icons.Outlined.Notifications
            opened -> Icons.Outlined.Visibility
            else -> null
        },
        busy = sending,
        onOpen = onOpen,
        actions = if (canRemind) listOf(LineAction(t("quotes.remind"), onSelect = onRemind)) else emptyList(),
    )
}

/** Who still owes money, oldest first: they paid, or they need a reminder (D230). */
@Composable
internal fun MoneyOwedPanel(
    owed: MoneyOwed,
    changer: PaymentChanger?,
    onOpenConversation: (String) -> Unit,
) {
    var all by rememberSaveable { mutableStateOf(false) }
    val rows = if (all) owed.data else owed.data.take(MONEY_ROWS_SHOWN)
    val locale = LocalAppLocale.current
    QueueSection(
        t("payments.owedTitle"),
        note = owed.totals.joinToString(" + ") {
            formatMoney(it.amount_cents.toInt(), billingCurrencyOrNull(it.currency) ?: BillingCurrency.USD, locale = locale)
        },
    ) {
        rows.forEachIndexed { index, row ->
            if (index > 0) RowDivider()
            MoneyOwedRow(row, changer, onOpen = { onOpenConversation(row.conversation_id) })
        }
        if (owed.data.size > rows.size) ShowAllRow(owed.data.size) { all = true }
    }
}

@Composable
private fun MoneyOwedRow(row: PaymentRequest, changer: PaymentChanger?, onOpen: () -> Unit) {
    val canRemind = changer != null && row.can("remind")
    val sending = changer?.remindingId == row.id
    val reminded = row.reminded_at != null && !row.can("remind")
    MoneyRow(
        name = row.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) },
        detail = row.description,
        amount = formatMoney(row.amount_cents, row.money, locale = LocalAppLocale.current),
        since = row.created_at,
        note = when {
            sending -> t("quotes.sending")
            reminded -> t("quotes.reminded")
            else -> null
        },
        sign = if (reminded && !sending) Icons.Outlined.Notifications else null,
        busy = changer?.busyId == row.id,
        onOpen = onOpen,
        actions = buildList {
            if (changer != null && row.can("mark_paid")) addAll(paidWays { changer.markPaid(row, it) })
            if (changer != null && canRemind) add(LineAction(t("quotes.remind")) { changer.remind(row) })
        },
    )
}

@Composable
private fun RecentCallsHeader(onOpenCalls: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth().padding(start = 6.dp, end = 6.dp, bottom = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SectionLabel(t("inbox.forYouRecentCalls"), modifier = Modifier.weight(1f))
        if (onOpenCalls != null) {
            SecondaryButton(onClick = onOpenCalls, compact = true) { Text(t("inbox.forYouViewAllCalls")) }
        }
    }
}

/** One person in a queue: who, when, what they said, and a [reason] only where the heading does not give it. */
@Composable
private fun PersonRow(
    name: String?,
    phoneNumber: String?,
    lastMessageAt: String? = null,
    preview: String = "",
    /** Drawn as [TimedText.visible]; a reader hears [TimedText.spoken], a time and not "22h". */
    reason: TimedText? = null,
    late: Boolean = false,
    unread: Boolean = false,
    chipLabel: String? = null,
    onClick: () -> Unit,
) {
    val pressSource = remember { MutableInteractionSource() }
    // Past large text the time drops under the name, so neither is cut.
    val largeText = LocalDensity.current.fontScale > 1.3f
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(
                interactionSource = pressSource,
                indication = LocalIndication.current,
                onClick = onClick,
            )
            .pressScale(pressSource, pressed = 0.98f)
            .padding(horizontal = 16.dp, vertical = 11.dp),
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        AvatarCircle(name, size = 38.dp, fontSize = 12.sp)
        Column(Modifier.weight(1f).align(Alignment.CenterVertically)) {
            val who: @Composable (Modifier) -> Unit = { modifier ->
                Row(
                    modifier,
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    CopyablePhoneNumber(
                        phoneNumber,
                        label = name?.takeIf { it.isNotBlank() } ?: t("inbox.forYouUnknownCaller"),
                        style = MaterialTheme.typography.bodyMedium.copy(
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = if (largeText) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (chipLabel != null) DsChip(chipLabel)
                }
            }
            val whenAndUnread: @Composable () -> Unit = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (unread) AttentionDot(size = 7.dp)
                    if (lastMessageAt != null) {
                        Timestamp(
                            lastMessageAt,
                            textStyle = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (largeText) {
                who(Modifier.fillMaxWidth())
                whenAndUnread()
            } else {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    who(Modifier.weight(1f))
                    whenAndUnread()
                }
            }
            if (preview.isNotEmpty()) {
                Text(
                    preview,
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            if (reason != null) {
                Text(
                    reason.visible,
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontSize = 11.5.sp,
                        fontWeight = if (late) FontWeight.SemiBold else FontWeight.Normal,
                    ),
                    color = if (late) {
                        coralColor()
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f)
                    },
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp).spokenAs(reason),
                )
            }
        }
    }
}

/** When a task happens, who for and where. [onDone] ticks it off, and is null where that isn't offered. */
@Composable
private fun TaskQueueRow(task: QueuedTask, onClick: () -> Unit, onDone: (() -> Unit)? = null) {
    val timing = queuedTaskTiming(task, ZonedDateTime.now(), LocalAppLocale.current)
    val place = queuedTaskPlace(task)
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f)
    val pressSource = remember { MutableInteractionSource() }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(
                interactionSource = pressSource,
                indication = LocalIndication.current,
                onClick = onClick,
            )
            .pressScale(pressSource, pressed = 0.98f)
            .heightIn(min = 48.dp)
            // The circle sits inside its touch area, so this puts it level with the avatars.
            .padding(start = if (onDone == null) 16.dp else 5.dp, end = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onDone != null) {
            DoneCircle(done = false, onToggle = { onDone() }, touch = 44.dp)
        }
        Column(Modifier.weight(1f).padding(vertical = 12.dp)) {
            Text(
                task.title,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val small = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp)
                if (timing != null) {
                    Text(
                        timing.text.visible,
                        style = small,
                        fontWeight = if (timing.late) FontWeight.SemiBold else null,
                        // Attention, never an error red (calm system).
                        color = if (timing.late) coralColor() else quiet,
                        modifier = Modifier.padding(top = 2.dp).spokenAs(timing.text),
                    )
                }
                if (place.isNotEmpty()) {
                    Text(
                        place,
                        style = small,
                        color = quiet,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
        }
    }
}

/** Call row: 34dp avatar, outcome why-line (coral only for an actionable miss). */
@Composable
private fun RecentCallRow(call: Call, onClick: (() -> Unit)?) {
    val name = callerDisplayName(call, LocalAppLocale.current)
    val actionable = isActionableMiss(call)
    val pressSource = remember { MutableInteractionSource() }
    Row(
        Modifier
            .fillMaxWidth()
            .let { base ->
                if (onClick != null) {
                    base
                        .clickable(
                            interactionSource = pressSource,
                            indication = LocalIndication.current,
                            onClick = onClick,
                        )
                        .pressScale(pressSource, pressed = 0.98f)
                } else {
                    base
                }
            }
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        AvatarCircle(knownCaller(call), size = 34.dp, fontSize = 11.sp)
        Column(Modifier.weight(1f)) {
            CopyablePhoneNumber(
                call.caller_e164?.takeIf { name == formatPhone(it) },
                label = name,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                callOutcomeLabel(call, LocalAppLocale.current),
                style = MaterialTheme.typography.bodySmall.copy(
                    fontSize = 11.5.sp,
                    fontWeight = if (actionable) FontWeight.SemiBold else FontWeight.Normal,
                ),
                color = if (actionable) {
                    coralColor()
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f)
                },
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 1.dp),
            )
        }
        Timestamp(
            call.started_at,
            textStyle = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.75f),
        )
    }
}

/** Screen-18 activation grammar, adapted: a centered radius-26 inset well. */
@Composable
private fun CaughtUpWell(modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(26.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = modifier.fillMaxWidth().padding(top = 15.dp),
    ) {
        EmptyState(
            title = t("inbox.forYouCaughtUpHeading"),
            description = t("inbox.forYouCaughtUpBody"),
            icon = Icons.Outlined.TaskAlt,
            size = EmptyStateSize.Panel,
        )
    }
}

/**
 * First-fetch stand-in in the real For You grammar: identity/bell circles,
 * display title block, then two shimmering queue cards of avatar rows.
 * Failed and cached states never see this (#176).
 */
@Composable
private fun ForYouSkeleton(modifier: Modifier, linePicker: (@Composable () -> Unit)?) {
    Column(
        modifier
            .fillMaxSize()
            .padding(start = 18.dp, end = 18.dp, top = 8.dp),
    ) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            SkeletonBlock(40.dp, 40.dp, shape = CircleShape)
            SkeletonBlock(44.dp, 44.dp, shape = CircleShape)
        }
        Spacer(Modifier.height(15.dp))
        if (linePicker == null) SkeletonBlock(168.dp, 30.dp) else ForYouTitle()
        Spacer(Modifier.height(9.dp))
        SkeletonBlock(236.dp, 12.dp)
        linePicker?.invoke()
        Spacer(Modifier.height(21.dp))
        PaperCard(Modifier.fillMaxWidth()) { SkeletonList(rows = 3) }
        Spacer(Modifier.height(14.dp))
        PaperCard(Modifier.fillMaxWidth()) { SkeletonList(rows = 2) }
    }
}

@Composable
private fun ForYouTitle() {
    ScreenTitle(t("inbox.forYouTitle"))
}

/**
 * The name Compose's animation tooling shows for the dot's transition.
 *
 * A CONSTANT rather than a literal at the call site, because `label = "…"` is the
 * shape a reader-facing string takes everywhere else in this file and #228's
 * ledger cannot tell the two apart. Nobody using the app ever sees this one — it
 * is for the Animation Preview inspector — so naming it here says so once
 * instead of leaving a translator to guess.
 */
private const val ATTENTION_DOT_TRANSITION = "attentionDot"

/** 44dp paper circle icon button; optional coral dot (unread notifications). */
@Composable
private fun CircleIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    showDot: Boolean = false,
) {
    // The coral dot was only a picture; a reader heard "Notifications" either way.
    val unreadLabel = t("contactsTasks.notifStateUnread")
    val haptics = rememberHaptics()
    val pressSource = remember { MutableInteractionSource() }
    Surface(
        onClick = {
            haptics.tap()
            onClick()
        },
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shadowElevation = 1.dp,
        interactionSource = pressSource,
        modifier = Modifier
            .size(44.dp)
            .pressScale(pressSource)
            .asButton()
            .semantics { if (showDot) stateDescription = unreadLabel },
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(IconSize.Default))
            // Animated so the coral dot pops in and out instead of blinking.
            AnimatedContent(
                targetState = showDot,
                modifier = Modifier.align(Alignment.TopEnd).padding(top = 9.dp, end = 9.dp),
                label = ATTENTION_DOT_TRANSITION,
            ) { dot ->
                if (dot) AttentionDot(size = 8.dp)
            }
        }
    }
}

/**
 * Tinted identity circle (secondaryContainer + SemiBold initials).
 *
 * Kept as a named local so the three call sites read the same as before, but the badge
 * itself is now the shared component — a wrapper that takes `fontSize` as a parameter
 * hid this from the #569 sweep, because the literal lived at the call site and the box
 * size lived here, so neither file showed a fixed box beside a literal glyph.
 */
@Composable
private fun AvatarCircle(name: String?, size: Dp, fontSize: TextUnit) {
    InitialsAvatar(name, size, glyph = fontSize)
}

/** Theme darkness derived from the applied scheme (user override safe). */
@Composable
private fun isDarkTheme(): Boolean = MaterialTheme.colorScheme.background.luminance() < 0.5f

/** Coral attention mark for the active theme — attention, never error. */
@Composable
private fun coralColor(): Color =
    if (isDarkTheme()) BrandColor.DarkCoral else BrandColor.Coral

/**
 * #342 — one spam mark that does not look like spam, and the two answers.
 *
 * The line says WHICH signal raised it: "4 messages since" reads as a counter,
 * "you texted them before marking this" reads as the mistake it probably is.
 * Both answers end the prompt — one lifts the mark, the other confirms it
 * without making the decision permanent again.
 */
@Composable
private fun SpamReviewRow(
    item: SpamReviewItem,
    onOpen: () -> Unit,
    onAnswer: (notSpam: Boolean) -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onOpen)
            .padding(horizontal = 15.dp, vertical = 12.dp),
    ) {
        CopyablePhoneNumber(
            item.contact?.takeIf { it.name == null }?.phone_e164,
            label = item.contact?.name ?: formatPhone(item.contact?.phone_e164),
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp),
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(Modifier.height(2.dp))
        Text(
            spamReviewReason(item, LocalAppLocale.current),
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
            color = if (item.we_texted_them) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
        )
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryButton(onClick = { onAnswer(true) }) { Text(t("inbox.forYouNotSpam")) }
            SecondaryButton(onClick = { onAnswer(false) }) { Text(t("inbox.forYouStillSpam")) }
        }
    }
}
