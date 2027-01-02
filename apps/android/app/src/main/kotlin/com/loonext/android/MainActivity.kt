package com.loonext.android

import com.loonext.android.features.foryou.needsYou
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.IconSize
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.ContactsContract
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import com.loonext.android.features.security.AppLockGate
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.windowsizeclass.calculateWindowSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.diag.isTestPhone
import com.loonext.android.core.i18n.AppAccessibilityLanguage
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.UiLocale
import com.loonext.android.core.i18n.rememberReaderLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.asRecordId
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.update.UpdateNotice
import com.loonext.android.core.update.Updates
import com.loonext.android.features.contacts.showContactTrashUndo
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.features.auth.AuthCallbacks
import com.loonext.android.features.auth.AuthFlow
import com.loonext.android.features.auth.AuthViewModel
import com.loonext.android.features.auth.OAUTH_REDIRECT_HOST
import com.loonext.android.features.auth.OAUTH_REDIRECT_SCHEME
import com.loonext.android.features.calls.CallDetailScreen
import com.loonext.android.features.calls.CallsOverlay
import com.loonext.android.features.compose.IncomingShare
import com.loonext.android.features.compose.NewConversationScreen
import com.loonext.android.features.compose.ShareTargetSheet
import com.loonext.android.features.compose.incomingShareFrom
import com.loonext.android.features.contacts.ContactDetailScreen
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.contacts.sync.ContactsActionKind
import com.loonext.android.features.contacts.sync.contactsActionKind
import com.loonext.android.features.inbox.InboundMessageToastHost
import com.loonext.android.features.inbox.InboxDestination
import com.loonext.android.features.notifications.NotificationsScreen
import com.loonext.android.features.onboarding.MemberOrientation
import com.loonext.android.features.onboarding.MicrophoneAsk
import com.loonext.android.features.onboarding.NotificationPrimer
import com.loonext.android.features.onboarding.shouldShowOrientation
import com.loonext.android.features.settings.ProofPrompt
import com.loonext.android.features.settings.RegistrationScreen
import com.loonext.android.features.settings.LEAD_SOURCES_ANCHOR
import com.loonext.android.features.settings.NEEDS_YOU_ANCHOR
import com.loonext.android.features.settings.SettingsHome
import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.features.settings.TrashScreen
import com.loonext.android.features.setup.Setup
import com.loonext.android.ui.common.LocalOpenTrash
import com.loonext.android.features.shell.AccountSheet
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.NumberNeedsYouBanner
import com.loonext.android.features.shell.PAYMENT_FAILED
import com.loonext.android.features.shell.whatNeedsYou
import com.loonext.android.features.auth.MfaGate
import com.loonext.android.features.auth.NewPasswordScreen
import com.loonext.android.features.shell.RootState
import com.loonext.android.features.shell.RootViewModel
import com.loonext.android.features.shell.ShellContent
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.readShellData
import com.loonext.android.features.shell.selectedPhoneLine
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.features.shell.WorkspaceMenu
import com.loonext.android.features.tasks.ASSIGNEE_ME
import com.loonext.android.features.tasks.TaskNoticeHost
import com.loonext.android.features.tasks.TaskDetailScreen
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.tasks.TasksStart
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.ThreadScreen
import com.loonext.android.push.APP_HOST
import com.loonext.android.push.CALLBACK_PATTERN
import com.loonext.android.push.PushHooks
import com.loonext.android.push.clearConversationNotifications
import com.loonext.android.push.settingIn
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.LocalNoticeFloor
import com.loonext.android.ui.common.LocalWindowSizeClass
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.NoticeFloor
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.aboveNoticeFloor
import com.loonext.android.ui.common.contentMaxWidth
import com.loonext.android.ui.common.imeHost
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.ZonedDateTime
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import com.loonext.android.ui.common.ConnectionNotice
import com.loonext.android.ui.common.asButton
import com.loonext.android.ui.common.noticeHost

/** A navigation request parsed from a notification tap / app-link intent. */
sealed interface DeepLink {
    /** [taskId] rides along on a task reminder, whose link opens the job over
     *  the customer's thread. */
    data class Thread(
        val conversationId: String,
        val taskId: String? = null,
        /** #718: the thread opens at this message, loaded and highlighted. */
        val messageId: String? = null,
    ) : DeepLink

    /** A task with no thread behind it: its own page carries the same panel. */
    data class Task(val taskId: String) : DeepLink

    /**
     * The calls surface. [sessionId] rides the `?call=<session>` query
     * param (calls-v3 §10.2/§10.3): a notification tap that carries a session
     * runs the SAME wake sequence a `kind:'call'` push would — register,
     * read `/state`, ring-me — so the tray-fallback / cold-process tap lands
     * in ring-me instead of an empty calls list (the pre-v3 build DROPPED the
     * param, §17.7; that was scenario 2's dead end).
     */
    data class Calls(val sessionId: String? = null, val transferId: String? = null) : DeepLink

    data object Inbox : DeepLink
    /** What is assigned to the reader, for a notice about several at once. */
    data class MyInbox(val lineId: String? = null) : DeepLink
    data object Tasks : DeepLink
    data object MyTasks : DeepLink
    data class Planner(val day: LocalDate? = null) : DeepLink
    data object ForYou : DeepLink

    /**
     * #523: a settings screen the server pointed somebody at. [section] is null
     * for the hub — see [settingsSectionFor] for why an unrecognised one lands
     * there rather than nowhere.
     */
    data class Settings(val section: SettingsSection? = null, val anchor: String? = null) : DeepLink

    /**
     * #183 part 3 (Connected Apps): "Call with Loonext" on a system-Contacts
     * contact — open the dialer prefilled with [number] on the Calls tab.
     */
    data class Dial(val number: String, val companyId: String? = null, val userId: String? = null) : DeepLink

    /**
     * #183 part 3 (Connected Apps): "Text with Loonext" on a system-Contacts
     * contact — open the composer prefilled with [number].
     */
    data class ComposeTo(val number: String) : DeepLink
    data class ShareTo(val payload: IncomingShare) : DeepLink
}

/**
 * Which surface a notification-tap URL opens. Split from the Uri so it can be
 * exercised without the Android framework: every push the server sends lands
 * here, and a link that resolves to nothing is a tap that appears to do
 * nothing at all.
 */
fun deepLinkFor(
    segments: List<String>,
    taskParam: String? = null,
    callParam: String? = null,
    messageParam: String? = null,
    transferParam: String? = null,
    assigneeParam: String? = null,
    dayParam: String? = null,
    lineParam: String? = null,
    fragment: String? = null,
): DeepLink? = when {
    segments.size >= 2 && (segments[0] == "inbox" || segments[0] == "conversations") -> {
        // A task reminder links to the JOB over its customer's thread, so the
        // query decides what opens on top. Reading only the path left the
        // reader in the thread with the address and checklist still a search
        // away, which is what the link exists to save them.
        val conversationId = segments[1].asRecordId()
        if (conversationId == null) {
            DeepLink.Inbox
        } else {
            DeepLink.Thread(conversationId, taskParam.asRecordId(), messageParam.asRecordId())
        }
    }

    segments.firstOrNull() == "inbox" ->
        if (assigneeParam == ASSIGNEE_ME) DeepLink.MyInbox(lineParam.asRecordId()) else DeepLink.Inbox
    segments == listOf("tasks", "planner") ->
        DeepLink.Planner(dayParam?.let { runCatching { LocalDate.parse(it) }.getOrNull() })
    segments.firstOrNull() == "tasks" -> {
        val taskId = (segments.getOrNull(1) ?: taskParam).asRecordId()
        when {
            taskId != null -> DeepLink.Task(taskId)
            assigneeParam == ASSIGNEE_ME -> DeepLink.MyTasks
            else -> DeepLink.Tasks
        }
    }

    // #336: a call now has an address, so `/calls/<session>` is a real link
    // somebody can be handed. The PATH wins over the `?call=` param: the query
    // form is the ring-wake link a push sends, and a path segment is only ever
    // present when a human followed a permalink to one specific call.
    //
    // Before this, `/calls/<session>` matched here and then read only the
    // query — so a permalink resolved to the empty calls list, which is the
    // "tap appears to do nothing" this function exists to prevent.
    segments.firstOrNull() == "calls" -> {
        val fromPath = segments.getOrNull(1)?.takeIf { it.isNotBlank() }
        val sessionId = (fromPath ?: callParam).asRecordId()
        DeepLink.Calls(
            sessionId,
            transferParam.asRecordId()?.takeIf { segments.size == 1 && sessionId != null },
        )
    }

    // #523: four server pushes point at `/settings/billing` — the #523 hold,
    // the cancellation notice and both grace warnings — and every one of them
    // resolved to null here, so tapping any of them opened the inbox. The hold
    // notice is the one that makes it a defect rather than an untidiness: its
    // whole body is "open Loonext to see which number, and how to bring it
    // back", and the screen it names was two navigations away from where the
    // tap landed.
    segments.firstOrNull() == "settings" ->
        DeepLink.Settings(settingsSectionFor(segments.getOrNull(1)), settingIn(fragment))

    segments.firstOrNull() == "for-you" -> DeepLink.ForYou

    else -> null
}

/**
 * Which settings section a `/settings/<slug>` link opens.
 *
 * THE SLUGS ARE THE WEB'S ROUTE FOLDERS, not a vocabulary invented here. The
 * server builds these links out of `APP_ORIGIN`, so what it can send is exactly
 * what exists under `apps/web/src/app/(app)/settings/` — and [DeepLinkTest]
 * checks each one against that directory, so a web rename fails a Kotlin test
 * instead of quietly becoming a tap that goes to the wrong screen.
 *
 * AN UNRECOGNISED SLUG OPENS THE HUB rather than resolving to nothing, and that
 * is a deliberate change to the "resolves to nothing rather than guessing" rule
 * one line above. It is not a guess: every one of these links IS a settings
 * link, so the hub is a true answer to it, one tap from the section and with the
 * section list in front of the reader. Nothing is the alternative, and nothing
 * means the inbox — a screen with no relationship to what the notification said.
 * The same reasoning `parsePush` gives for an unknown `kind`: a slug this build
 * does not know is a newer server, not a bad link.
 */
fun settingsSectionFor(slug: String?): SettingsSection? = when (slug?.trim()) {
    "billing" -> SettingsSection.Billing
    // #224: the URL Stripe's hosted onboarding returns to is
    // `${APP_ORIGIN}/settings/payments` (apps/api/src/billing/connect.ts), so
    // an owner who finished the flow on this phone comes back through an app
    // link. Landing them on the hub would make them go looking for the screen
    // they were just on.
    "payments" -> SettingsSection.Payments
    "numbers" -> SettingsSection.Numbers
    "blocked-numbers" -> SettingsSection.BlockedNumbers
    "audit-log" -> SettingsSection.AuditLog
    "usage" -> SettingsSection.Usage
    "team" -> SettingsSection.Team
    "workspace" -> SettingsSection.Workspace
    "templates" -> SettingsSection.Templates
    "notifications" -> SettingsSection.Notifications
    "devices" -> SettingsSection.Devices
    "help" -> SettingsSection.Help
    "ai" -> SettingsSection.Ai
    "whats-new" -> SettingsSection.WhatsNew
    // Account was called Profile, and older links still say so.
    "account", "profile" -> SettingsSection.Account
    "business-hours" -> SettingsSection.Hours
    // The away reply had a page of its own before it joined the automatic texts.
    "automatic-texts", "away-reply" -> SettingsSection.AutomaticTexts
    "missed-calls" -> SettingsSection.Calling
    else -> null
}

/** Notification-tap URLs: https://app.loonext.com/inbox/{id} or /calls?call=… */
internal fun parseDeepLink(uri: Uri?): DeepLink? {
    uri ?: return null
    // Every VIEW intent the app receives reaches here, including ones carrying
    // an opaque uri (no authority, so no path and no query). Asking such a uri
    // for a query parameter throws, and an app link is always hierarchical, so
    // there is nothing here to read anyway.
    if (uri.isOpaque || uri.scheme != "https" || uri.authority != APP_HOST) return null
    if (uri.pathSegments == listOf("calls")) {
        val number = uri.getQueryParameter("dial")
        val company = uri.getQueryParameter("workspace").asRecordId()
        val member = uri.getQueryParameter("member").asRecordId()
        if (number != null && CALLBACK_PATTERN.matches(number) && company != null && member != null) {
            return DeepLink.Dial(number, company, member)
        }
    }
    return deepLinkFor(
        uri.pathSegments,
        taskParam = uri.getQueryParameter("task"),
        callParam = uri.getQueryParameter("call"),
        messageParam = uri.getQueryParameter("message"),
        transferParam = uri.getQueryParameter("transfer"),
        assigneeParam = uri.getQueryParameter("assignee"),
        dayParam = uri.getQueryParameter("day"),
        lineParam = uri.getQueryParameter("line"),
        fragment = uri.fragment,
    )
}

/**
 * #330: a [FragmentActivity] rather than a [ComponentActivity], and the one-word
 * change is load-bearing. `androidx.biometric.BiometricPrompt` hosts its sheet in
 * a fragment and takes a `FragmentActivity` — with a `ComponentActivity` the cast
 * in `AppLockGate` is always null, so the app lock would draw and never open.
 * Caught by reading the class rather than by a tester holding a phone.
 *
 * `FragmentActivity` IS a `ComponentActivity`, so `setContent`, the activity-result
 * APIs and everything else here are untouched; it needs no AppCompat theme.
 */
class MainActivity : FragmentActivity() {
    /** Latest unconsumed deep link; the Ready shell consumes and clears it. */
    private val deepLinks = MutableStateFlow<DeepLink?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) {
            parseDeepLink(intent?.data)?.let { deepLinks.value = it }
            runCatching { incomingShareFrom(intent) }.getOrNull()?.let { deepLinks.value = DeepLink.ShareTo(it) }
            // #183 part 3: a "Call/Text with Loonext" tap arrives as a VIEW intent
            // on the tapped contact data row — resolve it to a Dial/ComposeTo link.
            parseContactsActionIntent(intent)?.let { deepLinks.value = it }
            // OAuth redirect (#166) — buffered until AuthFlow mounts on cold start.
            intent?.data?.takeIf { it.scheme == OAUTH_REDIRECT_SCHEME && it.host == OAUTH_REDIRECT_HOST }
                ?.let(AuthCallbacks::deliver)
        }
        val graph = (application as LoonextApp).graph
        setContent {
            val themePref by graph.prefs.theme
                .collectAsStateWithLifecycle(initialValue = "system")
            val darkTheme = when (themePref) {
                "light" -> false
                "dark" -> true
                else -> isSystemInDarkTheme()
            }
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView)
                    .isAppearanceLightStatusBars = !darkTheme
            }
            // #180: compute the WindowSizeClass ONCE at the top and thread it
            // down via LocalWindowSizeClass, so every surface (tabs, sheets,
            // dialogs, the in-call screen) can adapt its vertical rhythm and
            // max width to a square cover display, a foldable, or a tablet.
            val windowSizeClass = calculateWindowSizeClass(this)
            // #228: the language every screen below reads, decided ONCE here.
            //
            // The two server-side halves come from the prefs mirror rather than
            // from /v1/me directly, and that is the whole reason the mirror
            // exists: this composes on the first frame of a cold start, minutes
            // of a bad connection before the shell is Ready, and a French crew
            // should not watch the app be English until then. RootViewModel
            // rewrites both from every /v1/me, so the mirror is never the
            // authority — only the fast answer.
            //
            val appLocale = rememberReaderLocale(graph.prefs)
            LaunchedEffect(graph) {
                graph.prefs.uiLocale.distinctUntilChanged().collect {
                    UiLocale.applyPlatformPreference(this@MainActivity, it)
                }
            }
            // #720: dates drawn outside a composition read the same language.
            SideEffect { TimestampFormat.readerLocale = appLocale }
            /*
             * #228 — the notification channels, in the language actually chosen.
             *
             * `LoonextApp` registers them at process start, before DataStore has
             * been read, so the only language available there is the device's.
             * Once the member's own preference resolves, re-registering updates
             * each channel's name and description in place — Android keys on the
             * id, and an importance the member has since changed stays theirs.
             *
             * Keyed on the locale so this is one call per language change rather
             * than one per recomposition.
             */
            LaunchedEffect(appLocale) {
                com.loonext.android.push.ensureChannels(this@MainActivity, appLocale)
            }
            LoonextTheme(darkTheme = darkTheme) {
                CompositionLocalProvider(
                    LocalWindowSizeClass provides windowSizeClass,
                    // ABOVE AppLockGate, not inside it: the lock screen is the
                    // first thing a returning member sees, and an English wall in
                    // front of a French app is the one screen nobody can navigate
                    // past to fix.
                    LocalAppLocale provides appLocale,
                ) {
                    AppAccessibilityLanguage(appLocale) {
                        // #330: OUTSIDE Root, so a locked app does not compose the
                        // inbox at all rather than covering it. A scrim is one
                        // screenshot away from being nothing.
                        //
                        // #581: this placement buys nothing against the RECENTS
                        // thumbnail, which it used to claim. That picture is taken on
                        // the way out, while the app is unlocked and composing the
                        // inbox — the gate turns the card off itself instead.
                        AppLockGate(graph.prefs) {
                            Root(graph, deepLinks)
                            // #339: a full stop, only below the server-set floor (D71).
                            // Last in the stack so it genuinely covers everything.
                            Updates(graph.updates, graph.playUpdates)
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        parseDeepLink(intent.data)?.let { deepLinks.value = it }
        runCatching { incomingShareFrom(intent) }.getOrNull()?.let { deepLinks.value = DeepLink.ShareTo(it) }
        parseContactsActionIntent(intent)?.let { deepLinks.value = it }
        intent.data?.takeIf { it.scheme == OAUTH_REDIRECT_SCHEME && it.host == OAUTH_REDIRECT_HOST }
            ?.let(AuthCallbacks::deliver)
    }

    /**
     * #183 part 3: resolve a Connected-Apps VIEW intent (fired when the user taps
     * "Call/Text with Loonext" on a contact) into a deep link. The intent's type
     * is our custom row MIME type and its data is the tapped ContactsContract
     * data row; DATA1 holds the E.164 number the sync adapter wrote. Reading the
     * row needs READ_CONTACTS — by the time these rows are tappable the user has
     * granted it; a denial degrades to null (no crash, nothing opens).
     */
    private fun parseContactsActionIntent(intent: Intent?): DeepLink? {
        intent ?: return null
        if (intent.action != Intent.ACTION_VIEW) return null
        val kind = contactsActionKind(intent.type, packageName) ?: return null
        val data = intent.data?.takeIf {
            it.scheme == ContentResolver.SCHEME_CONTENT && it.authority == ContactsContract.AUTHORITY
        } ?: return null
        val number = runCatching {
            contentResolver.query(
                data, arrayOf(ContactsContract.Data.DATA1), null, null, null,
            )?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        }.getOrNull()?.takeIf(CALLBACK_PATTERN::matches) ?: return null
        return when (kind) {
            ContactsActionKind.CALL -> DeepLink.Dial(number)
            ContactsActionKind.TEXT -> DeepLink.ComposeTo(number)
        }
    }
}

/** ViewModel factory over the hand-rolled graph. */
private class GraphVmFactory(private val graph: AppGraph, private val testPhone: Boolean) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = when (modelClass) {
        RootViewModel::class.java -> RootViewModel(graph) as T
        AuthViewModel::class.java -> AuthViewModel(graph.authManager, testPhone) as T
        else -> throw IllegalArgumentException("Unknown ViewModel: $modelClass")
    }
}

@Composable
private fun Root(graph: AppGraph, deepLinks: MutableStateFlow<DeepLink?>) {
    val context = LocalContext.current
    val factory = remember(graph) { GraphVmFactory(graph, isTestPhone(context)) }
    val root: RootViewModel = viewModel(factory = factory)
    val state by root.state.collectAsStateWithLifecycle()
    var paidCompanyId by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(state) {
        (state as? RootState.NeedsCheckout)?.let { paidCompanyId = it.companyId }
    }

    val choosingPassword by graph.authManager.choosingPassword.collectAsStateWithLifecycle()
    if (choosingPassword && (state is RootState.Ready || state is RootState.NeedsSetup)) {
        PreShellHost {
            NewPasswordScreen(
                graph = graph,
                onDone = graph.authManager::doneChoosingPassword,
                onSignOut = root::signOut,
            )
        }
        return
    }

    when (val current = state) {
        RootState.Loading -> PreShellHost { CenteredLoading() }
        RootState.SignedOut -> PreShellHost {
            val auth: AuthViewModel = viewModel(factory = factory)
            AuthFlow(auth)
        }

        is RootState.NeedsSetup -> PreShellHost {
            Setup(
                repo = graph.settingsRepo,
                state = current,
                onWorkspaceMade = root::openNewWorkspace,
                onJoin = root::join,
                onReopen = { companyId ->
                    root.reopen(companyId) { deepLinks.value = DeepLink.Settings(SettingsSection.Billing) }
                },
                onRecheck = root::recheck,
                onRefresh = root::retry,
                onSignOut = root::signOut,
            )
        }

        // #496/#314: the two-factor wall. Rendered as the whole screen rather
        // than over the shell — there is no shell yet, because every
        // company-scoped read behind it is being refused.
        is RootState.NeedsMfa -> PreShellHost {
            val session by graph.sessionStore.session.collectAsStateWithLifecycle(null)
            // Setting two-factor up takes an emailed code.
            ProofPrompt(graph, session?.userId.orEmpty()) {
                MfaGate(
                    graph = graph,
                    enrolmentRequired = current.enrolmentRequired,
                    onSatisfied = root::retry,
                    onSignOut = root::signOut,
                )
            }
        }

        is RootState.Failed -> PreShellHost {
            LoadError(current.message, onRetry = root::retry)
        }

        is RootState.Ready -> key(current.companyId) {
            ProofPrompt(graph, current.me.user_id) {
                ReadyShell(
                    graph, current.me, current.companyId, root, deepLinks,
                    staleWorkspace = current.stale,
                    justPaid = paidCompanyId == current.companyId,
                )
            }
        }
    }
}

/**
 * #199: the keyboard host for every NOT-Ready root state (auth, external
 * steps, failure). The #187 route host only covers pushed overlays inside
 * ReadyShell, so signed-out coverage used to be a per-screen convention
 * (AuthFlow's own imePadding) that a new form could silently forget. Now the
 * host pads the ime ONCE here - inset consumption makes any local imePadding
 * below a no-op - and carries the #199 debug guard. Ready is deliberately
 * NOT wrapped: the route host Surface and the shell pager own the keyboard
 * there, and an extra ime pad above them would stack onto the pager's
 * union-of-insets math (#172).
 */
@Composable
private fun PreShellHost(content: @Composable () -> Unit) {
    // #218: paint the Compose-theme background here. The window background
    // (android:windowBackground) is resolved by the SYSTEM dark/light config
    // (values-night), while LoonextTheme follows the user's app theme
    // preference — so when they disagree (e.g. device dark, app forced light)
    // a bare Box let the mismatched dark window bg show through under
    // light-mode dark ink text, and the signed-out auth/gate screens were
    // unreadable. A Surface with the themed background (as the Ready route
    // host already does) makes the pre-shell always match its own text colors.
    Surface(
        Modifier.fillMaxSize().imeHost("pre-shell"),
        color = MaterialTheme.colorScheme.background,
    ) { content() }
}

/**
 * Full-screen ROUTES layered over the tab shell as a STACK (state-based, no
 * NavHost). The architectural rule the founder mandated: the pill nav exists
 * ONLY on the four tab roots — ANYTHING pushed (thread, task, contact,
 * compose, notifications, settings) renders here, above the shell, so a
 * pushed surface with a visible nav bar is not constructible. The stack makes
 * task → conversation → back → task work with one BackHandler.
 */
@Serializable
private sealed interface Overlay {
    @Serializable
    data class Thread(
        val conversationId: String,
        /** Search-result jump target: scroll to + flash this message. */
        val highlightMessageId: String? = null,
        val findQuery: String? = null,
    ) : Overlay
    @Serializable
    data class Task(val taskId: String) : Overlay
    @Serializable
    data class Contact(val contactId: String) : Overlay

    /** #734: one call's own page, by carrier session id. */
    @Serializable
    data class Call(val sessionId: String) : Overlay
    @Serializable
    data class Compose(
        val prefillContactId: String?,
        /** #183 part 3: a raw number to seed the recipient with (a "Text with
         *  Loonext" tap on a device contact that has no app contact yet). */
        val prefillPhone: String? = null,
    ) : Overlay
    @Serializable
    data object Notifications : Overlay

    /** #735: the workspace Trash, with Restore and Delete forever. */
    @Serializable
    data object Trash : Overlay

    /** Registering the business with US carriers. */
    @Serializable
    data object Registration : Overlay

    /** [section] opens straight at one section, for a surface that is offering
     *  a specific setting as the fix for what the reader is looking at, and
     *  [anchor] scrolls to that setting. */
    @Serializable
    data class Settings(val section: SettingsSection? = null, val anchor: String? = null) : Overlay
}

private val OverlayStackSaver = Saver<SnapshotStateList<Overlay>, String>(
    save = { Json.encodeToString(it.toList()) },
    restore = { Json.decodeFromString<List<Overlay>>(it).toMutableStateList() },
)

@Composable
private fun ReadyShell(
    graph: AppGraph,
    me: Me,
    companyId: String,
    root: RootViewModel,
    deepLinks: MutableStateFlow<DeepLink?>,
    staleWorkspace: Boolean,
    /** Setup ended a moment ago, so what US carriers still need comes first. */
    justPaid: Boolean,
) {
    val context = LocalContext.current
    var sheetOpen by remember { mutableStateOf(false) }
    var sharePicker by remember(companyId) { mutableStateOf<IncomingShare?>(null) }
    var shareForThread by remember(companyId) { mutableStateOf<Pair<String, IncomingShare>?>(null) }
    /** The conversation that is about to open, and the work whose money it asks for (D338, D345). */
    var askForThread by remember(companyId) { mutableStateOf<Pair<String, PaymentPrefill>?>(null) }
    val offline by graph.connectionWatch.offline.collectAsStateWithLifecycle()
    val waitingToSend by remember(graph) { graph.outbox.rows.map { rows -> rows.any { !it.blocked } } }
        .collectAsStateWithLifecycle(initialValue = false)
    var tab by rememberSaveable { mutableStateOf(ShellTab.ForYou) }
    val linePreferences = remember(context) { context.getSharedPreferences("phone-line", 0) }
    val linePreferenceKey = "${me.user_id}/$companyId"
    var rememberedLineId by rememberSaveable(linePreferenceKey) {
        mutableStateOf(linePreferences.getString(linePreferenceKey, null))
    }
    fun selectLine(id: String?) {
        rememberedLineId = id
        linePreferences.edit().putString(linePreferenceKey, id).apply()
    }
    val routeStack = rememberSaveable(saver = OverlayStackSaver) {
        androidx.compose.runtime.mutableStateListOf<Overlay>().apply {
            if (justPaid && me.company?.registration?.completion_step != null) add(Overlay.Registration)
        }
    }
    fun push(route: Overlay) = routeStack.add(route)
    fun askForPayment(conversationId: String, about: PaymentPrefill) {
        askForThread = conversationId to about
        push(Overlay.Thread(conversationId))
    }
    fun openTrash() { if (routeStack.lastOrNull() !is Overlay.Trash) push(Overlay.Trash) }
    fun openDialer(number: String) {
        routeStack.clear()
        tab = ShellTab.Calls
        graph.pendingDial.value = number
    }
    var counts by remember(companyId) { mutableStateOf(ShellCounts()) }
    var countsKey by remember(companyId) { mutableIntStateOf(0) }
    fun pop() {
        val closed = routeStack.removeLastOrNull()
        if (closed is Overlay.Settings || closed is Overlay.Registration) countsKey++
    }
    // #508: the filter another surface has asked the inbox to land on, held
    // HERE rather than inside the inbox because the request outlives the tab
    // switch that carries it — For You sets it, the Inbox tab consumes it on
    // its first composition afterwards, whether or not it was ever composed
    // before. Not saveable: it is a command in flight, and a process death
    // mid-tap should restore the inbox somebody last had, not re-run a
    // navigation they no longer remember making.
    var inboxDestination by remember { mutableStateOf<InboxDestination?>(null) }
    var destinationSeq by remember { mutableLongStateOf(0L) }
    var tasksStart by remember { mutableStateOf<TasksStart?>(null) }
    /** Counts the links opened, so that what covers the app closes for the next one. */
    var linksOpened by remember { mutableIntStateOf(0) }
    var hydratedMe by remember(companyId) { mutableStateOf(me) }

    // #201: the avatar dot and the account sheet badge collect the SAME
    // cached predicate the notifications screen maintains
    // (CacheKeys.unreadNotifications), so an optimistic mark-read clears
    // every surface in the same frame. Mark endpoints broadcast no realtime
    // event, so a shell-local count could never learn about reads.
    val unreadNotifications by remember(companyId) {
        graph.storeCache.flowOf<Int>(CacheKeys.unreadNotifications(companyId))
    }.collectAsStateWithLifecycle()

    // #725: a setting's "See them" link publishes a reason; leave the settings
    // route and land on the Calls tab, which narrows its log and clears it.
    LaunchedEffect(Unit) {
        graph.pendingCallReason.collect { requested ->
            if (requested != null) {
                routeStack.clear()
                tab = ShellTab.Calls
            }
        }
    }

    // The thread the user is LOOKING at right now (tab-internal or overlay) —
    // suppresses the global inbound toast for that conversation (#165).
    var tabViewedConversation by remember { mutableStateOf<String?>(null) }
    val viewedConversation = when (val route = routeStack.lastOrNull()) {
        is Overlay.Thread -> route.conversationId
        null -> tabViewedConversation
        else -> null
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, viewedConversation) {
        val observer = LifecycleEventObserver { _, _ ->
            val foreground = viewedConversation.takeIf {
                lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
            }
            PushHooks.foregroundConversationId = foreground
            foreground?.let { clearConversationNotifications(context, it) }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            PushHooks.foregroundConversationId = null
        }
    }

    // The process-wide softphone. get() also INSTALLS the call-wake +
    // call-end push handlers (calls-v3 §10.2: SoftphoneManager's init is the
    // ONE installer — MainActivity's old overwrite, which referenced the
    // deleted StaleRing probe, is gone). The cold-process wake path lives in
    // LoonextMessagingService for FCM-woken processes with no UI.
    val softphone = remember(context) {
        SoftphoneManager.get(context.applicationContext, graph.api)
    }
    val appLocale = LocalAppLocale.current
    val contactTrash = remember(companyId) { SnackbarHostState() }
    val contactNoticeScope = rememberCoroutineScope()
    LaunchedEffect(appLocale) {
        softphone.setReaderLocale(appLocale)
    }

    // Session-scoped device wiring: push registration (no-op without Firebase
    // config) + softphone ring-registration.
    LaunchedEffect(companyId, hydratedMe.display_name) {
        runCatching { graph.pushRegistrar.register(companyId) }
        runCatching {
            softphone.start(companyId, callerIdName = hydratedMe.display_name)
        }
    }

    // Notification taps / app links.
    LaunchedEffect(companyId) {
        deepLinks.collect { link ->
            if (link != null) linksOpened++
            when (link) {
                is DeepLink.Thread -> {
                    push(Overlay.Thread(link.conversationId, link.messageId))
                    link.taskId?.let { push(Overlay.Task(it)) }
                }

                is DeepLink.Task -> push(Overlay.Task(link.taskId))
                is DeepLink.Calls -> {
                    // Calls is a single surface: the pager tab (#203). A
                    // pushed duplicate would mean two live CallsScreens, so
                    // the link clears any overlays and lands on the tab.
                    routeStack.clear()
                    tab = ShellTab.Calls
                    // §10.2/§10.3: a tap that carries the session runs the
                    // wake sequence (register → /state → ring-me), same as a
                    // `kind:'call'` push — the tray-fallback / cold-start join.
                    link.sessionId?.let { session ->
                        graph.appScope.launch {
                            runCatching { softphone.onIncomingCallPush(session, transferId = link.transferId) }
                        }
                    }
                }

                DeepLink.Inbox, is DeepLink.MyInbox -> {
                    (link as? DeepLink.MyInbox)?.lineId
                        ?.takeIf { id -> hydratedMe.company?.numbers.orEmpty().any { it.id == id } }
                        ?.let(::selectLine)
                    destinationSeq += 1
                    inboxDestination = InboxDestination(
                        if (link is DeepLink.MyInbox) InboxDestination.Filter.Mine else InboxDestination.Filter.Open,
                        destinationSeq,
                    )
                    routeStack.clear()
                    tab = ShellTab.Inbox
                }

                DeepLink.Tasks, DeepLink.MyTasks, is DeepLink.Planner -> {
                    tasksStart = when (link) {
                        DeepLink.MyTasks -> TasksStart.Of(ASSIGNEE_ME)
                        is DeepLink.Planner -> TasksStart.Planner(link.day)
                        else -> null
                    }
                    routeStack.clear()
                    tab = ShellTab.Tasks
                }

                DeepLink.ForYou -> {
                    routeStack.clear()
                    tab = ShellTab.ForYou
                }

                // #523: settings is ONE routed surface whose open section is
                // hoisted here (#200), so a second copy pushed on top of one
                // already open is an identical screen the reader has to press
                // back through twice — and a bookkeeper always has one open,
                // because it is seeded for them by the effect above. Replace it
                // instead. The section state is keyed on the route's own
                // section, so replacing really does re-seed rather than leaving
                // the reader wherever they already were.
                is DeepLink.Settings -> {
                    if (routeStack.lastOrNull() is Overlay.Settings) {
                        routeStack.removeAt(routeStack.lastIndex)
                    }
                    push(Overlay.Settings(link.section, link.anchor))
                }

                // #183 part 3: "Call with Loonext" — land on the Calls tab and
                // hand the number to CallsScreen via the pendingDial bus, which
                // opens the dialer prefilled.
                is DeepLink.Dial -> {
                    if ((link.companyId == null || link.companyId == companyId) &&
                        (link.userId == null || link.userId == me.user_id)
                    ) {
                        openDialer(link.number)
                    }
                }

                // #183 part 3: "Text with Loonext" — open the composer seeded
                // with the number.
                is DeepLink.ComposeTo ->
                    push(Overlay.Compose(prefillContactId = null, prefillPhone = link.number))

                is DeepLink.ShareTo -> sharePicker = link.payload

                null -> Unit
            }
            if (link != null) deepLinks.value = null
        }
    }

    sharePicker?.let { payload ->
        val repository = remember(graph) { MessagingRepository(graph.api) }
        ShareTargetSheet(
            repository = repository,
            companyId = companyId,
            onSelect = { conversationId ->
                sharePicker = null
                shareForThread = conversationId to payload
                if ((routeStack.lastOrNull() as? Overlay.Thread)?.conversationId != conversationId) {
                    push(Overlay.Thread(conversationId))
                }
            },
            onDismiss = { sharePicker = null },
        )
    }

    LaunchedEffect(companyId, countsKey) {
        if (countsKey > 0) delay(750)
        val workspace = readShellData { graph.meRepo.me(companyId) }
        val forYou = readShellData { graph.forYouRepo.forYou(companyId) }
        val openTasks = readShellData {
            graph.tasksRepo.tasks(companyId, limit = 100).data.size
        }
        val badges = readShellData { graph.notificationsRepo.unreadCount(companyId) }
        currentCoroutineContext().ensureActive()
        workspace?.let { hydratedMe = it }
        counts = counts.updating(
            forYou = forYou?.needsYou(ZonedDateTime.now(workspaceZone(hydratedMe.company?.timezone)))?.size,
            unread = badges?.unread_conversations,
            openTasks = openTasks,
        )
        // #201: the notifications badge refreshes on the same ticks but lives
        // in StoreCache (the ONE predicate every dot reads), and the write is
        // gated on no mark POST being in flight: an unrelated event landing
        // mid-mark used to refetch the pre-mark count and re-light the avatar.
        val readState = graph.notificationsReadState.forCompany(companyId)
        badges?.let {
            readState.offerServerCount(
                graph.storeCache.flowOf<Int>(CacheKeys.unreadNotifications(companyId)),
                it.count,
            )
        }
        // D352: not part of this effect, which starts again at every change.
        if (MemberRole.canReadConversations(hydratedMe.memberships.firstOrNull { it.company_id == companyId }?.role)) {
            val today = LocalDate.now(workspaceZone(hydratedMe.company?.timezone))
            graph.appScope.launch { graph.myDay.keep(companyId, me.user_id, today) }
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            val myRead = event.event.startsWith("read.") &&
                (event.payload["user_id"] as? JsonPrimitive)?.contentOrNull == me.user_id
            when (event.event.substringBefore('.')) {
                "message", "conversation", "task", "call", "registration", "port" -> countsKey++
                "read" -> if (myRead) countsKey++
                // D352: a customer kept for no signal is read again, and goes when they were deleted.
                "contact" -> {
                    val id = (event.payload["contact_id"] as? JsonPrimitive)?.contentOrNull
                    graph.appScope.launch { if (graph.api.renewKeptContact(companyId, id)) graph.myDay.keepAgain() }
                }
                else -> Unit
            }
            if (myRead && event.event == "read.conversation" &&
                (event.payload["is_read"] as? JsonPrimitive)?.booleanOrNull == true
            ) {
                val conversationId = (event.payload["conversation_id"] as? JsonPrimitive)?.contentOrNull
                conversationId?.let { clearConversationNotifications(context, it) }
            }
            // §9.1/§10.1: the `call.updated` broadcast now carries {state,
            // answered_by_user_id} — forward a ringing-exit state to the
            // softphone so a presenting device stops presenting (silence only;
            // the server sends the BYE). ID-only payload, no PII.
            if (event.event == "call.updated") {
                val session = (event.payload["call_session_id"] as? JsonPrimitive)
                    ?.contentOrNull
                val callState = (event.payload["state"] as? JsonPrimitive)?.contentOrNull
                if (session != null) softphone.onCallSessionUpdate(session, callState)
            }
        }
    }
    // #215: the tab badges are the same drop-class as the 11 live screens — a
    // missed message.created frame leaves an unread count stale until
    // navigation. Refetch the counts on return to the foreground so the shell
    // self-heals too. (The call.updated → softphone forward above stays purely
    // event-driven; only the badge counter needs the resync.)
    ResyncOnResume(companyId) { countsKey++ }
    // D317: a text nobody has sent counts on For you until it is answered for.
    LaunchedEffect(companyId) { graph.textQuestion.answered.collect { countsKey++ } }

    // Roles without conversation access use Settings as their root.
    val membership = hydratedMe.memberships.firstOrNull { it.company_id == companyId }
    val role = membership?.role
    val hasInbox = MemberRole.canReadConversations(role)

    // #286: has this member been through the joining orientation. Null until
    // the read lands, which is what keeps it from flashing at
    // somebody who has been here for months. Asked only of roles the flow
    // could ever be for, so nobody else pays a round trip on app start; a
    // failure leaves it null, i.e. shows nothing.
    var oriented by remember(companyId) { mutableStateOf<Boolean?>(null) }
    var wasWelcomed by remember { mutableStateOf(false) }
    LaunchedEffect(companyId, role) {
        if (shouldShowOrientation(role, false)) {
            oriented = runCatching { graph.meRepo.firsts(companyId).oriented }.getOrNull()
        }
    }
    CompositionLocalProvider(
        LocalOpenTrash provides { openTrash() },
        LocalWorkspaceZone provides workspaceZone(hydratedMe.company?.timezone),
        LocalNoticeFloor provides remember { NoticeFloor() },
    ) {
    ReadyShellFrame(
        when {
            offline && waitingToSend -> t("shell.offlineKept")
            offline -> t("shell.offline")
            staleWorkspace -> t("shell.serverUnreachable")
            else -> null
        },
    ) {
        if (hasInbox) {
            MainShell(
                counts = counts,
                unreadNotifications = unreadNotifications ?: 0,
                tab = tab,
                onTabChange = { tab = it },
                onCompose = { push(Overlay.Compose(null)) },
                onOpenAccountSheet = { sheetOpen = true },
                topNotice = {
                    TwoFactorDeadlineBanner(hydratedMe.company) {
                        push(Overlay.Settings(SettingsSection.Account))
                    }
                    val setupStep = hydratedMe.company?.registration?.completion_step
                    RegistrationSetupBanner(setupStep, role) { push(Overlay.Registration) }
                    val whatNeedsYou = whatNeedsYou(hydratedMe.company, role)
                    NumberNeedsYouBanner(whatNeedsYou) { need ->
                        push(
                            when {
                                need.kind == PAYMENT_FAILED -> Overlay.Settings(SettingsSection.Billing)
                                need.kind.startsWith("registration_") -> Overlay.Registration
                                else -> Overlay.Settings(SettingsSection.Numbers, NEEDS_YOU_ANCHOR)
                            },
                        )
                    }
                    // One notice at a time, and the business comes first.
                    if (whatNeedsYou == null && setupStep == null && hydratedMe.company?.mfa_setup?.enrolled != false) {
                        UpdateNotice(graph.updates, graph.playUpdates)
                    }
                },
                floatingAction = if (tab == ShellTab.Inbox && MemberRole.has(role, Capability.CONVERSATIONS_SEND)) {
                    {
                        // #732: New text is the tab's one main action, the shared
                        // button, hosted in the shell slot so it can never be
                        // underdrawn by the pill/gradient (#173).
                        MainActionButton(
                            icon = Icons.Outlined.Edit,
                            contentDescription = t("shell.newConversation"),
                            onClick = { push(Overlay.Compose(null)) },
                        )
                    }
                } else {
                    null
                },
            ) { activeTab, modifier ->
                ShellContent(
                    activeTab, graph, hydratedMe, companyId, modifier,
                    onOpenThread = { conversationId, highlightMessageId, findQuery ->
                        push(Overlay.Thread(conversationId, highlightMessageId, findQuery))
                    },
                    onAskForPayment = ::askForPayment,
                    onOpenTask = { push(Overlay.Task(it)) },
                    onOpenContact = { push(Overlay.Contact(it)) },
                    onOpenNotifications = { push(Overlay.Notifications) },
                    onComposeNew = { push(Overlay.Compose(it)) },
                    // #459: the dialer's Text action. A raw number rather than a
                    // contact id, because the point of dialing a stranger is
                    // that we have never met them.
                    onComposeTo = { push(Overlay.Compose(null, prefillPhone = it)) },
                    // #459: the dialer's Contacts affordance. Switches tab
                    // rather than pushing a route, for the same reason
                    // onOpenCalls does — one surface, no duplicate.
                    onOpenContacts = { tab = ShellTab.Contacts },
                    // #503: the waiting-room card's setup buttons. Pushed as an
                    // overlay, like every other settings entry.
                    onOpenSettings = { push(Overlay.Settings(it)) },
                    onOpenLeadSources = {
                        push(Overlay.Settings(SettingsSection.Numbers, LEAD_SOURCES_ANCHOR))
                    },
                    // Single surface: For You's "Recent calls" header switches to
                    // the Calls tab (the pager animates) instead of pushing a
                    // duplicate route.
                    onOpenCalls = { tab = ShellTab.Calls },
                    onOpenCall = { push(Overlay.Call(it)) },
                    onSwitchWorkspace = root::switchWorkspace,
                    // #508: the response-time card's unanswered row. Arms the
                    // destination BEFORE the tab switch so the inbox reads it
                    // on the composition that switch causes, and bumps the
                    // token so a second tap re-applies the filter.
                    onOpenUnanswered = {
                        destinationSeq += 1
                        inboxDestination = InboxDestination(
                            InboxDestination.Filter.Awaiting,
                            destinationSeq,
                        )
                        tab = ShellTab.Inbox
                    },
                    inboxDestination = inboxDestination,
                    onInboxDestinationConsumed = { inboxDestination = null },
                    tasksStart = tasksStart,
                    linksOpened = linksOpened,
                    onOpenTasks = { assignee ->
                        tasksStart = TasksStart.Of(assignee)
                        tab = ShellTab.Tasks
                    },
                    onTasksShown = { tasksStart = null },
                    onViewedConversationChanged = { tabViewedConversation = it },
                    selectedLine = selectedPhoneLine(hydratedMe.company?.numbers.orEmpty(), rememberedLineId),
                    onSelectLine = ::selectLine,
                    onSelectConversationsTab = { tab = it },
                )
            }

            // #286: what a new tech gets on their first sign-in, mounted on the
            // shell because it belongs to the SESSION rather than to whichever
            // tab happens to be selected. Silent for everybody else.
            MemberOrientation(
                graph = graph,
                companyId = companyId,
                workspace = membership?.name.orEmpty(),
                role = role,
                oriented = oriented,
                // Marked locally too, so closing it cannot re-open it on the
                // next recomposition while the write is still in flight.
                onFinished = {
                    oriented = true
                    wasWelcomed = true
                },
            )
            // #286: and for everybody the orientation is not for — the owner
            // who just finished setup, anybody already here when it shipped.
            // One screen saying what we will buzz about, then the real prompt.
            // Not after the orientation either: that carries the same ask.
            NotificationPrimer(
                suppressed = wasWelcomed || shouldShowOrientation(role, oriented) || routeStack.isNotEmpty(),
            )
            MicrophoneAsk(
                canBeCalled = MemberRole.has(role, Capability.CONVERSATIONS_SEND) &&
                    hydratedMe.company?.numbers.orEmpty().isNotEmpty(),
                // Not known yet counts as not seen, or this would jump in front of it.
                suppressed = shouldShowOrientation(role, oriented ?: false) || routeStack.isNotEmpty() || sheetOpen,
            )

            // The persistent call chip (renders nothing while idle). Mounting it is
            // what makes this member ring-eligible while the app is open (#155).
            CallsOverlay(
                graph = graph,
                companyId = companyId,
                me = hydratedMe,
                openConversation = { push(Overlay.Thread(it)) },
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 96.dp)
                    .aboveNoticeFloor(),
            )

            // Global inbound toast for conversations the user is NOT viewing
            // (#165). ONE mount (two parallel sessions had each added one —
            // double snackbar + double fetch): the viewedConversation predicate
            // also suppresses threads opened INSIDE the tabs, and the 96.dp
            // bottom padding clears the tab bar alongside the call chip.
            InboundMessageToastHost(
                graph = graph,
                companyId = companyId,
                viewedConversationId = { viewedConversation },
                onView = { push(Overlay.Thread(it)) },
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 96.dp),
            )
        }

        val activeRoute = routeStack.lastOrNull()
            ?: if (hasInbox) null else Overlay.Settings(SettingsSection.Billing)
        activeRoute?.let { active ->
            BackHandler(enabled = routeStack.isNotEmpty()) { pop() }
            // Canvas + status inset once for every routed surface (#172). Only
            // the TOP of the stack renders; back pops one route at a time.
            // imeHost here is the ONE keyboard policy for pushed routes
            // (#187, hardened by #199): with enableEdgeToEdge the manifest's
            // adjustResize does nothing by itself, so any input on any route
            // (task notes, thread composer, compose) stays above the keyboard
            // because the HOST pads — a screen cannot forget. Inset
            // consumption makes any leftover local ime handling inside a
            // routed screen a no-op, so locals cannot double-pad — and
            // ImeContractLintTest forbids them at build time. imeHost also
            // carries the #199 debug guard: a covered focused field crashes
            // debug builds.
            Surface(
                Modifier.fillMaxSize().statusBarsPadding().imeHost("route-host"),
                color = MaterialTheme.colorScheme.background,
            ) {
                when (active) {
                    is Overlay.Thread -> ThreadScreen(
                        graph = graph,
                        companyId = companyId,
                        me = hydratedMe,
                        conversationId = active.conversationId,
                        highlightMessageId = active.highlightMessageId,
                        findQuery = active.findQuery,
                        askFor = askForThread?.takeIf { it.first == active.conversationId }?.second,
                        onAsked = { askForThread = null },
                        incomingShare = shareForThread?.takeIf { it.first == active.conversationId }?.second,
                        onShareConsumed = { shareForThread = null },
                        onBack = { pop() },
                        onOpenConversation = { push(Overlay.Thread(it)) },
                        onOpenTask = { push(Overlay.Task(it)) },
                        onOpenCall = { push(Overlay.Call(it)) },
                        onDialPhone = ::openDialer,
                        onTextPhone = { push(Overlay.Compose(prefillContactId = null, prefillPhone = it)) },
                        onOpenSettings = { push(Overlay.Settings(it)) },
                        onOpenContact = { push(Overlay.Contact(it)) },
                    )

                    is Overlay.Task -> TaskDetailScreen(
                        graph = graph,
                        mutations = remember(companyId) { TaskMutations(graph.api) },
                        companyId = companyId,
                        me = hydratedMe,
                        taskId = active.taskId,
                        onBack = { pop() },
                        // #217: carry the source message id so the thread scrolls
                        // to (and flashes) the original message, not just the top.
                        onOpenConversation = { conversationId, messageId ->
                            push(Overlay.Thread(conversationId, messageId))
                        },
                        onAskForPayment = ::askForPayment,
                        // #690: a chip or a link in the task opens its target.
                        onOpenTask = { push(Overlay.Task(it)) },
                        onOpenContact = { push(Overlay.Contact(it)) },
                        onOpenCall = { push(Overlay.Call(it)) },
                    )

                    is Overlay.Contact -> ContactDetailScreen(
                        graph = graph,
                        mutations = remember(companyId) {
                            ContactMutations(graph.api, BuildConfig.API_URL)
                        },
                        companyId = companyId,
                        callerIdName = hydratedMe.display_name,
                        // #695: Unmerge is gated like merge, which the server
                        // holds to settings.manage (owner and admin).
                        canUnmerge = MemberRole.atLeast(role, MemberRole.ADMIN),
                        canDelete = canDeleteRecords(role),
                        canWrite = MemberRole.has(role, Capability.CONVERSATIONS_NOTE),
                        role = role,
                        // #228: the contact's language row names what "same as
                        // workspace" currently means, which it cannot do
                        // without the workspace's own setting.
                        companyLocale = hydratedMe.company?.locale
                            ?: MessageLocale.DEFAULT,
                        contactId = active.contactId,
                        onBack = { pop() },
                        onContactDeleted = {
                            pop()
                            contactNoticeScope.launch {
                                contactTrash.showContactTrashUndo(graph, companyId, active.contactId, appLocale)
                            }
                        },
                        onMergedContact = { survivorId ->
                            if (routeStack.lastOrNull() == active) {
                                routeStack[routeStack.lastIndex] = Overlay.Contact(survivorId)
                            }
                        },
                        onOpenConversation = { push(Overlay.Thread(it)) },
                        onComposeNew = { push(Overlay.Compose(it)) },
                        onComposeNumber = { contactId, number -> push(Overlay.Compose(contactId, prefillPhone = number)) },
                        onOpenTask = { push(Overlay.Task(it)) },
                        onOpenCall = { push(Overlay.Call(it)) },
                    )

                    is Overlay.Call -> OverlayScaffold(
                        t("shell.callActionDetails"),
                        onBack = { pop() },
                    ) {
                        CallDetailScreen(
                            graph = graph,
                            companyId = companyId,
                            me = hydratedMe,
                            sessionId = active.sessionId,
                            modifier = it,
                            onComposeTo = { phone -> push(Overlay.Compose(null, prefillPhone = phone)) },
                            onDeleted = { if (routeStack.lastOrNull() == active) pop() },
                            onOpenConversation = { id -> push(Overlay.Thread(id)) },
                            onOpenContact = { id -> push(Overlay.Contact(id)) },
                            onOpenTask = { id -> push(Overlay.Task(id)) },
                        )
                    }

                    is Overlay.Compose -> NewConversationScreen(
                        graph = graph,
                        companyId = companyId,
                        me = hydratedMe,
                        prefillContactId = active.prefillContactId,
                        prefillPhone = active.prefillPhone,
                        onCreated = {
                            pop()
                            push(Overlay.Thread(it))
                        },
                        onBack = { pop() },
                    )

                    Overlay.Notifications -> OverlayScaffold(
                        t("shell.notifications"),
                        onBack = { pop() },
                    ) {
                        NotificationsScreen(
                            graph = graph,
                            companyId = companyId,
                            meUserId = me.user_id,
                            modifier = it,
                            onOpenConversation = { conversationId, messageId ->
                                push(Overlay.Thread(conversationId, messageId))
                            },
                            onOpenTask = { push(Overlay.Task(it)) },
                            onOpenWebhooks = { push(Overlay.Settings(SettingsSection.Webhooks)) },
                        )
                    }

                    Overlay.Trash -> OverlayScaffold(
                        t("shell.navTrash"),
                        onBack = { pop() },
                    ) {
                        TrashScreen(
                            graph = graph,
                            companyId = companyId,
                            meUserId = me.user_id,
                            modifier = it,
                        )
                    }

                    Overlay.Registration -> OverlayScaffold(
                        t("settingsMore.regSectionTitle"),
                        onBack = { pop() },
                    ) {
                        RegistrationScreen(graph = graph, companyId = companyId, me = hydratedMe, modifier = it)
                    }

                    is Overlay.Settings -> {
                        // #200: the section state lives HERE so the host's ONE
                        // header slot can carry the section title. SettingsHome
                        // renders zero chrome, so the second stacked header
                        // (hub back + section back) is not constructible.
                        // #523: KEYED ON THE ROUTE'S OWN SECTION, not on the
                        // workspace alone. Only the top of the stack renders and
                        // nothing here is keyed by route, so every Settings
                        // route shares this composition slot — which meant a
                        // deep link that arrived while somebody was reading
                        // Settings › Team pushed a Billing route and then drew
                        // Team, because the retained state won. The reader was
                        // told a number was on hold and taken to the team list.
                        var section by rememberSaveable(companyId, active.section) {
                            mutableStateOf<SettingsSection?>(active.section)
                        }
                        // #719: the setting a search result named, kept with the
                        // section it opened; leaving the section drops it.
                        var settingAnchor by rememberSaveable(companyId, active.section) {
                            mutableStateOf<String?>(active.anchor)
                        }
                        // Composed AFTER the host's pop BackHandler, so system
                        // back returns a section to the hub before popping the
                        // Settings route (the pre-hoist ordering, preserved).
                        fun closeSection() {
                            section = null
                            settingAnchor = null
                        }
                        BackHandler(enabled = section != null, onBack = ::closeSection)
                        OverlayScaffold(
                            title = section?.let { t(it.titleKey) } ?: t("shell.settings"),
                            onBack = when {
                                section != null -> ::closeSection
                                routeStack.isNotEmpty() -> ::pop
                                else -> null
                            },
                        ) { contentModifier ->
                            Column(contentModifier) {
                                if (!hasInbox) {
                                    WorkspaceMenu(
                                        memberships = hydratedMe.memberships,
                                        companyId = companyId,
                                        modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp),
                                        onSwitchWorkspace = root::switchWorkspace,
                                    )
                                }
                                if (!hasInbox && section == SettingsSection.Billing) {
                                    TwoFactorDeadlineBanner(hydratedMe.company) {
                                        section = SettingsSection.Account
                                    }
                                }
                                SettingsHome(
                                    graph = graph,
                                    companyId = companyId,
                                    me = hydratedMe,
                                    modifier = Modifier.weight(1f),
                                    section = section,
                                    onOpenSection = {
                                        section = it
                                        settingAnchor = null
                                    },
                                    anchor = settingAnchor,
                                    onOpenSetting = { target, anchor ->
                                        section = target
                                        settingAnchor = anchor
                                    },
                                    onSignOut = root::signOut,
                                    reloadMe = {
                                        readShellData { graph.meRepo.me(companyId) }?.let { hydratedMe = it }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        // #724: above every routed screen, because the sheets that create a task
        // sit on three of them and their confirmation has to be seen on each.
        TaskNoticeHost(
            graph = graph,
            companyId = companyId,
            onOpenTask = { push(Overlay.Task(it)) },
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .statusBarsPadding()
                .noticeHost(overTabs = hasInbox && routeStack.isEmpty()),
        )
        AppSnackbarHost(
            state = contactTrash,
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 24.dp),
        )
    }
    }

    if (sheetOpen) {
        AccountSheet(
            graph = graph,
            me = hydratedMe,
            companyId = companyId,
            unreadNotifications = unreadNotifications ?: 0,
            onOpenContacts = { tab = ShellTab.Contacts },
            onOpenNotifications = { push(Overlay.Notifications) },
            onOpenSettings = { push(Overlay.Settings()) },
            onOpenTrash = { openTrash() },
            onSwitchWorkspace = root::switchWorkspace,
            onOpenClosedWorkspace = root::showClosedWorkspaces,
            onSignOut = root::signOut,
            onDismiss = { sheetOpen = false },
        )
    }
}

@Composable
private fun ReadyShellFrame(connectionNotice: String?, content: @Composable BoxScope.() -> Unit) {
    ConnectionNotice(connectionNotice, if (connectionNotice != null) Modifier.statusBarsPadding() else Modifier, content)
}

@Composable
private fun RegistrationSetupBanner(step: String?, role: String?, onOpen: () -> Unit) {
    val message = when (step) {
        "business" -> t("shell.regBusinessDetailsNeeded")
        "texting" -> t("shell.regTextingDetailsNeeded")
        else -> return
    }
    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(message, style = MaterialTheme.typography.bodySmall)
            if (MemberRole.has(role, Capability.NUMBERS_MANAGE)) {
                SecondaryButton(onClick = onOpen, compact = true) { Text(t("shell.regFinishRegistration")) }
            }
        }
    }
}

@Composable
private fun TwoFactorDeadlineBanner(company: CompanyView?, onOpen: () -> Unit) {
    val setup = company?.mfa_setup ?: return
    if (setup.enrolled) return
    val zone = workspaceZone(company.timezone)
    val deadline = TimestampFormat.exact(setup.grace_until, LocalAppLocale.current, zone)
    if (deadline.isEmpty()) return

    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                t("shell.mfaSetupDeadline", "when" to deadline),
                style = MaterialTheme.typography.bodySmall,
            )
            SecondaryButton(onClick = onOpen, compact = true) { Text(t("shell.mfaSetupAction")) }
        }
    }
}

/**
 * THE header slot for hosted overlay routes (#200): the route host owns
 * exactly one top bar. A pushed screen DECLARES {title, optional actions}
 * at the host's `when (active)` and renders zero chrome of its own (no
 * title, no back affordance), so a second stacked header is not
 * constructible: this composable is private to the host file, and
 * HostHeaderLintTest pins the hosted feature sources header-free.
 *
 * Spec-06 grammar: 44dp paper-circle back w/ outlined arrow, centered muted
 * 13sp label, optional trailing actions, on the canvas background. Back is
 * the ONE back affordance for the route; screens with internal sub-navigation
 * hoist that state to the host so this button and system back agree.
 */
@Composable
private fun OverlayScaffold(
    title: String,
    onBack: (() -> Unit)?,
    actions: (@Composable () -> Unit)? = null,
    content: @Composable (Modifier) -> Unit,
) {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 18.dp, vertical = 8.dp)
                    .heightIn(min = 44.dp),
            ) {
                onBack?.let {
                    PaperIconButton(
                        icon = Icons.AutoMirrored.Outlined.ArrowBack,
                        contentDescription = t("common.back"),
                        onClick = it,
                        modifier = Modifier.align(Alignment.CenterStart),
                    )
                }
                OverlayTitle(title, Modifier.align(Alignment.Center))
                actions?.let { slot ->
                    Box(Modifier.align(Alignment.CenterEnd)) { slot() }
                }
            }
            // #180: cap + centre the hosted route body on wide viewports so
            // settings and notifications don't stretch; no-op on
            // phones. The header above stays full-width.
            content(Modifier.fillMaxSize().contentMaxWidth())
        }
    }
}

/** The host's one header title. A heading, so a screen reader can jump to it. */
@Composable
internal fun OverlayTitle(title: String, modifier: Modifier = Modifier) {
    Text(
        title,
        style = MaterialTheme.typography.labelLarge.copy(
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        ),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.semantics { heading() },
    )
}
