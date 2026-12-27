package com.loonext.android.features.foryou

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val WAIT_MS = 10_000L
private const val TITLE = "Fit new kitchen faucet"
private const val PLACE = "Maria Alvarez, 88 Alder St"

private const val ONE_TASK = """{"my_tasks":[{"task_id":"t1","title":"$TITLE","message_id":null,"due_on":"2020-01-06",
  "overdue":true,"customer":"Maria Alvarez","address":"88 Alder St","teammate_visit":null}]}"""

/** My tasks on For you can be ticked off there, as on the website. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h1400dp-xhdpi")
class ForYouTasksTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened: String? = null

    private fun open() {
        server.answer("GET /v1/for-you", ONE_TASK)
        compose.setContent {
            LoonextTheme {
                Box(Modifier.size(390.dp, 1400.dp)) {
                    ForYouTab(
                        graph = server.graph,
                        companyId = "co_1",
                        me = previewMe(),
                        onOpenTask = { opened = it },
                        onOpenContacts = {},
                        onOpenSettings = {},
                        onOpenLeadSources = {},
                        onOpenUnanswered = {},
                    )
                }
            }
        }
        waitFor(TITLE)
    }

    private fun waitFor(text: String) = compose.waitUntilAtLeastOneExists(hasText(text), WAIT_MS)

    private fun changes() = server.sent.filter { "/v1/tasks/" in it }

    @Test
    fun `a task says when, who for and where, and opens`() {
        open()
        compose.onNodeWithContentDescription("Overdue since", substring = true).assertExists()
        compose.onNodeWithText(PLACE).assertExists()
        compose.onNodeWithText(TITLE).performClick()
        assertEquals("t1", opened)
    }

    @Test
    fun `ticking it off takes it away, and undo brings it back`() {
        open()
        server.answer("GET /v1/for-you", "{}")
        compose.onNodeWithContentDescription("Mark done").performClick()
        compose.waitUntilDoesNotExist(hasText(TITLE), WAIT_MS)
        waitFor("Undo")
        assertEquals(listOf("""PATCH /v1/tasks/t1 {"done":true}"""), changes())

        server.answer("GET /v1/for-you", ONE_TASK)
        compose.onNodeWithText("Undo").performClick()
        waitFor(TITLE)
        assertEquals("""PATCH /v1/tasks/t1 {"done":false}""", changes().last())
        assertEquals(null, opened)
    }

    @Test
    fun `a tick that can't be saved puts the task back and says why`() {
        open()
        server.refusal = MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"You can't change this task."}}""")
        compose.onNodeWithContentDescription("Mark done").performClick()
        waitFor("You can't change this task.")
        waitFor(TITLE)
    }

    @Test
    fun `an answer about spam that can't be saved says why`() {
        server.answer(
            "GET /v1/spam-review",
            """{"data":[{"conversation_id":"c7","contact":{"id":"p7","name":"Dana Whitcomb","phone_e164":"+14165550134"},
               "marked_at":"2026-12-20T14:00:00Z","inbound_since":3,"last_inbound_at":"2026-12-26T14:00:00Z"}]}""",
        )
        open()
        waitFor("Not spam")
        server.refusal = MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"You can't change this conversation."}}""")
        compose.onNodeWithText("Not spam").performClick()
        waitFor("You can't change this conversation.")
    }
}
