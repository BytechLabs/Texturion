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
import androidx.compose.ui.test.assertIsNotFocused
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
private const val ANSWER = "Two customers owe you $630 in total."

private fun row(
    kind: String, id: String, title: String, text: String = "", at: String? = "2026-12-19T15:00:00Z", day: Boolean = false,
    cents: Int? = null, state: String? = null, conversation: String? = "c1", message: String? = null, ours: Boolean = false,
    hourOnly: Boolean = false,
): String {
    fun quoted(value: String?) = value?.let { "\"$it\"" }
    return """{"kind":"$kind","id":"$id","conversation_id":${quoted(conversation)},"message_id":${quoted(message)},
        "title":"$title","text":"$text","from_crew":$ours,"at":${quoted(at)},"all_day":$day,"hour_only":$hourOnly,"amount_cents":$cents,
        "currency":${quoted("usd".takeIf { cents != null })},"state":${quoted(state)}}"""
}

private val OWED_ROWS = listOf(
    row("payment", "p1", "Dana Whitcomb", "Kitchen repaint, second half", cents = 45_000),
    row("payment", "p2", "Marcus Bell", "Porch steps", cents = 18_000, conversation = "c3"),
).toString()

private val FRENCH_ROWS = listOf(
    row("payment", "p1", "Dana Whitcomb", "Peinture de la cuisine, deuxième moitié", cents = 45_000),
    row("payment", "p2", "Marcus Bell", "Marches du balcon", cents = 18_000, conversation = "c3"),
).toString()

private val STORY = listOf(
    row("quote", "q1", "Kitchen repaint", cents = 90_000, state = "accepted"),
    row("payment", "p0", "Kitchen repaint, first half", cents = 45_000, state = "paid"),
    row("conversation", "c1", "Dana Whitcomb", "Half up front, and half when it's done?", at = "2026-12-10T15:00:00Z", ours = true),
).toString()

private val TROUBLE = listOf(
    row("quote", "q2", "Porch steps", cents = 60_000, state = "declined"),
    row("task", "t7", "Buy the primer", at = "2026-12-21", day = true, state = "late"),
    row("conversation", "c4", "Dana Whitcomb", "The porch is too much for me.", at = "2026-12-18T15:00:00Z"),
).toString()

/** The signs the pictures don't have. */
private val OTHER_SIGNS = listOf(
    row("payment", "p5", "Sample colours", cents = 4_000, state = "refunded"),
    row("task", "t8", "Wash the rollers", at = "2026-12-21", day = true, state = "done"),
    row("note", "c1", "Dana Whitcomb", "Ask again in spring"),
    row("photo", "f1", ""),
).toString()

private val TOMORROW = listOf(
    "Repaint the kitchen" to "Dana Whitcomb", "Sand the porch steps" to "Marcus Bell", "Look at the ceiling" to "Priya Nair",
    "Second coat in the hall" to "Tom Walsh", "Pick up the scaffolding" to "", "Price the garage door" to "Ola Berg",
).mapIndexed { index, (title, who) -> row("task", "b$index", title, who, at = "2027-01-08T${14 + index}:00:00Z", hourOnly = true) }.toString()

private val OTHERS = listOf(
    row("payment", "p1", "Dana Whitcomb", "Kitchen repaint, second half", cents = 45_000),
    row("task", "t9", "Repaint the kitchen", "Ola Berg", at = "2027-01-08", day = true, conversation = null),
    row("conversation", "c2", "", "I'll send the rest on Friday", at = "2020-01-08T15:00:00Z", conversation = "c2", message = "m7"),
).toString()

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

    private fun reply(answer: String? = ANSWER, sources: String = OWED_ROWS, reason: String? = null) = server.answer(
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
        reply(sources = OTHERS)
        show()
        ask()
        waitFor("Two customers owe")
        assertTrue(server.sent.single(), "\"question\":\"$OWED\"" in server.sent.single() && "\"earlier\":[]" in server.sent.single())
        compose.onNodeWithText("$450").assertExists()
        compose.onNodeWithText("Jan 8").assertExists()

        compose.onNodeWithText("Dana Whitcomb").performScrollTo().performClick()
        compose.onNodeWithText("Repaint the kitchen").performScrollTo().performClick()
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
        waitFor("Two customers owe")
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
        waitFor("Two customers owe")
        isShown = false
        compose.waitForIdle()
        isShown = true
        waitFor("Two customers owe")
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
        waitFor("Two customers owe")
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

    private fun type(question: String) {
        waitFor(OWED)
        compose.onNode(hasSetTextAction()).performTextInput(question)
        send.performClick()
    }

    @Test
    fun `what has ended is signed, and the crew's own words are marked`() {
        reply("Dana agreed to $900 for the kitchen, half up front and half at the end. The first half is paid.", STORY)
        show()
        type("What did we agree with Dana?")
        waitFor("The first half is paid")
        for (words in listOf("Accepted", "Paid", "You: Half up front, and half when it's done?")) {
            compose.onNodeWithText(words).performScrollTo().assertExists()
        }
        // The keyboard would cover the answer.
        compose.onNode(hasSetTextAction()).assertIsNotFocused()
        keep("lou-ask-story")
    }

    @Test
    fun `what went wrong or is late looks unlike what is finished`() {
        reply("Dana turned down the porch, and buying the primer is late.", TROUBLE)
        show()
        type("How are things with Dana?")
        waitFor("turned down the porch")
        for (words in listOf("Declined", "Overdue", "The porch is too much for me.")) {
            compose.onNodeWithText(words).performScrollTo().assertExists()
        }
        keep("lou-ask-trouble")
    }

    @Test
    fun `a refund, a finished task, a note and a photo each say so`() {
        reply("Here is the rest.", OTHER_SIGNS)
        show()
        type("What else?")
        waitFor("Here is the rest.")
        for (words in listOf("Refunded", "Done", "Note", "Photo")) compose.onNodeWithText(words).performScrollTo().assertExists()
    }

    @Test
    fun `a list shows every one`() {
        reply("Six tasks are booked on Friday.", TOMORROW)
        show()
        type("What is booked for Friday?")
        waitFor("Six tasks are booked on Friday.")
        keep("lou-ask-list")
        compose.onNodeWithText("Price the garage door").performScrollTo().assertExists()
    }

    private fun shoot(name: String, dark: Boolean = false, locale: String = MessageLocale.EN, question: String = OWED) {
        if (locale == MessageLocale.FR_CA) reply("Deux clients vous doivent 630 $ au total.", FRENCH_ROWS)
        show(dark = dark, locale = locale)
        waitFor(question)
        keep("$name-open")
        compose.onNode(hasText(question)).performClick()
        waitFor("630")
        keep("$name-answer")
    }

    @Test fun `pictures light`() = shoot("lou-ask-light")
    @Test fun `pictures dark`() = shoot("lou-ask-dark", dark = true)

    @Test @Config(qualifiers = "fr-rCA-w360dp-h740dp-xhdpi")
    fun `pictures in French`() = shoot("lou-ask-fr", locale = MessageLocale.FR_CA, question = "Qui nous doit encore de l’argent ?")

    @Test @Config(fontScale = 2f)
    fun `pictures with the largest text`() = shoot("lou-ask-large")
}
