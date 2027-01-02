package com.loonext.android.features.foryou

import android.app.Application
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.dashboard.LayoutEntry
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.FailedText
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouCovering
import com.loonext.android.core.model.ForYouMissedCall
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.ForYouDispute
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.quotes.QuoteChaser
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.tasks.OfferedSpan
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.ui.common.Saves
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.onAPhoneIn
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.CopyOnWriteArrayList
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The first tab (D262): one short list, then a line for everything else. The website's `for-you-view.test.tsx` covers the same. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class ForYouPageTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val pressed = CopyOnWriteArrayList<String>()
    private var undo: () -> Unit = {}
    private var layout by mutableStateOf<DashboardLayout?>(null)
    private var hidden by mutableStateOf(emptyList<String>())
    private var arranging by mutableStateOf(false)
    private var line by mutableStateOf<String?>(null)
    private var shown by mutableStateOf(fullDay())
    private var readAgain: suspend () -> Unit = {}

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
        zone: ZoneId = ZoneId.systemDefault(),
        canText: Boolean = true,
        scheduleDecisions: (@Composable () -> Unit)? = null,
    ) {
        shown = content
        val saves = Saves(server.graph)
        val undoable = { said: String, back: () -> Unit ->
            pressed += said
            undo = back
        }
        val textAgain: suspend (String) -> Unit = { MessagingRepository(server.graph.api).retry("co_1", it) }
        val payments = PaymentChanger(
            PaymentsRepository(server.graph.api), QuotesRepository(server.graph.api), "co_1", saves, "en", {}, undoable, { readAgain() }, textAgain.takeIf { canText },
        )
        val quotes = QuoteChaser(
            QuotesRepository(server.graph.api), "co_1", saves, "en", {}, undoable, { readAgain() }, textAgain.takeIf { canText },
        )
        val actions = ForYouActions(
            openConversation = { pressed += "conversation $it" },
            askForPayment = { conversation: String, about: PaymentPrefill -> pressed += "ask $conversation ${about.quoteId}" }.takeIf { canText },
            openTask = { pressed += "task $it" },
            openTasks = { pressed += "tasks $it" },
            openCalls = { pressed += "calls" },
            openUnanswered = { pressed += "unanswered" },
            openLeadSources = {},
            completeTask = { pressed += "done ${it.task_id}" },
            finishReminder = { pressed += "reminded ${it.conversation_id}" },
            answerSpamReview = { id, notSpam -> pressed += "$id $notSpam" },
            pickReportDays = {},
            payments = payments,
            quotes = quotes,
        )
        compose.setContent {
            CompositionLocalProvider(
                LocalAppLocale provides locale,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
                LocalWorkspaceZone provides zone,
            ) {
                LoonextTheme(darkTheme = dark) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        val arrangement = PageArrangement(layout, hidden, locale, { next, _ -> layout = next }, { hidden = it })
                        if (arranging) ArrangeSheet(arrangement, failed = false, onClose = { arranging = false })
                        ForYouPage(
                            content = shown,
                            actions = actions,
                            arrangement = arrangement,
                            oneLine = line != null,
                            scheduleDecisions = scheduleDecisions,
                            header = {
                                ForYouHeader(
                                    unread = true,
                                    onOpenNotifications = {},
                                    lines = if (withLines) lines else emptyList(),
                                    line = lines.firstOrNull { it.id != null && it.id == line },
                                    onLine = { line = it },
                                    onArrange = { arranging = true },
                                )
                            },
                        )
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun waitForSent(call: String) = compose.waitUntil(10_000) { server.sent.any { it.startsWith(call) } }
    private fun press(text: String) = compose.onNodeWithText(text).performClick()
    private fun scrollTo(text: String) = compose.onNode(hasScrollAction()).performScrollToNode(hasText(text))
    private fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().boundsInRoot.top
    private fun assertShown(text: String) = compose.onNodeWithText(text).assertExists()
    private fun assertGone(text: String) = compose.onNodeWithText(text).assertDoesNotExist()

    @Test
    fun `the list leads with what went wrong, and the rest is one press away`() {
        val day = fullDay()
        val texted = day.forYou.waiting_on_you.first()
        val others = (7..9).map { texted.copy(conversation_id = "c$it", contact = null, last_message_at = "2026-01-0${10 - it}T09:00:00Z") }
        open(day.copy(forYou = day.forYou.copy(waiting_on_you = listOf(texted) + others)))
        assertShown("Text not delivered")
        assertShown("New lead")
        assertShown("Send Dana the estimate")
        assertShown("Chase the deck quote")
        assertShown("Maria Alvarez")
        assertGone("Unknown")
        scrollTo("Show all 9")
        press("Show all 9")
        scrollTo("Unknown")
        compose.onAllNodesWithText("Unknown")[2].performClick()
        assertEquals(listOf("conversation c9"), pressed)
    }

    @Test
    fun `a visit is on the business's clock, and says so on a phone elsewhere`() = onAPhoneIn("America/Vancouver") {
        val toronto = ZoneId.of("America/Toronto")
        val nine = ZonedDateTime.now(toronto).plusDays(3).withHour(9)
        open(fullDay(ZonedDateTime.now(toronto)), zone = toronto)
        scrollTo("My other tasks")
        press("My other tasks")
        val visit = "9:00 AM ${TimestampFormat.zoneSign(nine, "en")}"
        compose.onNode(hasScrollAction()).performScrollToNode(hasContentDescription(visit, substring = true))
        compose.keepPicture("for-you-elsewhere")
    }

    @Test
    fun `jobs changed in a calendar say so on their line, and open there`() {
        val rows = listOf(
            changed("1", "Furnace tune-up", "conflict"),
            changed("2", "Fit the new pump", "event_removed"),
            changed("3", "Paint the hallway", "refused", refusal = "all_day"),
        )
        open(scheduleDecisions = { ScheduleDecisionsCard(rows, onResolve = { _, _ -> }, onOpenTask = {}) })
        scrollTo("Reminders stopped")
        compose.keepPicture("for-you-calendar-changes")
        press("Changed in your calendar")
        assertGone("Reminders stopped")
        scrollTo("Fit the new pump")
        press("Fit the new pump")
        scrollTo("It moved")
        compose.keepPicture("for-you-calendar-changes-open")
    }

    @Test
    fun `the two reports open once, and show all they have`() {
        open()
        scrollTo("Response time")
        press("Response time")
        scrollTo("(415) 556-0189")
        assertShown("Down from 3 hr when you started")
        assertShown("2 new customers nobody answered")
        compose.keepPicture("for-you-response-time")
        press("Ella Novak")
        assertEquals(listOf("conversation c20"), pressed)
        scrollTo("Satisfaction")
        press("Satisfaction")
        scrollTo("2 stars")
        assertGone("3 stars")
        compose.keepPicture("for-you-satisfaction")
    }

    @Test
    fun `past the customers it names, the rest are in the inbox`() {
        val day = fullDay()
        val report = checkNotNull(day.responseTime)
        val one = report.unanswered_customers.first()
        val named = List(9) { one.copy(conversation_id = "u$it", contact = one.contact.copy(name = "Customer $it")) }
        open(day.copy(responseTime = report.copy(unanswered = 11, unanswered_customers = named)))
        scrollTo("Response time")
        press("Response time")
        scrollTo("Show all 9")
        assertGone("Customer 5")
        press("Show all 9")
        scrollTo("2 more in your inbox")
        assertShown("Customer 8")
        press("2 more in your inbox")
        assertEquals(listOf("unanswered"), pressed)
    }

    @Test
    fun `quotes won says whose they were, and why one was lost`() {
        open()
        scrollTo("Quotes won")
        press("Quotes won")
        scrollTo("Went with somebody cheaper")
        scrollTo("New water heater")
        press("June Park")
        assertEquals(listOf("conversation q2"), pressed)
    }

    @Test
    fun `a reminder that is dealt with is ticked off`() {
        open()
        compose.onNodeWithContentDescription("Clear the reminder about Priya Natarajan").performClick()
        assertEquals(listOf("reminded c2"), pressed)
    }

    /** The day of [fullDay], and Leo rang and got nobody. */
    private fun dayWithMissedCall(): ForYouContent {
        val day = fullDay()
        val triage = checkNotNull(day.forYou.triage)
        val called = triage.conversations.first().copy(
            conversation_id = "c9",
            status = "open",
            contact = ContactSummary("p9", "Leo Martin", "+14155560155"),
            missed_call = ForYouMissedCall(Instant.now().minus(40, ChronoUnit.MINUTES).toString()),
        )
        val queue = triage.copy(conversations = triage.conversations + called)
        return day.copy(forYou = day.forYou.copy(triage = queue, has_teammates = true))
    }

    @Test
    fun `a customer whose call nobody took is in the list, by when they called`() {
        open(dayWithMissedCall())
        assertShown("Missed call")
        assertShown("Unassigned")
        assertTrue(top("Leo Martin") < top("Maria Alvarez"))
        shoot("for-you-missed-call")
    }

    /** Tomorrow and the day after, one of which this customer answered with. */
    private fun offer(conversation: String, picked: Int?): VisitOffer {
        val eight = ZonedDateTime.now().withHour(8).withMinute(0)
        val times = listOf(eight.plusDays(1), eight.plusDays(2)).map { OfferedSpan(it.toInstant().toString(), it.plusHours(2).toInstant().toString()) }
        return VisitOffer("o-$conversation", "t-$conversation", conversation, times, picked)
    }

    @Test
    fun `a customer who answered with a time says which, and nothing else changes`() {
        val day = dayWithMissedCall()
        // Leo picked one too, and rang after that.
        open(day.copy(offers = listOf(offer("c3", picked = 1), offer("c4", picked = null), offer("c9", picked = 1))))
        assertShown("They picked tomorrow 8 AM, not booked yet")
        assertGone("Sounds good. One more thing, the upstairs bathroom faucet has really low pressure")
        assertShown("Hey do you guys do tankless installs? Ballpark for a 2 bath house?")
        assertShown("Missed call")
        shoot("for-you-picked")
    }

    private fun dayWithSomebodyOff(customer: String, assignee: String): ForYouContent {
        val day = fullDay()
        val maria = day.forYou.waiting_on_you.first { it.contact?.name == "Maria Alvarez" }
        val theirs = ForYouCovering(
            "c10", "open", ContactSummary("p10", customer, "+14155560156"), assignee,
            Instant.now().minus(25, ChronoUnit.MINUTES).toString(),
            maria.last_message?.copy(body = "Is somebody still coming today?"),
        )
        return day.copy(forYou = day.forYou.copy(covering = listOf(theirs)))
    }

    @Test
    fun `a customer of somebody who is off says whose they are`() {
        open(dayWithSomebodyOff("Omar Haddad", "Sam Rivera"))
        assertShown("Omar Haddad")
        assertShown("Sam is off")
        shoot("for-you-off-today")
    }

    @Test
    fun `long names in French keep the customer's in sight`() {
        open(dayWithSomebodyOff("Marie-Christine Thibodeau-Lafleur", "Alexandre Beauchemin"), dark = true, locale = "fr-CA")
        assertShown("Alexandre est en congé")
        shoot("for-you-off-today-long")
        val name = compose.onNodeWithText("Marie-Christine Thibodeau-Lafleur", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val off = compose.onNodeWithText("Alexandre est en congé", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertTrue("who is off goes under the name instead of cutting it", off.top >= name.bottom)
    }

    @Test
    fun `large text puts who is off under the name`() {
        open(dayWithSomebodyOff("Marie-Christine Thibodeau-Lafleur", "Alexandre Beauchemin"), locale = "fr-CA", fontScale = 1.6f)
        scrollTo("Marie-Christine Thibodeau-Lafleur")
        shoot("for-you-off-today-large")
    }

    @Test
    fun `a row names the colleague who sent the last text, and says You only to the reader`() {
        val day = fullDay()
        val row = day.forYou.waiting_on_you.first()
        fun sent(id: String, body: String, by: String?) = row.copy(
            conversation_id = id, last_message = row.last_message!!.copy(direction = "outbound", body = body, sent_by_name = by),
        )
        open(day.copy(forYou = day.forYou.copy(text_alerts = emptyList(), waiting_on_you = listOf(
            sent("s1", "On my way", "Sam Rivera"), sent("s2", "Parts are here", ""), sent("s3", "See you then", null),
        ))))
        assertShown("Sam: On my way")
        assertShown("Teammate: Parts are here")
        assertShown("You: See you then")
    }

    @Test
    fun `a customer whose last text never arrived says so instead of the text`() {
        val day = fullDay()
        val maria = day.forYou.waiting_on_you.first { it.contact?.name == "Maria Alvarez" }
        val said = maria.last_message!!.copy(direction = "outbound", body = "Your quote is still open", failed = true)
        open(day.copy(forYou = day.forYou.copy(text_alerts = emptyList(), waiting_on_you = listOf(maria.copy(last_message = said)))))
        assertShown("Maria Alvarez")
        assertShown("Text not delivered")
        assertGone("You: Your quote is still open")
        compose.keepPicture("for you, last text lost")
    }

    @Test
    fun `a customer who doesn't know about a change opens the conversation with the text in it`() {
        val day = fullDay()
        val untold = TextOffer("s1", "t3", "c8", "Your appointment is now Thursday.", "Ana Whitfield", "+14155550142")
        open(day.copy(forYou = day.forYou.copy(not_told = listOf(untold,
            untold.copy(id = "s2", conversation_id = "c9", recipient = "Ben Ortiz", opted_out = true)))))
        assertShown("Doesn’t know about the change")
        assertShown("Opted out, doesn’t know about the change")
        shoot("for-you-not-told")
        compose.onNodeWithText("Ana Whitfield").performClick()
        assertEquals("conversation c8", pressed.last())
    }

    @Test
    fun `a dispute is on top, with until when to answer`() {
        val day = fullDay()
        val by = ZonedDateTime.now().plusDays(9)
        val maria = ContactSummary("p9", "Maria Alvarez", "+14155560111")
        open(day.copy(forYou = day.forYou.copy(disputes = listOf(ForYouDispute("c9", by.toInstant().toString(), maria)))))
        val said = TimestampFormat.shortDate(by.toLocalDate(), "en").replace(' ', '\u00A0')
        shoot("for-you-dispute")
        compose.onNodeWithText("Disputed, answer by $said").performClick()
        assertEquals("conversation c9", pressed.last())
    }

    @Test
    fun `a missed call in the list is left out of the recent calls`() {
        val shown = { day: ForYouContent -> day.callsToShow().map { it.call.id } }
        assertEquals(listOf("k1", "k2", "k3", "k4"), shown(fullDay()))
        assertEquals(listOf("k1", "k3", "k4"), shown(dayWithMissedCall()))
        val many = List(9) { fullDay().recentCalls.first().copy(id = "n$it") }
        assertEquals(5, shown(fullDay().copy(recentCalls = many)).size)
    }

    @Test
    fun `the recent calls read like Calls, one row for a caller who kept ringing`() {
        val day = fullDay()
        val optedOut = day.recentCalls.first().copy(id = "k5", contact_name = "Ana Reyes", opted_out = true)
        val blocked = day.recentCalls[1].copy(id = "k6", caller_e164 = "+14155560188", contact_name = null, conversation_id = null)
        open(day.copy(recentCalls = listOf(blocked, optedOut) + day.recentCalls.filter { it.id != "k1" && it.id != "k3" }, blockedPhones = setOf("+14155560188")))
        press("Recent calls")
        assertShown("Missed 2 times")
        assertShown("New voicemail")
        assertShown("Opted out")
        assertShown("Blocked")
        shoot("for-you-recent-calls")
    }

    @Test
    fun `a line says how much is there and what is late, and opens where it stands`() {
        open()
        assertShown("Where your customers come from")
        assertGone("Swap the kitchen faucet")
        assertShown("1 overdue")
        press("Unassigned tasks")
        press("Swap the kitchen faucet")
        assertEquals(listOf("task t5"), pressed)
        assertGone("1 overdue")
        press("Unassigned tasks")
        assertGone("Swap the kitchen faucet")
    }

    @Test
    fun `what somebody owes is in the line, and a row says what to do about it`() {
        open()
        assertShown("$1,835")
        press("Quotes to follow up")
        scrollTo("Ada Bell")
        press("Ada Bell")
        press("Send a reminder")
        waitForSent("POST /v1/quotes/q2/remind")
        // Reminded already, so what's left is their answer.
        press("Tom Reyes")
        assertGone("Send a reminder")
        press("Open the conversation")
        assertEquals(listOf("conversation c-q3"), pressed)
    }

    @Test
    fun `a quote that never arrived is sent again from its row`() {
        open()
        compose.keepPicture("for you, one not delivered")
        assertShown("1 not delivered")
        press("Quotes to follow up")
        assertGone("1 not delivered")
        scrollTo("Nina Cole")
        assertShown("Not delivered")
        assertTrue(top("Nina Cole") < top("Ada Bell"))
        press("Nina Cole")
        // They never got it, so there is nothing to remind them of.
        assertGone("Send a reminder")
        compose.keepPicture("for you, send again")
        press("Send again")
        waitForSent("POST /v1/messages/m4/retry")
    }

    @Test
    fun `a quote sent again says so until the list is read again`() {
        val list = CompletableDeferred<Unit>()
        readAgain = { list.await(); shown = shown.copy(quotes = shown.quotes.map { it.copy(failed_text = null) }) }
        open()
        press("Quotes to follow up")
        scrollTo("Nina Cole")
        press("Nina Cole")
        press("Send again")
        waitForSent("POST /v1/messages/m4/retry")
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Sending…").fetchSemanticsNodes().isNotEmpty() }
        assertGone("Not delivered")
        // A second press can't send it twice.
        compose.onNodeWithText("Nina Cole").assertIsNotEnabled()
        compose.keepPicture("for you, sending again")
        list.complete(Unit)
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Sending…").fetchSemanticsNodes().isEmpty() }
        assertGone("Not delivered")
        compose.keepPicture("for you, sent again")
    }

    @Test
    fun `money asked for again says so until the list is read again`() {
        val day = fullDay()
        val list = CompletableDeferred<Unit>()
        val owed = day.moneyOwed!!
        val lost = owed.data.first().copy(failed_text = FailedText("m1", send_again = true))
        readAgain = { list.await(); shown = day }
        open(day.copy(moneyOwed = owed.copy(data = listOf(lost) + owed.data.drop(1))))
        press("Money you're owed")
        scrollTo("Water heater, second half")
        press("Water heater, second half")
        press("Send again")
        waitForSent("POST /v1/messages/m1/retry")
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Sending…").fetchSemanticsNodes().isNotEmpty() }
        compose.keepPicture("for you, asking again")
        list.complete(Unit)
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Sending…").fetchSemanticsNodes().isEmpty() }
        assertGone("Not delivered")
        compose.keepPicture("for you, asked again")
    }

    @Test
    fun `a yes heard on the phone is noted from the row, and taken back`() {
        open()
        press("Quotes to follow up")
        scrollTo("Ada Bell")
        press("Ada Bell")
        press("They said yes")
        waitForSent("POST /v1/quotes/q2/accept")
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            pressed.isNotEmpty()
        }
        assertEquals(listOf("Ada Bell said yes"), pressed)
        undo()
        waitForSent("POST /v1/quotes/q2/undo-acceptance")
    }

    @Test
    fun `a yes to one of several prices asks which one first`() {
        open()
        press("Quotes to follow up")
        scrollTo("New deck boards")
        press("New deck boards")
        press("They said yes")
        assertShown("Which price did they say yes to?")
        assertShown("Priya Natarajan, New deck boards")
        compose.keepPicture("for you, which price")
        press("Cedar")
        press("They said yes")
        waitForSent("POST /v1/quotes/q1/accept")
        assertTrue(server.sent.single { "q1/accept" in it }.endsWith("""{"option":1}"""))
        assertGone("Which price did they say yes to?")
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            pressed.isNotEmpty()
        }
        assertEquals(listOf("Priya Natarajan said yes"), pressed)
    }

    @Test
    fun `money somebody was never asked for is asked again from its row`() {
        val day = fullDay()
        val owed = day.moneyOwed!!
        val undelivered = owed.data.first().copy(failed_text = FailedText("m1", send_again = true))
        open(day.copy(moneyOwed = owed.copy(data = listOf(undelivered))))
        press("Money you're owed")
        scrollTo("Water heater, second half")
        press("Water heater, second half")
        assertGone("Send a reminder")
        press("Send again")
        waitForSent("POST /v1/messages/m1/retry")
    }

    @Test
    fun `a reminder that never arrived says so on its row`() {
        val day = fullDay()
        val lost = FailedText("m1", send_again = true, reminder = true)
        val owed = day.moneyOwed!!
        open(
            day.copy(
                quotes = day.quotes.map { if (it.id == "q2") it.copy(failed_text = lost) else it.copy(failed_text = null) },
                moneyOwed = owed.copy(data = listOf(owed.data.first().copy(failed_text = lost)) + owed.data.drop(1)),
            ),
        )
        press("Money you're owed")
        press("Quotes to follow up")
        scrollTo("Ada Bell")
        assertEquals(2, compose.onAllNodesWithText("Reminder not delivered").fetchSemanticsNodes().size)
        compose.keepPicture("for you, reminder lost")
        press("Ada Bell")
        assertGone("Send a reminder")
        press("Send again")
        waitForSent("POST /v1/messages/m1/retry")
    }

    @Test
    fun `somebody who can't text isn't offered to send again`() {
        val day = fullDay()
        open(day.copy(quotes = day.quotes.map { it.copy(allowed_actions = emptyList()) }), canText = false)
        press("Quotes to follow up")
        scrollTo("Nina Cole")
        press("Nina Cole")
        assertEquals(listOf("conversation c-q4"), pressed)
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
        assertShown("No texts or tasks waiting for you")
        assertGone("Unassigned tasks")
        assertGone("Recent calls")
    }

    @Test
    fun `a month nobody came from anywhere has no line`() {
        open(fullDay().copy(leadSources = LeadSourceReport()))
        assertShown("Recent calls")
        assertGone("Where your customers come from")
    }

    @Test
    fun `more customers waiting than were sent leads to the inbox`() {
        val day = fullDay()
        val totals = day.forYou.totals!!.copy(waiting_on_you = 31, triage_tasks = 40)
        open(day.copy(forYou = day.forYou.copy(totals = totals)))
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

    private fun arrange() {
        open(withLines = false)
        compose.onNodeWithContentDescription("Arrange this page").performClick()
        compose.waitForIdle()
    }

    /** Opens the choice beside a panel, and picks from it. */
    private fun show(panel: String, now: String, next: String) {
        compose.onNodeWithContentDescription("How $panel shows: $now").performScrollTo().performClick()
        compose.onNode(hasText(next) and hasAnyAncestor(isPopup())).performClick()
        compose.waitForIdle()
    }

    @Test
    fun `a panel can stay open, be hidden and come back`() {
        arrange()
        show("Recent calls", "One line", "Open")
        assertEquals(DashboardLayouts.OPEN, layout!!.panels.first { it.id == "recent_calls" }.size)
        show("Response time", "One line", "Hidden")
        assertEquals(listOf("response_time"), hidden)
        show("Response time", "Hidden", "One line")
        assertEquals(emptyList<String>(), hidden)
        assertEquals("response_time", layout!!.panels.last().id)
        press("Reset to default")
        assertEquals(null, layout)
    }

    @Test
    fun `a panel dragged past the next one takes its place`() {
        arrange()
        compose.onNodeWithContentDescription("Move Unassigned tasks").performTouchInput {
            down(center)
            repeat(6) { moveBy(Offset(0f, 12.dp.toPx())) }
            up()
        }
        compose.waitForIdle()
        assertEquals(listOf("tasks", "unassigned", "money_owed"), layout!!.panels.take(3).map { it.id })
    }

    @Test
    fun `a panel moves without dragging it, past one that is hidden`() {
        layout = DashboardLayout(listOf("unassigned", "pipeline", "tasks").map { LayoutEntry(it, DashboardLayouts.LINE) })
        hidden = listOf("pipeline")
        arrange()
        compose.onNodeWithContentDescription("Move My other tasks").performClick()
        compose.onNodeWithText("Move down").assertDoesNotExist()
        compose.onNodeWithText("Move up").performClick()
        assertEquals(listOf("tasks", "unassigned", "pipeline"), layout!!.panels.map { it.id })
    }

    @Test
    fun `one kept open stands where it was put, between the lines`() {
        layout = DashboardLayout(
            listOf("unassigned" to DashboardLayouts.LINE, "recent_calls" to DashboardLayouts.OPEN, "tasks" to DashboardLayouts.LINE)
                .map { LayoutEntry(it.first, it.second) },
        )
        open(fullDay().copy(recentCalls = fullDay().recentCalls.take(1)))
        fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y
        assertTrue(top("Unassigned tasks") < top("View all calls"))
        assertTrue(top("View all calls") < top("My other tasks"))
    }

    private fun shoot(name: String) {
        val dir = File("build/screenshots/evidence").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    /** With the sheet or menu that is over it. */
    private fun shootAll(name: String) {
        val dir = File("build/screenshots/evidence").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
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
    @Config(qualifiers = "w320dp-h1500dp-xhdpi")
    fun `at large text the rating's words go under the figure`() {
        open(fontScale = 2f)
        scrollTo("Satisfaction")
        press("Satisfaction")
        scrollTo("out of 5, from 12 answers")
        shoot("for-you-large-text-rating")
    }

    @Test
    @Config(qualifiers = "w390dp-h1700dp-xhdpi")
    fun `picture of lines opened`() {
        open(dayWithMissedCall())
        press("Unassigned tasks")
        press("My other tasks")
        press("Money you're owed")
        press("Quotes to follow up")
        press("Recent calls")
        shoot("for-you-opened")
    }

    @Test
    fun `picture of the figures opened`() {
        open(dayWithMissedCall())
        listOf("Quotes won", "Where your customers come from").forEach { compose.onNodeWithText(it).performScrollTo().performClick() }
        shoot("for-you-figures")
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
        arranging = true
        open()
        shootAll("for-you-arrange")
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
    fun `picture of a payment pressed`() = pressAPayment(dark = false, "for-you-payment")

    @Test
    fun `picture of a payment pressed in the dark`() = pressAPayment(dark = true, "for-you-payment-dark")

    private fun pressAPayment(dark: Boolean, name: String) {
        open(dark = dark)
        press("Money you're owed")
        scrollTo("Water heater, second half")
        press("Water heater, second half")
        compose.waitForIdle()
        shootAll(name)
    }

    @Test
    fun `picture of the page options`() {
        open()
        compose.onNodeWithContentDescription("Page options").performClick()
        compose.waitForIdle()
        shootAll("for-you-options")
    }
}
