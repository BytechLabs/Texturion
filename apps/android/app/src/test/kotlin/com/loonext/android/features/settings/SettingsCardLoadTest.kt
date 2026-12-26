package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.oncall.OnCall
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A settings card that could not load must not look like one with nothing set
 * up: saving contact fields replaces the whole list, so an owner adding one to
 * a list that failed to load would erase the rest.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SettingsCardLoadTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private val savedBodies = CopyOnWriteArrayList<String>()

    @Volatile
    private var failing = false

    private fun router() = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
            if (failing) return MockResponse(code = 500, body = "{}")
            return when ("${request.method} ${request.url.encodedPath}") {
                "GET /v1/contact-fields" -> MockResponse(
                    body = """{"data":[{"key":"gate_code","label":"Gate code","kind":"text"}],"cap":10}""",
                )
                "GET /v1/appointment-reminders" -> MockResponse(
                    body = """{"rules":[{"id":"r-1","offset_minutes":1440,"body":"See you tomorrow","enabled":true}],"suggested":[{"offset_minutes":1440,"body":"See you tomorrow","enabled":true}],"cap":2}""",
                )
                "PUT /v1/appointment-reminders" -> {
                    savedBodies += request.body?.utf8().orEmpty()
                    MockResponse(body = """{"rules":[],"replanned_jobs":0}""")
                }
                "GET /v1/on-call", "GET /v1/members" -> MockResponse(body = """{"data":[]}""")
                else -> MockResponse(code = 404, body = "{}")
            }
        }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = router()
        server.start()
        graph = AppGraph(ApplicationProvider.getApplicationContext())
    }

    @After
    fun tearDown() {
        server.close()
    }

    private class FakeSessions : SessionSource {
        private val flow = MutableStateFlow<Session?>(
            Session(
                accessToken = "token-1",
                refreshToken = "refresh-1",
                expiresAt = System.currentTimeMillis() / 1000 + 3600,
                userId = "user-1",
                email = "owner@example.com",
            ),
        )

        override val session = flow
        override suspend fun current(): Session? = flow.value
        override suspend fun save(session: Session) {
            flow.value = session
        }

        override suspend fun clear() {
            flow.value = null
        }
    }

    private fun render(card: @Composable (SettingsScope) -> Unit) {
        val scope = SettingsScope(
            graph = graph,
            repo = SettingsRepository(
                ApiClient(
                    http = OkHttpClient(),
                    baseUrl = server.url("/").toString().trimEnd('/'),
                    sessionStore = FakeSessions(),
                    supabaseAuth = SupabaseAuth(
                        client = OkHttpClient(),
                        supabaseUrl = server.url("/gotrue").toString(),
                        publishableKey = "pk",
                    ),
                ),
            ),
            companyId = "c1",
            me = Me(user_id = "user-1", display_name = "Dana", memberships = emptyList()),
            role = MemberRole.OWNER,
            showMessage = {},
        )
        compose.setContent {
            MaterialTheme {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { card(scope) }
            }
        }
    }

    private fun en(key: String) = AppStrings.translate(MessageLocale.EN, key)

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    /** Wall-clock wait: the network here is real, and off the compose clock. */
    private fun awaitUntil(what: String, check: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < deadline) {
            compose.waitForIdle()
            if (check()) return
            Thread.sleep(10)
        }
        throw AssertionError("timed out waiting for $what")
    }

    private fun awaitText(text: String) = awaitUntil("\"$text\"") { count(text) > 0 }

    private fun press(text: String) = compose.onNodeWithText(text).performScrollTo().performClick()

    @Test
    fun `contact fields that failed to load cannot be added to until they load`() {
        failing = true
        render { ContactFieldsCard(it) }
        awaitText(en("common.retry"))
        assertEquals(0, count(en("settings.contactFieldsAdd")))

        failing = false
        press(en("common.retry"))
        awaitText("Gate code")
        assertEquals(1, count(en("settings.contactFieldsAdd")))
    }

    @Test
    fun `reminders that failed to load do not say they are off`() {
        failing = true
        render { ReminderRulesCard(it, "Ace Plumbing") }
        awaitText(en("common.retry"))
        assertEquals(0, count(en("settingsMore.remindersOffBody")))

        failing = false
        press(en("common.retry"))
        awaitText("See you tomorrow")
    }

    @Test
    fun `an on-call list that failed to load does not say nobody is on call`() {
        failing = true
        render { OnCallCard(it) }
        awaitText(en("common.retry"))
        assertEquals(0, count(en(OnCall.NOBODY_KEY)))

        failing = false
        press(en("common.retry"))
        awaitText(en(OnCall.NOBODY_KEY))
    }

    @Test
    fun `removing the last reminder can be saved`() {
        render { ReminderRulesCard(it, "Ace Plumbing") }
        awaitText("See you tomorrow")

        compose.onNodeWithContentDescription("Remove reminder: the day before").performScrollTo().performClick()
        awaitText(en("settingsMore.remindersRemovedUnsaved"))
        press(en("settingsMore.remindersSave"))

        awaitUntil("the save") { savedBodies.isNotEmpty() }
        assertEquals(listOf("""{"rules":[]}"""), savedBodies.toList())
        awaitText(en("settingsMore.remindersOffBody"))
        assertEquals(0, count(en("settingsMore.remindersSave")))
    }

    @Test
    fun `discarding brings back a removed reminder`() {
        render { ReminderRulesCard(it, "Ace Plumbing") }
        awaitText("See you tomorrow")

        compose.onNodeWithContentDescription("Remove reminder: the day before").performScrollTo().performClick()
        press(en("settingsMore.discard"))
        awaitText("See you tomorrow")
        assertEquals(0, savedBodies.size)
    }
}
