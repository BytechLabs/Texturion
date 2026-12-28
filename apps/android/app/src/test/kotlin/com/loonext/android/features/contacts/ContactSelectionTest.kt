package com.loonext.android.features.contacts

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val WAIT_MS = 10_000L

/** Several contacts at once: hold one to pick it, tap the others, then tag, merge or delete them all. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h1400dp-xhdpi")
class ContactSelectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun person(id: String, name: String) =
        """{"id":"$id","phone_e164":"+1415555010$id","name":"$name","tags":[],""" +
            """"created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""

    private fun applied(vararg ids: String) =
        """{"applied":[${ids.joinToString(",") { """{"id":"$it","previous":{}}""" }}],"failed":[]}"""

    private fun open() {
        server.answer(
            "GET /v1/contacts",
            """{"data":[${person("1", "Dana Whitcomb")},${person("2", "Priya Nair")},${person("3", "Sam Okafor")}],"next_cursor":null}""",
        )
        server.answer("GET /v1/tags", """{"data":[{"id":"tag_1","name":"VIP","color":null}],"next_cursor":null}""")
        compose.setContent {
            LoonextTheme {
                Box(Modifier.size(390.dp, 1400.dp)) {
                    ContactsTab(graph = server.graph, companyId = "co_1", me = previewMe())
                }
            }
        }
        waitFor("Dana Whitcomb")
    }

    private fun waitFor(text: String) =
        compose.waitUntilAtLeastOneExists(hasText(text, substring = true), WAIT_MS)

    private fun pick(first: String, vararg others: String) {
        compose.onNodeWithText(first).performTouchInput { longClick(topCenter + Offset(0f, 8f)) }
        others.forEach { compose.onNodeWithText(it).performClick() }
        waitFor("${others.size + 1} selected")
    }

    private fun changes() = server.sent.filter { "/v1/contacts" in it }

    @Test
    fun `a tag goes on every picked contact and undo takes it off only the ones it changed`() {
        open()
        pick("Dana Whitcomb", "Priya Nair")
        server.answer("POST /v1/contacts/bulk", applied("2"))

        // The tags load after the contacts.
        waitFor("Tags")
        compose.onNodeWithText("Tags").performClick()
        waitFor("VIP")
        compose.onNodeWithText("VIP").performClick()

        waitFor("VIP added to 1 contact.")
        assertEquals(
            listOf("""POST /v1/contacts/bulk {"action":"add_tag","ids":["1","2"],"tag_id":"tag_1"}"""),
            changes(),
        )
        compose.onNodeWithText("Undo").performClick()
        compose.waitUntil(WAIT_MS) { changes().size == 2 }
        assertEquals("""POST /v1/contacts/bulk {"action":"remove_tag","ids":["2"],"tag_id":"tag_1"}""", changes().last())
    }

    @Test
    fun `deleting asks first and undo brings every contact back`() {
        open()
        pick("Dana Whitcomb", "Priya Nair", "Sam Okafor")
        server.answer("POST /v1/contacts/bulk", applied("1", "2", "3"))

        compose.onNodeWithContentDescription("More actions").performClick()
        compose.onNodeWithText("Merge").assertDoesNotExist()
        compose.onNodeWithText("Delete").performClick()
        waitFor("Delete 3 contacts?")
        assertEquals(emptyList<String>(), changes())
        compose.onAllNodesWithText("Delete").onLast().performClick()

        waitFor("3 contacts moved to Trash")
        compose.onNodeWithText("Undo").performClick()
        compose.waitUntil(WAIT_MS) { server.sent.count { it.startsWith("POST /v1/trash/restore") } == 3 }
    }

    @Test
    fun `two picked contacts can be merged`() {
        open()
        pick("Dana Whitcomb", "Priya Nair")
        server.answer("POST /v1/contacts/2/merge", """{"merged":true}""")

        compose.onNodeWithContentDescription("More actions").performClick()
        compose.onNodeWithText("Merge").performClick()
        waitFor("Which one do you want to keep?")
        compose.onAllNodesWithText("Merge").onLast().performClick()

        waitFor("Merged.")
        assertEquals(listOf("""POST /v1/contacts/2/merge {"into_contact_id":"1"}"""), changes())
    }

    @Test
    fun `the menu starts picking with nobody picked`() {
        open()
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNodeWithText("Select").performClick()
        waitFor("0 selected")
        compose.onNodeWithText("Dana Whitcomb").performClick()
        waitFor("1 selected")
        // Letting go of the last one leaves the boxes where they are.
        compose.onNodeWithText("Dana Whitcomb").performClick()
        waitFor("0 selected")
    }

    @Test
    fun `one picked contact keeps its own menu`() {
        open()
        pick("Dana Whitcomb")

        compose.onNodeWithContentDescription("More actions for Dana Whitcomb").performClick()
        waitFor("Stop texting them")
        compose.onNodeWithText("Merge").assertDoesNotExist()
        compose.onNodeWithText("Select all 3").performClick()
        waitFor("3 selected")
    }

    @Test
    fun `a long export is one file with one header row`() {
        server.answer("GET /v1/contacts/export", "name,phone\r\nDana,+14155550101")
        val ids = List(201) { "$it" }

        val file = runBlocking { ContactMutations(server.graph.api, "").exportPicked("co_1", ids) }

        assertEquals("name,phone\r\nDana,+14155550101\r\nDana,+14155550101", file)
        assertTrue(server.sent.isEmpty())
    }

    @Test
    fun `an export keeps the search, the tag and the custom field of the list`() {
        server.answer("GET /v1/contacts/export", "name,phone")

        runBlocking { ContactMutations(server.graph.api, "").exportCsv("co_1", "smith", "tag_1", "system" to "Oil") }

        assertEquals(
            listOf("GET /v1/contacts/export?q=smith&tag_id=tag_1&field=system&value=Oil"),
            server.asked.filter { "/export" in it },
        )
    }
}
