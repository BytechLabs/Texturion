package com.loonext.android.features.setup

import android.app.Application
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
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
import org.robolectric.annotation.GraphicsMode

private const val AUSTIN = """{"code":"512","country":"US","region":"Texas"}"""
private const val TORONTO = """{"code":"416","country":"CA","region":"Ontario"}"""
private const val PAYMENT_PAGE = "https://pay.example.test/one"

/** Setting up a business from sign-in to paid, without leaving the app for anything but the payment. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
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
                Surface(color = MaterialTheme.colorScheme.background) {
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
    }

    private fun waitForText(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        shows(text)
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun button(text: String): SemanticsNodeInteraction = compose.onNode(hasText(text) and hasClickAction())

    private fun press(text: String) = button(text).performScrollTo().performClick()

    private fun type(label: String, text: String) =
        compose.onNode(hasText(label) and hasSetTextAction()).performTextReplacement(text)

    private fun toNumber() {
        waitForText("What's your business called?")
        type("Business name", "Harbour Painting")
        press("Continue")
        waitForText("Pick your business number")
    }

    private fun toOwnNumber() {
        toNumber()
        waitForText("(512) 555-0101")
        press("Use the number I already have")
        waitForText("Which number do you want to bring?")
        type("Your business number", "512 555 0177")
    }

    /** For somebody to look at. */
    private fun keep(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun `a business is named, and its local number is already picked`() {
        show()
        keep("setup-name")
        toNumber()
        waitForText("(512) 555-0101")
        button("(512) 555-0101").assertIsSelected()
        button("Use the number I already have").assertExists()
        keep("setup-number")
        press("Search by digits")
        val all = answers.getValue("GET /v1/available-numbers")
        answers["GET /v1/available-numbers"] = numbers("+15125550102")
        type("Search by digits", "0102")
        compose.waitUntil(10_000) { !shows("(512) 555-0101") }
        button("(512) 555-0102").assertIsSelected()
        keep("setup-number-digits")
        answers["GET /v1/available-numbers"] = all
        type("Search by digits", "")
        waitForText("(512) 555-0101")
        press("(512) 555-0101")

        press("Continue")
        waitForText("Pick your plan")
        waitForText("Continue to payment")
        keep("setup-plan")

        assertEquals(
            """POST /v1/companies {"name":"Harbour Painting","country":"US","requested_area_code":"512",""" +
                """"chosen_number_e164":"+15125550101","us_texting_enabled":true,"locale":"en"}""",
            sent.single(),
        )
    }

    @Test
    fun `a missing name is asked for and nothing is sent`() {
        show()
        press("Continue")
        waitForText("Enter your business name.")
        assertTrue(sent.isEmpty())
    }

    @Test
    fun `a Canadian business picks an area code and pays no US fee`() {
        answers["GET /v1/area-codes"] = """{"data":[$TORONTO]}"""
        answers["GET /v1/available-numbers"] = numbers(masked = true)
        answers["GET /v1/company"] = company(country = "CA", areaCode = "416", number = null)
        answers["GET /v1/billing/checkout-currencies"] = """{"starter":"cad","pro":"cad"}"""
        show()
        toNumber()
        waitForText("You'll get a (416) number")
        button("Use the number I already have").assertExists()
        assertFalse(shows("Search by digits"))
        keep("setup-number-ca")
        press("Continue")

        compose.waitUntil(10_000) { sent.isNotEmpty() }
        assertEquals(
            """POST /v1/companies {"name":"Harbour Painting","country":"CA","requested_area_code":"416",""" +
                """"us_texting_enabled":false,"locale":"en"}""",
            sent.single(),
        )
        waitForText("Adds a one-time $39 fee. You can turn it on later.")
        assertFalse(shows("US registration, one time"))
        assertTrue(shows("$39/month"))
        // The plan alone.
        compose.onNode(hasText("Due today, before tax") and hasText("$39")).assertExists()
        keep("setup-plan-ca")
    }

    @Test
    fun `the plan step adds up what is due today`() {
        state = RootState.NeedsCheckout(me, "c1")
        show()
        waitForText("US registration, one time")
        waitForText("$58")
        press("Pro")
        waitForText("$108")
    }

    @Test
    fun `the plan step goes back to the number and the name`() {
        state = RootState.NeedsCheckout(me, "c1")
        show()
        waitForText("Continue to payment")
        compose.onNodeWithContentDescription("Back").performClick()
        waitForText("Pick your business number")
        compose.onNodeWithContentDescription("Back").performClick()
        compose.onNode(hasText("Business name") and hasSetTextAction()).assertTextContains("Harbour Painting")
        assertFalse("They have a workspace", shows("Joining a team? Open the link in your invite."))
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
        answers["POST /v1/port-requests/check"] = """{"portable":false,"reason":"This number's carrier doesn't release numbers."}"""
        answers["PATCH /v1/company"] = company(number = null)
        show()
        toOwnNumber()
        press("Continue")
        waitForText("We can't transfer this number: This number's carrier doesn't release numbers.")
        compose.onNode(hasText("Your business number") and hasSetTextAction()).assertTextContains("512 555 0177")
        assertFalse(shows("Continue"))
        keep("setup-own-number-refused")

        type("Your business number", "512 555 0178")
        waitForText("Continue")
        assertFalse(shows("Get a new number instead"))
        press("Continue")
        waitForText("Get a new number instead")
        press("Get a new number instead")
        waitForText("Pick your business number")
    }

    @Test
    fun `their own number is moved one question at a time`() {
        answers["POST /v1/port-requests/check"] =
            """{"portable":true,"country":"US","is_wireless":true,"messaging_capable":true}"""
        answers["POST /v1/port-requests"] = port()
        show()
        toOwnNumber()
        keep("setup-own-number")
        press("Continue")
        waitForText("Your current carrier account")
        compose.onNode(hasText("Harbour Painting") and hasSetTextAction()).assertExists()
        compose.onNode(hasText("Jo Painter") and hasSetTextAction()).assertExists()
        assertFalse(shows("Street address"))
        press("Continue")
        waitForText("Fill in the account holder, authorized person, and account number.")
        type("Account number", "778812")
        press("Continue")
        waitForText("Enter the transfer PIN from your current carrier.")
        type("Transfer PIN", "4021")
        keep("setup-move-carrier")

        press("Continue")
        waitForText("Service address on file")
        press("Continue")
        waitForText("Fill in the street, city, state, and ZIP code.")
        type("Street address", "14 Birch Lane")
        type("City", "Austin")
        type("State", "TX")
        type("ZIP code", "78701")
        keep("setup-move-address")
        compose.onNodeWithContentDescription("Back").performClick()
        compose.onNode(hasText("Account number") and hasSetTextAction()).assertTextContains("778812")
        press("Continue")
        press("Continue")

        waitForText("When should the switch happen?")
        press("Give me a temporary number while it transfers")
        keep("setup-move-timing")
        answers["GET /v1/port-requests"] = """{"data":[${port()}]}"""
        press("Continue")
        waitForText("Pick your plan")

        waitForText("(512) 555-0177")
        keep("setup-plan-moving")
        val request = sent.last()
        listOf(
            """"phone_e164":"+15125550177"""",
            """"account_number":"778812"""",
            """"pin_passcode":"4021"""",
            """"service_street":"14 Birch Lane"""",
            """"wants_bridge_number":true""",
        ).forEach { assertTrue(request, it in request) }
        assertFalse(request, "foc_datetime_requested" in request)
        assertTrue(sent.first(), "chosen_number_e164" !in sent.first())
    }

    @Test
    fun `a Canadian mobile number moves on without a PIN`() {
        answers["POST /v1/port-requests/check"] =
            """{"portable":true,"country":"CA","is_wireless":true,"messaging_capable":true}"""
        show()
        toOwnNumber()
        press("Continue")
        waitForText("Your current carrier account")
        type("Account number", "778812")
        compose.onNode(hasText("Transfer PIN (if you have one)") and hasSetTextAction()).assertExists()
        assertFalse(shows("Get the transfer PIN for this mobile number from your current carrier."))
        keep("setup-move-carrier-canada")
        press("Continue")
        waitForText("Service address on file")
    }

    @Test
    fun `a number on its way can still be swapped, which withdraws the request`() {
        state = RootState.NeedsCheckout(me, "c1")
        answers["GET /v1/company"] = company(number = null)
        answers["GET /v1/port-requests"] = """{"data":[${port()}]}"""
        answers["POST /v1/port-requests/p1/cancel"] = port(status = "cancelled")
        answers["PATCH /v1/company"] = company()
        show()
        waitForText("(512) 555-0177")
        press("Change")
        waitForText("(512) 555-0101")
        button("(512) 555-0101").assertIsSelected()
        assertTrue("Looking around withdraws nothing", sent.isEmpty())

        answers["GET /v1/port-requests"] = """{"data":[]}"""
        press("Continue")
        waitForText("Pick your plan")
        assertEquals("POST /v1/port-requests/p1/cancel {}", sent.first())
        assertTrue(sent.last(), """"chosen_number_e164":"+15125550101"""" in sent.last())
        assertEquals(2, sent.size)
    }

    @Test
    fun `a number that can no longer be called off stays`() {
        state = RootState.NeedsCheckout(me, "c1")
        answers["GET /v1/port-requests"] = """{"data":[${port(actions = "")}]}"""
        show()
        waitForText("(512) 555-0177")
        assertFalse(shows("Change"))
        compose.onNodeWithContentDescription("Back").assertDoesNotExist()
    }

    private fun port(status: String = "draft", actions: String = """"edit","cancel"""") =
        """{"id":"p1","phone_e164":"+15125550177","country":"US","status":"$status","allowed_actions":[$actions]}"""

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
        waitForText("What's your business called?")
        compose.onNodeWithContentDescription("Back").performClick()
        compose.onNodeWithText("Join Cove Electric").assertExists()
    }
}
