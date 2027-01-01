package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Task
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.OffsetDateTime
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class TaskRecordMenuTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var assigned: String? = null
    private var deleted: String? = null

    private fun show(dueOn: String? = null, scheduledAt: String? = null, canWrite: Boolean = true) {
        server.task = TaskTestServer.task("Fix the sink")
        compose.setContent {
            LoonextTheme {
                TaskRecordMenu(
                    task = Task(
                        id = "t1", company_id = "co_1", title = "Fix the sink", due_on = dueOn, scheduled_at = scheduledAt,
                        created_by_user_id = "usr_1", created_at = "2026-01-01T00:00:00Z", updated_at = "2026-01-01T00:00:00Z",
                    ),
                    expanded = true,
                    onDismiss = {},
                    canDelete = true,
                    canWrite = canWrite,
                    graph = server.graph,
                    companyId = "co_1",
                    onToggleDone = { _, _ -> },
                    onAssign = { assigned = it.id },
                    onOpen = {},
                    onDelete = { deleted = it.id },
                    onChanged = {},
                    onMessage = {},
                )
            }
        }
    }

    private fun sentAfterPressing(choice: String): String {
        compose.onNodeWithText("Due date").performClick()
        compose.onNodeWithText(choice).performClick()
        compose.waitUntil(10_000) {
            ShadowLooper.idleMainLooper()
            server.sent.isNotEmpty()
        }
        return server.sent.single()
    }

    @Test
    fun `late work moves to today in one press, with no time added`() {
        show(dueOn = LocalDate.now().minusDays(5).toString())
        assertEquals("""PATCH /v1/tasks/t1 {"due_on":"${LocalDate.now()}"}""", sentAfterPressing("Today"))
    }

    @Test
    fun `a due date can be taken off`() {
        show(dueOn = LocalDate.now().toString())
        assertEquals("""PATCH /v1/tasks/t1 {"due_at":null}""", sentAfterPressing("Remove date"))
    }

    @Test
    fun `a task with a visit still to come has no due date to move`() {
        show(scheduledAt = OffsetDateTime.now().plusDays(1).toString())
        compose.onNodeWithText("Delete task").assertIsDisplayed()
        compose.onAllNodesWithText("Due date").assertCountEquals(0)
    }

    @Test
    fun `someone who can only look has no due date to move`() {
        show(dueOn = LocalDate.now().toString(), canWrite = false)
        compose.onAllNodesWithText("Due date").assertCountEquals(0)
    }

    @Test
    fun `deleting asks nothing here, the list does it`() {
        show()
        compose.onNodeWithText("Delete task").performClick()
        assertEquals("t1", deleted)
        assertEquals(emptyList<String>(), server.sent)
    }

    @Test
    fun `people are given a task from its menu`() {
        show()
        compose.onNodeWithText("Assign people…").performClick()
        assertEquals("t1", assigned)
    }
}
