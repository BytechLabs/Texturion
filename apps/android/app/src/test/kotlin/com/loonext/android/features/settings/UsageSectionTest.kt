package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.net.ApiClient
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.JsonPrimitive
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

/** What the rows on Usage say, who can open the cap, and what saving it sends. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1200dp-xhdpi")
class UsageSectionTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private val changes = CopyOnWriteArrayList<String>()
    private var usageJson = usage()

    private fun usage(status: String = "quiet", used: Int = 1240, extra: String = "") =
        """{"status":"$status","currency":"usd","period_start":"2026-12-14T12:00:00Z","period_end":"2027-01-14T12:00:00Z",
            "included_segments":2500,"cap_segments":7500,"allowance_overage_cents":12250,"used_segments":$used,
            "voice":{"used_minutes":310,"included_minutes":6000,"cap_minutes":18000},
            "delivery":{"delivered":1229,"failed":3,"by_country":[{"country":"CA","delivered":1229,"failed":3}]}$extra}"""

    private object SignedIn : SessionSource {
        override val session = MutableStateFlow<Session?>(
            Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "usr_1", "owner@example.com"),
        )

        override suspend fun current() = session.value
        override suspend fun save(session: Session) = Unit
        override suspend fun clear() = Unit
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.url.encodedPath == "/v1/usage" -> MockResponse(body = usageJson)
                request.method == "PATCH" -> {
                    changes += request.body?.utf8().orEmpty()
                    MockResponse(code = 403, body = """{"error":"not in this test"}""")
                }

                else -> MockResponse(code = 404, body = """{"error":"not in this test"}""")
            }
        }
        server.start()
        graph = AppGraph(ApplicationProvider.getApplicationContext())
    }

    @After
    fun tearDown() = server.close()

    private fun show(role: String = "owner") {
        val http = OkHttpClient()
        val api = ApiClient(
            http = http,
            baseUrl = server.url("/").toString().trimEnd('/'),
            sessionStore = SignedIn,
            supabaseAuth = SupabaseAuth(http, server.url("/gotrue").toString(), "pk"),
        )
        val scope = SettingsScope(
            graph = graph,
            repo = SettingsRepository(api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = {},
        )
        compose.setContent {
            MaterialTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    UsageSection(scope, previewCompany().copy(overage_cap_multiplier = JsonPrimitive(3)), onCompanyUpdated = {})
                }
            }
        }
        await("Texts delivered")
    }

    private fun count(text: String) = compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    private fun await(text: String) = compose.waitUntil(20_000) { count(text) > 0 }

    private fun press(text: String) =
        compose.onNode(hasText(text, substring = true) and hasClickAction()).performScrollTo().performClick()

    @Test
    fun `a calm period is three rows, with no meter and no multiplier`() {
        show()
        for (words in listOf("Within fair use", "Texts delivered", "3 didn't get through", "7,500 messages")) {
            assertEquals(words, 1, count(words))
        }
        for (words in listOf("2,500", "3×", "included", "Raise the cap")) assertEquals(words, 0, count(words))
    }

    @Test
    fun `the cap is saved from its sheet, and only once it moved`() {
        show()
        press("Spending cap")
        await("Save cap")
        compose.onNodeWithText("Save cap").assertIsNotEnabled()
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))
            .performSemanticsAction(SemanticsActions.SetProgress) { it(5f) }
        await("12,500 messages")
        // Said once: four more allowances at $122.50 each.
        assertEquals(1, count("12,500"))
        assertEquals(1, count("At most $490.00 extra a month."))
        compose.onNodeWithText("Save cap").assertIsEnabled().performClick()
        compose.waitUntil(20_000) { changes.isNotEmpty() }
        assertEquals("""{"overage_cap_multiplier":5.0}""", changes.single())
    }

    @Test
    fun `only the owner opens the cap and the numbers`() {
        show(role = "member")
        assertEquals(1, count("Only the owner can change this"))
        assertEquals(0, count("Export usage"))
        assertEquals(0, count("Show the numbers"))
        assertEquals(
            0,
            compose.onAllNodes(hasText("Spending cap") and hasClickAction()).fetchSemanticsNodes().size,
        )
    }

    @Test
    fun `at the cap it says what stopped, until when, and what to do`() {
        usageJson = usage(status = "capped", used = 7500)
        show()
        assertEquals(1, count("Sending is paused until January 14"))
        // The notice opens the same window, and 7,500 beside a pause reads as room left.
        assertEquals(0, count("7,500 messages"))
        press("Raise the cap")
        await("Save cap")
    }

    @Test
    fun `near the cap it counts what is left to use`() {
        usageJson = usage(status = "capped", used = 7000)
        show()
        assertEquals(1, count("You used 7,000 of the 7,500 messages"))
    }

    @Test
    fun `the numbers unfold for the owner`() {
        usageJson = usage(used = 2620, extra = ""","overage_segments":120,"projected_overage_cents":300""")
        show()
        assertEquals(0, count("Messages sent"))
        assertEquals(1, count("$3.00"))
        press("Show the numbers")
        await("2,620 of 2,500 included")
        assertEquals(2, count("$3.00"))
        for (words in listOf("stored", "Attachments")) assertEquals(words, 0, count(words))
    }

    @Test
    fun `past the plan it says so, even while the server is quiet`() {
        usageJson = usage(used = 2620, extra = ""","overage_segments":120,"projected_overage_cents":300""")
        show()
        assertEquals(1, count("Past what your plan includes"))
        assertEquals(1, count("$3.00 extra so far."))
        for (words in listOf("Within fair use", "2,620", "2,500")) assertEquals(words, 0, count(words))
    }

    @Test
    fun `on pace to go past it says what that would cost`() {
        usageJson = usage(
            status = "pacing",
            used = 2390,
            extra = ""","overage_projection":{"projected_overage_cents":4200}""",
        )
        show()
        assertEquals(1, count("On pace to go past your plan"))
        assertEquals(1, count("About $42.00 extra by the end of the period."))
        assertEquals(0, count("so far"))
    }
}
