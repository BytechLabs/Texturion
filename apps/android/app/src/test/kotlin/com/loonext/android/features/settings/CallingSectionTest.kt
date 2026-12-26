package com.loonext.android.features.settings

import android.Manifest
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.net.ApiClient
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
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

private const val GREETING =
    """{"id":"g1","name":"Voicemail greeting","duration_ms":8200}"""
private const val WRITTEN_WORDS = "You've reached Northside Plumbing."
private const val CALLER_NAME = "Name customers see when you call"

/** The Calling screen does the next step itself instead of asking for it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h2400dp")
class CallingSectionTest {

    private class SignedIn : SessionSource {
        override val session = MutableStateFlow<Session?>(
            Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "user-1", "a@b.c"),
        )
        override suspend fun current() = session.value
        override suspend fun save(session: Session) = Unit
        override suspend fun clear() = Unit
    }

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val calls = CopyOnWriteArrayList<Pair<String, String>>()
    private var company by mutableStateOf(previewCompany())
    private var hoursOpened = 0

    @Volatile private var isRecorded = false
    @Volatile private var isFull = false

    private lateinit var server: MockWebServer
    private lateinit var repo: SettingsRepository

    private fun answer(request: RecordedRequest): MockResponse {
        val call = "${request.method} ${request.url.encodedPath}"
        calls += call to request.body?.utf8().orEmpty()
        return when (call) {
            "GET /v1/voicemail-greetings" -> {
                val rows = when {
                    isFull -> (1..25).joinToString(",") { """{"id":"g$it","name":"Greeting $it","duration_ms":8200}""" }
                    isRecorded -> GREETING
                    else -> ""
                }
                MockResponse(body = """{"data":[$rows]}""")
            }
            "GET /v1/company" -> {
                val playing = if (isRecorded) "g1" else null
                MockResponse(body = Json.encodeToString(previewCompany().copy(voicemail_greeting_id = playing)))
            }
            "PATCH /v1/company" -> MockResponse(body = Json.encodeToString(company))
            "POST /v1/voicemail-greetings/capture-call" -> MockResponse(code = 202, body = "{}")
            "POST /v1/voicemail-greetings" -> MockResponse(code = 201, body = GREETING)
            "DELETE /v1/voicemail-greetings/g1" -> {
                isRecorded = false
                MockResponse(code = 204)
            }
            else -> MockResponse(code = 404, body = """{"error":"not in this test"}""")
        }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = answer(request)
        }
        server.start()
        val baseUrl = server.url("/").toString().trimEnd('/')
        val http = OkHttpClient()
        repo = SettingsRepository(
            ApiClient(http, baseUrl, SignedIn(), SupabaseAuth(http, "$baseUrl/gotrue", "pk")),
            baseUrl,
        )
    }

    @After
    fun tearDown() = server.close()

    private fun show() {
        val scope = SettingsScope(
            graph = AppGraph(ApplicationProvider.getApplicationContext()),
            repo = repo,
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    CallingSection(scope, company, onCompanyUpdated = { company = it }, onOpenHours = { hoursOpened += 1 })
                }
            }
        }
    }

    private fun isShown(matcher: SemanticsMatcher) =
        compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(matcher: SemanticsMatcher) =
        compose.waitUntil(timeoutMillis = 30_000) { isShown(matcher) }

    private fun sent(call: String) = calls.filter { it.first == call }.map { it.second }

    @Test
    fun `callers hear the written words until something is recorded`() {
        show()
        waitFor(hasText(WRITTEN_WORDS, substring = true))
        compose.onNodeWithText("Record your own voice").assertExists()
        compose.onNodeWithText("Callers hear").assertDoesNotExist()
    }

    @Test
    fun `recording by phone is offered once recording has started`() {
        shadowOf(compose.activity.application).grantPermissions(Manifest.permission.RECORD_AUDIO)
        show()
        waitFor(hasText("Record your own voice"))
        compose.onNodeWithText("Record by phone").assertDoesNotExist()
        compose.onNodeWithText("Record your own voice").performScrollTo().performClick()
        compose.onNodeWithText("Record by phone").assertExists()
    }

    @Test
    fun `a recording that is playing takes the place of the written words`() {
        isRecorded = true
        company = company.copy(voicemail_greeting_id = "g1")
        show()
        waitFor(hasText("Voicemail greeting (0:08)"))
        compose.onNodeWithText("Record another").assertExists()
        assertEquals(false, isShown(hasText(WRITTEN_WORDS, substring = true)))
    }

    @Test
    fun `a workspace with all the greetings it can keep records no more`() {
        isFull = true
        show()
        waitFor(hasText("You have 25 greetings", substring = true))
        assertFalse(isShown(hasText("Record another")))
    }

    @Test
    fun `a call says where its recording is to be used`() = runBlocking {
        repo.greetingCaptureCall("co_1", "Voicemail greeting", "6135550199", GreetingUse.VOICEMAIL)
        assertEquals(
            listOf("""{"name":"Voicemail greeting","to":"6135550199","use_for":"voicemail"}"""),
            sent("POST /v1/voicemail-greetings/capture-call"),
        )
    }

    @Test
    fun `a lost connection does not lose a recording made by phone`() = runTest {
        var looks = 0
        var reads = 0
        val arrived = awaitRecording(
            "Greeting",
            load = {
                looks += 1
                if (looks == 1) throw IOException("offline")
                listOf(VoicemailGreeting("g1", "Greeting", 1))
            },
            onRecorded = {
                reads += 1
                if (reads == 1) throw IOException("offline")
            },
        )
        assertTrue(arrived)
        assertEquals(3 to 2, looks to reads)
    }

    @Test
    fun `waiting for a call that never records anything ends`() = runTest {
        assertFalse(awaitRecording("Greeting", load = { emptyList() }, onRecorded = {}))
    }

    @Test
    fun `deleting the recording asks first and brings the written words back`() {
        isRecorded = true
        company = company.copy(voicemail_greeting_id = "g1")
        show()
        waitFor(hasContentDescription("Delete Voicemail greeting"))
        compose.onNode(hasContentDescription("Delete Voicemail greeting")).performScrollTo().performClick()
        assertEquals(emptyList<String>(), sent("DELETE /v1/voicemail-greetings/g1"))

        compose.onNodeWithText("Delete").performClick()
        waitFor(hasText(WRITTEN_WORDS, substring = true))
        assertEquals(1, sent("DELETE /v1/voicemail-greetings/g1").size)
    }

    @Test
    fun `the caller ID name starts from today's and saves in one step`() {
        company = company.copy(name = "Ace Plumbing", caller_id_effective = "Ace Plumbing")
        show()
        compose.onNodeWithText("Change").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText(CALLER_NAME)).assert(hasText("Ace Plumbing"))
        compose.onNode(hasSetTextAction() and hasText(CALLER_NAME)).performTextReplacement("Ace Plumbers")
        compose.onNodeWithText("Save").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) { sent("PATCH /v1/company").isNotEmpty() }
        assertEquals(listOf("""{"cnam_display_name":"Ace Plumbers"}"""), sent("PATCH /v1/company"))
    }

    @Test
    fun `clearing the caller ID name goes back to the business name`() {
        company = company.copy(cnam_display_name = "ACE", caller_id_effective = "ACE")
        show()
        compose.onNodeWithText("Change").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText(CALLER_NAME)).performTextReplacement("")
        compose.onNodeWithText("Save").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) { sent("PATCH /v1/company").isNotEmpty() }
        assertEquals(listOf("""{"cnam_display_name":null}"""), sent("PATCH /v1/company"))
    }

    @Test
    fun `without business hours the after-hours card leads to setting them`() {
        company = company.copy(business_hours = emptyMap())
        show()
        compose.onNodeWithText("Ring only whoever's on call").assertDoesNotExist()
        compose.onNodeWithText("Set business hours").performScrollTo().performClick()
        assertEquals(1, hoursOpened)
    }

    @Test
    fun `an upload says what the recording is for`() = runBlocking {
        repo.recordGreeting("co_1", "After-hours greeting", 8200, byteArrayOf(1), GreetingUse.AFTER_HOURS)
        val body = sent("POST /v1/voicemail-greetings").single()
        assertTrue(body, body.contains("name=\"use_for\"") && body.contains("after_hours"))
    }

    @Test
    fun `a suggested name skips the ones already taken`() {
        val taken = listOf(VoicemailGreeting("g1", "Greeting", 1), VoicemailGreeting("g2", "Greeting 2", 1))
        assertEquals("Greeting", freeGreetingName("Greeting", emptyList()))
        assertEquals("Greeting 3", freeGreetingName("Greeting", taken))
    }
}
