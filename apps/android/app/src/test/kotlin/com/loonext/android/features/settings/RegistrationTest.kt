package com.loonext.android.features.settings

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Membership
import com.loonext.android.ui.theme.LoonextTheme
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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
import org.robolectric.annotation.Config

private const val SENT = "Submitted. We'll email you when carriers approve it."

/** Registering with US carriers without leaving the app, from nothing saved to sent. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h1800dp-xhdpi")
class RegistrationTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    private val answers = ConcurrentHashMap<String, String>()
    private val sent = CopyOnWriteArrayList<Pair<String, String>>()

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
        answers["GET /v1/company"] = """{"id":"c1","name":"Harbour Painting","country":"US","us_texting_enabled":true,
            "requested_area_code":"512","timezone":"America/Chicago","subscription_status":"active",
            "created_at":"2026-12-24T00:00:00Z","updated_at":"2026-12-24T00:00:00Z"}"""
        answers["GET /v1/area-codes"] = """{"data":[{"code":"512","country":"US","region":"Texas"}]}"""
        answers["GET /v1/registration"] = """{"brand":null,"campaign":null}"""
        answers["PUT /v1/registration"] = """{"brand":null,"campaign":null}"""
        answers["POST /v1/registration/submit"] = """{"brand":null,"campaign":null}"""
    }

    @After
    fun tearDown() {
        graph.appScope.cancel()
        server.close()
    }

    private fun respond(request: RecordedRequest): MockResponse {
        val route = "${request.method} ${request.url.encodedPath}"
        if (request.method != "GET") sent += route to request.body?.utf8().orEmpty()
        return answers[route]?.let { MockResponse(body = it) } ?: MockResponse(code = 404, body = "{}")
    }

    private fun row(kind: String, status: String, isOnePerson: Boolean = false, data: String = "{}", reason: String? = null) =
        """{"id":"$kind","kind":"$kind","status":"$status","sole_proprietor":$isOnePerson,"data":$data,
            "rejection_reason":${reason?.let { "\"$it\"" }},"allowed_actions":["edit","submit"]}"""

    private fun show(role: String = "owner") {
        val me = Me(
            user_id = "u1",
            display_name = "Jo Painter",
            memberships = listOf(Membership(company_id = "c1", name = "Harbour Painting", role = role, subscription_status = "active")),
        )
        compose.setContent {
            LoonextTheme { RegistrationScreen(graph = graph, companyId = "c1", me = me) }
        }
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitForText(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        shows(text)
    }

    private fun press(text: String) =
        compose.onNode(hasText(text) and hasClickAction()).performScrollTo().performClick()

    private fun entry(label: String): SemanticsNodeInteraction = compose.onNode(hasText(label) and hasSetTextAction())

    private fun type(label: String, text: String) = entry(label).performScrollTo().performTextReplacement(text)

    private fun typeAddress() {
        type("Street address", "1 Main St")
        type("City", "Austin")
        type("ZIP code", "78701")
    }

    private fun sentPart(part: String): JsonObject {
        val (route, body) = sent.first()
        assertEquals("PUT /v1/registration", route)
        return Json.parseToJsonElement(body).jsonObject.getValue(part).jsonObject
    }

    private fun JsonObject.text(field: String) = get(field)?.jsonPrimitive?.content

    @Test
    fun `a business with an EIN types only what the app can't know`() {
        show()
        waitForText("Legal business name")
        compose.waitUntil(10_000) { shows("Texas") && shows("jo@example.test") }
        type("Legal business name", "Harbour Painting LLC")
        type("EIN", "12-3456789")
        type("Contact phone", "512 555 0100")
        typeAddress()
        answers["GET /v1/registration"] =
            """{"brand":${row("brand", "submitted")},"campaign":${row("campaign", "draft")}}"""
        press("Submit registration")
        waitForText(SENT)

        assertEquals(listOf("PUT /v1/registration", "POST /v1/registration/submit"), sent.map { it.first })
        val brand = sentPart("brand")
        assertEquals("Harbour Painting", brand.text("displayName"))
        assertEquals("Harbour Painting LLC", brand.text("companyName"))
        assertEquals("jo@example.test", brand.text("email"))
        assertEquals("Texas", brand.text("state"))
        assertEquals("PROFESSIONAL", brand.text("vertical"))
        assertFalse("A tax number and a person's name are refused together", "firstName" in brand)
        assertFalse("A blank website is not a web address", "website" in brand)
        val texts = sentPart("campaign")
        assertTrue(texts.text("messageFlow").orEmpty().startsWith("Customers text or call our business"))
        assertTrue(texts.text("sample1").orEmpty().startsWith("Hi, it's Harbour Painting."))
        waitForText("In review")
        for (words in listOf("Your business", "Your texts", "Edit your texts", "Submit registration")) {
            assertFalse(words, shows(words))
        }
    }

    @Test
    fun `a detail carriers would turn down is asked for again before anything is sent`() {
        show()
        waitForText("Legal business name")
        compose.waitUntil(10_000) { shows("Texas") && shows("jo@example.test") }
        type("Legal business name", "Harbour Painting LLC")
        type("EIN", "1234-567")
        type("Contact phone", "555 0100")
        typeAddress()
        type("ZIP code", "7870")
        press("Submit registration")
        waitForText("Enter the 9 digits of your EIN.")
        assertTrue(shows("Enter a 10-digit US or Canadian phone number."))
        assertTrue(shows("Enter a ZIP code with 5 digits."))
        entry("EIN").assertIsFocused()
        // Mending one leaves the others marked, and the cursor where it is.
        type("EIN", "12 3456789")
        compose.waitForIdle()
        assertFalse(shows("Enter the 9 digits of your EIN."))
        entry("EIN").assertIsFocused()
        type("Contact phone", "(512) 555-0100")
        press("Submit registration")
        compose.waitForIdle()
        entry("ZIP code").assertIsFocused()
        assertTrue(sent.isEmpty())
        type("ZIP code", "78701-1234")
        press("Submit registration")
        waitForText(SENT)
    }

    @Test
    fun `in review says since when, and nothing else`() {
        answers["GET /v1/registration"] = """{"brand":{"id":"b","kind":"brand","status":"submitted",
            "submitted_at":"2026-12-24T17:00:00Z"},"campaign":${row("campaign", "draft")}}"""
        show()
        waitForText("In review since Dec 24, usually 3 to 7 business days.")
        assertFalse(shows("Edit your texts"))
    }

    @Test
    fun `texts the server can't send are still asked for`() {
        answers["GET /v1/company"] = answers.getValue("GET /v1/company")
            .replace("\"timezone\"", "\"registration\":{\"completion_step\":\"texting\"},\"timezone\"")
        answers["GET /v1/registration"] =
            """{"brand":${row("brand", "approved")},"campaign":${row("campaign", "draft")}}"""
        show()
        waitForText("Edit your texts")
        assertTrue(shows("Not sent yet"))
    }

    @Test
    fun `one person without an EIN gives one phone number, then enters the code sent to it`() {
        show()
        waitForText("Legal business name")
        compose.waitUntil(10_000) { shows("Texas") && shows("jo@example.test") }
        press("No")
        waitForText("Without one, carriers allow you a single phone number.")
        entry("Legal first name").assertTextContains("Jo")
        entry("Legal last name").assertTextContains("Painter")
        type("Mobile for the verification text", "512 555 0100")
        typeAddress()
        answers["GET /v1/registration"] =
            """{"brand":${row("brand", "submitted", isOnePerson = true)},"campaign":${row("campaign", "draft", isOnePerson = true)}}"""
        press("Submit registration")
        waitForText("Enter the 6-digit code from the text.")

        val brand = sentPart("brand")
        assertEquals("+15125550100", brand.text("mobilePhone"))
        assertEquals("+15125550100", brand.text("phone"))
        assertFalse("ein" in brand || "companyName" in brand)
    }

    private fun waitingForTheCode() {
        answers["GET /v1/registration"] =
            """{"brand":${row("brand", "submitted", isOnePerson = true, data = """{"mobilePhone":"+15125550100"}""")},
                "campaign":${row("campaign", "draft", isOnePerson = true)}}"""
    }

    @Test
    fun `while the code is awaited there is nothing else to read or press`() {
        waitingForTheCode()
        show()
        waitForText("Enter the code we texted to (512)\u00a0555-0100.")
        for (words in listOf("Edit your texts", "In review", "Your business")) assertFalse(words, shows(words))

        compose.onNode(hasSetTextAction()).performTextReplacement("123456")
        press("Verify")
        compose.waitUntil(10_000) { compose.waitForIdle(); sent.isNotEmpty() }
        assertEquals("""{"code":"123456"}""", sent.single().second)
    }

    @Test
    fun `a member sees where it stands while the code is awaited`() {
        waitingForTheCode()
        show(role = "member")
        waitForText("In review")
        assertFalse(shows("Verify"))
    }

    @Test
    fun `a missing answer is named under its field, with the cursor in it`() {
        show()
        waitForText("Legal business name")
        type("Legal business name", "Harbour Painting LLC")
        press("Submit registration")
        waitForText("Enter the 9 digits of your EIN.")
        entry("EIN").assertIsFocused()
        assertTrue(sent.isEmpty())

        type("EIN", "12-3456789")
        compose.waitForIdle()
        assertFalse(shows("Enter the 9 digits of your EIN."))
    }

    @Test
    fun `a rejection keeps what was sent and opens the field it is about`() {
        val saved = """{"displayName":"Harbour","companyName":"Harbour Painting","ein":"12-3456789","email":"office@example.test",
            "phone":"512-555-0100","vertical":"CONSTRUCTION","street":"1 Main St","city":"Austin","state":"TX","postalCode":"78701"}"""
        answers["GET /v1/registration"] =
            """{"brand":${row("brand", "rejected", data = saved, reason = "EIN does not match")},"campaign":${row("campaign", "draft")}}"""
        show()
        waitForText("Resubmit registration")
        assertFalse("What the business is was settled the first time", shows("Do you have an EIN?"))
        entry("Contact email").assertTextContains("office@example.test")
        type("EIN", "98-7654321")
        press("Resubmit registration")
        waitForText(SENT)

        val brand = sentPart("brand")
        assertEquals("98-7654321", brand.text("ein"))
        assertEquals("Harbour", brand.text("displayName"))
        assertEquals("CONSTRUCTION", brand.text("vertical"))
    }

    @Test
    fun `a member sees who can do it instead of the form`() {
        show(role = "member")
        waitForText("Only owners and admins can change registration.")
        assertFalse(shows("Submit registration"))
    }
}
