package com.loonext.android.features.foryou

import com.loonext.android.features.shell.phoneLineName
import com.loonext.android.features.tasks.ASSIGNEE_ME
import com.loonext.android.features.tasks.ASSIGNEE_NONE
import com.loonext.android.features.tasks.rememberPayoutAccount
import com.loonext.android.features.tasks.VisitOffersApi
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.dashboard.DashboardPanels
import com.loonext.android.core.i18n.AppStrings
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.SnackbarHostState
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
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.thread.PAYMENT_UPDATED
import com.loonext.android.features.quotes.QuoteChaser
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.ui.common.rememberCacheFirst
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.ReferralMoment
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.showUndo
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.features.settings.withPartsOf
import com.loonext.android.features.shell.availableLines
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import com.loonext.android.core.model.Member

/**
 * The first tab, which everybody lands on (D262). This half reads and writes;
 * [ForYouPage] is what it looks like. Everything on it is cached, so coming back
 * draws at once and refreshes underneath (#176).
 */
@Composable
fun ForYouTab(
    graph: AppGraph,
    companyId: String,
    me: Me,
    modifier: Modifier = Modifier,
    onOpenCalls: (() -> Unit)? = null,
    onOpenThread: ((conversationId: String) -> Unit)? = null,
    /** Opens the conversation with the form filled in for this work (D338). */
    onAskForPayment: ((conversationId: String, about: PaymentPrefill) -> Unit)? = null,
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
    /** The Tasks tab, showing [ASSIGNEE_ME] or [ASSIGNEE_NONE]. */
    onOpenTasks: (assignee: String) -> Unit,
    /** Opens another workspace, once an invite to it was accepted here. */
    onSwitchWorkspace: (companyId: String) -> Unit,
    /** Goes up when Settings closes: what was changed there shows here. */
    settingsClosed: Int = 0,
) {
    var refreshKey by remember { mutableStateOf(0) }
    val lines = availableLines(me.company?.numbers.orEmpty())
    var lineId by rememberSaveable(companyId) { mutableStateOf<String?>(null) }
    val selectedLine = lines.firstOrNull { lines.size > 1 && it.id == lineId }
    val everyNumber = LineOption(null, t("inbox.forYouAllNumbers"))
    val lineOptions = if (lines.size < 2) emptyList() else listOf(everyNumber) + lines.map { LineOption(it.id, phoneLineName(it)) }
    // #342: the review strip's two answers are one-shot mutations; the strip
    // refetches itself afterwards rather than patching a cache by hand.
    val coroutines = rememberCoroutineScope()
    val saves = rememberSaves(graph)
    val queueKey = CacheKeys.forYou(companyId, selectedLine?.id)
    val state = key(queueKey) {
        rememberCacheFirst(graph.storeCache, queueKey, refreshKey) {
            graph.forYouRepo.forYou(companyId, selectedLine?.id)
        }
    }
    // D277: whoever answered with a time says so in their row. Without these the rows are as they were.
    val offers = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.everyVisitOffer(companyId),
        refreshKey = refreshKey,
    ) { VisitOffersApi(graph.api, companyId).all() }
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
    var pickedDays by remember { mutableStateOf<Int?>(null) }
    val responseDays = pickedDays ?: 30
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

    // D259: who still owes money, with what to do about it.
    val moneyOwed = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.moneyOwed(companyId),
        refreshKey = refreshKey,
    ) { PaymentsRepository(graph.api).owed(companyId) }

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
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    val canWrite = MemberRole.has(role, Capability.CONVERSATIONS_NOTE)
    val canCollectReferral = MemberRole.has(role, Capability.BILLING_MANAGE)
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
    // finds you. Only for somebody who may unmark one.
    val spamReview = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.spamReview(companyId),
        refreshKey = refreshKey,
    ) { if (canWrite) graph.forYouRepo.spamReview(companyId).data else emptyList() }

    // Recent calls (#165): the newest few, refetched on the same
    // realtime ticks as the queue (call.updated is in the filter below).
    val callsRepo = remember(graph) { CallsRepository(graph.api) }
    val recentCalls = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.recentCalls(companyId),
        refreshKey = refreshKey,
    ) { callsRepo.calls(companyId, limit = RECENT_CALLS_LOADED).data }
    var blockedPhones by remember(companyId) { mutableStateOf<Set<String>>(emptySet()) }
    LaunchedEffect(companyId, refreshKey) {
        runCatching { MessagingRepository(graph.api).blockedSenders(companyId) }
            .onSuccess { rows -> blockedPhones = rows.mapTo(mutableSetOf()) { it.phone_e164 } }
    }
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
            if (event.event.startsWith("message.") ||
                event.event.startsWith("conversation.") ||
                event.event.startsWith("task.") ||
                event.event == PAYMENT_UPDATED ||
                event.event == "quote.updated" ||
                event.event == "contact.changed" ||
                event.event.startsWith("call.") || event.isReadBy(me.user_id)
            ) {
                refreshKey++
            }
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    LaunchedEffect(companyId) {
        graph.textQuestion.answered.collect { refreshKey++ }
    }
    val settingsClosedBefore = remember { settingsClosed }
    LaunchedEffect(settingsClosed) { if (settingsClosed != settingsClosedBefore) refreshKey++ }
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
    var arranging by rememberSaveable { mutableStateOf(false) }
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

    val notice = { said: String ->
        coroutines.launch { snackbar.showSnackbar(said) }
        Unit
    }
    val undoable = { said: String, undo: () -> Unit ->
        coroutines.launch {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showUndo(said, AppStrings.translate(locale, "thread.undo")) { undo() }
        }
        Unit
    }
    // D316: Settings answers the same question, so both read the workspace from one place.
    val savedCompany by remember(companyId) {
        graph.storeCache.flowOf<CompanyView>(CacheKeys.settingsHome(companyId))
    }.collectAsStateWithLifecycle()
    val company = savedCompany ?: me.company
    var savingEmergencyReply by remember(companyId) { mutableStateOf(false) }
    fun answerEmergencyReply(on: Boolean) {
        savingEmergencyReply = true
        // Outlives the screen, so leaving it right after the press keeps the answer.
        graph.appScope.launch(Dispatchers.Main.immediate) {
            val said = try {
                val saved = SettingsRepository(graph.api)
                    .updateCompany(companyId, buildJsonObject { put("emergency_reply_enabled", on) })
                val key = CacheKeys.settingsHome(companyId)
                val last = graph.storeCache.flowOf<CompanyView>(key).value ?: company
                graph.storeCache.put(key, last?.let(saved::withPartsOf) ?: saved)
                haptics.confirm()
                AppStrings.translate(locale, if (on) "inbox.emergencyReplyIsOn" else "inbox.emergencyReplyStaysOff")
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                cause.userMessage(locale)
            } finally {
                savingEmergencyReply = false
            }
            coroutines.launch { snackbar.showSnackbar(said) }
        }
    }

    val canText = MemberRole.has(role, Capability.CONVERSATIONS_SEND)
    val textAgain: (suspend (String) -> Unit)? =
        if (canText) ({ messageId -> MessagingRepository(graph.api).retry(companyId, messageId) }) else null
    val payments = remember(graph, companyId, locale, canText) {
        PaymentChanger(
            PaymentsRepository(graph.api), QuotesRepository(graph.api), companyId, saves, locale, notice, undoable,
            onChanged = {
                runCatching { PaymentsRepository(graph.api).owed(companyId) }
                    .onSuccess { graph.storeCache.put(CacheKeys.moneyOwed(companyId), it) }
                refreshKey++
            },
            textAgain = textAgain,
        )
    }
    val quotes = remember(graph, companyId, locale, canText) {
        QuoteChaser(
            QuotesRepository(graph.api), companyId, saves, locale, notice, undoable,
            onChanged = {
                runCatching { QuotesRepository(graph.api).outstanding(companyId) }
                    .onSuccess { graph.storeCache.put(CacheKeys.outstandingQuotes(companyId), it) }
                refreshKey++
            },
            textAgain = textAgain,
        )
    }

    fun offerUndo(said: String, undo: () -> Unit) {
        coroutines.launch {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showUndo(AppStrings.translate(locale, said), AppStrings.translate(locale, "thread.undo"), onUndo = undo)
        }
    }

    /** Ticks a row off, so it goes on the tap, or puts it back. [undo] is null when putting it back. */
    fun tick(without: (ForYou) -> ForYou, said: String, undo: (() -> Unit)?, save: suspend () -> Unit) {
        val before = graph.storeCache.flowOf<ForYou>(queueKey).value
        if (undo != null) {
            haptics.confirm()
            before?.let { graph.storeCache.put(queueKey, without(it)) }
        }
        coroutines.launch {
            // Saved even when they leave this screen straight away.
            val failure = withContext(NonCancellable) { runCatching { save() }.exceptionOrNull() }
            if (failure != null) before?.let { graph.storeCache.put(queueKey, it) }
            refreshKey++
            if (failure != null) {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showSnackbar(failure.userMessage(locale))
            } else if (undo != null) {
                offerUndo(said, undo)
            } else {
                snackbar.currentSnackbarData?.dismiss()
            }
        }
    }

    fun setDone(task: ForYouTask, done: Boolean) {
        val undo = if (done) ({ setDone(task, false) }) else null
        tick({ it.withoutMyTask(task.task_id) }, "contactsTasks.markedDone", undo) {
            graph.outbox.setTaskDone(companyId, task.task_id, task.message_id, done)
        }
    }

    /** A cancelled job was marked done with its answer, so only the way back is here. */
    fun reopen(taskId: String) = tick({ it }, "contactsTasks.markedDone", undo = null) {
        graph.outbox.setTaskDone(companyId, taskId, messageId = null, done = false)
    }

    fun finishReminder(reminder: ForYouFollowUp, done: Boolean) {
        val undo = if (done) ({ finishReminder(reminder, false) }) else null
        tick({ it.withoutReminder(reminder.conversation_id) }, "inbox.forYouReminderDone", undo) {
            val conversations = MessagingRepository(graph.api)
            if (done) {
                conversations.unsnooze(companyId, reminder.conversation_id)
            } else {
                conversations.snooze(companyId, reminder.conversation_id, reminder.due_at, reminder.note, kind = "follow_up")
            }
        }
    }

    // Already kept for the lists that show who has what.
    val members by remember(companyId) {
        graph.storeCache.flowOf<List<Member>>(CacheKeys.inboxMembers(companyId))
    }.collectAsStateWithLifecycle()
    val arrangement = PageArrangement(
        stored = layout,
        hidden = hidden,
        locale = locale,
        saveLayout = ::saveLayout,
        saveHidden = ::saveHidden,
        hasTeammates = members.orEmpty().hasTeammates,
    )
    val loaded = state as? LoadState.Ready
    val header: @Composable () -> Unit = {
        ForYouHeader(
            unread = unreadNotifications > 0,
            onOpenNotifications = { onOpenNotifications?.invoke() },
            lines = lineOptions,
            line = selectedLine?.let { LineOption(it.id, phoneLineName(it)) },
            onLine = { lineId = it },
            onArrange = if (loaded == null) null else ({ arranging = true }),
        )
    }

    if (loaded == null) {
        Column(modifier.fillMaxSize().padding(horizontal = 18.dp, vertical = 8.dp)) {
            header()
            when (state) {
                is LoadState.Failed -> LoadError(state.message, onRetry = { refreshKey++ }, Modifier.weight(1f))
                else -> ForYouLoading()
            }
        }
        return
    }
    // Without card payments the customer can't be asked, and it only counts for finished work.
    val canCharge = !moneyOwed.valueOrNull()?.to_bill.isNullOrEmpty() &&
        rememberPayoutAccount(graph, companyId).valueOrNull()?.canCharge == true
    val actions = ForYouActions(
        openConversation = { onOpenThread?.invoke(it) },
        askForPayment = if (canText && canCharge) onAskForPayment else null,
        openTask = { onOpenTask?.invoke(it) },
        openTasks = onOpenTasks,
        openCalls = onOpenCalls,
        openUnanswered = onOpenUnanswered,
        openLeadSources = onOpenLeadSources,
        completeTask = { it: ForYouTask -> setDone(it, true) }.takeIf { canWrite },
        finishReminder = { finishReminder(it, true) },
        answerSpamReview = { conversationId, notSpam ->
            coroutines.launch {
                val failure = runCatching { graph.forYouRepo.answerSpamReview(companyId, conversationId, notSpam) }.exceptionOrNull()
                refreshKey++
                if (failure != null) snackbar.showSnackbar(failure.userMessage(locale))
            }
        },
        pickReportDays = { pickedDays = it },
        payments = payments,
        quotes = quotes,
    )
    val decisions = scheduleDecisions.valueOrNull().orEmpty()
    val waitingInvites = invites.valueOrNull().orEmpty()
    RefreshBox(
        isRefreshing = pullRefreshing,
        onRefresh = {
            haptics.tick()
            pullRefreshing = true
            refreshKey++
        },
        modifier = modifier,
    ) {
        Box(Modifier.fillMaxSize()) {
            ForYouPage(
                content = ForYouContent(
                    forYou = loaded.value,
                    offers = offers.valueOrNull().orEmpty(),
                    spamReview = spamReview.valueOrNull().orEmpty(),
                    moneyOwed = moneyOwed.valueOrNull(),
                    quotes = outstandingQuotes.valueOrNull()?.data.orEmpty(),
                    recentCalls = recentCalls.valueOrNull().orEmpty(),
                    blockedPhones = blockedPhones,
                    responseTime = responseTime.valueOrNull(),
                    satisfaction = satisfaction.valueOrNull(),
                    pipeline = pipeline.valueOrNull(),
                    leadSources = leadSources.valueOrNull(),
                    reportDays = responseDays,
                    pickedReportDays = pickedDays != null,
                ),
                actions = actions,
                arrangement = arrangement,
                oneLine = selectedLine != null,
                header = header,
                banner = {
                    if (waitingInvites.isNotEmpty()) {
                        WorkspaceInvitesCard(waitingInvites) { invite ->
                            val joined = graph.settingsRepo.acceptInvite(invite.id).company_id
                            graph.storeCache.put(CacheKeys.MY_INVITES, waitingInvites - invite)
                            onSwitchWorkspace(joined)
                        }
                    }
                    // #310: only while the carriers have the number, when nothing else can happen.
                    WhileYouWait(
                        company = me.company,
                        onOpenContacts = onOpenContacts,
                        onOpenTeam = { onOpenSettings(SettingsSection.Team) },
                        onOpenHours = { onOpenSettings(SettingsSection.Hours) },
                        modifier = Modifier.padding(top = 14.dp),
                    )
                    EmergencyReplyOffCard(
                        company = company,
                        role = membership?.role,
                        saving = savingEmergencyReply,
                        onAnswer = ::answerEmergencyReply,
                        modifier = Modifier.padding(top = 14.dp),
                    )
                },
                scheduleDecisions = if (decisions.isEmpty()) null else ({
                    ScheduleDecisionsCard(
                        rows = decisions,
                        onResolve = { row, request ->
                            graph.forYouRepo.resolveScheduleDecision(companyId, row.id, request)
                            refreshKey++
                            if (request.action == "cancelled") offerUndo("calendarFeed.jobCancelled") { reopen(row.task.id) }
                        },
                        onOpenTask = actions.openTask,
                    )
                }),
                onRetryDecisions = if (scheduleDecisions is LoadState.Failed) ({ refreshKey++ }) else null,
                referral = {
                    ReferralAskCard(
                        moment = referralMoment.valueOrNull(),
                        referrals = referrals.valueOrNull(),
                        onAnswered = {
                            // It goes on the tap, and out of the cache too, so it doesn't
                            // come back for a moment the next time this screen opens.
                            graph.storeCache.put(CacheKeys.referralMoment(companyId), ReferralMoment())
                            coroutines.launch {
                                runCatching { graph.forYouRepo.dismissReferralAsk(companyId) }
                            }
                        },
                    )
                },
                modifier = Modifier.fillMaxSize(),
            )
            if (arranging) ArrangeSheet(arrangement, layoutFailed, onClose = { arranging = false })
            LayoutAnnouncement(announcement)
            AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
        }
    }
}

