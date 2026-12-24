package com.loonext.android.features.setup

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.Me
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val AUSTIN = """{"code":"512","country":"US","region":"Texas"}"""
private const val TORONTO = """{"code":"416","country":"CA","region":"Ontario"}"""
private const val PAYMENT_PAGE = "https://pay.example.test/one"

/** Setting up a business from sign-in to paid, without leaving the app for anything but the payment. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h1400dp-xhdpi")
class SetupTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    private val answers = ConcurrentHashMap<String, String>()
    private val sent = CopyOnWriteArrayList<String>()
    private val me = Me(user_id = "u1", display_name = "Jo Painter", memberships = emptyList())
    private var state by mutableStateOf<RootState.NeedsSetup>(RootState.NeedsWorkspace(me, emptyList()))
    private var rechecks = 0

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = respond(request)
        }
        server.start()
        graph = AppGraph(
            ApplicationProvider.getApplicationContext(),
            supabaseUrl = server.url("/gotrue").toString(),
            apiUrl = server.url("/").toString().trimEnd('/'),
            sessionPreferences = preferences.dataStore,
        )
        runBlocking {
            graph.sessionStore.save(
                Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "u1", "jo@example.test"),
            )
        }
        answers["GET /v1/area-codes"] = """{"data":[$AUSTIN]}"""
        answers["GET /v1/available-numbers"] = numbers("+15125550101", "+15125550102")
        answers["POST /v1/companies"] = """{"id":"c1"}"""
        answers["GET /v1/company"] = company()
        answers["GET /v1/billing/checkout-currencies"] = """{"starter":"usd","pro":"usd"}"""
        answers["GET /v1/port-requests"] = """{"data":[]}"""
        answers["POST /v1/billing/checkout"] = """{"url":"$PAYMENT_PAGE","session_id":"cs_1"}"""
    }

    @After
    fun tearDown() {
        graph.appScope.cancel()
        server.close()
    }

    private fun respond(request: RecordedRequest): MockResponse {
        val route = "${request.method} ${request.url.encodedPath}"
        if (request.method != "GET") {
            val query = request.url.query?.let { "?$it" }.orEmpty()
            sent += "$route$query ${request.body?.utf8().orEmpty()}"
        }
        return answers[route]?.let { MockResponse(body = it) } ?: MockResponse(code = 404, body = "{}")
    }

    private fun numbers(vararg e164: String, masked: Boolean = false): String {
        val rows = e164.joinToString(",") { """{"phone_number":"$it","region":"Austin"}""" }
        return """{"data":[$rows],"best_effort_exhausted":false,"masked":$masked}"""
    }

    private fun company(country: String = "US", areaCode: String = "512", number: String? = "+15125550101"): String {
        val chosen = number?.let { """"chosen_number_e164":"$it",""" }.orEmpty()
        return """{"id":"c1","name":"Harbour Painting","country":"$country","us_texting_enabled":${country == "US"},
            "requested_area_code":"$areaCode",$chosen"timezone":"America/Chicago","subscription_status":"incomplete",
            "created_at":"2026-12-24T00:00:00Z","updated_at":"2026-12-24T00:00:00Z"}"""
    }

    private fun show() {
        compose.setContent {
            LoonextTheme {
                Setup(
                    repo = graph.settingsRepo,
                    state = state,
                    onWorkspaceMade = { state = RootState.NeedsCheckout(me, it) },
                    onJoin = { _, _ -> },
                    onReopen = {},
                    onRecheck = { rechecks++ },
                    onRefresh = {},
                    onSignOut = {},
                )
            }
        }
    }

    private fun waitForText(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        shows(text)
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun button(text: String): SemanticsNodeInteraction = compose.onNode(hasText(text) and hasClickAction())

    private fun press(text: String) = button(text).performScrollTo().performClick()

    private fun type(label: String, text: String) =
        compose.onNode(hasText(label) and hasSetTextAction()).performTextReplacement(text)

    @Test
    fun `a business starts with a local number picked and only needs its name`() {
        show()
        waitForText("(512) 555-0101")
        button("(512) 555-0101").assertIsSelected()

        type("Business name", "Harbour Painting")
        press("Continue")
        waitForText("Pick your plan")

        assertEquals(
            """POST /v1/companies {"name":"Harbour Painting","country":"US","requested_area_code":"512",""" +
                """"chosen_number_e164":"+15125550101","us_texting_enabled":true,"locale":"en"}""",
            sent.single(),
        )
    }

    @Test
    fun `a missing name is asked for and nothing is sent`() {
        show()
        waitForText("(512) 555-0101")
        press("Continue")
        waitForText("Enter your business name.")
        assertTrue(sent.isEmpty())
    }

    @Test
    fun `a Canadian business picks an area code and pays no US fee`() {
        answers["GET /v1/area-codes"] = """{"data":[$TORONTO]}"""
        answers["GET /v1/available-numbers"] = numbers(masked = true)
        show()
        waitForText("You'll get a (416) number")
        type("Business name", "Harbour Painting")
        press("Continue")

        compose.waitUntil(10_000) { sent.isNotEmpty() }
        assertEquals(
            """POST /v1/companies {"name":"Harbour Painting","country":"CA","requested_area_code":"416",""" +
                """"us_texting_enabled":false,"locale":"en"}""",
            sent.single(),
        )
    }

    @Test
    fun `paying opens the browser, and coming back paid opens the workspace`() {
        state = RootState.NeedsCheckout(me, "c1")
        show()
        waitForText("Continue to payment")
        button("Starter").assertIsSelected()
        press("Continue to payment")
        val app = shadowOf(compose.activity)
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            app.peekNextStartedActivity() != null
        }
        assertEquals("""POST /v1/billing/checkout?return_to=android {"plan":"starter","expected_currency":"usd"}""", sent.single())
        assertEquals(PAYMENT_PAGE, app.nextStartedActivity.dataString)

        answers["POST /v1/billing/confirm-checkout"] = """{"confirmed":false}"""
        leaveAndComeBack()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            val pay = compose.onAllNodes(hasText("Continue to payment") and isEnabled())
            sent.size == 2 && pay.fetchSemanticsNodes().isNotEmpty()
        }

        answers["POST /v1/billing/confirm-checkout"] = """{"confirmed":true}"""
        leaveAndComeBack()
        waitForText("Opening your workspace")
        compose.waitUntil(10_000) { rechecks > 0 }
        assertEquals("""POST /v1/billing/confirm-checkout {"sessionId":"cs_1"}""", sent.last())
    }

    private fun leaveAndComeBack() {
        compose.activityRule.scenario.moveToState(Lifecycle.State.STARTED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
    }

    @Test
    fun `the number can be changed until it's paid for`() {
        state = RootState.NeedsCheckout(me, "c1")
        answers["PATCH /v1/company"] = company(number = "+15125550102")
        show()
        waitForText("Change")
        press("Change")
        waitForText("(512) 555-0102")
        compose.onNode(hasText("Business name") and hasSetTextAction()).assertTextContains("Harbour Painting")
        press("(512) 555-0102")
        press("Continue")
        waitForText("Pick your plan")
        assertEquals(
            """PATCH /v1/company {"name":"Harbour Painting","country":"US","requested_area_code":"512",""" +
                """"chosen_number_e164":"+15125550102","us_texting_enabled":true}""",
            sent.single(),
        )
    }

    @Test
    fun `a number that can't move says why and keeps what was typed`() {
        answers["POST /v1/port-requests/check"] = """{"portable":false,"reason":"This number is with a carrier we can't move from."}"""
        show()
        waitForText("(512) 555-0101")
        type("Business name", "Harbour Painting")
        press("Use the number I already have")
        type("Your business number", "512 555 0177")
        press("Continue")
        waitForText("This number is with a carrier we can't move from.")
        compose.onNode(hasText("Business name") and hasSetTextAction()).assertTextContains("Harbour Painting")
    }

    @Test
    fun `their own number is moved with the details already known filled in`() {
        answers["POST /v1/port-requests/check"] = """{"portable":true,"country":"US","messaging_capable":true}"""
        answers["POST /v1/port-requests"] = port()
        show()
        waitForText("(512) 555-0101")
        type("Business name", "Harbour Painting")
        press("Use the number I already have")
        type("Your business number", "512 555 0177")
        press("Continue")
        waitForText("Move (512) 555-0177")

        compose.onNode(hasText("Harbour Painting") and hasSetTextAction()).assertExists()
        compose.onNode(hasText("Jo Painter") and hasSetTextAction()).assertExists()
        type("Account number", "778812")
        type("Street address", "14 Birch Lane")
        type("City", "Austin")
        type("State", "TX")
        type("ZIP code", "78701")
        answers["GET /v1/port-requests"] = """{"data":[${port()}]}"""
        press("Continue")
        waitForText("Pick your plan")

        waitForText("(512) 555-0177")
        assertFalse("A number on the move can't be swapped here", shows("Change"))
        assertTrue(sent.last(), """"phone_e164":"+15125550177"""" in sent.last())
        assertTrue(sent.first(), "chosen_number_e164" !in sent.first())
    }

    private fun port() = """{"id":"p1","phone_e164":"+15125550177","country":"US","status":"draft"}"""

    @Test
    fun `an invited person can set up their own business and go back to the invite`() {
        state = RootState.NeedsWorkspace(
            me,
            listOf(
                Invite(
                    id = "i1",
                    company_id = "c9",
                    email = "jo@example.test",
                    role = "member",
                    invited_by = "u2",
                    expires_at = Instant.now().plus(7, ChronoUnit.DAYS).toString(),
                    created_at = "2026-12-24T00:00:00Z",
                    company_name = "Cove Electric",
                ),
            ),
        )
        show()
        press("Set up my own business")
        waitForText("Set up your business")
        compose.onNodeWithContentDescription("Back").performClick()
        compose.onNodeWithText("Join Cove Electric").assertExists()
    }
}
