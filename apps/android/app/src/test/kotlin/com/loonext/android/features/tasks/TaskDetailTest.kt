package com.loonext.android.features.tasks

import android.content.Intent
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.requestFocus
import androidx.core.content.IntentCompat
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.realtime.RealtimeEvent
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.onAPhoneIn
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import java.util.TimeZone
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What a task's own screen shows, asks and saves. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1400dp-xhdpi")
class TaskDetailTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()

    private fun show(vararg fields: String, waitFor: String = "Fix the sink", zone: ZoneId = ZoneId.systemDefault(), role: String = "owner") {
        server.task = TaskTestServer.task("Fix the sink", *fields)
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalWorkspaceZone provides zone) {
                    Column {
                        TaskDetailScreen(
                            graph = server.graph,
                            mutations = TaskMutations(server.graph.api),
                            companyId = "co_1",
                            me = previewMe(role),
                            taskId = "t1",
                            onBack = { opened += "back" },
                            onOpenConversation = { id, message -> opened += "conversation $id $message" },
                            onAskForPayment = { id, about -> opened += "ask $id ${about.quoteId ?: "${about.taskId} ${about.description}"}" },
                            onOpenContact = { opened += "customer $it" },
                            onOpenTask = { opened += "task $it" },
                            modifier = Modifier.weight(1f),
                        )
                        TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                    }
                }
            }
        }
        waitForText(waitFor)
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun waitForText(text: String) =
        waitUntil { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

    private fun waitForSent(count: Int = 1) = waitUntil { server.sent.size >= count }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun field(label: String): SemanticsNodeInteraction =
        compose.onNode(hasContentDescription(label) and hasSetTextAction())

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    /** What few tasks need is behind "More". */
    private fun add(detail: String) {
        press("More")
        press(detail)
    }

    private fun menu(action: String) {
        compose.onNodeWithContentDescription("Task actions").performClick()
        press(action)
    }

    private fun refuseWrites() {
        server.refusal = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"It could not be saved."}}""")
    }

    // What is shown

    @Test
    fun `an empty task offers what comes next, and the rest behind More`() {
        show()
        for (offer in listOf("Book a time", "Assign someone", "Repeat", "More")) {
            compose.onAllNodes(hasText(offer) and hasClickAction()).assertCountEquals(1)
        }
        val rest = listOf("Add a due date", "Add a customer", "Add an address", "Add details", "Priority", "Tag")
        for (hidden in rest + listOf("Save", "Normal", "Directions")) assertTrue(hidden, !shows(hidden))
        press("More")
        for (offer in rest) compose.onAllNodes(hasText(offer) and hasClickAction()).assertCountEquals(1)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `someone who can only look reads all of it and is offered nothing`() {
        show(
            """"due_on":"${LocalDate.now().plusDays(1)}","priority":"high","assignee_ids":["usr_2"],"description":"Shut the water off first"""",
            """"labels":[{"id":"g1","name":"Warranty"}],"addr_street":"14 Birch Lane","addr_city":"Napa"""",
            """"repeat":{"kind":"schedule","unit":"month","every":1},"checklist":[{"id":"l1","text":"Buy the trap","done":true}]""",
            role = "read_only",
        )
        for (said in listOf("High", "Shut the water off first", "14 Birch Lane, Napa", "Warranty", "Buy the trap")) waitForText(said)
        for (offer in listOf("Book a time", "Assign someone", "Repeat", "More", "High", "Warranty")) {
            compose.onAllNodes(hasText(offer) and hasClickAction()).assertCountEquals(0)
        }
        compose.onAllNodesWithContentDescription("Mark done").assertCountEquals(0)
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(0)
        // It can still be followed, and the way there is for everybody.
        compose.onAllNodes(hasText("Directions") and hasClickAction()).assertCountEquals(1)
        compose.keepPicture("task-to-read")
        compose.onNodeWithContentDescription("Task actions").performClick()
        assertTrue(shows("Notify me of changes"))
        for (change in listOf("Link a task", "Customer confirmed", "Remove customer")) assertTrue(change, !shows(change))
    }

    @Test
    fun `a set value is said once and takes its button's place`() {
        show(
            """"due_on":"${LocalDate.now().plusDays(1)}","priority":"high","assignee_ids":["usr_1","usr_2"]""",
            """"labels":[{"id":"g1","name":"Warranty"}],"addr_street":"14 Birch Lane","addr_city":"Napa"""",
            """"repeat":{"kind":"schedule","unit":"month","every":1}""",
        )
        // The crew's names come after the task.
        waitForText("You and Sam Okafor")
        for (value in listOf("Due tomorrow", "You and Sam Okafor", "High", "Warranty", "Directions")) {
            compose.onNodeWithText(value).assertExists()
        }
        field("Address").assertTextContains("14 Birch Lane, Napa")
        assertTrue(!shows("Repeat"))
        press("More")
        for (offer in listOf("Priority", "Tag", "Add an address")) assertTrue(offer, !shows(offer))
    }

    @Test
    fun `a booked task has its visit first and doesn't ask for a due date`() {
        show(""""scheduled_at":"${ZonedDateTime.now().plusDays(1).withHour(9).withMinute(0).toInstant()}"""")
        compose.onNodeWithText("Booked tomorrow 9", substring = true).assertExists()
        assertTrue(!shows("Add a due date"))
        assertTrue(!shows("Book a time"))
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a visit and a due time are on the business's clock, whatever the phone's says`() = onAPhoneIn("America/Vancouver") {
        val toronto = ZoneId.of("America/Toronto")
        val nine = ZonedDateTime.now(toronto).plusDays(1).withHour(9).withMinute(0).withSecond(0).withNano(0)
        show(""""assignee_ids":["usr_1"],"scheduled_at":"${nine.toInstant()}","due_at":"${nine.withHour(23).toInstant()}"""", zone = toronto)
        val sign = TimestampFormat.zoneSign(nine, "en")
        compose.onNodeWithText("Booked tomorrow 9 AM $sign").assertExists()
        compose.onNodeWithText("Due tomorrow 11 PM $sign").assertExists()
        compose.keepPicture("task-elsewhere")
        press("Due tomorrow 11 PM $sign")
        compose.onNodeWithText("Eastern Time").assertExists()
        compose.keepPicture("due-elsewhere")
    }

    // Booking

    private val tomorrow = LocalDate.now().plusDays(1)
    private val nine = tomorrow.atTime(9, 0).atZone(ZoneId.systemDefault()).toInstant()

    /** The two weeks around tomorrow, with this task's visits in them. */
    private fun plan(vararg visits: PlannerBooking, offers: List<TextOffer> = emptyList()) {
        val days = (0L until 14).map { mondayOf(tomorrow).plusDays(it).toString() }
        val open = days.associateWith { PlannerDay(off = false, start = "08:00", end = "17:00", free = "08:00") }
        val week = PlannerWeek(
            today = LocalDate.now().toString(),
            days = days,
            people = listOf(PlannerPerson("usr_1", "Jordan", days = open), PlannerPerson("usr_2", "Sam", days = open)),
            tasks = listOf(PlannerTask("t1", "Fix the sink", booked = visits.isNotEmpty(), assignee_ids = listOf("usr_2"), place = listOf("Maria Alvarez", "14 Birch Lane"))),
            bookings = visits.toList(),
        )
        server.answer("GET /v1/planner", Json.encodeToString(week))
        server.answer("PUT /v1/planner/bookings", Json.encodeToString(SavedBookings(week, BookingChange(remove = listOf("undo-this")), offers = offers)))
    }

    private fun inSheet(text: String) = compose.onNode(hasText(text) and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet")))

    private fun lastChange(): BookingChange {
        assertTrue(server.sent.last(), server.sent.last().startsWith("PUT /v1/planner/bookings"))
        return Json { ignoreUnknownKeys = true }.decodeFromString(server.sent.last().substringAfter("bookings "))
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
    fun `a customer without a name is their number`() {
        show(
            """"contact":{"id":"c1","name":null,"phone_e164":"+16135550177"},"conversation_id":"th1","message_id":"m1"""",
            """"source":{"kind":"message","id":"m1"},"source_message":{"id":"m1","body":"Hi, our sink leaks. Rita","created_at":"2026-01-01T00:00:00Z","direction":"inbound"}""",
        )
        waitForText("(613) 555-0177")
        compose.keepPicture("task-for-a-number")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a task is booked on its own page, which is still there afterwards`() {
        plan()
        show(""""assignee_ids":["usr_2"]""")
        press("Book a time")
        waitForText("Who")
        // Its page is right behind the sheet, so its name doesn't lead there.
        compose.onNode(hasText("Fix the sink") and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet"))).assertDoesNotExist()
        compose.keepPicture("book-from-task")
        inSheet("Book").performClick()
        waitForText("Undo")
        assertEquals(listOf("usr_2"), lastChange().save.map { it.assignee_id })
        compose.onNodeWithText("Fix the sink").assertExists()
        assertTrue(opened.isEmpty())
        press("Undo")
        waitForSent(2)
        assertEquals(listOf("undo-this"), lastChange().remove)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `pressing when it is booked changes that visit`() {
        plan(PlannerBooking("b1", "t1", "usr_2", tomorrow.toString(), "09:00", "11:00"))
        show(""""assignee_ids":["usr_2"],"scheduled_at":"$nine"""")
        compose.onNode(hasText("Booked tomorrow 9", substring = true) and hasClickAction()).performClick()
        waitForText("Who")
        compose.keepPicture("change-from-task")
        inSheet("Jordan").performClick()
        inSheet("Save").performClick()
        waitForText("Undo")
        val change = lastChange()
        assertEquals(listOf("b1" to "usr_1"), change.save.map { it.id to it.assignee_id })
        assertTrue(change.remove.isEmpty())
    }

    /** What the server sends for visits on the coming mornings, each with who goes. */
    private fun visits(vararg crews: List<String>): String {
        val all = crews.mapIndexed { at, crew ->
            val start = tomorrow.plusDays(at.toLong()).atTime(9, 0).atZone(ZoneId.systemDefault()).toInstant()
            """{"id":"b$at","starts_at":"$start","assignee_ids":${Json.encodeToString(crew)}}"""
        }
        return """"scheduled_at":"$nine","visits":[${all.joinToString()}]"""
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a task whose visit comes after its due date says both`() {
        show(""""assignee_ids":["usr_1"],"scheduled_at":"$nine","due_on":"${LocalDate.now()}"""")
        compose.onNodeWithText("Booked tomorrow 9 AM", substring = true).assertExists()
        compose.onNodeWithText("Due today").assertExists()
        compose.keepPicture("visit-after-due")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `every visit still ahead has a line that opens that visit`() {
        val days = (0L until 6).map { tomorrow.plusDays(it) }
        plan(*days.mapIndexed { at, day -> PlannerBooking("b$at", "t1", "usr_2", day.toString(), "09:00", "17:00") }.toTypedArray())
        show(""""assignee_ids":["usr_2"]""", visits(*Array(days.size) { listOf("usr_2") }))
        compose.keepPicture("visits-of-a-long-job")
        press("Show 3 more")
        val third = TimestampFormat.shortWeekday(days[2], "en")
        compose.onNode(hasText("$third 9", substring = true) and hasClickAction()).performClick()
        waitForText("Who")
        inSheet("Jordan").performClick()
        inSheet("Save").performClick()
        waitForText("Undo")
        assertEquals(listOf("b2" to "usr_1"), lastChange().save.map { it.id to it.assignee_id })
    }

    /** What the server sends on the day itself, with the rest in [said]. */
    private fun today(
        said: String,
        who: String = "usr_1",
        customer: String = "Maria Alvarez",
        start: Instant = ZonedDateTime.now().withHour(23).withMinute(30).toInstant(),
    ): String {
        return """"scheduled_at":"$start","visits":[{"id":"b0","starts_at":"$start","assignee_ids":["$who"]}],""" +
            """"assignee_ids":["$who"],"contact":{"id":"c1","name":"$customer"},"conversation_id":"th1",""" +
            """"addr_street":"1214 Cypress Ave","on_my_way":{"conversation_id":"th1",$said}"""
    }

    private val onMyWayWords = """"choices":[{"minutes":10,"text":"En route - environ 10 minutes."},{"minutes":20,"text":"En route - environ 20 minutes."}]"""

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `on the day the customer is told that somebody is on the way`() {
        server.answers["POST /v1/messages/send"] = MockResponse(
            code = 201,
            body = """{"id":"m9","conversation_id":"th1","direction":"outbound","body":"","created_at":"2026-12-23T10:00:00Z"}""",
        )
        show(today(onMyWayWords))
        compose.keepPicture("on-my-way")
        press("On my way")
        waitForText("Text them you'll arrive in")
        compose.keepPicture("on-my-way-menu")
        // To five minutes, as the server says it.
        val soon = Instant.ofEpochSecond((Instant.now().epochSecond / 300 + 4) * 300)
        server.task = TaskTestServer.task("Fix the sink", today(""""late":true,"coming":{"by":"usr_1","there_at":"$soon"}"""))
        press("20 min")
        waitForText("You arrive about")
        // Stuck on the road, they say so in the same place.
        waitForText("Running late")
        compose.keepPicture("on-the-way")
        compose.onNodeWithText("On my way").assertDoesNotExist()
        assertEquals(
            listOf("""POST /v1/messages/send {"conversation_id":"th1","body":"En route - environ 20 minutes."}"""),
            server.sent.toList(),
        )
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `somebody late pushes their day back from the task they were going to`() {
        val day = LocalDate.now(ZoneOffset.UTC)
        server.answer(
            "GET /v1/planner/late",
            """{"to":"$day","visits":[
                {"task_id":"t1","title":"Fix the sink","date":"$day","start":"10:30","end":"11:30","was":{"start":"10:00","end":"11:00"},"assignee_ids":["usr_1"]},
                {"task_id":"t2","title":"Paint the hallway","date":"$day","start":"12:00","end":"14:00","was":{"start":"11:30","end":"13:30"},"assignee_ids":["usr_1","usr_2"]}
            ],"save":[{"id":"b1","task_id":"t1","assignee_id":"usr_1","date":"$day","start":"10:30","end":"11:30"}],"texts":["t1"]}""",
        )
        server.answer(
            "PUT /v1/planner/bookings",
            """{"week":{"today":"$day","days":[],"people":[],"tasks":[],"bookings":[]},"undo":{"remove":["b1"]},"offers":[
                {"id":"s1","task_id":"t1","conversation_id":"th1","recipient":"Maria Alvarez","visit":{"at":"${day}T10:30:00Z","on":null,"timezone":"UTC"},
                 "body":"Brightside Plumbing is running late, sorry. Your appointment is now at about 10:30 AM. Reply here if you need a different time."},
                {"id":"s2","task_id":"t2","conversation_id":"th2","recipient":"Ana Whitfield","visit":{"at":"${day}T12:00:00Z","on":null,"timezone":"UTC"},
                 "body":"Brightside Plumbing is running late, sorry. Your appointment is now at about 12:00 PM. Reply here if you need a different time."}
            ]}""",
        )
        show(today("$onMyWayWords,\"late\":true"))
        press("On my way")
        waitForText("Running late")
        compose.keepPicture("on-my-way-or-late")
        press("Running late")
        waitForText("Was 11:30")
        compose.keepPicture("running-late-from-task")
        press("Push back visits")
        waitForSent(1)
        waitForText("2 visits pushed back.")
        waitForText("Text 2 customers about it?")
        compose.keepPicture("pushed-back")
        val change = server.sent.single()
        assertTrue(change, change.startsWith("PUT /v1/planner/bookings"))
        assertTrue(change, "\"late\":true" in change && "\"texts\":[\"t1\"]" in change)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a customer whom nobody told about the later time still expects the old one`() =
        lateAfterAPromise("Don't send") {
            waitForText("Still expects you about")
            // They need more than a reminder now.
            compose.onNodeWithText("Remind this customer").assertDoesNotExist()
            compose.onNodeWithText("On my way").assertExists()
            compose.keepPicture("still-expects-you")
        }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a customer who was told about the later time expects nobody earlier`() =
        lateAfterAPromise("Send") { pushedBack ->
            waitForText("Sending to Maria Alvarez")
            // The text is out, as the live updates say it.
            val waiting = server.task
            server.task = pushedBack("")
            tell("message.created") { put("conversation_id", "th1"); put("direction", "outbound") }
            waitForText("Remind this customer")
            compose.onNodeWithText("expects you", substring = true).assertDoesNotExist()
            compose.keepPicture("heard-of-the-later-time")
            // It never reached them after all.
            server.task = waiting
            tell("message.status") { put("message_id", "m9"); put("status", "failed") }
            waitForText("Still expects you about")
        }

    private fun tell(event: String, fields: JsonObjectBuilder.() -> Unit) {
        val events = server.graph.realtime.events as MutableSharedFlow<RealtimeEvent>
        assertTrue(events.tryEmit(RealtimeEvent(event, buildJsonObject(fields))))
    }

    /** Booked for a quarter of an hour before the time the customer was told, and then half an hour later. */
    private fun lateAfterAPromise(answer: String, then: (pushedBack: (String) -> JsonObject) -> Unit) {
        // Where it is some time after eight, so that no time here is on another day.
        val zone = ZoneOffset.ofHours(8 - ZonedDateTime.now(ZoneOffset.UTC).hour)
        val promised = Instant.ofEpochSecond((Instant.now().epochSecond / 900 + 2) * 900).atZone(zone)
        val day = promised.toLocalDate()
        fun clock(minutes: Long) = promised.plusMinutes(minutes).toLocalTime().toString()
        server.answer(
            "GET /v1/planner/late",
            """{"to":"$day","visits":[{"task_id":"t1","title":"Fix the sink","date":"$day","start":"${clock(30)}","end":"${clock(90)}",
                "was":{"start":"${clock(-15)}","end":"${clock(45)}"},"assignee_ids":["usr_1"]}],
                "save":[{"id":"b1","task_id":"t1","assignee_id":"usr_1","date":"$day","start":"${clock(30)}","end":"${clock(90)}"}],"texts":["t1"]}""",
        )
        server.answer(
            "PUT /v1/planner/bookings",
            """{"week":{"today":"$day","days":[],"people":[],"tasks":[],"bookings":[]},"undo":{"remove":["b1"]},"offers":[
                {"id":"s1","task_id":"t1","conversation_id":"th1","recipient":"Maria Alvarez",
                 "visit":{"at":"${promised.plusMinutes(30).toInstant()}","on":null,"timezone":"UTC"},
                 "body":"Brightside Plumbing is running late, sorry. Your appointment is now at about ${clock(30).trimStart('0')} AM. Reply here if you need a different time."}
            ]}""",
        )
        server.answer("POST /v1/scheduled-messages/send", """{"sent":[{"id":"s1","sends_at":null}]}""")
        server.answers["POST /v1/scheduled-messages/drop"] = MockResponse(code = 204)
        val due = """"due_on":"$day","reminders":{"state":"none"}"""
        val told = """{"by":"usr_1","there_at":"${promised.toInstant()}"}"""
        fun pushedBack(more: String) = TaskTestServer.task(
            "Fix the sink", today("""$onMyWayWords,"late":true$more""", start = promised.plusMinutes(30).toInstant()), due,
        )
        // The phone's own clock says the same.
        val before = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone(zone))
        try {
            show(today(""""late":true,"coming":$told""", start = promised.minusMinutes(15).toInstant()), due, zone = zone)
            waitForText("You arrive about")
            compose.keepPicture("on-the-way-late")
            press("Running late")
            waitForText("Push back visits")
            compose.keepPicture("late-after-a-promise")
            server.task = pushedBack(""","expected":$told""")
            press("Push back visits")
            waitForText("Don't send")
            waitForText("Still expects you about")
            compose.keepPicture("late-after-a-promise-asked")
            press(answer)
            then(::pushedBack)
        } finally {
            TimeZone.setDefault(before)
        }
    }

    @Test
    fun `a text about the way there that didn't go out is offered again`() {
        refuseWrites()
        show(today(onMyWayWords))
        press("On my way")
        press("10 min")
        waitForText("It could not be saved.")
        press("On my way")
        press("10 min")
        waitForSent(2)
        assertEquals(1, server.sentKeys.distinct().size)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `everybody sees when somebody arrives, and the reminder makes room for it`() {
        val soon = Instant.ofEpochSecond((Instant.now().epochSecond / 300 + 4) * 300)
        show(
            today(""""coming":{"by":"usr_2","there_at":"$soon"}""", who = "usr_2", customer = "Maria Alvarez-Montgomery and Sons"),
            """"due_on":"${LocalDate.now()}","reminders":{"state":"queued"}""",
        )
        // The names of the team come after the task.
        waitForText("Sam Okafor arrives about")
        compose.onNodeWithText("Remind this customer").assertDoesNotExist()
        compose.keepPicture("somebody-arrives")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a text about the way there that never arrived says so`() {
        show(today(""""failed":true,$onMyWayWords""", customer = "Maria Alvarez-Montgomery and Sons"))
        compose.onNodeWithText("Text not delivered").assertExists()
        compose.onNodeWithText("On my way").assertExists()
        compose.keepPicture("on-my-way-failed")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `visits say who goes when it isn't everybody every time`() {
        fun booking(id: String, who: String?, after: Long) =
            PlannerBooking(id, "t1", who, tomorrow.plusDays(after).toString(), "09:00", "11:00")
        plan(booking("b0", "usr_1", 0), booking("b9", "usr_2", 0), booking("b1", "usr_2", 1), booking("b2", null, 2))
        show(""""assignee_ids":["usr_1","usr_2"]""", visits(listOf("usr_1", "usr_2"), listOf("usr_2"), emptyList()))
        compose.keepPicture("visits-of-two-people")
        compose.onNodeWithText("Booked tomorrow 9 AM, you and Sam Okafor").assertExists()
        compose.onNodeWithText("9 AM, Sam Okafor", substring = true).assertExists()
        compose.onNodeWithText("9 AM, nobody yet", substring = true).assertExists()
        // The visits name everybody already.
        compose.onNodeWithContentDescription("Assignee", substring = true).assertDoesNotExist()
        // The crew's visit opens and comes off as one.
        press("Booked tomorrow 9 AM, you and Sam Okafor")
        waitForText("Who")
        compose.keepPicture("visit-of-two-people")
        compose.onNodeWithContentDescription("More actions").performClick()
        compose.onNodeWithText("Remove all 3 visits").assertExists()
        // The page behind adds the day.
        compose.onNodeWithText("Add a person").assertExists()
        compose.keepPicture("visit-of-two-people-menu")
        press("Remove this visit")
        waitForText("Undo")
        assertEquals(listOf("b0", "b9"), lastChange().remove)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `another day starts from the last visit, with its people and its hours`() {
        val last = tomorrow.plusDays(1)
        plan(
            PlannerBooking("b0", "t1", "usr_1", tomorrow.toString(), "09:00", "17:00"),
            PlannerBooking("b1", "t1", "usr_1", last.toString(), "09:00", "15:30"),
        )
        show(""""assignee_ids":["usr_1"]""", visits(listOf("usr_1"), listOf("usr_1")))
        assertTrue(!shows("Book a time"))
        compose.keepPicture("add-a-day-chip")
        press("Add a day")
        waitForText("Who")
        compose.keepPicture("add-a-day")
        // It is one more day of the same job.
        compose.onNodeWithText("Never").assertDoesNotExist()
        inSheet("Book").performClick()
        waitForText("Undo")
        val added = lastChange().save.single()
        assertEquals(listOf("usr_1", last.plusDays(1).toString(), "09:00", "15:30"), listOf(added.assignee_id, added.date, added.start, added.end))
        assertTrue(added.id !in listOf("b0", "b1"))
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a visit nobody is going to says so, and is where somebody is chosen`() {
        plan(PlannerBooking("b0", "t1", null, tomorrow.toString(), "09:00", "11:00"))
        show(visits(emptyList()))
        waitForText("Booked tomorrow 9 AM, nobody yet")
        assertTrue(!shows("Assign someone"))
        compose.keepPicture("visit-for-nobody")
        press("Booked tomorrow 9 AM, nobody yet")
        waitForText("Who")
        inSheet("Sam").performClick()
        inSheet("Save").performClick()
        waitForText("Undo")
        assertEquals(listOf("b0" to "usr_2"), lastChange().save.map { it.id to it.assignee_id })
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a long job never folds away the first visit nobody is going to`() {
        val sam = listOf("usr_2")
        show(""""assignee_ids":["usr_2"]""", visits(sam, sam, sam, sam, emptyList(), emptyList(), sam))
        waitForText("Show 3 more")
        compose.onAllNodesWithText("nobody yet", substring = true).assertCountEquals(1)
        // The lines above name everybody already.
        compose.onAllNodesWithText("Sam Okafor").assertCountEquals(0)
        compose.keepPicture("long-job-with-nobody")
    }

    @Test
    fun `one person working alone isn't told that nobody is going`() {
        server.answer("GET /v1/members", ONE_PERSON)
        show(visits(emptyList()))
        waitUntil { !shows("Assign someone") }
        compose.onNodeWithText("nobody yet", substring = true).assertDoesNotExist()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `the booking form says nothing about texting`() {
        plan()
        show(""""assignee_ids":["usr_2"]""")
        press("Book a time")
        waitForText("Who")
        compose.onAllNodesWithText("Text ", substring = true).assertCountEquals(0)
        compose.keepPicture("booking form")
        inSheet("Book").performClick()
        waitForText("Booked Sam")
        assertEquals(listOf("t1"), lastChange().texts)
        assertEquals(null, lastChange().reminders)
    }

    @Test
    fun `a visit is taken off where it is, and its customer is asked about beside Undo`() {
        plan(
            PlannerBooking("b1", "t1", "usr_2", tomorrow.toString(), "09:00", "11:00"),
            offers = listOf(TextOffer("text-1", "t1", "cv-1", "Your visit is off.", "Maria")),
        )
        show(""""scheduled_at":"$nine"""")
        compose.onNode(hasText("Booked tomorrow 9", substring = true) and hasClickAction()).performClick()
        waitForText("Who")
        compose.onNodeWithContentDescription("More actions").performClick()
        press("Remove this visit")
        waitForText("Text Maria about it?")
        assertEquals(listOf("b1"), lastChange().remove)
        assertEquals(null, lastChange().texts)
        assertTrue(shows("Undo"))
        press("Don't send")
        waitUntil { !shows("Text Maria about it?") }
        assertEquals("""POST /v1/scheduled-messages/drop {"ids":["text-1"]}""", server.sent.last())
    }

    @Test
    fun `another due date takes back the question about the old one, and new notes don't`() {
        show(""""due_on":"${LocalDate.now().plusDays(1)}"""")
        val moved = TextOffer("text-1", "t1", "cv-1", "We come on Friday.", "Maria")
        compose.runOnIdle { server.graph.askToText("co_1", "en", listOf("t1"), listOf(moved)) }
        waitForText("Text Maria about it?")
        press("More")
        press("Priority")
        press("High")
        waitForSent()
        waitForText("High")
        assertTrue(shows("Text Maria about it?"))

        press("Due tomorrow")
        press("Today")
        waitUntil { !shows("Text Maria about it?") }
    }

    @Test
    fun `a visit that is over stays as it was, and the next is booked`() {
        plan()
        show(""""scheduled_at":"${nine.minus(3, ChronoUnit.DAYS)}"""")
        compose.onNode(hasText("Was booked", substring = true) and hasClickAction()).assertDoesNotExist()
        press("Book again")
        waitForText("Who")
        inSheet("Book").assertExists()
    }

    @Test
    fun `one person working alone isn't asked who`() {
        server.answer("GET /v1/members", ONE_PERSON)
        show(""""assignee_ids":["usr_1"]""")
        waitUntil { !shows("You") }
        assertTrue(!shows("Assign someone"))
    }

    @Test
    fun `a task on a number you can't see says so and offers nothing of its conversation`() {
        show(""""viewer_level":"none","conversation_id":"c1","message_id":"m1"""")
        compose.onNodeWithText("Its messages and notes are hidden because you don't have access to its number.").assertExists()
        for (hidden in listOf("Book a time", "Add a customer", "Notes", "What happened", "Add a note")) assertTrue(hidden, !shows(hidden))
    }

    @Test
    fun `the text it came from opens at that text, and decides the customer`() {
        show(
            """"message_id":"m1","conversation_id":"c1","contact":{"id":"p1","name":"Maria Alvarez"}""",
            """"source":{"kind":"message","id":"m1"}""",
            """"source_message":{"id":"m1","body":"The sink is leaking again","created_at":"2026-12-20T14:00:00Z","direction":"inbound"}""",
        )
        press("The sink is leaking again")
        compose.onNode(hasText("Maria Alvarez") and hasClickAction()).performClick()
        assertEquals(listOf("conversation c1 m1", "customer p1"), opened)
        compose.onNodeWithContentDescription("Task actions").performClick()
        assertTrue(!shows("Remove customer"))
    }

    // What is saved

    @Test
    fun `an address is saved in its parts when you leave it`() {
        show()
        add("Add an address")
        field("Address").performTextInput("14 Birch Lane, Napa, CA 94559")
        assertTrue(server.sent.isEmpty())
        field("Address").performImeAction()
        waitForSent()
        assertEquals(
            """PATCH /v1/tasks/t1 {"address":{"street":"14 Birch Lane","unit":null,"city":"Napa","state":"CA",""" +
                """"postal_code":"94559","country":null,"provenance":"manual"}}""",
            server.sent.single(),
        )
        waitForText("Directions")
    }

    @Test
    fun `a title can't be emptied`() {
        show()
        field("Task title").performTextReplacement("")
        field("Task title").performImeAction()
        field("Task title").assertTextContains("Fix the sink")
        assertTrue(server.sent.isEmpty())
    }

    @Test
    fun `typed text stays when the save fails, and leaving the field tries again`() {
        show()
        refuseWrites()
        add("Add an address")
        field("Address").performTextInput("14 Birch Lane")
        field("Address").performImeAction()
        waitForSent()
        waitForText("It could not be saved.")
        field("Address").assertTextContains("14 Birch Lane")

        server.refusal = null
        field("Address").performClick()
        field("Address").performImeAction()
        waitForSent(2)
        assertEquals(server.sent[0], server.sent[1])
    }

    @Test
    fun `a pick that can't be saved goes back`() {
        show()
        refuseWrites()
        add("Priority")
        press("High")
        waitForSent()
        waitUntil { !shows("High") }
    }

    @Test
    fun `a due date is one press and can be taken off again`() {
        show()
        add("Add a due date")
        press("Today")
        waitForSent()
        waitForText("Due today")
        press("Due today")
        press("Remove date")
        waitForSent(2)
        assertEquals(
            listOf("""PATCH /v1/tasks/t1 {"due_on":"${LocalDate.now()}"}""", """PATCH /v1/tasks/t1 {"due_at":null}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `a repeating task asks which ones, and giving up changes nothing`() {
        show(""""due_on":"2027-01-04","addr_street":"14 Birch Lane","repeat":{"kind":"schedule","unit":"week","every":1,"weekdays":[1]}""")
        add("Add details")
        field("Details").performTextInput("Bring the ladder")
        field("Address").performClick()
        waitForText("Repeating task")
        press("Cancel")
        waitUntil { !shows("Bring the ladder") }
        assertTrue(server.sent.isEmpty())

        add("Add details")
        field("Details").performTextInput("Bring the ladder")
        field("Address").performClick()
        waitForText("Repeating task")
        press("This and future")
        waitForSent()
        assertEquals("""PATCH /v1/tasks/t1 {"description":"Bring the ladder","description_was":"","scope":"future"}""", server.sent.single())
    }

    @Test
    fun `details that did not save go again over what is really stored`() {
        show(""""description":"Bring the ladder","addr_street":"14 Birch Lane"""")
        refuseWrites()
        field("Details").performTextReplacement("Bring the ladder and a torch")
        field("Address").requestFocus()
        waitForText("It could not be saved.")
        server.refusal = null
        field("Details").performTextReplacement("Bring the ladder, a torch and tape")
        field("Address").requestFocus()
        waitForSent(2)
        assertEquals(
            """PATCH /v1/tasks/t1 {"description":"Bring the ladder, a torch and tape","description_was":"Bring the ladder"}""",
            server.sent.last(),
        )
    }

    @Test
    fun `a repeat starts today when there is no due date`() {
        show()
        press("Repeat")
        press("Every month")
        waitForSent()
        assertTrue(server.sent.single(), """"due_on":"${LocalDate.now()}"""" in server.sent.single())
        waitForText("Repeats")
        compose.onNodeWithText("Due today").assertExists()
    }

    private val furnace = """"assignee_ids":["usr_2"],"contact":{"id":"p1","name":"Maria Alvarez"},"contact_id":"p1","addr_street":"14 Birch Lane","description":"Filter is 16 x 25. The key is with the neighbour.""""
    private val done = """"done":true,"status":"done","done_at":"2020-01-15T18:10:00Z","done_by_user_id":"usr_2""""
    private val yearly = """"repeat":{"id":"s1","kind":"after_done","unit":"month","every":12,"ends":{"kind":"never"}}"""
    private val nextYear = LocalDate.now().plusYears(1)
    private val nextOne = """"next_task":{"id":"t9","due_on":"$nextYear"}"""

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `finished work offers to do it again, in place of what plans open work`() {
        show(furnace, done, """"due_on":"2020-01-10","scheduled_at":"2020-01-14T18:10:00Z"""")
        // The name follows once the team has loaded.
        waitForText("by Sam Okafor")
        compose.onNodeWithText("Done Jan 15, 2020, ", substring = true).assertTextContains("by Sam Okafor", substring = true)
        compose.onNodeWithText("Was booked Jan 14, 2020", substring = true).assertExists()
        listOf("Due", "Repeat", "Add due date", "Book a time").forEach { compose.onNodeWithText(it, substring = true).assertDoesNotExist() }
        press("Do this again")
        waitForText("Every year")
        compose.keepPicture("do-again")
        server.task = TaskTestServer.task("Fix the sink", furnace, done, yearly, nextOne)
        press("Every year")
        waitForText("It comes back by itself.")
        assertEquals(
            """PATCH /v1/tasks/t1 {"repeat":{"kind":"after_done","unit":"month","every":12,"ends":{"kind":"never"},"books_itself":false}}""",
            server.sent.single(),
        )
        waitForText("Next one")
        compose.keepPicture("next-one")
        press("Undo")
        waitForSent(2)
        assertEquals("""PATCH /v1/tasks/t1 {"repeat":null}""", server.sent.last())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `finished work nobody quoted can be asked for too`() {
        account(ready = true)
        show(furnace, done, """"ask_in":"c1"""")
        waitForText("Ask for payment")
        compose.onNodeWithText("Do this again").assertDoesNotExist()
        compose.keepPicture("task-ask-for-work")
        press("Ask for payment")
        assertEquals(listOf("ask c1 t1 Fix the sink"), opened)
        press("More")
        press("Do this again")
        waitForText("Every year")
    }

    @Test fun `a payment for finished work is written down where no cards are taken`() {
        account(ready = false)
        show(furnace, done, """"ask_in":"c1"""")
        waitForText("New payment")
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
    }

    private val toBill = """"to_bill":{"quote_id":"q1","conversation_id":"c1","amount_cents":45000,"currency":"usd","description":"Fix the sink"}"""

    private fun account(ready: Boolean) = server.answer(
        "GET /v1/payments/account",
        if (ready) """{"connected":true,"readiness":"ready","currency":"usd","charges_enabled":true}""" else """{"connected":false,"readiness":"not_connected"}""",
    )

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `finished work they said yes to says what is left to bill, and asks for it`() {
        account(ready = true)
        show(furnace, done, toBill)
        waitForText("$450 to bill")
        waitForText("Ask for payment")
        compose.keepPicture("task-to-bill")
        press("Ask for payment")
        assertEquals(listOf("ask c1 q1"), opened)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `what they paid in cash is written down from the task, and taken back`() {
        account(ready = true)
        server.answer("POST /v1/conversations/c1/payments", """{"id":"pr1","status":"paid","amount_cents":45000,"currency":"usd","description":"Fix the sink"}""")
        show(furnace, done, toBill)
        press("$450 to bill")
        waitForText("Nothing left to bill")
        compose.keepPicture("task-to-bill-menu")
        server.task = TaskTestServer.task("Fix the sink", furnace, done)
        press("Paid in cash")
        waitForSent()
        val sent = server.sent.single()
        assertTrue(sent, sent.startsWith("POST /v1/conversations/c1/payments") && """"amount_cents":45000""" in sent)
        assertTrue(sent, """"quote_id":"q1"""" in sent && """"paid_by":"cash"""" in sent && """"description":"Fix the sink"""" in sent)
        compose.waitUntil(10_000) { compose.waitForIdle(); compose.onAllNodes(hasText("$450 to bill")).fetchSemanticsNodes().isEmpty() }
        compose.keepPicture("task-paid")

        val written = sent.substringAfter(""""id":"""").substringBefore('"')
        server.answer("POST /v1/payment-requests/$written/unpaid", """{"id":"pr1","status":"withdrawn","amount_cents":45000,"currency":"usd"}""")
        server.task = TaskTestServer.task("Fix the sink", furnace, done, toBill)
        press("Undo")
        waitForText("$450 to bill")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `once it was asked for, the same line says that they owe it, and then that they paid`() {
        fun payment(status: String, more: String) =
            """"payment":{"id":"p1","conversation_id":"c1","status":"$status","amount_cents":45000,"currency":"usd","description":"Fix the sink","created_at":"${Instant.now()}",$more}"""
        server.answer("POST /v1/payment-requests/p1/paid", """{"id":"p1","status":"paid","amount_cents":45000,"currency":"usd"}""")
        show(furnace, done, payment("requested", """"allowed_actions":["mark_paid","cancel"]"""))
        waitForText("$450 owed")
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
        compose.keepPicture("task-owed")
        server.task = TaskTestServer.task("Fix the sink", furnace, done, payment("paid", """"paid_by":"cash","paid_at":"${Instant.now()}","allowed_actions":["mark_unpaid"]"""))
        press("$450 owed")
        press("Paid in cash")
        waitForSent()
        assertEquals("""POST /v1/payment-requests/p1/paid {"paid_by":"cash"}""", server.sent.single())
        waitForText("$450 paid")
        compose.keepPicture("task-was-paid")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `work with nothing left to bill goes on saying so`() {
        show(furnace, done, """"settled":{"quote_id":"q1","amount_cents":45000,"currency":"usd"}""")
        waitForText("$450, nothing left to bill")
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
        compose.keepPicture("task-settled")
        server.answer("POST /v1/quotes/q1/settled", """{"id":"q1","status":"accepted","amount_cents":45000,"currency":"usd"}""")
        press("$450, nothing left to bill")
        compose.keepPicture("task-settled-menu")
        press("Still to bill")
        waitForSent()
        assertEquals("""POST /v1/quotes/q1/settled {"settled":false}""", server.sent.single())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `money that was called off stays on the task as no longer owed`() {
        fun payment(status: String, actions: String) =
            """"payment":{"id":"p1","conversation_id":"c1","status":"$status","amount_cents":45000,"currency":"usd","created_at":"2026-07-01T12:00:00Z","allowed_actions":[$actions]}"""
        server.answer("POST /v1/payment-requests/p1/cancel", """{"id":"p1","status":"cancelled","amount_cents":45000,"currency":"usd"}""")
        show(furnace, done, payment("requested", """"mark_paid","remind","cancel""""))
        waitForText("$450 owed for")
        compose.keepPicture("task-owed-late")
        server.answer("POST /v1/payment-requests/p1/unpaid", """{"id":"p1","status":"requested","amount_cents":45000,"currency":"usd"}""")
        server.task = TaskTestServer.task("Fix the sink", furnace, done, payment("cancelled", """"mark_unpaid""""))
        compose.onNode(hasText("$450 owed for", substring = true) and hasClickAction()).performClick()
        press("No longer owed")
        waitForText("No longer owed, $450")
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
        compose.onNodeWithText("$450 is no longer owed.").assertExists()
        compose.keepPicture("task-dropped")
        server.task = TaskTestServer.task("Fix the sink", furnace, done, payment("requested", """"mark_paid","remind","cancel""""))
        press("Undo")
        waitForText("$450 owed for")
        assertTrue(server.sent.last(), server.sent.last().startsWith("POST /v1/payment-requests/p1/unpaid"))
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `money that was called off can be owed again later`() {
        server.answer("POST /v1/payment-requests/p1/unpaid", """{"id":"p1","status":"requested","amount_cents":45000,"currency":"usd"}""")
        show(furnace, done, """"payment":{"id":"p1","conversation_id":"c1","status":"cancelled","amount_cents":45000,"currency":"usd","created_at":"2026-07-01T12:00:00Z","allowed_actions":["mark_unpaid"]}""")
        press("No longer owed, $450")
        compose.keepPicture("task-dropped-menu")
        press("Still owed")
        waitForSent()
        assertTrue(server.sent.single(), server.sent.single().startsWith("POST /v1/payment-requests/p1/unpaid"))
    }

    @Test
    fun `work billed another way is let go from the task, and brought back`() {
        account(ready = true)
        server.answer("POST /v1/quotes/q1/settled", """{"id":"q1","status":"accepted","amount_cents":45000,"currency":"usd"}""")
        show(furnace, done, toBill)
        waitForText("$450 to bill")
        press("$450 to bill")
        waitForText("Nothing left to bill")
        press("Nothing left to bill")
        waitForSent()
        waitForText("Undo")
        press("Undo")
        waitForSent(2)
        assertEquals(listOf("true", "false"), server.sent.map { it.substringAfterLast(':').trimEnd('}') })
    }

    @Test
    fun `without cards what they paid is written down`() {
        account(ready = false)
        show(furnace, done, toBill)
        waitForText("New payment")
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
    }

    @Test
    fun `whoever finished it is named once, and somebody else it was given to as well`() {
        show(furnace, done)
        waitForText("by Sam Okafor")
        compose.onNodeWithText("Sam Okafor").assertDoesNotExist()
    }

    @Test
    fun `ticking it says that you did it, just now`() {
        show(furnace)
        compose.onNodeWithContentDescription("Mark done").performClick()
        waitForText("Done today")
        compose.onNodeWithText("by you", substring = true).assertExists()
        // "You" is known before the team has loaded.
        waitForText("Sam Okafor")
    }

    @Test
    fun `once it is done it says when the next one is, and opens it`() {
        show(furnace, done, yearly, nextOne)
        compose.onNodeWithText("after it's done", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Do this again").assertDoesNotExist()
        compose.onNode(hasText("Next one", substring = true) and hasClickAction()).assertTextContains("${nextYear.year}", substring = true).performClick()
        assertEquals(listOf("task t9"), opened)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `the one that came back says when it was done last, and opens that`() {
        val lastYear = LocalDate.now().year - 1
        show(furnace, yearly, """"due_on":"${LocalDate.now()}","last_task":{"id":"t0","done_at":"$lastYear-01-15T18:00:00Z"}""")
        waitForText("Repeats 1 year after it's done")
        compose.keepPicture("last-one")
        compose.onNode(hasText("Last done Jan 15, $lastYear") and hasClickAction()).performClick()
        assertEquals(listOf("task t0"), opened)
    }

    @Test
    fun `a note is posted from the bottom of the screen`() {
        show()
        compose.onNode(hasSetTextAction() and hasContentDescription("Add a note")).assertIsDisplayed().performTextInput("Gate code 4411")
        compose.onNodeWithContentDescription("Post").performClick()
        waitForSent()
        assertEquals("""POST /v1/tasks/t1/comments {"body":"Gate code 4411"}""", server.sent.single())
    }

    private fun showNote(author: String) {
        server.answer(
            "GET /v1/tasks/t1/activity",
            """{"data":[{"kind":"note","id":"m9","created_at":"2026-12-21T10:00:00Z","body":"Gate code 4411","author":{"user_id":"$author","display_name":"Jordan Lee"}}],"next_cursor":null}""",
        )
        show(waitFor = "Gate code 4411")
    }

    private fun openNoteMenu() {
        compose.onNodeWithText("Gate code 4411").performScrollTo().performClick()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a note from the conversation can be changed by whoever wrote it`() {
        showNote(previewMe().user_id)
        openNoteMenu()
        File("build/screenshots/evidence/task-note-pressed.png").apply { parentFile?.mkdirs() }.outputStream()
            .use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
        press("Edit")
        compose.onNode(hasSetTextAction() and hasText("Gate code 4411")).performTextReplacement("Gate code 4412")
        press("Save")
        waitForSent()
        assertEquals("""PATCH /v1/messages/m9 {"body":"Gate code 4412"}""", server.sent.single())
    }

    @Test
    fun `a note from the conversation can be deleted and brought back`() {
        server.answer("DELETE /v1/messages/m9", """{"kind":"message","id":"m9","linked_tasks":[]}""")
        showNote(previewMe().user_id)
        openNoteMenu()
        compose.onAllNodes(hasText("Delete") and hasClickAction()).onLast().performClick()
        waitForText("Note deleted")
        press("Undo")
        waitForSent(2)
        assertEquals("DELETE /v1/messages/m9", server.sent[0])
        assertTrue(server.sent[1], server.sent[1].startsWith("POST /v1/trash/restore"))
    }

    @Test
    fun `a teammate's note from the conversation can't be changed`() {
        showNote("usr_9")
        openNoteMenu()
        compose.onNodeWithText("Edit").assertDoesNotExist()
    }

    // The menu

    @Test
    fun `a customer comes off in the menu, and Undo puts back their conversation too`() {
        show(""""conversation_id":"c1","contact":{"id":"p1","name":"Maria Alvarez"},"contact_id":"p1"""")
        menu("Remove customer")
        waitForText("Customer removed")
        press("Undo")
        waitForSent(2)
        assertEquals(
            listOf(
                """PATCH /v1/tasks/t1 {"contact_id":null,"conversation_id":null}""",
                """PATCH /v1/tasks/t1 {"contact_id":"p1","conversation_id":"c1"}""",
            ),
            server.sent.toList(),
        )
    }

    @Test
    fun `what changed is one closed row, read only when it's opened`() {
        server.answer(
            "GET /v1/tasks/t1/record-activity",
            """{"data":[{"id":"a1","kind":"created","category":"change","occurred_at":"2026-12-21T10:00:00Z","actor":{"type":"member","user_id":"usr_2","display_name":"Sam Okafor"},"payload":{},"source":null}],"next_cursor":null}""",
        )
        show()
        assertTrue(!shows("Created"))
        press("What happened")
        waitForText("Created")
        press("What happened")
        waitUntil { !shows("Created") }
    }

    @Test
    fun `the notes come before the photos, and older ones fold from six`() {
        val notes = (1..6).joinToString(",") {
            """{"kind":"comment","id":"n$it","created_at":"2026-12-21T1$it:00:00Z","body":"Note $it","author":{"user_id":"usr_2","display_name":"Sam Okafor"}}"""
        }
        server.answer("GET /v1/tasks/t1/activity", """{"data":[$notes],"next_cursor":null}""")
        val file = """{"id":"a1","source":"note","kind":"file","content_type":"application/pdf","size_bytes":10,"file_name":"permit.pdf","created_at":"2026-12-21T16:00:00Z"}"""
        show(""""attachments":[$file]""", waitFor = "Note 6")
        assertTrue(!shows("Note 2"))
        fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y
        assertTrue(top("Note 6") < top("Photos and files"))
        press("Show earlier")
        waitForText("Note 1")
    }

    @Test
    fun `a linked task opens when pressed, and is unlinked by holding it`() {
        server.answer(
            "GET /v1/tasks/t1/links",
            """{"data":[{"relation":"blocked_by","task_id":"t2","number":139,"title":"Order the part","done":false}]}""",
        )
        show(waitFor = "Order the part")
        val row = compose.onNode(hasText("Order the part", substring = true) and hasClickAction())
        row.performTouchInput { longClick() }
        press("Remove link")
        waitForSent()
        assertTrue(server.sent.single().startsWith("DELETE /v1/tasks/t1/links/t2"))
    }

    @Test
    fun `its menu leaves done to the circle`() {
        show()
        compose.onNodeWithContentDescription("Task actions").performClick()
        waitForText("Delete task")
        assertTrue(!shows("Done") && !shows("Copy link"))
    }

    @Test
    fun `following and confirming are in the menu, and the page says so`() {
        show(""""due_on":"${LocalDate.now().plusDays(2)}"""")
        assertTrue(!shows("Muted") && !shows("Confirmed"))
        menu("Notify me of changes")
        waitForSent()
        waitForText("Muted")
        menu("Customer confirmed")
        waitForSent(2)
        waitForText("Confirmed")
        assertEquals(listOf("DELETE /v1/tasks/t1/subscription", "PUT /v1/tasks/t1/confirmation"), server.sent.map { it.substringBefore(" {") })
    }

    private fun showFiles(waitFor: String) = show(
        """"attachments":[
          {"id":"f1","source":"note","kind":"file","file_name":"permit.pdf","content_type":"application/pdf","size_bytes":2048,"created_at":"2026-12-21T10:00:00Z","note_id":"n1"},
          {"id":"f2","source":"mms","kind":"file","file_name":"contract.pdf","content_type":"application/pdf","size_bytes":2048,"created_at":"2026-12-20T10:00:00Z"}
        ]""",
        waitFor = waitFor,
    )

    private fun hold(file: String) = compose.onNodeWithText(file).performScrollTo().performTouchInput { longClick() }

    private fun pressDeleteFile() {
        hold("permit.pdf")
        press("Delete file")
        waitForText("Delete this file?")
        press("Delete file")
    }

    @Test
    fun `a file a customer texted can be saved, and not deleted`() {
        showFiles(waitFor = "contract.pdf")
        hold("contract.pdf")
        waitForText("Save")
        assertTrue(!shows("Delete file"))
    }

    @Test
    fun `a file someone added can be deleted`() {
        showFiles(waitFor = "permit.pdf")
        pressDeleteFile()
        waitForSent()
        assertEquals("DELETE /v1/attachments/f1", server.sent.single())
        waitUntil { !shows("Delete this file?") }
    }

    @Test
    fun `a file that couldn't be deleted says why in the same question`() {
        showFiles(waitFor = "permit.pdf")
        refuseWrites()
        pressDeleteFile()
        waitForText("It could not be saved.")
        compose.onNodeWithText("Delete this file?").assertExists()
    }

    // The customer's photos

    private val opensUntil = ZonedDateTime.now().plusDays(30).toInstant().toString()

    /** A picture that loads without a network. One that failed is asked for again instead of opened. */
    private val dot = "data:image/png;base64," +
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

    private fun showPhotos(vararg fields: String) = show(
        """"attachments":[
            {"id":"f1","source":"note","kind":"image","note_id":"n1","created_at":"2026-12-20T15:00:00Z"},
            {"id":"f2","source":"mms","kind":"image","created_at":"2026-12-19T15:00:00Z"}
        ],"allowed_actions":["share_photos"]""",
        *fields,
        waitFor = "Photos and files",
    )

    private val crewPhoto = hasContentDescription("Added by the crew", substring = true)

    @Test
    fun `the customer gets their photos in one press, and the link can be turned off`() {
        server.answer("POST /v1/tasks/t1/photos/send", """{"expires_at":"$opensUntil"}""")
        showPhotos(""""conversation_id":"c1","contact":{"id":"k1","name":"Maria"}""")
        press("Text the photos to Maria")
        waitForText("Texted to Maria")
        waitForText("Photos sent.")
        assertTrue(!shows("Text the photos to Maria"))
        compose.onNodeWithContentDescription("More ways to share").performClick()
        press("Stop sharing")
        waitUntil { !shows("Texted to Maria") }
        assertEquals(
            listOf("POST /v1/tasks/t1/photos/send {}", "DELETE /v1/tasks/t1/photos/share"),
            server.sent.toList(),
        )
    }

    @Test
    fun `a task without a conversation gives the link to the phone's share sheet`() {
        server.answer("POST /v1/tasks/t1/photos/share", """{"url":"https://x.test/photos/abc","expires_at":"$opensUntil"}""")
        showPhotos()
        assertTrue(!shows("Text the photos to the customer"))
        press("Share link")
        waitUntil { compose.onAllNodesWithContentDescription("More ways to share").fetchSemanticsNodes().isNotEmpty() }
        val sheet = shadowOf(compose.activity).nextStartedActivity
        val shared = IntentCompat.getParcelableExtra(sheet, Intent.EXTRA_INTENT, Intent::class.java)
        assertEquals("https://x.test/photos/abc", shared?.getStringExtra(Intent.EXTRA_TEXT))
    }

    @Test
    fun `a photo text that fails is said, and nothing reads as shared`() {
        showPhotos(""""conversation_id":"c1"""")
        refuseWrites()
        press("Text the photos to the customer")
        waitForText("It could not be saved.")
        assertTrue(compose.onAllNodesWithText("Texted to", substring = true).fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun `an open photo says before or after, and a second press takes it back`() {
        server.answer("GET /v1/attachments/f1/url", """{"url":"$dot","expires_at":"$opensUntil"}""")
        server.answer("GET /v1/attachments/f2/url", """{"url":"$dot","expires_at":"$opensUntil"}""")
        showPhotos()
        val before = hasText("Before") and hasClickAction() and isEnabled() and !crewPhoto
        fun pressBefore() {
            waitUntil { compose.onAllNodes(before).fetchSemanticsNodes().isNotEmpty() }
            compose.onNode(before).performClick()
        }
        for (file in listOf("jpg", "Before", "After")) assertTrue(file, !shows(file))
        waitUntil { compose.onAllNodes(crewPhoto and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(crewPhoto).performClick()
        pressBefore()
        waitForSent()
        pressBefore()
        waitForSent(2)
        assertEquals(
            listOf(
                """PATCH /v1/tasks/t1/photos/n1 {"work_phase":"before"}""",
                """PATCH /v1/tasks/t1/photos/n1 {"work_phase":null}""",
            ),
            server.sent.toList(),
        )
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a video stands between the photos without its name, and opens even when its still is lost`() {
        val still = pictureOnDisk()
        server.answer("GET /v1/attachments/f1/url", """{"url":"$still","expires_at":"$opensUntil"}""")
        show(
            """"attachments":[
                {"id":"f1","source":"note","kind":"image","note_id":"n1","work_phase":"before","created_at":"2026-12-20T15:00:00Z"},
                {"id":"v1","source":"note","kind":"file","note_id":"n1","work_phase":"before","has_preview":true,
                 "file_name":"VID_20261220_150000.mp4","content_type":"video/mp4","created_at":"2026-12-20T15:00:01Z"},
                {"id":"d1","source":"note","kind":"file","note_id":"n1",
                 "file_name":"quote.pdf","content_type":"application/pdf","created_at":"2026-12-20T15:00:02Z"}
            ]""",
            waitFor = "Photos and files",
        )
        waitForText("quote.pdf")
        compose.keepPicture("task-with-a-video")
        assertTrue(!shows("VID_20261220_150000.mp4"))
        compose.onNode(hasContentDescription("Video, Before", substring = true)).performClick()
        waitUntil { compose.onAllNodes(isDialog()).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun pictureOnDisk(): String {
        val file = java.io.File.createTempFile("still", ".png").apply { deleteOnExit() }
        val bitmap = android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(android.graphics.Color.rgb(120, 140, 110))
        file.outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        return file.toURI().toString()
    }

    @Test
    fun `a photo that didn't load is asked for again when it's pressed`() {
        showPhotos()
        waitUntil { compose.onAllNodes(crewPhoto and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        server.answer("GET /v1/attachments/f1/url", """{"url":"https://x.test/f1.jpg","expires_at":"$opensUntil"}""")
        fun asks() = server.asked.count { "/v1/attachments/f1/url" in it }
        val before = asks()
        compose.onNode(crewPhoto).performClick()
        waitUntil { asks() > before }
    }
}
