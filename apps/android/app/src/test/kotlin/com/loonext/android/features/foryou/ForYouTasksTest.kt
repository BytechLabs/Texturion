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
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.ZonedDateTime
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
    private var switchedTo: String? = null
    private var asked: String? = null

    private fun open(day: String = ONE_TASK, until: String = TITLE) {
        server.answer("GET /v1/for-you", day)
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
                        onOpenTasks = {},
                        onSwitchWorkspace = { switchedTo = it },
                        onAskForPayment = { conversationId, _ -> asked = conversationId },
                    )
                }
            }
        }
        waitFor(until)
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

    private fun waiting(id: String) =
        """{"conversation_id":"$id","status":"open","contact":{"id":"p1","name":"Maria Alvarez","phone_e164":"+14155560111"},"last_message_at":"2026-01-05T09:00:00Z",
            "last_message":{"id":"m1","direction":"inbound","body":"2","created_at":"2026-01-05T09:00:00Z","has_attachments":false}}"""

    @Test
    fun `the time a customer picked is read with the page, once`() {
        val nine = ZonedDateTime.now().plusDays(1).withHour(9).withMinute(0).toInstant()
        server.answer(
            "GET /v1/visit-offers",
            """{"offers":[{"id":"o1","task_id":"t2","conversation_id":"c1","picked":1,"times":[{"starts_at":"$nine","ends_at":"$nine"}]}]}""",
        )
        open("""{"waiting_on_you":[${waiting("c1")}]}""", until = "They picked tomorrow 9 AM, not booked yet")
        assertEquals(listOf("GET /v1/visit-offers"), server.asked.filter { "visit-offers" in it })
    }

    @Test
    fun `without the offered times a customer's text stands as it was`() {
        server.answers["GET /v1/visit-offers"] = MockResponse(code = 404, body = """{"error":{"code":"not_found","message":"Not found."}}""")
        open("""{"waiting_on_you":[${waiting("c1")}]}""", until = "Maria Alvarez")
        waitFor("2")
        compose.waitUntil(WAIT_MS) { compose.waitForIdle(); server.asked.any { "visit-offers" in it } }
        compose.onNodeWithText("Not found", substring = true).assertDoesNotExist()
    }

    @Test
    fun `an invite from another business is accepted here and opens it`() {
        server.answer(
            "GET /v1/invites/mine",
            """{"data":[{"id":"i1","company_id":"co_2","invited_by":"u9","email":"sam@example.test","role":"member",
                "expires_at":"2020-01-01T00:00:00Z","created_at":"2020-01-01T00:00:00Z","company_name":"Pine Plumbing"}]}""",
        )
        open()
        waitFor("Join Pine Plumbing")
        compose.onNodeWithText("Join Pine Plumbing").performClick()
        // Nothing answers the accept yet, so it has to say so and stay.
        compose.waitUntil(WAIT_MS) { compose.waitForIdle(); server.sent.any { "invites/accept" in it } }
        waitFor("Join Pine Plumbing")
        assertEquals(null, switchedTo)

        server.answer(
            "POST /v1/invites/accept",
            """{"id":"m9","user_id":"u1","role":"member","created_at":"2020-01-01T00:00:00Z","company_id":"co_2"}""",
        )
        compose.onNodeWithText("Join Pine Plumbing").performClick()
        compose.waitUntil(WAIT_MS) { compose.waitForIdle(); switchedTo == "co_2" }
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
        // The task is back on the screen before its change is sent.
        compose.waitUntil(WAIT_MS) { compose.waitForIdle(); changes().size == 2 }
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
        waitFor("Marked spam, still texting")
        compose.onNodeWithText("Marked spam, still texting").performClick()
        waitFor("Dana Whitcomb")
        compose.onNodeWithText("Dana Whitcomb").performClick()
        server.refusal = MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"You can't change this conversation."}}""")
        compose.onNodeWithText("Not spam").performClick()
        waitFor("You can't change this conversation.")
    }

    private fun workToBill(isReady: Boolean) {
        server.answer(
            "GET /v1/payment-requests",
            """{"data":[],"total":0,"totals":[],"to_bill":[{"quote_id":"q1","conversation_id":"c3","amount_cents":120000,
                "currency":"cad","description":"Replace the panel","can_ask":true,"contact":{"name":"Rita Long","phone_e164":"+14155550166"}}]}""",
        )
        server.answer(
            "GET /v1/payments/account",
            """{"connected":$isReady,"readiness":"${if (isReady) "ready" else "not_connected"}","currency":"cad","charges_enabled":$isReady}""",
        )
        open()
        compose.waitUntil(WAIT_MS) { compose.waitForIdle(); server.graph.storeCache.flowOf<Any>(CacheKeys.payoutAccount("co_1")).value != null }
        waitFor("Money you're owed")
        compose.onNodeWithText("Money you're owed").performClick()
        waitFor("Rita Long")
        compose.onNodeWithText("Rita Long").performClick()
        waitFor("Paid in cash")
    }

    @Test
    fun `finished work is asked for from its row`() {
        workToBill(isReady = true)
        waitFor("Ask for payment")
        compose.onNodeWithText("Ask for payment").performClick()
        assertEquals("c3", asked)
    }

    @Test
    fun `without card payments nobody can be asked, so only paid or left is there`() {
        workToBill(isReady = false)
        compose.onNodeWithText("Nothing left to bill").assertExists()
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
    }
}
