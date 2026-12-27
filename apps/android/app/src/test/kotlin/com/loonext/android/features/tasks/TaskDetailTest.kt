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
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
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
import androidx.core.content.IntentCompat
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.onAPhoneIn
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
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

    private fun show(vararg fields: String, waitFor: String = "Fix the sink", zone: ZoneId = ZoneId.systemDefault()) {
        server.task = TaskTestServer.task("Fix the sink", *fields)
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalWorkspaceZone provides zone) {
                    Column {
                        TaskDetailScreen(
                            graph = server.graph,
                            mutations = TaskMutations(server.graph.api),
                            companyId = "co_1",
                            me = previewMe(),
                            taskId = "t1",
                            onBack = { opened += "back" },
                            onOpenConversation = { id, message -> opened += "conversation $id $message" },
                            onOpenContact = { opened += "customer $it" },
                            modifier = Modifier.weight(1f),
                        )
                        TaskNoticeHost(server.graph, onOpenTask = {})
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
        show(""""scheduled_at":"${nine.toInstant()}","due_at":"${nine.withHour(23).toInstant()}"""", zone = toronto)
        val sign = TimestampFormat.zoneSign(nine, "en")
        compose.onNodeWithText("Booked tomorrow 9 AM $sign").assertExists()
        compose.onNodeWithText("Due tomorrow 11 PM $sign").assertExists()
        compose.keepPicture("task-elsewhere")
        press("Due tomorrow 11 PM $sign")
        compose.onNodeWithText("Eastern Time").assertExists()
        compose.keepPicture("due-elsewhere")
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
        assertEquals("""PATCH /v1/tasks/t1 {"description":"Bring the ladder","scope":"future"}""", server.sent.single())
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

    @Test
    fun `a plain task is deleted at once and the screen closes`() {
        show()
        menu("Delete task")
        waitForSent()
        waitUntil { opened == listOf("back") }
        assertEquals("DELETE /v1/tasks/t1", server.sent.single())
        waitForText("Task deleted.")
    }

    @Test
    fun `a task with a note asks before it's deleted`() {
        server.answer(
            "GET /v1/tasks/t1/activity",
            """{"data":[{"kind":"comment","id":"n1","created_at":"2026-12-21T10:00:00Z","body":"Gate code 4411","author":{"user_id":"usr_2","display_name":"Sam Okafor"}}],"next_cursor":null}""",
        )
        show(waitFor = "Gate code 4411")
        menu("Delete task")
        waitForText("This task has a note.")
        compose.onNodeWithText("Keep task").assertExists()
        assertTrue(server.sent.isEmpty())
        press("Delete")
        waitForSent()
        assertEquals("DELETE /v1/tasks/t1", server.sent.single())
    }

    @Test
    fun `a task whose notes can't be read asks before it's deleted`() {
        server.answers["GET /v1/tasks/t1/activity"] = MockResponse(code = 500, body = "{}")
        show()
        menu("Delete task")
        waitForText("This task will be removed for everyone on your team.")
        assertTrue(server.sent.isEmpty())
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

    @Test
    fun `the question counts what goes with the task`() {
        assertEquals(null, taskDeleteSummary(0, 0, "en"))
        assertEquals("3 notes", taskDeleteSummary(3, 0, "en"))
        assertEquals("a note and 2 files", taskDeleteSummary(1, 2, "en"))
        assertEquals("2 notes et un fichier", taskDeleteSummary(2, 1, "fr-CA"))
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
