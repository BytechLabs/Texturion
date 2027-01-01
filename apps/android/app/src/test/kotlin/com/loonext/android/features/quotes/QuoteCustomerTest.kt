package com.loonext.android.features.quotes

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.contacts.ContactDetailScreen
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A quote from the customer's own page (D233). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class QuoteCustomerTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened: String? = null

    private fun show(dark: Boolean = false, locale: String = "en", optedOut: Boolean = false) {
        server.answer(
            "GET /v1/contacts/k1",
            """{"id":"k1","name":"Dana Whitfield","phone_e164":"+14165550188","opted_out":$optedOut,
              "created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"}""",
        )
        server.answer(
            "GET /v1/me",
            """{"user_id":"usr_1","display_name":"Jordan Lee","memberships":[],"company":{
              "id":"co_1","name":"Example Plumbing","country":"CA","us_texting_enabled":false,"requested_area_code":"416",
              "timezone":"America/Toronto","subscription_status":"active","billing_currency":"cad",
              "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}}""",
        )
        server.answer("GET /v1/quotes/last-choice", """{"auto_remind":true}""")
        server.answer("POST /v1/quotes", """{"id":"q1","conversation_id":"c9","amount_cents":125000,"currency":"cad"}""")
        server.answer("POST /v1/quotes/q1/send", """{"id":"q1","message_id":"m1"}""")
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        ContactDetailScreen(
                            graph = server.graph,
                            mutations = ContactMutations(server.graph.api, server.url),
                            companyId = "co_1",
                            contactId = "k1",
                            role = "owner",
                            onBack = {},
                            onOpenConversation = { opened = it },
                            onComposeNew = {},
                        )
                    }
                }
            }
        }
        waitFor("Dana Whitfield")
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun shoot(name: String, sheet: Boolean = false) {
        compose.waitForIdle()
        val node = if (sheet) compose.onNode(isDialog()) else compose.onRoot()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun price() {
        val fields = compose.onAllNodes(hasSetTextAction() and hasAnyAncestor(isDialog()))
        fields[0].performTextReplacement("1250")
        fields[1].performTextReplacement("Rebuild the porch steps")
    }

    @Test
    fun `a customer is quoted from their page, and the conversation opens`() {
        show()
        shoot("quote-customer-page")
        compose.onNodeWithText("New").performClick()
        compose.onNodeWithText("New quote").performClick()
        waitFor("Quote for Dana Whitfield")
        compose.onNodeWithText("Send quote").performClick()
        waitFor("Put a number in")
        price()
        waitFor("1,250")
        shoot("quote-customer-sheet", sheet = true)
        compose.onNodeWithText("Send for", substring = true).performClick()
        compose.waitUntil(5_000) {
            compose.waitForIdle()
            opened == "c9"
        }

        val body = Json.parseToJsonElement(server.sent.first { it.startsWith("POST /v1/quotes {") }.substringAfter("quotes ")).jsonObject
        assertEquals("k1", body.getValue("contact_id").jsonPrimitive.content)
        assertEquals("125000", body.getValue("amount_cents").jsonPrimitive.content)
        assertEquals("true", body.getValue("auto_remind").jsonPrimitive.content)
        assertFalse("conversation_id" in body)
        assertTrue(server.sent.any { it.startsWith("POST /v1/quotes/q1/send") })
    }

    @Test
    fun `a price that can't be texted still opens where it waits`() {
        show(dark = true, locale = "fr-CA")
        compose.onNodeWithText("Créer").performClick()
        compose.onNodeWithText("Faire un devis").performClick()
        waitFor("Devis pour Dana Whitfield")
        server.answers["POST /v1/quotes/q1/send"] =
            MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"no"}}""")
        price()
        shoot("quote-customer-sheet-dark-fr", sheet = true)
        compose.onNodeWithText("Envoyer pour", substring = true).performClick()
        compose.waitUntil(5_000) {
            compose.waitForIdle()
            opened == "c9"
        }
    }

    @Test
    fun `somebody who said stop is not offered a quote`() {
        show(optedOut = true)
        waitFor("New task")
        compose.onNodeWithText("New").assertDoesNotExist()
        compose.onNodeWithText("New quote").assertDoesNotExist()
    }
}
