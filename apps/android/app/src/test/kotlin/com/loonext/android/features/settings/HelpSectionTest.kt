package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.diag.RecentErrors
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val ROUTE = "POST /v1/support"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1600dp")
class HelpSectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val said = mutableListOf<String>()

    @Before
    fun answers() {
        RecentErrors.clear()
        server.answer(ROUTE, """{"reply_to":"dana@crew.test"}""")
    }

    private fun showHelp() = compose.setContent {
        LoonextTheme {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                HelpSection(
                    SettingsScope(
                        graph = server.graph,
                        repo = SettingsRepository(server.graph.api),
                        companyId = "co_1",
                        me = previewMe(),
                        role = "member",
                        showMessage = { said += it },
                    ),
                )
            }
        }
    }

    private fun waitUntilSaid(): String {
        compose.waitUntil(10_000) { compose.waitForIdle(); said.isNotEmpty() }
        return said.single()
    }

    @Test
    fun `a message goes out with what failed lately, and says where the reply goes`() {
        RecentErrors.record("POST /v1/messages/send 500")
        showHelp()
        compose.onNodeWithText("Send message").assertIsNotEnabled()
        compose.onNode(hasSetTextAction()).performTextInput(" Texts stopped arriving. ")
        compose.onNodeWithText("Send message").performClick()
        assertEquals("Message sent. We'll reply to dana@crew.test.", waitUntilSaid())
        val sent = server.sent.single { it.startsWith(ROUTE) }
        for (part in listOf(""""message":"Texts stopped arriving."""", """"platform":"android"""", "POST /v1/messages/send 500")) {
            assertTrue("$part is not in $sent", part in sent)
        }
    }

    @Test
    fun `the small print says how we answer and what is sent along`() {
        showHelp()
        compose.onNodeWithText(
            "We reply by email. To send a photo, reply to that email. " +
                "Your app version and any recent errors are sent with your message.",
        ).assertExists()
    }

    @Test
    fun `words that did not go out stay in the field`() {
        server.answers[ROUTE] = MockResponse(code = 500, body = """{"error":{"code":"internal","message":"Try again."}}""")
        showHelp()
        compose.onNode(hasSetTextAction()).performTextInput("Texts stopped arriving.")
        compose.onNodeWithText("Send message").performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText("Try again.").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNode(hasSetTextAction()).assertTextContains("Texts stopped arriving.")
    }

    @Test
    fun `an answer opens under its question`() {
        showHelp()
        val answer = compose.onNodeWithText("Approval usually takes 3 to 7 business days", substring = true)
        answer.assertDoesNotExist()
        compose.onNodeWithText("Why won't my text to a US number send?").performClick()
        answer.assertExists()
    }

    @Test
    fun `a report about a notice can be sent without a word, and closes`() {
        var isOpen by mutableStateOf(true)
        compose.setContent {
            LoonextTheme {
                if (isOpen) {
                    SupportMessageSheet(server.graph, "co_1", "Report this", "usage_cap", { said += it }) { isOpen = false }
                }
            }
        }
        compose.onNodeWithText("Send message").performClick()
        waitUntilSaid()
        compose.waitForIdle()
        assertEquals(false, isOpen)
        assertTrue(""""about":"usage_cap"""" in server.sent.single { it.startsWith(ROUTE) })
    }
}
