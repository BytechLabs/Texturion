package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Duration
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1200dp")
class TrashScreenTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun row(kind: String, id: String, left: Duration, details: String) =
        """{"id":"$id","kind":"$kind","deleted_at":"2026-07-01T09:00:00Z","deleted_by_user_id":"u-sam",
            "purge_after":"${Instant.now().plus(left)}","$kind":$details}"""

    @Before
    fun trash() {
        val rows = listOf(
            row("conversation", "c1", Duration.ofDays(20), """{"contact_name":"Dana Whitcomb","message_count":12}"""),
            row(
                "message", "m1", Duration.ofHours(3),
                """{"contact_phone":"+14165550134","direction":"inbound","snippet":"See you Tuesday",
                    "linked_tasks":[{"id":"t1","number":7,"trashed":true,"title":"Replace the tap"}]}""",
            ),
            row(
                "file", "f1", Duration.ofDays(10),
                """{"contact_name":"Priya Nair","file_name":"IMG_4021.jpg","content_type":"image/jpeg"}""",
            ),
            row(
                "task", "t9", Duration.ofDays(29),
                """{"contact_name":"Maria Alvarez","number":9,"title":"Service the furnace","later":2,
                    "scheduled_at":"${Instant.now().plus(Duration.ofDays(3))}"}""",
            ),
        )
        server.answer("GET /v1/trash", """{"data":[${rows.joinToString()}],"next_cursor":null}""")
        server.answer("GET /v1/trash/file/f1/url", """{"url":"https://files.example/f1","expires_at":"2026-07-01T09:05:00Z"}""")
        server.answer(
            "GET /v1/members",
            """{"data":[{"id":"m2","user_id":"u-sam","role":"member","display_name":"Sam Okafor",
                "created_at":"2026-01-01T00:00:00Z"}],"next_cursor":null}""",
        )
        server.answer("POST /v1/trash/restore", """{"kind":"message","id":"m1"}""")
        server.answer("DELETE /v1/trash/message/m1", "{}")
        compose.setContent { LoonextTheme { TrashScreen(server.graph, "co_1", "u-me") } }
        waitFor("Dana Whitcomb")
    }

    private fun count(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    private fun waitFor(text: String) = compose.waitUntil(30_000) { compose.waitForIdle(); count(text) > 0 }

    /** A sheet slides in, and who deleted something is loaded, so neither is there at once. */
    private fun waitToSee(what: SemanticsMatcher) =
        compose.waitUntil(10_000) { compose.waitForIdle(); compose.onNode(what).isDisplayed() }

    private fun press(text: String) {
        compose.onNode(hasText(text, substring = true) and hasClickAction()).performClick()
        compose.waitForIdle()
    }

    @Test
    fun `rows have no buttons, and only one about to go has a sign`() {
        assertEquals(0, count("Restore"))
        assertEquals(0, count("Delete forever"))
        assertEquals(1, count("20 days left"))
        assertEquals(1, count("Erased within a day"))
    }

    @Test
    fun `pressing a row opens what it was, and restoring closes it`() {
        press("(416) 555-0134")
        waitFor("Includes the task \u201CReplace the tap\u201D")
        // On the row and in the sheet.
        assertEquals(2, count("Erased within a day"))
        waitToSee(hasContentDescription("by Sam Okafor", substring = true))
        press("Restore")
        waitFor("Restored")
        assertTrue(server.sent.single().contains("m1"))
        assertEquals(0, count("See you Tuesday"))
        waitToSee(hasText("Dana Whitcomb"))
    }

    @Test
    fun `a photo is named by its customer, and one that can't be shown takes no room`() {
        assertEquals(0, count("IMG_4021.jpg"))
        press("Priya Nair")
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithContentDescription("Photo").fetchSemanticsNodes().size == 1
        }
        compose.onAllNodesWithText("Priya Nair").assertCountEquals(2)
        waitToSee(hasText("Restore"))
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-xhdpi")
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a task goes by its name, and its customer is asked about once it is back`() {
        server.answer(
            "POST /v1/trash/restore",
            """{"kind":"task","id":"t9","offers":[{"id":"s1","task_id":"t9","conversation_id":"c9","body":"You're booked.","recipient":"Maria"}]}""",
        )
        compose.keepPicture("a task in the Trash")
        press("Service the furnace")
        waitFor("Includes the 2 after it")
        assertEquals(1, count("Booked "))
        waitToSee(hasContentDescription("by Sam Okafor", substring = true))
        compose.keepPicture("a deleted task")
        press("Restore")
        waitFor("Restored")
        assertEquals(listOf("Maria"), server.graph.textQuestion.offers.map { it.recipient })
        assertTrue(server.sent.single().contains(""""kind":"task","id":"t9""""))
        assertEquals(0, count("Service the furnace"))
    }

    @Test
    fun `delete forever takes the sheet's place and asks first`() {
        press("(416) 555-0134")
        press("Delete forever")
        waitFor("Delete this forever?")
        assertEquals(0, count("Replace the tap"))
        assertEquals(1, count("This message from (416) 555-0134 can't be brought back."))
        assertTrue(server.sent.isEmpty())
        press("Delete forever")
        waitFor("Deleted forever")
        assertEquals(0, count("See you Tuesday"))
    }
}
