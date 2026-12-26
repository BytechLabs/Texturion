package com.loonext.android.features.lou

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.LouSource
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.util.concurrent.TimeUnit
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val ASK = "POST /v1/lou/ask"
private const val SETTINGS = "/v1/company/ai-settings"
private const val OWED = "Who still owes us money?"
private const val ANSWER = "Two people. Dana Whitcomb owes $450 and Marcus Bell owes $180."

private const val SOURCES = """[
  {"kind":"payment","id":"p1","conversation_id":"c1","message_id":null,"title":"Dana Whitcomb",
   "text":"Kitchen repaint, deposit","at":"2026-12-19T15:00:00Z","all_day":false,"amount_cents":45000,"currency":"usd"},
  {"kind":"task","id":"t9","conversation_id":null,"message_id":null,"title":"Repaint the porch",
   "text":"Marcus Bell, 12 Birch Lane","at":"2027-01-08","all_day":true,"amount_cents":null,"currency":null},
  {"kind":"conversation","id":"c2","conversation_id":"c2","message_id":"m7","title":"",
   "text":"I'll send the rest on Friday","at":"2020-01-08T15:00:00Z","all_day":false,"amount_cents":null,"currency":null}
]"""

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h780dp-xhdpi")
class LouTabTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private var isShown by mutableStateOf(true)

    private val links = LouLinks(
        conversation = { id, message -> opened += "conversation $id $message" },
        task = { opened += "task $it" },
        contact = { opened += "contact $it" },
        call = { opened += "call $it" },
    )

    private fun reply(answer: String? = ANSWER, sources: String = SOURCES, reason: String? = null) = server.answer(
        ASK,
        """{"answer":${answer?.let { "\"$it\"" }},"sources":$sources,"reason":${reason?.let { "\"$it\"" }}}""",
    )

    @Before
    fun answers() {
        server.answer("GET $SETTINGS", """{"ask_lou":true}""")
        reply()
    }

    private fun show(role: String = "owner", dark: Boolean = false, locale: String = MessageLocale.EN) {
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        if (isShown) LouTab(server.graph, "co_1", role, links, onOpenSettings = { opened += "settings" })
                    }
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun ask(question: String = OWED) {
        waitFor(question)
        compose.onNodeWithText(question).performClick()
    }

    private fun keep(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence", "$name.png")
        file.parentFile?.mkdirs()
        file.outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private val send get() = compose.onNode(hasContentDescription("Ask Lou") and hasClickAction() and !hasSetTextAction())

    @Test
    fun `a suggestion is asked with one tap, and each record opens`() {
        show()
        ask()
        waitFor("Dana Whitcomb owes")
        assertTrue(server.sent.single(), "\"question\":\"$OWED\"" in server.sent.single() && "\"earlier\":[]" in server.sent.single())
        compose.onNodeWithText("$450").assertExists()
        compose.onNodeWithText("Jan 8").assertExists()

        compose.onNodeWithText("Dana Whitcomb").performScrollTo().performClick()
        compose.onNodeWithText("Repaint the porch").performScrollTo().performClick()
        compose.onNodeWithText("Unknown contact").performScrollTo().performClick()
        assertEquals(listOf("conversation c1 null", "task t9", "conversation c2 m7"), opened)
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.any { it.startsWith("POST /v1/ai/outcome") } }
        val report = server.sent.first { it.startsWith("POST /v1/ai/outcome") }
        assertTrue(report, "\"ask\"" in report && "\"used\"" in report)
    }

    @Test
    fun `the next question carries what was said, until it is cleared`() {
        show()
        ask()
        waitFor("Dana Whitcomb owes")
        send.assertIsNotEnabled()
        compose.onNode(hasSetTextAction()).performTextInput("And Marcus?")
        send.assertIsEnabled().performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.count { it.startsWith(ASK) } == 2 }
        val second = server.sent.last { it.startsWith(ASK) }
        assertTrue(second, "\"question\":\"And Marcus?\"" in second && "\"earlier\":[{\"question\":\"$OWED\"" in second)

        compose.onNodeWithText("Clear").performClick()
        waitFor("What is booked for tomorrow?")
        compose.onNodeWithText("Clear").assertDoesNotExist()
    }

    @Test
    fun `the talk is still there after opening a record and coming back`() {
        show()
        ask()
        waitFor("Dana Whitcomb owes")
        isShown = false
        compose.waitForIdle()
        isShown = true
        waitFor("Dana Whitcomb owes")
        assertEquals(1, server.sent.count { it.startsWith(ASK) })
    }

    @Test
    fun `one question at a time`() {
        server.answers[ASK] = MockResponse.Builder().body("""{"answer":"Yes."}""").headersDelay(3, TimeUnit.SECONDS).build()
        show()
        ask()
        waitFor("Looking through your records")
        keep("lou-ask-looking")
        compose.onNode(hasSetTextAction()).performTextInput("And Marcus?")
        send.assertIsNotEnabled()
        waitFor("Yes.")
        send.assertIsEnabled()
    }

    @Test
    fun `a question that failed can be asked again`() {
        reply(answer = null, sources = "[]", reason = "model_error")
        show()
        ask()
        waitFor("answer that")
        keep("lou-ask-failed")
        reply()
        compose.onNodeWithText("Try again").performClick()
        waitFor("Dana Whitcomb owes")
        compose.onNodeWithText(OWED).assertExists()
        val again = server.sent.last { it.startsWith(ASK) }
        assertTrue(again, "\"earlier\":[]" in again)
    }

    @Test
    fun `a full month doesn't offer to try again`() {
        reply(answer = null, sources = "[]", reason = "over_cap")
        show()
        ask()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.any { it.startsWith(ASK) } }
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText("Looking through your records").fetchSemanticsNodes().isEmpty()
        }
        compose.onNodeWithText("Try again").assertDoesNotExist()
    }

    @Test
    fun `an owner turns asking on from here`() {
        server.answer("GET $SETTINGS", """{"ask_lou":false}""")
        server.answer("PATCH $SETTINGS", """{"ask_lou":true}""")
        show()
        waitFor("Asking Lou is turned off")
        keep("lou-ask-off")
        compose.onNodeWithText("Turn on").performClick()
        waitFor(OWED)
        val sent = server.sent.single()
        assertTrue(sent, "\"ask_lou\":true" in sent && "business_description" !in sent)
    }

    @Test
    fun `a member is told who can turn it on`() {
        server.answer("GET $SETTINGS", """{"ask_lou":false}""")
        show(role = "member")
        waitFor("An owner or admin can turn it on.")
        compose.onNodeWithText("Turn on").assertDoesNotExist()
        compose.onNodeWithContentDescription("Lou settings").performClick()
        assertEquals(listOf("settings"), opened)
    }

    @Test
    fun `a record with no place of its own opens nothing`() {
        assertNull(links.opening(LouSource(kind = "file", id = "f1")))
        links.opening(LouSource(kind = "call", id = "s1"))?.invoke()
        links.opening(LouSource(kind = "contact", id = "k1"))?.invoke()
        assertEquals(listOf("call s1", "contact k1"), opened)
    }

    private fun shoot(name: String, dark: Boolean = false, locale: String = MessageLocale.EN, question: String = OWED) {
        show(dark = dark, locale = locale)
        waitFor(question)
        keep("$name-open")
        compose.onNode(hasText(question)).performClick()
        waitFor("Dana Whitcomb owes")
        keep("$name-answer")
    }

    @Test fun `pictures light`() = shoot("lou-ask-light")
    @Test fun `pictures dark`() = shoot("lou-ask-dark", dark = true)

    @Test @Config(qualifiers = "fr-rCA-w360dp-h740dp-xhdpi")
    fun `pictures in French`() = shoot("lou-ask-fr", locale = MessageLocale.FR_CA, question = "Qui nous doit encore de l’argent ?")

    @Test @Config(fontScale = 2f)
    fun `pictures with the largest text`() = shoot("lou-ask-large")
}
