package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.SocketEffect
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/** The one New task form, as somebody uses it. The same cases as the web's `new-task.test.tsx`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1400dp-xhdpi")
class NewTaskSheetTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private var open by mutableStateOf(true)
    private val today = LocalDate.now()
    private val message = NewTaskStart(
        title = "Can you come Friday at 9?",
        customer = NewTaskCustomer("Maria Alvarez", conversationId = "c1"),
        source = NewTaskSource.Text("m1", "Can you come Friday at 9? 14 Birch Lane"),
    )

    @Before
    fun noLou() {
        server.task = TaskTestServer.task("Made")
        server.answer("GET /v1/company/ai-settings", """{"enrich_task_address":false,"enrich_task_due":false}""")
        server.answer("GET /v1/tags", """{"data":[{"id":"g1","name":"Warranty"}],"next_cursor":null}""")
    }

    private fun show(start: NewTaskStart = NewTaskStart(), locale: String = MessageLocale.EN) {
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Column {
                        TaskNoticeHost(server.graph, "co_1", onOpenTask = { opened += it })
                        if (open) NewTaskSheet(server.graph, "co_1", start, onDismiss = { open = false }, onOpenTask = { opened += it })
                    }
                }
            }
        }
        waitUntil { shows(if (locale == MessageLocale.EN) "You" else "Vous") }
    }

    private fun title() = compose.onNode(hasContentDescription("What needs doing?") and hasSetTextAction())

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun waitForText(text: String) = waitUntil { shows(text) }

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    private fun created(): String {
        waitUntil { server.sent.isNotEmpty() }
        return server.sent.first()
    }

    @Test
    fun `a title is all it takes, and the task is for whoever made it`() {
        show()
        title().performTextInput("  Order a furnace filter ")
        press("Create task")
        assertEquals("""POST /v1/tasks {"title":"Order a furnace filter","assignee_ids":["usr_1"]}""", created())
        waitUntil { !open }
        waitForText("Task created.")
        press("Open")
        waitUntil { opened == listOf("t1") }
    }

    @Test
    fun `the title fills in the rows, and those words leave the task's name`() {
        show()
        title().performTextInput("Fix Maria's sink tomorrow 9am @Sam #high")
        for (value in listOf("Due tomorrow 9 AM", "Sam Okafor", "High")) waitForText(value)
        title().performImeAction()
        val at = TaskDue(today.plusDays(1), LocalTime.of(9, 0)).dueAt(ZoneId.systemDefault())
        assertEquals(
            """POST /v1/tasks {"title":"Fix Maria's sink","assignee_ids":["usr_2"],"due_at":"$at","priority":"high"}""",
            created(),
        )
    }

    @Test
    fun `a picked date stays when another is typed later`() {
        show()
        press("Add a due date")
        press("Today")
        title().performTextInput("Fix the sink tomorrow")
        compose.onNodeWithText("Due today").assertExists()
    }

    @Test
    fun `an address typed one key at a time reads the way it was typed`() {
        show()
        press("More")
        press("Add an address")
        val address = compose.onNode(hasContentDescription("Address") and hasSetTextAction())
        "14 Birch".forEach { address.performTextInput("$it") }
        address.assertTextContains("14 Birch")
    }

    @Test
    fun `Back closes the form, typed in or not`() {
        show()
        title().performTextInput("Order a filter")
        compose.waitForIdle()
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        waitUntil { !open }
    }

    @Test
    fun `nothing is sent without a title`() {
        show()
        press("Create task")
        compose.onNodeWithText("Give the task a title.").assertExists()
        assertTrue(server.sent.isEmpty())
    }

    @Test
    fun `what was typed stays when it can't be created`() {
        show()
        server.refusal = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"No."}}""")
        title().performTextInput("Order a filter")
        press("Create task")
        waitForText("Couldn't create the task. Try again.")
        title().assertTextContains("Order a filter")
        assertTrue(open)
    }

    @Test
    fun `with no answer the phone keeps the task, and sends it again under the same key`() {
        show()
        server.refusal = MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
        title().performTextInput("Order a filter")
        press("Create task")
        waitUntil { !open }
        waitForText("Saved on this phone. It’s added when there’s a signal.")
        val lost = server.keys.toSet()
        server.refusal = null
        runBlocking {
            assertEquals(1, server.graph.outbox.flush().sent.size)
        }
        assertEquals(1, lost.size)
        assertTrue(lost.single().isNotEmpty())
        assertEquals(lost.single(), server.keys.last())
    }

    @Test
    fun `a tag and a repeat are one press each`() {
        show()
        title().performTextInput("Service the boiler")
        press("More")
        press("Tag")
        waitForText("Warranty")
        press("Warranty")
        compose.runOnUiThread { (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed() }
        press("Repeat")
        press("Every month")
        compose.onNodeWithText("Due today").assertExists()
        press("Create task")
        val sent = created()
        for (part in listOf(""""label_ids":["g1"]""", """"due_on":"$today"""", """"unit":"month"""")) assertTrue(sent, part in sent)
    }

    @Test
    fun `from a text, the customer is set and the task is tied to that text`() {
        show(message)
        compose.onNodeWithText("Maria Alvarez").assertExists()
        compose.onAllNodesWithContentDescription("Remove customer").assertCountEquals(0)
        compose.onNodeWithText("Can you come Friday at 9? 14 Birch Lane").assertExists()
        press("Create task")
        assertEquals(
            """POST /v1/tasks {"message_id":"m1","independent_source":true,"title":"Can you come Friday at 9?","assignee_ids":["usr_1"]}""",
            created(),
        )
    }

    @Test
    fun `Lou fills in the date and address it read, and hears whether they were kept`() {
        server.answer("GET /v1/company/ai-settings", """{"enrich_task_address":true,"enrich_task_due":true}""")
        server.answer(
            "POST /v1/tasks/enrich",
            """{"address":{"street":"14 Birch Lane"},"address_provenance":"message","due_at":"2099-11-27T14:00:00Z"}""",
        )
        show(message)
        waitForText("From the message")
        compose.onNode(hasContentDescription("Address") and hasSetTextAction()).assertTextContains("14 Birch Lane")
        assertFalse(shows("Add a due date"))
        press("Create task")
        assertTrue(created(), """"provenance":"message"""" in created())
        waitUntil { server.sent.size == 2 }
        assertEquals("""POST /v1/ai/outcome {"feature":"enrich","outcome":"used"}""", server.sent[1])
    }

    @Test
    fun `a text that is already a task says so`() {
        show(message)
        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"taken"}}""")
        press("Create task")
        waitForText("This is already a task.")
    }

    @Test
    fun `a task already made from here can be opened instead`() {
        server.answer("GET /v1/conversations/c1/tasks/source", """{"data":[{"id":"t7","title":"Fix the sink","done":false}],"next_cursor":null}""")
        show(message)
        waitForText("Fix the sink")
        press("Fix the sink")
        assertEquals(listOf("t7"), opened)
        assertFalse(open)
    }

    @Test
    fun `from a customer, it's linked to their conversation when they have one`() {
        server.answer(
            "GET /v1/conversations",
            """{"data":[{"id":"c9","company_id":"co_1","contact_id":"p1","phone_number_id":"n1","status":"open","is_spam":false,
               "last_message_at":"2026-12-20T14:00:00Z","created_at":"2026-12-20T14:00:00Z","updated_at":"2026-12-20T14:00:00Z",
               "contact":{"id":"p1","name":"Pat","phone_e164":"+14165550123"}}],"next_cursor":null}""",
        )
        show(NewTaskStart(customer = NewTaskCustomer("Pat", contactId = "p1", phone = "+14165550123")))
        title().performTextInput("Quote the boiler")
        press("Create task")
        assertEquals("""POST /v1/tasks {"title":"Quote the boiler","assignee_ids":["usr_1"],"conversation_id":"c9"}""", created())
        // One put away until later is still their conversation.
        assertEquals(listOf("GET /v1/conversations?q=+14165550123&snoozed=all"), server.asked.filter { "/v1/conversations" in it })
    }

    @Test
    fun `it reads as French`() {
        show(message, MessageLocale.FR_CA)
        for (text in listOf("Nouvelle tâche", "Ajouter une échéance", "Répéter", "Plus", "Créer la tâche")) {
            compose.onNodeWithText(text).assertExists()
        }
    }
}
