package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelectable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.AnnotatedString
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Settings > Numbers > a number > How this number answers. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h1200dp")
class NumberIdentitySheetTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val same = "Same as your workspace"

    private fun identity(vararg own: Pair<String, String>): String {
        val mine = own.toMap()
        return listOf(
            "label" to "\"Brightside Plumbing\"", "voicemail_greeting" to "null", "away_message" to "null",
            "mctb_enabled" to "true", "mctb_message" to "null", "voicemail_greeting_id" to "null",
            "after_hours_calls" to "\"ring_everyone\"", "ring_strategy" to "\"all\"", "ring_seconds" to "45",
        ).joinToString(",", "{", "}") { (key, workspace) ->
            """"$key":{"value":${mine[key] ?: workspace},"inherited":${key !in mine}}"""
        }
    }

    private fun show(vararg own: Pair<String, String>, recordings: String = "") {
        server.answer("GET /v1/numbers/n1/identity", identity(*own))
        server.answer("GET /v1/voicemail-greetings", """{"data":[$recordings]}""")
        val company = CompanyView(
            id = "co_1", name = "Brightside Plumbing", country = "CA", us_texting_enabled = false,
            requested_area_code = "415", timezone = "America/Los_Angeles",
            subscription_status = SubscriptionStatus.ACTIVE, plan = "pro", billing_currency = "usd",
            created_at = "2026-01-01T00:00:00Z", updated_at = "2026-01-01T00:00:00Z",
            numbers = emptyList(), mctb_enabled = true,
        )
        val scope = SettingsScope(
            graph = server.graph, repo = SettingsRepository(server.graph.api), companyId = "co_1",
            me = previewMe(), role = "owner", showMessage = {},
        )
        val number = PhoneNumberSummary(id = "n1", status = "active", country = "CA", number_e164 = "+14155560150", created_at = "2026-01-01T00:00:00Z")
        compose.setContent {
            LoonextTheme { NumberIdentitySheet(scope, company, number, onDismiss = {}, onChanged = {}) }
        }
        waitFor("Name for this number")
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun press(text: String) {
        compose.onNodeWithText(text).performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun waitForSent(body: String) {
        compose.waitUntil(30_000) {
            compose.waitForIdle()
            server.sent.isNotEmpty()
        }
        assertEquals(listOf("PATCH /v1/numbers/n1/identity $body"), server.sent.toList())
    }

    @Test
    fun `each setting is one shut row that says it follows the workspace`() {
        show()
        compose.onNodeWithText("(415) 556-0150").assertExists()
        compose.onAllNodesWithText(same).assertCountEquals(7)
        compose.onAllNodes(isSelectable()).assertCountEquals(0)
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)
        compose.onNodeWithText("Save").assertDoesNotExist()
    }

    @Test
    fun `a row says what the number has of its own`() {
        show("ring_strategy" to "\"in_turn\"", "away_message" to "\"Back at 8. {business_name}\"", "mctb_enabled" to "false")
        compose.onNodeWithText("One at a time").assertExists()
        compose.onNodeWithText("Back at 8. Brightside Plumbing").assertExists()
        compose.onNodeWithText("Off").assertExists()
        compose.onAllNodesWithText(same).assertCountEquals(4)
        // The text isn't sent, so it isn't offered.
        press("Text back a missed caller")
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)
    }

    @Test
    fun `one setting is open at a time, and a choice is saved as it is made`() {
        show()
        press("How the phones ring")
        compose.onNodeWithText("$same (All at once)").assertIsSelected()
        press("How long they ring")
        compose.onNodeWithText("$same (All at once)").assertDoesNotExist()
        compose.onNodeWithText("$same (45 seconds)").assertIsSelected()
        server.answer("PATCH /v1/numbers/n1/identity", identity("ring_seconds" to "20"))
        press("20 seconds")
        waitForSent("""{"ring_seconds":20}""")
    }

    @Test
    fun `a number's own words can go back to the workspace's`() {
        show("voicemail_greeting" to "\"Sales line.\"")
        press("Voicemail greeting")
        server.answer("PATCH /v1/numbers/n1/identity", identity())
        press("Use the workspace's")
        waitForSent("""{"voicemail_greeting":null}""")
        waitFor(same)
        // The open row doesn't say it as well.
        compose.onAllNodesWithText(same).assertCountEquals(6)
    }

    @Test
    fun `unsaved words stay while another setting is opened, and are saved alone`() {
        show()
        press("Name for this number")
        // Set without the keyboard: a cursor blinking in a sheet never lets the test settle.
        compose.onNode(hasSetTextAction()).performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString("Brightside Sales")) }
        press("How the phones ring")
        compose.onNodeWithText("Brightside Sales").assertExists()
        server.answer("PATCH /v1/numbers/n1/identity", identity("label" to "\"Brightside Sales\""))
        press("Save")
        waitForSent("""{"label":"Brightside Sales"}""")
        compose.waitUntil(30_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText("Save").fetchSemanticsNodes().isEmpty()
        }
        compose.onNodeWithText("Brightside Sales").assertExists()
    }

    @Test
    fun `a recording that plays hides the words it replaces`() {
        show("voicemail_greeting_id" to "\"g1\"", recordings = """{"id":"g1","name":"Dana, winter","duration_ms":9000,"created_at":"2026-01-01T00:00:00Z"}""")
        waitFor("Dana, winter")
        press("Voicemail greeting")
        compose.onNodeWithText("Dana, winter").assertIsSelected()
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)
        press("This number's own words, read aloud")
        compose.onNode(hasSetTextAction()).performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString("Sales line.")) }
        server.answer("PATCH /v1/numbers/n1/identity", identity("voicemail_greeting" to "\"Sales line.\""))
        press("Save")
        waitForSent("""{"voicemail_greeting":"Sales line.","voicemail_greeting_id":null}""")
    }

    @Test
    fun `the workspace's greeting is one of the choices`() {
        show("voicemail_greeting" to "\"Sales line.\"", recordings = """{"id":"g1","name":"Dana, winter","duration_ms":9000,"created_at":"2026-01-01T00:00:00Z"}""")
        press("Voicemail greeting")
        waitFor("Dana, winter")
        compose.onNodeWithText("This number's own words, read aloud").assertIsSelected()
        compose.onNodeWithText("Use the workspace's").assertDoesNotExist()
        server.answer("PATCH /v1/numbers/n1/identity", identity())
        compose.onNode(isSelectable() and hasText(same)).performScrollTo().performClick()
        waitForSent("""{"voicemail_greeting":null,"voicemail_greeting_id":null}""")
    }
}
