package com.loonext.android.features.foryou

import android.app.Application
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
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.Density
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.dashboard.LayoutEntry
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The first tab (D247): one short list, then a line for everything else. The website's `for-you-view.test.tsx` covers the same. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class ForYouPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val pressed = mutableListOf<String>()
    private var layout by mutableStateOf<DashboardLayout?>(null)
    private var hidden by mutableStateOf(emptyList<String>())
    private var editing by mutableStateOf(false)
    private var line by mutableStateOf<String?>(null)

    private val lines = listOf(
        LineOption(null, "All phone numbers"),
        LineOption("n1", "Main office, (415) 556-0100"),
        LineOption("n2", "Emergency, (415) 556-0177"),
    )

    private fun open(
        content: ForYouContent = fullDay(),
        dark: Boolean = false,
        locale: String = "en",
        fontScale: Float = 1f,
        withLines: Boolean = true,
    ) {
        val actions = ForYouActions(
            openConversation = { pressed += "conversation $it" },
            openTask = { pressed += "task $it" },
            openTasks = { pressed += "tasks $it" },
            openCalls = { pressed += "calls" },
            openUnanswered = { pressed += "unanswered" },
            openLeadSources = {},
            completeTask = { pressed += "done ${it.task_id}" },
            remindAboutQuote = { pressed += "remind ${it.id}" },
            answerSpamReview = { id, notSpam -> pressed += "$id $notSpam" },
            pickReportDays = {},
            payments = null,
        )
        compose.setContent {
            CompositionLocalProvider(
                LocalAppLocale provides locale,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
            ) {
                LoonextTheme(darkTheme = dark) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        ForYouPage(
                            content = content,
                            actions = actions,
                            arrangement = PageArrangement(layout, hidden, locale, { next, _ -> layout = next }, { hidden = it }, {}),
                            editing = editing,
                            layoutFailed = false,
                            oneLine = line != null,
                            header = {
                                ForYouHeader(
                                    unread = true,
                                    onOpenNotifications = {},
                                    lines = if (withLines) lines else emptyList(),
                                    line = lines.firstOrNull { it.id != null && it.id == line },
                                    onLine = { line = it },
                                    editing = editing,
                                    onArrange = { editing = it },
                                )
                            },
                        )
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun press(text: String) = compose.onNodeWithText(text).performClick()
    private fun scrollTo(text: String) = compose.onNode(hasScrollAction()).performScrollToNode(hasText(text))
    private fun assertShown(text: String) = compose.onNodeWithText(text).assertExists()
    private fun assertGone(text: String) = compose.onNodeWithText(text).assertDoesNotExist()

    @Test
    fun `the list leads with what went wrong, and the rest is one press away`() {
        open()
        assertShown("Not delivered")
        assertShown("Send Dana the estimate")
        assertShown("Chase the deck quote")
        assertShown("New lead")
        assertGone("Maria Alvarez")
        press("Show all 6")
        press("Maria Alvarez")
        assertEquals(listOf("conversation c3"), pressed)
    }

    @Test
    fun `a line says how much is there and what is late, and opens where it stands`() {
        open()
        assertGone("Swap the kitchen faucet")
        press("Unassigned tasks")
        press("Swap the kitchen faucet")
        assertEquals(listOf("task t5"), pressed)
        assertShown("1 overdue")
        press("Unassigned tasks")
        assertGone("Swap the kitchen faucet")
    }

    @Test
    fun `what somebody owes is in the line, and a row reminds or opens`() {
        open()
        assertShown("$1,835")
        press("Quotes with no answer")
        scrollTo("Ada Bell")
        press("Ada Bell")
        press("Send a reminder")
        assertEquals(listOf("remind q2"), pressed)
    }

    @Test
    fun `my tasks for another day wait in their line`() {
        open()
        assertGone("Order the tiles")
        press("My other tasks")
        assertShown("Repipe the upstairs bath")
        compose.onAllNodesWithContentDescription("Mark done")[2].performClick()
        assertEquals(listOf("done t3"), pressed)
    }

    @Test
    fun `with nothing to do it says so once, and a line with nothing in it isn't there`() {
        open(ForYouContent(ForYou(totals = ForYouTotals())))
        assertShown("You're all caught up.")
        assertGone("Unassigned tasks")
        assertGone("Recent calls")
    }

    @Test
    fun `more customers waiting than were sent leads to the inbox`() {
        val day = fullDay()
        val totals = day.forYou.totals!!.copy(waiting_on_you = 31, triage_tasks = 40)
        open(day.copy(forYou = day.forYou.copy(totals = totals)))
        press("Show all 36")
        scrollTo("30 more in your inbox")
        press("30 more in your inbox")
        scrollTo("Unassigned tasks")
        press("Unassigned tasks")
        scrollTo("Show all 40")
        press("Show all 40")
        assertEquals(listOf("unanswered", "tasks none"), pressed)
    }

    @Test
    fun `one phone number at a time says which, and goes back`() {
        open()
        compose.onNodeWithContentDescription("Page options").performClick()
        press("Emergency, (415) 556-0177")
        assertEquals("n2", line)
        compose.onNodeWithContentDescription("Showing Emergency, (415) 556-0177. Show all phone numbers").performClick()
        assertEquals(null, line)
    }

    @Test
    fun `a panel can be moved, kept open, taken off and put back`() {
        open(withLines = false)
        compose.onNodeWithContentDescription("Edit layout").performClick()
        assertGone("Send Dana the estimate")
        compose.onNodeWithContentDescription("Move My other tasks earlier").performClick()
        assertEquals(listOf("tasks", "unassigned"), layout!!.panels.take(2).map { it.id })

        compose.onNodeWithContentDescription("Options for Recent calls").performClick()
        press("Keep it open")
        assertEquals(DashboardLayouts.OPEN, layout!!.panels.first { it.id == "recent_calls" }.size)

        compose.onNodeWithContentDescription("Options for Response time").performClick()
        press("Take it off the page")
        assertEquals(listOf("response_time"), hidden)
        scrollTo("How fast new customers got an answer this week.")
        press("Response time")
        assertEquals(emptyList<String>(), hidden)
        assertEquals("response_time", layout!!.panels.last().id)

        compose.onNodeWithText("Done").performClick()
        assertShown("Send Dana the estimate")
        assertGone("Swap the kitchen faucet")
        scrollTo("View all calls")
    }

    @Test
    fun `an arrow moves past a panel that is put away`() {
        layout = DashboardLayout(listOf("unassigned", "pipeline", "tasks").map { LayoutEntry(it, DashboardLayouts.LINE) })
        hidden = listOf("pipeline")
        editing = true
        open(withLines = false)
        compose.onNodeWithContentDescription("Move My other tasks earlier").performClick()
        assertEquals(listOf("tasks", "unassigned", "pipeline"), layout!!.panels.map { it.id })
    }

    private fun shoot(name: String) {
        val dir = File("build/screenshots/evidence").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test
    fun `picture of a full day`() {
        open()
        shoot("for-you-light")
    }

    @Test
    fun `picture of a full day in the dark`() {
        open(dark = true)
        shoot("for-you-dark")
    }

    @Test
    fun `picture of a full day in French`() {
        line = "n1"
        open(locale = "fr-CA")
        shoot("for-you-fr")
    }

    @Test
    @Config(qualifiers = "w320dp-h1500dp-xhdpi")
    fun `picture of large text on a small phone`() {
        open(fontScale = 2f)
        shoot("for-you-large-text")
    }

    @Test
    @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `picture of lines opened`() {
        open()
        press("Money you're owed")
        press("Unassigned tasks")
        press("Response time")
        shoot("for-you-opened")
    }

    @Test
    fun `picture of nothing to do`() {
        open(ForYouContent(ForYou(totals = ForYouTotals())))
        shoot("for-you-empty")
    }

    @Test
    fun `picture of arranging the page`() {
        layout = DashboardLayout(
            DashboardLayouts.DEFAULT.panels.dropLast(2).map { if (it.id == "money_owed") it.copy(size = DashboardLayouts.OPEN) else it },
        )
        editing = true
        open()
        shoot("for-you-edit-light")
    }

    @Test
    fun `picture of a panel kept open`() {
        layout = DashboardLayout(
            DashboardLayouts.DEFAULT.panels.map { if (it.id == "money_owed") it.copy(size = DashboardLayouts.OPEN) else it },
        )
        open()
        compose.onNode(hasScrollAction()).performScrollToNode(hasText("Bathroom rough-in"))
        shoot("for-you-kept-open")
    }

    @Test
    fun `picture of the page options`() {
        open()
        compose.onNodeWithContentDescription("Page options").performClick()
        compose.waitForIdle()
        shoot("for-you-options")
    }
}
