package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val WEEKLY =
    """"repeat":{"id":"r1","kind":"schedule","unit":"week","every":1,"weekdays":[1]}"""

private const val CANCELED =
    """{"offers":[{"id":"text-1","task_id":"t1","conversation_id":"cv-1","body":"Your appointment was canceled.","recipient":"Maria"}]}"""

private const val BOOKED_AGAIN =
    """{"offers":[{"id":"text-2","task_id":"t1","conversation_id":"cv-1","body":"Your appointment is on again.","recipient":"Maria"}]}"""

/** Deleting a task, from the task and from the list, and taking it back. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class TaskDeletionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var closed = 0

    private fun openTask(vararg fields: String) {
        server.task = TaskTestServer.task("Fix the sink", *fields)
        compose.setContent {
            LoonextTheme {
                Column {
                    TaskDetailScreen(
                        graph = server.graph,
                        mutations = TaskMutations(server.graph.api),
                        companyId = "co_1",
                        me = previewMe(),
                        taskId = "t1",
                        onBack = { closed++ },
                        onOpenConversation = { _, _ -> },
                        onOpenContact = {},
                        onOpenTask = {},
                        modifier = Modifier.weight(1f),
                    )
                    TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                }
            }
        }
        waitForText("Fix the sink")
        compose.onNodeWithContentDescription("Task actions").performClick()
        press("Delete task")
    }

    private fun openList(vararg titles: String, fields: String = """"done":false""") {
        val rows = titles.mapIndexed { index, title ->
            """{"id":"t${index + 1}","company_id":"co_1","title":"$title",$fields,"created_by_user_id":"usr_1",
                "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""
        }
        server.answer("GET /v1/tasks", """{"data":[${rows.joinToString()}],"next_cursor":null}""")
        compose.setContent {
            LoonextTheme {
                Column {
                    TasksTab(server.graph, "co_1", previewMe(), Modifier.weight(1f), onOpenTask = {})
                    TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                }
            }
        }
        waitForText(titles.first())
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun shows(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitForText(text: String) = waitUntil { shows(text) }

    private fun waitForSent(count: Int = 1) = waitUntil { server.sent.size >= count }

    private fun press(text: String) {
        waitForText(text)
        compose.onNode(hasText(text) and hasClickAction()).performClick()
    }

    private fun deleteFromList(title: String) {
        compose.onNodeWithText(title).performTouchInput { longClick() }
        press("Delete task")
    }

    @Test
    fun `deleted in one press, notes and all, and Undo brings it back`() {
        server.answer(
            "GET /v1/tasks/t1/activity",
            """{"data":[{"kind":"comment","id":"n1","created_at":"2026-12-21T10:00:00Z","body":"Gate code 4411"}],"next_cursor":null}""",
        )
        openTask()
        waitForText("Task moved to Trash")
        assertEquals(1, closed)
        compose.keepPicture("a task moved to the Trash")
        press("Undo")
        waitForText("Restored")
        assertEquals(listOf("DELETE /v1/tasks/t1", """POST /v1/trash/restore {"kind":"task","id":"t1"}"""), server.sent)
    }

    @Test
    fun `only a task that repeats asks, and nothing in the question is red`() {
        openTask(WEEKLY)
        waitForText("Delete a repeating task")
        assertTrue(server.sent.isEmpty())
        compose.keepPicture("deleting a task that repeats")
        press("Delete this and future")
        waitForText("Task moved to Trash")
        assertEquals(listOf("DELETE /v1/tasks/t1?scope=future"), server.sent)
    }

    @Test
    fun `the customer is asked about beside Undo, and again about the visit it brings back`() {
        server.answer("DELETE /v1/tasks/t1", CANCELED)
        server.answer("POST /v1/trash/restore", BOOKED_AGAIN)
        openTask()
        waitForText("Text Maria about it?")
        assertEquals(1, closed)
        assertTrue(shows("Task moved to Trash") && shows("Your appointment was canceled."))
        compose.keepPicture("a deleted visit and its customer")
        press("Undo")
        waitForText("Your appointment is on again.")
        waitForText("Restored")
        assertTrue(!shows("Your appointment was canceled."))
        assertEquals(2, server.sent.size)
    }

    @Test
    fun `one that couldn't be deleted stays open and says why`() {
        server.answers["DELETE /v1/tasks/t1"] = MockResponse(code = 500, body = "{}")
        openTask()
        waitForSent()
        waitForText("Something went wrong")
        assertEquals(0, closed)
        assertTrue(!shows("Task moved to Trash"))
    }

    @Test
    fun `from the list it goes at once, and comes back`() {
        openList("Fix the sink", "Paint the hall")
        deleteFromList("Paint the hall")
        waitForText("Task moved to Trash")
        assertEquals("DELETE /v1/tasks/t2", server.sent.single())
        val reads = server.asked.size
        press("Undo")
        waitForText("Restored")
        assertEquals("""POST /v1/trash/restore {"kind":"task","id":"t2"}""", server.sent.last())
        waitUntil { server.asked.size > reads }
    }

    @Test
    fun `from the list a repeating task asks, and its customer's text can be stopped`() {
        server.answer("DELETE /v1/tasks/t1", CANCELED)
        openList("Service the furnace", fields = """"done":false,$WEEKLY""")
        deleteFromList("Service the furnace")
        press("Delete this one")
        waitForText("Text Maria about it?")
        press("Don't send")
        waitUntil { !shows("Text Maria about it?") }
        assertEquals(
            listOf("DELETE /v1/tasks/t1?scope=this", """POST /v1/scheduled-messages/drop {"ids":["text-1"]}"""),
            server.sent,
        )
    }

    @Test
    fun `several go without a question, and Undo brings back the ones that went`() {
        server.answer(
            "POST /v1/tasks/bulk",
            """{"action":"delete","matched":3,"applied":[{"id":"t1"},{"id":"t2"}],"failed":[{"id":"t3","reason":"not_found"}],"capped":false}""",
        )
        openList("Fix the sink", "Paint the hall", "Order paint")
        compose.onAllNodesWithContentDescription("More").onFirst().performClick()
        press("Select tasks")
        compose.onNodeWithContentDescription("More actions").performClick()
        press("Select all 3")
        compose.onNodeWithContentDescription("More actions").performClick()
        press("Delete")
        waitForText("2 tasks moved to Trash")
        press("Undo")
        waitForText("Restored")
        assertEquals(
            setOf("""POST /v1/trash/restore {"kind":"task","id":"t1"}""", """POST /v1/trash/restore {"kind":"task","id":"t2"}"""),
            server.sent.drop(1).toSet(),
        )
    }

    @Test
    fun `one that can't come back says so`() {
        openTask()
        waitForText("Task moved to Trash")
        server.answers["POST /v1/trash/restore"] =
            MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"Restore the conversation first."}}""")
        press("Undo")
        waitForText("Restore the conversation first.")
    }
}
