package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

private const val PREVIEW = "POST /v1/visit-offers/preview"
private const val OFFER = "POST /v1/visit-offers"
private const val QUESTION = "Hi Maria, it's Brightside Plumbing. Which time works for you?"

/** A customer is texted times to pick from, and what the task says until they have (D277). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1400dp-xhdpi")
class OfferTimesTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val today = LocalDate.now()
    private val days = (0L until 14).map { mondayOf(today.plusDays(1)).plusDays(it).toString() }

    private fun time(inDays: Long, start: String, end: String, busy: Boolean = false) =
        ShownTime(today.plusDays(inDays).toString(), start, end, busy)

    private val first = time(1, "08:00", "10:00")
    private val second = time(2, "13:00", "15:00")
    private val third = time(3, "08:00", "10:00")

    private val clock = DateTimeFormatter.ofPattern("EEE, MMM d 'at' h:mm a", Locale.US)

    /** As the server writes it. */
    private fun line(number: Int, time: ShownTime) = "$number: ${LocalDate.parse(time.date).atTime(LocalTime.parse(time.start)).format(clock)}"

    private fun preview(vararg times: ShownTime) = OfferPreview(
        assignee_ids = listOf("usr_2"),
        times = times.toList(),
        text = (listOf(QUESTION) + times.mapIndexed { index, time -> line(index + 1, time) }).joinToString("\n"),
    )

    private fun answers(vararg times: ShownTime) = server.answer(PREVIEW, Json.encodeToString(preview(*times)))

    @Before
    fun plan() = plan(due = null)

    private fun plan(due: String?) {
        val open = days.associateWith { PlannerDay(off = false, start = "08:00", end = "17:00", free = "08:00") }
        val week = PlannerWeek(
            today = today.toString(),
            days = days,
            people = listOf(PlannerPerson("usr_1", "Jordan", days = open), PlannerPerson("usr_2", "Sam", days = open)),
            tasks = listOf(
                PlannerTask("t1", "Swap the water heater", due = due, assignee_ids = listOf("usr_2"), customer_text = CustomerText("Maria")),
            ),
            bookings = emptyList(),
        )
        server.answer("GET /v1/planner", Json.encodeToString(week))
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        server.answer(OFFER, """{"id":"o1","message_id":"m1"}""")
        answers(first, second, third)
    }

    private fun show() {
        server.task = TaskTestServer.task("Swap the water heater", """"assignee_ids":["usr_2"]""")
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalWorkspaceZone provides ZoneId.systemDefault()) {
                    Column {
                        TaskDetailScreen(
                            graph = server.graph,
                            mutations = TaskMutations(server.graph.api),
                            companyId = "co_1",
                            me = previewMe(),
                            taskId = "t1",
                            onBack = {},
                            onOpenConversation = { _, _ -> },
                            onOpenContact = {},
                            modifier = Modifier.weight(1f),
                        )
                        TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                    }
                }
            }
        }
        waitFor("Swap the water heater")
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun shows(words: String) = compose.onAllNodesWithText(words, substring = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(words: String) = waitUntil { shows(words) }

    private fun press(words: String) {
        waitUntil { compose.onAllNodes(hasText(words) and hasClickAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasText(words) and hasClickAction()).performClick()
    }

    private fun inSheet(words: String): SemanticsNodeInteraction =
        compose.onNode(hasText(words) and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet")))

    private fun openForm() {
        show()
        press("Book a time")
        waitFor("Let them pick")
    }

    private fun openOffer() {
        openForm()
        inSheet("Let them pick").performClick()
        waitFor(QUESTION)
    }

    private fun canSend() = waitUntil { runCatching { inSheet("Text Maria").assertIsEnabled() }.isSuccess }

    private fun sent(route: String): List<JsonObject> =
        server.sent.filter { it.startsWith("$route {") }.map { Json.parseToJsonElement(it.removePrefix("$route ")).jsonObject }

    private fun JsonObject.dates() = getValue("times").jsonArray.map { it.jsonObject.getValue("date").jsonPrimitive.content }

    @Test
    fun `the text is shown as they get it, and sent as it was read`() {
        openOffer()
        for (words in listOf("Let Maria pick a time", line(1, first), line(2, second), line(3, third), "Their answer books the visit, and they get a text that says so.")) {
            assertTrue(words, shows(words))
        }
        assertFalse("only free ones are suggested", shows("Not free then"))
        assertFalse("three are the most", shows("Add a time"))
        assertFalse("the server suggests them", "times" in sent(PREVIEW).single().filterValues { it != JsonNull })
        canSend()
        inSheet("Text Maria").performClick()
        waitFor("Sent to Maria.")
        val body = sent(OFFER).single()
        assertEquals(JsonPrimitive(preview(first, second, third).text), body["text"])
        assertEquals(Json.parseToJsonElement(Json.encodeToString(listOf(first, second, third))), body["times"])
        assertFalse("the form is gone", shows("Let them pick"))
    }

    @Test
    fun `pressing twice sends one text`() {
        openOffer()
        canSend()
        inSheet("Text Maria").performSemanticsAction(SemanticsActions.OnClick) { it(); it() }
        waitFor("Sent to Maria.")
        assertEquals(1, sent(OFFER).size)
    }

    @Test
    fun `a text that may have gone is sent again under the same id`() {
        server.answers[OFFER] = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"It broke."}}""")
        openOffer()
        canSend()
        inSheet("Text Maria").performClick()
        waitUntil { sent(OFFER).size == 1 }
        canSend()
        server.answer(OFFER, """{"id":"o1","message_id":"m1"}""")
        inSheet("Text Maria").performClick()
        waitFor("Sent to Maria.")
        assertEquals(1, sent(OFFER).map { it["id"] }.distinct().size)
    }

    @Test
    fun `when a time was just taken the times are looked at again, and the next is a new offer`() {
        server.answers[OFFER] = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"Somebody was just booked at one of these times."}}""")
        openOffer()
        canSend()
        val fresh = time(4, "09:00", "11:00")
        answers(first, third, fresh)
        inSheet("Text Maria").performClick()
        waitFor(line(3, fresh))
        server.answer(OFFER, """{"id":"o2","message_id":"m2"}""")
        canSend()
        inSheet("Text Maria").performClick()
        waitFor("Sent to Maria.")
        val (turnedDown, went) = sent(OFFER)
        assertNotEquals(turnedDown["id"], went["id"])
        assertEquals(listOf(first, third, fresh).map { it.date }, went.dates())
    }

    @Test
    fun `a line opens to take that time out, and two are the fewest`() {
        openOffer()
        inSheet(line(2, second)).performClick()
        waitFor("Remove this time")
        answers(first, third)
        inSheet("Remove this time").performScrollTo().performClick()
        waitFor(line(2, third))
        assertEquals(listOf(first.date, third.date), sent(PREVIEW).last().dates())
        inSheet(line(1, first)).performClick()
        waitUntil { compose.onAllNodes(hasContentDescription("From", substring = true)).fetchSemanticsNodes().isNotEmpty() }
        assertFalse(shows("Remove this time"))

        val added = third.copy(date = today.plusDays(4).toString())
        answers(first, third, added.copy(busy = true))
        inSheet("Add a time").performScrollTo().performClick()
        waitFor(line(3, added))
        waitFor("Remove this time")
        assertEquals("only the time somebody can't make", 1, compose.onAllNodesWithText("Not free then").fetchSemanticsNodes().size)
        // The customer can still be asked about it.
        canSend()
    }

    @Test
    fun `a time after the day the task is due says so`() {
        plan(due = second.date)
        answers(first, second, third)
        openOffer()
        val day = TimestampFormat.weekdayDate(LocalDate.parse(second.date), false, "en")
        assertEquals("only the third", 1, compose.onAllNodesWithText("After its due date, $day").fetchSemanticsNodes().size)
        canSend()
    }

    @Test
    fun `nothing is sent until the text is written for these times`() {
        openOffer()
        server.answers[PREVIEW] = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"It broke."}}""")
        inSheet(line(2, second)).performClick()
        waitFor("Remove this time")
        inSheet("Remove this time").performScrollTo().performClick()
        waitFor("Try again")
        inSheet("Text Maria").assertIsNotEnabled()
        answers(first, third)
        inSheet("Try again").performScrollTo().performClick()
        waitFor(line(2, third))
        canSend()
    }

    @Test
    fun `the days that were chosen are the ones offered`() {
        openForm()
        val more = days.filter { it > today.plusDays(1).toString() }.take(2)
        fun day(date: String) = hasContentDescription(TimestampFormat.fullDay(LocalDate.parse(date), "en"))
        val chosen = days.filter { compose.onAllNodes(day(it) and isSelected()).fetchSemanticsNodes().isNotEmpty() }
        val other = more.first { it !in chosen }
        compose.onNode(day(other)).performScrollTo().performClick()
        inSheet("Let them pick").performClick()
        waitUntil { sent(PREVIEW).isNotEmpty() }
        assertEquals((chosen + other).sorted(), sent(PREVIEW).first().dates())
    }

    @Test
    fun `Back goes to the form, by its button and the phone's`() {
        openOffer()
        inSheet("Back").performClick()
        waitFor("Let them pick")
        inSheet("Let them pick").performClick()
        waitFor(QUESTION)
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        waitFor("Let them pick")
        assertTrue(sent(OFFER).isEmpty())
    }

    // On the task

    private val at9 = ZonedDateTime.now().plusDays(1).withHour(9).withMinute(0).withSecond(0).withNano(0)

    private fun offers(picked: String = "null", more: String = ""): String {
        val times = (0L until 3).joinToString(",") { day -> """{"starts_at":"${at9.plusDays(day).toInstant()}","ends_at":"${at9.plusDays(day).plusHours(2).toInstant()}"}""" }
        return """{"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","title":"Swap the water heater","customer":"Maria","times":[$times],
            "assignee_ids":["usr_2"],"expires_at":"${at9.plusDays(9).toInstant()}","picked":$picked$more}]}"""
    }

    @Test
    fun `the task says which times are out, and stops waiting once that is confirmed`() {
        server.answer("GET /v1/visit-offers", offers())
        show()
        waitFor("Waiting for them to pick")
        waitFor("Tomorrow 9 AM, ")
        compose.onNodeWithContentDescription("Stop waiting").performClick()
        waitFor("Stop waiting for an answer?")
        assertTrue(server.sent.isEmpty())
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        press("Stop waiting")
        waitUntil { !shows("Waiting for them to pick") }
        assertEquals(listOf("DELETE /v1/visit-offers/o1"), server.sent.toList())
    }

    @Test
    fun `the time they picked is booked with one press`() {
        server.answer("GET /v1/visit-offers", offers(picked = "1"))
        server.answer("POST /v1/visit-offers/o1/book", """{"task_id":"t1","starts_at":"${at9.toInstant()}","clash":null}""")
        show()
        waitFor("They picked tomorrow 9 AM")
        assertFalse(shows("Waiting for them to pick"))
        // An older server doesn't say.
        assertFalse(shows("Not free then"))
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        press("Book it")
        waitFor("Booked.")
        waitUntil { !shows("They picked") }
        assertEquals(listOf("POST /v1/visit-offers/o1/book {}"), server.sent.toList())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `nobody texts them that it is booked before somebody presses Send`() {
        server.answer("GET /v1/visit-offers", offers(picked = "1"))
        server.answer(
            "POST /v1/visit-offers/o1/book",
            """{"task_id":"t1","starts_at":"${at9.toInstant()}","offers":[{"id":"s1","task_id":"t1","conversation_id":"c1",
                "body":"You're booked for tomorrow 9 AM.","recipient":"Maria","phone_e164":"+14155550142","sends_at":null}]}""",
        )
        show()
        waitFor("They picked tomorrow 9 AM")
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        server.task = TaskTestServer.task("Swap the water heater", """"assignee_ids":["usr_2"],"scheduled_at":"${at9.toInstant()}","confirmed_at":"${at9.minusDays(1).toInstant()}"""")
        press("Book it")
        waitFor("Text Maria about it?")
        waitFor("Booked tomorrow 9 AM")
        assertFalse(shows("They picked"))
        assertFalse("the question says it all", shows("Booked."))
        compose.keepPicture("offer-asks")
        assertEquals(listOf("POST /v1/visit-offers/o1/book {}"), server.sent.toList())
    }

    @Test
    fun `a time that isn't free any more says so, and another one can be booked`() {
        server.answer("GET /v1/visit-offers", offers(picked = "1", more = ""","clash":true"""))
        show()
        waitFor("They picked tomorrow 9 AM")
        waitFor("Not free then")
        assertFalse(shows("Book it"))
        compose.onNode(hasText("Book a time") and hasClickAction()).assertIsEnabled()
    }
}
