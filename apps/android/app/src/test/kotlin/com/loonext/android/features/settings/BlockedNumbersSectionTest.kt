package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class BlockedNumbersSectionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val said = mutableListOf<String>()

    private fun show(blocked: String) {
        server.answer("GET /v1/blocked-senders", """{"data":[$blocked]}""")
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "member",
            showMessage = { said += it },
        )
        compose.setContent {
            LoonextTheme { Column { BlockedNumbersSection(scope) } }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun press(text: String) {
        waitFor(text)
        compose.onNode(hasText(text) and hasClickAction()).performClick()
    }

    @Test
    fun `a number opens who blocked it, when and why`() {
        show(DANA)
        waitFor("Dana Whitfield")
        compose.onNodeWithText("(416) 555-0182").assertIsDisplayed()
        compose.onAllNodesWithText("Unblock").assertCountEquals(0)
        press("Dana Whitfield")
        waitFor("Blocked by Sam Okafor, December 2, 2026\nReason: Keeps calling at night")
    }

    @Test
    fun `unblocking takes the number off the list and says so`() {
        show(DANA)
        press("Dana Whitfield")
        press("Unblock")
        waitFor("No blocked numbers")
        assertEquals(listOf("DELETE /v1/blocked-senders/b1"), server.sent.toList())
        assertEquals(listOf("Number unblocked"), said)
    }

    @Test
    fun `one that could not be unblocked stays, and says why where it was pressed`() {
        server.answers["DELETE /v1/blocked-senders/b1"] =
            MockResponse(code = 500, body = """{"error":{"code":"internal","message":"Try again."}}""")
        show(DANA)
        press("Dana Whitfield")
        press("Unblock")
        waitFor("Try again.")
        compose.onAllNodesWithText("Dana Whitfield").assertCountEquals(2)
    }

    @Test
    fun `with nothing blocked it says where to block a number`() {
        show("")
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText("No blocked numbers").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Block one from its conversation or contact page.", substring = true).assertIsDisplayed()
    }

    private companion object {
        const val DANA = """{"id":"b1","phone_e164":"+14165550182","blocked_by":"usr_2",
            "created_at":"2026-12-02T15:00:00Z","contact_name":"Dana Whitfield",
            "reason":"Keeps calling at night"}"""
    }
}
