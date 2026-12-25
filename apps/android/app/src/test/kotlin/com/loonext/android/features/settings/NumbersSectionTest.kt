package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Settings > Numbers as an owner sees it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class NumbersSectionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var openedPlans = false

    @Before
    fun emptyAnswers() {
        listOf("port-requests", "text-enablements", "lead-sources").forEach { server.answer("GET /v1/$it", page()) }
        server.answer("GET /v1/registration", """{"brand":null,"campaign":null}""")
    }

    private fun page(vararg rows: String) = """{"data":[${rows.joinToString()}],"next_cursor":null}"""

    private fun number(e164: String, source: String = "provisioned", hasOwnSettings: Boolean = false) =
        """{"id":"n$e164","status":"active","country":"CA","number_e164":"$e164","source":"$source",
            "has_own_settings":$hasOwnSettings,"created_at":"2026-01-01T00:00:00Z"}"""

    private fun show(plan: String, vararg numbers: String, role: String = "owner") {
        server.answer("GET /v1/numbers", page(*numbers))
        val company = CompanyView(
            id = "co_1",
            name = "Northside Plumbing",
            country = "CA",
            us_texting_enabled = false,
            requested_area_code = "416",
            timezone = "America/Toronto",
            subscription_status = SubscriptionStatus.ACTIVE,
            plan = plan,
            billing_currency = "usd",
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
        )
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    NumbersSection(scope, company, onRefreshCompany = {}, onOpenPlans = { openedPlans = true })
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `one number shows no settings that repeat the workspace's`() {
        show("starter", number("+14165550142"))
        waitFor("Who can use this number")
        compose.onNodeWithText("How this number answers").assertDoesNotExist()
        compose.onNodeWithText("When this number is open").assertDoesNotExist()
    }

    @Test
    fun `one number keeps the settings it already has`() {
        show("starter", number("+14165550142", hasOwnSettings = true))
        waitFor("How this number answers")
    }

    @Test
    fun `a landline is taken off texting, not released`() {
        show("pro", number("+14165550142"), number("+14165550143", source = "hosted"))
        waitFor("Remove texting")
        compose.onAllNodesWithText("Release").assertCountEquals(1)
    }

    @Test
    fun `with a number free all three ways are offered`() {
        show("pro", number("+14165550142"))
        waitFor("Get a new number")
        compose.onNodeWithText("Bring your existing number").assertExists()
        compose.onNodeWithText("Add texting to a landline").assertExists()
        compose.onNodeWithText("See plans").assertDoesNotExist()
    }

    @Test
    fun `with none free the two that would be refused are not`() {
        show("starter", number("+14165550142"))
        waitFor("Get a new number")
        compose.onNodeWithText("Bring your existing number").assertDoesNotExist()
        compose.onNodeWithText("Add texting to a landline").assertDoesNotExist()
        compose.onNodeWithText("See plans").performScrollTo().performClick()
        assertTrue(openedPlans)
    }

    @Test
    fun `a finished transfer leaves only its number`() {
        server.answer(
            "GET /v1/port-requests",
            page(
                """{"id":"p1","phone_e164":"+14165550142","country":"CA","status":"ported",
                    "messaging_port_status":"ported"}""",
            ),
        )
        show("pro", number("+14165550142", source = "ported"))
        waitFor("Who can use this number")
        compose.onNodeWithText("(416) 555-0142").assertExists()
        compose.onNodeWithText("Transferring to Loonext").assertDoesNotExist()
    }

    @Test
    fun `a transfer still under way has a card of its own`() {
        server.answer(
            "GET /v1/port-requests",
            page("""{"id":"p1","phone_e164":"+14165550143","country":"CA","status":"in-process"}"""),
        )
        show("pro", number("+14165550142"))
        waitFor("Transferring to Loonext")
        compose.onNodeWithText("(416) 555-0143").assertExists()
    }

    @Test
    fun `a member is not offered another number`() {
        show("pro", number("+14165550142"), role = "member")
        waitFor("(416) 555-0142")
        compose.onNodeWithText("Get a new number").assertDoesNotExist()
        compose.onNodeWithText("Release").assertDoesNotExist()
    }
}
