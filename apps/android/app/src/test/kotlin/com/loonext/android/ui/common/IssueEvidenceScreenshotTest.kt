package com.loonext.android.ui.common

import android.graphics.Bitmap
import androidx.activity.ComponentDialog
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Row
import androidx.compose.material.icons.outlined.Check
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.isSelectable
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import com.loonext.android.features.inbox.ScheduledSheet
import com.loonext.android.core.model.ScheduledContact
import com.loonext.android.core.model.ScheduledConversation
import com.loonext.android.core.model.ScheduledMessage
import com.loonext.android.core.model.DestinationClock
import com.loonext.android.core.model.Template
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerState
import com.loonext.android.features.compose.NewConversationScreen
import com.loonext.android.features.compose.ScheduleOutcome
import com.loonext.android.features.compose.TemplatePickerSheet
import com.loonext.android.features.compose.ThreadComposer
import com.loonext.android.features.thread.EditNoteSheet
import com.loonext.android.features.thread.MessageActionsSheet
import com.loonext.android.features.thread.PendingBubble
import com.loonext.android.features.thread.PendingSend
import com.loonext.android.features.thread.PickedMention
import com.loonext.android.features.thread.QueuedKind
import com.loonext.android.features.thread.QueuedMedia
import com.loonext.android.features.thread.QueuedSend
import com.loonext.android.features.thread.MoneyLines
import com.loonext.android.features.thread.threadQuotes
import com.loonext.android.features.thread.WaitingNote
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.core.model.AskedQuestion
import com.loonext.android.core.model.CompanyMfaSetup
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.TeamMfaProgress
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.model.NotificationPrefs
import com.loonext.android.core.model.NumberNeed
import com.loonext.android.core.model.SettingChoice
import com.loonext.android.core.model.SettingChoices
import com.loonext.android.features.notifications.PhonePushState
import com.loonext.android.features.notifications.PushSetting
import com.loonext.android.features.notifications.PushTimingRows
import com.loonext.android.features.settings.ApiKeysSection
import com.loonext.android.features.settings.AuditLogSection
import com.loonext.android.features.settings.AutomaticTextsSection
import com.loonext.android.features.settings.BlockedNumbersSection
import com.loonext.android.features.settings.CalendarFeedCard
import com.loonext.android.features.settings.CallingSection
import com.loonext.android.features.settings.DevicesSection
import com.loonext.android.features.settings.HelpSection
import com.loonext.android.features.settings.HoursSection
import com.loonext.android.features.settings.NumbersSection
import com.loonext.android.features.settings.OnCallCard
import com.loonext.android.features.settings.RegistrationDetail
import com.loonext.android.features.settings.RegistrationDetailPair
import com.loonext.android.features.settings.RegistrationSteps
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.RequireTwoFactorCard
import com.loonext.android.features.settings.SettingsCard
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.BillingSection
import com.loonext.android.features.settings.SettingsScope
import com.loonext.android.features.settings.UsageSection
import com.loonext.android.features.settings.TeamSection
import com.loonext.android.features.settings.TeamNotificationsCard
import com.loonext.android.features.settings.TemplatesSection
import com.loonext.android.features.settings.openCard
import com.loonext.android.features.settings.shutCard
import com.loonext.android.features.settings.WHATS_NEW_ENTRIES
import com.loonext.android.features.settings.WhatsNewSection
import com.loonext.android.features.settings.WorkspaceSection
import kotlinx.serialization.json.JsonPrimitive
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.windowsizeclass.WindowSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.end
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.SearchContactHit
import com.loonext.android.core.model.SearchConversationHit
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.ConversationSnippet
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.TrashCallDetail
import com.loonext.android.core.model.TrashConversationDetail
import com.loonext.android.core.model.TrashFileDetail
import com.loonext.android.core.model.TrashItem
import com.loonext.android.core.model.TrashLinkedTask
import com.loonext.android.core.model.TrashMessageDetail
import com.loonext.android.core.model.TrashVoicemailDetail
import com.loonext.android.features.tasks.TaskPriority
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.calls.CallBackdrop
import com.loonext.android.features.calls.CallRow
import com.loonext.android.features.calls.CallStrip
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.calls.RingingSurface
import com.loonext.android.features.contacts.ContactDetailScreen
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.contacts.ContactsSnapshot
import com.loonext.android.features.contacts.ContactsTab
import com.loonext.android.features.inbox.GettingStartedCard
import com.loonext.android.features.inbox.InboxAuditBody
import com.loonext.android.features.inbox.SearchContactRow
import com.loonext.android.features.inbox.SearchConversationRow
import com.loonext.android.features.inbox.StartedAudience
import com.loonext.android.features.inbox.ownerSteps
import com.loonext.android.features.settings.SettingsIndex
import com.loonext.android.features.settings.TrashScreen
import com.loonext.android.features.settings.WebhooksSection
import com.loonext.android.features.shell.AccountSheetContent
import com.loonext.android.features.tasks.NewTaskCustomer
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.NewTaskSource
import com.loonext.android.features.tasks.NewTaskStart
import com.loonext.android.features.tasks.Planner
import com.loonext.android.features.tasks.TaskDetailScreen
import com.loonext.android.features.tasks.TaskFilterMenu
import com.loonext.android.features.tasks.TaskOwnerPicker
import com.loonext.android.features.tasks.TaskFilterItems
import com.loonext.android.features.tasks.TaskListFilters
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.tasks.TasksTab
import com.loonext.android.features.tasks.withWholeHours
import com.loonext.android.telephony.CallDirection
import com.loonext.android.telephony.CallPhase
import com.loonext.android.telephony.CallSnapshot
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import org.robolectric.annotation.GraphicsMode
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import com.loonext.android.core.i18n.LocalAppLocale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performScrollToNode
import com.loonext.android.core.contacts.ContactImportKind
import com.loonext.android.core.contacts.ImportColumns
import com.loonext.android.core.contacts.VCardProperties
import com.loonext.android.core.model.ContactAddress
import com.loonext.android.core.model.ContactPhone
import com.loonext.android.core.model.ContactTag
import com.loonext.android.features.shell.ShellContent
import com.loonext.android.features.shell.ShellTab
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import com.loonext.android.core.model.ImportResult
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.NotificationType
import com.loonext.android.features.contacts.ImportColumnsSheet
import com.loonext.android.features.contacts.ImportPropertiesSheet
import com.loonext.android.features.contacts.ImportReport
import com.loonext.android.features.contacts.ImportReportSheet
import com.loonext.android.features.notifications.NotificationsScreen
import com.loonext.android.features.shell.LouTab
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.PhoneNumberSummary
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import java.util.concurrent.TimeUnit
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Pictures of the phone, for the issues that close on "somebody looked".
 *
 * Each test draws ONE real screen (or the largest real composable under it, where
 * the screen itself needs a live view model) with fixture data, in light and dark,
 * at a 390x844dp phone, and writes `build/screenshots/evidence/<name>-<mode>.png`.
 * It asserts only that something drew; the PNGs are the deliverable.
 *
 * One `setContent` per test, because the compose rule allows one, so every screen is
 * a pair of tests. Screens that read the network (the task, the contact and its
 * timeline) talk to a MockWebServer that answers only the activity routes, and read
 * the rest from the store cache the app itself reads first.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class IssueEvidenceScreenshotTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    /** What /v1/members and /v1/calls answer; a test that needs more rows sets these first. */
    private var membersJson = MEMBERS_JSON
    private var callsJson = CALLS_JSON
    private var openTasksJson = "[]"
    private var customerTasksJson = "[]"
    private var customerDoneJson = "[]"
    private var conversationsJson = CONVERSATIONS_JSON
    private var tasksDelaySeconds = 0L

    /** Bodies for the paths a test adds, over the ones below. */
    private val extraJson = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** The same for a write the server turns down. */
    private val refusals = java.util.concurrent.ConcurrentHashMap<String, String>()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath
                refusals[path]?.let { return MockResponse(code = 422, body = it) }
                extraJson[path]?.let { return MockResponse(body = it) }
                if (path == "/photo.png") {
                    return MockResponse.Builder().addHeader("Content-Type", "image/png").body(Buffer().write(samplePhoto())).build()
                }
                return when {
                    path == "/v1/contacts/p1/activity" -> MockResponse(body = ACTIVITY_JSON)
                    path == "/v1/members" -> MockResponse(body = membersJson)
                    path == "/v1/tags" -> MockResponse(body = TAGS_JSON)
                    path == "/v1/tasks" -> {
                        val isDone = request.url.queryParameter("status") == "done"
                        val rows = when {
                            request.url.queryParameter("contact_id") != null -> if (isDone) customerDoneJson else customerTasksJson
                            isDone -> doneTasksJson()
                            else -> openTasksJson
                        }
                        MockResponse.Builder().body("""{"data":$rows,"next_cursor":null}""")
                            .headersDelay(tasksDelaySeconds, TimeUnit.SECONDS).build()
                    }
                    path == "/v1/calls" -> MockResponse(body = callsJson)
                    path == "/v1/conversations" ->
                        MockResponse(body = if (request.url.queryParameter("pinned") == "only") EMPTY_PAGE_JSON else conversationsJson)
                    path == "/v1/invites" -> MockResponse(body = INVITES_JSON)
                    path == "/v1/company/ownership" -> MockResponse(body = OWNERSHIP_JSON)
                    path == "/v1/voicemail-greetings" -> MockResponse(body = """{"data":[],"next_cursor":null}""")
                    path == "/v1/on-call" -> MockResponse(body = """{"data":[]}""")
                    path == "/v1/calendar/feed" -> MockResponse(body = """{"active":false}""")
                    path == "/v1/planner" -> MockResponse(body = plannerWeekJson())
                    path == "/v1/planner/move" -> MockResponse(body = plannerMoveJson(request.url.queryParameter("person")))
                    path == "/v1/planner/fill" -> MockResponse(body = plannerFillJson())
                    else -> MockResponse(code = 404, body = """{"error":"not in this test"}""")
                }
            }
        }
        server.start()
        graph = AppGraph(
            ApplicationProvider.getApplicationContext(),
            supabaseUrl = server.url("/gotrue").toString(),
            apiUrl = server.url("/").toString().trimEnd('/'),
            sessionPreferences = sessionPreferences.dataStore,
        )
        runBlocking {
            graph.sessionStore.save(
                Session(
                    accessToken = "token-1",
                    refreshToken = "refresh-1",
                    expiresAt = System.currentTimeMillis() / 1000 + 3600,
                    userId = "usr_1",
                    email = "jordan@example.com",
                ),
            )
        }
    }

    @After
    fun tearDown() {
        if (::graph.isInitialized) {
            runBlocking { graph.outbox.store.clear() }
            graph.end()
        }
        if (::server.isInitialized) server.close()
    }

    // --- 1. inbox -------------------------------------------------------------------

    @Test fun `inbox light`() = shoot("inbox", dark = false) { inbox() }
    @Test fun `inbox dark`() = shoot("inbox", dark = true) { inbox() }

    @Test fun `inbox-page light`() = inboxPage("inbox-page", dark = false)
    @Test fun `inbox-page dark`() = inboxPage("inbox-page", dark = true)
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `inbox-page in French`() =
        inboxPage("inbox-page-fr", dark = false, widthDp = 360, heightDp = 800, locale = MessageLocale.FR_CA)
    @Test fun `inbox-views light`() = inboxPage("inbox-views", dark = false) { openInboxPicker() }

    @Test fun `inbox-view-on light`() = inboxPage("inbox-view-on", dark = false) {
        openInboxPicker()
        compose.onNodeWithText("Needs a reply").performClick()
    }
    @Test fun `inbox-manage-views light`() = inboxPage("inbox-manage-views", dark = false) {
        openInboxPicker()
        compose.onNodeWithText("Manage views").performClick()
        waitForText("Shared")
    }

    @Test fun `inbox-menu light`() = inboxPage("inbox-menu", dark = false) {
        compose.onNodeWithContentDescription("Display options", substring = true).performClick()
        waitForText("Copy number")
    }
    @Test fun `inbox-numbers light`() = inboxPage("inbox-numbers", dark = false, numbers = twoNumbers())
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `inbox-numbers in French`() =
        inboxPage("inbox-numbers-fr", dark = true, widthDp = 360, heightDp = 800, locale = MessageLocale.FR_CA, numbers = twoNumbers())

    private fun twoNumbers() = previewNumbers().map { it.copy(label = "Service") } +
        previewNumbers().map { it.copy(id = "num_2", number_e164 = "+14155550188", label = "Sales") }

    /** The saved views arrive after the list, so a slow machine can open the menu before them. */
    private fun openInboxPicker() {
        compose.onNodeWithContentDescription("Inbox: Open").performClick()
        waitForText("Needs a reply")
    }

    private fun inboxPage(
        name: String,
        dark: Boolean,
        widthDp: Int = 390,
        heightDp: Int = 844,
        locale: String = MessageLocale.EN,
        numbers: List<PhoneNumberSummary> = previewNumbers(),
        afterShow: () -> Unit = {},
    ) {
        membersJson = TEAM_MEMBERS_JSON
        conversationsJson = Json.encodeToString(Page(inboxRows(), null))
        extraJson["/v1/scheduled-messages"] = """{"scheduled_messages":[{"id":"sm1","conversation_id":"c1","body":"See you at 9",
            "send_at":"2099-01-05T17:00:00Z","clock_timezone":"America/Los_Angeles","status":"pending"}]}"""
        extraJson["/v1/saved-views"] = """{"data":[
            {"id":"v1","surface":"conversations","name":"Needs a reply","filters":{"status":"open","awaiting":"only"}},
            {"id":"v2","surface":"conversations","name":"Estimates","shared":true,"filters":{"tag_id":"11111111-1111-4111-8111-111111111111"}}]}"""
        extraJson["/v1/saved-views/counts"] = """{"counts":{"v1":4,"v2":11}}"""
        shoot(name, dark, heightDp = heightDp, widthDp = widthDp, settle = true, afterShow = {
            waitForText("Sam Ortiz")
            afterShow()
        }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                Box(Modifier.fillMaxSize()) {
                    var tab by remember { mutableStateOf(ShellTab.Inbox) }
                    ShellContent(
                        tab, graph, previewMe().copy(company = previewCompany().copy(numbers = numbers)), "co_1", Modifier.fillMaxSize(),
                        onOpenThread = { _, _, _ -> }, onAskForPayment = { _, _ -> }, onOpenTask = {}, onOpenContact = {}, onOpenNotifications = {},
                        onComposeNew = {}, onComposeTo = {}, onOpenContacts = {}, onOpenSettings = {}, onOpenLeadSources = {},
                        onOpenCalls = {}, onOpenUnanswered = {}, inboxDestination = null, onInboxDestinationConsumed = {},
                        onViewedConversationChanged = {}, selectedLine = numbers.first(),
                        onSelectConversationsTab = { tab = it },
                        onSwitchWorkspace = {}, tasksFor = null, onOpenTasks = {}, onTasksShown = {},
                    )
                    MainActionButton(
                        Icons.Outlined.Edit, "New text", onClick = {},
                        modifier = Modifier.align(Alignment.BottomEnd).padding(end = 18.dp, bottom = 24.dp),
                    )
                }
            }
        }
    }

    private fun inboxRows(): List<ConversationListItem> {
        val now = ZonedDateTime.now()
        fun row(id: String, name: String?, snippet: String, hoursAgo: Long, unread: Boolean = false, by: String? = null) =
            conversation(id, name, unread, snippet, phone = "+1415555010$id".take(12)).copy(
                last_message_at = now.minusHours(hoursAgo).toInstant().toString(),
                assigned_user_id = by,
                tags = if (id == "2" || id == "5") listOf(Tag(id = "t1", name = "Estimate")) else emptyList(),
            )
        return listOf(
            row("1", "Dana Whitcomb", "Can you come by Tuesday morning?", 0, unread = true),
            row("2", "Sam Ortiz", "The faucet is leaking again.", 1, unread = true, by = "usr_1"),
            row("3", "Priya Raman", "Parts are in, see you at 2.", 3, by = "usr_3").let {
                it.copy(last_message = it.last_message?.copy(direction = "outbound", sent_by_name = "Sam Okafor"))
            },
            row("4", null, "Do you do gutters?", 5, unread = true),
            row("5", "Birch Lane Property Group", "The quote looks fine. When could you start on the third floor?", 26, by = "usr_1"),
            row("6", "Marcus Bell", "Please stop texting me.", 50).copy(opted_out = true),
            row("7", "Lena Fischer", "Photo", 74),
            row("8", "Tom Alvarado", "Is Friday still on?", 98, by = "usr_3"),
        )
    }

    @Composable
    private fun inbox() = InboxAuditBody(
        listOf(
            conversation("c1", "Dana Whitcomb", unread = true, snippet = "Can you come by Tuesday morning?"),
            conversation("c2", "Sam Ortiz", unread = true, snippet = "The faucet is leaking again."),
            conversation("c3", null, unread = false, snippet = "You have won a free cruise.", closed = true, phone = "+14155550188"),
            conversation("c4", "Priya Nair", unread = false, snippet = "Sounds good, see you then."),
        ),
        blockedPhones = setOf("+14155550188"),
        views = ListViews(
            entries = listOf(
                ViewsMenuEntry(id = "v1", name = "Needs a reply", count = 4, isDefault = true),
                ViewsMenuEntry(id = "v2", name = "Estimates", count = 11),
            ),
            activeId = "v1",
            canSaveCurrent = false,
            canShare = true,
            onApply = {},
            onSaveCurrent = {},
            onDefault = {},
            onRename = { _, _ -> },
            onShare = { _, _ -> },
            onDelete = {},
        ),
    )

    @Test fun `getting-started light`() = shoot("getting-started", dark = false) { gettingStarted() }

    @Test fun `getting-started-open light`() = shoot("getting-started-open", dark = false, afterShow = ::openGettingStarted) {
        gettingStarted()
    }

    @Test fun `getting-started-open dark`() = shoot("getting-started-open", dark = true, afterShow = ::openGettingStarted) {
        gettingStarted()
    }

    @Test fun `getting-started-invite light`() = shoot("getting-started-invite", dark = false) { gettingStarted(hasReplied = true) }
    @Test fun `getting-started-invite dark`() = shoot("getting-started-invite", dark = true) { gettingStarted(hasReplied = true) }

    private fun openGettingStarted() {
        compose.onNodeWithText("Next: Send your first reply").performClick()
    }

    @Composable
    private fun gettingStarted(hasReplied: Boolean = false) = Column {
        GettingStartedCard(
            title = "Getting started",
            steps = ownerSteps(
                numbers = previewCompany().numbers,
                hasConversation = true,
                hasReplied = hasReplied,
                activeMemberCount = 1,
                locale = "en",
            ),
            companyId = "co-preview",
            kind = StartedAudience.SETUP,
            actionFor = { step -> {}.takeIf { step.key == "reply" || step.key == "teammate" } },
            modifier = Modifier.padding(16.dp),
        )
        inbox()
    }

    // --- 2. calls --------------------------------------------------------------------

    @Test fun `calls light`() = shoot("calls", dark = false) { calls() }
    @Test fun `calls dark`() = shoot("calls", dark = true) { calls() }

    @Composable
    private fun calls() {
        val repo = CallsRepository(graph.api)
        Column(Modifier.fillMaxSize().padding(horizontal = 18.dp)) {
            Spacer(Modifier.height(12.dp))
            SectionHeader("Jul 15")
            PaperCard(Modifier.fillMaxWidth()) {
                callFixtures().forEachIndexed { index, call ->
                    if (index > 0) RowDivider()
                    callRow(repo, call, blocked = index == 1)
                }
            }
        }
    }

    @Composable
    private fun callRow(repo: CallsRepository, call: Call, blocked: Boolean = false) = CallRow(
        call = call,
        repo = repo,
        companyId = "co_1",
        onOpen = {},
        actions = callActions(
            CallActionsInput(
                hasConversation = call.conversation_id != null,
                hasContact = call.contact_id != null,
                callerE164 = call.caller_e164,
                hasVoicemail = false,
                canDelete = true,
                canWrite = true,
            ),
        ),
        onAction = {},
        blocked = blocked,
    )

    // --- 3. call-menu -----------------------------------------------------------------

    @Test fun `call-menu light`() = shoot("call-menu", dark = false) { callMenu() }
    @Test fun `call-menu dark`() = shoot("call-menu", dark = true) { callMenu() }

    @Composable
    private fun callMenu() {
        val repo = CallsRepository(graph.api)
        val call = callFixtures().first()
        Column(Modifier.fillMaxSize().padding(horizontal = 18.dp)) {
            Spacer(Modifier.height(12.dp))
            PaperCard(Modifier.fillMaxWidth()) { callRow(repo, call) }
            Spacer(Modifier.height(8.dp))
            // The popup window the menu normally floats in cannot be captured, so the same
            // items are drawn on the menu's own surface.
            Surface(
                shape = MaterialTheme.shapes.extraSmall,
                color = MaterialTheme.colorScheme.surfaceContainer,
                shadowElevation = 3.dp,
                modifier = Modifier.width(240.dp),
            ) {
                Column(Modifier.padding(vertical = 8.dp)) {
                    RecordMenuItems(
                        actions = callActions(
                            CallActionsInput(
                                hasConversation = true,
                                hasContact = true,
                                callerE164 = call.caller_e164,
                                hasVoicemail = false,
                                canDelete = true,
                                canWrite = true,
                                canMakeTask = true,
                                canOpenDetails = true,
                            ),
                        ),
                        onDismiss = {},
                        onSelect = { _, _ -> },
                    )
                }
            }
        }
    }

    // --- quotes in a conversation (D223) ---------------------------------------------

    @Test fun `thread-quotes light`() = quotes("thread-quotes", dark = false)
    @Test fun `thread-quotes dark`() = quotes("thread-quotes", dark = true)

    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `thread-quotes-small-phone light`() =
        quotes("thread-quotes-small-phone", dark = false, widthDp = 320, fontScale = 1.5f, locale = MessageLocale.FR_CA)

    @Test fun `quote-form light`() = quotes("quote-form", dark = false, writing = true)

    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun ownNoteLight() = shoot("own-note", dark = false, settle = true) { OwnNote() }

    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun ownNoteDark() = shoot("own-note", dark = true, settle = true) { OwnNote() }

    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun ownNoteLargeFrench() = shoot("own-note-fr", dark = false, widthDp = 320, settle = true) {
        CompositionLocalProvider(
            LocalAppLocale provides MessageLocale.FR_CA,
            LocalDensity provides Density(LocalDensity.current.density, 1.6f),
        ) { OwnNote() }
    }

    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun editNoteLight() = shoot("edit-note", dark = false, settle = true) { EditNoteSheet(OWN_NOTE, save = {}, onDismiss = {}) }

    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun editNoteDark() = shoot("edit-note", dark = true, settle = true) { EditNoteSheet(OWN_NOTE, save = {}, onDismiss = {}) }

    @Composable
    private fun OwnNote() = MessageActionsSheet(
        message = OWN_NOTE,
        authorName = "Dana",
        theirZone = null,
        viewer = RecordViewer(canWrite = true, canDelete = false),
        meUserId = "usr_1",
        onToggleDone = {}, onTogglePin = {}, onRetry = {}, onMakeTask = {}, onOpenTask = {}, onEdit = {}, onAddFiles = {},
        onCopied = {}, onDelete = {}, onDismiss = {},
    )

    @Test
    fun waitingNotesLight() = shoot("waiting-notes", dark = false, settle = true) { WaitingNotes() }

    @Test
    fun waitingNotesDark() = shoot("waiting-notes", dark = true, settle = true) { WaitingNotes() }

    @Test
    fun waitingNotesLargeFrench() = shoot("waiting-notes-fr", dark = false, widthDp = 320, settle = true) {
        CompositionLocalProvider(
            LocalAppLocale provides MessageLocale.FR_CA,
            LocalDensity provides Density(LocalDensity.current.density, 1.6f),
        ) { WaitingNotes() }
    }

    @Composable
    private fun WaitingNotes() = Column(Modifier.fillMaxSize().padding(vertical = 12.dp)) {
        listOf(
            WaitingNote("n1", "Old tank is out, new one goes in tomorrow", 2, noSignal = true, refusal = null),
            WaitingNote("n2", "Shut-off is behind the panel", 0, noSignal = false, refusal = null),
            WaitingNote("n3", "", 1, noSignal = false, refusal = "That file is too big."),
        ).forEach { note ->
            PendingBubble(PendingSend(note.localId, note.body, note.fileCount, "2026-12-25T10:00:00Z", note.localId, note = note))
        }
    }

    private fun quotes(
        name: String,
        dark: Boolean,
        widthDp: Int = 390,
        fontScale: Float = 1f,
        locale: String = MessageLocale.EN,
        writing: Boolean = false,
    ) {
        extraJson["/v1/quotes"] = if (writing) """{"data":[]}""" else QUOTES_JSON
        shoot(name, dark, widthDp = widthDp, settle = true) {
            CompositionLocalProvider(
                LocalAppLocale provides locale,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
            ) {
                val part = threadQuotes(
                    graph = graph,
                    companyId = "co_1",
                    conversationId = "c1",
                    quoteChangedTick = 0,
                    canAct = true,
                    draftOpen = writing,
                    onCloseDraft = {},
                    onNotice = {},
                    onUndoable = { _, _ -> },
                    onSent = {},
                    currency = BillingCurrency.USD,
                    onBook = {},
                    onAskForPayment = {},
                )
                Column {
                    if (!part.formOpen) MoneyLines(part.lines)
                    part.panel()
                }
            }
        }
    }

    // --- 4. settings ------------------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `settings light`() = shoot("settings", dark = false, heightDp = 1700) { settings() }

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `settings dark`() = shoot("settings", dark = true, heightDp = 1700) { settings() }

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `settings with a need light`() = shoot("settings-need", dark = false, heightDp = 1700) { settingsWithANeed() }

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `settings with a need dark`() = shoot("settings-need", dark = true, heightDp = 1700) { settingsWithANeed() }

    @Test fun `registration stopped light`() = shoot("registration-stopped", dark = false) { registrationStopped() }
    @Test fun `registration stopped dark`() = shoot("registration-stopped", dark = true) { registrationStopped() }

    @Test fun `settings with a failed payment light`() = shoot("settings-unpaid", dark = false) { settingsUnpaid() }

    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `settings with a failed payment in French`() = shoot("settings-unpaid-fr", dark = false, heightDp = 800, widthDp = 360) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { settingsUnpaid() }
    }

    @Composable
    private fun settingsUnpaid() = settings(previewCompany().copy(subscription_status = "past_due"))

    @Composable
    private fun settingsWithANeed() = settings(previewCompany().copy(needs_you = NumberNeed("registration_suspended")))

    @Composable
    private fun registrationStopped() {
        val approved = RegistrationDetail("b", "brand", "approved", approved_at = "2026-07-01T12:00:00Z")
        val stopped = RegistrationDetail("c", "campaign", "suspended", rejection_reason = "Too many opt-outs")
        Column(Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) {
            RegistrationSteps(settingsScope(), previewCompany(), RegistrationDetailPair(approved, stopped), onChanged = {})
        }
    }

    @Composable
    private fun settings(company: CompanyView = previewCompany()) = SettingsIndex(
        company = company,
        me = previewMe(),
        role = "owner",
        onHandOver = {},
        unsentCount = { 0 },
        onOpen = {},
    )

    // --- 4b. search-signs: who doesn't want texts is said on a found text too ---------------

    @Test fun `search says who is blocked or opted out`() = shoot("search-signs", dark = false, heightDp = 420, afterShow = {
        assertEquals(2, compose.onAllNodes(hasText("Opted out")).fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodes(hasText("Blocked")).fetchSemanticsNodes().size)
    }) {
        fun text(name: String, phone: String, words: String, optedOut: Boolean = false) = SearchConversationHit(
            id = name, status = "open", opted_out = optedOut, last_message_at = "2026-07-15T18:00:00Z",
            contact = ContactSummary(id = name, name = name, phone_e164 = phone), matched_message_id = name,
            matched_at = "2026-07-15T18:00:00Z", direction = "inbound", snippet = words,
        )
        Column(Modifier.background(MaterialTheme.colorScheme.surfaceContainerLowest)) {
            SearchConversationRow(text("Dana Whitcomb", "+14155550134", "Can you quote the <b>fence</b> too?"), blocked = false)
            SearchConversationRow(text("Hugo Marchand", "+14155550109", "The <b>fence</b> is done, thanks", optedOut = true), blocked = false)
            SearchConversationRow(text("Bartholomew Featherstonehaugh", "+14155550102", "Cheap <b>fence</b> paint, call now"), blocked = true)
            SearchContactRow(
                SearchContactHit(id = "p", name = "Hugo Marchand", phone_e164 = "+14155550109", matched_line = "9 Fence Road", opted_out = true),
                blocked = false, onClick = {},
            )
        }
    }

    @Test fun `a text written at night can wait for the morning`() = shoot("night-text", dark = false) {
        val drafts = object : ComposerDrafts {
            override suspend fun load(conversationId: String) = ""
            override suspend fun save(conversationId: String, text: String) = Unit
            override suspend fun clear(conversationId: String) = Unit
            override suspend fun loadMentions(conversationId: String) = emptyList<PickedMention>()
            override suspend fun saveMentions(conversationId: String, mentions: List<PickedMention>) = Unit
        }
        Column(verticalArrangement = Arrangement.spacedBy(40.dp)) {
            for (source in listOf("contact", "area_code")) {
                ThreadComposer(
                    state = ComposerState(source, drafts).apply { onTextChange("I can come by Thursday morning.") },
                    noteOnly = false,
                    banner = null,
                    contactName = "Dana Whitcomb",
                    businessName = "Loonext Fencing",
                    loadTemplates = { emptyList() },
                    onSendText = { _, _, _, _ -> true },
                    onSaveNote = { _, _, _, _ -> },
                    onNotice = {},
                    destinationClock = DestinationClock(timezone = "America/Vancouver", source = source, local_hour = 22, quiet = true),
                    onSetTheirTimezone = {},
                    onScheduleSend = { _, _, _, _ -> ScheduleOutcome.Scheduled },
                )
            }
        }
    }

    @Test fun `saved replies are rows to press`() = shoot("saved-replies", dark = false, afterShow = {
        waitForText("Running late")
        for (name in listOf("On my way", "Quote follow-up", "Running late")) compose.onNode(hasText(name) and hasClickAction()).assertExists()
    }) {
        TemplatePickerSheet(
            loadTemplates = {
                val day = "2026-07-15T18:00:00Z"
                listOf(
                    Template(id = "1", name = "On my way", body = "On my way now, should be there in about 20 minutes.", created_at = day, updated_at = day),
                    Template(id = "2", name = "Quote follow-up", body = "Just checking in on the quote we sent over. Any questions I can answer?", created_at = day, updated_at = day),
                    Template(id = "3", name = "Running late", body = "Running about 30 minutes behind today, sorry. Still want me to come by?", created_at = day, updated_at = day),
                )
            },
            onPick = { _, _ -> }, onDismiss = {},
        )
    }

    // --- 5. settings-search -----------------------------------------------------------

    @Test fun `settings-search light`() = shoot("settings-search", dark = false, afterShow = { typeSearch() }) { settings() }
    @Test fun `settings-search dark`() = shoot("settings-search", dark = true, afterShow = { typeSearch() }) { settings() }

    private fun typeSearch() {
        compose.onNode(hasSetTextAction()).performTextInput("time zone")
    }

    // --- 7. one task ----------------------------------------------------------------------

    @Test fun `task-plain light`() = task("task-plain", dark = false)
    @Test fun `task-plain dark`() = task("task-plain", dark = true)

    @Test fun `task-booked light`() = task("task-booked", dark = false, fields = bookedTask())
    /** Made by somebody else, for somebody else, and still followed. */
    @Test fun `task-followed light`() = task(
        "task-followed", dark = false,
        fields = bookedTask() + """"created_by_user_id":"usr_3","assignee_ids":["usr_3"]""",
    )

    @Test fun `task-booked dark`() = task("task-booked", dark = true, fields = bookedTask())

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `task-full light`() = task("task-full", dark = false, heightDp = 1700, fields = fullTask())

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `task-full dark`() = task("task-full", dark = true, heightDp = 1700, fields = fullTask())

    @Test @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `task-full-fr light`() =
        task("task-full-fr", dark = false, heightDp = 1700, fields = fullTask(), locale = MessageLocale.FR_CA)

    @Test @Config(qualifiers = "w390dp-h2600dp-xhdpi")
    fun `task-full-large-text light`() =
        task("task-full-large-text", dark = false, heightDp = 2600, fields = fullTask(), fontScale = 2f)

    @Test fun `task-plain-large-text light`() = task("task-plain-large-text", dark = false, fontScale = 2f)

    @Test @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `task-plain-small-phone light`() =
        task("task-plain-small-phone", dark = false, heightDp = 640, widthDp = 320, fontScale = 2f, locale = MessageLocale.FR_CA)

    @Test @Config(qualifiers = "w390dp-h1200dp-xhdpi")
    fun `task-photos light`() = task("task-photos", dark = false, heightDp = 1200, fields = photoTask())

    @Test @Config(qualifiers = "w390dp-h1200dp-xhdpi")
    fun `task-photos dark`() = task("task-photos", dark = true, heightDp = 1200, fields = photoTask())

    @Test @Config(qualifiers = "w320dp-h1700dp-xhdpi")
    fun `task-photos-fr-small light`() =
        task("task-photos-fr-small", dark = false, heightDp = 1700, widthDp = 320, fontScale = 1.5f, fields = photoTask(), locale = MessageLocale.FR_CA)

    @Test fun `task-hidden light`() = task("task-hidden", dark = false, fields = hiddenTask())
    @Test fun `task-hidden dark`() = task("task-hidden", dark = true, fields = hiddenTask())

    @Test fun `task-one-person light`() = task("task-one-person", dark = false, members = MEMBERS_JSON)
    @Test fun `task-one-person dark`() = task("task-one-person", dark = true, members = MEMBERS_JSON)

    @Test fun `task-due light`() = task("task-due", dark = false) {
        press("More", then = "Add a due date")
        press("Add a due date", then = "Next week")
    }
    @Test fun `task-due dark`() = task("task-due", dark = true) {
        press("More", then = "Add a due date")
        press("Add a due date", then = "Next week")
    }

    @Test fun `task-late light`() = task("task-late", dark = false, fields = listOf(
        """"due_on":"${ZonedDateTime.now().minusDays(2).toLocalDate()}","assignee_ids":["usr_1"]""",
    )) { compose.waitUntil(10_000) { compose.onAllNodes(hasText("Was due", substring = true)).fetchSemanticsNodes().isNotEmpty() } }

    @Test fun `task-repeat light`() = task("task-repeat", dark = false) { press("Repeat", then = "Every month") }

    @Test fun `offer-form light`() = offer("offer-form", dark = false, upTo = OfferStep.FORM)
    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `offer-form-fr-small light`() =
        offer("offer-form-fr-small", dark = false, upTo = OfferStep.FORM, widthDp = 320, locale = MessageLocale.FR_CA, fontScale = 1.5f)
    @Test fun `offer-text light`() = offer("offer-text", dark = false)
    @Test fun `offer-text dark`() = offer("offer-text", dark = true)
    @Test fun `offer-text-fr light`() = offer("offer-text-fr", dark = false, locale = MessageLocale.FR_CA)
    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `offer-text-fr-small light`() =
        offer("offer-text-fr-small", dark = false, widthDp = 320, locale = MessageLocale.FR_CA, fontScale = 1.5f)
    @Test fun `offer-busy light`() = offer("offer-busy", dark = false, isBusy = true)
    @Test fun `offer-time light`() = offer("offer-time", dark = false, upTo = OfferStep.TIME, isBusy = true)

    @Test fun `offer-waiting light`() = offered("offer-waiting", dark = false, picked = null)
    @Test fun `offer-waiting dark`() = offered("offer-waiting", dark = true, picked = null)
    @Test fun `offer-picked light`() = offered("offer-picked", dark = false, picked = 2)
    @Test fun `offer-clash light`() = offered("offer-clash", dark = false, picked = 2, clash = true)
    @Test fun `offer-clash dark`() = offered("offer-clash", dark = true, picked = 2, clash = true)
    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `offer-clash-fr-small light`() =
        offered("offer-clash-fr-small", dark = false, picked = 2, clash = true, widthDp = 320, locale = MessageLocale.FR_CA, fontScale = 1.5f)
    @Test @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `offer-picked-fr-small light`() =
        offered("offer-picked-fr-small", dark = false, picked = 2, widthDp = 320, locale = MessageLocale.FR_CA, fontScale = 1.5f)

    private enum class OfferStep { FORM, TEXT, TIME }

    /** From the booking form to the text Maria gets. The time that is open was just moved to one Sam can't make. */
    private fun offer(
        name: String,
        dark: Boolean,
        upTo: OfferStep = OfferStep.TEXT,
        isBusy: Boolean = false,
        widthDp: Int = 390,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
    ) {
        val times = listOf(1L to "08:00", 2L to "13:00", 3L to "08:00").map { (days, start) -> LocalDate.now().plusDays(days).atTime(LocalTime.parse(start)) }
        val french = locale == MessageLocale.FR_CA
        val clock = if (french) DateTimeFormatter.ofPattern("EEE d MMM 'à' H 'h' mm", Locale.CANADA_FRENCH) else DateTimeFormatter.ofPattern("EEE, MMM d 'at' h:mm a", Locale.US)
        val question = if (french) "Brightside Plumbing : quand pouvons-nous passer? Répondez avec le numéro de votre choix."
        else "Brightside Plumbing: when can we come by? Reply with the number that suits you."
        val lines = times.mapIndexed { index, at -> "${index + 1}: ${at.format(clock)}" }
        extraJson["/v1/visit-offers"] = """{"offers":[]}"""
        extraJson["/v1/visit-offers/preview"] = """{"assignee_ids":["usr_3"],"times":[${
            times.mapIndexed { index, at -> """{"date":"${at.toLocalDate()}","start":"${at.toLocalTime()}","end":"${at.toLocalTime().plusHours(2)}","busy":${isBusy && index == 1}}""" }.joinToString(",")
        }],"text":${JsonPrimitive((listOf(question) + lines).joinToString("\n"))}}"""
        // The busy one is followed by one after the day the task is due.
        val due = if (isBusy) LocalDate.now().plusDays(2) else LocalDate.now().minusDays(3)
        extraJson["/v1/planner"] = plannerWeekJson().replace("Dana Brightside", "Jordan Lee").replace("Priya Nair", "Sam Okafor").replace("Sam Rivera", "Priya Nair")
            .replace(""""Replace kitchen shutoff valve","due":"${LocalDate.now().minusDays(3)}"""", """"Replace the kitchen faucet","due":"$due"""")
            .replace(""""minutes":40,"assignee_ids":["usr_2"]""", """"minutes":120,"assignee_ids":["usr_3"],"place":["Maria Alvarez","14 Birch Lane"],"customer_text":{"customer":"Maria"}""")
        fun words(key: String) = AppStrings.translate(locale, "contactsTasks.$key")
        task(name, dark, widthDp = widthDp, fields = customersTask(), locale = locale, fontScale = fontScale) {
            press(words("bookTime"), then = words("offerInstead"))
            if (upTo == OfferStep.FORM) return@task
            press(words("offerInstead"), then = lines[1].withWholeHours())
            if (upTo == OfferStep.TIME) press(lines[1], then = words("offerRemove"))
        }
    }

    private fun offered(
        name: String,
        dark: Boolean,
        picked: Int?,
        clash: Boolean = false,
        widthDp: Int = 390,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
    ) {
        val nine = ZonedDateTime.now().plusDays(1).withHour(9).withMinute(0)
        val times = (0L until 3).joinToString(",") { """{"starts_at":"${nine.plusDays(it).toInstant()}","ends_at":"${nine.plusDays(it).plusHours(2).toInstant()}"}""" }
        extraJson["/v1/visit-offers"] = """{"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","title":"Replace the kitchen faucet",
            "customer":"Maria","times":[$times],"assignee_ids":["usr_3"],"expires_at":"${nine.toInstant()}","picked":$picked,"clash":$clash}]}"""
        task(name, dark, widthDp = widthDp, fields = customersTask(), locale = locale, fontScale = fontScale) {
            val said = if (clash) "offerBusy" else if (picked == null) "offerWaiting" else "offerBook"
            waitForText(AppStrings.translate(locale, "contactsTasks.$said"))
        }
    }

    /** An ordinary one, waiting for its visit. */
    private fun customersTask(): List<String> {
        val fields = fullTask().filterNot { "\"due_on\"" in it || "\"repeat\"" in it || "\"priority\"" in it }
        extraJson["/v1/tasks/t1/links"] = EMPTY_PAGE_JSON
        return fields + """"assignee_ids":["usr_3"]"""
    }

    @Test fun `task-waiting-notes light`() = taskWithWaitingNotes("task-waiting-notes", dark = false)
    @Test fun `task-waiting-notes dark`() = taskWithWaitingNotes("task-waiting-notes", dark = true)

    @Test
    fun `task-waiting-notes-fr light`() =
        taskWithWaitingNotes("task-waiting-notes-fr", dark = false, widthDp = 320, locale = MessageLocale.FR_CA, fontScale = 1.4f)

    private fun taskWithWaitingNotes(
        name: String,
        dark: Boolean,
        widthDp: Int = 390,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
    ) {
        if (locale != MessageLocale.EN || fontScale != 1f) setUpPhone(locale, fontScale)
        extraJson["/v1/tasks/t1/activity"] = """{"data":[
          {"kind":"comment","id":"n1","created_at":"2026-12-21T16:10:00Z","body":"Gate code is 4411. The shutoff is behind the washer.","author":{"user_id":"usr_3","display_name":"Sam Okafor"}}
        ],"next_cursor":null}"""
        fun kept(id: String, body: String, files: Int, error: String, blocked: Boolean, saved: String? = null) = QueuedSend(
            id, "co_1", "", body, "2026-12-25T10:00:0${id.last()}Z", lastError = error, blocked = blocked,
            media = List(files) { QueuedMedia("$it.bin", "image/jpeg", "after.jpg") },
            ownerUserId = previewMe().user_id, kind = QueuedKind.NOTE, taskId = "t1", savedNoteId = saved,
        )
        runBlocking {
            graph.outbox.store.put(kept("w1", "Old tank is out, new one goes in tomorrow", 2, "No signal", blocked = false))
            graph.outbox.store.put(kept("w2", "Needs a second valve", 0, "You can no longer see this task.", blocked = true))
            graph.outbox.store.put(kept("w3", "", 1, "That file is too big.", blocked = true, saved = "n1"))
        }
        task(name, dark, widthDp = widthDp, locale = locale) { waitForText("Old tank is out, new one goes in tomorrow") }
    }

    @Test fun `task-menu light`() = task("task-menu", dark = false, fields = bookedTask()) {
        compose.onNodeWithContentDescription("Task actions").performClick()
        waitForText("Customer confirmed")
    }

    @Test fun `task-log light`() = task("task-log", dark = false, fields = finishedTask()) {
        press("What happened", then = "Created")
    }

    @Test fun `task-done light`() = task("task-done", dark = false, fields = finishedTask())
    @Test fun `task-done dark`() = task("task-done", dark = true, fields = finishedTask())

    private fun task(
        name: String,
        dark: Boolean,
        heightDp: Int = 844,
        widthDp: Int = 390,
        fields: List<String> = emptyList(),
        members: String = TEAM_MEMBERS_JSON,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
        afterShow: () -> Unit = {},
    ) {
        if (locale != MessageLocale.EN || fontScale != 1f) setUpPhone(locale, fontScale)
        membersJson = members
        extraJson["/v1/tasks/t1"] = taskJson("t1", "Replace the kitchen faucet", "\"number\":142", *fields.toTypedArray())
        extraJson.putIfAbsent("/v1/tasks/t1/activity", EMPTY_PAGE_JSON)
        extraJson.putIfAbsent("/v1/tasks/t1/record-activity", TASK_CREATED_JSON)
        extraJson.putIfAbsent("/v1/tasks/t1/links", EMPTY_PAGE_JSON)
        shoot(
            name,
            dark,
            heightDp = heightDp,
            widthDp = widthDp,
            settle = true,
            afterShow = {
                waitForText("Replace the kitchen faucet")
                afterShow()
            },
        ) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                TaskDetailScreen(
                    graph = graph,
                    mutations = TaskMutations(graph.api),
                    companyId = "co_1",
                    me = previewMe(),
                    taskId = "t1",
                    onBack = {},
                    onOpenConversation = { _, _ -> },
                    onOpenTask = {},
                    onOpenContact = {},
                )
            }
        }
    }

    /** For the whole activity: a sheet is its own window, and the calendar names its months from here. */
    private fun setUpPhone(locale: String, fontScale: Float) {
        if (locale == MessageLocale.FR_CA) RuntimeEnvironment.setQualifiers("+fr-rCA")
        RuntimeEnvironment.setFontScale(fontScale)
        compose.activityRule.scenario.recreate()
    }

    private fun press(text: String, then: String) {
        compose.onNodeWithText(text).performClick()
        waitForText(then)
    }

    private fun bookedTask() = listOf(
        "\"scheduled_at\":\"${ZonedDateTime.now().plusDays(1).withHour(9).withMinute(0).toInstant()}\"",
        """"assignee_ids":["usr_1","usr_3"],"contact":{"id":"p1","name":"Maria Alvarez"},"confirmed_at":"2026-12-20T15:00:00Z"""",
        """"addr_street":"14 Birch Lane","addr_city":"Napa","addr_state":"CA","addr_postal_code":"94559"""",
    )

    private fun finishedTask(): List<String> {
        fullTask()
        extraJson["/v1/tasks/t1/links"] = EMPTY_PAGE_JSON
        val yesterday = ZonedDateTime.now().minusDays(1).withHour(9).withMinute(0).toInstant()
        return listOf(""""scheduled_at":"$yesterday","done":true,"status":"done","conversation_id":"c1"""") + bookedTask().drop(1)
    }

    /** Late, from a text, with every field used, files, a link, notes and history. */
    private fun fullTask(): List<String> {
        extraJson["/v1/tasks/t1/activity"] = """{"data":[
          {"kind":"comment","id":"n1","created_at":"2026-12-21T16:10:00Z","body":"Gate code is 4411. The shutoff is behind the washer.","author":{"user_id":"usr_3","display_name":"Sam Okafor"}},
          {"kind":"note","id":"n2","created_at":"2026-12-22T09:30:00Z","body":"Told her we'd be there before noon.","author":{"user_id":"usr_1","display_name":"Jordan Lee"},"edited_at":"2026-12-22T09:31:00Z"}
        ],"next_cursor":null}"""
        extraJson["/v1/tasks/t1/record-activity"] = """{"data":[
          {"id":"h3","kind":"edited","category":"change","occurred_at":"2026-12-22T08:00:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"},"payload":{"field":"due","from":null,"to":"2026-12-21"}},
          {"id":"h2","kind":"assigned","category":"change","occurred_at":"2026-12-21T15:00:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"},"payload":{"to_user_id":"usr_3"}},
          {"id":"h1","kind":"created","category":"change","occurred_at":"2026-12-20T15:00:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"},"payload":{}}
        ],"next_cursor":null}"""
        extraJson["/v1/tasks/t1/links"] =
            """{"data":[{"relation":"blocked_by","task_id":"t7","number":139,"title":"Order the pressure valve","done":false}]}"""
        return listOf(
            """"message_id":"m1","conversation_id":"c1","source":{"kind":"message","id":"m1"},"contact":{"id":"p1","name":"Maria Alvarez"}""",
            """"source_message":{"id":"m1","body":"Can you come by Thursday and swap the faucet? The old one drips all night.","created_at":"2026-12-20T14:58:00Z","direction":"inbound"}""",
            """"due_on":"${ZonedDateTime.now().minusDays(2).toLocalDate()}","assignee_ids":["usr_1","usr_3"]""",
            """"description":"Brushed nickel, single handle.\nBring the shutoff valve and a basin wrench."""",
            """"addr_street":"14 Birch Lane","addr_unit":"Unit 2","addr_city":"Napa","addr_state":"CA","addr_postal_code":"94559","addr_provenance":"message"""",
            """"priority":"urgent","labels":[{"id":"tg1","name":"Repeat customer"},{"id":"tg2","name":"Landlord"}]""",
            """"repeat":{"kind":"schedule","unit":"month","every":6}""",
            """"checklist":[{"id":"l1","text":"Shut off the water","done":true},{"id":"l2","text":"Swap both valves","done":false},{"id":"l3","text":"Photo of the finished sink","done":false}]""",
            """"attachments":[{"id":"a1","source":"message","kind":"file","file_name":"Quote 1042.pdf","content_type":"application/pdf","size_bytes":182044,"created_at":"2026-12-20T14:58:00Z"}]""",
        )
    }

    /** Two visits' photos, and a link the customer already has. */
    private fun photoTask(): List<String> {
        for ((index, id) in listOf("a1", "a2", "a3", "a4").withIndex()) {
            extraJson["/v1/attachments/$id/url"] = """{"url":"${samplePhoto(index)}","expires_at":"2027-01-20T15:00:00Z"}"""
        }
        return listOf(
            """"conversation_id":"c1","contact":{"id":"p1","name":"Maria Alvarez"},"allowed_actions":["complete","share_photos"]""",
            """"photo_share":{"expires_at":"2027-01-20T15:00:00Z"}""",
            """"attachments":[
              {"id":"a1","source":"note","kind":"image","note_id":"n1","work_phase":"before","added_by_user_id":"usr_3","created_at":"2026-12-20T15:00:00Z"},
              {"id":"a2","source":"note","kind":"image","note_id":"n1","work_phase":"before","added_by_user_id":"usr_3","created_at":"2026-12-20T15:00:00Z"},
              {"id":"a3","source":"note","kind":"image","note_id":"n2","work_phase":"after","added_by_user_id":"usr_3","created_at":"2026-12-20T18:00:00Z"},
              {"id":"a4","source":"note","kind":"image","note_id":"n3","added_by_user_id":"usr_3","created_at":"2026-12-20T18:30:00Z"},
              {"id":"a5","source":"note","kind":"file","file_name":"permit.pdf","note_id":"n3","added_by_user_id":"usr_3","created_at":"2026-12-20T18:30:00Z"}
            ]""",
        )
    }

    /** A plain picture of its own colour, so a screen of photos doesn't come out blank. */
    private fun samplePhoto(index: Int): String {
        val bitmap = android.graphics.Bitmap.createBitmap(240, 240, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bitmap)
        canvas.drawColor(android.graphics.Color.HSVToColor(floatArrayOf(30f + index * 50f, 0.25f, 0.85f)))
        val panel = android.graphics.Paint().apply { color = android.graphics.Color.HSVToColor(floatArrayOf(200f + index * 30f, 0.3f, 0.45f)) }
        canvas.drawRect(70f, 50f, 170f, 200f, panel)
        // Robolectric's pixel buffers have to be first used from this thread, not the loader's.
        bitmap.copyPixelsToBuffer(java.nio.IntBuffer.allocate(240 * 240))
        val file = java.io.File.createTempFile("photo", ".png").apply { deleteOnExit() }
        file.outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        return file.toURI().toString()
    }

    private fun hiddenTask() = listOf(
        """"viewer_level":"none","message_id":"m1","conversation_id":"c1","contact":{"id":"p1","name":"Maria Alvarez"}""",
        """"due_on":"${ZonedDateTime.now().plusDays(1).toLocalDate()}","assignee_ids":["usr_1"]""",
    )

    // --- 7b. new task -----------------------------------------------------------------------

    @Test fun `new-task-empty light`() = newTask("new-task-empty", dark = false)
    @Test fun `new-task-empty dark`() = newTask("new-task-empty", dark = true)

    @Test fun `new-task-typed light`() = newTask("new-task-typed", dark = false) { typeNewTask() }
    @Test fun `new-task-typed dark`() = newTask("new-task-typed", dark = true) { typeNewTask() }

    @Test fun `new-task-from-text light`() = newTask("new-task-from-text", dark = false, start = fromText(), waitFor = "From the message")
    @Test fun `new-task-from-text dark`() = newTask("new-task-from-text", dark = true, start = fromText(), waitFor = "From the message")

    @Test fun `new-task-from-text-fr light`() =
        newTask("new-task-from-text-fr", dark = false, start = fromText(), locale = MessageLocale.FR_CA, waitFor = "Vous")

    @Test fun `new-task-large-text light`() = newTask("new-task-large-text", dark = false, fontScale = 2f) { typeNewTask() }

    @Test fun `new-task-large-text-fr light`() =
        newTask("new-task-large-text-fr", dark = false, start = fromText(), fontScale = 2f, locale = MessageLocale.FR_CA, waitFor = "Vous")

    @Test fun `new-task-due-large-text light`() =
        newTask("new-task-due-large-text", dark = false, fontScale = 2f, locale = MessageLocale.FR_CA, waitFor = "Vous") {
            press("Ajouter une échéance", then = "La semaine prochaine")
        }

    @Test fun `new-task-one-person light`() = newTask("new-task-one-person", dark = false, members = MEMBERS_JSON, waitFor = "More")

    private fun newTask(
        name: String,
        dark: Boolean,
        start: NewTaskStart = NewTaskStart(),
        members: String = TEAM_MEMBERS_JSON,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
        waitFor: String = "You",
        afterShow: () -> Unit = {},
    ) {
        if (locale != MessageLocale.EN || fontScale != 1f) setUpPhone(locale, fontScale)
        membersJson = members
        extraJson["/v1/me"] = """{"user_id":"usr_1","display_name":"Jordan Lee","memberships":[]}"""
        extraJson["/v1/company/ai-settings"] = """{"enrich_task_address":true,"enrich_task_due":true}"""
        extraJson["/v1/tasks/enrich"] =
            """{"address":{"street":"14 Birch Lane","city":"Napa","state":"CA"},"address_provenance":"message","due_at":"${ZonedDateTime.now().plusDays(2).withHour(9).withMinute(0).toInstant()}"}"""
        openTasksJson = openTasksJson()
        shoot(
            name,
            dark,
            settle = true,
            afterShow = {
                waitForText(waitFor)
                afterShow()
            },
        ) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                tasksTab()
                NewTaskSheet(graph, "co_1", start, onDismiss = {})
            }
        }
    }

    private fun typeNewTask() {
        compose.onNodeWithContentDescription("What needs doing?").performTextInput("Fix Maria's sink tomorrow 9am @Sam #high")
        waitForText("High")
    }

    private fun fromText() = NewTaskStart(
        title = "Can you come by Friday at 9 and look at the sink?",
        customer = NewTaskCustomer("Maria Alvarez", conversationId = "c1"),
        source = NewTaskSource.Text("m1", "Can you come by Friday at 9 and look at the sink? It's leaking again. 14 Birch Lane, Napa"),
    )

    // --- 8. contact --------------------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h2000dp-xhdpi")
    fun `contact light`() = contact("contact", dark = false)

    @Test @Config(qualifiers = "w390dp-h2000dp-xhdpi")
    fun `contact dark`() = contact("contact", dark = true)

    @Test @Config(qualifiers = "fr-rCA-w360dp-h2000dp-xhdpi")
    fun `contact in French`() = contact("contact-fr", dark = false, widthDp = 360, locale = MessageLocale.FR_CA)

    @Test fun `contact with nothing filled in`() = contact(
        "contact-empty",
        dark = false,
        heightDp = 844,
        contact = Contact(
            id = "p1", phone_e164 = "+14155550134", created_at = "2026-06-02T12:00:00Z", updated_at = "2026-06-02T12:00:00Z",
        ),
        hasHistory = false,
    )

    @Test fun `contact opted out and blocked`() {
        extraJson["/v1/blocked-senders"] = """{"data":[{"id":"b1","phone_e164":"+14155550134"}],"next_cursor":null}"""
        contact("contact-stopped", dark = false, heightDp = 844, contact = fullContact().copy(opted_out = true, opt_out_source = "manual"))
    }

    @Test fun `contact stopped by their own text`() =
        contact("contact-stopped-stop", dark = false, heightDp = 844, contact = fullContact().copy(opted_out = true, opt_out_source = "stop_keyword"))

    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `contact opted out in French`() = contact(
        "contact-stopped-fr", dark = true, widthDp = 360, heightDp = 800, locale = MessageLocale.FR_CA,
        contact = fullContact().copy(opted_out = true, opt_out_source = "manual"),
    )

    @Test @Config(qualifiers = "w390dp-h2000dp-xhdpi")
    fun `contact form`() = contact("contact-edit", dark = false) { press("Edit", "Edit contact") }

    @Test @Config(qualifiers = "fr-rCA-w360dp-h2000dp-xhdpi")
    fun `contact form in French`() = contact("contact-edit-fr", dark = true, widthDp = 360, locale = MessageLocale.FR_CA) {
        press("Modifier", "Modifier le client")
    }

    @Test @Config(qualifiers = "w390dp-h2000dp-xhdpi")
    fun `contact calls`() = contact("contact-fold", dark = false) {
        compose.onNodeWithText("Calls").performClick()
        compose.onNodeWithText("Conversations").performClick()
    }

    @Test @Config(qualifiers = "w390dp-h2000dp-xhdpi")
    fun `contact history`() = contact("contact-history", dark = false) { compose.onNodeWithText("What happened").performClick() }

    @Test fun `contact on a phone`() = contact("contact-phone", dark = false, heightDp = 844)

    private fun contact(
        name: String,
        dark: Boolean,
        widthDp: Int = 390,
        heightDp: Int = 2000,
        locale: String = MessageLocale.EN,
        contact: Contact = fullContact(),
        /** Tasks, calls, photos and texts, as a customer of two years has. */
        hasHistory: Boolean = true,
        afterShow: () -> Unit = {},
    ) {
        membersJson = TEAM_MEMBERS_JSON
        extraJson["/v1/contacts/p1"] = Json.encodeToString(contact)
        extraJson["/v1/contact-fields"] = """{"data":[
            {"key":"gate","label":"Gate code","kind":"text","position":0},
            {"key":"dog","label":"Dog on site","kind":"checkbox","position":1},
            {"key":"parking","label":"Parking","kind":"select","options":["Driveway","Street"],"position":2}]}"""
        if (hasHistory) {
            openTasksJson = openTasksJson()
            customerTasksJson = customerTasks()
            customerDoneJson = listOf("Clear the gutters", "Fit the outdoor tap", "Send the invoice for Alder St")
                .mapIndexed { i, title -> taskJson("cd$i", title, "\"done\":true") }.joinToString(",", "[", "]")
            callsJson = LONG_CALLS_JSON
            conversationsJson = Json.encodeToString(Page(customerConversations(), null))
            extraJson["/v1/contacts/p1/attachments"] = galleryJson()
        } else {
            callsJson = EMPTY_PAGE_JSON
            conversationsJson = EMPTY_PAGE_JSON
            extraJson["/v1/contacts/p1/activity"] = EMPTY_PAGE_JSON
            extraJson["/v1/contacts/p1/attachments"] = EMPTY_PAGE_JSON
        }
        graph.storeCache.flowOf<Contact>(CacheKeys.contact("co_1", "p1")).value = contact
        shoot(name, dark, heightDp = heightDp, widthDp = widthDp, settle = true, afterShow = {
            repeat(10) {
                Thread.sleep(100)
                compose.waitForIdle()
            }
            afterShow()
        }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                ContactDetailScreen(
                    graph = graph,
                    mutations = ContactMutations(graph.api, server.url("/").toString().trimEnd('/')),
                    companyId = "co_1",
                    contactId = "p1",
                    onBack = {},
                    onOpenConversation = {},
                    onOpenTask = {},
                    onComposeNew = {},
                    onComposeNumber = { _, _ -> },
                    canDelete = true,
                    role = "owner",
                )
            }
        }
    }

    private fun fullContact() = CONTACT.copy(
        business_name = "Birch Lane Property Group",
        notes = "Prefers texts before 5pm. The side door sticks, so lift it as you push.",
        phones = listOf(ContactPhone(id = "ph1", phone_e164 = "+14155550177", label = "Office")),
        addresses = listOf(
            ContactAddress(id = "ad1", address = "14 Alder St, Oakland CA", is_primary = true),
            ContactAddress(id = "ad2", label = "Rental", address = "88 Mill Road, Unit 4, Berkeley CA"),
        ),
        tags = listOf(ContactTag("tg1", "Repeat customer"), ContactTag("tg2", "Landlord")),
        custom_fields = mapOf("gate" to "4821", "dog" to "yes"),
        consent_source = "inbound_sms",
        consent_at = "2026-06-02T12:00:00Z",
        timezone_resolved = "America/Los_Angeles",
        timezone_source = "area_code",
        locale = "fr-CA",
        created_by_name = "Jordan Lee",
        updated_by_name = "Priya Nair",
    )

    private fun customerTasks(): String {
        val today = ZonedDateTime.now().truncatedTo(ChronoUnit.HOURS)
        fun day(offset: Long) = "\"due_on\":\"${today.plusDays(offset).toLocalDate()}\""
        return listOf(
            taskJson("ct1", "Send the final invoice", day(-2), "\"assignee_ids\":[\"usr_1\"]"),
            taskJson("ct2", "Replace the kitchen faucet", "\"scheduled_at\":\"${today.plusDays(1).withHour(9).toInstant()}\"", "\"assignee_ids\":[\"usr_2\"]"),
            taskJson("ct3", "Quote the water heater swap and measure the closet it has to fit in", day(3)),
            taskJson("ct4", "Call back about the permit", day(9)),
            taskJson("ct5", "Inspect the boiler", day(30)),
            taskJson("ct6", "Re-pipe the laundry room", "\"due_on\":null"),
            taskJson("ct7", "Collect the old fixtures", "\"due_on\":null"),
        ).joinToString(",", "[", "]")
    }

    private fun customerConversations() = listOf(
        conversation("c1", "Dana Whitcomb", unread = false, snippet = "Can you come by Tuesday morning?"),
        conversation("c2", "Dana Whitcomb", unread = false, snippet = "Thanks, the tap works now.", closed = true),
    ).map { it.copy(contact_id = "p1") }

    private fun galleryJson() = (1..5).joinToString(",", """{"data":[""", """],"next_cursor":null}""") {
        val name = if (it == 5) "\"file_name\":\"Quote.pdf\",\"content_type\":\"application/pdf\"" else "\"content_type\":\"image/png\""
        """{"id":"g$it","source":"message","kind":"image",$name,"created_at":"2026-07-1${it}T12:00:00Z","url":"${server.url("/photo.png")}"}"""
    }

    // --- 9. timestamp ------------------------------------------------------------------

    @Test fun `timestamp light`() = shoot("timestamp", dark = false) { timestamp() }
    @Test fun `timestamp dark`() = shoot("timestamp", dark = true) { timestamp() }

    @Composable
    private fun timestamp() {
        val iso = "2026-07-14T15:42:00Z"
        Column(Modifier.fillMaxSize().padding(18.dp)) {
            PaperCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text("Dana Whitcomb", style = MaterialTheme.typography.titleSmall)
                    Text("Can you come by Tuesday morning?", style = MaterialTheme.typography.bodyMedium)
                    Timestamp(iso, style = TimestampFormat.Style.SHORT)
                }
            }
            Spacer(Modifier.height(6.dp))
            // The tip a long-press raises, drawn in place because a popup window is not captured.
            ExactTimeTip(TimestampFormat.exact(iso))
        }
    }

    // --- 10. account-sheet --------------------------------------------------------------

    @Test fun `account-sheet light`() = shoot("account-sheet", dark = false) { accountSheet() }
    @Test fun `account-sheet dark`() = shoot("account-sheet", dark = true) { accountSheet() }

    @Composable
    private fun accountSheet() = AccountSheetContent(
        me = previewMe(),
        companyId = "co_1",
        unreadNotifications = 2,
        theme = "system",
        onSelectTheme = {},
        onOpenContacts = {},
        onOpenNotifications = {},
        onOpenSettings = {},
        onSwitchWorkspace = {},
        onSignOut = {},
        onDismiss = {},
    )

    // --- 11. trash ----------------------------------------------------------------------

    @Test fun `trash light`() = shoot("trash", dark = false, settle = true) { trash() }
    @Test fun `trash dark`() = shoot("trash", dark = true, settle = true) { trash() }
    @Test fun `trash-open light`() =
        shoot("trash-open", dark = false, settle = true, afterShow = { pressRow("555-0188") }) { trash() }

    @Test fun `trash-note light`() =
        shoot("trash-note", dark = false, settle = true, afterShow = { pressRow("Grace Lin") }) { trash() }

    @Test fun `trash-last-day light`() =
        shoot("trash-last-day", dark = false, settle = true, afterShow = { pressRow("Priya Nair") }) { trash() }

    @Test fun `trash-delete light`() =
        shoot("trash-delete", dark = false, settle = true, afterShow = { pressRow("555-0188"); pressRow("Delete forever") }) { trash() }

    @Test fun `trash-photo light`() = trashedPhoto(dark = false)
    @Test fun `trash-photo dark`() = trashedPhoto(dark = true)

    private fun trashedPhoto(dark: Boolean) {
        extraJson["/v1/trash/file/f1/url"] =
            """{"url":"${server.url("/photo.png")}","expires_at":"2026-12-01T00:00:00Z"}"""
        shoot("trash-photo", dark, settle = true, afterShow = { pressRow("Marta Reyes") }) { trash() }
    }

    private fun pressRow(text: String) {
        compose.onNode(hasText(text, substring = true) and hasClickAction()).performScrollTo().performClick()
        compose.waitForIdle()
    }

    @Composable
    private fun trash() {
        val now = java.time.Instant.now()
        fun row(kind: String, id: String, deletedDaysAgo: Long, build: (TrashItem) -> TrashItem) = build(
            TrashItem(
                id = id,
                kind = kind,
                deleted_at = now.minus(java.time.Duration.ofDays(deletedDaysAgo)).toString(),
                deleted_by_user_id = if (id == "cv1") "usr_1" else null,
                purge_after = now.plus(java.time.Duration.ofDays(30 - deletedDaysAgo)).toString(),
            ),
        )
        graph.storeCache.flowOf<Page<TrashItem>>(CacheKeys.trash("co_1")).value = Page(
            data = listOf(
                row("conversation", "cv1", 1) {
                    it.copy(conversation = TrashConversationDetail("Dana Whitcomb", "+14165550134", 12))
                },
                row("message", "m1", 3) {
                    it.copy(message = TrashMessageDetail(null, "+14165550188", "cv2", "outbound", "See you Tuesday at 9, bring the long ladder.", listOf(TrashLinkedTask("t1", 7, trashed = true, title = "Replace the tap"))))
                },
                row("message", "m2", 4) {
                    it.copy(message = TrashMessageDetail("Grace Lin", null, "cv3", "note", "Gate code changed, ask at the desk."))
                },
                row("file", "f1", 5) {
                    it.copy(file = TrashFileDetail("Marta Reyes", "+14165550123", "IMG_4021.jpg", "image/png"))
                },
                row("call", "call1", 9) {
                    it.copy(call = TrashCallDetail("Sam Okafor", null, "answered", now.toString(), true))
                },
                row("voicemail", "call2", 29) {
                    it.copy(voicemail = TrashVoicemailDetail("Priya Nair", null, now.toString(), 42))
                },
            ),
        )
        TrashScreen(graph = graph, companyId = "co_1", meUserId = "usr_1")
    }

    // --- a full list of greetings --------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h1600dp-xhdpi")
    fun `greetings-full light`() = fullGreetings(dark = false)

    @Test @Config(qualifiers = "w390dp-h1600dp-xhdpi")
    fun `greeting-pressed light`() = fullGreetings("greeting-pressed", dark = false) {
        compose.onNodeWithText("Greeting 5").performScrollTo().performClick()
        compose.waitForIdle()
    }

    @Test @Config(qualifiers = "w390dp-h1600dp-xhdpi")
    fun `greetings-full dark`() = fullGreetings(dark = true)

    private fun fullGreetings(name: String = "greetings-full", dark: Boolean, then: () -> Unit = {}) {
        val names = listOf("Main greeting", "After hours") + (3..25).map { "Greeting $it" }
        val rows = names.mapIndexed { index, name ->
            """{"id":"g$index","name":"$name","duration_ms":${6000 + index * 700},"in_use":${index < 2}}"""
        }
        extraJson["/v1/voicemail-greetings"] = """{"data":$rows}"""
        shoot(name, dark, heightDp = 1600, settle = true, afterShow = {
            compose.waitUntil(timeoutMillis = 10_000) {
                compose.waitForIdle()
                compose.onAllNodes(shutCard).fetchSemanticsNodes().isNotEmpty()
            }
            compose.openCard()
            val button = hasText("Record another") and hasClickAction()
            compose.waitUntil(timeoutMillis = 10_000) {
                compose.waitForIdle()
                compose.onAllNodes(button).fetchSemanticsNodes().isNotEmpty()
            }
            compose.onAllNodes(button)[0].performScrollTo().performClick()
            compose.waitForIdle()
            then()
        }) { callingChoiceNote() }
    }

    // --- 12. tasks ----------------------------------------------------------------------

    @Test fun `tasks light`() = tasks("tasks", dark = false)
    @Test fun `tasks dark`() = tasks("tasks", dark = true)

    @Test fun `tasks-selecting light`() = tasks("tasks-selecting", dark = false) { selectTwoTasks() }
    @Test fun `tasks-selecting dark`() = tasks("tasks-selecting", dark = true) { selectTwoTasks() }

    @Test fun `tasks-menu light`() = tasks("tasks-menu", dark = false) {
        compose.onNodeWithText("Call back about the permit").performTouchInput { longClick() }
        waitForText("Assign people…")
    }

    @Test fun `tasks-filter light`() = shoot("tasks-filter", dark = false) { taskFilter() }
    @Test fun `tasks-filter dark`() = shoot("tasks-filter", dark = true) { taskFilter() }

    @Test @Config(qualifiers = "w390dp-h1400dp-xhdpi")
    fun `tasks-done light`() = tasks("tasks-done", dark = false, heightDp = 1400) { showDoneTasks() }

    @Test @Config(qualifiers = "w390dp-h1400dp-xhdpi")
    fun `tasks-done dark`() = tasks("tasks-done", dark = true, heightDp = 1400) { showDoneTasks() }

    @Test fun `tasks-directions light`() = tasks("tasks-directions", dark = false) { filterToOnePerson() }

    @Test fun `tasks-empty light`() = tasks("tasks-empty", dark = false, open = "[]", waitFor = "No open tasks.")
    @Test fun `tasks-empty dark`() = tasks("tasks-empty", dark = true, open = "[]", waitFor = "No open tasks.")

    @Test fun `tasks-no-match light`() = tasks("tasks-no-match", dark = false) { searchForNothing() }

    @Test fun `tasks-loading light`() {
        membersJson = TEAM_MEMBERS_JSON
        tasksDelaySeconds = 6
        shoot("tasks-loading", dark = false, settle = true) { tasksTab() }
    }

    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `tasks-fr light`() = tasks("tasks-fr", dark = false, widthDp = 360, heightDp = 800, locale = MessageLocale.FR_CA)
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `tasks-fr dark`() = tasks("tasks-fr", dark = true, widthDp = 360, heightDp = 800, locale = MessageLocale.FR_CA)

    @Test fun `tasks-fr-selecting light`() =
        tasks("tasks-fr-selecting", dark = false, locale = MessageLocale.FR_CA) {
            selectTwoTasks(more = "Plus", select = "Sélectionner des tâches")
        }

    @Test fun `tasks-large-text light`() = tasks("tasks-large-text", dark = false, fontScale = 1.8f)

    @Test fun `tasks-large-text-selecting light`() =
        tasks("tasks-large-text-selecting", dark = false, fontScale = 1.8f) { selectTwoTasks() }

    @Test fun `tasks-one-person light`() = tasks("tasks-one-person", dark = false, members = MEMBERS_JSON)

    @Test fun `planner light`() = planner("planner", dark = false)
    @Test fun `planner dark`() = planner("planner", dark = true)
    @Test fun `planner day off light`() = planner("planner-day-off", dark = false, sheet = false) { showDayOff() }
    @Test fun `planner day off dark`() = planner("planner-day-off", dark = true, sheet = false) { showDayOff() }
    @Test fun `planner free name light`() = planner("planner-free-name", dark = false, sheet = false) {
        compose.onNode(hasText("Priya Nair") and hasClickAction()).performScrollTo().performClick()
        waitForText("Time off")
    }
    @Test fun `planner another day light`() = planner("planner-another-day", dark = false, sheet = false) {
        val next = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(1)
        // On a Sunday tomorrow is in the week after.
        if (next.dayOfWeek == java.time.DayOfWeek.MONDAY) {
            compose.onNodeWithContentDescription("Next week").performClick()
            compose.waitForIdle()
        }
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(next, "en"), substring = true).performClick()
        waitForText("Call back about the permit")
    }
    @Test fun `planner not working light`() = planner("planner-not-working", dark = false, sheet = false) {
        compose.onNodeWithText("Not working: Ada Moss").performScrollTo().performClick()
        compose.onNodeWithText("Ada Moss").performScrollTo().performClick()
        waitForText("Time off")
    }
    @Test fun `planner to book light`() = planner("planner-to-book", dark = false, sheet = false) { openToBook() }
    @Test fun `planner booking light`() = planner("planner-booking", dark = false) { openBooking() }
    @Test fun `planner booking dark`() = planner("planner-booking", dark = true) { openBooking() }
    @Test fun `planner repeating visit light`() = planner("planner-repeating", dark = false) { openRepeating() }
    @Test fun `planner repeating menu light`() = planner("planner-repeating-menu", dark = false, sheet = false) {
        openRepeating()
        compose.onNodeWithContentDescription("More actions").performClick()
    }
    @Test fun `planner book a task light`() = planner("planner-book-a-task", dark = false, sheet = false) {
        compose.onNodeWithContentDescription("Book a task").performClick()
        waitForText("Replace kitchen shutoff valve")
    }
    @Test fun `planner move visits light`() = planner("planner-move-visits", dark = false) {
        compose.onNode(hasText("Dana Brightside") and hasClickAction()).performScrollTo().performClick()
        // A day off with visits has a button that says the same.
        val inMenu = hasText("Move visits") and hasAnyAncestor(isPopup())
        compose.waitUntil(10_000) { compose.onAllNodes(inMenu).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(inMenu).performClick()
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Was ", substring = true)).fetchSemanticsNodes().isNotEmpty() }
    }
    @Test fun `planner new booking light`() = planner("planner-new-booking", dark = false) { openNewBooking() }
    @Test fun `planner time off light`() = planner("planner-time-off", dark = false) { openTimeOff() }
    @Test fun `planner time off dark`() = planner("planner-time-off", dark = true) { openTimeOff() }
    @Test fun `planner hours light`() = planner("planner-hours", dark = false) { openHours() }
    @Test fun `planner hours dark`() = planner("planner-hours", dark = true) { openHours() }

    @Test fun `planner move day light`() = planner("planner-move-day", dark = false) { openMoveDay() }
    @Test fun `planner move day dark`() = planner("planner-move-day", dark = true) { openMoveDay() }
    @Test fun `planner book all light`() = planner("planner-book-all", dark = false) { openBookAll() }

    private fun planner(name: String, dark: Boolean, sheet: Boolean = true, open: (() -> Unit)? = null) = shoot(
        name,
        dark,
        afterShow = {
            waitForText("3 tasks to book")
            open?.invoke()
        },
        captureTag = "planner-sheet".takeIf { sheet && open != null },
    ) {
        Planner(graph = graph, companyId = "co_1", role = "owner", meUserId = "usr_1", timezone = "UTC", onClose = {}, onOpenTask = {})
    }

    private fun openBooking() {
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitForText("Save")
    }

    private fun openRepeating() {
        compose.onNodeWithText("Clean the café kitchen").performScrollTo().performClick()
        waitForText("Save")
    }

    private fun showDayOff() {
        compose.onNodeWithTag("planner-days").performTouchInput { swipeUp() }
    }

    private fun openToBook() {
        compose.onNodeWithText("3 tasks to book").performClick()
        waitForText("Replace kitchen shutoff valve")
    }

    private fun openMoveDay() {
        compose.onNodeWithText("Move day").performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Was ", substring = true)).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun openBookAll() {
        compose.onNodeWithText("Book all").performClick()
        waitForText("No room")
    }

    private fun openNewBooking() {
        openToBook()
        compose.onNodeWithText("Replace kitchen shutoff valve").performScrollTo().performClick()
        waitForText("Book")
    }

    private fun openTimeOff() {
        compose.onNodeWithContentDescription("Time off for Lee Brennan", substring = true).performScrollTo().performClick()
        waitForText("Weekly hours")
    }

    private fun openHours() {
        openTimeOff()
        compose.onNodeWithText("Weekly hours").performClick()
        waitForText("Use company hours")
    }

    private fun waitForText(text: String) = waitFor(hasText(text))

    /** Long, because the first test of a class also pays for starting everything. */
    private fun waitFor(matcher: SemanticsMatcher) =
        compose.waitUntil(30_000) { compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty() }

    private fun plannerWeekJson(): String {
        val today = java.time.LocalDate.now(java.time.ZoneOffset.UTC)
        val monday = today.with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY))
        val days = (0L until 14).map { monday.plusDays(it) }
        // Everybody has the same weekday off, well away from today.
        val shut = today.plusDays(4).dayOfWeek
        fun hours(vararg closed: java.time.DayOfWeek) = java.time.DayOfWeek.entries.joinToString(",", "{", "}") {
            val day = it.name.take(3).lowercase()
            if (it == shut || it in closed) "\"$day\":null" else "\"$day\":{\"open\":\"08:00\",\"close\":\"17:00\"}"
        }
        fun week(free: String = "08:00", off: (java.time.LocalDate) -> Boolean) = days.joinToString(",", "{", "}") {
            "\"$it\":{\"off\":${off(it)},\"start\":\"08:00\",\"end\":\"17:00\",\"free\":\"${if (it == today) free else "08:00"}\"}"
        }
        val open = week { it.dayOfWeek == shut }
        val lee = week { it.dayOfWeek == shut || it in today..today.plusDays(2) }
        return """
            {"today":"$today","days":[${days.joinToString(",") { "\"$it\"" }}],"more_tasks":false,
              "people":[
                {"id":"usr_1","name":"Dana Brightside","hours":${hours()},"own_hours":false,"days":$open},
                {"id":"usr_2","name":"Sam Rivera","hours":${hours()},"own_hours":false,"days":${week("10:00") { it.dayOfWeek == shut }}},
                {"id":"usr_3","name":"Priya Nair","hours":${hours()},"own_hours":false,"days":$open},
                {"id":"usr_4","name":"Lee Brennan","hours":${hours()},"own_hours":true,"days":$lee,
                  "time_off":[{"id":"o1","from":"$today","to":"${today.plusDays(2)}"},{"id":"o2","from":"${today.plusDays(20)}","to":"${today.plusDays(20)}"}]},
                {"id":"usr_5","name":"Ada Moss","hours":${hours(today.dayOfWeek)},"own_hours":true,"days":${week { it.dayOfWeek == shut || it.dayOfWeek == today.dayOfWeek }}}
              ],
              "tasks":[
                {"id":"t1","title":"Replace kitchen shutoff valve","due":"${today.minusDays(3)}","done":false,"booked":false,"minutes":40,"assignee_ids":["usr_2"]},
                {"id":"t2","title":"Inspect sink leak","due":null,"done":false,"booked":true,"minutes":null,"assignee_ids":["usr_1"]},
                {"id":"t3","title":"Call back about the permit","due":"$today","done":false,"booked":true,"minutes":null,"assignee_ids":["usr_1"]},
                {"id":"t4","title":"Paint the Harris house, exterior","due":"${today.plusDays(5)}","done":false,"booked":false,"minutes":null,"assignee_ids":[]},
                {"id":"t5","title":"Clean the café kitchen","done":false,"booked":true,"repeats":true,"repeat":{"kind":"schedule","unit":"week","every":1},"assignee_ids":["usr_2"]},
                {"id":"t6","title":"Hang the gutters at Cypress Ave","done":false,"booked":true,"assignee_ids":[]},
                {"id":"t7","title":"Quote the Alvarez deck","done":false,"booked":false,"assignee_ids":[]},
                {"id":"t8","title":"Fix the laundry drain","done":false,"booked":true,"assignee_ids":["usr_4"]},
                {"id":"t9","title":"Swap the kitchen faucet","done":true,"booked":true,"assignee_ids":["usr_2"]}
              ],
              "bookings":[
                {"id":"b7","task_id":"t9","assignee_id":"usr_2","date":"$today","start":"08:00","end":"10:00"},
                {"id":"b1","task_id":"t2","assignee_id":"usr_1","date":"$today","start":"09:00","end":"11:00","warning":{"reason":"overlap","title":"Call back about the permit"}},
                {"id":"b2","task_id":"t3","assignee_id":"usr_1","date":"$today","start":"10:30","end":"11:00","warning":{"reason":"overlap","title":"Inspect sink leak"}},
                {"id":"b4","task_id":"t5","assignee_id":"usr_2","date":"$today","start":"13:00","end":"16:00"},
                {"id":"b5","task_id":"t6","date":"$today","start":"08:00","end":"12:00"},
                {"id":"b6","task_id":"t8","assignee_id":"usr_4","date":"$today","start":"13:00","end":"15:00","warning":{"reason":"off"}},
                {"id":"b8","task_id":"t2","assignee_id":"usr_1","date":"${today.minusDays(1)}","start":"09:00","end":"11:00"},
                {"id":"b9","task_id":"t3","assignee_id":"usr_2","date":"${today.plusDays(1)}","start":"09:00","end":"11:00"},
                {"id":"b3","task_id":"t2","assignee_id":"usr_1","date":"${days[7]}","start":"09:00","end":"11:00"}
              ]}
        """.trimIndent()
    }

    private fun plannerMoveJson(person: String?): String {
        val to = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(2)
        val visits = listOf(
            "" to """{"ids":["b5"],"task_id":"t6","title":"Hang the gutters at Cypress Ave","date":"$to","start":"08:00","end":"12:00","assignee_ids":[]}""",
            "usr_1" to """{"ids":["b1"],"task_id":"t2","title":"Inspect sink leak","date":"$to","start":"09:00","end":"11:00","assignee_ids":["usr_1"]}""",
            "usr_1" to """{"ids":["b2"],"task_id":"t3","title":"Call back about the permit","date":"$to","start":"11:00","end":"11:30","was":{"start":"10:30","end":"11:00"},"assignee_ids":["usr_1"]}""",
            "usr_2" to """{"ids":["b4"],"task_id":"t5","title":"Clean the café kitchen","date":"$to","start":"13:00","end":"16:00","assignee_ids":["usr_2"]}""",
            "usr_4" to """{"ids":["b6"],"task_id":"t8","title":"Fix the laundry drain","date":"$to","start":"13:00","end":"15:00","assignee_ids":["usr_4"],"warning":{"reason":"off"}}""",
        ).filter { (whose, _) -> person == null || whose == person }.joinToString(",") { it.second }
        return """
            {"to":"$to","visits":[$visits],
             "save":[{"id":"b1","task_id":"t2","assignee_id":"usr_1","date":"$to","start":"09:00","end":"11:00"}],"remove":[],"texts":["t2"]}
        """.trimIndent()
    }

    private fun plannerFillJson(): String {
        val next = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(2)
        return """
            {"people":["usr_1","usr_2"],"visits":[
              {"task_id":"t1","title":"Replace kitchen shutoff valve","date":"$next","start":"08:00","end":"08:40","assignee_ids":["usr_2"]},
              {"task_id":"t7","title":"Quote the Alvarez deck","date":"${next.plusDays(1)}","start":"08:00","end":"10:00","assignee_ids":["usr_1"]}
            ],"save":[{"id":"n1","task_id":"t1","assignee_id":"usr_2","date":"$next","start":"08:00","end":"08:40"},
              {"id":"n2","task_id":"t7","assignee_id":"usr_1","date":"${next.plusDays(1)}","start":"08:00","end":"10:00"}],
              "texts":["t1"],"left":1}
        """.trimIndent()
    }

    private fun tasks(
        name: String,
        dark: Boolean,
        widthDp: Int = 390,
        heightDp: Int = 844,
        open: String = openTasksJson(),
        members: String = TEAM_MEMBERS_JSON,
        locale: String = MessageLocale.EN,
        fontScale: Float = 1f,
        waitFor: String = "Replace the kitchen faucet",
        afterShow: () -> Unit = {},
    ) {
        openTasksJson = open
        membersJson = members
        shoot(
            name,
            dark,
            heightDp = heightDp,
            widthDp = widthDp,
            settle = true,
            afterShow = {
                waitForText(waitFor)
                afterShow()
            },
        ) {
            CompositionLocalProvider(
                LocalAppLocale provides locale,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
            ) { tasksTab() }
        }
    }

    @Composable
    private fun tasksTab() = TasksTab(graph = graph, companyId = "co_1", me = previewMe(), onOpenTask = {})

    private fun selectTwoTasks(more: String = "More", select: String = "Select tasks") {
        compose.onNodeWithContentDescription(more).performClick()
        waitForText(select)
        compose.onNodeWithText(select).performClick()
        compose.onNodeWithText("Order the pressure valve").performClick()
        compose.onNodeWithText("Replace the kitchen faucet").performClick()
    }

    /** The menu's own surface, since its popup window cannot be captured. */
    @Composable
    private fun taskFilter() {
        val filters = TaskListFilters(priorities = setOf(TaskPriority.URGENT), tagId = "tg1")
        val tags = listOf("Repeat customer", "Landlord").mapIndexed { index, name -> Tag(id = "tg${index + 1}", name = name) }
        Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp), horizontalAlignment = Alignment.End) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.weight(1f)) { TaskOwnerPicker(filters, onChange = {}, teammates = emptyList()) }
                TaskFilterMenu(filters, onChange = {}, tags)
            }
            Surface(
                shape = MaterialTheme.shapes.extraSmall,
                color = MaterialTheme.colorScheme.surfaceContainer,
                shadowElevation = 3.dp,
                modifier = Modifier.width(220.dp),
            ) {
                Column(Modifier.padding(vertical = 8.dp)) { TaskFilterItems(filters, {}, tags, onClear = {}) }
            }
        }
    }

    private fun showDoneTasks() {
        compose.onNodeWithText("Show done").performScrollTo().performClick()
        waitForText("Send the invoice for Alder St")
    }

    private fun filterToOnePerson() {
        openTasksJson = openTasksJson(onlyFor = "usr_1")
        compose.onNodeWithText("Everyone").performClick()
        waitForText("Just me")
        compose.onNodeWithText("Just me").performClick()
        waitForText("Directions")
    }

    private fun searchForNothing() {
        openTasksJson = "[]"
        compose.onNodeWithContentDescription("Search tasks").performClick()
        compose.onNode(hasSetTextAction()).performTextInput("skylight")
        waitForText("Show all tasks")
    }

    private fun openTasksJson(onlyFor: String? = null): String {
        val today = ZonedDateTime.now().truncatedTo(ChronoUnit.HOURS)
        fun day(offset: Long) = "\"due_on\":\"${today.plusDays(offset).toLocalDate()}\""
        fun booked(offset: Long, hour: Int) = "\"scheduled_at\":\"${today.plusDays(offset).withHour(hour).toInstant()}\""
        fun customer(name: String, street: String? = null) =
            "\"contact\":{\"id\":\"p-$name\",\"name\":\"$name\"}" + (street?.let { ",\"addr_street\":\"$it\"" } ?: "")
        fun people(vararg ids: String) = "\"assignee_ids\":[${ids.joinToString(",") { "\"$it\"" }}]"
        val tag = """"labels":[{"id":"tg1","name":"Repeat customer","color":null}]"""
        return listOf(
            taskJson("t1", "Order the pressure valve", day(-3), people("usr_1"), "\"priority\":\"urgent\""),
            taskJson("t2", "Replace the kitchen faucet", booked(0, 9), customer("Maria Alvarez", "14 Birch Lane"), people("usr_1")),
            taskJson(
                "t3", "Quote the water heater swap and measure the closet it has to fit in before the visit",
                booked(0, 13), customer("Priya Nair", "88 Alder Street"), people("usr_2", "usr_3"), tag,
            ),
            taskJson("t4", "Call back about the permit", day(0), people()),
            taskJson("t5", "Fit the laundry sink", booked(1, 8), customer("Sam Okafor", "9 Mill Road"), people("usr_1")),
            taskJson(
                "t6", "Service the boiler", day(1), customer("Marcus Bell"), people("usr_2"),
                """"repeat":{"kind":"schedule","unit":"year","every":1}""",
            ),
            taskJson("t7", "Drop off the spare keys", day(24), people("usr_3")),
            taskJson("t8", "Restock the van", people()),
        ).filter { onlyFor == null || "\"assignee_ids\":[\"$onlyFor\"" in it }.joinToString(",", "[", "]")
    }

    private fun doneTasksJson() = listOf(
        taskJson("d1", "Send the invoice for Alder St", "\"done\":true", "\"assignee_ids\":[\"usr_1\"]"),
        taskJson("d2", "Clear the gutters", "\"done\":true", "\"assignee_ids\":[\"usr_2\"]"),
    ).joinToString(",", "[", "]")

    private fun taskJson(id: String, title: String, vararg fields: String) =
        """{"id":"$id","company_id":"co_1","title":"$title","created_by_user_id":"usr_1",""" +
            """"created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z","subscribed":true,${fields.joinToString(",")}}"""

    // --- 13. contacts -------------------------------------------------------------------

    @Test fun `contacts light`() = shoot("contacts", dark = false, settle = true) { contacts() }
    @Test fun `contacts dark`() = shoot("contacts", dark = true, settle = true) { contacts() }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `contacts in French`() = shoot("contacts-fr", dark = false, heightDp = 800, widthDp = 360, settle = true) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { contacts() }
    }
    @Test fun `contacts menu`() = shoot("contacts-menu", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        compose.onNodeWithContentDescription("More").performClick()
    }) { contacts() }
    @Test fun `contacts filter`() = shoot("contacts-filter", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        compose.onNodeWithContentDescription("Filter").performClick()
        waitForText("Sort by")
    }) { contacts() }
    @Test fun `contacts sorted`() = shoot("contacts-sorted", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        // Only now: a first answer in another order scrolls that line out of sight.
        extraJson["/v1/contacts"] = page(contactRows().sortedBy { it.phone_e164 })
        compose.onNodeWithContentDescription("Filter").performClick()
        choose("Recently added")
    }) { contacts() }
    @Test fun `contacts filtered`() = shoot("contacts-filtered", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        extraJson["/v1/contacts"] = page(
            contactRows().filter { it.id in listOf("p3", "p12") }.map { it.copy(tags = listOf(ContactTag("tg2", "Landlord"))) },
        )
        compose.onNodeWithContentDescription("Filter").performClick()
        choose("Landlord")
    }) { contacts() }
    /** Presses one answer in the Filter sheet and goes back to the list. */
    private fun choose(answer: String) {
        waitForText("Sort by")
        // A tag's name is on the rows behind the sheet too, before its answer is in the sheet.
        val chip = hasText(answer) and isSelectable()
        waitFor(chip)
        compose.onNode(chip).performClick()
        compose.waitForIdle()
        compose.runOnUiThread {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.waitForIdle()
            compose.onAllNodes(hasText("Sort by")).fetchSemanticsNodes().isEmpty()
        }
    }
    @Test fun `contacts from this phone`() = shoot("contacts-from-phone", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Show contacts from this phone"))
    }) { contacts() }
    private fun pickTwo() {
        waitForText("Dana Reyes may be here twice")
        compose.onNodeWithText("Birch Lane Dental").performTouchInput { longClick(topCenter + Offset(0f, 8f)) }
        compose.onNodeWithText("Kofi Mensah").performClick()
        waitForText("2 selected")
    }
    @Test fun `contacts picking menu`() = shoot("contacts-picking-menu", dark = false, afterShow = {
        pickTwo()
        compose.onNodeWithContentDescription("More actions").performClick()
    }) { contacts() }
    @Test fun `contacts new`() = shoot("contacts-new", dark = false, afterShow = {
        compose.onNodeWithContentDescription("New contact").performClick()
        waitForText("Address")
    }) { contacts() }
    @Test fun `contacts picking`() = shoot("contacts-picking", dark = false, afterShow = {
        pickTwo()
    }) { contacts() }
    @Test fun `contacts merge`() = shoot("contacts-merge", dark = false, afterShow = {
        waitForText("Dana Reyes may be here twice")
        press("Dana Reyes may be here twice", "Which one do you want to keep?")
    }) { contacts() }
    @Test fun `contacts empty`() {
        extraJson["/v1/contacts"] = EMPTY_PAGE_JSON
        shoot("contacts-empty", dark = false, settle = true) {
            ContactsTab(graph = graph, companyId = "co_1", me = previewMe())
        }
    }
    @Test
    fun `new-text matches`() {
        extraJson["/v1/contacts"] = page(contactRows().filter { it.id in listOf("p5", "p6", "p10") })
        extraJson["/v1/blocked-senders"] = """{"data":[{"id":"b1","phone_e164":"+14155550170"}],"next_cursor":null}"""
        extraJson["/v1/me"] = Json.encodeToString(previewMe().copy(company = previewCompany()))
        shoot("new-text-matches", dark = false, settle = true, afterShow = {
            compose.waitUntil(5_000) { compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
            compose.onAllNodes(hasSetTextAction())[0].performTextInput("in")
            waitForText("Marcus Bell")
        }) {
            NewConversationScreen(graph, "co_1", previewMe(), prefillContactId = null, onCreated = {}, onBack = {})
        }
    }

    @Test fun `contacts consent`() = shoot("contacts-consent", dark = false, afterShow = {
        compose.onNodeWithContentDescription("More").performClick()
        press("Import contacts", "Everyone in this file agreed to be texted by this business.")
    }) { contacts() }
    @Test fun `import columns light`() = shoot("import-columns", dark = false) { importColumns() }
    @Test @Config(qualifiers = "w390dp-h1400dp-xhdpi")
    fun `import columns whole`() = shoot("import-columns-whole", dark = false, heightDp = 1400) { importColumns() }
    @Test fun `import columns dark`() = shoot("import-columns", dark = true) { importColumns() }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `import columns in French`() = shoot("import-columns-fr", dark = false, heightDp = 800, widthDp = 360) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { importColumns() }
    }
    @Test @Config(qualifiers = "w390dp-h1400dp-xhdpi")
    fun `import cards`() = shoot("import-cards", dark = false, heightDp = 1400) {
        val file = """
            BEGIN:VCARD
            FN:Dana Reyes
            TEL;TYPE=CELL:+14155550104
            NOTE:Call after 5
            URL:danareyes.example
            BDAY:1984-04-12
            CATEGORIES:Customer
            X-SPAM-SCORE:0
            END:VCARD
        """.trimIndent()
        ImportPropertiesSheet(VCardProperties.review(file.toByteArray()), onDismiss = {}, onConfirm = { _, _ -> })
    }
    @Test fun `import result`() = shoot("import-result", dark = false) { importResult() }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `import result in French`() = shoot("import-result-fr", dark = false, heightDp = 800, widthDp = 360) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { importResult() }
    }

    @Composable
    private fun importResult() {
        val leftOut = listOf(4 to "no phone number", 9 to "invalid phone: 555-0142", 12 to "invalid phone: 0151 555 0199",
            17 to "duplicate phone in file: +14155550104", 23 to "no phone number", 31 to "no phone number", 38 to "no phone number")
        val optedOut = listOf(6, 21).map {
            ImportResult.ImportRowError(it, "already opted out, consent not recorded: +141555501$it")
        }
        ImportReportSheet(
            ImportReport(
                ContactImportKind.CSV,
                ImportResult(
                    imported = 41,
                    updated = 3,
                    skipped = 7,
                    errors = leftOut.map { (row, reason) -> ImportResult.ImportRowError(row, reason) },
                    consent_refused = 2,
                    consent_refusals = optedOut,
                ),
                names = mapOf(4 to "Kofi Mensah", 6 to "Sam Okafor", 9 to "Ruth Adler", 12 to "Lena Fischer", 17 to "Dana Reyes"),
            ),
            onDismiss = {},
        )
    }

    @Composable
    private fun importColumns() {
        val file = """
            Mobile,Full name,Status,Balance,Street,Do not text
            +14155550104,Dana Reyes,Customer,0,14 Alder Street,
            +14155550177,Priya Nair,Lead,0,88 Alder Street,yes
            +14155550188,Sam Okafor,Past customer,240,9 Mill Road,
        """.trimIndent()
        val columns = ImportColumns.plan(file.toByteArray())!!.columns
        // The last one is guessed, so its note shows without a press.
        ImportColumnsSheet(columns, onDismiss = {}, onConfirm = { _, _ -> })
    }

    private fun contactRows(): List<Contact> {
        val now = java.time.Instant.now()
        fun person(
            id: String,
            name: String?,
            number: String,
            hoursAgo: Long,
            vararg tags: String,
            optedOut: Boolean = false,
        ) = CONTACT.copy(
            id = id,
            name = name,
            phone_e164 = "+1415555$number",
            last_activity_at = now.minus(java.time.Duration.ofHours(hoursAgo)).toString(),
            opted_out = optedOut,
            tags = tags.map { ContactTag(it, it) },
        )
        return listOf(
            person("p1", "Dana Reyes", "0104", 2, "VIP"),
            person("p2", "Priya Nair", "0177", 5),
            person("p3", "Aaron Whitfield", "0118", 26, "Property manager", "Net 30", "Gate code"),
            person("p4", "Sam Okafor", "0188", 30, optedOut = true),
            person("p5", null, "0199", 51),
            person("p6", "Marcus Bell", "0142", 75, optedOut = true),
            person("p7", "Dana Reyes", "0105", 120),
            person("p8", "Lena Fischer", "0121", 160, "Commercial"),
            person("p9", "Tom Alvarado", "0163", 220),
            person("p10", "Ingrid Solberg", "0170", 400),
            person("p11", "Maria Alvarez", "0112", 700),
            person("p12", "Birch Lane Dental", "0155", 900),
            person("p13", "Kofi Mensah", "0131", 1500),
            person("p14", "Ruth Adler", "0193", 2600),
        )
    }

    private fun page(rows: List<Contact>) = Json.encodeToString(Page(rows, null))

    @Composable
    private fun contacts() {
        extraJson["/v1/blocked-senders"] = """{"data":[{"id":"b1","phone_e164":"+14155550170"}],"next_cursor":null}"""
        extraJson["/v1/contacts/duplicates"] = """{"data":[{"contact_a":"p1","name_a":"Dana Reyes",
            "phone_a":"+14155550104","contact_b":"p7","name_b":"Dana Reyes","phone_b":"+14155550105","reason":"same_name"}]}"""
        graph.storeCache.flowOf<ContactsSnapshot>(CacheKeys.contacts("co_1")).value =
            ContactsSnapshot(contactRows().sortedWith(compareBy(nullsLast()) { it.name }), null)
        ContactsTab(graph = graph, companyId = "co_1", me = previewMe(), onOpenBlockedNumbers = {})
    }

    // --- 14. notifications ----------------------------------------------------------------

    @Test fun `notifications light`() = shoot("notifications", dark = false, settle = true) { notificationList() }
    @Test fun `notifications dark`() = shoot("notifications", dark = true, settle = true) { notificationList() }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `notifications in French`() = shoot("notifications-fr", dark = false, heightDp = 800, widthDp = 360, settle = true) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { notificationList() }
    }

    @Test fun `notifications paused`() = shoot("notifications-paused", dark = false, settle = true) {
        notificationList(paused(email = true, push = true))
    }
    @Test fun `notifications paused email`() = shoot("notifications-paused-email", dark = false, settle = true) {
        notificationList(paused(email = true, push = false))
    }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `notifications paused in French`() =
        shoot("notifications-paused-fr", dark = false, heightDp = 800, widthDp = 360, settle = true) {
            CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) {
                notificationList(paused(email = true, push = true))
            }
        }

    private fun paused(email: Boolean, push: Boolean): String {
        val midnight = ZonedDateTime.now().toLocalDate().plusDays(1).atStartOfDay(ZonedDateTime.now().zone).toInstant()
        return ""","alert_pause":{"email_paused":$email,"push_paused":$push,"resets_at":"$midnight"}"""
    }

    @Composable
    private fun notificationList(pause: String = "") {
        val noon = ZonedDateTime.now().withHour(12)
        fun item(id: String, type: String, name: String?, daysAgo: Long, minute: Int, unread: Boolean = false) =
            NotificationItem(
                id = id,
                type = type,
                conversation_id = name ?: "c-$id",
                message_id = "m-$id",
                task_id = "t-$id".takeIf { type == NotificationType.TASK_ASSIGNED },
                contact = ContactSummary(id = "p-$id", name = name, phone_e164 = "+14155550199"),
                created_at = noon.minusDays(daysAgo).withMinute(minute).toInstant().toString(),
                unread = unread,
            )
        val items = listOf(
            item("n1", NotificationType.INBOUND_MESSAGE, "Aaron Whitfield", 1, 40, unread = true),
            item("n2", NotificationType.MISSED_CALL, null, 1, 30, unread = true),
            item("n3", NotificationType.INBOUND_MESSAGE, "Aaron Whitfield", 1, 20, unread = true),
            item("n4", NotificationType.INBOUND_MESSAGE, "Priya Nair", 1, 10),
            item("n5", NotificationType.TASK_ASSIGNED, "Birch Lane Dental and Orthodontics", 2, 30),
            item("n6", NotificationType.INBOUND_MESSAGE, "Aaron Whitfield", 2, 20),
            item("n7", NotificationType.MENTION, "Sam Okafor", 3, 20),
            item("n8", NotificationType.ASSIGNED, "Marcus Bell", 5, 20),
        )
        extraJson["/v1/notifications/unread-count"] = """{"count":3$pause}"""
        graph.storeCache.flowOf<Page<NotificationItem>>(CacheKeys.notifications("co_1")).value = Page(items, null)
        NotificationsScreen(
            graph, "co_1", "usr_1",
            onOpenConversation = { _, _ -> }, onOpenTask = {}, onOpenWebhooks = {},
        )
    }

    // --- 14b. Lou -------------------------------------------------------------------------

    @Test fun `lou light`() = shoot("lou", dark = false, settle = true) { lou("owner") }
    @Test fun `lou dark`() = shoot("lou", dark = true, settle = true) { lou("owner") }
    @Test fun `lou for a member`() = shoot("lou-member", dark = false, settle = true) { lou("member") }
    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `lou in French`() = shoot("lou-fr", dark = false, heightDp = 800, widthDp = 360, settle = true) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { lou("owner") }
    }

    @Composable
    private fun lou(role: String) {
        extraJson["/v1/company/ai-settings"] = """{"enrich_task_address":true,"enrich_task_due":true,
            "suggest_replies":true,"summarize_threads":true,"transcribe_voicemail":true,"voicemail_intake":true,
            "call_wrapup":false,"business_description":"We paint houses in Oakland."}"""
        val me = previewMe()
        LouTab(graph, "co_1", me.copy(memberships = me.memberships.map { it.copy(company_id = "co_1", role = role) }), Modifier)
    }

    // --- 15. calendar-settings (#744) ---------------------------------------------------------

    @Test fun `calendar-settings light`() = shoot("calendar-settings", dark = false, settle = true) { calendarSettings() }
    @Test fun `calendar-settings dark`() = shoot("calendar-settings", dark = true, settle = true) { calendarSettings() }

    @Composable
    private fun calendarSettings() {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            CalendarFeedCard(settingsScope())
        }
    }

    // --- connections --------------------------------------------------------------------------

    @Test fun `connections light`() = connections("connections", dark = false)
    @Test fun `connections dark`() = connections("connections", dark = true)
    @Test fun `connections-fr light`() = connections("connections-fr", dark = false, locale = MessageLocale.FR_CA)

    @Test fun `connection-stopped light`() = connections("connection-stopped", dark = false) { pressRow("Accounting") }
    @Test fun `connection-refused light`() = connections("connection-refused", dark = false) { pressRow("Office tool") }
    @Test fun `connection-working light`() = connections("connection-working", dark = false) { pressRow("Scheduling tool") }
    @Test fun `connection-paused light`() = connections("connection-paused", dark = false) { pressRow("Newsletter") }

    @Test fun `connection-tested light`() = connections("connection-tested", dark = false) {
        pressRow("Scheduling tool")
        pressRow("For your developer")
        pressRow("Send a test")
    }

    @Test fun `connection-deliveries light`() = connections("connection-deliveries", dark = false) {
        pressRow("Shop website")
        pressRow("For your developer")
        pressRow("Recent deliveries")
    }

    @Test fun `connection-developer light`() = connections("connection-developer", dark = false) {
        pressRow("Scheduling tool")
        pressRow("For your developer")
    }

    @Test fun `connection-remove light`() = connections("connection-remove", dark = false) {
        pressRow("Scheduling tool")
        pressRow("Remove")
    }

    @Test fun `connection-form-new light`() = connections("connection-form-new", dark = false) { pressRow("Add a connection") }

    @Test fun `connection-form-refused light`() = connections("connection-form-refused", dark = false) { saveRefused() }

    @Test fun `connection-form-refused-fr light`() =
        connections("connection-form-refused-fr", dark = false, locale = MessageLocale.FR_CA) {
            saveRefused("Office tool", "Changer l'adresse", "Enregistrer")
        }

    @Test @Config(qualifiers = "w390dp-h1300dp-xhdpi")
    fun `connection-form-choices light`() = connections("connection-form-choices", dark = false, heightDp = 1300) {
        pressRow("Shop website")
        pressRow("Edit")
        pressRow("What should we send?")
    }

    private fun saveRefused(row: String = "Office tool", change: String = "Change the address", save: String = "Save") {
        pressRow(row)
        pressRow(change)
        pressRow(save)
    }

    private fun connections(
        name: String,
        dark: Boolean,
        locale: String = MessageLocale.EN,
        heightDp: Int = 844,
        press: () -> Unit = {},
    ) {
        extraJson["/v1/webhooks"] = CONNECTIONS_JSON
        extraJson["/v1/webhooks/w2/test"] = """{"ok":false,"status":404}"""
        extraJson["/v1/webhooks/w1/deliveries"] = deliveriesJson()
        refusals["/v1/webhooks/w5"] =
            """{"error":{"code":"validation_failed","message":"webhooks.urlError.otherPort"}}"""
        shoot(name, dark, heightDp = heightDp, settle = true, afterShow = {
            compose.waitUntil(timeoutMillis = 10_000) {
                compose.waitForIdle()
                compose.onAllNodes(hasText("Newsletter")).fetchSemanticsNodes().isNotEmpty()
            }
            press()
        }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                    WebhooksSection(remember { settingsScope() })
                }
            }
        }
    }

    private fun deliveriesJson(): String {
        val events = listOf("message.received", "task.created", "call.completed", "message.sent", "payment.paid", "quote.accepted")
        val rows = (0 until 14).joinToString(",") { i ->
            val status = when (i) {
                0 -> "pending"
                3 -> "failed"
                else -> "succeeded"
            }
            val answer = if (status == "succeeded") 200 else 500
            val at = java.time.Instant.now().minus(java.time.Duration.ofMinutes(4L + i * i * 23))
            """{"id":"d$i","event_type":"${events[i % events.size]}","status":"$status","attempts":2,"response_status":$answer,"created_at":"$at"}"""
        }
        return """{"deliveries":[$rows]}"""
    }

    // --- settings where a row opens its details --------------------------------------------------

    private fun rowPage(
        name: String,
        waitFor: String,
        heightDp: Int = 844,
        locale: String = MessageLocale.EN,
        press: () -> Unit = {},
        page: @Composable (SettingsScope) -> Unit,
    ) = shoot(name, dark = false, heightDp = heightDp, settle = true, afterShow = {
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.waitForIdle()
            compose.onAllNodes(hasText(waitFor)).fetchSemanticsNodes().isNotEmpty()
        }
        press()
    }) {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                page(remember { settingsScope() })
            }
        }
    }

    private fun hoursAgo(hours: Long) = java.time.Instant.now().minus(java.time.Duration.ofHours(hours)).toString()

    private fun minutesAgo(minutes: Long) =
        java.time.Instant.now().minusSeconds(minutes * 60 + 20).toString()

    private fun blockedNumbers(name: String, press: () -> Unit = {}) {
        fun row(id: String, number: String, hours: Long, more: String = "") =
            """{"id":"$id","phone_e164":"$number","created_at":"${hoursAgo(hours)}","blocked_by":"usr_2"$more}"""
        membersJson = TEAM_MEMBERS_JSON
        extraJson["/v1/blocked-senders"] = """{"data":[
            ${row("b1", "+14165550182", 30, ""","contact_name":"Night caller","reason":"Keeps calling at 2 in the morning"""")},
            ${row("b2", "+14165550119", 60)},
            ${row("b3", "+16475550133", 900, ""","contact_name":"Harbour Marketing"""")},
            ${row("b4", "+14165550151", 1500)}]}"""
        rowPage(name, waitFor = "Night caller", press = press) { BlockedNumbersSection(it) }
    }

    @Test fun `blocked light`() = blockedNumbers("blocked")
    @Test fun `blocked-open light`() = blockedNumbers("blocked-open") { pressRow("Night caller") }
    @Test fun `blocked-empty light`() {
        extraJson["/v1/blocked-senders"] = """{"data":[]}"""
        rowPage("blocked-empty", waitFor = "No blocked numbers") { BlockedNumbersSection(it) }
    }

    private fun apiKeys(name: String, locale: String = MessageLocale.EN, press: () -> Unit = {}) {
        fun key(id: String, name: String, more: String) =
            """{"id":"$id","name":"$name","token_prefix":"lnx_4f2a91c$id","scopes":["conversations:read","contacts:read","contacts:write","tasks:read","tasks:write"],$more}"""
        extraJson["/v1/api-keys"] = """{"cap":20,"live":4,"keys":[
            ${key("1", "Accounting tool", """"last_used_at":"${hoursAgo(1)}"""")},
            ${key("2", "Scheduling tool", """"last_used_at":"${hoursAgo(30)}"""")},
            ${key("3", "Website booking form", """"last_used_at":"${hoursAgo(200)}"""")},
            ${key("4", "Office dashboard", """"last_used_at":null""")},
            ${key("6", "Dispatch board", """"last_used_at":"${minutesAgo(6)}"""")},
            ${key("5", "Old website", """"revoked_at":"${hoursAgo(500)}"""")}]}"""
        rowPage(name, waitFor = "Accounting tool", locale = locale, press = press) { ApiKeysSection(it) }
    }

    @Test fun `api-keys light`() = apiKeys("api-keys")
    @Test fun `api-keys-fr light`() = apiKeys("api-keys-fr", MessageLocale.FR_CA)
    @Test fun `api-keys-off light`() = apiKeys("api-keys-off") { pressRow("Switched off") }
    @Test fun `api-key-off-open light`() = apiKeys("api-key-off-open") {
        pressRow("Switched off")
        pressRow("Old website")
    }
    @Test fun `api-key-open light`() = apiKeys("api-key-open") { pressRow("Scheduling tool") }
    @Test fun `api-key-ask-fr light`() = apiKeys("api-key-ask-fr", MessageLocale.FR_CA) {
        pressRow("Scheduling tool")
        pressRow("Désactiver")
    }

    private fun auditLog(name: String, press: () -> Unit = {}) {
        val changes = arrayOf(
            "Dana Chen changed Sam Rivera from Member to Admin",
            "Sam Rivera invited priya@brightside.example as a Member",
            "Dana Chen blocked (416) 555-0182",
            "Sam Rivera deleted the contact Kevin Tran",
            "Dana Chen exported the contacts",
        )
        extraJson["/v1/audit-log"] = changesJson(*changes, next = "more")
        rowPage(name, waitFor = changes.first(), press = press) { AuditLogSection(it) }
    }

    private fun changesJson(vararg changes: String, next: String? = null): String {
        val rows = changes.withIndex().joinToString(",") { (i, change) ->
            """{"id":"a$i","summary":"$change","occurred_at":"${hoursAgo(2L + i * 17)}"}"""
        }
        return """{"data":[$rows],"next_cursor":${next?.let { "\"$it\"" }}}"""
    }

    @Test fun `audit-log light`() = auditLog("audit-log")
    @Test fun `audit-log-filter light`() = auditLog("audit-log-filter") {
        compose.onNodeWithContentDescription("Filter").performClick()
    }
    @Test fun `audit-log-filtered light`() = auditLog("audit-log-filtered") {
        compose.onNodeWithContentDescription("Filter").performClick()
        compose.waitForIdle()
        extraJson["/v1/audit-log"] = changesJson(
            "Dana Chen changed Sam Rivera from Member to Admin",
            "Sam Rivera invited priya@brightside.example as a Member",
            "Dana Chen signed Marco Diaz out of every device",
            "Dana Chen removed Alex Kim from the workspace",
            "Dana Chen invited sam@brightside.example as a Member",
            "Dana Chen invited alex@brightside.example as a Member",
        )
        compose.onNodeWithContentDescription("Change: All changes").performClick()
        compose.onNodeWithText("Team").performClick()
        compose.waitForIdle()
        compose.runOnUiThread {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.waitForIdle()
            compose.onAllNodes(hasText("Everyone")).fetchSemanticsNodes().isEmpty()
        }
    }
    @Test fun `audit-log-empty light`() {
        extraJson["/v1/audit-log"] = """{"data":[],"next_cursor":null}"""
        rowPage("audit-log-empty", waitFor = "No changes yet") { AuditLogSection(it) }
    }

    private fun devices(name: String, heightDp: Int = 844, press: () -> Unit = {}) {
        val chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36"
        fun device(id: String, client: String, hours: Long, current: Boolean = false) =
            """{"id":"$id","client":"$client","user_agent":"$chrome","location":"Toronto, Ontario, CA",
                "signed_in_at":"${hoursAgo(hours + 100)}","last_active_at":"${hoursAgo(hours)}","current":$current}"""
        val mine = listOf(device("d1", "android", 0, current = true), device("d2", "ios", 26)) +
            (0L..25L).map { device("w$it", "web", 80 + it) }
        extraJson["/v1/sessions"] = """{"data":[${mine.joinToString()}],"next_cursor":null}"""
        fun signIn(id: String, member: String, client: String, place: String, minutes: Long) =
            """{"id":"$id","member_id":"$member","client":"$client","location":"$place, Ontario, CA",
                "signed_in_at":"${hoursAgo(900)}","last_active_at":"${minutesAgo(minutes)}"}"""
        membersJson = TEAM_MEMBERS_JSON
        extraJson["/v1/members/sessions"] = """{"data":[
            ${signIn("t1", "mem_2", "ios", "Hamilton", 12)}, ${signIn("t2", "mem_2", "web", "Toronto", 1700)},
            ${signIn("t3", "mem_2", "android", "Kingston", 31_000)}, ${signIn("t4", "mem_3", "android", "Toronto", 90)}
            ],"next_cursor":null}"""
        rowPage(name, waitFor = "Chrome on Windows", heightDp = heightDp, press = press) { DevicesSection(it) }
    }

    @Test fun `devices light`() = devices("devices")
    @Test @Config(qualifiers = "w390dp-h1500dp-xhdpi")
    fun `devices-team light`() = devices("devices-team", heightDp = 1500)
    @Test fun `devices-team-open light`() = devices("devices-team-open") { pressRow("Priya Nair") }
    @Test fun `device-open light`() = devices("device-open") { pressRow("Chrome on Windows") }

    // A test phone has no push service, so what the phone allows is given here.
    private fun notifications(
        name: String,
        phone: PhonePushState = PhonePushState.On,
        saved: NotificationPrefs = NotificationPrefs(email_enabled = true, push_enabled = true),
        heightDp: Int = 844,
        ownsTeam: Boolean = false,
        press: () -> Unit = {},
    ) =
        shoot(name, dark = false, heightDp = heightDp, settle = true, afterShow = press) {
            var prefs by remember { mutableStateOf(saved) }
            var here by remember { mutableStateOf(phone) }
            Column(Modifier.verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                SettingsCard(title = "How we reach you") {
                    PushSetting(
                        enabled = prefs.push_enabled,
                        phone = here,
                        onEnable = { prefs = prefs.copy(push_enabled = true) },
                        onTurnOnHere = { here = PhonePushState.On },
                        onTurnOffHere = {},
                    )
                    RowDivider(Modifier.padding(vertical = 4.dp))
                    PushTimingRows(prefs, onSave = { prefs = it }, onNever = {})
                    RowDivider(Modifier.padding(vertical = 4.dp))
                    LabeledSwitchRow(
                        label = t("contactsTasks.notifEmailTitle"),
                        supporting = t("contactsTasks.notifEmailSupporting"),
                        checked = true,
                        onCheckedChange = {},
                    )
                }
                if (ownsTeam) TeamNotificationsCard(previewCompany(), hasTeammates = true, enabled = true, onSave = { _, _ -> })
            }
        }

    @Test fun `notifications-on light`() = notifications("notifications-on")
    @Test fun `notifications-off-here light`() = notifications("notifications-off-here", PhonePushState.Off)
    @Test fun `notifications-blocked light`() = notifications("notifications-blocked", PhonePushState.Blocked)
    private val never = NotificationPrefs(email_enabled = true, push_enabled = false)

    @Test fun `notifications-never light`() = notifications("notifications-never", saved = never)
    @Test fun `notifications-never-back light`() =
        notifications("notifications-never-back", PhonePushState.Off, saved = never) {
            pressRow("Notifications on this phone")
        }
    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `notifications-owner light`() = notifications(
        "notifications-owner",
        saved = NotificationPrefs(
            email_enabled = true, push_enabled = true, summary_at = "17:00", quiet_from = "22:00", quiet_to = "07:00",
        ),
        heightDp = 1000,
        ownsTeam = true,
    )
    @Test fun `notifications-when light`() = notifications("notifications-when") { pressRow("When they arrive") }
    @Test fun `notifications-kinds light`() = notifications("notifications-kinds") {
        pressRow("When they arrive")
        pressRow("Different for each kind")
    }

    private fun newestTitle() = AppStrings.translate(MessageLocale.EN, WHATS_NEW_ENTRIES.first().title)

    @Test fun `whats-new light`() =
        rowPage("whats-new", waitFor = newestTitle()) { WhatsNewSection() }
    @Test @Config(qualifiers = "w390dp-h1900dp-xhdpi")
    fun `whats-new-older light`() =
        rowPage("whats-new-older", waitFor = newestTitle(), heightDp = 1900, press = { pressRow("Show older") }) {
            WhatsNewSection()
        }

    @Test fun `help light`() = rowPage("help", waitFor = "Send message") { HelpSection(it) }

    // --- 16. team-roles (#746) ------------------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h3500dp-xhdpi")
    fun `team-roles light`() = shoot("team-roles", dark = false, heightDp = 3500, settle = true) { teamRoles() }

    @Test @Config(qualifiers = "w390dp-h3500dp-xhdpi")
    fun `team-roles dark`() = shoot("team-roles", dark = true, heightDp = 3500, settle = true) { teamRoles() }

    @Test fun `team-role-open light`() = shoot("team-role-open", dark = false) { roleMenuOpen() }
    @Test fun `team-role-open dark`() = shoot("team-role-open", dark = true) { roleMenuOpen() }

    /**
     * The role field with its list open. The list is a popup window, which a test cannot
     * capture, so the same options are drawn on the menu's own surface (as call-menu does),
     * under the real closed field.
     */
    @Composable
    private fun roleMenuOpen() {
        val roles = listOf(
            "settingsMore.roleMember" to "settingsMore.roleMemberBlurb",
            "settingsMore.roleAdmin" to "settingsMore.roleAdminBlurb",
            "settingsMore.roleReadOnly" to "settingsMore.roleReadOnlyBlurb",
            "settingsMore.roleBookkeeper" to "settingsMore.roleBookkeeperBlurb",
        )
        Column(Modifier.fillMaxSize().padding(18.dp)) {
            PaperCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(t("settingsMore.inviteTeammate"), style = MaterialTheme.typography.titleMedium)
                    Spacer(Modifier.height(10.dp))
                    SelectField(
                        options = roles.map { SelectOption(it.first, t(it.first), t(it.second)) },
                        selected = roles.first().first,
                        onSelect = {},
                        label = t("settingsMore.roleLabel"),
                    )
                }
            }
            Spacer(Modifier.height(6.dp))
            Surface(
                shape = MaterialTheme.shapes.extraSmall,
                color = MaterialTheme.colorScheme.surfaceContainer,
                shadowElevation = 3.dp,
                modifier = Modifier.width(300.dp).padding(start = 16.dp),
            ) {
                Column(Modifier.padding(vertical = 8.dp)) {
                    roles.forEachIndexed { index, (label, blurb) ->
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                            verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(t(label))
                                Text(
                                    t(blurb),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (index == 0) {
                                androidx.compose.material3.Icon(
                                    androidx.compose.material.icons.Icons.Outlined.Check,
                                    contentDescription = null,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    @Composable
    private fun teamRoles() {
        membersJson = TEAM_MEMBERS_JSON
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            TeamSection(settingsScope(), previewCompany(), onRefreshCompany = {}, onOpenPlans = {})
        }
    }

    // --- billing and usage ----------------------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `billing light`() = billing("billing", dark = false, waitFor = "Payment and invoices")

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `billing dark`() = billing("billing", dark = true, waitFor = "Payment and invoices")

    @Test fun `billing with a failed payment light`() = billing(
        "billing-payment-failed", dark = false, waitFor = "Payment failed, texts are paused",
        company = proCompany().copy(subscription_status = "past_due", allowed_actions = listOf("update_payment_method")),
    )

    @Test fun `billing with a failed payment dark`() = billing(
        "billing-payment-failed", dark = true, waitFor = "Payment failed, texts are paused",
        company = proCompany().copy(subscription_status = "past_due", allowed_actions = listOf("update_payment_method")),
    )

    @Test fun `billing with an end date light`() = billing(
        "billing-ending", dark = false, waitFor = "Keep my plan",
        company = proCompany().copy(cancel_at_period_end = true),
    )

    private fun canceledCompany() = proCompany().copy(
        subscription_status = "canceled",
        canceled_at = java.time.Instant.now().minus(java.time.Duration.ofDays(3)).toString(),
        allowed_actions = listOf("resubscribe"),
    )

    @Test fun `billing after the plan ended light`() = billing(
        "billing-canceled", dark = false, waitFor = "Resubscribe", company = canceledCompany(), heightDp = 844,
    )

    @Test fun `billing after the plan ended dark`() = billing(
        "billing-canceled", dark = true, waitFor = "Resubscribe", company = canceledCompany(), heightDp = 844,
    )

    @Test @Config(qualifiers = "w390dp-h1300dp-xhdpi")
    fun `billing with the reasons open light`() =
        billing("billing-cancel-why", dark = false, waitFor = "Payment and invoices", heightDp = 1300) {
            pressRow("Tell us why")
            waitForText("Something else")
        }

    @Test @Config(qualifiers = "w390dp-h1300dp-xhdpi")
    fun `billing with too expensive chosen light`() =
        billing(
            "billing-cancel-expensive", dark = false, waitFor = "Payment and invoices", heightDp = 1300,
        ) {
            pressRow("Tell us why")
            compose.onNodeWithText("Too expensive").performScrollTo().performClick()
            waitForText("Starter is $29 a month for 3 team members and 1 phone number.")
        }

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `billing in French`() =
        billing("billing-fr", dark = false, waitFor = "Paiement et factures", locale = "fr-CA")

    @Test fun `usage light`() = usage("usage", dark = false)
    @Test fun `usage dark`() = usage("usage", dark = true)
    @Test fun `usage in French`() = usage("usage-fr", dark = false, locale = "fr-CA", waitFor = "Textos livrés")

    @Test fun `usage running over light`() = usage(
        "usage-pacing", dark = false, waitFor = "On pace to go past your plan",
        fields = """"status":"pacing","used_segments":2390,"overage_projection":{"projected_overage_cents":4200}""",
    )

    @Test fun `usage paused light`() = usage(
        "usage-paused", dark = false, waitFor = "Raise the cap",
        fields = """"status":"capped","used_segments":7500,"overage_segments":5000,"projected_overage_cents":12500,
            "overage_projection":{"projected_overage_cents":12500}""",
        delivered = 5310,
    )

    @Test fun `usage cap light`() = usage("usage-cap", dark = false) {
        pressRow("Spending cap")
        waitForText("Save cap")
    }

    @Test fun `usage cap after moving it light`() = usage("usage-cap-changed", dark = false) {
        pressRow("Spending cap")
        waitForText("Save cap")
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))
            .performSemanticsAction(SemanticsActions.SetProgress) { it(5f) }
        waitForText("12,500 messages")
    }

    @Test fun `usage export light`() = usage("usage-export", dark = false) {
        pressRow("Export usage")
        waitForText("The file has no prices and is not an invoice.")
    }

    @Test @Config(qualifiers = "w390dp-h1500dp-xhdpi")
    fun `usage numbers light`() = usage(
        "usage-numbers", dark = false, heightDp = 1500,
        fields = """"status":"quiet","used_segments":2620,"overage_segments":120,"projected_overage_cents":300""",
        delivered = 2609,
        thisMonth = 2620,
    ) {
        pressRow("Show the numbers")
        waitForText("Messages sent")
    }

    private fun proCompany() = previewCompany().copy(current_period_end = "2027-01-14T12:00:00Z", overage_cap_multiplier = JsonPrimitive(3))

    private fun billing(
        name: String,
        dark: Boolean,
        waitFor: String,
        company: CompanyView = proCompany(),
        locale: String = "en",
        heightDp: Int = 1100,
        afterShow: () -> Unit = {},
    ) {
        extraJson["/v1/billing/pause"] = """{"eligible":false,"reason":"not_provisioned"}"""
        extraJson["/v1/referrals"] = """{"code":"ABCD2345","link":"https://loonext.com/?ref=ABCD2345","rewarded_this_year":1,
            "referrals":[{"id":"1","created_at":"2026-05-02T12:00:00Z","stage":"rewarded"}]}"""
        shoot(name, dark, heightDp = heightDp, settle = true, afterShow = {
            waitForText(waitFor)
            afterShow()
        }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                    BillingSection(settingsScope(), company, onRefreshCompany = {})
                }
            }
        }
    }

    private fun usage(
        name: String,
        dark: Boolean,
        fields: String = """"status":"quiet","used_segments":1240""",
        locale: String = "en",
        waitFor: String = "Texts delivered",
        heightDp: Int = 844,
        delivered: Int = 1229,
        thisMonth: Int = 1240,
        afterShow: () -> Unit = {},
    ) {
        extraJson["/v1/exports"] = """{"data":[],"next_cursor":null}"""
        extraJson["/v1/usage"] = """{$fields,"currency":"usd","period_start":"2026-12-14T12:00:00Z",
            "period_end":"2027-01-14T12:00:00Z","included_segments":2500,"cap_segments":7500,"inbound_segments":986,
            "allowance_overage_cents":12250,
            "voice":{"used_minutes":310,"included_minutes":6000,"cap_minutes":18000},
            "delivery":{"delivered":$delivered,"failed":3,"by_country":[{"country":"CA","delivered":$delivered,"failed":3}]},
            "ai":[{"key":"draft","label":"drafts","used":120,"cap":1500}],
            "history":[{"month":"2026-10","segments":1630},{"month":"2026-11","segments":1520},{"month":"2026-12","segments":$thisMonth}]}"""
        shoot(name, dark, heightDp = heightDp, settle = true, afterShow = {
            waitForText(waitFor)
            afterShow()
        }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                    UsageSection(settingsScope(), proCompany(), onCompanyUpdated = {})
                }
            }
        }
    }

    // --- 17. on-call (#746) ---------------------------------------------------------------------

    @Test fun `on-call light`() = shoot("on-call", dark = false, settle = true) { onCall() }
    @Test fun `on-call dark`() = shoot("on-call", dark = true, settle = true) { onCall() }

    @Composable
    private fun onCall() {
        membersJson = TEAM_MEMBERS_JSON
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            OnCallCard(settingsScope(), automaticTextsCompany())
        }
    }

    @Test fun `on-call-busy light`() = shootOnCall("on-call-busy", dark = false, isBusy = true)
    @Test fun `on-call-busy dark`() = shootOnCall("on-call-busy", dark = true, isBusy = true)

    @Test fun `on-call-put light`() = shootOnCall("on-call-put", dark = false) { pressText("Put somebody on call") }
    @Test fun `on-call-put dark`() = shootOnCall("on-call-put", dark = true) { pressText("Put somebody on call") }

    @Test fun `on-call-end light`() = shootOnCall("on-call-end", dark = false, isBusy = true) {
        compose.onNodeWithText(" is on call until", substring = true).performScrollTo().performClick()
    }
    @Test fun `on-call-remove light`() = shootOnCall("on-call-remove", dark = false, isBusy = true) {
        compose.onNodeWithText(" 6 PM to ", substring = true).performScrollTo().performClick()
    }

    private fun shootOnCall(name: String, dark: Boolean, isBusy: Boolean = false, then: () -> Unit = {}) {
        if (isBusy) extraJson["/v1/on-call"] = onCallJson()
        shoot(name, dark, settle = true, afterShow = {
            waitForText("Put somebody on call")
            then()
        }) { onCall() }
    }

    /** One shift until 8 AM tomorrow, and one from 6 PM three days out. */
    private fun onCallJson(): String {
        val today = java.time.ZonedDateTime.now().truncatedTo(java.time.temporal.ChronoUnit.DAYS)
        fun at(days: Long, hour: Int) = today.plusDays(days).withHour(hour).toInstant()
        return """{"data":[
          {"id":"s-1","user_id":"usr_3","starts_at":"2020-01-01T00:00:00Z","ends_at":"${at(1, 8)}"},
          {"id":"s-2","user_id":"usr_2","starts_at":"${at(3, 18)}","ends_at":"${at(5, 8)}"}
        ]}"""
    }

    private fun pressText(text: String) = compose.onNodeWithText(text).performScrollTo().performClick()

    @Test @Config(qualifiers = "w390dp-h2200dp-xhdpi")
    fun `business-hours light`() = shoot("business-hours", dark = false, heightDp = 1200, settle = true) {
        membersJson = TEAM_MEMBERS_JSON
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            HoursSection(settingsScope(), automaticTextsCompany(), onCompanyUpdated = {})
        }
    }

    // --- 18. automatic texts --------------------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts light`() = shootAutomaticTexts("automatic-texts", dark = false)

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts dark`() = shootAutomaticTexts("automatic-texts", dark = true)

    @Test @Config(qualifiers = "fr-rCA-w360dp-h2600dp-xhdpi")
    fun `automatic-texts in French`() = shootAutomaticTexts("automatic-texts-fr", dark = false, locale = MessageLocale.FR_CA)

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts-off light`() = shootAutomaticTexts("automatic-texts-off", dark = false, isOn = false)

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts-more light`() = shootAutomaticTexts("automatic-texts-more", dark = false, isOn = false) {
        pressText("More options")
    }

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts one open`() = shootAutomaticTexts("automatic-texts-one-open", dark = false) {
        compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.Expand)).onFirst().performScrollTo().performClick()
    }

    @Test @Config(qualifiers = "w390dp-h2400dp-xhdpi")
    fun `automatic-texts-add-question light`() = shootAutomaticTexts("automatic-texts-add-question", dark = false, questions = 2) {
        pressText("Ask new customers a few questions")
        pressText("Add a question")
    }

    private fun shootAutomaticTexts(
        name: String,
        dark: Boolean,
        isOn: Boolean = true,
        locale: String = MessageLocale.EN,
        questions: Int = 3,
        press: (() -> Unit)? = null,
    ) {
        extraJson["/v1/appointment-reminders"] = if (isOn) REMINDERS_JSON else """{"rules":[],"suggested":[],"cap":2}"""
        shoot(name, dark, heightDp = if (isOn || press != null) 2400 else 1200, widthDp = if (locale == MessageLocale.EN) 390 else 360, settle = true, afterShow = { press?.invoke() }) {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
                    AutomaticTextsSection(settingsScope(), automaticTextsCompany(isOn, questions), onCompanyUpdated = {}, onOpenHours = {})
                }
            }
        }
    }

    /** Off is how a new workspace starts: the crew is alerted, and nothing goes to a customer by itself. */
    private fun automaticTextsCompany(isOn: Boolean = true, questions: Int = 3) = previewCompany().copy(
        business_hours = listOf("mon", "tue", "wed", "thu", "fri").associateWith { DayHours("08:00", "17:00") },
        mctb_enabled = isOn,
        away_enabled = isOn,
        emergency_keyword_enabled = true,
        emergency_effective_keywords = listOf("URGENT", "EMERGENCY", "911", "SOS"),
        emergency_effective_message = "We got your message and somebody will call you shortly.",
        emergency_reply_enabled = isOn,
        rating_ask_enabled = isOn,
        front_desk_enabled = isOn,
        front_desk_effective_questions = listOf(
            AskedQuestion("address", "What's the address?"),
            AskedQuestion("photo", "Could you send a photo of what needs doing?"),
            AskedQuestion("other", "Is your water shut off right now?"),
        ).take(questions),
        front_desk_default_texts = mapOf("name" to "What's your name?"),
        front_desk_thanks = "Thanks. Northside Plumbing will get back to you.",
    )

    @Test fun `two-factor light`() = shoot("two-factor", dark = false) {
        val company = previewCompany().copy(
            mfa_setup = CompanyMfaSetup(enrolled = true, team = TeamMfaProgress(enrolled = 2, total = 5)),
        )
        Column(Modifier.padding(top = 12.dp)) { RequireTwoFactorCard(settingsScope(), company, onChanged = {}) }
    }

    // --- 19. calling-choice-note (#749) -----------------------------------------------------------

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `calling-choice-note light`() =
        shootCallingChoiceNote(dark = false)

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `calling-choice-note dark`() =
        shootCallingChoiceNote(dark = true)

    @Test @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `calling-settings light`() =
        shoot("calling-settings", dark = false, heightDp = 1100, settle = true) { callingChoiceNote() }

    @Test @Config(qualifiers = "fr-rCA-w360dp-h1100dp-xhdpi")
    fun `calling-settings in French`() =
        shoot("calling-settings-fr", dark = true, heightDp = 1100, widthDp = 360, settle = true) {
            CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { callingChoiceNote() }
        }

    private fun shootCallingChoiceNote(dark: Boolean) {
        graph.storeCache.put(CacheKeys.settingChoices("co_1"), CALLING_CHOICE_SETTINGS)
        shoot(
            "calling-choice-note",
            dark = dark,
            heightDp = 1100,
            settle = true,
            afterShow = ::scrollToChoiceNote,
        ) { callingChoiceNote() }
    }

    private fun scrollToChoiceNote() {
        pressText("Send to voicemail")
        val note = hasText("Sam Rivera chose this on", substring = true)
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.onAllNodes(note).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNode(note).performScrollTo().assertIsDisplayed()
    }

    @Composable
    private fun callingChoiceNote() {
        val days = listOf("mon", "tue", "wed", "thu", "fri").associateWith { DayHours("08:00", "17:00") }
        val company = previewCompany().copy(after_hours_calls = "voicemail", business_hours = days)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            CallingSection(settingsScope(), company, onCompanyUpdated = {}, onOpenHours = {})
        }
    }

    private fun settingsScope(role: String = "owner") = SettingsScope(
        graph = graph,
        repo = SettingsRepository(graph.api),
        companyId = "co_1",
        me = previewMe(),
        role = role,
        showMessage = {},
    )

    // --- 20. numbers, templates and the workspace -------------------------------------------------

    @Test @Config(qualifiers = "fr-rCA-w360dp-h800dp-xhdpi")
    fun `settings in French on a small phone`() = shoot("settings-fr", dark = false, heightDp = 800, widthDp = 360) {
        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) { settings() }
    }

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers light`() = shootNumbers("numbers", dark = false)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers dark`() = shootNumbers("numbers", dark = true)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers waiting for the code light`() =
        shootNumbers("numbers-code", dark = false, registration = WAITING_FOR_CODE_JSON)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers waiting for the code dark`() =
        shootNumbers("numbers-code", dark = true, registration = WAITING_FOR_CODE_JSON)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers in review light`() =
        shootNumbers("numbers-review", dark = false, registration = IN_REVIEW_JSON)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `numbers website button light`() =
        shootNumbers("numbers-website-button", dark = false) { pressRow("Text us button for your website") }

    @Test @Config(qualifiers = "w390dp-h1500dp-xhdpi")
    fun `templates light`() = shootTemplates("templates", dark = false)

    @Test @Config(qualifiers = "w390dp-h1500dp-xhdpi")
    fun `templates dark`() = shootTemplates("templates", dark = true)

    @Test @Config(qualifiers = "w390dp-h1900dp-xhdpi")
    fun `workspace light`() = shootWorkspace("workspace", dark = false)

    @Test @Config(qualifiers = "w390dp-h1900dp-xhdpi")
    fun `workspace dark`() = shootWorkspace("workspace", dark = true)

    @Test @Config(qualifiers = "w390dp-h1900dp-xhdpi")
    fun `workspace with an export ready light`() =
        shootWorkspace("workspace-export-ready", dark = false, exports = READY_EXPORT_JSON)

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `workspace export opened light`() =
        shootWorkspace("workspace-export-open", dark = false) { pressRow("Export your data") }

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `workspace export opened with three parts light`() =
        shootWorkspace("workspace-export-parts-open", dark = false, exports = EXPORT_IN_PARTS_JSON) {
            pressRow("Export your data")
        }

    @Test @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `workspace contact field opened light`() =
        shootWorkspace("workspace-field-open", dark = false) { pressRow("Property type") }

    private fun shootNumbers(
        name: String,
        dark: Boolean,
        registration: String = APPROVED_REGISTRATION_JSON,
        press: () -> Unit = {},
    ) {
        extraJson["/v1/numbers"] = """{"data":[{"id":"n1","status":"active","country":"US","number_e164":"+14155550100",
            "source":"provisioned","has_own_settings":false,"created_at":"2026-01-01T00:00:00Z"}],"next_cursor":null}"""
        extraJson["/v1/registration"] = registration
        extraJson["/v1/company/widget-key"] = """{"widget_key":"wk_sample_0123456789abcdef"}"""
        listOf("port-requests", "text-enablements").forEach { extraJson["/v1/$it"] = NOTHING_JSON }
        extraJson["/v1/lead-sources"] = LEAD_SOURCES_JSON
        shootSettingsPage(name, dark, heightDp = 1000, waitFor = "Truck, Google", press) {
            NumbersSection(
                it, previewCompany(),
                onRefreshCompany = {}, onOpenPlans = {}, onOpenHelp = {},
            )
        }
    }

    private fun shootTemplates(name: String, dark: Boolean) {
        extraJson["/v1/templates"] = TEMPLATES_JSON
        extraJson["/v1/tags/usage"] = TAG_USAGE_JSON
        shootSettingsPage(name, dark, heightDp = 1500, waitFor = "Warranty") {
            TemplatesSection(it, previewCompany(), onCompanyUpdated = {})
        }
    }

    private fun shootWorkspace(name: String, dark: Boolean, exports: String = NOTHING_JSON, press: () -> Unit = {}) {
        extraJson["/v1/registration"] = APPROVED_REGISTRATION_JSON
        extraJson["/v1/contact-fields"] = CONTACT_FIELDS_JSON
        extraJson["/v1/exports"] = exports
        shootSettingsPage(name, dark, heightDp = 1900, waitFor = "Gate code", press) {
            WorkspaceSection(it, previewCompany(), onCompanyUpdated = {}, onOpenNumbers = {}, onClosed = {})
        }
    }

    private fun shootSettingsPage(
        name: String,
        dark: Boolean,
        heightDp: Int,
        waitFor: String,
        press: () -> Unit = {},
        page: @Composable (SettingsScope) -> Unit,
    ) = shoot(name, dark, heightDp = heightDp, settle = true, afterShow = {
        waitForText(waitFor)
        press()
    }) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 12.dp)) {
            page(remember { settingsScope() })
        }
    }

    @Test fun ringingCallLight() = ringingCall(dark = false)

    @Test fun ringingCallDark() = ringingCall(dark = true)

    @Test fun callStripsLight() = callStrips(dark = false)

    @Test fun callStripsDark() = callStrips(dark = true)

    private fun ringingCall(dark: Boolean) = shoot("incoming-call", dark) {
        Box(Modifier.fillMaxSize()) {
            CallBackdrop(CallPhase.RINGING)
            RingingSurface(
                callerName = "Marta Reyes",
                callerNumber = "+14155550123",
                onAnswer = {},
                onDecline = {},
            )
        }
    }

    private fun callStrips(dark: Boolean) = shoot("call-strips", dark) {
        Column(Modifier.fillMaxWidth().padding(top = 18.dp)) {
            val call = CallSnapshot(
                id = "evidence",
                direction = CallDirection.INBOUND,
                peerName = "Marta Reyes",
                peerNumber = "+14155550123",
                phase = CallPhase.ACTIVE,
                activeSinceMs = System.currentTimeMillis() - 28_000,
            )
            CallStrip(call, heldCount = 1, onExpand = {}, onEnd = {})
            CallStrip(call.copy(muted = true), heldCount = 1, onExpand = {}, onEnd = {})
            CallStrip(call.copy(phase = CallPhase.HELD), heldCount = 1, onExpand = {}, onEnd = {})
            CallStrip(call.copy(phase = CallPhase.CONNECTING), heldCount = 0, onExpand = {}, onEnd = {})
            CallStrip(call.copy(phase = CallPhase.ENDED), heldCount = 0, onExpand = {}, onEnd = {})
        }
    }

    // --- harness --------------------------------------------------------------------------

    @Test
    fun `scheduled texts are plain rows that open their conversation`() {
        fun row(id: String, name: String?, days: Long, body: String) = ScheduledMessage(
            id = id, conversation_id = id, body = body, status = "pending",
            send_at = ZonedDateTime.now().plusDays(days).withHour(9).withMinute(0).toInstant().toString(),
            clock_timezone = ZonedDateTime.now().zone.id,
            conversations = ScheduledConversation(ScheduledContact(name, "+14155550124")),
            allowed_actions = listOf("edit", "cancel"),
        )
        val rows = listOf(
            row("s1", "Maria Alvarez", 0, "Hi Maria, we're on our way with the new faucet.")
                .copy(status = "held", held_reason_key = "domain.scheduledHoldOptedOut"),
            row("s2", "Jake Turner", 1, "Morning Jake, Sam will be there between 9 and 11 today."),
            row("s3", "Priya Natarajan", 1, "Hi Priya, your quote is ready. Have a look when you get a minute.")
                .copy(clock_timezone = "Asia/Tokyo"),
            row("s4", null, 2, "Thanks for calling. What address is the leak at?"),
            row("s5", "Oak Street Dental", 3, "We're servicing the boiler on Thursday morning. Please leave the back door open."),
        )
        shoot("scheduled-list", dark = false) {
            ScheduledSheet(rows, LoadState.Ready(Unit), {}, {}, {}, {})
        }
        compose.onNodeWithText("Cancel").assertDoesNotExist()
    }

    private fun shoot(
        name: String,
        dark: Boolean,
        heightDp: Int = 844,
        widthDp: Int = 390,
        settle: Boolean = false,
        afterShow: () -> Unit = {},
        captureTag: String? = null,
        content: @Composable () -> Unit,
    ) {
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                val size = DpSize(widthDp.dp, heightDp.dp)
                CompositionLocalProvider(
                    LocalWindowSizeClass provides WindowSizeClass.calculateFromSize(size),
                ) {
                    // A Surface, as the app root has one: it sets the content colour rows inherit.
                    Surface(
                        modifier = Modifier.size(size.width, size.height),
                        color = MaterialTheme.colorScheme.background,
                    ) { content() }
                }
            }
        }
        compose.waitForIdle()
        afterShow()
        if (settle) {
            // Let the first network answer land and the screen redraw.
            repeat(30) {
                Thread.sleep(100)
                compose.waitForIdle()
            }
        } else {
            compose.waitForIdle()
        }
        val bitmap = captureTag?.let { compose.onNodeWithTag(it).captureToImage().asAndroidBitmap() } ?: compose.pictureOfAllWindows()
        val mode = if (dark) "dark" else "light"
        val dir = File("build/screenshots/evidence").apply { mkdirs() }
        File(dir, "$name-$mode.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        assertTrue("$name-$mode drew nothing", drewSomething(bitmap))
    }

    /** A made-up photo: a tap under a window. */
    private fun samplePhoto(): ByteArray {
        val picture = Bitmap.createBitmap(640, 480, Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(picture)
        val paint = android.graphics.Paint()
        fun block(color: Long, left: Int, top: Int, right: Int, bottom: Int) {
            paint.color = color.toInt()
            canvas.drawRect(left.toFloat(), top.toFloat(), right.toFloat(), bottom.toFloat(), paint)
        }
        block(0xFFD9CFC1, 0, 0, 640, 480)
        block(0xFF9CC3DB, 210, 30, 430, 190)
        block(0xFF6B4A32, 0, 360, 640, 480)
        block(0xFF8A9096, 290, 230, 330, 360)
        block(0xFF8A9096, 290, 230, 400, 262)
        return java.io.ByteArrayOutputStream()
            .also { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            .toByteArray()
    }

    private fun drewSomething(bitmap: Bitmap): Boolean {
        val first = bitmap.getPixel(0, 0)
        for (x in 0 until bitmap.width step 3) {
            for (y in 0 until bitmap.height step 3) {
                if (bitmap.getPixel(x, y) != first) return true
            }
        }
        return false
    }

    // --- fixtures -------------------------------------------------------------------------

    private fun callFixtures() = listOf(
        Call(
            id = "k1", call_session_id = "s1", caller_e164 = "+14155550134", contact_id = "p1",
            contact_name = "Dana Whitcomb", conversation_id = "c1", outcome = CallOutcome.ANSWERED,
            direction = "inbound", forward_seconds = 184, ended_reason = "caller_hung_up",
            started_at = "2026-07-15T14:20:00Z",
        ),
        Call(
            id = "k2", call_session_id = "s2", caller_e164 = "+14155550177", conversation_id = "c2",
            outcome = CallOutcome.MISSED, direction = "inbound", ended_reason = "no_answer_in_time",
            started_at = "2026-07-15T11:05:00Z",
        ),
        Call(
            id = "k3", call_session_id = "s3", caller_e164 = "+14155550199", outcome = CallOutcome.MISSED,
            direction = "inbound", ended_reason = "declined_by_everyone", started_at = "2026-07-15T09:12:00Z",
        ),
        Call(
            id = "k4", call_session_id = "s4", caller_e164 = "+14155550122", contact_id = "p4",
            contact_name = "Sam Whitlock", conversation_id = "c4", outcome = CallOutcome.VOICEMAIL,
            direction = "inbound", voicemail_seconds = 18, started_at = "2026-07-15T08:40:00Z",
            voicemail_transcript = "Hi, it's Sam. The hallway paint is peeling again. Could you come by on Thursday?",
        ),
    )

    private fun conversation(
        id: String,
        name: String?,
        unread: Boolean,
        snippet: String,
        closed: Boolean = false,
        phone: String = "+14155550134",
    ) = ConversationListItem(
        id = id,
        company_id = "co",
        contact_id = "p-$id",
        phone_number_id = "n1",
        status = if (closed) "closed" else "open",
        is_spam = false,
        last_message_at = "2026-07-15T12:00:00Z",
        created_at = "2026-07-14T12:00:00Z",
        updated_at = "2026-07-15T12:00:00Z",
        contact = ContactSummary(id = "p-$id", name = name, phone_e164 = phone),
        tags = if (unread) listOf(Tag(id = "t1", name = "Estimate", color = "#66801F")) else emptyList(),
        unread = unread,
        last_message = ConversationSnippet(
            id = "m-$id",
            direction = "inbound",
            body = snippet,
            created_at = "2026-07-15T12:00:00Z",
            has_attachments = false,
        ),
    )

    private companion object {
        val CONTACT = Contact(
            id = "p1",
            phone_e164 = "+14155550134",
            name = "Dana Whitcomb",
            email = "dana@example.com",
            address = "14 Alder St, Oakland CA",
            conversation_count = 3,
            first_conversation_at = "2026-06-02T12:00:00Z",
            notes = "Prefers texts before 5pm.",
            created_at = "2026-06-02T12:00:00Z",
            updated_at = "2026-07-15T12:00:00Z",
        )

        const val TAGS_JSON = """{"data":[{"id":"tg1","name":"Repeat customer"},{"id":"tg2","name":"Landlord"}],"next_cursor":null}"""

        const val EMPTY_PAGE_JSON = """{"data":[],"next_cursor":null}"""

        const val TASK_CREATED_JSON = """{"data":[
          {"id":"h1","kind":"created","category":"change","occurred_at":"2026-12-20T15:00:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"},"payload":{}}
        ],"next_cursor":null}"""

        const val QUOTES_JSON = """{"data":[
            {"id":"q1","amount_cents":48000,"currency":"usd","description":"Replace the water heater","status":"sent",
             "expires_at":"2099-01-01T00:00:00Z","allowed_actions":["remind","revise","withdraw","decline"]},
            {"id":"q2","amount_cents":125000,"currency":"usd","description":"Repipe the upstairs bath","status":"accepted",
             "expires_at":"2099-01-01T00:00:00Z","allowed_actions":["undo_acceptance"],"task":{"id":"t1","booked":false}},
            {"id":"q3","amount_cents":32500,"currency":"usd","description":"New outdoor tap","status":"viewed",
             "expires_at":"2020-01-01T00:00:00Z","allowed_actions":["revise"]}
        ]}"""

        const val MEMBERS_JSON = """{"data":[{"id":"mem_1","user_id":"usr_1","role":"owner","created_at":"2026-01-01T00:00:00Z","display_name":"Jordan Lee"}],"next_cursor":null}"""

        const val NOTHING_JSON = """{"data":[],"next_cursor":null}"""

        const val LEAD_SOURCES_JSON = """{"data":[
          {"id":"s1","name":"Truck","created_at":"2026-01-01T00:00:00Z","archived_at":null,"number_ids":[]},
          {"id":"s2","name":"Google","created_at":"2026-01-01T00:00:00Z","archived_at":null,"number_ids":[]}]}"""

        const val APPROVED_REGISTRATION_JSON = """{
          "brand":{"kind":"brand","status":"approved","sole_proprietor":false,"data":{"companyName":"Northside Plumbing LLC",
            "ein":"12-3456789","street":"18 Rosewood Ave","city":"Springfield","state":"IL","postalCode":"62701",
            "website":"https://northside.example","email":"office@northside.example"}},
          "campaign":{"kind":"campaign","status":"approved","approved_at":"2026-11-22T12:00:00Z"}}"""

        const val WAITING_FOR_CODE_JSON = """{
          "brand":{"kind":"brand","status":"submitted","sole_proprietor":true,"submitted_at":"2026-12-01T12:00:00Z",
            "data":{"firstName":"Dana","lastName":"Reyes","mobilePhone":"+14155550107"}},
          "campaign":{"kind":"campaign","status":"draft"}}"""

        const val IN_REVIEW_JSON = """{
          "brand":{"kind":"brand","status":"submitted","sole_proprietor":false,"submitted_at":"2026-12-24T17:00:00Z"},
          "campaign":{"kind":"campaign","status":"draft","allowed_actions":["edit","submit"]}}"""

        const val TEMPLATES_JSON = """{"data":[
          {"id":"t1","name":"On my way","body":"Hi {first_name}, it's {my_name} from {business_name}. I'm on my way to {address}.",
            "created_at":"2026-07-01T09:00:00Z","updated_at":"2026-07-20T09:00:00Z","updated_by_name":"Dana"},
          {"id":"t2","name":"Quote ready","body":"Hi {first_name}, your quote is ready.","category":"Quoting",
            "created_at":"2026-07-01T09:00:00Z","updated_at":"2026-07-20T09:00:00Z"},
          {"id":"t3","name":"Quote follow-up","body":"Did you get a chance to look at the quote?","category":"Quoting",
            "created_at":"2026-07-01T09:00:00Z","updated_at":"2026-07-20T09:00:00Z"}],"next_cursor":null}"""

        const val TAG_USAGE_JSON = """{"data":[
          {"tag_id":"g1","name":"Warranty","uses":12,"description":"Free return visits","last_used":"2026-12-20T09:00:00Z"},
          {"tag_id":"g2","name":"Quote","uses":1,"last_used":"2026-12-01T09:00:00Z"},
          {"tag_id":"g3","name":"Commercial","uses":0}]}"""

        const val CONTACT_FIELDS_JSON = """{"data":[
          {"key":"gate_code","label":"Gate code","kind":"text"},
          {"key":"property","label":"Property type","kind":"select","options":["House","Condo","Rental"]},
          {"key":"installed","label":"Water heater installed","kind":"date"},
          {"key":"dog","label":"Dog in the yard","kind":"checkbox"}],"cap":10}"""

        const val READY_EXPORT_JSON = """{"data":[{"id":"e1","status":"ready","requested_at":"2026-12-03T16:00:00Z",
          "completed_at":"2026-12-03T16:00:09Z","expires_at":"2026-12-10T16:00:09Z",
          "files":[{"name":"northside.zip","url":"https://files.example/1","size_bytes":48200000}]}],"next_cursor":null}"""

        const val EXPORT_IN_PARTS_JSON = """{"data":[{"id":"e1","status":"ready","requested_at":"2026-12-03T16:00:00Z",
          "completed_at":"2026-12-03T16:00:09Z","expires_at":"2026-12-10T16:00:09Z",
          "files":[{"name":"northside-1.zip","url":"https://files.example/1","size_bytes":1200000000},
            {"name":"northside-2.zip","url":"https://files.example/2","size_bytes":1150000000},
            {"name":"northside-3.zip","url":"https://files.example/3","size_bytes":310000000}]}],"next_cursor":null}"""

        const val REMINDERS_JSON = """{"rules":[
          {"id":"r-1","offset_minutes":1440,"enabled":true,"body":"Hi {first_name}, reminder that {business_name} is booked for {job_day} at {job_time}. Reply C to confirm, or let us know if you need a different time."},
          {"id":"r-2","offset_minutes":120,"enabled":false,"body":"{business_name} here - we're on track for {job_time} today. Reply C to confirm."}
        ],"suggested":[],"cap":2}"""

        const val TEAM_MEMBERS_JSON = """{"data":[
          {"id":"mem_1","user_id":"usr_1","role":"owner","created_at":"2026-01-01T00:00:00Z","display_name":"Jordan Lee"},
          {"id":"mem_2","user_id":"usr_2","role":"admin","created_at":"2026-02-01T00:00:00Z","display_name":"Priya Nair"},
          {"id":"mem_3","user_id":"usr_3","role":"member","created_at":"2026-03-01T00:00:00Z","display_name":"Sam Okafor"},
          {"id":"mem_4","user_id":"usr_4","role":"read_only","created_at":"2026-04-01T00:00:00Z","display_name":"Marcus Bell"}
        ],"next_cursor":null}"""

        const val INVITES_JSON = """{"data":[
          {"id":"inv_1","company_id":"co_1","email":"","kind":"link","allowed_actions":["revoke","resend"],"role":"member","invited_by":"usr_1","expires_at":"2099-01-01T00:00:00Z","created_at":"2026-07-10T00:00:00Z"},
          {"id":"inv_2","company_id":"co_1","email":"books@example.com","role":"bookkeeper","invited_by":"usr_1","expires_at":"2099-01-01T00:00:00Z","created_at":"2026-07-11T00:00:00Z"}
        ],"next_cursor":null}"""

        const val OWNERSHIP_JSON = """{"owner_member_id":"mem_1","backup_member_id":null,"i_am_owner":true,"can_offer":true}"""

        val CALLING_CHOICE_SETTINGS = SettingChoices(
            listOf(
                SettingChoice(
                    key = "after_hours_calls",
                    value = JsonPrimitive("voicemail"),
                    default_value = JsonPrimitive("ring_everyone"),
                    chosen_by = "Sam Rivera",
                    chosen_at = "2026-08-08T15:31:13Z",
                ),
            ),
        )

        val LONG_CALLS_JSON = """{"data":[""" + (1..9).joinToString(",") { i ->
            """{"id":"k$i","call_session_id":"s$i","caller_e164":"+14155550134","contact_id":"p1","contact_name":"Dana Whitcomb","outcome":"${if (i % 3 == 0) "missed" else "answered"}","direction":"${if (i % 2 == 0) "outbound" else "inbound"}","forward_seconds":${60 + i * 17},"started_at":"2026-07-${(20 - i).toString().padStart(2, '0')}T15:20:00Z"}"""
        } + """],"next_cursor":null}"""

        const val CONVERSATIONS_JSON = """{"data":[{"id":"c1","company_id":"co_1","contact_id":"p1","phone_number_id":"n1","status":"open","is_spam":false,"last_message_at":"2026-07-15T12:00:00Z","created_at":"2026-06-02T12:00:00Z","updated_at":"2026-07-15T12:00:00Z","contact":{"id":"p1","name":"Dana Whitcomb","phone_e164":"+14155550134"},"tags":[],"unread":false,"last_message":{"id":"m1","direction":"inbound","body":"Can you come by Tuesday morning?","created_at":"2026-07-15T12:00:00Z","has_attachments":false}}],"next_cursor":null}"""

        val EVERYTHING = listOf(
            "message.received", "message.sent", "message.failed", "call.completed", "voicemail.received",
            "task.created", "task.completed", "contact.created", "contact.deleted", "message.deleted",
            "conversation.deleted", "call.deleted", "payment.paid", "payment.refunded", "quote.accepted",
        ).joinToString(",", "[", "]") { "\"$it\"" }

        val CONNECTIONS_JSON = listOf(
            """{"id":"w1","description":"Shop website","events":["message.received","task.created","payment.paid"],"consecutive_failures":2""",
            """{"id":"w2","description":"Scheduling tool","events":$EVERYTHING,"last_success_at":"2026-12-02T15:00:00Z"""",
            """{"id":"w3","description":"Newsletter","events":$EVERYTHING,"active":false""",
            """{"id":"w4","description":"Accounting","events":$EVERYTHING,"active":false,"disabled_reason":"webhooks.disabled.tooManyFailures"""",
            """{"id":"w5","description":"Office tool","events":$EVERYTHING,"active":false,"disabled_reason":"webhooks.urlError.otherPort"""",
            """{"id":"w6","description":null,"events":$EVERYTHING""",
        ).withIndex().joinToString(",", """{"cap":10,"endpoints":[""", "]}") { (i, row) ->
            """$row,"url":"https://hooks${i + 1}.example.com${if (i == 4) ":8443" else ""}/loonext"}"""
        }

        const val CALLS_JSON = """{"data":[{"id":"k1","call_session_id":"s1","caller_e164":"+14155550134","contact_id":"p1","contact_name":"Dana Whitcomb","outcome":"answered","direction":"inbound","forward_seconds":184,"started_at":"2026-07-15T11:20:00Z"}],"next_cursor":null}"""

        const val ACTIVITY_JSON = """{"data":[
          {"id":"a1","kind":"text_in","category":"message","occurred_at":"2026-07-15T12:00:00Z","actor":{"type":"customer","display_name":"Dana Whitcomb"}},
          {"id":"a2","kind":"call","category":"call","occurred_at":"2026-07-15T11:20:00Z","actor":{"type":"customer","display_name":"Dana Whitcomb"},"payload":{"direction":"inbound","outcome":"answered","talk_seconds":184,"ended_reason":"caller_hung_up"}},
          {"id":"a3","kind":"tagged","category":"change","occurred_at":"2026-07-14T16:00:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"},"payload":{"name":"Estimate"}},
          {"id":"a4","kind":"text_out","category":"message","occurred_at":"2026-07-14T15:42:00Z","actor":{"type":"member","user_id":"usr_1","display_name":"Jordan Lee"}}
        ],"next_cursor":null}"""
    }
}

private val OWN_NOTE = Message(
    id = "n1",
    conversation_id = "c1",
    direction = MessageDirection.NOTE,
    body = "Shut-off is behind the panel in the laundry room",
    sent_by_user_id = "usr_1",
    created_at = "2026-12-25T10:00:00Z",
)
