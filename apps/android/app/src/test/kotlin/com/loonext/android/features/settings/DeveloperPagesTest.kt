package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.util.concurrent.CopyOnWriteArrayList
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Connections and API keys. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp")
class DeveloperPagesTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val said = CopyOnWriteArrayList<String>()

    private fun show(page: @Composable (SettingsScope) -> Unit) {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = { said += it },
        )
        compose.setContent {
            LoonextTheme { Column(Modifier.verticalScroll(rememberScrollState())) { page(scope) } }
        }
    }

    private fun showConnections(vararg endpoints: String) {
        server.answer("GET /v1/webhooks", """{"cap":10,"endpoints":[${endpoints.joinToString()}]}""")
        show { WebhooksSection(it) }
    }

    private fun waitForText(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitForMessage(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        text in said
    }

    private fun press(name: String) {
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodes(hasText(name) and hasClickAction() and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNode(hasText(name) and hasClickAction()).performScrollTo().performClick()
    }

    private fun chooseFromMenu(connection: String, action: String) {
        waitForText(connection)
        compose.onNodeWithContentDescription("More actions for $connection").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithText(action).performClick()
    }

    @Test
    fun `a new address turns a stopped connection back on`() {
        server.answer("PATCH /v1/webhooks/w2", """{"endpoint":${connection(id = "w2", active = true)}}""")
        showConnections(connection(id = "w2", active = false, stopped = true))
        waitForText("Stopped")
        press("Edit")
        compose.onNodeWithText("https://old.example.com/in").performTextReplacement("https://new.example.com/in")
        press("Save")
        waitForMessage("Saved. We're sending again.")
        assertEquals(
            listOf("""PATCH /v1/webhooks/w2 {"url":"https://new.example.com/in","description":"Scheduling tool"}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `an address a rule refuses says which one, and offers only a new address`() {
        val refused = connection(id = "w3", active = false, stopped = true)
            .replace("webhooks.disabled.tooManyFailures", "webhooks.urlError.otherPort")
        showConnections(refused)
        waitForText("The address can't include a port number, like :8443. Use the standard https address.")
        compose.onNodeWithText("Edit").assertIsDisplayed()
        for (action in listOf("Turn back on", "Send a test")) compose.onNodeWithText(action).assertDoesNotExist()
    }

    @Test
    fun `a new connection can send only what was picked`() {
        server.answer(
            "POST /v1/webhooks",
            """{"endpoint":${connection(id = "w9", active = true)},"secret_once":"whsec_1"}""",
        )
        showConnections()
        press("Add a connection")
        compose.onNode(hasText("Where should we send it?")).performTextReplacement("hooks.example.com")
        press("Send everything that happens")
        compose.onNodeWithText("Save").performScrollTo().assertIsNotEnabled()
        press("A task is added")
        press("Save")
        waitForText("whsec_1")
        assertEquals(
            listOf("""POST /v1/webhooks {"url":"hooks.example.com","events":["task.created"],"description":""}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `recent deliveries say what was sent and what the app answered`() {
        server.answer(
            "GET /v1/webhooks/w1/deliveries",
            """{"deliveries":[
                {"id":"d1","event_type":"task.created","status":"pending","attempts":2,"response_status":500,
                 "created_at":"2026-12-02T15:00:00Z"},
                {"id":"d2","event_type":"something.new","status":"succeeded","attempts":1,"response_status":200,
                 "created_at":"2026-12-02T14:00:00Z"}]}""",
        )
        showConnections(connection(id = "w1", active = true))
        chooseFromMenu("Scheduling tool", "Recent deliveries")
        waitForText("A task is added")
        for (text in listOf("Waiting to retry. Your app answered 500.", "something.new", "Delivered")) {
            compose.onNodeWithText(text).performScrollTo().assertIsDisplayed()
        }
    }

    @Test
    fun `deliveries that can't load offer another try instead of saying nothing was sent`() {
        server.answers["GET /v1/webhooks/w1/deliveries"] = MockResponse(code = 400, body = "{}")
        showConnections(connection(id = "w1", active = true))
        chooseFromMenu("Scheduling tool", "Recent deliveries")
        waitForText("Try again")
        server.answer("GET /v1/webhooks/w1/deliveries", """{"deliveries":[]}""")
        press("Try again")
        waitForText("Nothing has been sent to this address yet.")
    }

    @Test
    fun `a paused connection offers to turn back on, not to pause`() {
        showConnections(connection(id = "w1", active = false))
        waitForText("Turn back on")
        compose.onNodeWithContentDescription("More actions for Scheduling tool").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Remove").assertIsDisplayed()
        compose.onNodeWithText("Pause").assertDoesNotExist()
    }

    @Test
    fun `a key can be allowed to set up its own connections`() {
        server.answer("GET /v1/api-keys", """{"cap":10,"live":0,"keys":[]}""")
        server.answer(
            "POST /v1/api-keys",
            """{"key":{"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0"},"token_once":"shown once"}""",
        )
        show { ApiKeysSection(it) }
        press("Create a key")
        compose.onNode(hasText("What is this key for?")).performTextReplacement("Zapier")
        press("Set up its own connections")
        press("Create key")
        waitForText("shown once")
        assertEquals(
            listOf(
                """POST /v1/api-keys {"name":"Zapier","scopes":["conversations:read","messages:read",""" +
                    """"contacts:read","tasks:read","webhooks:manage"]}""",
            ),
            server.sent.toList(),
        )
    }

    @Test
    fun `switched off keys are listed apart, with nothing to press`() {
        server.answer(
            "GET /v1/api-keys",
            """{"cap":10,"live":1,"keys":[
                {"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0","scopes":["tasks:read"]},
                {"id":"k2","name":"Old website","token_prefix":"lnx_77ab01ff","scopes":["tasks:read"],
                 "revoked_at":"2026-11-25T15:00:00Z"}]}""",
        )
        show { ApiKeysSection(it) }
        waitForText("Old website")
        compose.onNodeWithText("Switched off").assertIsDisplayed()
        assertEquals(1, compose.onAllNodes(hasText("Switch off") and hasClickAction()).fetchSemanticsNodes().size)
        assertEquals(1, compose.onAllNodes(hasContentDescription("2026", substring = true)).fetchSemanticsNodes().size)
    }

    private companion object {
        val EVERYTHING = listOf(
            "message.received", "message.sent", "message.failed", "call.completed", "voicemail.received",
            "task.created", "task.completed", "contact.created", "contact.deleted", "message.deleted",
            "conversation.deleted", "call.deleted", "payment.paid", "payment.refunded", "quote.accepted",
        ).joinToString(",") { "\"$it\"" }

        fun connection(id: String, active: Boolean, stopped: Boolean = false): String {
            val reason = if (stopped) "\"webhooks.disabled.tooManyFailures\"" else "null"
            return """{"id":"$id","url":"https://old.example.com/in","description":"Scheduling tool",
                "events":[$EVERYTHING],"active":$active,"consecutive_failures":0,"disabled_reason":$reason}"""
        }
    }
}
