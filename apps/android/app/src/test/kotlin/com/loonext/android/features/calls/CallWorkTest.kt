package com.loonext.android.features.calls

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.ApiClient
import com.loonext.android.features.tasks.ONE_PERSON
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.telephony.CallDirection
import com.loonext.android.telephony.CallPhase
import com.loonext.android.telephony.CallSnapshot
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.telephony.SoftphoneSnapshot
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.flow.MutableStateFlow
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The same cases as the website's `call-work.test.tsx`. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class CallWorkTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private val zone = ZoneId.systemDefault()
    private val tomorrowAtOne = LocalDate.now(zone).plusDays(1).atTime(13, 0).atZone(zone).toInstant()
    private val call = CallSnapshot(
        id = "leg",
        direction = CallDirection.INBOUND,
        peerName = "Maria Alvarez",
        peerNumber = "+14155550123",
        phase = CallPhase.ACTIVE,
        sessionId = "session-1",
        activeSinceMs = System.currentTimeMillis() - 42_000,
    )

    @Before
    fun aCrew() {
        server.task = TaskTestServer.task("Made")
        iAm("owner")
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        server.answer("GET /v1/company/ai-settings", """{"enrich_task_address":false,"enrich_task_due":false}""")
        server.answer("GET /v1/calls/live/session-1", """{"conversation_id":"th1","caller_e164":"+14155550123"}""")
        server.answer("GET /v1/calls/session-1", """{"id":"call-9"}""")
    }

    private fun iAm(role: String) = server.answer(
        "GET /v1/me",
        """{"user_id":"usr_1","display_name":"Jordan Lee",
            "memberships":[{"company_id":"co_1","name":"Brightside Plumbing","role":"$role","subscription_status":"active"}],
            "company":{"id":"co_1","name":"Brightside Plumbing","country":"CA","us_texting_enabled":false,"requested_area_code":"416",
              "timezone":"$zone","subscription_status":"active","created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}}""",
    )

    private fun booked(id: String, title: String, at: Instant, vararg crew: String) = """{"id":"$id","company_id":"co_1","title":"$title","created_by_user_id":"usr_1",
        "created_at":"2026-12-20T15:00:00Z","updated_at":"2026-12-20T15:00:00Z","scheduled_at":"$at","scheduled_end":"${at.plus(2, ChronoUnit.HOURS)}",
        "assignee_ids":[${crew.joinToString { "\"$it\"" }}]}"""

    private fun plain(id: String, title: String, vararg fields: String) = (
        listOf(""""id":"$id","company_id":"co_1","title":"$title","created_by_user_id":"usr_1","created_at":"2026-12-20T15:00:00Z","updated_at":"2026-12-20T15:00:00Z"""") + fields
        ).joinToString(",", "{", "}")

    private fun open(vararg tasks: String) =
        server.answer("GET /v1/conversations/th1/tasks", """{"data":[${tasks.joinToString()}],"next_cursor":null}""")

    private fun show() = compose.setContent {
        LoonextTheme { Surface { Work() } }
    }

    @Composable
    private fun Work() = CallWork(
        graph = server.graph,
        companyId = "co_1",
        call = call,
        conversationId = "th1",
        onOpenTask = { opened += "task $it" },
        onOpenAll = { opened += "all of $it" },
        modifier = Modifier.padding(top = 12.dp, bottom = 4.dp),
    )

    private fun shows(text: String) = compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun waitForText(text: String) = waitUntil { shows(text) }

    private fun press(text: String) = compose.onNode(hasText(text, substring = true) and hasClickAction()).performClick()

    @Test
    fun `their next visit says when and who is going, and opens the task`() {
        open(booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_2"))
        show()
        waitForText("Booked tomorrow 1 PM, Sam")
        press("Replace the kitchen faucet")
        assertEquals(listOf("task t1"), opened)
    }

    @Test
    fun `with more than one, it says how many and opens the conversation that lists them`() {
        val long = "Replace the kitchen faucet and the two valves under the sink with the ones that are in the van"
        open(plain("t2", "Quote a new boiler"), booked("t1", long, tomorrowAtOne, "usr_2"), plain("t3", "Check the pressure"))
        show()
        waitForText(", and 2 more")
        compose.onNodeWithText(long, substring = true).assertDoesNotExist()
        press("Booked tomorrow 1 PM")
        assertEquals(listOf("all of th1"), opened)
    }

    @Test
    fun `work without a day says what it is and who has it`() {
        open(plain("t2", "Quote a new boiler", """"assignee_ids":["usr_2"]"""))
        show()
        waitForText("Quote a new boiler")
        compose.onNodeWithText("Sam Okafor").assertExists()
    }

    @Test
    fun `somebody who works alone isn't told that it is theirs`() {
        server.answer("GET /v1/members", ONE_PERSON)
        open(booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_1"))
        show()
        waitForText("Booked tomorrow 1 PM")
        compose.onNodeWithText("You", substring = true).assertDoesNotExist()
    }

    @Test
    fun `a new customer has only the way to note what they ask for`() {
        open()
        show()
        waitForText("New task")
        compose.onNodeWithText("Booked", substring = true).assertDoesNotExist()
    }

    @Test
    fun `somebody who can only look sees the visit and no form`() {
        iAm("read_only")
        open(booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_2"))
        show()
        waitForText("Booked tomorrow 1 PM, Sam")
        compose.onNodeWithText("New task").assertDoesNotExist()
    }

    @Test
    fun `what they ask for becomes a task of this call, and stands here`() {
        open()
        show()
        waitForText("New task")
        press("New task")
        val title = hasContentDescription("What needs doing?") and hasSetTextAction()
        waitForText("Maria Alvarez")
        compose.onNode(title).performTextInput("Fix the kitchen tap tomorrow 2pm")
        waitForText("Due tomorrow 2 PM")
        open(plain("t9", "Fix the kitchen tap"))
        press("Create task")
        waitUntil { server.sent.any { it.startsWith("POST /v1/tasks ") } }
        val sent = server.sent.single { it.startsWith("POST /v1/tasks ") }
        assertTrue(sent, """"title":"Fix the kitchen tap"""" in sent)
        assertTrue(sent, """"source_call_id":"call-9"""" in sent)
        val due = LocalDate.now(zone).plusDays(1).atTime(LocalTime.of(14, 0)).atZone(zone).toInstant()
        assertTrue(sent, """"due_at":"$due"""" in sent)
        waitForText("Fix the kitchen tap")
    }

    @Test
    fun `a weak signal is tried again without a word`() {
        server.answers["GET /v1/conversations/th1/tasks"] = MockResponse(code = 503)
        show()
        waitUntil { "GET /v1/conversations/th1/tasks" in server.asked }
        compose.waitForIdle()
        compose.onNodeWithText("New task").assertDoesNotExist()
        open(booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_2"))
        waitForText("Booked tomorrow 1 PM, Sam")
    }

    // --- pictures of the whole screen ------------------------------------------------------

    /** The call screen with [call] on it, as the app shows it. */
    private fun pictureOfTheCall(name: String, locale: String = MessageLocale.EN, waitsFor: String) {
        val manager = SoftphoneManager::class.java.getDeclaredConstructor(Context::class.java, ApiClient::class.java)
            .apply { isAccessible = true }.newInstance(compose.activity, server.graph.api)
        val core = SoftphoneManager::class.java.getDeclaredField("core").apply { isAccessible = true }.get(manager)
        core.javaClass.getDeclaredField("companyId").apply { isAccessible = true }.set(core, "co_1")
        @Suppress("UNCHECKED_CAST")
        val state = core.javaClass.getDeclaredField("_state").apply { isAccessible = true }.get(core) as MutableStateFlow<SoftphoneSnapshot>
        state.value = SoftphoneSnapshot(calls = listOf(call), activeId = call.id)
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        Box {
                            CallBackdrop(CallPhase.ACTIVE)
                            InCallScreen(manager, CallsRepository(server.graph.api), "co_1", {}, {}, work = { _, _ -> Work() })
                        }
                    }
                }
            }
        }
        waitForText(waitsFor)
        compose.keepPicture(name)
    }

    private fun aVisitAndMore() = open(
        booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_2"),
        plain("t2", "Quote a new boiler"),
    )

    @Test
    fun `picture of a call with a visit`() {
        open(booked("t1", "Replace the kitchen faucet", tomorrowAtOne, "usr_2"))
        pictureOfTheCall("call-visit", waitsFor = "Booked tomorrow")
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xhdpi")
    fun `picture of a call with more than one, in the dark`() {
        aVisitAndMore()
        pictureOfTheCall("call-more-dark", waitsFor = "Booked tomorrow")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `picture of a call on a small phone in French`() {
        aVisitAndMore()
        pictureOfTheCall("call-small-french", MessageLocale.FR_CA, waitsFor = "Nouvelle tâche")
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-xhdpi", fontScale = 2f)
    fun `picture of a call in the largest text`() {
        aVisitAndMore()
        pictureOfTheCall("call-largest", waitsFor = "Booked tomorrow")
    }

    @Test
    fun `picture of a call with somebody new`() {
        open()
        pictureOfTheCall("call-nobody", waitsFor = "New task")
    }

    @Test
    fun `picture of a task made while they are on the line`() {
        aVisitAndMore()
        pictureOfTheCall("call-more", waitsFor = "New task")
        press("New task")
        val title = hasContentDescription("What needs doing?") and hasSetTextAction()
        waitUntil { compose.onAllNodes(title).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(title).performTextInput("Fix the kitchen tap tomorrow 2pm")
        waitForText("Due tomorrow 2 PM")
        compose.keepPicture("call-new-task")
        open(plain("t9", "Fix the kitchen tap", """"due_at":"${tomorrowAtOne.plus(1, ChronoUnit.HOURS)}"""", """"assignee_ids":["usr_1"]"""))
        press("Create task")
        waitForText("Fix the kitchen tap")
        waitUntil { compose.onAllNodes(title).fetchSemanticsNodes().isEmpty() }
        waitForText("Due tomorrow")
        compose.keepPicture("call-task-made")
    }

    @Test
    fun `picture of a call about work without a day`() {
        open(plain("t1", "Replace the kitchen faucet", """"assignee_ids":["usr_2"]"""))
        pictureOfTheCall("call-no-day", waitsFor = "Replace the kitchen faucet")
    }

    @Test
    fun `picture of a call about work that is late`() {
        open(plain("t1", "Replace the kitchen faucet", """"due_on":"${LocalDate.now(zone).minusDays(2)}"""", """"assignee_ids":["usr_2"]"""))
        pictureOfTheCall("call-late", waitsFor = "Replace the kitchen faucet")
    }
}
