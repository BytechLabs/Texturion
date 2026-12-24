package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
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

    private fun show(blocked: String) {
        server.answer("GET /v1/blocked-senders", """{"data":[$blocked]}""")
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "member",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column { BlockedNumbersSection(scope) } }
        }
    }

    private fun waitForButton(name: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(name) and hasClickAction() and isEnabled()).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `says who is blocked and who blocked them`() {
        show(DANA)
        waitForButton("Unblock")
        for (text in listOf("Dana Whitfield", "(416) 555-0182", "Blocked by Sam Okafor, December 2, 2026")) {
            compose.onNodeWithText(text).assertIsDisplayed()
        }
    }

    @Test
    fun `an unblocked number can be blocked again from the same place`() {
        server.answer("POST /v1/blocked-senders", """{"id":"b2","phone_e164":"+14165550182"}""")
        show(DANA)
        waitForButton("Unblock")
        compose.onNodeWithContentDescription("Unblock (416) 555-0182").performClick()
        waitForButton("Block")
        compose.onNodeWithContentDescription("Block (416) 555-0182").performClick()
        waitForButton("Unblock")
        compose.onNodeWithContentDescription("Unblock (416) 555-0182").performClick()
        waitForButton("Block")
        assertEquals(
            listOf(
                "DELETE /v1/blocked-senders/b1",
                """POST /v1/blocked-senders {"phone_e164":"+14165550182"}""",
                "DELETE /v1/blocked-senders/b2",
            ),
            server.sent.toList(),
        )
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
            "created_at":"2026-12-02T15:00:00Z","contact_name":"Dana Whitfield"}"""
    }
}
