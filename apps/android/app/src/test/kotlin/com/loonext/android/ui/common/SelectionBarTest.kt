package com.loonext.android.ui.common

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasTextExactly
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
import com.loonext.android.features.contacts.ContactsTab
import com.loonext.android.features.inbox.InboxTab
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.tasks.TasksTab
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val WAIT_MS = 10_000L
private const val NEW_TEXT = "New conversation"
private val PEOPLE = listOf(
    "Ana Castillo", "Ben Osei", "Dana Whitcomb", "Eli Park", "Grace Lin", "Hugo Marsh",
    "Ines Duarte", "Jo Kaplan", "Lena Fox", "Marcus Bell", "Nora Quinn", "Priya Nair",
)

/** Picking the first row of a list moves none of them, and the bar then has the only main action. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class SelectionBarTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun rows(row: (index: Int, name: String) -> String) =
        """{"data":[${PEOPLE.mapIndexed(row).joinToString(",")}],"next_cursor":null}"""

    private fun phone(index: Int) = "+141555501${10 + index}"

    private fun show(tab: ShellTab, content: @Composable (Modifier) -> Unit) = compose.setContent {
        LoonextTheme {
            MainShell(
                counts = ShellCounts(),
                unreadNotifications = 0,
                tab = tab,
                onTabChange = {},
                onCompose = {},
                onOpenAccountSheet = {},
                floatingAction = if (tab == ShellTab.Inbox) {
                    { MainActionButton(Icons.Outlined.Edit, NEW_TEXT, {}) }
                } else {
                    null
                },
            ) { shown, modifier -> if (shown == tab) content(modifier) }
        }
    }

    private fun waitFor(text: String) = compose.waitUntilAtLeastOneExists(hasText(text), WAIT_MS)

    private fun bounds(text: String): Rect = compose.onNodeWithText(text).fetchSemanticsNode().boundsInRoot

    private fun hold(text: String) =
        compose.onNodeWithText(text).performTouchInput { longClick(topCenter + Offset(0f, 8f)) }

    private fun assertOneRow(count: String, main: String, more: String) {
        // Tags is offered once the workspace's tags have loaded, which can be after the list.
        compose.waitUntilExactlyOneExists(hasTextExactly(main), WAIT_MS)
        val leave = compose.onNodeWithContentDescription("Clear selection").fetchSemanticsNode().boundsInRoot
        val menu = compose.onNodeWithContentDescription(more).fetchSemanticsNode().boundsInRoot
        val button = compose.onNode(hasTextExactly(main)).fetchSemanticsNode().boundsInRoot
        val row = listOf(leave, bounds(count), button, menu)
        row.forEach { assertEquals("$count $main", leave.center.y, it.center.y, 2f) }
        assertEquals("in reading order", row.sortedBy { it.left }, row)
    }

    private fun assertNothingMoves(first: String, second: String, count: String, pick: () -> Unit) {
        waitFor(first)
        compose.waitForIdle()
        val before = listOf(bounds(first), bounds(second))
        pick()
        waitFor(count)
        compose.waitForIdle()
        assertEquals(before, listOf(bounds(first), bounds(second)))
        assertTrue("$count is above the list", bounds(count).top > bounds(second).bottom)
        compose.onNodeWithText(count).assertIsDisplayed()
    }

    @Test
    fun `picking a contact leaves the list where it was`() {
        server.answer("GET /v1/contacts", rows { index, name ->
            """{"id":"$index","phone_e164":"${phone(index)}","name":"$name","tags":[],""" +
                """"created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""
        })
        server.answer("GET /v1/tags", """{"data":[{"id":"tag_1","name":"VIP","color":null}],"next_cursor":null}""")
        show(ShellTab.Contacts) { ContactsTab(server.graph, "co_1", me = previewMe(), modifier = it) }

        assertNothingMoves(PEOPLE[0], PEOPLE[3], "1 selected") { hold(PEOPLE[1]) }
        assertOneRow("1 selected", "Tags", "More actions for ${PEOPLE[1]}")
        compose.onNodeWithContentDescription("New contact").assertDoesNotExist()
    }

    @Test
    fun `picking a conversation leaves the list where it was`() {
        server.answer("GET /v1/conversations", rows { index, name ->
            """{"id":"c$index","company_id":"co_1","contact_id":"p$index","phone_number_id":"n1","status":"open",""" +
                """"is_spam":false,"last_message_at":"2026-07-15T12:00:00Z","created_at":"2026-06-02T12:00:00Z",""" +
                """"updated_at":"2026-07-15T12:00:00Z","contact":{"id":"p$index","name":"$name",""" +
                """"phone_e164":"${phone(index)}"},"tags":[],"unread":false,"last_message":{"id":"m$index",""" +
                """"direction":"inbound","body":"Can you come by Tuesday?","created_at":"2026-07-15T12:00:00Z",""" +
                """"has_attachments":false}}"""
        })
        show(ShellTab.Inbox) {
            InboxTab(
                graph = server.graph,
                companyId = "co_1",
                me = previewMe(),
                destination = null,
                onDestinationConsumed = {},
                onOpenThread = { _, _, _ -> },
                onOpenTask = {},
                onComposeNew = {}, onOpenContact = {},
                onOpenTeam = {},
                modifier = it,
            )
        }

        // Both come after the list and stand above it.
        waitFor("Next: Send your first reply")
        waitFor("Pinned")
        val aside = listOf(NEW_TEXT, "Search", "Display options: Preview")
        aside.forEach { compose.onNodeWithContentDescription(it).assertIsDisplayed() }
        assertNothingMoves(PEOPLE[0], PEOPLE[2], "1 selected") { hold(PEOPLE[1]) }
        assertOneRow("1 selected", "Close", "More actions for ${PEOPLE[1]}")
        aside.forEach { compose.onNodeWithContentDescription(it).assertDoesNotExist() }
        compose.onNodeWithContentDescription("More actions for ${PEOPLE[1]}").performClick()
        compose.onNodeWithText("Mark unread").assertIsDisplayed()
        // The status filter's own, and none in the menu.
        compose.onAllNodesWithText("Open").assertCountEquals(1)
        compose.onNodeWithContentDescription("Clear selection").performClick()
        compose.waitForIdle()
        aside.forEach { compose.onNodeWithContentDescription(it).assertIsDisplayed() }
    }

    @Test
    fun `selecting tasks leaves the search, the filters and the list where they were`() {
        server.answer("GET /v1/tasks", rows { index, name ->
            """{"id":"t$index","company_id":"co_1","title":"Visit $name","done":false,""" +
                """"created_by_user_id":"usr_1","created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""
        })
        server.answer("GET /v1/tags", """{"data":[],"next_cursor":null}""")
        show(ShellTab.Tasks) { TasksTab(server.graph, "co_1", previewMe(), onOpenTask = {}, modifier = it) }

        assertNothingMoves("Visit ${PEOPLE[0]}", "Visit ${PEOPLE[3]}", "0 selected") {
            compose.onAllNodesWithContentDescription("More").onFirst().performClick()
            waitFor("Select tasks")
            compose.onNodeWithText("Select tasks").performClick()
        }
        assertOneRow("0 selected", "Mark done", "More actions")
        compose.onNodeWithContentDescription("New task").assertDoesNotExist()
        compose.onNodeWithContentDescription("Planner").assertDoesNotExist()
        // The tab, and no menu in the header.
        compose.onAllNodesWithContentDescription("More").assertCountEquals(1)
    }
}
