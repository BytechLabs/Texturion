package com.loonext.android.features.quotes

import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.contacts.ContactDetailScreen
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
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

    private fun price() {
        val fields = compose.onAllNodes(hasSetTextAction() and hasAnyAncestor(isDialog()))
        fields[0].assertIsFocused().performTextReplacement("Rebuild the porch steps")
        fields[1].performTextReplacement("1250")
    }

    @Test
    fun `a customer is quoted from their page, and the conversation opens`() {
        show()
        compose.keepPicture("quote-customer-page")
        compose.onNodeWithText("New").performClick()
        compose.onNodeWithText("New quote").performClick()
        waitFor("Quote for Dana Whitfield")
        compose.onNodeWithText("Send quote").performClick()
        waitFor("Put a number in")
        price()
        waitFor("1,250")
        compose.keepPicture("quote-customer-sheet")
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
    fun `several prices each need a name, and go out together`() {
        show()
        compose.onNodeWithText("New").performClick()
        compose.onNodeWithText("New quote").performClick()
        waitFor("Quote for Dana Whitfield")
        price()
        compose.onNodeWithText("Add another price").performClick()
        compose.onNodeWithContentDescription("Name of price 1").assertIsFocused().performTextReplacement("Cedar and a new railing")
        compose.onNodeWithContentDescription("Amount of price 2").performTextReplacement("900")
        waitFor("Send for $900 to $1,250")
        compose.onNodeWithText("Send for", substring = true).performClick()
        waitFor("Give each price a name")

        compose.onNodeWithText("Add another price").performClick()
        compose.onNodeWithText("Add another price").assertDoesNotExist()
        compose.onNodeWithContentDescription("Remove price 3").performClick()
        compose.onNodeWithContentDescription("Name of price 2").performTextReplacement("Pine steps")
        waitFor("The prices hold for 14 days.")
        compose.keepPicture("quote-customer-sheet-two-prices")
        compose.onNodeWithContentDescription("Name of price 2").performTextReplacement(" Pine steps ")
        compose.onNodeWithText("Send for", substring = true).performClick()
        compose.waitUntil(5_000) {
            compose.waitForIdle()
            opened == "c9"
        }

        val body = Json.parseToJsonElement(server.sent.first { it.startsWith("POST /v1/quotes {") }.substringAfter("quotes ")).jsonObject
        assertEquals("90000", body.getValue("amount_cents").jsonPrimitive.content)
        assertEquals(
            """[{"name":"Cedar and a new railing","amount_cents":125000},{"name":"Pine steps","amount_cents":90000}]""",
            body.getValue("options").toString(),
        )
    }

    @Test
    fun `taking a price away leaves the other, and one price is sent as one`() {
        show()
        compose.onNodeWithText("New").performClick()
        compose.onNodeWithText("New quote").performClick()
        waitFor("Quote for Dana Whitfield")
        price()
        compose.onNodeWithText("Add another price").performClick()
        compose.onNodeWithContentDescription("Remove price 2").performClick()
        compose.onNodeWithContentDescription("Name of price 1").assertDoesNotExist()
        compose.onNodeWithText("Send for", substring = true).performClick()
        compose.waitUntil(5_000) {
            compose.waitForIdle()
            opened == "c9"
        }
        assertTrue(server.sent.toString(), server.sent.any { it.startsWith("POST /v1/quotes {") && "\"options\":null" in it })
    }

    @Test
    fun `a price that can't be texted still opens where it waits`() {
        show(dark = true, locale = "fr-CA")
        compose.onNodeWithText("Créer").performClick()
        compose.onNodeWithText("Faire une soumission").performClick()
        waitFor("Soumission pour Dana Whitfield")
        server.answers["POST /v1/quotes/q1/send"] =
            MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"no"}}""")
        price()
        compose.keepPicture("quote-customer-sheet-dark-fr")
        compose.onNodeWithText("Envoyer pour", substring = true).performClick()
        compose.waitUntil(5_000) {
            compose.waitForIdle()
            opened == "c9"
        }
    }

    @Test
    @Config(qualifiers = "w320dp-h700dp-xhdpi", fontScale = 1.6f)
    fun `three prices in large French still scroll to the last button`() {
        show(locale = "fr-CA")
        compose.onNodeWithText("Créer").performClick()
        compose.onNodeWithText("Faire une soumission").performClick()
        waitFor("Soumission pour Dana Whitfield")
        price()
        repeat(2) { compose.onNodeWithText("Ajouter un autre prix").performScrollTo().performClick() }
        compose.keepPicture("quote-customer-sheet-three-prices-fr")
        compose.onNodeWithText("Enregistrer le brouillon").performScrollTo().assertIsDisplayed()
        compose.keepPicture("quote-customer-sheet-three-prices-fr-end")
    }

    @Test
    fun `somebody who said stop is not offered a quote`() {
        show(optedOut = true)
        waitFor("New task")
        compose.onNodeWithText("New").assertDoesNotExist()
        compose.onNodeWithText("New quote").assertDoesNotExist()
    }
}
