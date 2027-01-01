package com.loonext.android.features.contacts

import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactAddress
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ContactPhone
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.ZoneId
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

/** One customer on one page: read it, press what can be pressed, and change it all behind Edit. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h2400dp-xhdpi")
class ContactPageTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened: String? = null
    private var texted: Pair<String, String>? = null

    private val noon = Instant.parse("2026-07-08T16:00:00Z")
    private val toronto = ZoneId.of("America/Toronto")

    private fun contact(
        name: String? = "Dana Whitcomb",
        extra: String = "",
    ) = """{"id":"k1","name":${name?.let { "\"$it\"" }},"phone_e164":"+14155550134","opted_out":false,$extra
        "created_at":"2026-06-01T00:00:00Z","updated_at":"2026-06-01T00:00:00Z"}"""

    private fun task(n: Int, done: Boolean = false, due: String? = null) =
        """{"id":"t$n","company_id":"co_1","conversation_id":"c1","message_id":"m$n","title":"Job $n","done":$done,"created_by_user_id":"usr_1",
           "due_on":${due?.let { "\"$it\"" }},"done_at":${if (done) "\"2020-01-15T18:00:00Z\"" else null},"created_at":"2026-06-01T00:00:00Z","updated_at":"2026-06-01T00:00:00Z"}"""

    private fun page(vararg rows: String) = """{"data":[${rows.joinToString(",")}],"next_cursor":null}"""

    private fun conversation(n: Int, body: String, status: String = "closed", contactId: String = "k1") =
        """{"id":"c$n","company_id":"co_1","contact_id":"$contactId","phone_number_id":"n1","status":"$status","is_spam":false,
           "last_message_at":"2026-06-0${n}T15:00:00Z","created_at":"2026-06-01T00:00:00Z","updated_at":"2026-06-01T00:00:00Z",
           "contact":{"id":"$contactId","name":"Dana Whitcomb","phone_e164":"+14155550134"},
           "last_message":{"id":"m$n","body":"$body","direction":"inbound","has_attachments":false,"created_at":"2026-06-0${n}T15:00:00Z"}}"""

    private fun show(contact: String = contact(), locale: String = "en", canWrite: Boolean = true) {
        server.answer("GET /v1/contacts/k1", contact)
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        ContactDetailScreen(
                            graph = server.graph,
                            mutations = ContactMutations(server.graph.api, server.url),
                            companyId = "co_1",
                            contactId = "k1",
                            role = if (canWrite) "owner" else "read_only",
                            canWrite = canWrite,
                            onBack = {},
                            onOpenConversation = { opened = it },
                            onComposeNew = {},
                            onComposeNumber = { id, number -> texted = id to number },
                            onOpenTask = { opened = it },
                            onOpenCall = { opened = it },
                        )
                    }
                }
            }
        }
        waitFor(if (!canWrite) "Dana Whitcomb" else if (locale == "en") "Details" else "Détails")
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun startedLink(): String {
        compose.waitForIdle()
        return checkNotNull(shadowOf(compose.activity).nextStartedActivity).dataString.orEmpty()
    }

    private fun known(contact: Contact.() -> Contact = { this }) = Contact(
        id = "k1",
        name = "Dana Whitcomb",
        phone_e164 = "+14155550134",
        created_at = "2026-06-01T00:00:00Z",
        updated_at = "2026-06-01T00:00:00Z",
    ).contact()

    private fun rows(contact: Contact, fields: List<ContactFieldDef> = emptyList(), locale: String = "en") =
        contactDetails(contact, fields, locale).map { it.label to it.value }

    @Test
    fun `nothing filled in has no rows`() {
        assertEquals(emptyList<Any>(), rows(known()))
        assertEquals(emptyList<Any>(), rows(known { copy(notes = "  ", custom_fields = mapOf("gate" to "")) }, listOf(ContactFieldDef("gate", "Gate code"))))
    }

    @Test
    fun `what is filled in reads in order, each thing once`() {
        val dana = known {
            copy(
                business_name = "Birch Lane",
                phones = listOf(ContactPhone(id = "p1", phone_e164 = "+14155550177", label = "Office"), ContactPhone(id = "p2", phone_e164 = "+14155550178")),
                address = "14 Alder St",
                addresses = listOf(
                    ContactAddress(id = "a1", address = "14 alder st ", is_primary = true),
                    ContactAddress(id = "a2", address = "88 Mill Road", label = "Rental"),
                ),
                email = "dana@example.com",
                notes = "Side door sticks.",
                custom_fields = mapOf("dog" to "yes", "gate" to "4821"),
                locale = "fr-CA",
                timezone_resolved = "Pacific/Kiritimati",
            )
        }
        val fields = listOf(ContactFieldDef("gate", "Gate code"), ContactFieldDef("dog", "Dog on site", kind = "checkbox"), ContactFieldDef("park", "Parking"))
        assertEquals(
            listOf(
                "Business" to "Birch Lane",
                "Office" to "(415) 555-0177",
                "Phone" to "(415) 555-0178",
                "Address" to "14 Alder St",
                "Rental" to "88 Mill Road",
                "Email" to "dana@example.com",
                "Notes" to "Side door sticks.",
                "Gate code" to "4821",
                "Dog on site" to "Yes",
            ),
            rows(dana, fields),
        )
        assertTrue("Dog on site" to "Oui" in rows(dana, fields, "fr-CA"))
    }

    @Test
    fun `their time shows only when their clock reads differently`() {
        fun clock(zone: String, locale: String = "en") = theirClock(known { copy(timezone_resolved = zone) }, locale, noon, toronto)
        assertEquals("9:00 AM there", clock("America/Los_Angeles")?.replace('\u202f', ' '))
        assertEquals("09 h 00 là-bas", clock("America/Los_Angeles", "fr-CA")?.replace('\u00a0', ' ')?.replace('\u202f', ' '))
        assertEquals(null, clock("America/New_York"))
    }

    private val sinceStop = """"opted_out":true,"opt_out_source":"""

    @Test
    fun `being stopped by somebody here is taken back in the menu`() {
        show(contact().replace(""""opted_out":false""", sinceStop + """"manual""""))
        compose.onAllNodesWithText("Opted out", substring = true).assertCountEquals(1)
        compose.onNodeWithText("opt back in", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Call").assertDoesNotExist()
        compose.onNodeWithContentDescription("More", substring = true).performClick()
        compose.onNodeWithText("Mark opted in again").assertExists()
    }

    @Test
    fun `being stopped by the customer has no button`() {
        show(contact().replace(""""opted_out":false""", sinceStop + """"stop_keyword""""))
        compose.onNodeWithText("Only they can opt back in, by texting START.").assertExists()
        compose.onNodeWithText("Mark opted in again").assertDoesNotExist()
    }

    @Test
    fun `how they agreed to be texted is at the end of the form, not on the page`() {
        show(contact(extra = """"consent_source":"inbound_sms","consent_at":"2026-06-02T15:00:00Z","""))
        compose.onNodeWithText("Consent", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Edit").performClick()
        waitFor("Consent: they texted you first, Jun 2")
    }

    @Test
    fun `an address opens the map and an email the mail app`() {
        show(contact(extra = """"address":"14 Alder St","email":"dana@example.com","""))
        compose.onNodeWithText("14 Alder St").performClick()
        assertEquals("geo:0,0?q=14%20Alder%20St", startedLink())
        compose.onNodeWithText("dana@example.com").performClick()
        assertEquals("mailto:dana@example.com", startedLink().replace("%40", "@"))
    }

    @Test
    fun `their calls fold like the calls list, and open the call's page`() {
        fun call(id: String, hour: Int, outcome: String, more: String = "") =
            """{"id":"$id","call_session_id":"$id","direction":"inbound","contact_id":"k1","outcome":"$outcome","started_at":"2026-06-02T$hour:00:00Z"$more}"""
        server.answer(
            "GET /v1/calls",
            page(
                call("s4", 17, "voicemail", ""","voicemail_seconds":18,"voicemail_transcript":"The side gate is open.","voicemail_heard":false"""),
                call("s3", 16, "voicemail", ""","voicemail_seconds":9,"voicemail_transcript":"Please call me back.","voicemail_heard":true"""),
                call("s2", 15, "missed"),
                call("s1", 15, "missed"),
            ),
        )
        show()
        waitFor("Calls")
        compose.onNodeWithText("Calls").performScrollTo().performClick()
        waitFor("Missed 2 times")
        compose.onAllNodesWithText("New voicemail").assertCountEquals(1)
        compose.onAllNodesWithContentDescription("Play voicemail").assertCountEquals(1)
        compose.onNodeWithText("Please call me back.").performScrollTo().performClick()
        assertEquals("s3", opened)
        compose.onNodeWithText("The side gate is open.").performScrollTo().performClick()
        assertEquals("s4", opened)
    }

    @Test
    fun `another number offers text, call and copy`() {
        show(contact(extra = """"phones":[{"id":"p1","phone_e164":"+14155550177","label":"Office"}],"""))
        compose.onNodeWithText("(415) 555-0177").performClick()
        compose.onNodeWithText("Copy number").assertExists()
        compose.onAllNodesWithText("Call").assertCountEquals(2)
        compose.onAllNodesWithText("Text")[1].performClick()
        assertEquals("k1" to "+14155550177", texted)
    }

    @Test
    fun `an opted out number is only copied`() {
        show(contact(extra = """"phones":[{"id":"p1","phone_e164":"+14155550177","opted_out":true}],"""))
        compose.onNodeWithText("Opted out of texts").assertExists()
        compose.onNodeWithText("(415) 555-0177").performClick()
        compose.onNodeWithText("Copy number").assertExists()
        compose.onAllNodesWithText("Call").assertCountEquals(1)
    }

    @Test
    fun `a customer without a name is called by their number, once`() {
        show(contact(name = null))
        compose.onAllNodesWithText("(415) 555-0134").assertCountEquals(1)
    }

    @Test
    fun `five open tasks show, then all of them, and the done ones fold`() {
        val open = (1..7).map { task(it, due = "2030-01-0$it") }.toTypedArray()
        server.answer("GET /v1/tasks?status=open&assigned_user_id=all&limit=100&contact_id=k1", page(*open))
        server.answer("GET /v1/tasks?status=done&assigned_user_id=all&limit=100&contact_id=k1", page(task(8, done = true)))
        show()
        waitFor("Job 5")
        compose.onNodeWithText("Tasks").assertExists()
        compose.onNodeWithText("Job 6").assertDoesNotExist()
        compose.onNodeWithText("Show all (7)").performClick()
        compose.onNodeWithText("Job 7").assertExists()
        compose.onNodeWithText("Job 8").assertDoesNotExist()
        compose.onNodeWithText("Show 1 done").performClick()
        compose.onNode(hasText("Job 8") and hasContentDescription("Done ", substring = true) and hasContentDescription("2020", substring = true)).assertExists()
        compose.onNodeWithText("Job 2").performClick()
        assertEquals("t2", opened)
    }

    @Test
    fun `an empty customer has a heading, Edit and no other line`() {
        listOf("open", "done").forEach { server.answer("GET /v1/tasks?status=$it&assigned_user_id=all&limit=100&contact_id=k1", page()) }
        show()
        compose.waitUntil(5_000) { server.asked.any { "status=done" in it && "contact_id=k1" in it } }
        compose.waitForIdle()
        compose.onNodeWithText("Edit").assertExists()
        for (absent in listOf("Tasks", "Photos and files", "Calls", "Conversations", "What happened", "Business", "Notes")) {
            compose.onNodeWithText(absent).assertDoesNotExist()
        }
    }

    @Test
    fun `conversations are listed only when there is more than one`() {
        server.answer("GET /v1/conversations", page(conversation(3, "See you then", "open"), conversation(2, "Thanks"), conversation(1, "Someone else", contactId = "k9")))
        show()
        waitFor("Conversations")
        compose.onNodeWithText("Open conversation").performClick()
        assertEquals("c3", opened)
        compose.onNodeWithText("Thanks").assertDoesNotExist()
        compose.onNodeWithText("Conversations").performClick()
        compose.onNodeWithText("Someone else").assertDoesNotExist()
        compose.onNodeWithText("Thanks").performClick()
        assertEquals("c2", opened)
    }

    @Test
    fun `everything is changed in one form, and Done is back on the page`() {
        server.answer("PATCH /v1/contacts/k1", contact(extra = """"notes":"Ring twice","""))
        show()
        compose.onNodeWithText("Edit").performClick()
        for (field in listOf("Name", "Business", "Address", "Email", "Notes", "Tags", "Time zone", "Language of automatic texts")) {
            waitFor(field)
        }
        compose.onNode(hasSetTextAction() and hasText("Notes")).performScrollTo().performTextReplacement("Ring twice")
        // Closing the form saves the field that was still being typed in.
        compose.onNodeWithText("Done").performClick()
        compose.waitUntil(5_000) { server.sent.any { it.startsWith("PATCH /v1/contacts/k1") && "Ring twice" in it } }
        // The form closes once it is saved.
        waitFor("Edit")
        waitFor("Ring twice")
    }

    @Test
    fun `a refused number says why beside it and keeps what was typed`() {
        server.answers["POST /v1/contacts/k1/phones"] =
            MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"That number is Sam Ortiz's."}}""")
        show()
        compose.onNodeWithText("Edit").performClick()
        compose.onNodeWithText("Add another number").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Number")).performTextReplacement("4155550177")
        compose.onNodeWithText("Add").performClick()
        waitFor("That number is Sam Ortiz's.")
        compose.onNode(hasText("4155550177")).assertExists()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `somebody who can only read is offered nothing to change, and no text or call`() {
        server.answer("GET /v1/conversations", page(conversation(1, "Thursday works")))
        show(contact(extra = """"address":"14 Birch Lane, Napa","notes":"Dog in the yard.","""), canWrite = false)
        // What was said to them stays one press away.
        waitFor("Open conversation")
        waitFor("Dog in the yard.")
        for (offer in listOf("Edit", "Text", "Call", "New", "New task")) compose.onNodeWithText(offer).assertDoesNotExist()
        compose.onNodeWithContentDescription("More actions", substring = true).assertDoesNotExist()
        compose.keepPicture("contact-to-read")
    }

    @Test
    fun `the page is French in French`() {
        show(locale = "fr-CA")
        compose.onNodeWithText("Modifier").performClick()
        waitFor("Modifier le client")
        compose.onNodeWithText("Terminé").assertExists()
        compose.onNodeWithContentDescription("Number actions").assertDoesNotExist()
    }
}
