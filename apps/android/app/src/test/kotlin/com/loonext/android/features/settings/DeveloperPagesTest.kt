package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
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
import org.robolectric.shadows.ShadowDialog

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

    private fun show(locale: String = MessageLocale.EN, page: @Composable (SettingsScope) -> Unit) {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = { said += it },
        )
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                LoonextTheme { Column(Modifier.verticalScroll(rememberScrollState())) { page(scope) } }
            }
        }
    }

    private fun showConnections(vararg endpoints: String, locale: String = MessageLocale.EN) {
        server.answer("GET /v1/webhooks", """{"cap":10,"endpoints":[${endpoints.joinToString()}]}""")
        show(locale) { WebhooksSection(it) }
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

    /** A dialog's buttons stay put under what scrolls. */
    private fun confirm(name: String) {
        compose.onNode(hasText(name) and hasClickAction()).performClick()
        compose.waitForIdle()
    }

    private fun count(text: String) = compose.onAllNodes(hasText(text)).fetchSemanticsNodes().size

    private fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y

    private fun refuse(route: String, key: String) {
        server.answers[route] = MockResponse(code = 422, body = """{"error":{"code":"validation_failed","message":"$key"}}""")
    }

    @Test
    fun `what needs somebody comes first, and says so with a sign`() {
        showConnections(
            connection("w1", name = "Calendar"),
            connection("w2", name = "Newsletter", active = false),
            connection("w3", name = "Accounting", failures = 3),
            connection("w4", name = "Office tool", active = false, reason = TOO_MANY),
            connection("w5", name = null),
        )
        waitForText("Calendar")
        val order = listOf("Office tool", "Accounting", "Calendar", "Newsletter", "https://old.example.com/in")
        assertEquals(order, order.sortedBy(::top))
        for ((name, state) in listOf("Office tool" to "Stopped", "Accounting" to "Retrying", "Newsletter" to "Paused")) {
            compose.onNode(hasText(name) and hasText(state) and hasClickAction()).assertIsDisplayed()
        }
        // The address is there only for the one with no name.
        assertEquals(1, count("https://old.example.com/in"))
        assertEquals(2, count("Not used yet"))
    }

    @Test
    fun `a row has no buttons on it`() {
        showConnections(connection("w1", active = false, reason = TOO_MANY))
        waitForText("Scheduling tool")
        for (action in listOf("Edit", "Send a test", "Turn back on", "Remove")) assertEquals(action, 0, count(action))
        // The row itself, adding another, and the guide.
        assertEquals(3, compose.onAllNodes(hasClickAction()).fetchSemanticsNodes().size)
    }

    @Test
    fun `a new address turns a stopped connection back on`() {
        server.answer("PATCH /v1/webhooks/w2", """{"endpoint":${connection("w2")}}""")
        showConnections(connection("w2", active = false, reason = TOO_MANY))
        press("Scheduling tool")
        waitForText("Your app refused too many deliveries, so we stopped. What happened since then wasn't sent.")
        press("Edit")
        compose.onNodeWithText("https://old.example.com/in").performTextReplacement("https://new.example.com/in")
        press("Save")
        waitForMessage("Saved. We're sending again.")
        assertEquals(
            listOf("""PATCH /v1/webhooks/w2 {"url":"https://new.example.com/in","description":"Scheduling tool"}"""),
            server.sent.toList(),
        )
        assertEquals(0, count("Stopped"))
    }

    @Test
    fun `an address a rule refuses says which one, and offers only a new address`() {
        showConnections(connection("w3", active = false, reason = "webhooks.urlError.otherPort"))
        press("Scheduling tool")
        waitForText(OTHER_PORT)
        for (action in listOf("Turn back on", "Send a test", "Edit")) assertEquals(action, 0, count(action))
        press("Change the address")
        waitForText("Edit connection")
        compose.onNodeWithText("https://old.example.com/in").assertIsDisplayed()
        waitForText(OTHER_PORT)
    }

    @Test
    fun `an address the server refuses is said at its field, in French too`() {
        refuse("POST /v1/webhooks", "webhooks.urlError.otherPort")
        showConnections(locale = MessageLocale.FR_CA)
        press("Ajouter une connexion")
        val sentence = AppStrings.frCA.getValue("webhooks.urlError.otherPort")
        val address = hasText("Où devons-nous l'envoyer ?") and hasSetTextAction()
        compose.onNode(address).performTextReplacement("https://hooks.example.com:8443/in")
        compose.onNode(hasText("Nom (facultatif)") and hasSetTextAction()).performClick()
        press("Enregistrer")
        waitForText(sentence)
        compose.onNode(address).assert(hasText(sentence)).assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Error))
        compose.onNode(address).assertIsFocused()
        assertEquals(emptyList<String>(), said.toList())
        compose.onNode(address).performTextReplacement("https://hooks.example.com/in")
        compose.waitForIdle()
        assertEquals(0, count(sentence))
    }

    @Test
    fun `what is sent is folded, and a new connection can send only what was picked`() {
        server.answer("POST /v1/webhooks", """{"endpoint":${connection("w9")},"secret_once":"whsec_1"}""")
        showConnections()
        press("Add a connection")
        compose.onNode(hasText("Where should we send it?")).performTextReplacement("hooks.example.com")
        val events = hasText("What should we send?") and hasClickAction()
        compose.onNode(events).assert(hasText("Everything"))
        assertEquals(0, count("Send everything that happens"))
        press("What should we send?")
        press("Send everything that happens")
        compose.onNodeWithText("Save").performScrollTo().assertIsNotEnabled()
        press("A task is added")
        compose.onNode(events).performScrollTo().assert(hasText("1 of 15")).performClick()
        compose.waitForIdle()
        assertEquals(0, count("A task is added"))
        press("Save")
        waitForText("whsec_1")
        assertEquals(
            listOf("""POST /v1/webhooks {"url":"hooks.example.com","events":["task.created"],"description":""}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `recent deliveries say what was sent, and what went wrong with one that didn't arrive`() {
        server.answer(
            "GET /v1/webhooks/w1/deliveries",
            """{"deliveries":[
                {"id":"d1","event_type":"task.created","status":"pending","attempts":2,"response_status":500,
                 "created_at":"2026-12-02T15:00:00Z"},
                {"id":"d4","event_type":"call.completed","status":"pending","attempts":0,
                 "created_at":"2026-12-02T14:50:00Z"},
                {"id":"d3","event_type":"message.sent","status":"failed","attempts":8,"response_status":404,
                 "created_at":"2026-12-02T14:30:00Z"},
                {"id":"d2","event_type":"something.new","status":"succeeded","attempts":1,"response_status":200,
                 "created_at":"2026-12-02T14:00:00Z"}]}""",
        )
        showConnections(connection("w1"))
        press("Scheduling tool")
        press("For your developer")
        press("Recent deliveries")
        waitForText("A task is added")
        compose.onNode(hasText("A task is added") and hasText("Retrying") and hasText("Your app refused it (error 500)."))
            .assertIsDisplayed()
        compose.onNode(hasText("A call ends") and hasText("Sending")).assertIsDisplayed()
        compose.onNode(hasText("You text a customer") and hasText("Gave up") and hasText("Your app refused it (error 404)."))
            .assertIsDisplayed()
        compose.onNode(hasText("something.new") and hasContentDescription("2026", substring = true)).assertIsDisplayed()
        assertEquals(0, count("error 200"))
        press("Back")
        // Folded open, as it was left.
        waitForText("Create a new signing key")
    }

    @Test
    fun `Cancel and the phone's back button leave the form for the connection it came from`() {
        showConnections(connection("w1"))
        press("Scheduling tool")
        press("Edit")
        waitForText("Edit connection")
        press("Cancel")
        press("Edit")
        waitForText("Edit connection")
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        waitForText("For your developer")
        assertEquals(0, count("Edit connection"))
    }

    @Test
    fun `deliveries that can't load offer another try instead of saying nothing was sent`() {
        server.answers["GET /v1/webhooks/w1/deliveries"] = MockResponse(code = 400, body = "{}")
        showConnections(connection("w1"))
        press("Scheduling tool")
        press("For your developer")
        press("Recent deliveries")
        waitForText("Try again")
        server.answer("GET /v1/webhooks/w1/deliveries", """{"deliveries":[]}""")
        press("Try again")
        waitForText("Nothing has been sent to this address yet.")
    }

    @Test
    fun `pausing and turning back on show in the open sheet, with no message`() {
        server.answer("PATCH /v1/webhooks/w1", """{"endpoint":${connection("w1", active = false)}}""")
        showConnections(connection("w1"))
        press("Scheduling tool")
        waitForText("Not used yet")
        assertEquals(0, count("Turn back on"))
        press("Pause")
        waitForText("Turn back on")
        assertEquals(0, count("Pause"))
        // On the row and in the sheet.
        assertEquals(2, count("Paused"))
        server.answer("PATCH /v1/webhooks/w1", """{"endpoint":${connection("w1")}}""")
        press("Turn back on")
        waitForText("Pause")
        assertEquals(0, count("Turn back on"))
        assertEquals(
            listOf("""PATCH /v1/webhooks/w1 {"active":false}""", """PATCH /v1/webhooks/w1 {"active":true}"""),
            server.sent.toList(),
        )
        assertEquals(emptyList<String>(), said.toList())
    }

    @Test
    fun `a test says how it went on its own row`() {
        server.answer("POST /v1/webhooks/w1/test", """{"ok":false,"status":404}""")
        showConnections(connection("w1"))
        press("Scheduling tool")
        press("For your developer")
        press("Send a test")
        waitForText("Your app is reachable, but it refused this (error 404).")
        compose.onNode(hasText("Send a test") and hasText("error 404", substring = true)).assertIsDisplayed()
        assertEquals(emptyList<String>(), said.toList())
    }

    @Test
    fun `removing one takes the sheet's place and asks first`() {
        server.answer("DELETE /v1/webhooks/w1", "{}")
        showConnections(connection("w1"), connection("w2", name = "Accounting"))
        press("Scheduling tool")
        press("Remove")
        waitForText("Remove “Scheduling tool”?")
        assertEquals(0, count("For your developer"))
        assertEquals(emptyList<String>(), server.sent.toList())
        confirm("Remove it")
        compose.waitUntil(10_000) { compose.waitForIdle(); count("Scheduling tool") == 0 }
        assertEquals(1, count("Accounting"))
        assertEquals(1, server.sent.size)
    }

    @Test
    fun `a new signing key is asked about first, and shown once on the page`() {
        server.answer("POST /v1/webhooks/w1/secret", """{"endpoint":${connection("w1")},"secret_once":"whsec_2"}""")
        showConnections(connection("w1"))
        press("Scheduling tool")
        press("For your developer")
        press("Create a new signing key")
        waitForText("Create a new signing key?")
        assertEquals(emptyList<String>(), server.sent.toList())
        confirm("Create a new key")
        waitForText("whsec_2")
        compose.onNodeWithText("Scheduling tool").assertIsDisplayed()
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

    private fun showKeys() {
        server.answer(
            "GET /v1/api-keys",
            """{"cap":10,"live":1,"keys":[
                {"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0","scopes":["tasks:read"]},
                {"id":"k2","name":"Old website","token_prefix":"lnx_77ab01ff","scopes":["tasks:read"],
                 "revoked_at":"2026-11-25T15:00:00Z"}]}""",
        )
        show { ApiKeysSection(it) }
    }

    @Test
    fun `a key opens what it can do, and Switch off asks first`() {
        showKeys()
        waitForText("Zapier")
        assertEquals(listOf(0, 0), listOf(count("See tasks"), count("Switch off")))
        press("Zapier")
        waitForText("See tasks")
        compose.onNodeWithText("lnx_4f2a91c0…").assertIsDisplayed()
        press("Switch off")
        waitForText("Switch off “Zapier”?")
        assertEquals(emptyList<String>(), server.sent.toList())
        confirm("Switch it off")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() && count("Switch off “Zapier”?") == 0 }
        assertEquals(1, server.sent.size)
    }

    @Test
    fun `switched off keys are folded, and one opens without a way to switch it off`() {
        showKeys()
        waitForText("Switched off")
        assertEquals(0, count("Old website"))
        press("Switched off")
        waitForText("Old website")
        assertEquals(1, compose.onAllNodes(hasContentDescription("2026", substring = true)).fetchSemanticsNodes().size)
        assertEquals(0, count("lnx_77ab01ff…"))
        press("Old website")
        waitForText("lnx_77ab01ff…")
        assertEquals(0, count("Switch off"))
    }

    private companion object {
        val EVERYTHING = listOf(
            "message.received", "message.sent", "message.failed", "call.completed", "voicemail.received",
            "task.created", "task.completed", "contact.created", "contact.deleted", "message.deleted",
            "conversation.deleted", "call.deleted", "payment.paid", "payment.refunded", "quote.accepted",
        ).joinToString(",") { "\"$it\"" }

        const val TOO_MANY = "webhooks.disabled.tooManyFailures"
        const val OTHER_PORT = "We can't send to an address with a number like :8443 in it. Take the number out."

        fun connection(
            id: String,
            name: String? = "Scheduling tool",
            active: Boolean = true,
            reason: String? = null,
            failures: Int = 0,
        ): String {
            fun text(value: String?) = value?.let { "\"$it\"" } ?: "null"
            return """{"id":"$id","url":"https://old.example.com/in","description":${text(name)},
                "events":[$EVERYTHING],"active":$active,"consecutive_failures":$failures,"disabled_reason":${text(reason)}}"""
        }
    }
}
