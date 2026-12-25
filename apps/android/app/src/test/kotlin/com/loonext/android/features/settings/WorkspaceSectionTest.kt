package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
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

/** The Workspace page: what saves, when, and what stays hidden. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WorkspaceSectionTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private val patches = CopyOnWriteArrayList<String>()
    private var company by mutableStateOf(
        CompanyView(
            id = "c1",
            name = "Northside Plumbing",
            country = "CA",
            us_texting_enabled = false,
            requested_area_code = "416",
            timezone = "America/Toronto",
            subscription_status = SubscriptionStatus.ACTIVE,
            first_message_identification_suffix = " - Northside Plumbing",
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
        ),
    )

    private var registration = """{"brand":null,"campaign":null}"""
    private var openedNumbers = false

    private fun router() = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse =
            when ("${request.method} ${request.url.encodedPath}") {
                "PATCH /v1/company" -> {
                    val patch = request.body?.utf8().orEmpty()
                    patches += patch
                    MockResponse(body = JsonObject(companyJson() + Json.parseToJsonElement(patch).jsonObject).toString())
                }
                "GET /v1/registration" -> MockResponse(body = registration)
                "GET /v1/contact-fields" -> MockResponse(body = """{"data":[],"cap":10}""")
                else -> MockResponse(code = 404, body = "{}")
            }
    }

    private fun companyJson(): JsonObject =
        Json.encodeToJsonElement(CompanyView.serializer(), company).jsonObject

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

    private fun render() {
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
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    WorkspaceSection(
                        scope,
                        company,
                        onCompanyUpdated = { company = it },
                        onOpenNumbers = { openedNumbers = true },
                        onClosed = {},
                    )
                }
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

    private fun press(text: String) = compose.onNodeWithText(text).performScrollTo().performClick()

    private fun awaitPatch(expected: String) {
        awaitUntil("a save") { patches.isNotEmpty() }
        assertEquals(listOf(expected), patches.toList())
    }

    @Test
    fun `the name is saved with a button that appears once it changes`() {
        render()
        assertEquals(0, count(en("common.save")))

        compose.onNodeWithText("Northside Plumbing").performTextReplacement(" Northside Heating ")
        press(en("common.save"))

        awaitPatch("""{"name":"Northside Heating"}""")
        awaitUntil("the button to go") { count(en("common.save")) == 0 }
    }

    @Test
    fun `the language saves as soon as it is chosen`() {
        render()

        press(MessageLocale.label(MessageLocale.FR_CA))

        awaitPatch("""{"locale":"fr-CA"}""")
    }

    @Test
    fun `signing shows what it adds, in the server's words`() {
        render()
        val preview = AppStrings.translate(
            MessageLocale.EN,
            "settingsMore.signaturePreview",
            mapOf("suffix" to "- Northside Plumbing"),
        )
        assertEquals(0, count(preview))

        press(en("settingsMore.signFirstText"))

        awaitPatch("""{"first_message_identification":true}""")
        assertEquals(1, count(preview))
    }

    @Test
    fun `turning the night question off says what still waits`() {
        render()
        assertEquals(0, count(en("settingsMore.nightTextOff")))

        press(en("settingsMore.nightTextTitle"))

        awaitPatch("""{"quiet_hours_confirm_enabled":false}""")
        assertEquals(1, count(en("settingsMore.nightTextOff")))
    }

    @Test
    fun `business identification is hidden until something is on file`() {
        render()
        awaitUntil("the contact fields") { count(en("settings.contactFieldsAdd")) > 0 }
        assertEquals(0, count(en("settingsMore.businessIdCard")))
    }

    @Test
    fun `business identification opens Numbers to change it`() {
        registration = """{"brand":{"kind":"brand","status":"approved","sole_proprietor":false,"data":{"companyName":"Northside Plumbing Inc."}},"campaign":null}"""
        render()
        awaitUntil("the legal name") { count("Northside Plumbing Inc.") > 0 }

        press(en("settingsMore.manageRegistration"))

        assertEquals(true, openedNumbers)
    }
}
