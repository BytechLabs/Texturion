package com.loonext.android.features.tasks

import com.loonext.android.core.model.CompanyAiSettings
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.TaskAddress
import com.loonext.android.core.model.TaskEnrichment
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.VoicemailTaskDraft
import com.loonext.android.features.compose.AiOutcome
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What the New task form makes of what was typed, picked and read by Lou. */
class NewTaskTest {
    private val toronto = ZoneId.of("America/Toronto")

    /** A Wednesday. */
    private val today = LocalDate.of(2026, 12, 23)
    private val context = QuickAddContext(
        now = Instant.parse("2026-12-23T15:00:00Z"),
        timeZone = toronto.id,
        selfUserId = "me",
        members = listOf(QuickAddMember("me", "Jordan"), QuickAddMember("sam", "Sam")),
        labels = listOf(QuickAddLabel("g1", "Warranty")),
    )
    private val text = NewTaskSource.Text("m1", "Can you come Friday at 9? 14 Birch Lane")
    private val monthly = RepeatDraft(unit = RepeatUnit.MONTH)
    private val birchLane = TaskAddress("14 Birch Lane", null, "Napa", "CA", "94559", null)

    private val pat = customer("p1", "Pat", "14 Birch Lane")
    private val lee = customer("p2", "Lee", "9 Mill Rd")

    private fun customer(id: String, name: String, address: String) =
        Contact(id, "+14165550123", name = name, address = address, created_at = "", updated_at = "")

    private fun typed(title: String) = NewTaskState(NewTaskStart()).apply { this.title = title }

    @Test
    fun `the title fills in the date, person, priority and tags, and keeps the rest`() {
        val task = typed("Fix Maria's sink tomorrow 9am @Sam #high #Warranty").read(context)
        assertEquals("Fix Maria's sink", task.title)
        assertEquals(TaskDue(today.plusDays(1), LocalTime.of(9, 0)), task.due)
        assertEquals(listOf("sam"), task.assigneeIds)
        assertEquals(TaskPriority.HIGH, task.priority)
        assertEquals(listOf("Warranty"), task.labels.map(TaskLabel::name))
    }

    @Test
    fun `a day without a time is due any time that day`() {
        assertEquals(TaskDue(today.plusDays(1)), typed("Fix the sink tomorrow").read(context).due)
    }

    @Test
    fun `it's for the person making it unless they say otherwise`() {
        assertEquals(listOf("me"), typed("Order a filter").read(context).assigneeIds)
        assertEquals(emptyList<String>(), typed("Order a filter").apply { pickPeople(emptyList()) }.read(context).assigneeIds)
        // Who that is may not have loaded yet, and then the server decides.
        assertNull(typed("Order a filter").read(context.copy(selfUserId = "")).assigneeIds)
    }

    @Test
    fun `what was picked wins over what the title says`() {
        val state = typed("Fix the sink tomorrow @Sam #high #Warranty")
        state.pickDue(null)
        state.pickPeople(listOf("me"))
        state.pickPriority(TaskPriority.NORMAL)
        state.removeLabel(TaskLabel("g1", "Warranty"))
        val task = state.read(context)
        assertNull(task.due)
        assertEquals(listOf("me"), task.assigneeIds)
        assertEquals(TaskPriority.NORMAL, task.priority)
        assertEquals(emptyList<TaskLabel>(), task.labels)
    }

    @Test
    fun `a repeat goes when its date does, and keeps the date it counts from`() {
        val state = typed("Service the boiler tomorrow")
        state.pickRepeat(monthly, from = state.read(context).due)
        state.title = "Service the boiler"
        assertEquals(TaskDue(today.plusDays(1)), state.read(context).due)
        state.pickDue(null)
        assertNull(state.read(context).repeat)
    }

    @Test
    fun `a customer's address leaves with them, and a typed one stays`() {
        val state = typed("Paint the fence")
        state.pickCustomer(pat)
        assertEquals("14 Birch Lane", state.address)
        state.pickCustomer(lee)
        assertEquals("9 Mill Rd", state.address)
        state.pickCustomer(null)
        assertEquals("", state.address)

        state.address = "88 Alder St"
        state.pickCustomer(pat)
        assertEquals("88 Alder St", state.address)
    }

    @Test
    fun `you stay picked when you were before your profile loaded`() {
        val state = typed("Order a filter").apply { pickPeople(listOf("", "sam")) }
        assertEquals(listOf("sam"), state.read(context.copy(selfUserId = "")).assigneeIds)
        assertEquals(listOf("me", "sam"), state.read(context).assigneeIds)
    }

    @Test
    fun `the words of a text are left alone`() {
        val task = NewTaskState(NewTaskStart(title = "Can you come tomorrow at 9?", source = text)).read(context)
        assertEquals("Can you come tomorrow at 9?", task.title)
        assertNull(task.due)
    }

    @Test
    fun `Lou's date and address fill what is empty and give way to a pick`() {
        val state = NewTaskState(NewTaskStart(title = "Leaking sink", source = text))
        val found = TaskEnrichment(birchLane, "message", "2026-12-25T14:00:00Z")
        state.suggest(readSuggestion(found, CompanyAiSettings(), toronto)!!)

        assertEquals("14 Birch Lane, Napa, CA 94559", state.address)
        assertEquals("message", state.read(context).address?.provenance)
        assertEquals(TaskDue(LocalDate.of(2026, 12, 25), LocalTime.of(9, 0)), state.read(context).due)
        assertEquals(AiOutcome.USED, suggestionOutcome(state.suggestion, state.read(context), state.address))

        state.address = "16 Birch Lane, Napa"
        state.pickDue(null)
        assertEquals("manual", state.read(context).address?.provenance)
        assertNull(state.read(context).due)
        assertEquals(AiOutcome.EDITED, suggestionOutcome(state.suggestion, state.read(context), state.address))
    }

    @Test
    fun `an address already typed isn't replaced by Lou's`() {
        val state = NewTaskState(NewTaskStart(source = text)).apply { address = "9 Mill Road" }
        state.suggest(readSuggestion(TaskEnrichment(birchLane, "message"), CompanyAiSettings(), toronto)!!)
        assertEquals("9 Mill Road", state.address)
    }

    @Test
    fun `Lou fills in only what the workspace turned on`() {
        val found = TaskEnrichment(birchLane, "message", "2026-12-25T14:00:00Z")
        assertNull(readSuggestion(found, CompanyAiSettings(enrich_task_due = false), toronto)!!.due)
        assertNull(readSuggestion(found, CompanyAiSettings(enrich_task_address = false), toronto)!!.address)
        assertNull(readSuggestion(found.copy(enrichment_disabled = true), CompanyAiSettings(), toronto))
    }

    @Test
    fun `a task from a call is titled after the person who called`() {
        fun title(caller: String, locale: String?, voicemail: VoicemailTaskDraft? = null) =
            newTaskFromCall(caller, "c1", "k1", null, voicemail, locale).title
        assertEquals("Follow up with Maria Alvarez", title("Maria Alvarez", null))
        assertEquals("Faire un suivi avec Maria Alvarez", title("Maria Alvarez", MessageLocale.FR_CA))
        assertEquals("Quote a new boiler", title("Maria Alvarez", null, VoicemailTaskDraft("k1", "Quote a new boiler")))
    }

    @Test
    fun `a task from a text gets a short name and keeps the whole text`() {
        val words = "Hi, our furnace stopped blowing warm air. Can you come look this week?"
        fun start(body: String, locale: String?): NewTaskStart {
            val sent = Message("m1", conversation_id = "c1", direction = "inbound", body = body, created_at = "2026-11-11T15:30:00Z")
            return newTaskFromText(sent, NewTaskCustomer("Pat", conversationId = "c1"), locale)
        }
        assertEquals("Furnace stopped blowing warm air", start(words, null).title)
        assertEquals(NewTaskSource.Text("m1", words), start(words, null).source)
        assertEquals("Follow up", start(" ", null).title)
        assertEquals("Faire un suivi", start(" ", MessageLocale.FR_CA).title)
    }
}
