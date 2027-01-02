package com.loonext.android

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import androidx.core.app.NotificationManagerCompat
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.loonext.android.core.auth.AppPrefs
import com.loonext.android.core.auth.AuthManager
import com.loonext.android.core.auth.SessionEnded
import com.loonext.android.core.auth.SessionStore
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.data.AiRepository
import com.loonext.android.core.data.ContactsRepository
import com.loonext.android.core.data.ForYouRepository
import com.loonext.android.core.data.InboxRepository
import com.loonext.android.core.data.MeRepository
import com.loonext.android.core.data.NotificationsRepository
import com.loonext.android.core.data.OfflineReadCache
import com.loonext.android.core.data.SearchRepository
import com.loonext.android.core.data.TasksRepository
import com.loonext.android.core.diag.Telemetry
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.UiLocale
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.ownership.ProofDesk
import com.loonext.android.core.net.ConnectionWatch
import com.loonext.android.core.realtime.RealtimeClient
import com.loonext.android.core.update.InstallUpdateWhenAway
import com.loonext.android.core.update.PlayUpdates
import com.loonext.android.core.update.UpdateRepository
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.discardAllCaptures
import com.loonext.android.features.contacts.MultipartClient
import com.loonext.android.features.tasks.TaskListFilters
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.features.tasks.TextQuestion
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.tasks.startingFilters
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.Outbox
import com.loonext.android.features.thread.OutboxCoordinator
import com.loonext.android.features.thread.OutboxWork
import com.loonext.android.features.thread.QueuedKind
import com.loonext.android.features.thread.QueuedSend
import com.loonext.android.push.APP_ORIGIN
import com.loonext.android.push.ChannelIds
import com.loonext.android.push.PushContent
import com.loonext.android.push.PushHooks
import com.loonext.android.push.outboxNoticeTag
import com.loonext.android.push.postPushNotification
import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import com.loonext.android.telephony.SoftphoneManager

/**
 * Hand-rolled object graph — the app is one process with one composition
 * root; a DI framework would be ceremony without payoff at this size.
 */
class AppGraph(
    private val app: Application,
    /**
     * #593 — the two base URLs, injectable, defaulting to the build's own.
     *
     * Production passes nothing and gets `BuildConfig`, so no shipped behaviour depends
     * on this. It exists because the handover funnel decides where six typed digits are
     * CHECKED — our API for a code we emailed, Supabase for either authenticator demand
     * — and until now that property was pinned only by a lint reading the source text.
     * A lint cannot assert the thing that matters, which is that no request our own
     * server receives ever contains those digits. Asserting that needs the funnel
     * pointed at two servers a test can read, and this is the smallest seam that allows
     * it.
     *
     * Getting the destination wrong is a hard lockout: an owner reads a correct code off
     * their authenticator and is told it did not work, every time.
     */
    val supabaseUrl: String = BuildConfig.SUPABASE_URL,
    private val apiUrl: String = BuildConfig.API_URL,
    sessionPreferences: DataStore<Preferences>? = null,
) {
    /**
     * #168A: without a CoroutineExceptionHandler, ONE uncaught exception in
     * any child coroutine reaches the default handler and Android kills the
     * process (SupervisorJob only isolates siblings — it does not swallow).
     * The handler reports the failure to PostHog and the app lives on.
     */
    val appScope = CoroutineScope(
        SupervisorJob() + Dispatchers.Default +
            CoroutineExceptionHandler { _, error ->
                Telemetry.captureNonFatal("app", error)
            },
    )

    val connectionWatch by lazy { ConnectionWatch(app, appScope) }

    /** #724: what just happened to a task, shown by one host at the app root. */
    val taskNotices = MutableSharedFlow<TaskNotice>(extraBufferCapacity = 4)

    /** D317: whether to text the customers a change concerns. The same host asks it. */
    val textQuestion = TextQuestion()

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        // Sends are SYNCHRONOUS through Telnyx server-side; allow the carrier
        // round trip before declaring failure.
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .pingInterval(30, TimeUnit.SECONDS) // realtime websocket keep-alive
        .build()

    private val offlineReads = OfflineReadCache(app.noBackupFilesDir.resolve("offline-reads"))
    val sessionStore = SessionStore(
        app,
        discardOfflineReads = offlineReads::clear,
        preferences = sessionPreferences,
    )
    val prefs = AppPrefs(app)
    val supabaseAuth = SupabaseAuth(
        client = http,
        supabaseUrl = supabaseUrl,
        publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY,
    )
    val api: ApiClient = ApiClient(
        http = http,
        baseUrl = apiUrl,
        sessionStore = sessionStore,
        supabaseAuth = supabaseAuth,
        offlineReads = offlineReads,
        isOffline = { connectionWatch.offline.value },
        savedTicks = { outbox.savedTicks() },
        proofs = ProofDesk(appScope),
    )
    /**
     * #339: the public update policy. Its own client-free repository on
     * purpose — see UpdateRepository for why it must not ride ApiClient.
     */
    val updates = UpdateRepository(http = http, baseUrl = apiUrl)
    val playUpdates by lazy {
        PlayUpdates(AppUpdateManagerFactory.create(app), { prefs.updateDismissedAt.first() }, prefs::setUpdateDismissedAt)
    }
    val authManager = AuthManager(supabaseAuth, sessionStore, prefs)
    /**
     * #289: is a call live on this device right now?
     *
     * Read through [SoftphoneManager.peek] rather than a held reference because
     * the softphone is built lazily by whatever screen needs it first, and the
     * realtime lifecycle must not be the thing that forces it into existence —
     * a phone that has never made a call should not spin up a softphone to find
     * out that it has no call.
     *
     * No softphone means no call, which is the honest answer and the safe one:
     * the socket drops, and an incoming call still arrives by push.
     */
    fun callActive(): Boolean =
        SoftphoneManager.peek()?.state?.value?.activeId != null

    val realtime = RealtimeClient(
        http = http,
        supabaseUrl = supabaseUrl,
        publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY,
        scope = appScope,
    )

    /** Device push registration (#156) — no-ops until Firebase is configured. */
    val pushRegistrar by lazy { com.loonext.android.push.PushRegistrar(app, api) }

    /**
     * #176: process-lifetime render cache. Screens read through
     * rememberCacheFirst so navigation always paints instantly from here;
     * cleared in [AuthManager.signOut] via the hook below.
     */
    val storeCache = com.loonext.android.core.data.StoreCache()

    /**
     * #201: process-lifetime mark-read guards for the notifications badge.
     * They must outlive NotificationsScreen's composition (the tap that marks
     * a row read also navigates away), so they live here beside the cache
     * whose CacheKeys.unreadNotifications writes they gate.
     */
    val notificationsReadState =
        com.loonext.android.features.notifications.NotificationsReadState()

    val meRepo = MeRepository(api)
    // #496: the boot path asks whether this session has satisfied two-factor,
    // so the repository that answers cannot live only inside the settings tree.
    val settingsRepo = SettingsRepository(api)
    val forYouRepo = ForYouRepository(api)
    val inboxRepo = InboxRepository(api)
    val tasksRepo = TasksRepository(api)
    val contactsRepo = ContactsRepository(api)
    val notificationsRepo = NotificationsRepository(api)
    val searchRepo = SearchRepository(api)
    internal val myDay = com.loonext.android.features.tasks.MyDay(api)
    val outbox: OutboxCoordinator = OutboxCoordinator(
        store = Outbox(app),
        repository = MessagingRepository(api),
        tasks = TaskMutations(api),
        files = MultipartClient(api, apiUrl),
        activeUserId = { sessionStore.current()?.userId },
        locale = ::outboxLocale,
        notice = ::showOutboxNotice,
    )

    /**
     * #214 AI task enrichment + the per-company opt-in. Singleton so its
     * per-(company, message) enrichment session cache is process-lifetime — a
     * make-task sheet reopened for the same message reuses the suggestion
     * instead of spending another AI call.
     */
    val aiRepo = AiRepository(api)

    /**
     * #183 part 3: the "Call with Loonext" deep-link bus. A tap on that row in
     * the system Contacts app lands in MainActivity, which resolves the number
     * and publishes it here; CallsScreen consumes it to open the dialer
     * prefilled. (The "Text with Loonext" twin routes through a Compose overlay,
     * not this bus.)
     */
    val pendingDial = MutableStateFlow<String?>(null)

    /**
     * #725: a setting's "See them" link publishes the reason here; MainActivity
     * switches to the Calls tab and CallsScreen narrows the log to it.
     */
    val pendingCallReason = MutableStateFlow<String?>(null)

    /**
     * #183 part 3: create the device-side Connected-Apps account (idempotent)
     * and kick a sync so the "Call/Text with Loonext" rows get written. Called
     * once the user grants contacts access at the dialer. Silent if the platform
     * refuses the account or contacts write permission is absent (the sync then
     * no-ops until it is granted).
     */
    fun enableContactsIntegration() {
        runCatching {
            val accounts = android.accounts.AccountManager.get(app)
            if (com.loonext.android.features.contacts.sync.LoonextContactsAccount.ensure(accounts)) {
                com.loonext.android.features.contacts.sync.LoonextContactsAccount.requestSync()
            }
        }
    }

    init {
        // #330: registered on SessionEnded rather than on the Sign out button, so a
        // session the SERVER ended clears the same things. An owner signing a
        // departed tech's phone out (#236) used to drop only the token, leaving every
        // cached conversation and unread count on a phone the company cannot ask
        // back — which is the case that matters once somebody has actually left.
        SessionEnded.onEnded {
            storeCache.clear()
            textQuestion.close()
            notificationsReadState.clear()
            realtime.disconnect()
            SoftphoneManager.peek()?.stop()
            // #183 part 3: tear down the Connected-Apps account so the
            // "Call/Text with Loonext" rows leave with the session.
            runCatching {
                com.loonext.android.features.contacts.sync.LoonextContactsAccount
                    .remove(android.accounts.AccountManager.get(app))
            }
            appScope.launch { clearLeftovers() }
        }
        // #176 warmer: the moment a company is active, prime every tab's
        // default query so even the first tap after launch paints instantly.
        appScope.launch {
            prefs.activeCompanyId
                .distinctUntilChanged()
                .collect { companyId ->
                    if (companyId != null) {
                        // #195 F8: a process started by an FCM call wake must not
                        // race ten prefetches against the token mint / ring-me —
                        // the telephony client is isolated too, but on a cold cell
                        // socket the radio itself is the contended resource.
                        val sinceWake = System.currentTimeMillis() -
                            com.loonext.android.push.PushHooks.lastCallWakeAtMs
                        if (sinceWake in 0..8_000) {
                            com.loonext.android.core.diag.CallFlowLog.log(
                                "warm",
                                "call-wake start - cache warm deferred 8s",
                            )
                            kotlinx.coroutines.delay(8_000)
                        }
                        runCatching {
                            com.loonext.android.features.shell.warmStoreCache(
                                this@AppGraph, companyId,
                                sessionStore.current()?.userId?.let { startingFilters(app, companyId, it) } ?: TaskListFilters(),
                            )
                        }
                    }
                }
        }
        // Realtime channels authorize with the Supabase JWT — keep it fresh.
        appScope.launch {
            api.tokenRefreshed.collect { token -> realtime.setAuth(token) }
        }
    }

    /** What a signed-in person leaves on the phone, apart from the session itself. */
    private suspend fun clearLeftovers() {
        runCatching { OutboxWork.cancel(app) }
        runCatching { ComposerDrafts(app).clearAll() }
        runCatching { outbox.store.clear() }
        runCatching { discardAllCaptures(app) }
        runCatching { NotificationManagerCompat.from(app).cancelAll() }
        runCatching { pushRegistrar.forget() }
    }

    /** The phone can stop the app between the end of a session and [clearLeftovers]. */
    internal fun clearLeftoversWhenSignedOut(): Job = appScope.launch {
        val signedOut = runCatching { sessionStore.current() == null }.getOrDefault(false)
        if (signedOut) clearLeftovers()
    }

    internal fun startOutbox() {
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) = flushOutbox()
        })
        val connectivity = app.getSystemService(ConnectivityManager::class.java)
        runCatching {
            connectivity?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = flushOutbox()
            })
        }
        appScope.launch {
            outbox.store.pruneMedia()
            var previous = emptySet<String>()
            combine(outbox.rows, sessionStore.session) { rows, session ->
                rows.asSequence().filter { row ->
                    session != null && !row.blocked &&
                        (row.ownerUserId == null || row.ownerUserId == session.userId)
                }.map { it.localId }.toSet()
            }.distinctUntilChanged().collect { pending ->
                if ((pending - previous).isNotEmpty()) OutboxWork.enqueue(app)
                previous = pending
            }
        }
    }

    fun flushOutbox() {
        appScope.launch { outbox.flush() }
    }

    private suspend fun outboxLocale(): String =
        UiLocale.resolve(prefs.uiLocale.first(), UiLocale.deviceTag(), prefs.workspaceLocale.first())

    private fun noticeTag(row: QueuedSend): String = outboxNoticeTag(row.conversationId.ifEmpty { row.taskId ?: row.localId })

    private suspend fun showOutboxNotice(row: QueuedSend) {
        val inThread = row.conversationId.isNotEmpty() && row.taskId == null
        if (inThread && PushHooks.foregroundConversationId == row.conversationId) return
        val locale = outboxLocale()
        val link = Uri.parse(APP_ORIGIN).buildUpon()
            .appendPath(if (inThread || row.kind == QueuedKind.FIRST_TEXT) "inbox" else "tasks")
            .apply { (if (inThread) row.conversationId else row.taskId)?.let(::appendPath) }
            .build()
        val (title, body) = when (row.kind) {
            QueuedKind.TEXT -> "thread.outboxNotSent" to "thread.outboxNoticeBody"
            QueuedKind.NOTE -> "thread.outboxNoteNotSaved" to "thread.outboxNoteNoticeBody"
            QueuedKind.FIRST_TEXT -> "thread.outboxNotSent" to "thread.outboxFirstTextNoticeBody"
            QueuedKind.TASK -> "thread.outboxTaskNotAdded" to "thread.outboxTaskNoticeBody"
            QueuedKind.DONE, QueuedKind.CHECKLIST -> "thread.outboxTickNotSaved" to "thread.outboxTickNoticeBody"
        }
        runCatching {
            postPushNotification(app, PushContent(
                kind = null,
                title = AppStrings.translate(locale, title),
                body = AppStrings.translate(locale, body),
                url = link.toString(),
                tag = noticeTag(row),
                channelId = ChannelIds.MESSAGES,
            ), onlyAlertOnce = true)
        }
    }
}

class LoonextApp : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        // D146: PostHog's crash handler first, before any other code can throw.
        Telemetry.setup(this)
        // D147: crash stacks and call traces an earlier build kept on the
        // device. PostHog and logcat hold them now, so nothing reads these.
        File(filesDir, "crash-reports").deleteRecursively()
        File(filesDir, "diag").deleteRecursively()
        graph = AppGraph(this)
        com.loonext.android.push.ensureChannels(this)
        graph.clearLeftoversWhenSignedOut()
        graph.startOutbox()
        ProcessLifecycleOwner.get().lifecycle.addObserver(InstallUpdateWhenAway(this, graph.playUpdates))
    }
}
