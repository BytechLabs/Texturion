package com.loonext.android.features.tasks

import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.OfferedVisit
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.noticeHost
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val SEND = "POST /v1/scheduled-messages/send"
private const val DROP = "POST /v1/scheduled-messages/drop"

/** D317: the question about texting customers. The website's `ask-to-text.test.tsx` covers the same. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AskToTextTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var undone = 0
    private var workspace by mutableStateOf("co_1")
    private val done = TaskNotice("Moved to Thu Jan 7, 9 – 11 AM.") { undone++ }

    private fun offer(id: String, recipient: String?, body: String = "Your appointment is now Thu 9 AM, $id.", sendsAt: String? = null) =
        TextOffer(id, "task-$id", "cv-$id", body, recipient, "+14165550142", sendsAt)

    private val maria = offer("a", "Maria Lopez", "Hi Maria, your appointment is now Thu Jan 7, 9 AM to 11 AM. Reply here if that doesn't work.")
    /** A day moved for several customers, whose visits land on two. */
    private val landsOn = LocalDate.now().plusDays(3)
    private val zone = ZoneId.systemDefault()

    private fun visit(id: String, recipient: String?, day: Long, hour: Int, locale: String): TextOffer {
        val at = landsOn.plusDays(day).atTime(hour, 0).atZone(zone)
        val time = "${TimestampFormat.weekdayDate(at.toLocalDate(), false, locale)}, ${TimestampFormat.shortClock(at, locale)}"
        val body = if (locale == "en") "Your appointment is now $time." else "Votre rendez-vous est maintenant le $time."
        return offer(id, recipient, body).copy(visit = OfferedVisit(at = at.toInstant().toString(), timezone = zone.id))
    }

    private fun three(locale: String = "en") = arrayOf(
        visit("a", "Maria Lopez", 0, 9, locale), visit("b", null, 1, 13, locale), visit("c", "Ana Whitfield", 1, 15, locale),
    )

    private fun movedDay(locale: String = "en") = TaskNotice(
        AppStrings.translate(locale, "contactsTasks.planMoved", mapOf("when" to TimestampFormat.dayRange(landsOn, landsOn.plusDays(1), locale))),
    ) { undone++ }

    private fun openText(name: String) = compose.onNodeWithContentDescription(name)

    private val tomorrowAtEight = LocalDate.now().plusDays(1).atTime(8, 0).atZone(ZoneId.systemDefault()).toInstant().toString()

    private fun show(dark: Boolean = false, locale: String = "en", fontScale: Float = 1f) {
        val titles = listOf("Fix the sink", "Paint the porch", "Service the furnace", "Order the tiles", "Quote the fence", "Swap the faucet")
        val rows = titles.mapIndexed { index, title ->
            """{"id":"t${index + 1}","company_id":"co_1","title":"$title","done":false,"created_by_user_id":"usr_1",
                "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""
        }
        server.answer("GET /v1/tasks", """{"data":[${rows.joinToString()}],"next_cursor":null}""")
        server.answer(SEND, """{"sent":[{"id":"a","sends_at":null}]}""")
        server.answers[DROP] = MockResponse(code = 204)
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(
                    LocalAppLocale provides locale,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale),
                ) {
                    Box(Modifier.fillMaxSize()) {
                        MainShell(ShellCounts(forYou = 2), 0, ShellTab.Tasks, {}, {}, {}) { tab, modifier ->
                            if (tab == ShellTab.Tasks) TasksTab(server.graph, "co_1", previewMe(), modifier, onOpenTask = {})
                        }
                        TaskNoticeHost(
                            server.graph, workspace, onOpenTask = {},
                            modifier = Modifier.align(Alignment.BottomCenter).statusBarsPadding().noticeHost(overTabs = true),
                        )
                    }
                }
            }
        }
        waitFor("Fix the sink")
    }

    private fun ask(vararg offers: TextOffer, tasks: List<String> = offers.mapNotNull { it.task_id }, done: TaskNotice? = null) {
        compose.runOnIdle { server.graph.askToText("co_1", "en", tasks, offers.toList(), done) }
        compose.waitForIdle()
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(text: String) = waitUntil { shows(text) }

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    @Test
    fun `it shows the text and who gets it, and sends nothing until Send is pressed`() {
        show()
        ask(maria, done = done)
        waitFor("Text Maria Lopez about it?")
        assertTrue(shows("Moved to Thu Jan 7, 9 – 11 AM."))
        compose.onNode(hasSetTextAction() and hasText(maria.body)).assertExists().assertIsNotFocused()
        assertEquals(emptyList<String>(), server.sent)
        compose.keepPicture("ask-to-text one")

        press("Send")
        waitFor("Sending to Maria Lopez.")
        assertTrue(!shows("Text Maria Lopez about it?"))
        assertEquals(listOf("""$SEND {"texts":[{"id":"a"}]}"""), server.sent)
        compose.keepPicture("ask-to-text sent")
    }

    @Test
    fun `it goes with the words somebody changed, and not without any`() {
        show()
        ask(maria)
        compose.onNode(hasSetTextAction() and hasText(maria.body)).performTextReplacement(" ")
        compose.onNodeWithText("Send").assertIsNotEnabled()
        compose.onNode(hasSetTextAction() and hasText(" ")).performTextReplacement("We come at ten instead.")
        press("Send")
        waitFor("Sending to Maria Lopez.")
        assertEquals(listOf("""$SEND {"texts":[{"id":"a","body":"We come at ten instead."}]}"""), server.sent)
    }

    @Test
    fun `Don't send drops it`() {
        show()
        ask(maria)
        press("Don't send")
        waitUntil { !shows("Text Maria Lopez about it?") }
        assertEquals(listOf("""$DROP {"ids":["a"]}"""), server.sent)
    }

    @Test
    fun `several customers are one question, and who is unticked is left out`() {
        show()
        server.answer(SEND, """{"sent":[{"id":"a","sends_at":null},{"id":"c","sends_at":null}]}""")
        ask(*three(), done = movedDay())
        waitFor("Text 3 customers about it?")
        compose.keepPicture("ask-to-text three")
        compose.onNode(hasText("(416) 555-0142") and isToggleable()).performScrollTo().performClick()
        val told = mutableListOf<Set<String>>()
        val listening = CoroutineScope(Dispatchers.Unconfined).launch { server.graph.textQuestion.answered.collect { told += it } }
        press("Send")
        waitFor("Sending to 2 customers.")
        listening.cancel()
        // The tasks say at once that their customers are being told.
        assertEquals(listOf(setOf("task-a", "task-c")), told)
        assertEquals(listOf("""$SEND {"texts":[{"id":"a"},{"id":"c"}]}""", """$DROP {"ids":["b"]}"""), server.sent)
    }

    @Test
    fun `who opted out is named and not asked about`() {
        show()
        val ana = offer("c", "Ana Whitfield").copy(opted_out = true)
        ask(*three().take(2).toTypedArray(), ana, done = movedDay())
        waitFor("Text 2 customers about it?")
        assertTrue(shows("Ana Whitfield opted out and can’t be texted."))
        compose.keepPicture("ask-to-text opted out")
        press("Don't send")
        waitUntil { server.sent.isNotEmpty() }
        assertEquals(listOf("""$DROP {"ids":["a","b"]}"""), server.sent)

        // With nobody left to ask about, it is an ordinary notice.
        ask(ana, done = done)
        waitFor("${done.text} Ana Whitfield opted out and can’t be texted.")
        assertTrue(!shows("Send") && shows("Undo"))
    }

    @Test
    fun `each customer has the new time, and the whole text to change behind the arrow`() {
        show()
        val at = LocalDate.now().plusDays(400).atTime(9, 0).atZone(zone)
        val off = OfferedVisit(timezone = zone.id)
        val (maria, _, ana) = three()
        ask(
            maria.copy(visit = off.copy(at = at.toInstant().toString())),
            ana.copy(visit = off.copy(on = at.toLocalDate().toString())),
            offer("d", "Leo Martin").copy(visit = off),
            offer("e", "Priya Nair", "Sam is running late."),
        )
        val day = TimestampFormat.shortDate(at.toLocalDate(), "en", includeYear = true)
        for (line in listOf("$day, ${TimestampFormat.shortClock(at, "en")}", day, "Canceled", "Sam is running late.")) {
            compose.onNode(hasText(line) and isToggleable()).assertExists(line)
        }
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)

        openText("Text to Maria Lopez").assertWidthIsAtLeast(48.dp).assertHeightIsAtLeast(48.dp).performScrollTo().performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("We come at ten.")
        openText("Text to Ana Whitfield").performScrollTo().performClick()
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(1)
        compose.onNode(hasSetTextAction()).performTextReplacement("We come at noon.")
        openText("Text to Ana Whitfield").performScrollTo().performClick()
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)

        press("Send")
        waitUntil { server.sent.isNotEmpty() }
        assertEquals(
            """$SEND {"texts":[{"id":"a","body":"We come at ten."},{"id":"c","body":"We come at noon."},{"id":"d"},{"id":"e"}]}""",
            server.sent.first(),
        )
    }

    @Test
    fun `picture of three with one opened`() {
        show()
        ask(*three(), done = movedDay())
        openText("Text to Maria Lopez").performClick()
        compose.keepPicture("ask-to-text three opened")
    }

    private fun eight(): Array<TextOffer> {
        val names = listOf("Maria Lopez", null, "Ana Whitfield", "Leo Martin", "Priya Nair", "Tom Reyes", "Nina Cole", "Ada Bell")
        return names.mapIndexed { index, name -> visit("$index", name, index / 4L, 8 + 2 * (index % 4), "en") }.toTypedArray()
    }

    @Test
    fun `picture of eight`() {
        show()
        ask(*eight(), done = movedDay())
        compose.keepPicture("ask-to-text eight")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `picture of eight in the largest type on a small phone`() {
        show(fontScale = 2f)
        ask(*eight(), done = movedDay())
        compose.keepPicture("ask-to-text eight small large type")
        assertTrue(compose.onNodeWithText("Don't send").getBoundsInRoot().bottom < compose.onRoot().getBoundsInRoot().bottom)
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `picture of three in French on a small phone`() {
        show(locale = "fr-CA")
        ask(*three("fr-CA"), done = movedDay("fr-CA"))
        compose.keepPicture("ask-to-text three french small")
        openText("Texto à Maria Lopez").performClick()
        compose.keepPicture("ask-to-text three french small opened")
    }

    @Test
    fun `two changes are one question, with only the newest text about each task`() {
        show()
        ask(maria)
        ask(offer("b", "Ana"))
        waitFor("Text 2 customers about it?")
        ask(offer("a2", "Maria Lopez").copy(task_id = "task-a"))
        assertEquals(2, compose.onAllNodes(isToggleable() and hasText("Your appointment", substring = true)).fetchSemanticsNodes().size)
        assertTrue(!shows(maria.body))
        // It is no longer moved at all.
        ask(tasks = listOf("task-a"))
        waitFor("Text Ana about it?")
    }

    @Test
    fun `it goes away with Undo`() {
        show()
        ask(maria, done = done)
        press("Undo")
        waitUntil { undone == 1 }
        assertTrue(!shows("Text Maria Lopez about it?"))
        assertEquals(emptyList<String>(), server.sent)
    }

    @Test
    fun `it stays when it couldn't be sent, and says so`() {
        show()
        server.answers[SEND] = MockResponse(code = 500, body = "{}")
        server.answers[DROP] = MockResponse(code = 500, body = "{}")
        ask(maria, done = done)
        press("Send")
        waitFor("That text wasn’t sent. Try again.")
        assertTrue(shows("Text Maria Lopez about it?") && shows("Undo"))
        compose.keepPicture("ask-to-text failed")
        press("Don't send")
        waitFor("Something went wrong. Try again.")
        assertTrue(shows("Text Maria Lopez about it?"))
    }

    @Test
    fun `one that a teammate settled first is said to be gone`() {
        show()
        server.answer(SEND, """{"sent":[]}""")
        ask(maria)
        press("Send")
        waitUntil { !shows("Text Maria Lopez about it?") }
        assertTrue(!shows("Sending to Maria Lopez."))
    }

    @Test
    fun `swiping it away is no answer`() {
        show()
        ask(maria)
        compose.onNodeWithText("Text Maria Lopez about it?").performTouchInput { swipeRight(endX = right * 3) }
        waitUntil { !shows("Text Maria Lopez about it?") }
        assertEquals(emptyList<String>(), server.sent)
    }

    @Test
    fun `it is asked in the workspace it is about`() {
        show()
        ask(maria)
        workspace = "co_2"
        waitUntil { !shows("Text Maria Lopez about it?") }
    }

    @Test
    fun `a change that concerns no customer has Undo alone, above a question that is still open`() {
        show()
        ask(tasks = listOf("task-a"), done = done)
        waitFor("Undo")
        assertTrue(!shows("Send"))

        ask(maria)
        waitFor("Text Maria Lopez about it?")
        val notice = compose.onNodeWithText("Moved to Thu Jan 7, 9 – 11 AM.").getBoundsInRoot()
        val question = compose.onNodeWithText("Text Maria Lopez about it?").getBoundsInRoot()
        assertTrue("$notice is over $question", notice.bottom <= question.top)
        compose.keepPicture("ask-to-text under a notice")
    }

    @Test
    fun `picture of one that waits for the morning, in the dark`() {
        show(dark = true)
        ask(maria.copy(sends_at = tomorrowAtEight), done = done)
        waitFor("Would go out tomorrow 8 AM")
        compose.keepPicture("ask-to-text tomorrow dark")
        press("Send")
        waitUntil { !shows("Text Maria Lopez about it?") }
        waitFor("Goes out tomorrow 8 AM")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `picture in French on a small phone`() {
        show(locale = "fr-CA")
        ask(
            maria.copy(body = "Bonjour Maria, votre rendez-vous est maintenant le jeu. 7 janv., de 9\u00A0h à 11\u00A0h.", sends_at = tomorrowAtEight),
            done = TaskNotice("Déplacé au jeu. 7 janv., 9\u00A0h – 11\u00A0h.") {},
        )
        compose.keepPicture("ask-to-text french small")
    }

    @Test
    fun `picture in the largest type`() {
        show(fontScale = 2f)
        ask(maria, done = done)
        compose.keepPicture("ask-to-text large type")
    }

    @Test
    fun `the keyboard covers neither the text nor its buttons`() {
        show()
        ask(maria, done = done)
        val field = compose.onNode(hasSetTextAction() and hasText(maria.body))
        field.performClick()
        val height = compose.runOnIdle {
            val page = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
            val keyboard = WindowInsetsCompat.Builder().setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, page.height / 2)).build()
            ViewCompat.dispatchApplyWindowInsets(page, keyboard)
            page.height
        }
        compose.waitForIdle()
        field.assertIsFocused()
        val send = with(compose.density) { compose.onNodeWithText("Send").getBoundsInRoot().bottom.toPx() }
        assertTrue("$send of $height", send <= height / 2)
        compose.keepPicture("ask-to-text keyboard")
    }

    @Test
    @Config(qualifiers = "w844dp-h390dp-land-xhdpi")
    fun `picture on a phone on its side`() {
        show()
        ask(*three(), done = movedDay())
        compose.keepPicture("ask-to-text on its side")
        val screen = compose.onRoot().getBoundsInRoot()
        assertTrue(compose.onNodeWithText("Send").getBoundsInRoot().bottom < screen.bottom)
    }

    @Test
    fun `picture of three in the largest type`() {
        show(fontScale = 2f)
        ask(*three(), done = movedDay())
        compose.keepPicture("ask-to-text three large type")
        compose.onNodeWithText("Send").assertExists()
    }
}
