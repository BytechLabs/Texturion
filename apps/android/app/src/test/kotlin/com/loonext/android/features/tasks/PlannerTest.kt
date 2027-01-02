package com.loonext.android.features.tasks

import android.graphics.Bitmap
import android.net.ConnectivityManager
import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.end
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.model.TaskRepeat
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.onAPhoneIn
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.DayOfWeek
import java.time.Duration
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.temporal.TemporalAdjusters
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowNetwork
import org.robolectric.shadows.ShadowSystemClock

private const val NEW_TASK =
    """{"id":"gutter","company_id":"co_1","title":"Fit gutter","created_by_user_id":"usr_1","created_at":"2026-12-01T08:00:00Z","updated_at":"2026-12-01T08:00:00Z"}"""

/** What each press in the Planner sends, and what is on screen after. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h2400dp")
class PlannerTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private val today = LocalDate.now(ZoneOffset.UTC).toString()
    private val days = LocalDate.parse(today).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        .let { monday -> (0L until 14).map { monday.plusDays(it).toString() } }
    private val open = PlannerDay(off = false, start = "08:00", end = "17:00", free = "08:00")
    private val booked = PlannerBooking("b1", "sink", "sam", today, "13:00", "15:00")
    private val picking = PlannerTask("heater", "Replace the water heater", offer = OfferedDay(), customer_text = CustomerText("Maria Alvarez"))

    @Volatile private var week = PlannerWeek(
        today = today,
        days = days,
        people = listOf(
            PlannerPerson("dana", "Dana", days = days.associateWith { open }),
            PlannerPerson("sam", "Sam", own_hours = true, days = days.associateWith { open }),
        ),
        tasks = listOf(
            PlannerTask("sink", "Inspect sink leak", booked = true),
            PlannerTask(
                "paint",
                "Paint the porch",
                assignee_ids = listOf("dana"),
            ),
        ),
        bookings = listOf(booked),
    )
    @Volatile private var laterWeek: PlannerWeek? = null
    private val asked = CopyOnWriteArrayList<String>()
    private val moveAsks = CopyOnWriteArrayList<Map<String, String?>>()
    @Volatile private var move = DayMove(
        to = days.last(),
        visits = listOf(MovedVisit("sink", "Inspect sink leak", days.last(), "13:00", "15:00", listOf("sam"), ids = listOf("b1"))),
        save = listOf(booked.copy(date = days.last())),
        texts = listOf("sink"),
    )
    private val lateAsks = CopyOnWriteArrayList<String>()
    @Volatile private var late = DayMove(
        to = today,
        visits = listOf(
            MovedVisit("sink", "Inspect sink leak", today, "13:30", "15:30", listOf("sam"), was = VisitTimes("13:00", "15:00")),
            MovedVisit("fence", "Mend the fence", today, "16:00", "17:00", listOf("dana", "sam"), was = VisitTimes("15:30", "16:30")),
        ),
        save = listOf(booked.copy(start = "13:30", end = "15:30")),
        texts = listOf("sink"),
    )
    private val fillAsks = CopyOnWriteArrayList<String>()
    private val carryAsks = CopyOnWriteArrayList<String>()
    @Volatile private var fill = FilledWeek(
        people = listOf("sam"),
        visits = listOf(
            FilledVisit("paint", "Paint the porch", days.last(), "08:00", "10:00", listOf("dana")),
            FilledVisit("fence", "Mend the fence", days.last(), "13:00", "15:00", listOf("sam")),
        ),
        save = listOf(
            PlannerBooking("b2", "paint", "dana", days.last(), "08:00", "10:00"),
            PlannerBooking("b3", "fence", "sam", days.last(), "13:00", "15:00"),
        ),
        texts = listOf("paint"),
        left = 1,
    )
    @Volatile private var saveFails = false
    @Volatile private var createFails = false
    private val createKeys = CopyOnWriteArrayList<String?>()
    /** Keeps the server from answering that a task was made. */
    @Volatile private var hold = CountDownLatch(0)
    private var closed by mutableStateOf(false)
    @Volatile private var repeated = false
    /** What the server could tell customers, one answer after the other. */
    private val offers = ConcurrentLinkedQueue<List<TextOffer>>()
    private val undo = BookingChange(
        remove = listOf("undo-this"),
        assignees = listOf(TaskPeople("paint", listOf("dana"))),
        reminders = listOf(TaskReminder("paint", on = true)),
        series = JsonArray(listOf(buildJsonObject { put("id", "s1") })),
        saved_at = "2026-12-24T17:00:00.000Z",
    )
    private val sent = CopyOnWriteArrayList<Pair<String, String>>()
    private val undone = CopyOnWriteArrayList<String>()
    private val opened = mutableListOf<String>()
    @Volatile private var reachable = true
    private val json = Json { ignoreUnknownKeys = true }

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    private fun answer(request: RecordedRequest): MockResponse {
        val call = "${request.method} ${request.url.encodedPath}"
        val body = request.body?.utf8().orEmpty()
        if (request.method != "GET") sent += call to body
        if (!reachable) return MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
        return when (call) {
            "GET /v1/planner" -> {
                val day = request.url.queryParameter("day").orEmpty().also { asked += it }
                MockResponse(body = json.encodeToString(laterWeek?.takeIf { it.days.first() == day } ?: week))
            }
            "GET /v1/planner/move" -> {
                moveAsks += listOf("to", "person", "give_to", "share", "keep").associateWith { request.url.queryParameter(it) }
                val keep = request.url.queryParameter("keep").orEmpty().split(",").toSet()
                val answer = move.copy(visits = move.visits.filter { visit -> visit.ids.none { it in keep } }, save = move.save.filter { it.id !in keep })
                MockResponse(body = json.encodeToString(answer))
            }
            "GET /v1/planner/late" -> {
                lateAsks += "${request.url.queryParameter("person")} ${request.url.queryParameter("by")}"
                MockResponse(body = json.encodeToString(late))
            }
            "GET /v1/planner/fill" -> {
                fillAsks += request.url.queryParameter("people").orEmpty()
                carryAsks += request.url.queryParameter("carry").orEmpty()
                MockResponse(body = json.encodeToString(fill))
            }
            "POST /v1/planner/time-off" -> {
                val ask = json.parseToJsonElement(body).jsonObject
                val off = TimeOff("off-1", ask.getValue("from").jsonPrimitive.content, ask.getValue("to").jsonPrimitive.content)
                week = week.copy(people = week.people.map { if (it.id == "sam") it.copy(time_off = listOf(off)) else it })
                MockResponse(body = json.encodeToString(SavedTimeOff(week, off.id, visits = 1, first_visit = today)))
            }
            "DELETE /v1/planner/time-off/off-1" -> {
                undone += request.url.queryParameter("undo").orEmpty()
                week = week.copy(people = week.people.map { it.copy(time_off = emptyList()) })
                MockResponse(body = """{"week":${json.encodeToString(week)}}""")
            }
            "PUT /v1/planner/hours" -> MockResponse(body = json.encodeToString(week))
            "PUT /v1/planner/bookings" -> {
                if (saveFails) return MockResponse(code = 500, body = """{"error":"internal"}""")
                val change = json.decodeFromString<BookingChange>(body)
                week = week.applying(change)
                MockResponse(body = json.encodeToString(SavedBookings(week, undo, offers = offers.poll().orEmpty(), repeated = repeated)))
            }
            "POST /v1/tasks" -> {
                createKeys += request.headers["Idempotency-Key"]
                if (createFails) return MockResponse(code = 500, body = """{"error":"internal"}""")
                hold.await()
                week = week.copy(tasks = week.tasks + PlannerTask("gutter", "Fit gutter"))
                MockResponse(code = 201, body = NEW_TASK)
            }
            "POST /v1/scheduled-messages/send" -> MockResponse(body = """{"sent":[{"id":"text-1","sends_at":null}]}""")
            else -> MockResponse(code = 404, body = """{"error":"not in this test"}""")
        }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = answer(request)
        }
        server.start()
        graph = AppGraph(
            ApplicationProvider.getApplicationContext(),
            supabaseUrl = server.url("/gotrue").toString(),
            apiUrl = server.url("/").toString().trimEnd('/'),
            sessionPreferences = sessionPreferences.dataStore,
        )
        val session = Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "usr_1", "a@b.c")
        runBlocking { graph.sessionStore.save(session) }
    }

    @After
    fun tearDown() {
        graph.end()
        server.close()
    }

    private fun show(role: String = MemberRole.OWNER, me: String = "dana", timezone: String = "UTC", waitsFor: String = "to book") {
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalWorkspaceZone provides ZoneId.of(timezone)) {
                    if (!closed) Planner(graph, "co_1", role, me, timezone, onClose = {}, onOpenTask = { opened += it })
                    TaskNoticeHost(graph, "co_1", onOpenTask = {}, Modifier.fillMaxSize().wrapContentHeight(Alignment.Bottom))
                }
            }
        }
        waitFor(if (role == MemberRole.READ_ONLY) "Inspect sink leak" else waitsFor)
    }

    private fun inSheet(text: String) =
        compose.onNode(hasText(text) and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet")))

    private fun pickDay(day: String) =
        compose.onNode(
            hasContentDescription(TimestampFormat.fullDay(LocalDate.parse(day), "en"), substring = true) and hasClickAction() and
                hasAnyAncestor(hasTestTag("planner-sheet")),
        ).performScrollTo().performClick()

    /** Opens what waits, and the task in it. */
    private fun openPaint() {
        compose.onNodeWithText("1 task to book").performScrollTo().performClick()
        compose.onNodeWithText("Paint the porch").performScrollTo().performClick()
    }

    /** Somebody's name in the day, which opens what can be done for them. */
    private fun name(name: String) = compose.onNode(hasText(name) and hasClickAction())

    private fun fromName(name: String, action: String) {
        name(name).performScrollTo().performClick()
        compose.onNodeWithText(action).performClick()
    }

    private fun openTimeOffOfSam() {
        fromName("Sam", "Time off")
        waitFor("Pick a day")
    }

    private fun closeSheet() {
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag("planner-sheet")).fetchSemanticsNodes().isEmpty() }
    }

    /** From the menu beside a visit's title. */
    private fun fromMenu(action: String) {
        compose.onNodeWithContentDescription("More actions").performScrollTo().performClick()
        waitFor(action)
        compose.onNodeWithText(action).performClick()
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitForSent(count: Int) = compose.waitUntil(30_000) { sent.size >= count }

    private fun change(index: Int) = json.decodeFromString<BookingChange>(sent[index].second)

    private fun shoot(name: String, of: SemanticsNodeInteraction = compose.onNodeWithTag("planner-sheet")) =
        keep(name) { of.captureToImage().asAndroidBitmap() }

    /** With the menu that is open. */
    private fun shootAll(name: String) = keep(name) { compose.pictureOfAllWindows() }

    private fun keep(name: String, picture: () -> Bitmap) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { picture().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun `a task to book opens with its person and books in one press, and Undo sends back what the server gave`() {
        show()
        openPaint()
        waitFor("Who")
        inSheet("Book").performClick()
        waitFor("Booked Dana for")

        val saved = change(0).save.single()
        assertEquals(listOf("paint", "dana", today), listOf(saved.task_id, saved.assignee_id, saved.date))
        assertEquals("08:00" to "10:00", saved.start to saved.end)

        compose.onNodeWithText("Undo").performClick()
        waitForSent(2)
        assertEquals(undo, change(1))
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `with no signal it only shows`() {
        show()
        compose.onNodeWithText("You’re offline.").assertDoesNotExist()
        shadowOf(ApplicationProvider.getApplicationContext<android.content.Context>().getSystemService(ConnectivityManager::class.java)).networkCallbacks.forEach {
            val lost = ShadowNetwork.newInstance(7)
            it.onAvailable(lost)
            it.onLost(lost)
        }
        waitFor("You’re offline.")
        for (gone in listOf("Move day", "Book")) compose.onNodeWithText(gone).assertDoesNotExist()
        compose.onNodeWithContentDescription("Book a task").assertDoesNotExist()
        // This phone doesn't have the task, so its visit can't be pressed.
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Inspect sink leak") and hasClickAction()).fetchSemanticsNodes().isEmpty() }
        compose.keepPicture("planner-offline")
        // A week the phone doesn't have isn't an empty one.
        reachable = false
        repeat(2) { compose.onNodeWithContentDescription("Next week").performClick() }
        waitFor("This week isn’t on your phone. It opens when there is a signal.")
        compose.keepPicture("planner-not-kept")
    }

    @Test
    fun `a week that can't be read again stays, and says so until it can`() {
        show()
        reachable = false
        // One the phone doesn't have says so, and isn't an empty week.
        compose.onNodeWithContentDescription("Next week").performClick()
        waitFor("Try again")
        compose.onNodeWithContentDescription("Previous week").performClick()
        waitFor("Can’t reach Loonext right now. Trying again.")
        compose.onNodeWithContentDescription("Book a task").assertDoesNotExist()
        compose.onNodeWithText("Inspect sink leak").assertExists()
        reachable = true
        compose.mainClock.advanceTimeBy(20_000)
        compose.waitUntil(30_000) { compose.onAllNodes(hasContentDescription("Book a task")).fetchSemanticsNodes().isNotEmpty() }
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a phone on another clock is told whose times these are, in the form too`() = onAPhoneIn("America/Vancouver") {
        show(timezone = "America/Toronto")
        compose.onNodeWithText("Eastern Time").assertExists()
        compose.keepPicture("planner-elsewhere")
        openPaint()
        waitFor("Who")
        compose.onAllNodesWithText("Eastern Time").assertCountEquals(2)
        compose.keepPicture("booking-elsewhere")
    }

    @Test
    fun `another day or person takes the place of the one chosen`() {
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        val other = days.last()
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(LocalDate.parse(other), "en")).performScrollTo().performClick()
        compose.onAllNodes(hasText("Dana"))[1].performScrollTo().performClick()
        compose.onNodeWithText("Save").performClick()
        waitForSent(1)
        assertEquals(listOf(booked.copy(assignee_id = "dana", date = other)), change(0).save)
        assertEquals(emptyList<String>(), change(0).remove)
    }

    @Test
    fun `a day and a person can be added to a visit`() {
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        fromMenu("Add a day or person")
        compose.onAllNodes(hasText("Dana"))[1].performScrollTo().performClick()
        compose.onNodeWithText("Save").performClick()
        waitForSent(1)
        assertEquals(listOf("sam", "dana"), change(0).save.map { it.assignee_id })
        assertEquals("b1", change(0).save.first().id)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a repeating task says so once booked, and its later visits change only when asked`() {
        val weekly = TaskRepeat(kind = "schedule", unit = "week", every = 2)
        week = week.copy(tasks = week.tasks.map { if (it.id == "sink") it.copy(repeats = true, repeat = weekly) else it })
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        // How often is changed on the task.
        compose.onNodeWithText("Repeat").assertDoesNotExist()
        compose.onNodeWithText("Repeats every 2 weeks").performClick()
        assertEquals(listOf("sink"), opened)
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        compose.onNodeWithText("Save").performClick()
        waitForSent(1)
        assertEquals(null, change(0).later)

        repeated = true
        waitFor("Booked Sam for")
        compose.onAllNodes(hasText("Inspect sink leak"))[0].performClick()
        waitFor("Save")
        compose.onNodeWithText("Change the later visits too").assertExists()
        shoot("planner-later-visits")
        fromMenu("Remove this and later visits")
        waitForSent(2)
        assertEquals(true, change(1).later)
        waitFor("Same every time it repeats.")
    }

    @Test
    fun `a crew moves together`() {
        week = week.copy(bookings = listOf(booked, booked.copy(id = "b2", assignee_id = "dana")))
        show()
        compose.onAllNodes(hasText("Inspect sink leak"))[0].performClick()
        waitFor("Save")
        val other = days.last()
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(LocalDate.parse(other), "en")).performScrollTo().performClick()
        compose.onNodeWithText("Save").performClick()
        waitForSent(1)
        assertEquals(setOf("b1" to other, "b2" to other), change(0).save.map { it.id to it.date }.toSet())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `three crews and who is left fit one screen`() {
        val crews = mapOf(
            PlannerTask("garage", "Frame the garage", booked = true, place = listOf("Mercer Homes", "41 Quarry Road")) to
                listOf("Ana Silva", "Ben Carter", "Chris Doyle", "Dana Brightside"),
            PlannerTask("driveway", "Pour the driveway", booked = true, place = listOf("Dale Finch", "9 Harbour Lane")) to
                listOf("Eli Novak", "Faye Lund", "Gus Romero"),
            PlannerTask("drywall", "Drywall, second floor", booked = true, place = listOf("Oak Street Dental", "220 Oak Street")) to
                listOf("Hana Ito", "Ivan Petrov", "Kai Brooks"),
        )
        val usual = days.associateWith { open.copy(off = LocalDate.parse(it).dayOfWeek >= DayOfWeek.SATURDAY && it != today) }
        // They are all busy until the Thursday of next week, which is the first day with room.
        val taken = days.filter { it == today || (it in today..days[9] && usual[it]?.off == false) }
        week = week.copy(
            people = crews.values.flatten().map { PlannerPerson(it, it, days = usual.mapValues { (_, day) -> day.copy(free = "16:00") }) } +
                PlannerPerson("Leo Park", "Leo Park", days = usual),
            tasks = week.tasks.filterNot { it.booked } + crews.keys,
            bookings = crews.flatMap { (task, names) ->
                taken.flatMap { day -> names.map { PlannerBooking("$it $day", task.id, it, day, "08:00", "16:00") } }
            },
        )
        val garage = crews.keys.first()
        val visit = MovedVisit(
            garage.id, garage.title, days[10], "08:00", "16:00", crews.getValue(garage), ids = crews.getValue(garage).map { "$it $today" },
        )
        move = move.copy(to = days[10], visits = listOf(visit), full = taken - today)
        show()
        shoot("planner crews", compose.onRoot())
        for (task in crews.keys) compose.onNodeWithText(task.title).assertIsDisplayed()
        // Every name is whole on its line.
        name("Eli\u00A0Novak, Faye\u00A0Lund, Gus\u00A0Romero").assertIsDisplayed()
        name("Leo Park").assertIsDisplayed()
        val crew = "Ana\u00A0Silva, Ben\u00A0Carter, Chris\u00A0Doyle, Dana\u00A0Brightside"
        name(crew).performClick()
        shootAll("planner crew of four menu")
        compose.onNodeWithText("Book a task").performClick()
        waitFor("Paint the porch")
        shootAll("planner crew of four tasks")
        compose.onNode(hasText("Paint the porch") and hasAnyAncestor(isDialog())).performClick()
        waitFor("Nobody yet")
        shootAll("planner crew of four booked")
        closeSheet()
        compose.onNodeWithText("Frame the garage").performClick()
        waitFor("Save")
        shootAll("planner crew of four visit")
        closeSheet()
        fromName(crew, "Move visits")
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Frame the garage")).fetchSemanticsNodes().size == 2 }
        shootAll("planner crew of four moved")
        // A day with no room can't be chosen.
        compose.onNodeWithContentDescription("${TimestampFormat.fullDay(LocalDate.parse(days[7]), "en")}, already booked").assertIsNotEnabled()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1000dp-xhdpi")
    fun `a crew on the same visit is one row, and all of them are booked, moved or left out from it`() {
        val lee = week.people[1].copy(id = "lee", name = "Lee")
        week = week.copy(
            people = week.people + lee,
            bookings = listOf(booked, booked.copy(id = "b2", assignee_id = "lee")),
        )
        show()
        assertEquals(1, compose.onAllNodes(hasText("Inspect sink leak")).fetchSemanticsNodes().size)
        name("Sam, Lee").performScrollTo().performClick()
        shootAll("planner crew menu")
        // Time off is one person's, so it asks whose.
        compose.onNodeWithText("Time off").performClick()
        shootAll("planner crew time off")
        compose.onNodeWithText("Lee").performClick()
        waitFor("Pick a day")
        compose.onNodeWithTag("planner-sheet").assert(hasAnyDescendant(hasText("Lee")))
        closeSheet()
        fromName("Sam, Lee", "Move visits")
        compose.waitUntil(10_000) { moveAsks.any { it["person"] == "sam" } }
        compose.onNodeWithText("Whose visits").assertDoesNotExist()
        compose.onNodeWithText("Who goes").assertDoesNotExist()
        closeSheet()
        fromName("Sam, Lee", "Book a task")
        waitFor("Paint the porch")
        compose.onNode(hasText("Paint the porch") and hasAnyAncestor(isDialog())).performClick()
        waitFor("Nobody yet")
        inSheet("Sam").assertIsSelected()
        inSheet("Lee").assertIsSelected()
    }

    @Test
    fun `a day moves in two presses, showing where its visits go`() {
        show()
        compose.onNodeWithText("Move day").performClick()
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Inspect sink leak")).fetchSemanticsNodes().size == 2 }
        // Only Sam has visits, and is chosen above. Their name isn't said again on each.
        compose.onNodeWithText("PM, Sam", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Move").performClick()
        waitFor("Moved to")
        assertEquals(move.save, change(0).save)
        assertEquals(listOf("sink"), change(0).texts)
        assertEquals(null, change(0).reminders)
    }

    @Test
    fun `a visit says its day when it goes to another than the one marked`() {
        fun day(date: String) =
            hasText(TimestampFormat.weekdayDate(LocalDate.parse(date), false, "en") + ", 1 – 3 PM", substring = true) and hasAnyAncestor(isDialog())
        show()
        compose.onNodeWithText("Move day").performClick()
        compose.waitUntil(10_000) { runCatching { compose.onNodeWithText("Move").assertIsEnabled() }.isSuccess }
        compose.onNode(day(days.last())).assertDoesNotExist()
        // A day with work already has a dot, and says so aloud.
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(LocalDate.parse(today), "en") + ", already booked").assertExists()
        closeSheet()
        move = move.copy(visits = move.visits.map { it.copy(date = days[12]) })
        compose.onNodeWithText("Move day").performClick()
        compose.waitUntil(10_000) { compose.onAllNodes(day(days[12])).fetchSemanticsNodes().isNotEmpty() }
    }

    /** Rain: the fence and the deck go, the kitchen stays, and one customer is only home later in the week. */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `one visit stays, another goes to a day of its own, and the rest of the day moves`() {
        val next = days[7]
        val onTheDay = listOf(
            PlannerBooking("m1", "fence", "sam", today, "08:00", "12:00"),
            PlannerBooking("m2", "deck", "dana", today, "08:00", "16:00"),
            PlannerBooking("m3", "faucet", "sam", today, "12:30", "14:00"),
            PlannerBooking("m4", "gate", "sam", today, "14:30", "16:30"),
        )
        val titles = mapOf(
            "fence" to "Mend the fence", "deck" to "Stain the back deck", "faucet" to "Swap the kitchen faucet", "gate" to "Hang the garden gate",
        )
        week = week.copy(
            people = listOf("dana" to "Dana Brightside", "sam" to "Sam Rivera", "jordan" to "Jordan Lee")
                .map { (id, name) -> PlannerPerson(id, name, days = days.associateWith { open }) },
            tasks = titles.map { (id, title) -> PlannerTask(id, title, booked = true) } + PlannerTask("sink", "Look at the sink"),
            bookings = onTheDay,
        )
        val save = onTheDay.map { it.copy(date = next) }
        move = DayMove(next, save.map { MovedVisit(it.task_id, titles.getValue(it.task_id), next, it.start, it.end, listOfNotNull(it.assignee_id), ids = listOf(it.id)) }, save, texts = listOf("fence"))
        show()
        compose.onNodeWithText("Move day").performScrollTo().performClick()
        waitFor("8 AM – 12 PM, Sam\u00A0Rivera")
        shoot("move part of a day, before")
        compose.onNode(hasContentDescription("Swap the kitchen faucet") and isToggleable()).performScrollTo().performClick()
        waitFor("Stays 12:30 – 2:00 PM, Sam\u00A0Rivera")
        compose.waitUntil(10_000) { moveAsks.last()["keep"] == "m3" }
        shoot("move part of a day, one stays")
        compose.onNode(hasText("Hang the garden gate") and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet"))).performScrollTo().performClick()
        waitFor("Use this time")
        compose.onNodeWithContentDescription("More actions").assertDoesNotExist()
        pickDay(days[10])
        shoot("move part of a day, one pressed")
        inSheet("Use this time").performClick()
        waitFor("${TimestampFormat.weekdayDate(LocalDate.parse(days[10]), false, "en")}, 2:30 – 4:30 PM, Sam\u00A0Rivera")
        shoot("move part of a day, one goes elsewhere")
        compose.waitUntil(10_000) { runCatching { inSheet("Move").assertIsEnabled() }.isSuccess }
        ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
        inSheet("Move").performClick()
        waitForSent(1)
        assertEquals(listOf("m1" to next, "m2" to next, "m4" to days[10]), change(0).save.map { it.id to it.date })
        assertEquals(listOf("fence", "gate"), change(0).texts)
    }

    @Test
    fun `a visit put back where it was stays, and a single one has no tick`() {
        show()
        compose.onNodeWithText("Move day").performClick()
        waitFor("Who goes")
        val visit = hasText("Inspect sink leak") and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet"))
        compose.waitUntil(10_000) { compose.onAllNodes(visit).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(isToggleable() and hasAnyAncestor(hasTestTag("planner-sheet"))).assertDoesNotExist()
        compose.onNode(visit).performScrollTo().performClick()
        waitFor("Use this time")
        pickDay(today)
        inSheet("Use this time").performClick()
        waitFor("Stays ")
        compose.waitUntil(10_000) { moveAsks.last()["keep"] == "b1" }
        inSheet("Move").assertIsNotEnabled()
    }

    @Test
    fun `what one person has is moved from their name`() {
        show()
        fromName("Sam", "Move visits")
        waitFor("Move Sam's visits")
        assertEquals(2, compose.onAllNodes(hasText(TimestampFormat.fullDay(LocalDate.parse(today), "en"))).fetchSemanticsNodes().size)
        compose.onNodeWithText("Whose visits").assertDoesNotExist()
        compose.waitUntil(10_000) { moveAsks.any { it["person"] == "sam" } }
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `somebody late has the rest of their day pushed back`() {
        week = week.copy(can_run_late = listOf("sam"))
        show()
        name("Sam").performClick()
        waitFor("Running late")
        shootAll("planner-name-late")
        compose.onNodeWithText("Running late").performClick()
        waitFor("Was 1")
        shootAll("running-late")
        // Whose visits these are is said once, and who else comes along with their visit.
        compose.onNodeWithText("Dana, Sam", substring = true).assertExists()
        inSheet("1 hour").performClick()
        compose.waitUntil(10_000) { "sam 60" in lateAsks }
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Push back visits") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        inSheet("Push back visits").performClick()
        waitFor("2 visits pushed back.")
        assertEquals(listOf("sam 30", "sam 60"), lateAsks.toList())
        assertEquals(late.save, change(0).save)
        assertEquals(listOf("sink"), change(0).texts)
        assertEquals(true, change(0).late)
    }

    @Test
    fun `nobody without a visit left today is offered to be late`() {
        week = week.copy(can_run_late = listOf("dana"))
        show()
        name("Sam").performClick()
        waitFor("Move visits")
        compose.onNodeWithText("Running late").assertDoesNotExist()
    }

    @Test
    fun `what is still to book is listed, and the rest is found by name with the day it has`() {
        show()
        compose.onNodeWithContentDescription("Book a task").performClick()
        waitFor("Search or type a new task")
        compose.onNodeWithText("Paint the porch").assertExists()
        val day = TimestampFormat.weekdayDate(LocalDate.parse(today), false, "en")
        compose.onNodeWithText("Booked $day").assertDoesNotExist()
        compose.onNode(hasSetTextAction()).performTextReplacement("sink")
        waitFor("Booked $day")
        compose.onNodeWithText("Paint the porch").assertDoesNotExist()
    }

    @Test
    fun `somebody's day can be given to somebody else, and the server is asked for the texts about it`() {
        show()
        compose.onNodeWithText("Move day").performClick()
        waitFor("Who goes")
        inSheet("Sam").performScrollTo().performClick()
        compose.onAllNodes(hasText("Dana")).onLast().performClick()
        waitFor("Give to Dana")
        compose.waitUntil(10_000) { moveAsks.any { it["give_to"] == "dana" && it["person"] == "sam" } }
        compose.waitUntil(10_000) { runCatching { compose.onNodeWithText("Give to Dana").assertIsEnabled() }.isSuccess }
        compose.onNodeWithText("Text", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Give to Dana").performClick()
        waitFor("Dana has these visits now.")
        assertEquals(null, change(0).reminders)
        assertEquals(listOf("sink"), change(0).texts)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `everything that waits is booked in two presses`() {
        week = week.copy(tasks = week.tasks + PlannerTask("fence", "Mend the fence") + PlannerTask("deck", "Stain the deck"))
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("No room")
        compose.onNodeWithText("Stain the deck").assertExists()
        shoot("planner-book-all")
        compose.onNodeWithText("Book 2 visits").performClick()
        waitFor("2 visits booked for the week after.")
        shoot("planner booked for the week after", compose.onRoot())
        assertEquals(fill.save, change(0).save)
        assertEquals(listOf("paint"), change(0).texts)
        compose.onNodeWithText("Book all").assertDoesNotExist()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `next week starts from what ran for days this week, on one line`() {
        val friday = days[4]
        val garage = PlannerTask("garage", "Frame the garage", booked = true, goes_on = true, last_day = friday)
        val monday = LocalDate.parse(days[7])
        val ahead = (0L until 14).map { monday.plusDays(it).toString() }
        laterWeek = week.copy(
            days = ahead,
            people = week.people.map { it.copy(days = ahead.associateWith { open }) },
            tasks = listOf(PlannerTask("fence", "Mend the fence"), garage),
            bookings = emptyList(),
        )
        val visits = listOf(0, 1, 2, 4).map { FilledVisit("garage", garage.title, ahead[it], "08:00", "16:00", listOf("dana", "sam"), carried = true) }
        fill = fill.copy(
            visits = visits + FilledVisit("fence", "Mend the fence", ahead[3], "08:00", "10:00", listOf("sam")),
            save = visits.map { PlannerBooking("garage ${it.date}", "garage", "dana", it.date, it.start, it.end) },
            left = 0,
        )
        show()
        compose.onNodeWithContentDescription("Next week").performScrollTo().performClick()
        waitFor("2 tasks to book")
        compose.onNodeWithText("2 tasks to book").performScrollTo().performClick()
        val until = TimestampFormat.weekdayDate(LocalDate.parse(friday), false, "en")
        compose.onNodeWithText(if (friday < today) "Last visit $until" else "Booked until $until").assertExists()
        shoot("planner job goes on", compose.onRoot())
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("same as the week before")
        assertEquals(listOf("true"), carryAsks)
        compose.onNodeWithText("Mon – Wed and Fri, 8 AM – 4 PM, Dana and Sam", useUnmergedTree = true).assertExists()
        shoot("planner same as the week before")
        compose.onNodeWithText("Book 5 visits").performClick()
        waitFor("5 visits booked.")
        assertEquals(fill.save, change(0).save)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `what a customer picked is to book, who is still picking stands below, and either opens the task`() {
        val picked = ZonedDateTime.of(LocalDate.parse(today).plusDays(1), LocalTime.of(13, 0), ZoneOffset.UTC).toInstant().toString()
        val heater = PlannerTask("heater", "Replace the water heater", due = days[0], offer = OfferedDay(), customer_text = CustomerText("Maria Alvarez"))
        val tap = PlannerTask("tap", "Fix the kitchen tap", offer = OfferedDay(picked), customer_text = CustomerText("Priya Natarajan"))
        week = week.copy(tasks = week.tasks + heater + tap)
        show()
        compose.onNodeWithText("2 tasks to book").performScrollTo().performClick()
        compose.onNodeWithText("Maria Alvarez is picking a time", useUnmergedTree = true).assertExists()
        compose.onNode(hasText("Priya Natarajan picked ", substring = true), useUnmergedTree = true).assertExists()
        shoot("planner customers picking", compose.onRoot())
        compose.onNodeWithText("Replace the water heater").performScrollTo().performClick()
        assertEquals(listOf("heater"), opened)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `with only customers to wait for, there is nothing to book`() {
        week = week.copy(tasks = week.tasks.filter { it.booked } + PlannerTask("heater", "Replace the water heater", offer = OfferedDay()))
        show(waitsFor = "1 customer is picking a time")
        compose.onNodeWithText("Book").assertDoesNotExist()
        compose.onNodeWithText("Book all").assertDoesNotExist()
        shoot("planner only customers picking", compose.onRoot())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `one answer alone is booked with the sheet that knows the time they picked`() {
        val at = ZonedDateTime.of(LocalDate.parse(today).plusDays(3), LocalTime.of(13, 0), ZoneOffset.UTC).toInstant().toString()
        val tap = PlannerTask("tap", "Fix the kitchen tap", offer = OfferedDay(at), customer_text = CustomerText("Priya Natarajan"))
        week = week.copy(tasks = week.tasks.filter { it.booked } + tap)
        show()
        compose.onNodeWithText("1 task to book").performScrollTo().performClick()
        shoot("planner one customer picked", compose.onRoot())
        val day = at.take(10)
        val visit = FilledVisit("tap", "Fix the kitchen tap", day, "13:00", "15:00", listOf("sam"))
        fill = fill.copy(visits = listOf(visit), save = listOf(PlannerBooking("b-tap", "tap", "sam", day, "13:00", "15:00")), left = 0)
        compose.onNodeWithText("Book").performScrollTo().performClick()
        waitFor("1 – 3 PM, Sam")
        shoot("planner books what they picked")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a time nobody is free for has no room, and the one that is chosen says what they picked`() {
        val day = days[9]
        val at = ZonedDateTime.of(LocalDate.parse(day), LocalTime.of(13, 0), ZoneOffset.UTC).toInstant().toString()
        val tap = PlannerTask(
            "tap", "Fix the kitchen tap", minutes = 120, customer_text = CustomerText("Priya Natarajan"),
            offer = OfferedDay(at, PickedVisit(day, "13:00", "15:00")),
        )
        week = week.copy(tasks = week.tasks + tap)
        val visit = FilledVisit("paint", "Paint the porch", days[7], "08:00", "10:00", listOf("sam"))
        fill = fill.copy(visits = listOf(visit), save = listOf(PlannerBooking("b-paint", "paint", "sam", visit.date, "08:00", "10:00")), left = 1)
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("No room")
        shoot("planner no room for what they picked")
        compose.onNode(hasText("Fix the kitchen tap") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        compose.onNode(hasText("Priya Natarajan picked", substring = true) and hasAnyAncestor(hasTestTag("planner-sheet"))).assertDoesNotExist()
        pickDay(days[10])
        compose.waitForIdle()
        shoot("planner changes what they picked")
        inSheet("Use this time").performClick()
        waitFor("Priya Natarajan picked")
        compose.onNodeWithText("No room").assertDoesNotExist()
        shoot("planner another time than they picked")
    }

    @Test
    fun `a job that goes on alone is offered as it was, not in an empty form`() {
        val garage = PlannerTask("garage", "Frame the garage", booked = true, goes_on = true, last_day = days.last())
        week = week.copy(tasks = week.tasks.filter { it.booked } + garage)
        fill = fill.copy(visits = listOf(FilledVisit("garage", garage.title, days[7], "08:00", "16:00", listOf("dana"), carried = true)), left = 0)
        show()
        compose.onNodeWithText("Book").performScrollTo().performClick()
        waitFor("same as the week before")
        compose.onNodeWithText("Book 1 visit").assertExists()
    }

    @Test
    fun `a task can be left out, and who does the others can be chosen`() {
        week = week.copy(tasks = week.tasks + PlannerTask("fence", "Mend the fence"))
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("Share the tasks nobody is on between")
        compose.onNode(hasText("Dana") and hasClickAction() and hasAnyAncestor(hasTestTag("planner-sheet")) and !isToggleable()).performClick()
        compose.waitUntil(10_000) { fillAsks.contains("sam,dana") }
        compose.onNode(hasContentDescription("Paint the porch") and isToggleable()).performScrollTo().performClick()
        compose.waitUntil(10_000) { runCatching { compose.onNodeWithText("Book 1 visit").assertIsEnabled() }.isSuccess }
        compose.onNodeWithText("Book 1 visit").performClick()
        waitForSent(1)
        assertEquals(listOf("fence"), change(0).save.map { it.task_id })
        assertEquals(emptyList<String>(), change(0).texts.orEmpty())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a visit gets another day and somebody else before everything is booked`() {
        val monday = days[7]
        val tuesday = days[8]
        week = week.copy(tasks = (week.tasks + PlannerTask("fence", "Mend the fence")).map { it.copy(customer_text = CustomerText("Maria")) })
        fill = fill.copy(
            visits = listOf(
                FilledVisit("paint", "Paint the porch", monday, "08:00", "10:00", listOf("sam")),
                FilledVisit("fence", "Mend the fence", tuesday, "08:00", "10:00", listOf("sam")),
            ),
            save = listOf(
                PlannerBooking("b-paint", "paint", "sam", monday, "08:00", "10:00"),
                PlannerBooking("b-fence", "fence", "sam", tuesday, "08:00", "10:00"),
            ),
            left = 0,
        )
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("Share the tasks nobody is on between")
        shoot("planner before one is changed")
        compose.onNode(hasText("Paint the porch") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        compose.onNodeWithText("Repeat").assertDoesNotExist()
        // Nobody is asked about a visit that isn't saved.
        compose.onNodeWithText("Let them pick").assertDoesNotExist()
        // The time that is free beside the other visit.
        pickDay(tuesday)
        shoot("planner changes one before it is booked")
        inSheet("Use this time").performClick()
        waitFor("Share the tasks nobody is on between")
        compose.onNode(hasText("Tue, 10 AM – 12 PM, Sam", substring = true)).performScrollTo().assertExists()
        shoot("planner after one is changed")
        // The second tap of a double tap on "Use this time" isn't a yes to all of them.
        compose.onNodeWithText("Book 2 visits").performClick()
        compose.waitForIdle()
        assertTrue(compose.onAllNodesWithText("Book 2 visits").fetchSemanticsNodes().isNotEmpty())
        ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
        compose.onNodeWithText("Book 2 visits").performClick()
        waitForSent(1)
        val (fence, paint) = change(0).save
        assertEquals("b-fence", fence.id)
        assertEquals(listOf("paint", "sam", tuesday, "10:00", "12:00"), listOf(paint.task_id, paint.assignee_id, paint.date, paint.start, paint.end))
        assertEquals(listOf("paint"), change(0).texts)
    }

    /** A crew of four, a job that goes on, and a visit somebody else makes the day after. */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `picture of a visit changed in a full week`() {
        val crew = listOf("Dana Brightside", "Sam Rivera", "Jordan Lee", "Mia Okafor")
        val ahead = (7..11).map { days[it] }
        fun visit(task: String, title: String, day: Int, start: String, end: String, vararg who: String) =
            FilledVisit(task, title, ahead[day], start, end, who.toList())
        val visits = (0..2).map { visit("deck", "Rebuild the back deck", it, "08:00", "16:00", "dana", "mia").copy(carried = true) } + listOf(
            visit("drain", "Unclog the basement drain", 0, "08:00", "10:00", "sam"),
            visit("heater", "Replace the water heater", 0, "10:00", "14:00", "sam"),
            visit("faucet", "Swap the kitchen faucet", 1, "08:00", "09:30", "jordan"),
            visit("fence", "Mend the fence behind the garage", 1, "09:30", "12:30", "jordan"),
            visit("quote", "Quote for the new bathroom", 2, "13:00", "14:00", "sam"),
        )
        week = week.copy(
            people = listOf("dana", "sam", "jordan", "mia").zip(crew) { id, person -> PlannerPerson(id, person, days = days.associateWith { open }) },
            tasks = (visits + visit("gutter", "Clean the gutters", 0, "", "")).distinctBy { it.task_id }.map { PlannerTask(it.task_id, it.title) },
            bookings = emptyList(),
        )
        fill = FilledWeek(people = listOf("sam", "jordan"), visits = visits, left = 1)
        show()
        shoot("plan a full week, planner", compose.onRoot())
        compose.onNode(hasText("Book all") and hasClickAction()).performScrollTo().performClick()
        waitFor("Unclog the basement drain")
        shoot("plan a full week, before")
        compose.onNode(hasText("Unclog the basement drain") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        shoot("plan a full week, pressed")
        inSheet("Jordan Lee").performScrollTo().performClick()
        inSheet("Sam Rivera").performScrollTo().performClick()
        pickDay(ahead[1])
        inSheet("Use this time").performClick()
        waitFor("Tue, 12:30 – 2:30 PM, Jordan\u00A0Lee")
        shoot("plan a full week, changed")
        compose.onNode(hasText("Quote for the new bathroom") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        inSheet("Mia Okafor").performScrollTo().performClick()
        waitFor("Overlaps Rebuild the back deck")
        shoot("plan a full week, in the way")
        inSheet("Use this time").performClick()
        waitFor("Wed, 1 – 2 PM, Sam\u00A0Rivera and Mia\u00A0Okafor")
        compose.onNode(hasText("Overlaps Rebuild the back deck", substring = true)).assertIsDisplayed()
        shoot("plan a full week, kept all the same")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `what had no room gets a day by hand, and what is in the way says so`() {
        week = week.copy(tasks = week.tasks + PlannerTask("deck", "Stain the deck"))
        val visit = FilledVisit("paint", "Paint the porch", days[7], "08:00", "10:00", listOf("sam"))
        fill = fill.copy(visits = listOf(visit), save = listOf(PlannerBooking("b-paint", "paint", "sam", visit.date, "08:00", "10:00")), left = 1)
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor("No room")
        compose.onNode(hasText("Stain the deck") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        inSheet("Dana").performClick()
        pickDay(days[9])
        inSheet("Use this time").performClick()
        waitFor("Wed, 8 – 10 AM, Dana")
        compose.onNodeWithText("No room").assertDoesNotExist()
        // Left out, and changed after all: then it goes.
        compose.onNode(hasContentDescription("Stain the deck") and isToggleable()).performScrollTo().performClick()
        compose.onNodeWithText("Book 1 visit").assertExists()
        shoot("planner leaves one out")
        compose.onNode(hasText("Stain the deck") and hasClickAction()).performScrollTo().performClick()
        waitFor("Use this time")
        inSheet("Use this time").performClick()
        compose.waitForIdle()
        ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
        compose.onNodeWithText("Book 2 visits").performClick()
        waitForSent(1)
        assertEquals(listOf("paint" to "sam", "deck" to "dana"), change(0).save.map { it.task_id to it.assignee_id })
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a task can be made to repeat where it is booked`() {
        week = week.copy(tasks = week.tasks.map { it.copy(customer_text = CustomerText("Maria")) })
        show()
        openPaint()
        waitFor("Repeat")
        compose.onNodeWithText("Let them pick").assertExists()
        compose.onNodeWithText("Repeat").performScrollTo().performClick()
        compose.onNodeWithText("Never").performScrollTo().performClick()
        waitFor("Every 2 weeks")
        compose.onNodeWithText("Every week").performClick()
        // A customer picks one day, not a day for every week.
        compose.onNodeWithText("Let them pick").assertDoesNotExist()
        shoot("planner-repeat")
        inSheet("Book").performClick()
        waitForSent(1)
        assertEquals(BookingRepeat("paint", "week", 1), change(0).repeat)
    }

    @Test
    fun `a task can be booked weeks ahead`() {
        val later = days.map { LocalDate.parse(it).plusDays(14).toString() }
        laterWeek = week.copy(days = later, bookings = emptyList(), people = week.people.map { it.copy(days = later.associateWith { open }) })
        show()
        openPaint()
        waitFor("Who")
        compose.onNodeWithContentDescription("Later days").performScrollTo().performClick()
        val day = compose.onNodeWithContentDescription(TimestampFormat.fullDay(LocalDate.parse(later.last()), "en"))
        day.performScrollTo().performClick()
        compose.waitUntil(10_000) { asked.contains(later.first()) }
        compose.waitUntil(10_000) { runCatching { inSheet("Book").assertIsEnabled() }.isSuccess }
        inSheet("Book").performClick()
        waitForSent(1)
        assertEquals(later.last(), change(0).save.maxOf { it.date })
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `the customer is asked about after booking, and hears nothing before Send`() {
        offers += listOf(TextOffer("text-1", "paint", "cv-1", "Maria, we come Thursday at 8 AM to paint the porch.", "Maria"))
        show()
        openPaint()
        waitFor("Who")
        compose.onNodeWithText("Text Maria", substring = true).assertDoesNotExist()
        shootAll("planner-book-form")
        inSheet("Book").performClick()
        waitFor("Text Maria about it?")
        assertEquals(listOf("paint"), change(0).texts)
        assertEquals(null, change(0).reminders)
        assertEquals(1, sent.size)
        shootAll("planner-asks-to-text")

        compose.onNodeWithText("Send").performClick()
        waitFor("Sending to Maria.")
        assertEquals("POST /v1/scheduled-messages/send" to """{"texts":[{"id":"text-1"}]}""", sent.last())
    }

    @Test
    fun `Undo takes the question away, and what putting it back would say is asked instead`() {
        offers += listOf(TextOffer("text-1", "sink", "cv-1", "Your visit is off.", "Maria"))
        offers += listOf(TextOffer("text-2", "sink", "cv-1", "Your visit is on again.", "Maria"))
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        fromMenu("Remove this visit")
        waitFor("Your visit is off.")
        compose.onNodeWithText("Undo").performClick()
        waitFor("Your visit is on again.")
        compose.onNodeWithText("Your visit is off.").assertDoesNotExist()
        assertEquals(listOf("undo-this"), change(1).remove)
    }

    @Test
    fun `a typed task is made, then booked`() {
        show()
        compose.onNodeWithContentDescription("Book a task").performClick()
        waitFor("Search or type a new task")
        compose.onNode(hasSetTextAction()).performTextReplacement("Fit gutter")
        waitFor("Use “Fit gutter”")
        compose.onNodeWithText("Use “Fit gutter”").performClick()
        waitFor("Who")
        compose.onAllNodes(hasText("Sam"))[1].performScrollTo().performClick()
        inSheet("Book").performClick()
        waitFor("Booked Sam for")

        assertEquals(listOf("POST /v1/tasks", "PUT /v1/planner/bookings"), sent.map { it.first })
        assertEquals(listOf("gutter" to "sam"), change(1).save.map { it.task_id to it.assignee_id })
    }

    @Test
    fun `booking a typed task again after no answer makes the same task`() {
        createFails = true
        show()
        compose.onNodeWithContentDescription("Book a task").performClick()
        waitFor("Search or type a new task")
        compose.onNode(hasSetTextAction()).performTextReplacement("Fit gutter")
        waitFor("Use “Fit gutter”")
        compose.onNodeWithText("Use “Fit gutter”").performClick()
        waitFor("Who")
        compose.onAllNodes(hasText("Sam"))[1].performScrollTo().performClick()
        inSheet("Book").performClick()
        waitForSent(1)
        compose.waitUntil(10_000) { runCatching { inSheet("Book").assertIsEnabled() }.isSuccess }
        createFails = false
        inSheet("Book").performClick()
        waitFor("Booked Sam for")

        assertEquals(2, createKeys.size)
        assertEquals(1, createKeys.filterNotNull().toSet().size)
    }

    @Test
    fun `a booking goes through when the planner is closed right away, and is said on the screen behind`() {
        show()
        compose.onNodeWithContentDescription("Book a task").performClick()
        waitFor("Search or type a new task")
        compose.onNode(hasSetTextAction()).performTextReplacement("Fit gutter")
        waitFor("Use “Fit gutter”")
        compose.onNodeWithText("Use “Fit gutter”").performClick()
        waitFor("Who")
        compose.onAllNodes(hasText("Sam"))[1].performScrollTo().performClick()
        hold = CountDownLatch(1)
        inSheet("Book").performClick()
        waitForSent(1)
        closed = true
        compose.waitForIdle()
        hold.countDown()

        waitFor("Booked Sam for")
        assertEquals(listOf("gutter" to "sam"), change(1).save.map { it.task_id to it.assignee_id })
        compose.onNodeWithText("Undo").performClick()
        waitForSent(3)
        assertEquals(undo, change(2))
    }

    @Test
    fun `a visit booked for nobody yet is on its day, and can be given to somebody`() {
        show()
        openPaint()
        waitFor("Who")
        compose.onNodeWithText("Nobody yet").performScrollTo().performClick()
        inSheet("Book").performClick()
        waitFor("Nobody is going yet.")
        assertEquals(null, change(0).save.single().assignee_id)

        compose.onNodeWithText("Nobody yet").assertExists()
        compose.onNodeWithText("Paint the porch").performScrollTo().performClick()
        waitFor("Who")
        compose.onAllNodes(hasText("Sam"))[1].performScrollTo().performClick()
        compose.onNodeWithText("Save").performClick()
        waitForSent(2)
        assertEquals(change(0).save.single().copy(assignee_id = "sam"), change(1).save.single())
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Nobody yet")).fetchSemanticsNodes().isEmpty() }
    }

    @Test
    fun `a save that fails puts the booking back`() {
        saveFails = true
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        fromMenu("Remove this visit")
        waitForSent(1)
        assertEquals(listOf("b1"), change(0).remove)
        waitFor("Inspect sink leak")
    }

    @Test
    fun `company hours are asked for with an empty value, not a missing one`() {
        show()
        openTimeOffOfSam()
        waitFor("Weekly hours")
        compose.onNodeWithText("Weekly hours").performClick()
        waitFor("Use company hours")
        compose.onNodeWithText("Use company hours").performScrollTo().performClick()
        waitForSent(1)
        val body = json.parseToJsonElement(sent[0].second).jsonObject
        assertEquals("PUT /v1/planner/hours", sent[0].first)
        assertEquals(JsonNull, body["hours"])
    }

    @Test
    fun `days off are the first and last day pressed, say what is still booked, and can be undone`() {
        show()
        openTimeOffOfSam()
        for (day in listOf(today, days.last())) {
            compose.onAllNodes(hasContentDescription(TimestampFormat.fullDay(LocalDate.parse(day), "en"), substring = true)).onLast()
                .performScrollTo().performClick()
        }
        compose.onNode(hasText("Take ", substring = true)).performClick()
        waitFor("Time off saved. 1 visit is still booked.")
        val body = json.parseToJsonElement(sent[0].second).jsonObject
        assertEquals(listOf("sam", today, days.last()), listOf("assignee_id", "from", "to").map { body.getValue(it).jsonPrimitive.content })

        compose.onNodeWithText("Undo").performClick()
        compose.waitUntil(10_000) { undone.toList() == listOf("true") }
    }

    @Test
    fun `a crew member sets only their own days off, and nobody's hours`() {
        show(role = MemberRole.MEMBER, me = "sam")
        openTimeOffOfSam()
        inSheet("Sam").assertDoesNotExist()
        compose.onNodeWithText("Weekly hours").assertDoesNotExist()
        closeSheet()
        name("Dana").performClick()
        compose.onNodeWithText("Book a task").assertExists()
        compose.onNodeWithText("Time off").assertDoesNotExist()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a visit after the task is due says so, before and after it is booked`() {
        val late = LocalDate.parse(today).plusDays(1).toString()
        val warning = "After its due date"
        week = week.copy(
            tasks = week.tasks.map { it.copy(due = today) } + PlannerTask("fence", "Mend the fence", due = today),
        )
        show()
        compose.onNodeWithText("Book all").performScrollTo().performClick()
        waitFor(warning)
        shoot("planner-book-all-late")
        closeSheet()
        move = move.copy(to = late, visits = move.visits.map { it.copy(date = late) }, save = listOf(booked.copy(date = late)))
        compose.onNodeWithText("Move day").performScrollTo().performClick()
        waitFor(warning)
        shoot("planner-move-late")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a visit at a time a customer may still pick says whose, and can be booked`() {
        week = week.copy(
            tasks = week.tasks + picking,
            held = listOf(HeldTime("heater", "dana", today, "08:00", "10:00", "Maria Alvarez")),
        )
        show()
        openPaint()
        waitFor("Also offered to Maria Alvarez")
        shoot("planner also offered to somebody")
        inSheet("Book").assertIsEnabled()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `a booked visit says whose time it may still be`() {
        val visit = PlannerBooking("b2", "paint", "dana", today, "08:00", "10:00", warning = PlannerWarning("offered", customer = "Maria Alvarez"))
        week = week.copy(tasks = week.tasks.map { it.copy(booked = true) } + picking, bookings = week.bookings + visit)
        show(waitsFor = "Also offered to Maria Alvarez")
        shoot("planner visit also offered to somebody", compose.onRoot())
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h1100dp-xhdpi")
    fun `a day off looks like one, and a free day says nothing is booked`() {
        val off = TimeOff("off-1", today, today)
        val visit = PlannerBooking("b9", "fence", null, today, "09:00", "11:00")
        val shut = PlannerDay(off = true, start = "08:00", end = "17:00", free = "08:00")
        week = week.copy(
            people = week.people.map { if (it.id == "sam") it.copy(time_off = listOf(off), days = it.days + (today to shut)) else it } +
                PlannerPerson("ada", "Ada", days = days.associateWith { shut }),
            tasks = week.tasks + PlannerTask("fence", "Mend the fence", booked = true, repeats = true),
            bookings = week.bookings.map { it.copy(warning = PlannerWarning("off")) } + visit,
        )
        show()
        shoot("planner-day", compose.onRoot())
        compose.onNodeWithContentDescription("Time off for Sam, Day off, Needs a look").assertExists()
        compose.onNodeWithText("Nothing booked").assertExists()
        compose.onNodeWithText("Not working: Ada").performScrollTo().performClick()
        compose.onNodeWithText("Not working").assertExists()
        compose.onNodeWithText("Ada").performScrollTo().performClick()
        compose.onNodeWithText("Time off").performClick()
        waitFor("Weekly hours")
        closeSheet()
        compose.onNodeWithText("Not working").performScrollTo().performClick()
        compose.onNodeWithText("Not working: Ada").assertExists()
        compose.onNodeWithText("Nobody yet").assertExists()
        // The day off is said once, over the visit it is about.
        compose.onNodeWithText("Day off").assertExists()
        compose.onNodeWithText("Not working that day").assertDoesNotExist()
        // Nobody books somebody who is away. Their visits can be moved.
        name("Sam").performClick()
        compose.onNodeWithText("Book a task").assertDoesNotExist()
        shootAll("planner-name")
        compose.onAllNodesWithText("Move visits").assertCountEquals(2).onLast().performClick()
        waitFor("Who goes")
        compose.waitUntil(10_000) { moveAsks.any { it["person"] == "sam" } }
        closeSheet()
        compose.onNodeWithContentDescription("${TimestampFormat.fullDay(LocalDate.parse(today), "en")}, Needs a look").assertExists()

        compose.onNodeWithContentDescription("Time off for Sam, Day off, Needs a look").performClick()
        waitFor("Pick a day")
        inSheet("Sam").assertExists()
        shoot("planner-time-off")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `the visits of somebody who is off go to whoever is free, from beside their day off`() {
        val titles = mapOf("sink" to "Inspect sink leak", "gate" to "Hang the garden gate", "fence" to "Mend the fence")
        val theirs = listOf(
            PlannerBooking("b1", "sink", "sam", today, "08:00", "10:00", warning = PlannerWarning("off")),
            PlannerBooking("b2", "gate", "sam", today, "10:30", "12:00", warning = PlannerWarning("off")),
            PlannerBooking("b3", "fence", "sam", today, "13:00", "15:00", warning = PlannerWarning("off")),
        )
        val shut = PlannerDay(off = true, start = "08:00", end = "17:00", free = "08:00")
        week = week.copy(
            people = week.people.map {
                if (it.id == "sam") it.copy(time_off = listOf(TimeOff("off-1", today, today)), days = it.days + (today to shut)) else it
            } + PlannerPerson("mia", "Mia", days = days.associateWith { open }),
            tasks = titles.map { (id, title) -> PlannerTask(id, title, booked = true) } + PlannerTask("paint", "Paint the porch"),
            bookings = theirs,
        )
        // Nobody is free for the last one, so they do it themselves once they are back.
        val given = theirs.zip(listOf("dana" to today, "mia" to today, "sam" to days[7])) { visit, (who, date) ->
            visit.copy(assignee_id = who, date = date, warning = null)
        }
        move = DayMove(
            to = today,
            visits = given.map { MovedVisit(it.task_id, titles.getValue(it.task_id), it.date, it.start, it.end, listOf(it.assignee_id!!), ids = listOf(it.id)) },
            save = given,
        )
        show()
        shoot("somebody is off, planner", compose.onRoot())
        compose.onNodeWithText("Move visits").performClick()
        waitFor("Whoever is free")
        compose.waitUntil(10_000) { moveAsks.any { it["share"] == "true" && it["person"] == "sam" && it["give_to"] == null } }
        waitFor("12:00 PM, Mia")
        waitFor("1 – 3 PM, Sam")
        shoot("somebody is off, whoever is free")
        compose.waitUntil(10_000) { runCatching { inSheet("Move").assertIsEnabled() }.isSuccess }
        inSheet("Move").performClick()
        waitFor("Saved")
        assertEquals(given, change(0).save)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `a visit somebody can't go to is given to who can, at the same time`() {
        week = week.copy(
            people = week.people.map { if (it.id == "sam") it.copy(days = it.days + (today to open.copy(off = true))) else it },
            bookings = listOf(booked.copy(warning = PlannerWarning("off"))),
        )
        show()
        compose.onNodeWithText("Inspect sink leak").performScrollTo().performClick()
        waitFor("Replace with Dana")
        shoot("a visit somebody can't go to")
        inSheet("Replace with Dana").performClick()
        compose.onNode(hasText("Not working that day") and hasAnyAncestor(hasTestTag("planner-sheet"))).assertDoesNotExist()
        shoot("a visit given to who can go")
        inSheet("Save").performClick()
        waitFor("Undo")
        assertEquals(listOf(booked.copy(assignee_id = "dana")), change(0).save)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `where several go, the one who is busy is marked and is the only one replaced`() {
        val long = "Replace the 50 gallon water heater"
        val theirs = booked.copy(id = "b2", assignee_id = "dana", warning = PlannerWarning("overlap", title = long))
        week = week.copy(
            people = week.people + PlannerPerson("mia", "Mia", days = days.associateWith { open }),
            tasks = week.tasks + PlannerTask("heater", long, booked = true),
            bookings = listOf(booked, theirs, PlannerBooking("b3", "heater", "dana", today, "14:00", "16:00")),
        )
        show()
        compose.onAllNodes(hasText("Inspect sink leak"))[0].performScrollTo().performClick()
        waitFor("Replace Dana with Mia")
        compose.onNode(hasText("Dana") and hasContentDescription("Needs a look") and hasAnyAncestor(hasTestTag("planner-sheet"))).assertIsDisplayed()
        shoot("a visit one of a crew is too busy for")
        inSheet("Replace Dana with Mia").performClick()
        inSheet("Save").performClick()
        waitFor("Undo")
        assertEquals(setOf("sam", "mia"), change(0).save.map { it.assignee_id }.toSet())
    }

    @Test
    fun `it opens on the next day with work in it, and Today goes back`() {
        val next = LocalDate.parse(today).plusDays(1)
        week = week.copy(opens_on = next.toString())
        // On a Sunday that is in the week after.
        val monday = next.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        laterWeek = week.copy(days = (0L until 14).map { monday.plusDays(it).toString() }).takeIf { monday.toString() != days.first() }
        show()
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(next, "en")).assertIsSelected()
        compose.onNodeWithText("Today").performClick()
        waitFor("Inspect sink leak")
        compose.onNodeWithContentDescription(TimestampFormat.fullDay(LocalDate.parse(today), "en"), substring = true).assertIsSelected()
    }

    @Test
    fun `the day pressed is the one shown`() {
        show()
        val other = days.first { it != today }
        val label = TimestampFormat.fullDay(LocalDate.parse(other), "en")
        compose.onNodeWithContentDescription(label).assertIsNotSelected().performClick().assertIsSelected()
        compose.onNodeWithText("Inspect sink leak").assertDoesNotExist()
    }

    @Test
    fun `a day being moved starts with everybody, also when somebody is off`() {
        val shut = open.copy(off = true)
        week = week.copy(
            people = week.people.map { if (it.id == "sam") it.copy(days = it.days + (today to shut)) else it },
            bookings = listOf(booked, booked.copy(id = "b2", task_id = "paint", assignee_id = "dana")),
        )
        show()
        compose.onNodeWithText("Move day").performClick()
        waitFor("Everybody")
        compose.waitUntil(10_000) { moveAsks.isNotEmpty() }
        assertEquals(null, moveAsks.first()["person"])
    }

    @Test
    fun `a task that was due says since when`() {
        val due = LocalDate.parse(today).minusDays(3)
        week = week.copy(tasks = week.tasks.map { if (it.id == "paint") it.copy(due = due.toString()) else it })
        show()
        compose.onNodeWithContentDescription("Needs a look", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("1 task to book").performClick()
        compose.onNodeWithText("Overdue since ${TimestampFormat.weekdayDate(due, false, "en")}").assertExists()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    fun `a visit says whose it is and where, and its name opens the task`() {
        val place = listOf("Maria Alvarez", "1214 Cypress Ave")
        week = week.copy(tasks = week.tasks.map { if (it.id == "sink") it.copy(place = place) else it })
        show()
        compose.onNodeWithText("Maria Alvarez, 1214 Cypress Ave", substring = true).assertExists()
        shootAll("planner-place")
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        shootAll("planner-visit")
        inSheet("Inspect sink leak").performClick()
        assertEquals(listOf("sink"), opened)
    }

    @Test
    fun `with something to save, the name leads nowhere`() {
        show()
        compose.onNodeWithText("Inspect sink leak").performClick()
        waitFor("Save")
        inSheet("Nobody yet").performClick()
        inSheet("Inspect sink leak").assertDoesNotExist()
        inSheet("Sam").performClick()
        inSheet("Inspect sink leak").assertExists()
    }

    @Test
    fun `someone who can only read opens the task instead`() {
        show(role = MemberRole.READ_ONLY)
        compose.onNodeWithContentDescription("Book a task").assertDoesNotExist()
        // What waits to be booked is work for somebody who can book it (D335).
        compose.onNodeWithText("1 task to book").assertDoesNotExist()
        compose.onNodeWithText("Inspect sink leak").performClick()
        assertEquals(listOf("sink"), opened)
    }
}
