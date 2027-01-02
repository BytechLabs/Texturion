package com.loonext.android.features.thread

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.isOn
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.Density
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.contacts.samplePhoto
import com.loonext.android.features.payments.PaymentRequestPage
import com.loonext.android.features.tasks.TaskNoticeHost
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.tasks.askToText
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.TimeZone
import kotlinx.serialization.json.JsonPrimitive
import androidx.test.platform.app.InstrumentationRegistry
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.time.LocalWorkspaceZone
import mockwebserver3.MockResponse
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val ME = "usr_1"
private const val SAM = "usr_2"

/**
 * One conversation on a phone (D245), from what the server answers to what
 * somebody reads and presses: the texts, the line under the name, and the list
 * behind it. Which thing the line leads with is ConversationLeadTest's.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class ConversationScreenTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    // --- what the server says ------------------------------------------------------

    /** Minus one is tomorrow. */
    private fun at(daysAgo: Long, time: String): String =
        LocalDate.now().minusDays(daysAgo).atTime(LocalTime.parse(time)).atZone(ZoneId.systemDefault()).toInstant().toString()

    private fun from(hours: Double): String = Instant.now().plus(Duration.ofMinutes((hours * 60).toLong())).toString()

    private fun said(id: String, at: String, direction: String, body: String, extra: String = "") =
        """{"id":"$id","conversation_id":"c1","direction":"$direction","body":${JsonPrimitive(body)},"created_at":"$at",
            "status":${if (direction == "note") "null" else if (direction == "inbound") "\"received\"" else "\"delivered\""}$extra}"""

    private fun note(id: String, at: String, body: String, by: String = SAM, extra: String = "") =
        said(id, at, "note", body, ""","sent_by_user_id":"$by"$extra""")

    private fun ours(id: String, at: String, body: String, by: String = ME, extra: String = "") =
        said(id, at, "outbound", body, ""","sent_by_user_id":"$by"$extra""")

    private fun task(id: String, title: String, extra: String = "", who: String? = SAM) =
        """{"id":"$id","company_id":"co_1","number":1,"conversation_id":"c1","title":"$title","description":"","done":false,"created_by_user_id":"$ME","viewer_level":"text",
            "created_at":"${at(4, "09:00")}","updated_at":"${at(4, "09:00")}","assignee_ids":[${who?.let { "\"$it\"" }.orEmpty()}],
            "assignees":[${who?.let { """{"user_id":"$it","display_name":"${if (it == SAM) "Sam Rivera" else "Jordan Lee"}"}""" }.orEmpty()}]$extra}"""

    private fun owed(id: String = "p1", days: Long = 6, cents: Int = 45_000, about: String = "Water heater, second half") =
        """{"id":"$id","conversation_id":"c1","contact_id":"k1","amount_cents":$cents,"currency":"usd","description":"$about",
            "status":"requested","created_at":"${at(days, "09:00")}","allowed_actions":["mark_paid","remind","cancel"]}"""

    private fun quote(status: String = "viewed", task: String = "null", cents: Int = 185_000) =
        """{"id":"q1","conversation_id":"c1","contact_id":"k1","amount_cents":$cents,"currency":"usd","description":"Replace the water heater",
            "status":"$status","effective_status":"$status","expires_at":"${from(200.0)}","sent_at":"${at(3, "11:00")}","created_at":"${at(3, "11:00")}",
            "allowed_actions":${mapOf("viewed" to """["remind","revise","accept","withdraw","decline"]""", "draft" to """["send","edit","delete"]""", "declined" to """["revise"]""", "withdrawn" to """["revise"]""")[status] ?: "[]"},"task":$task}"""

    /** One whose text never arrived. */
    private fun lost(textId: String) = quote("draft", cents = 125_000)
        .replaceFirst("{", """{"failed_text":{"message_id":"$textId","send_again":true},""")

    private fun quoteText(id: String, at: String) = ours(id, at, "Example Plumbing sent you a quote for $1,250: https://app.loonext.com/q/[private link]")
        .replace("\"delivered\"", "\"failed\",\"error_code\":\"10009\",\"telnyx_message_id\":\"t1\",\"public_link_ids\":[\"l1\"]")

    private fun event(id: String, at: String, type: String, payload: String, by: String? = ME) =
        """{"id":"$id","conversation_id":"c1","actor_user_id":${by?.let { "\"$it\"" }},"type":"$type","payload":$payload,"created_at":"$at"}"""

    private val firstTexts = listOf(
        said("m9", at(0, "08:27"), "inbound", "Sounds good. One more thing, the upstairs bathroom faucet has really low pressure. Can Sam look at that too?"),
        note("n2", at(0, "07:57"), "Gate code changed to 7730. Dog is loose."),
        ours("m7", at(1, "10:28"), "I'll bring the haul-away trailer.", by = SAM),
        ours("m6", at(1, "10:27"), "Quick update, the new unit is reserved. See you Thursday at 9!"),
        note("n1", at(2, "10:27"), "Order the 50 gallon Rheem and an expansion tank.", extra = ""","has_task":true,"promoted_task":{"id":"t1","title":"Order the Rheem"}"""),
        said("m3", at(3, "10:38"), "inbound", "Thursday 9 to 11 works great. It's the unit in the garage."),
        ours("m2", at(3, "10:34"), "Hi Maria! We can swap it Thursday. Would 9 to 11 work?"),
        said("m1", at(3, "10:27"), "inbound", "Hi, our water heater is leaking. Can someone come this week?", ""","done_at":"${at(3, "10:40")}""""),
    )

    private val happened = listOf(
        event("e6", at(0, "07:27"), "call_completed", """{"outcome":"answered","direction":"inbound","call_session_id":"s1","forward_seconds":272}""", by = null),
        event("e5", at(2, "10:29"), "task_created", """{"task_id":"t1"}"""),
        event("e4", at(3, "10:39"), "tag_added", """{"name":"Repeat customer"}"""),
        event("e3", at(3, "10:31"), "assigned", """{"to":"$ME"}"""),
    )

    private data class Given(
        val texts: List<String>,
        val events: List<String> = emptyList(),
        val payments: List<String> = emptyList(),
        val quotes: List<String> = emptyList(),
        val tasks: List<String> = emptyList(),
        val detail: String = "",
        /** The work finished last that nobody asked the money for. */
        val done: String = "null",
        val contact: String = "",
        val name: String? = "Maria Alvarez",
        val blocked: Boolean = false,
        val status: String = "open",
        val photos: Int = 0,
        val crew: List<Pair<String, String>> = listOf(ME to "Jordan Lee", SAM to "Sam Rivera"),
    )

    private fun full(detail: String = "", texts: List<String> = firstTexts) = Given(
        texts = texts, events = happened, payments = listOf(owed()), quotes = listOf(quote()),
        tasks = listOf(
            task("t1", "Order the 50 gallon Rheem", ""","message_id":"n1","due_at":"${at(-1, "09:00")}","due_time_set":true"""),
            task("t2", "Confirm the tank is in stock").replace("\"done\":false", """"done":true,"done_at":"2020-01-15T18:00:00Z""""),
        ),
        detail = detail,
    )

    /** What the server answers from now on. */
    private fun serve(given: Given) {
        val page = { rows: List<String> -> """{"data":[${rows.joinToString(",")}],"next_cursor":null}""" }
        val route = "GET /v1/conversations/c1"
        val texts = page(given.texts)
        val person = """"name":${JsonPrimitive(given.name)},"phone_e164":"+14155560111","address":"1214 Cypress Ave, San Rafael, CA",
            "notes":"Prefers mornings. Two labs in the yard, friendly.","consent_source":"attested","consent_at":"${at(3, "10:27")}""""
        server.answer(
            route,
            """{"id":"c1","company_id":"co_1","contact_id":"k1","contact_phone_e164":"+14155560111","phone_number_id":"num1","status":"${given.status}","is_spam":false,
                "assigned_user_id":"$ME","last_message_at":"${at(0, "08:27")}","last_read_at":"${from(-1.0)}","created_at":"${at(3, "10:27")}",
                "updated_at":"${at(0, "08:27")}","viewer_level":"text","allowed_actions":["mark_new","mark_waiting","close","mark_spam","trash"],
                "destination_clock":{"timezone":"America/Los_Angeles","source":"area_code"},"tags":[{"id":"g1","name":"Repeat customer","color":"#15803D"}],
                "contact":{"id":"k1",$person${given.contact}},"messages":$texts${given.detail}}""",
        )
        server.answer("$route/messages", texts)
        server.answer("$route/messages?only=notes", page(given.texts.filter { "\"direction\":\"note\"" in it }))
        server.answer("$route/events", page(given.events))
        server.answer("$route/tasks", """{"data":[${given.tasks.joinToString(",")}]}""")
        server.answer("$route/payment-requests", """{"payment_requests":[${given.payments.joinToString(",")}],"work_done":${given.done}}""")
        server.answer("GET /v1/quotes", page(given.quotes))
        val pictures = (1..given.photos).map { n ->
            """{"id":"p$n","source":"message","kind":"image","file_name":"photo-$n.png","content_type":"image/png","size_bytes":48000,
                "created_at":"${at(n.toLong(), "10:27")}","url":"${samplePhoto(n)}"}"""
        }
        server.answer("$route/attachments", page(pictures))
        server.answer("GET /v1/payments/account", """{"connected":true,"readiness":"ready","currency":"usd","charges_enabled":true}""")
        server.answer("GET /v1/contacts/k1", """{"id":"k1","created_at":"${at(3, "10:27")}","updated_at":"${at(3, "10:27")}",$person}""")
        server.answer(
            "GET /v1/members",
            page(
                given.crew.map { (id, name) ->
                    """{"id":"mem_$id","user_id":"$id","role":"member","display_name":"$name","created_at":"${at(9, "09:00")}"}"""
                },
            ),
        )
        if (given.blocked) server.answer("GET /v1/blocked-senders", """{"data":[{"id":"b1","phone_e164":"+14155560111","created_at":"${at(1, "09:00")}"}]}""")
    }

    private fun show(given: Given, dark: Boolean = false, locale: String = "en", fontScale: Float = 1f, zone: ZoneId? = null, askFor: PaymentPrefill? = null) {
        serve(given)
        var asks by mutableStateOf(askFor)
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(
                    LocalAppLocale provides locale,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale),
                    LocalWorkspaceZone provides (zone ?: LocalWorkspaceZone.current),
                ) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        ThreadScreen(
                            graph = server.graph,
                            companyId = "co_1",
                            me = previewMe().copy(user_id = ME),
                            conversationId = "c1",
                            onBack = {},
                            onDialPhone = {},
                            onTextPhone = {},
                            onOpenTask = { opened += "task $it" },
                            onOpenCall = { opened += "call $it" },
                            onOpenContact = { opened += "contact $it" },
                            onOpenConversation = { opened += "conversation $it" },
                            askFor = asks,
                            onAsked = { asks = null },
                        )
                        TaskNoticeHost(server.graph, "co_1", onOpenTask = {}, Modifier.wrapContentHeight(Alignment.Bottom))
                    }
                }
            }
        }
    }

    private val opened = mutableListOf<String>()

    // --- hands and eyes ------------------------------------------------------------

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun shows(words: String) = compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(words: String) = waitUntil { shows(words) }

    private fun button(words: String): SemanticsNodeInteraction =
        compose.onAllNodes((hasText(words, substring = true) or hasContentDescription(words, substring = true)) and hasClickAction()).onLast()

    private fun press(words: String) {
        waitUntil {
            compose.onAllNodes((hasText(words, substring = true) or hasContentDescription(words, substring = true)) and hasClickAction())
                .fetchSemanticsNodes().isNotEmpty()
        }
        button(words).performClick()
        compose.waitForIdle()
    }

    private fun shoot(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** The name also starts what a screen reader says for each of their texts. */
    private fun pressName() = compose.onNode(hasText("Maria Alvarez") and hasClickAction()).performClick()

    // --- what somebody reads and presses -------------------------------------------

    @Test fun `with nothing open there is no line, and the name opens the same list`() {
        show(Given(firstTexts, happened))
        waitFor("Sounds good")
        assertFalse(shows("owed"))
        pressName()
        press("What happened")
        waitFor("added the tag")
        press("Back")
        press("Notes")
        press("In their details")
        waitFor("Consent")
    }

    /** Somebody new who wrote in the morning, before anybody was up. */
    private fun asked(vararg after: String): Given {
        fun question(id: String, time: String, body: String) =
            ours(id, at(0, time), body, extra = ""","automated":true,"automation":"front_desk"""")
        return Given(
            after.toList() + listOf(
                question("m3", "06:36", "What's your name?"),
                said("m2", at(0, "06:35"), "inbound", "1214 Cypress Ave, San Rafael"),
                question("m1", "06:33", "Thanks for texting us. We're out of the office right now and will reply first thing. If this is an emergency, reply URGENT and we'll call you.\n\nWhat's the address?"),
                said("m0", at(0, "06:32"), "inbound", "Hi, there is water coming through my kitchen ceiling, right under the bathroom"),
            ),
        )
    }

    @Test fun `questions the app asked by itself are not somebody on the crew's`() {
        show(asked())
        waitFor("What's your name?")
        shoot("thread-new-customer-questions")
        assertFalse("nobody on the crew wrote these", shows("Jordan Lee"))
    }

    @Test fun `your own answer after the questions says that it is yours`() {
        show(asked(ours("m4", at(0, "06:40"), "This is Jordan. Keep the water off, I can be there at 8.")))
        waitFor("Keep the water off")
        shoot("thread-new-customer-answered")
        assertTrue(shows("Jordan Lee"))
    }

    @Test fun `somebody the crew wrote down as opted out can't be called or texted, and the menu takes it back`() {
        show(Given(firstTexts, detail = ""","opted_out":true,"opt_out_source":"manual""""))
        waitFor("Note, only your crew sees it")
        assertEquals("said once", 1, compose.onAllNodes(hasText("Opted out", substring = true, ignoreCase = true)).fetchSemanticsNodes().size)
        assertTrue(compose.onAllNodes(hasContentDescription("Call Maria Alvarez")).fetchSemanticsNodes().isEmpty())
        press("More")
        press("Mark opted in again")
    }

    @Test fun `it says quietly what comes next, and opens on a press`() {
        show(Given(firstTexts, tasks = listOf(task("t1", "Swap the water heater", ""","scheduled_at":"${from(50.0)}""""))))
        waitFor("Swap the water heater")
        waitFor("Booked")
        press("Swap the water heater")
        waitFor("Notes")
        press("Swap the water heater")
        assertEquals(listOf("task t1"), opened)
    }

    @Test fun `a yes with no day leads, and is booked from the line`() {
        val today = LocalDate.now()
        val days = (0L until 14).map { today.minusDays(today.dayOfWeek.value - 1L).plusDays(it) }
        // Nobody has time left today, so it opens on the next day.
        val open = days.joinToString(",") { """"$it":{"off":false,"start":"08:00","end":"17:00","free":"${if (it == today) "17:00" else "08:00"}"}""" }
        val people = listOf(ME to "Jordan Lee", SAM to "Sam Rivera").joinToString(",") { (id, name) -> """{"id":"$id","name":"$name","days":{$open}}""" }
        val week = """{"today":"$today","days":[${days.joinToString(",") { "\"$it\"" }}],"people":[$people],"tasks":[{"id":"t1","title":"Replace the water heater",
            "assignee_ids":["$SAM"]}],"bookings":[]}"""
        server.answer("GET /v1/planner", week)
        server.answer("PUT /v1/planner/bookings", """{"week":$week,"undo":{}}""")
        show(
            Given(
                firstTexts, payments = listOf(owed()), quotes = listOf(quote("accepted", """{"id":"t1","booked":false}""")),
                tasks = listOf(task("t1", "Replace the water heater"), task("t2", "Send the invoice")),
            ),
        )
        waitFor("Said yes to $1,850")
        shoot("thread-said-yes")
        press("Said yes to")
        waitFor("Send the invoice")
        shoot("thread-work-said-yes")
        // With the money, and not again under Tasks.
        compose.onAllNodes(hasText("Replace the water heater") and hasClickAction()).assertCountEquals(1)
        press("Book the work")
        waitFor("Who")
        shoot("thread-book-the-work")
        press("Book")
        waitFor("Undo")
        assertTrue("booked from here", shows("Booked Sam Rivera"))
        assertTrue("and still with the customer", shows("Send the invoice"))
    }

    /** The times they were texted for the water heater. */
    private fun offers(picked: Int? = null, clash: Boolean = false): String {
        val times = listOf(at(-2, "13:00") to at(-2, "15:00"), at(-3, "08:00") to at(-3, "10:00"), at(-4, "08:00") to at(-4, "10:00"))
            .joinToString(",") { (from, to) -> """{"starts_at":"$from","ends_at":"$to"}""" }
        return """{"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","title":"Replace the water heater","customer":"Maria","times":[$times],
            "assignee_ids":["$SAM"],"expires_at":"${at(-2, "13:00")}","picked":$picked,"clash":$clash}]}"""
    }

    /** They said yes, and were asked which day. With an answer, that comes last. */
    private fun saidYes(answer: String? = null) = Given(
        listOfNotNull(
            answer?.let { said("m9", at(0, "08:27"), "inbound", it) },
            ours("m8", at(0, "08:05"), "Brightside Plumbing: when can we come by? Reply with the number that suits you.\n" +
                listOf(2L to 13, 3L to 8, 4L to 8).mapIndexed { index, (days, hour) ->
                    "${index + 1}: " + LocalDate.now().plusDays(days).atTime(hour, 0).format(DateTimeFormatter.ofPattern("EEE, MMM d 'at' h:mm a", Locale.US))
                }.joinToString("\n")),
            said("m7", at(0, "07:57"), "inbound", "Yes, let's go ahead. When can you put it in?"),
            note("n1", at(1, "10:27"), "Order the 50 gallon tank and an expansion tank."),
            ours("m3", at(1, "10:26"), "That one is off the shelf, so we can have it here in a day."),
            said("m2", at(1, "10:12"), "inbound", "Could it be the 50 gallon one? It's in the garage."),
            said("m1", at(1, "10:04"), "inbound", "Hi, our water heater is leaking. Can someone come this week?"),
        ),
        quotes = listOf(quote("accepted", """{"id":"t1","booked":false}""")),
        tasks = listOf(task("t1", "Replace the water heater"), task("t2", "Send the invoice")),
    )

    @Test fun `a yes with its times out waits for them, and nobody is asked to book it again`() {
        server.answer("GET /v1/visit-offers", offers())
        show(saidYes())
        waitFor("Waiting for them to pick")
        assertFalse("the times are out", shows("Said yes to"))
        shoot("thread-offer-waiting")
        press("Waiting for them to pick")
        waitFor("Send the invoice")
        assertFalse(shows("Book the work"))
        shoot("thread-work-offer-waiting")
    }

    @Test fun `the time they picked leads, and is booked from the line`() {
        server.answer("GET /v1/visit-offers", offers(picked = 2))
        server.answer("POST /v1/visit-offers/o1/book", """{"task_id":"t1","starts_at":"${at(-3, "08:00")}","clash":null}""")
        show(saidYes(answer = "2"))
        waitFor("They picked")
        shoot("thread-offer-picked")
        server.answer("GET /v1/visit-offers", """{"offers":[]}""")
        press("Book it")
        waitFor("Booked.")
        assertEquals(listOf("POST /v1/visit-offers/o1/book {}"), server.sent.filter { "visit-offers" in it })
        waitUntil { !shows("They picked") }
    }

    @Test fun `somebody who opted out can't be texted that it is booked, and it says so`() {
        server.answer("GET /v1/visit-offers", offers(picked = 2))
        server.answer(
            "POST /v1/visit-offers/o1/book",
            """{"task_id":"t1","offers":[{"id":"s1","task_id":"t1","conversation_id":"c1","body":"You're booked.","recipient":"Maria Alvarez","opted_out":true}]}""",
        )
        show(saidYes(answer = "2"))
        waitFor("They picked")
        press("Book it")
        waitFor("Maria Alvarez opted out and can’t be texted.")
    }

    @Test fun `a time that isn't free any more says so on the line and in the list`() {
        server.answer("GET /v1/visit-offers", offers(picked = 2, clash = true))
        show(saidYes(answer = "2"))
        waitFor("They picked")
        assertTrue(shows("Not free then"))
        assertFalse("it takes the place of the name", shows("Replace the water heater"))
        assertFalse(shows("Book it"))
        assertTrue(shows("Book a time"))
        shoot("thread-offer-clash")
        press("They picked")
        waitFor("Send the invoice")
        assertTrue(shows("Replace the water heater"))
        assertTrue(shows("Not free then"))
        shoot("thread-work-offer-clash")
    }

    @Test fun `a yes heard on the phone is noted from the quote, and a slip is taken back`() {
        server.answer("POST /v1/quotes/q1/accept", """{"accepted":true}""")
        server.answer("POST /v1/quotes/q1/undo-acceptance", """{"reopened":true}""")
        show(Given(firstTexts, quotes = listOf(quote()), tasks = listOf(task("t2", "Send the invoice"))))
        press("Quote for $1,850")
        waitFor("Send the invoice")
        press("Quote for $1,850")
        waitFor("They said yes")
        shoot("thread-quote-menu")
        server.answer("GET /v1/quotes", """{"data":[${quote("accepted", """{"id":"t1","booked":false}""")}],"next_cursor":null}""")
        press("They said yes")
        waitFor("Undo")
        waitFor("Said yes to $1,850")
        assertTrue("the next step is right there", shows("Book the work"))
        shoot("thread-quote-yes")
        server.answer("GET /v1/quotes", """{"data":[${quote()}],"next_cursor":null}""")
        press("Undo")
        waitFor("Quote for $1,850")
        assertTrue(server.sent.toString(), server.sent.any { it.startsWith("POST /v1/quotes/q1/undo-acceptance") })
    }

    private fun finished(cents: Int? = 185_000) =
        quote("accepted", """{"id":"t1","booked":true,"done":true}""").replaceFirst("{", """{"to_bill_cents":$cents,"decided_at":"${at(2, "12:00")}",""")

    @Test fun `finished work they said yes to asks for its money, with the amount filled in`() {
        server.answer("POST /v1/conversations/c1/payment-requests", owed())
        show(Given(firstTexts, happened, quotes = listOf(finished())))
        waitFor("Ask for payment")
        assertTrue("says what is left to bill", shows("Done, $1,850 to bill"))
        shoot("thread-to-bill")
        press("Ask for payment")
        waitFor("They will receive")
        shoot("thread-to-bill-form")
        serve(Given(firstTexts, happened, payments = listOf(owed(days = 0, cents = 185_000, about = "Replace the water heater")), quotes = listOf(finished(null))))
        press("Ask for $1,850")
        waitUntil { server.sent.any { it.startsWith("POST /v1/conversations/c1/payment-requests") } }
        val sent = server.sent.first { it.startsWith("POST /v1/conversations/c1/payment-requests") }
        assertTrue(sent, """"amount_cents":185000,"description":"Replace the water heater","quote_id":"q1"""" in sent)
        waitUntil { !shows("to bill") }
        press("$1,850 owed")
        waitFor("What happened")
        shoot("thread-asked")
    }

    @Test fun `finished work billed another way is let go from its menu, and brought back`() {
        server.answer("POST /v1/quotes/q1/settled", finished(null))
        show(Given(firstTexts, happened, quotes = listOf(finished())))
        press("Done, $1,850 to bill")
        waitFor("What happened")
        press("Done, $1,850 to bill")
        waitFor("Nothing left to bill")
        shoot("thread-to-bill-menu")
        val settled = finished(null).replaceFirst("{", """{"settled":true,""").replace(""""allowed_actions":[]""", """"allowed_actions":["undo_acceptance"]""")
        server.answer("GET /v1/quotes", """{"data":[$settled],"next_cursor":null}""")
        press("Nothing left to bill")
        waitFor("Undo")
        waitFor("$1,850, nothing left to bill")
        shoot("thread-nothing-left")
        server.answer("GET /v1/quotes", """{"data":[${finished()}],"next_cursor":null}""")
        press("Undo")
        waitFor("Done, $1,850 to bill")
        assertEquals(listOf("true", "false"), server.sent.filter { "settled" in it }.map { it.substringAfterLast(':').trimEnd('}') })
    }

    @Test fun `cash for finished work is written down from the same menu, and taken back`() {
        val paid = owed(days = 0, cents = 185_000, about = "Replace the water heater").replace("\"requested\"", "\"paid\",\"paid_at\":\"${from(-0.1)}\"")
            .replace(""""mark_paid","remind","cancel"""", """"mark_unpaid"""")
        server.answer("POST /v1/conversations/c1/payments", paid)
        show(Given(firstTexts, happened, quotes = listOf(finished())))
        press("Done, $1,850 to bill")
        waitFor("What happened")
        press("Done, $1,850 to bill")
        waitFor("Paid in cash")
        server.answer("GET /v1/quotes", """{"data":[${finished(null)}],"next_cursor":null}""")
        server.answer("GET /v1/conversations/c1/payment-requests", """{"payment_requests":[$paid]}""")
        press("Paid in cash")
        waitFor("Undo")
        waitFor("$1,850 paid")
        shoot("thread-paid")
        val sent = server.sent.first { it.startsWith("POST /v1/conversations/c1/payments") }
        assertTrue(sent, """"paid_by":"cash"""" in sent && """"quote_id":"q1"""" in sent)
        waitUntil { !shows("to bill") }

        val written = sent.substringAfter(""""id":"""").substringBefore('"')
        server.answer("POST /v1/payment-requests/$written/unpaid", paid)
        server.answer("GET /v1/quotes", """{"data":[${finished()}],"next_cursor":null}""")
        press("Undo")
        waitFor("Done, $1,850 to bill")
    }

    @Test fun `asked for from another screen, the form opens filled in, once`() {
        show(Given(firstTexts, happened, quotes = listOf(finished())), askFor = PaymentPrefill("Water heater", quoteId = "q1"))
        waitFor("They will receive")
        assertFalse("the form stands in for it", shows("to bill"))
        press("Cancel")
        waitFor("Done, $1,850 to bill")
        press("Back")
        waitFor("Ask for payment")
        assertFalse("it was closed, and stays closed", shows("They will receive"))
    }

    @Test fun `asked for from another screen after somebody else asked, it only says where it stands`() {
        show(Given(firstTexts, happened, payments = listOf(owed()), quotes = listOf(finished(null))), askFor = PaymentPrefill("Water heater", quoteId = "q1"))
        waitFor("owed")
        assertFalse(shows("They will receive"))
    }

    private val amount get() = compose.onNode(hasText("Amount in USD") and hasSetTextAction())

    private fun askedFor(): String {
        amount.performTextInput("180")
        server.answer("POST /v1/conversations/c1/payment-requests", "{}")
        press("Ask for $180")
        compose.waitUntil(30_000) {
            compose.waitForIdle()
            server.sent.any { "payment-requests" in it }
        }
        return server.sent.first { "payment-requests" in it }
    }

    @Test fun `work nobody quoted is named in the form, and its price is left to them`() {
        show(Given(firstTexts, happened, quotes = listOf(finished())), askFor = PaymentPrefill("Fix the sink", taskId = "t9"))
        waitFor("Fix the sink")
        amount.assertIsFocused()
        assertFalse("the amount of another job would be typed into it", shows("$1,850 to bill"))
        shoot("thread-ask-for-work")
        assertTrue(askedFor().endsWith("""{"amount_cents":18000,"description":"Fix the sink","task_id":"t9"}"""))
    }

    @Test fun `a new payment starts with the work finished last, and other words make it for something else`() {
        show(Given(firstTexts, happened, done = """{"task_id":"t9","title":"Replace the blower motor"}"""))
        waitFor("Sounds good")
        val requests = server.graph.storeCache.flowOf<PaymentRequestPage>(CacheKeys.paymentRequests("co_1", "c1"))
        waitUntil { requests.value != null }
        pressName()
        press("Send a quote or ask for a payment")
        press("New payment")
        waitFor("Replace the blower motor")
        amount.assertIsFocused()
        compose.onNode(hasText("What for") and hasSetTextAction()).performTextReplacement("Deposit for the furnace")
        assertTrue(askedFor().endsWith("""{"amount_cents":18000,"description":"Deposit for the furnace"}"""))
    }

    private fun disputed(stands: String, actions: String = "", state: String = "disputed") = owed("p9")
        .replaceFirst("{", """{"dispute":{$stands},"state":"$state","paid_at":"${at(60, "09:00")}",${if (state == "disputed") """"disputed_at":"${at(1, "09:00")}",""" else ""}""")
        .replace("\"requested\"", "\"paid\"").replace("""["mark_paid","remind","cancel"]""", "[$actions]")

    @Test fun `a dispute says until when to answer, and has what a bank wants to see`() {
        server.answer("GET /v1/payments/account/dashboard", """{"url":"https://stripe.example/login"}""")
        show(Given(firstTexts, happened, payments = listOf(disputed(""""answer_by":"2031-06-12T20:00:00Z"""", """"answer_dispute","export_history""""))))
        waitFor("Disputed $450")
        waitFor("Answer in Stripe by Jun\u00A012")
        shoot("thread-disputed")
        press("Open Stripe")
        waitUntil { "GET /v1/payments/account/dashboard" in server.asked }
        pressName()
        waitFor("What happened")
        shoot("thread-disputed-work")
        compose.onAllNodes(hasText("Disputed $450") and hasClickAction()).onLast().performClick()
        waitFor("Export texts and calls")
        shoot("thread-disputed-menu")
        press("Export texts and calls")
        waitFor("All of them")
    }

    @Test fun `a dispute with nothing left to do is only in the list`() {
        val closed = """"closed_at":"${at(1, "10:00")}""""
        show(
            Given(
                firstTexts, happened,
                payments = listOf(
                    disputed(""),
                    disputed(""""outcome":"lost",$closed""").replace("p9", "p8"),
                    disputed(""""outcome":"won",$closed""", state = "paid").replace("p9", "p7"),
                ),
            ),
        )
        waitFor("Sounds good")
        pressName()
        waitFor("Waiting for their bank to decide")
        waitFor("$450 lost")
        waitFor("You lost the dispute")
        waitFor("You won the dispute")
        assertFalse(shows("Open Stripe"))
        assertFalse("nothing leads with it", shows("Answer in Stripe"))
        shoot("thread-disputes-decided")
    }

    private val heaters = listOf("Repair the one you have" to 48_000, "New 50 gallon tank" to 185_000, "Tankless heater" to 395_000)

    private fun severalPrices(status: String = "viewed", task: String = "null", cents: Int = 48_000, chosen: Int? = null) =
        quote(status, task, cents).replaceFirst(
            "{",
            """{"options":[${heaters.joinToString(",") { (name, price) -> """{"name":"$name","amount_cents":$price}""" }}],"chosen_option":$chosen,""",
        )

    @Test fun `a yes on the phone to one of several prices says which`() {
        server.answer("POST /v1/quotes/q1/accept", """{"accepted":true}""")
        val given = full()
        show(Given(given.texts, given.events, given.payments, listOf(severalPrices()), given.tasks))
        press("owed for")
        waitFor("Quote for $480 to $3,950")
        shoot("thread-work-several-prices")
        press("Quote for $480 to $3,950")
        waitFor("Tankless heater")
        shoot("thread-several-prices-menu")
        press("They said yes")
        waitFor("Which price did they say yes to?")
        val yes = compose.onNode(hasText("They said yes") and hasClickAction())
        yes.assertIsNotEnabled()
        shoot("thread-which-price")
        press("New 50 gallon tank")
        shoot("thread-which-price-chosen")
        server.answer("GET /v1/quotes", """{"data":[${severalPrices("accepted", """{"id":"t1","booked":false}""", 185_000, chosen = 1).replace("Replace the water heater", "Replace the water heater: New 50 gallon tank")}],"next_cursor":null}""")
        yes.performClick()
        waitFor("Said yes to $1,850")
        waitFor("Undo")
        shoot("thread-several-prices-yes")
        assertTrue(server.sent.toString(), "POST /v1/quotes/q1/accept {\"option\":1}" in server.sent)
    }

    @Test fun `several prices are said once, on the line`() {
        show(Given(firstTexts, happened, quotes = listOf(severalPrices("draft"))))
        waitFor("Quote for $480 to $3,950, not")
        waitFor("Send quote")
        shoot("thread-several-prices")
    }

    @Test fun `several prices are changed together, and back to one`() {
        server.answer("PATCH /v1/quotes/q1", severalPrices("draft"))
        val given = full()
        show(Given(given.texts, given.events, given.payments, listOf(severalPrices("draft")), given.tasks))
        press("owed for")
        press("Quote for $480 to $3,950")
        press("Change")
        waitFor("Send for $480 to $3,950")
        compose.onNode(hasText("The work") and hasSetTextAction()).assertIsFocused()
        assertEquals("the way out stands where the plus was", 0, compose.onAllNodes(hasContentDescription("Send a quote or ask for a payment")).fetchSemanticsNodes().size)
        shoot("thread-three-prices")
        press("Remove price 3")
        press("Remove price 2")
        waitFor("Send for $480")
        shoot("thread-back-to-one-price")
        press("Save draft")
        waitUntil { server.sent.any { it.startsWith("PATCH /v1/quotes/q1 {") && "\"amount_cents\":48000,\"options\":null" in it } }
    }

    @Test @Config(qualifiers = "w320dp-h700dp-xhdpi", fontScale = 1.6f)
    fun `picture of three prices in French, small and large`() {
        val given = full()
        show(Given(given.texts, given.events, given.payments, listOf(severalPrices("draft")), given.tasks), locale = "fr-CA", fontScale = 1.6f)
        press("depuis")
        press("Soumission de")
        waitFor("Tankless heater")
        shoot("thread-several-prices-menu-fr")
        compose.onNodeWithText("Supprimer la soumission").performScrollTo().assertIsDisplayed()
        press("Modifier")
        waitFor("Envoyer pour")
        shoot("thread-three-prices-fr")
        compose.onNodeWithContentDescription("Annuler").assertIsDisplayed()
        compose.onNodeWithText("Enregistrer le brouillon").performScrollTo().assertIsDisplayed()
        compose.onNodeWithContentDescription("Annuler").performScrollTo().performClick()
        waitUntil { !shows("Envoyer pour") }
        waitFor("Soumission de")
    }

    @Test @Config(qualifiers = "w320dp-h700dp-xhdpi")
    fun `the way out of a form is in sight when it opens from the foot of a long list`() {
        val given = full()
        val paid = (1..3).map { owed("p$it", days = 9L - it, about = "Visit $it") }
        show(Given(given.texts, given.events, paid, listOf(severalPrices("draft")), given.tasks), fontScale = 1.4f)
        press("owed")
        press("1 more")
        compose.onNodeWithText("Quote for $480", substring = true).performScrollTo()
        press("Quote for $480")
        press("Change")
        waitFor("Send for")
        compose.onNodeWithContentDescription("Cancel").assertIsDisplayed()
        compose.onNode(hasText("The work") and hasSetTextAction()).assertIsFocused().assertIsDisplayed()
        shoot("thread-three-prices-from-the-foot")
    }

    @Test fun `picture of three prices in the dark`() {
        val given = full()
        show(Given(given.texts, given.events, given.payments, listOf(severalPrices("draft")), given.tasks), dark = true)
        press("owed for")
        press("Quote for $480 to $3,950")
        press("Change")
        waitFor("Send for $480 to $3,950")
        shoot("thread-three-prices-dark")
    }

    @Test fun `picture of a no to every price`() {
        val no = severalPrices("declined").dropLast(1) + ""","decided_at":"${at(1, "09:00")}"}"""
        val given = full()
        show(Given(given.texts, given.events, given.payments, listOf(no), given.tasks))
        press("owed for")
        waitFor("Said no to every price")
        shoot("thread-several-prices-no")
        press("Said no to every price")
        waitFor("Quote again")
        shoot("thread-several-prices-no-menu")
    }

    @Test fun `a quote that reminds them by itself waits quietly, says when, and is stopped from its menu`() {
        val row = quote().replaceFirst("{", """{"auto_remind":true,"next_reminder_at":"${from(48.0)}",""")
        server.answer("POST /v1/quotes/q1/reminders", quote())
        show(Given(firstTexts, happened, quotes = listOf(row)))
        waitFor("Quote for $1,850")
        assertFalse("nobody has to chase it", shows("no answer yet"))
        shoot("thread-quote-reminds")
        press("Quote for $1,850")
        waitFor("What happened")
        press("Quote for $1,850")
        waitFor("Stop reminders")
        shoot("thread-quote-reminds-menu")
        server.answer("GET /v1/quotes", """{"data":[${quote()}],"next_cursor":null}""")
        press("Stop reminders")
        waitFor("Reminders stopped")
        waitFor("no answer yet")
        shoot("thread-quote-reminds-stopped")
        assertTrue(server.sent.toString(), server.sent.any { it.startsWith("POST /v1/quotes/q1/reminders") && "false" in it })
    }

    @Test fun `a quote written here starts as the last one did`() {
        server.answer("GET /v1/quotes/last-choice", """{"auto_remind":true}""")
        show(Given(firstTexts, tasks = listOf(task("t2", "Send the invoice"))))
        waitFor("Sounds good")
        pressName()
        press("Send a quote or ask for a payment")
        press("New quote")
        compose.onNode(hasText("Amount") and hasSetTextAction()).performTextInput("1850")
        compose.onNode(hasText("The work") and hasSetTextAction()).performTextInput("Replace the water heater")
        waitUntil { compose.onAllNodes(hasText("Remind them after 3 and 7 days") and isOn()).fetchSemanticsNodes().isNotEmpty() }
        shoot("thread-new-quote")
        server.answer("POST /v1/quotes", quote("draft"))
        press("Remind them after 3 and 7 days")
        press("Save draft")
        waitUntil { server.sent.any { it.startsWith("POST /v1/quotes {") && "\"auto_remind\":false" in it } }
    }

    @Test fun `picture of a task that is late`() {
        show(Given(firstTexts, happened, tasks = listOf(task("t1", "Send the tile options", ""","due_at":"${at(2, "16:00")}","due_time_set":true""", who = ME))))
        waitFor("Send the tile options")
        shoot("thread-late-task")
    }

    @Test fun `on the day of a visit the button is On my way, and says what it sends`() {
        val soon = LocalDate.now().atTime(23, 58).atZone(ZoneId.systemDefault()).toInstant()
        show(Given(firstTexts, tasks = listOf(task("t1", "Swap the water heater", ""","scheduled_at":"$soon"""", who = ME))))
        waitFor("Today 11:58")
        press("On my way")
        press("20")
        waitUntil { server.sent.any { it.startsWith("POST /v1/messages/send") } }
        assertTrue(server.sent.toString(), server.sent.any { "about 20 minutes" in it })
    }

    @Test fun `what the line leads with keeps its button in the list behind it`() {
        val soon = LocalDate.now().atTime(23, 58).atZone(ZoneId.systemDefault()).toInstant()
        val visit = task("t1", "Swap the water heater", ""","scheduled_at":"$soon"""", who = ME)
        show(Given(firstTexts, payments = listOf(owed()), tasks = listOf(visit, task("t2", "Order the filters"))))
        waitFor("Today 11:58")
        press("Today 11:58")
        waitFor("Order the filters")
        shoot("thread-work-today")
        assertFalse("what they owe can wait, so its button stays in the menu", shows("Mark paid"))
        press("On my way")
        press("20")
        waitUntil { server.sent.any { it.startsWith("POST /v1/messages/send") } }
    }

    @Test fun `one amount owed is marked paid from the list too`() {
        show(Given(firstTexts, payments = listOf(owed()), tasks = listOf(task("t1", "Order the filters"))))
        press("owed for")
        waitFor("Order the filters")
        shoot("thread-work-owed")
        press("Mark paid")
        press("Cash")
        waitUntil { server.sent.any { it.startsWith("POST /v1/payment-requests/p1/paid") } }
    }

    @Test fun `a late task is ticked by its circle, so the list has no button that does the same`() {
        show(Given(firstTexts, tasks = listOf(task("t1", "Send the tile options", ""","due_at":"${at(2, "16:00")}","due_time_set":true""", who = ME))))
        press("Was due")
        waitFor("Notes")
        assertFalse(shows("Mark done"))
        press("Send the tile options")
        assertEquals(listOf("task t1"), opened)
    }

    @Test fun `the crew sees who is on the way, and isn't offered to say it again`() {
        val soon = LocalDate.now().atTime(23, 58).atZone(ZoneId.systemDefault()).toInstant()
        val coming = ours("m10", from(0.0), "On my way - about 20 minutes.", by = SAM)
        show(Given(listOf(coming) + firstTexts.drop(2), tasks = listOf(task("t1", "Swap the water heater", ""","scheduled_at":"$soon"""", who = ME))))
        waitFor("Sam Rivera arrives about")
        // Nobody is there yet, so there is nothing to mark done either.
        assertFalse(shows("Mark done"))
        compose.onNode(hasText("On my way") and hasClickAction()).assertDoesNotExist()
        press("arrives about")
        waitFor("Sam Rivera arrives about")
        assertTrue("the list says the same", shows("Swap the water heater"))
    }

    @Test fun `everything they owe is said once, and each is marked paid where it is listed`() {
        show(Given(firstTexts, payments = listOf(owed(), owed("p2", days = 1, cents = 120_000, about = "Repipe"))))
        waitFor("$1,650 owed")
        assertTrue(shows("Water heater, second half, and 1 more"))
        assertFalse(shows("Mark paid"))
        press("$1,650 owed")
        waitFor("Repipe")
        assertFalse("no one button stands for two amounts", shows("Mark paid"))
        press("Water heater, second half")
        press("Paid in cash")
        waitUntil { server.sent.any { it.startsWith("POST /v1/payment-requests/p1/paid") } }
    }

    @Test fun `finished tasks and notes wait behind the open ones`() {
        show(full())
        press("owed for")
        waitFor("Order the 50 gallon Rheem")
        assertFalse(shows("Confirm the tank is in stock"))
        press("Show 1 done")
        waitFor("Confirm the tank is in stock")
        assertTrue(shows("Done Jan 15, 2020"))
        assertFalse("a note that became a task is that task", shows("Rheem and an expansion tank"))
    }

    @Test fun `a note in the list goes back to its place among the texts`() {
        show(full())
        press("owed for")
        press("Notes")
        press("Gate code changed to 7730")
        waitUntil { !shows("What happened") }
        waitFor("Note from Sam Rivera")
    }

    @Test fun `the texts show once somebody says something, and their menu says the rest`() {
        show(full())
        waitFor("Sounds good")
        // Somebody else's text says whose it is, once the crew has loaded.
        waitFor("Sam Rivera")
        press("I'll bring the haul-away trailer")
        waitFor("Mark done")
        assertTrue(shows("Sam Rivera, Yesterday"))
        assertTrue(shows("Delivered"))
    }

    // --- pictures ------------------------------------------------------------------

    @Test fun `picture of the conversation`() {
        show(full())
        waitFor("owed for")
        shoot("thread-light")
        press("owed for")
        waitFor("Show 1 done")
        shoot("thread-work-light")
        press("What happened")
        shoot("thread-history-light")
    }

    @Test fun `picture of a text that goes out later, and one that is stuck`() {
        fun waiting(id: String, body: String, extra: String) =
            """{"id":"$id","conversation_id":"c1","body":"$body","send_at":"${at(-1, "08:00")}","clock_timezone":"${ZoneId.systemDefault().id}",
                "allowed_actions":["edit","cancel"],$extra}"""
        server.answer(
            "GET /v1/scheduled-messages",
            """{"scheduled_messages":[
                ${waiting("w1", "Morning Maria. Sam is on the way with the new heater.", """"status":"pending"""")},
                ${waiting("w2", "Still good for Thursday?", """"status":"held","held_reason_key":"domain.scheduledHoldCustomerReplied"""")}]}""",
        )
        show(full())
        waitFor("They wrote back first")
        shoot("thread-later")
    }

    @Test fun `a text nobody has sent is sent from the conversation, and no longer asked about`() {
        val unsent = """{"id":"w1","conversation_id":"c1","body":"Hi Maria, your appointment is now Thu 9 AM to 11 AM.","send_at":"${at(-1, "08:00")}",
            "clock_timezone":"${ZoneId.systemDefault().id}","allowed_actions":["edit","cancel"],
            "status":"held","held_reason_key":"domain.scheduledHoldNeedsYes","needs_yes":true}"""
        server.answer("GET /v1/scheduled-messages", """{"scheduled_messages":[$unsent]}""")
        server.answer("POST /v1/scheduled-messages/send", """{"sent":[{"id":"w1","sends_at":null}]}""")
        show(full())
        waitFor("Nobody has sent this yet.")
        shoot("thread-unsent")
        compose.runOnIdle { server.graph.askToText("co_1", "en", listOf("t1"), listOf(TextOffer("w1", "t1", "c1", "Your appointment is now Thu.", "Maria"))) }
        waitFor("Text Maria about it?")
        server.answer("GET /v1/scheduled-messages", """{"scheduled_messages":[]}""")
        // The question lies over it, and a finger would press that.
        compose.onAllNodes(hasText("Send") and hasClickAction()).onFirst().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { !shows("Nobody has sent this yet.") && !shows("Text Maria about it?") }
        assertEquals(1, server.sent.count { it.startsWith("POST /v1/scheduled-messages/send") })
    }

    @Test fun `Don't send beside an unsent text takes it away with Undo beside it, and a failed Send says so`() {
        val unsent = """{"id":"w1","conversation_id":"c1","body":"Your appointment is now Thu 9 AM.","send_at":"${at(-1, "08:00")}",
            "clock_timezone":"${ZoneId.systemDefault().id}","allowed_actions":["edit","cancel"],"status":"held","held_reason_key":"domain.scheduledHoldNeedsYes","needs_yes":true}"""
        server.answer("GET /v1/scheduled-messages", """{"scheduled_messages":[$unsent]}""")
        server.answers["POST /v1/scheduled-messages/send"] = MockResponse(code = 500, body = "{}")
        server.answer("DELETE /v1/scheduled-messages/w1", """{"canceled_at":"${at(0, "08:30")}"}""")
        show(full())
        waitFor("Nobody has sent this yet.")
        compose.onAllNodes(hasText("Send") and hasClickAction()).onFirst().performClick()
        waitFor("That text wasn’t sent. Try again.")
        // Once the waiting texts have been read again.
        waitUntil { compose.onAllNodes(hasText("Don't send") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        server.answer("GET /v1/scheduled-messages", """{"scheduled_messages":[]}""")
        press("Don't send")
        waitUntil { !shows("Nobody has sent this yet.") && shows("Undo") }
        shoot("thread-after-dont-send")
    }

    @Test fun `picture of a customer who owes twice`() {
        val given = full()
        show(Given(given.texts, given.events, listOf(owed(), owed("p2", days = 1, cents = 18_500, about = "Drain clearing")), given.quotes, given.tasks))
        waitFor("$635 owed")
        shoot("thread-owes-twice")
        press("$635 owed")
        waitFor("Drain clearing")
        shoot("thread-work-owes-twice")
    }

    @Test fun `a quote whose text never arrived leads in red, before money that came in`() {
        val paid = owed(cents = 30_000, about = "Deposit").replace("\"requested\"", "\"paid\",\"paid_at\":\"${at(0, "08:30")}\"")
            .replace(""""mark_paid","remind","cancel"""", "")
        show(Given(sinceThen + firstTexts + quoteText("m0", at(4, "09:00")), payments = listOf(paid), quotes = listOf(lost("m0"))))
        waitFor("Quote for $1,250, not\u00A0delivered")
        shoot("thread-not-delivered")
        press("Quote for $1,250")
        waitFor("What happened")
        shoot("thread-work-not-delivered")
        press("Quote for $1,250")
        waitFor("Delete quote")
        shoot("thread-work-not-delivered-pressed")
        press("Change")
        waitFor("Send for $1,250")
        shoot("thread-work-not-delivered-changed")
        compose.onNode(hasText("Send again")).assertDoesNotExist()
        compose.onNode(hasText("not\u00A0delivered", substring = true)).assertDoesNotExist()
    }

    @Test fun `what they said no to, and what the crew took back, say so for a week`() {
        val decided = ""","decided_at":"${at(1, "09:00")}"}"""
        show(
            Given(
                firstTexts,
                quotes = listOf(quote("declined"), quote("withdrawn", cents = 140_000).replace("\"q1\"", "\"q2\"")).map { it.dropLast(1) + decided },
                payments = listOf(
                    owed().replace("\"requested\"", "\"cancelled\"").replace(""""mark_paid","remind","cancel"""", ""),
                ),
            ),
        )
        waitFor("Sounds good")
        pressName()
        waitFor("Said no to $1,850")
        waitFor("Quote for $1,400, withdrawn")
        waitFor("No longer owed, $450")
        shoot("thread-work-decided")
    }

    @Test fun `a quote that ran out can still be written again, or noted as a yes`() {
        val ranOut = Regex("\"expires_at\":\"[^\"]*\"").replace(quote("viewed"), "\"expires_at\":\"${at(1, "09:00")}\"")
            .let { Regex("\"allowed_actions\":\\[[^]]*]").replace(it, "\"allowed_actions\":[\"revise\",\"accept\"]") }
        show(Given(firstTexts, quotes = listOf(ranOut)))
        waitFor("Sounds good")
        pressName()
        waitFor("Quote for $1,850, expired")
        shoot("thread-work-expired")
        press("Quote for $1,850, expired")
        waitFor("They said yes")
        shoot("thread-work-expired-pressed")
    }

    @Test fun `their photos and files open from the same list`() {
        show(Given(firstTexts, happened, photos = 5))
        waitFor("Sounds good")
        pressName()
        waitFor("Photos and files")
        shoot("thread-work-with-files")
        press("Photos and files")
        waitFor("Files")
        // The photos are read off the main thread.
        repeat(10) {
            Thread.sleep(50)
            compose.waitForIdle()
        }
        shoot("thread-files")
    }

    @Test fun `while a payment is written down its form has the only button`() {
        show(Given(sinceThen + firstTexts + quoteText("m0", at(4, "09:00")), quotes = listOf(lost("m0"))))
        press("Quote for $1,250")
        waitFor("Send again")
        press("Send a quote or ask for a payment")
        press("New payment")
        waitFor("Already paid")
        compose.onNode(hasText("Amount in USD") and hasSetTextAction()).assertIsFocused().performTextInput("200")
        waitFor("Ask for $200")
        shoot("thread-new-payment")
        compose.onNode(hasText("Send again")).assertDoesNotExist()
        assertFalse(shows("Quote for $1,250"))
        press("Cancel")
        waitFor("Quote for $1,250")
    }

    @Test fun `a receipt for what they paid goes in the box to read first`() {
        val receipt = "Receipt from Harbour Plumbing: ${'$'}450 paid in cash on December 27, 2026 (Water heater, second half). Thank you!"
        val paid = owed().replace("\"requested\"", "\"paid\",\"paid_by\":\"cash\",\"receipt_text\":\"$receipt\",\"paid_at\":\"${at(0, "08:30")}\"")
            .replace(""""mark_paid","remind","cancel"""", """"mark_unpaid"""")
        show(Given(firstTexts, payments = listOf(paid)))
        waitFor("Sounds good")
        pressName()
        press("$450 paid")
        waitFor("Text a receipt")
        shoot("thread-work-paid-pressed")
        press("Text a receipt")
        waitFor("Receipt from Harbour Plumbing")
        shoot("thread-receipt")
        assertFalse("nothing goes out by itself", server.sent.any { it.startsWith("POST /v1/messages/send") })
    }

    @Test fun `somebody who paid eight times shows three amounts, and the rest behind one press`() {
        val paid = (1..8).map { n ->
            owed("p$n", cents = 10_000 + n * 2_500, about = "Visit $n").replace("\"requested\"", "\"paid\",\"paid_at\":\"${at(1, "0$n:30")}\"")
                .replace(""""mark_paid","remind","cancel"""", "")
        }
        show(Given(firstTexts, payments = paid))
        waitFor("Sounds good")
        pressName()
        waitFor("5 more")
        shoot("thread-work-paid-often")
    }

    @Test fun `a reminder that never arrived leads in red, and the list starts with the same one`() {
        val never = """"failed_text":{"message_id":"m0","send_again":true,"reminder":true},"""
        val reminded = quote().replaceFirst("{", "{$never")
        val owes = owed().replaceFirst("{", "{${never.replace("m0", "m00")}")
        show(Given(sinceThen + firstTexts + quoteText("m0", at(4, "09:00")), payments = listOf(owes), quotes = listOf(reminded)))
        waitFor("$450 owed, reminder not\u00A0delivered")
        shoot("thread-reminder-lost")
        press("$450 owed, reminder")
        waitFor("What happened")
        val (first, second) = listOf("$450 owed, reminder", "Quote for $1,850, reminder").map {
            compose.onNode(hasText(it, substring = true) and hasClickAction()).fetchSemanticsNode().positionInRoot.y
        }
        assertTrue(first < second)
        shoot("thread-work-reminder-lost")
        press("Quote for $1,850, reminder")
        waitFor("They said yes")
        compose.onNode(hasText("Send a reminder")).assertDoesNotExist()
        shoot("thread-work-reminder-lost-pressed")
    }

    @Test fun `and it goes again from the line`() {
        show(Given(sinceThen + firstTexts + quoteText("m0", at(4, "09:00")), quotes = listOf(lost("m0"))))
        waitFor("Quote for $1,250, not\u00A0delivered")
        press("Send again")
        waitUntil { server.sent.any { it.startsWith("POST /v1/messages/m0/retry") } }
    }

    @Test fun `while the text that never arrived can be seen, only the text offers to send it again`() {
        show(Given(listOf(quoteText("m10", at(0, "08:31"))) + firstTexts, quotes = listOf(lost("m10"))))
        waitFor("Quote for $1,250, not\u00A0delivered")
        shoot("thread-not-delivered-in-sight")
        compose.onAllNodes(hasText("Send again") and hasClickAction()).assertCountEquals(1)
        press("Send again")
        // Its link can't be typed again, so the server writes it, and the box stays empty.
        waitUntil { server.sent.any { it.startsWith("POST /v1/messages/m10/retry") } }
        press("Quote for $1,250")
        waitFor("What happened")
        press("Quote for $1,250")
        waitFor("Send again")
    }

    private val sinceThen by lazy {
        listOf(
            said("m15", at(0, "08:37"), "inbound", "Perfect, thank you both."),
            ours("m14", at(0, "08:36"), "We'll text you when we leave the shop."),
            ours("m13", at(0, "08:35"), "Yes, Thursday at 9. The haul-away is included.", by = SAM),
            said("m12", at(0, "08:33"), "inbound", "Is it still Thursday? I can leave the side gate open for you and put the dog inside."),
            said("m11", at(0, "08:32"), "inbound", "The kitchen faucet drips too, by the way. Could you look at that as well while you're here?"),
            ours("m10", at(0, "08:31"), "Yes, I'll look at the faucet while I'm there.", by = SAM),
        )
    }

    @Test fun `picture of a teammate's note that came in while they were away`() {
        show(Given(sinceThen + firstTexts, detail = ""","last_read_at":"${at(1, "11:00")}""""))
        waitFor("Sam Rivera:")
        shoot("thread-new-note")
        compose.onNode(hasText("Sam Rivera: Gate code", substring = true) and hasClickAction()).performClick()
        waitFor("What happened")
        shoot("thread-work-new-note")
    }

    @Test fun `an urgent task says so in the list`() {
        show(
            Given(
                firstTexts, payments = listOf(owed()),
                tasks = listOf(
                    task("t1", "Replace the back steps", ""","priority":"urgent"""", who = null),
                    task("t2", "Swap the faucet", ""","priority":"high","due_on":"${LocalDate.now().plusDays(3)}""""),
                    task("t3", "Paint the railing", ""","priority":"urgent","blocked_by":"Replace the back steps"""", who = null),
                ),
            ),
        )
        press("owed for")
        waitFor("Urgent")
        compose.onNode(hasText("Blocked by Replace the back steps", substring = true)).assertExists()
        shoot("thread-work-urgent-task")
    }

    @Test fun `picture of a closed conversation with nothing open`() {
        show(Given(firstTexts, happened, detail = ""","closed_at":"${at(0, "08:40")}"""", status = "closed"))
        waitFor("Closed")
        shoot("thread-closed")
    }

    @Test fun `picture of one put off until later, waiting on them`() {
        show(Given(firstTexts, happened, detail = ""","snoozed_until":"${from(50.0)}","snooze_kind":"snooze"""", status = "waiting"))
        waitFor("Waiting on them")
        shoot("thread-waiting")
    }

    @Test fun `picture of one somebody follows, muted`() {
        show(Given(firstTexts, happened, detail = ""","followed":true,"muted":true"""))
        waitFor("Muted")
        shoot("thread-muted")
    }

    @Test fun `picture of one marked as spam`() {
        show(Given(firstTexts, happened, detail = ""","is_spam":true"""))
        waitFor("Spam")
        shoot("thread-spam")
    }

    @Test fun `picture of one with a reminder set`() {
        show(full(""","snoozed_until":"${from(50.0)}","snooze_kind":"follow_up""""))
        waitFor("Reminder")
        shoot("thread-reminder")
    }

    @Test fun `picture of the conversation in the dark`() {
        show(full(), dark = true)
        waitFor("owed for")
        shoot("thread-dark")
        press("owed for")
        waitFor("Show 1 done")
        shoot("thread-work-dark")
    }

    @Test @Config(qualifiers = "w320dp-h700dp-xhdpi")
    fun `picture of the conversation in French, small and large`() {
        show(full(), locale = "fr-CA", fontScale = 1.4f)
        waitFor("depuis")
        shoot("thread-fr")
        press("depuis")
        waitFor("Notes")
        shoot("thread-work-fr")
    }

    private fun toOthers(vararg more: String): List<String> {
        val people = (listOf("""{"phone_e164":"+14155550122","contact_id":"k2","name":"Dana Sample"}""", """{"phone_e164":"+14155550177","contact_id":null,"name":null}""") + more)
            .joinToString(",", prefix = ""","also_to":[""", postfix = "]")
        return listOf(
            said("m5", at(0, "08:34"), "inbound", "Thank you all", people),
            ours("o4", at(0, "08:33"), "Thursday at 9 it is!"),
            said("m4", at(0, "08:32"), "inbound", "Or Friday after lunch?", people),
            said("m3", at(0, "08:31"), "inbound", "Does Thursday at 9 work for everybody?", people),
        ) + firstTexts.takeLast(2)
    }

    @Test fun `picture of texts that went to others too`() {
        show(Given(toOthers()))
        waitFor("Also sent to Dana Sample and (415)\u00A0555-0177. Only Maria Alvarez gets your reply.")
        shoot("thread-others")
        press("Or Friday")
        waitFor("Mark done")
        assertTrue("an older one says it in its menu", shows("also sent to Dana Sample"))
        shoot("thread-others-pressed")
    }

    @Test fun `picture of a text that went to seven others`() {
        show(Given(toOthers(*Array(5) { """{"phone_e164":"+1415555018$it","contact_id":null,"name":null}""" })))
        waitFor("Also sent to Dana Sample")
        shoot("thread-others-seven")
        compose.onNodeWithText("and 6 others", substring = true).performFirstLinkClick { (it.item as LinkAnnotation.Clickable).tag == "6 others" }
        shoot("thread-others-seven-open")
    }

    @Test @Config(qualifiers = "w320dp-h700dp-xhdpi")
    fun `picture of texts that went to others too, in French and dark`() {
        show(Given(toOthers()), dark = true, locale = "fr-CA", fontScale = 1.4f)
        waitFor("Aussi envoyé à Dana Sample et (415)\u00A0555-0177")
        shoot("thread-others-fr")
    }

    @Test fun `picture of the ways to have been paid`() {
        show(full())
        waitFor("owed for")
        press("Mark paid")
        shoot("thread-mark-paid")
    }

    @Test fun `picture of a text that is done`() {
        show(Given(firstTexts.takeLast(3)))
        waitFor("our water heater is leaking")
        shoot("thread-text-done")
    }

    @Test fun `picture of a text pressed`() {
        show(full())
        waitFor("owed for")
        press("Sounds good")
        waitFor("Mark done")
        shoot("thread-text-pressed")
        press("Make a task")
        waitFor("Create task")
        shoot("thread-make-a-task")
    }

    @Test fun `picture of a task made from a new customer's text`() {
        val words = "Hi, our furnace stopped blowing warm air. Can you come look this week? We're at 22 Elm St. Rita Moreau"
        show(Given(texts = listOf(said("m1", at(0, "08:27"), "inbound", words)), name = null))
        press("Hi, our furnace")
        press("Make a task")
        waitFor("Create task")
        shoot("thread-task-from-text")
    }

    @Test fun `picture of the menu`() {
        show(full())
        waitFor("owed for")
        press("More")
        shoot("thread-menu")
        press("Remind me later")
        shoot("thread-menu-later")
        press("Remind me later")
        press("Stop, block or delete")
        shoot("thread-menu-away")
    }

    @Test fun `picture of the menu of somebody urgent and blocked`() {
        show(Given(firstTexts, happened, detail = ""","emergency_at":"${at(0, "08:00")}"""", blocked = true))
        waitFor("Blocked")
        press("More")
        shoot("thread-menu-urgent")
    }

    @Test fun `later picks its times by whose turn it is, and can wait for their answer`() {
        show(Given(listOf(ours("m10", at(0, "09:00"), "Shall we book Tuesday?")) + firstTexts))
        press("More")
        press("Remind me later")
        waitFor("In 2 weeks")
        assertFalse(shows("This evening"))
        press("When they write back")
        waitUntil { server.sent.any { it.startsWith("PATCH /v1/conversations/c1") && "waiting" in it } }
    }

    /** A row that comes later moves the ones under it, and a press lands on another. */
    @Test fun `the menu can assign before the crew has loaded`() {
        show(Given(firstTexts, crew = emptyList()))
        press("More")
        waitFor("Remind me later")
        assertTrue(shows("Assign to"))
    }

    @Test fun `later brings theirs back within days`() {
        show(Given(firstTexts))
        press("More")
        press("Remind me later")
        waitFor("Tomorrow morning")
        press("Tomorrow morning")
        waitUntil { server.sent.any { "/snooze" in it && "\"kind\":\"snooze\"" in it } }
    }

    @Test fun `a name is typed right after Add a name, and saved`() {
        // As on a phone, where no box is chosen until somebody presses it.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
        show(full().copy(name = null))
        server.answer("PATCH /v1/contacts/k1", """{"id":"k1","name":"Rita Moreau","phone_e164":"+14155560111","created_at":"${at(3, "10:27")}","updated_at":"${at(0, "08:27")}"}""")
        press("Add a name")
        val field = hasContentDescription("Name") and isFocused()
        waitUntil { compose.onAllNodes(field).fetchSemanticsNodes().isNotEmpty() }
        serve(full().copy(name = "Rita Moreau"))
        compose.onNode(field).performTextInput("Rita Moreau")
        waitFor("Saved")
        assertTrue(server.sent.any { "/contacts/k1" in it && "Rita Moreau" in it })
        // Over the conversation it says so as well.
        waitUntil { !shows("Add a name") }
        shoot("thread-add-a-name")
    }

    @Test fun `picture of the customer's details`() {
        // A finger on the glass, so opening the page doesn't start typing in its first box.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
        show(full())
        waitFor("owed for")
        pressName()
        press("(415) 556")
        waitFor("Consent")
        shoot("thread-details")
    }

    @Test fun `picture of writing a note`() {
        show(full())
        waitFor("owed for")
        press("Add to message")
        shoot("thread-plus")
        press("Note for the crew")
        waitFor("Note, only your crew sees it")
        shoot("thread-note")
    }

    @Test fun `for somebody who works alone a note is their own, and there is nobody to assign to`() {
        val theirs = firstTexts.map { it.replace(SAM, ME).replace("Can Sam look", "Can you look") }
        show(full(texts = theirs).copy(crew = listOf(ME to "Jordan Lee")))
        waitFor("owed for")
        waitUntil { !shows("Assigned to you") }
        assertFalse(shows("Note from Jordan Lee"))
        press("Add to message")
        press("Note to yourself")
        waitFor("Note, the customer doesn't see it")
        shoot("alone-note")
        press("More")
        waitFor("Mute")
        assertFalse(shows("Assign to"))
        shoot("alone-conversation-menu")
    }

    @Test fun `picture of writing a text while it is night there`() {
        // Wherever it is 11 at night while this runs, so the day the text goes out is the true one.
        val ahead = 23 - Instant.now().atZone(ZoneOffset.UTC).hour
        val there = ZoneOffset.ofHours(if (ahead > 14) ahead - 24 else ahead)
        val zone = "Etc/GMT" + (if (there.totalSeconds > 0) "-" else "+") + abs(there.totalSeconds / 3600)
        val night = ""","destination_clock":{"timezone":"$zone","source":"area_code","local_hour":23,"quiet":true}"""
        show(full(night))
        waitFor("owed for")
        compose.onNode(hasSetTextAction()).performTextInput("Yes, Sam can look at it Thursday.")
        waitFor("It's about 11\u00A0PM")
        shoot("thread-night")
        // Read back to the start first: what is put off comes into view from anywhere.
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(6)
        val row = """{"id":"w1","conversation_id":"c1","body":"Yes, Sam can look at it Thursday.","send_at":"${ScheduledSend.nextMorning(Instant.now(), there)}",
            "clock_timezone":"$zone","clock_source":"area_code","status":"pending","allowed_actions":["edit","cancel"]}"""
        server.answer("POST /v1/scheduled-messages", """{"scheduled_message":$row}""")
        server.answer("GET /v1/scheduled-messages", """{"scheduled_messages":[$row]}""")
        press("Send at 8")
        waitFor("Goes out")
        compose.onNode(hasText("Goes out", substring = true)).assertIsDisplayed()
        compose.onNode(hasText("Send at 8", substring = true)).assertDoesNotExist()
        shoot("thread-night-put-off")
        // The line under the text opens its menu, like the text itself.
        press("Goes out")
        waitFor("Don't send")
        shoot("thread-night-put-off-menu")
    }

    @Test fun `somebody on the road says that they are late, and sees what the customer still expects`() {
        val zone = TaskTestServer.zoneWhereItIsMorning()
        val before = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone(zone))
        try {
            val title = "Swap the water heater"
            val promised = server.runsLate(zone, title)
            fun visit(minutes: Long) = task("t1", title, ""","scheduled_at":"${promised.plusMinutes(minutes).toInstant()}"""", who = ME)
            fun trip(said: String) = TaskTestServer.task(title, """"on_my_way":{"conversation_id":"c1","late":true,$said}""")
            val choices = """"choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]"""
            server.task = trip(choices)
            show(Given(firstTexts.drop(2), tasks = listOf(visit(-15))), zone = zone)
            press("On my way")
            waitFor("Running late")
            shoot("thread-late-menu")
            server.task = trip(""""coming":{"by":"$ME","there_at":"${promised.toInstant()}"}""")
            server.answer("POST /v1/messages/send", ours("m20", from(0.0), "On my way - about 20 minutes."))
            press("20")
            waitFor("You arrive about")
            assertFalse("nobody is there yet", shows("Mark done"))
            shoot("thread-late-on-the-way")
            press("Running late")
            waitFor("Push back visits")
            shoot("thread-late-sheet")
            serve(Given(listOf(ours("m20", from(0.0), "On my way - about 20 minutes.")) + firstTexts.drop(2), tasks = listOf(visit(30))))
            server.task = trip("""$choices,"tell":true,"expected":{"by":"$ME","there_at":"${promised.toInstant()}"}""")
            press("Push back visits")
            waitFor("Don't send")
            waitFor("Still expects you about")
            assertFalse("the question is the one place that asks", shows("Tell them") || shows("Running late"))
            shoot("thread-late-asked")
            press("Don't send")
            waitFor("Still expects you about")
            shoot("thread-still-expects")
            press("Still expects you")
            waitFor("Booked today")
            assertTrue("the list says it too", shows("Still expects you about"))
            shoot("thread-still-expects-list")
            press("Tell them")
            waitFor("Text Maria Alvarez about it?")
            assertFalse(shows("Tell them"))
            shoot("thread-tell-them")
            val later = promised.plusMinutes(30).toLocalTime().toString().trimStart('0')
            val told = ours("m21", from(0.0), "Brightside Plumbing is running late, sorry. Your appointment is now at about $later AM. Reply here if you need a different time.")
            serve(Given(listOf(told, ours("m20", from(-0.1), "On my way - about 20 minutes.")) + firstTexts.drop(2), tasks = listOf(visit(30))))
            // It goes within a minute, so they are as good as told.
            server.task = trip("""$choices,"sending":true,"expected":{"by":"$ME","there_at":"${promised.toInstant()}"}""")
            press("Send")
            waitFor("On my way")
            assertFalse("somebody told them", shows("Still expects you about"))
            shoot("thread-told")
        } finally {
            TimeZone.setDefault(before)
        }
    }

    @Test fun `a quarter of an hour after the time they said, somebody is there`() {
        val zone = TaskTestServer.zoneWhereItIsMorning()
        val before = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone(zone))
        try {
            val visit = task("t1", "Swap the water heater", ""","scheduled_at":"${from(-0.6)}"""", who = ME)
            show(Given(listOf(ours("m20", from(-1.0), "On my way - about 20 minutes.")) + firstTexts.drop(2), tasks = listOf(visit)), zone = zone)
            waitFor("Mark done")
            assertFalse(shows("You arrive about") || shows("Running late"))
            shoot("thread-there")
        } finally {
            TimeZone.setDefault(before)
        }
    }

    @Test fun `picture of a customer who still expects a colleague, in French with large text`() {
        val promised = LocalDate.now().atTime(23, 30).atZone(ZoneId.systemDefault()).toInstant()
        val moved = LocalDate.now().atTime(23, 58).atZone(ZoneId.systemDefault()).toInstant()
        server.task = TaskTestServer.task(
            "Swap the water heater",
            """"on_my_way":{"conversation_id":"c1","late":false,"choices":[],"tell":true,"expected":{"by":"$SAM","there_at":"$promised"}}""",
        )
        val visit = task("t1", "Swap the water heater", ""","scheduled_at":"$moved"""")
        show(Given(listOf(ours("m20", from(0.0), "On my way - about 20 minutes.", by = SAM)) + firstTexts, tasks = listOf(visit)), dark = true, locale = "fr-CA", fontScale = 2f)
        waitFor("Attend encore Sam Rivera vers")
        // Only whoever drives there can say how much later it gets.
        assertFalse(shows("Signaler un retard"))
        assertTrue(shows("Aviser"))
        shoot("thread-still-expects-large")
        press("Attend encore")
        waitFor("Planifiée")
        shoot("thread-still-expects-large-list")
    }

    @Test fun `picture of a visit today, from somebody blocked and urgent`() {
        val soon = LocalDate.now().atTime(23, 58).atZone(ZoneId.systemDefault()).toInstant()
        val urgent = ""","emergency_at":"${at(0, "08:27")}","assigned_user_id":"$SAM""""
        show(Given(firstTexts.drop(1), tasks = listOf(task("t1", "Swap the water heater", ""","scheduled_at":"$soon"""", who = ME)), detail = urgent, blocked = true))
        waitFor("Today 11:58")
        shoot("thread-today")
        press("On my way")
        shoot("thread-on-my-way")
        server.answer("POST /v1/messages/send", ours("m20", from(0.0), "On my way - about 20 minutes."))
        press("20")
        waitFor("You arrive about")
        shoot("thread-after-on-my-way")
    }

    @Test fun `picture of a text that didn't go, and a voicemail`() {
        val failed = ours("m8", at(0, "09:10"), "Sam can look at it Thursday too.").replace("\"delivered\"", "\"failed\"")
        val voicemail = event(
            "e9", at(0, "09:40"), "call_completed",
            """{"kind":"voicemail","outcome":"voicemail","call_session_id":"s9","voicemail_seconds":21,
                "transcript":"Hi, it is Maria. The water is worse this morning. Can somebody call me back?"}""",
            by = null,
        )
        show(Given(listOf(failed) + firstTexts, listOf(voicemail) + happened, tasks = listOf(task("t1", "Order the 50 gallon Rheem", ""","due_at":"${at(-1, "09:00")}","due_time_set":true"""))))
        waitFor("Not delivered")
        // Newer than the last text, so the conversation opens on it.
        waitFor("0:00 / 0:21")
        compose.onNode(hasText("0:00 / 0:21")).assertIsDisplayed()
        shoot("thread-failed")
    }

    @Test fun `picture of somebody who opted out, with a pinned note`() {
        val pinned = firstTexts[1].replace(""","sent_by_user_id"""", ""","pinned_at":"${at(0, "08:00")}","sent_by_user_id"""")
        server.answer("GET /v1/conversations/c1/pinned", """{"data":[$pinned]}""")
        show(Given(firstTexts, tasks = listOf(task("t1", "Swap the water heater", ""","scheduled_at":"${from(50.0)}"""")), detail = ""","opted_out":true,"opt_out_source":"manual""""))
        waitFor("Opted out")
        waitFor("Swap the water heater")
        shoot("thread-opted-out")
    }
}
