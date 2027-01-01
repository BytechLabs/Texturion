package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskContact
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.model.TaskProfile
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.onAPhoneIn
import com.loonext.android.ui.theme.LoonextTheme
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

internal val noTaskRowActions = TaskRowActions(
    showPeople = true,
    canWrite = true,
    memberName = { null },
    onOpen = {},
    onToggleDone = { _, _ -> },
    onToggleSelected = {},
    menu = { _, _, _ -> },
)

/** The same cases as the web's `task-list.test.tsx`, over the list on its own. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class TaskListTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var now = ZonedDateTime.now()
    private val happened = mutableListOf<String>()
    private var showDone by mutableStateOf(false)

    private fun task(
        id: String, daysAway: Long? = null, street: String? = null, customer: String? = null, done: Boolean = false, people: List<String> = emptyList(),
    ) = Task(
        id = id, company_id = "c1", title = "Task $id", due_on = daysAway?.let { now.toLocalDate().plusDays(it).toString() },
        addr_street = street, contact = customer?.let { TaskContact(id = "p1", name = it) }, done = done,
        done_at = "2020-01-15T18:10:00Z".takeIf { done }, done_by_user_id = "u7".takeIf { done },
        assignee_ids = people, assignees = people.map { TaskProfile(it, "Sam Okafor") },
        created_by_user_id = "u1", created_at = "2026-01-01T00:00:00Z", updated_at = "2026-01-01T00:00:00Z",
    )

    private val route get() = arrayOf(task("a", daysAway = 0, street = "9 Mill Rd"), task("b", daysAway = 0, street = "88 Alder St"))

    private fun show(
        vararg tasks: Task,
        selection: Set<String>? = null,
        directions: Boolean = false,
        showPeople: Boolean = true,
        canWrite: Boolean = true,
        onShowAll: (() -> Unit)? = null,
        done: List<Task> = emptyList(),
    ) {
        val links = object : UriHandler {
            override fun openUri(uri: String) {
                happened += uri
            }
        }
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalUriHandler provides links) {
                    TaskList(
                        tasks = tasks.toList(),
                        now = now,
                        selection = selection,
                        directions = directions,
                        onShowAll = onShowAll,
                        showDone = showDone,
                        onShowDone = { showDone = it },
                        done = LoadState.Ready(Page(done)),
                        loadingMore = false,
                        onLoadMore = {},
                        onRetry = {},
                        actions = TaskRowActions(
                            showPeople = showPeople,
                            canWrite = canWrite,
                            memberName = { id -> "Dana Brightside".takeIf { id == "u7" } },
                            onOpen = { happened += "open ${it.id}" },
                            onToggleDone = { task, isDone -> happened += "done ${task.id} $isDone" },
                            onToggleSelected = { happened += "pick ${it.id}" },
                            menu = { _, _, _ -> },
                        ),
                    )
                }
            }
        }
    }

    private fun headings() = compose
        .onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
        .fetchSemanticsNodes()
        .map { node -> node.config[SemanticsProperties.Text].joinToString("") { it.text } }

    @Test
    fun `tasks are listed under when they happen, with who for and where`() {
        show(task("b", daysAway = 0, street = "14 Birch Lane", customer = "Maria Alvarez"), task("a", daysAway = -3), task("c"))
        assertEquals(listOf("Overdue", "Today", "No date"), headings())
        compose.onNodeWithText("Maria Alvarez, 14 Birch Lane", substring = true).assertExists()
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a phone on another clock is told whose time it is`() = onAPhoneIn("America/Vancouver") {
        now = ZonedDateTime.now(ZoneId.of("America/Toronto"))
        val nine = now.plusDays(1).withHour(9).withMinute(0)
        val visit = task("a", street = "14 Birch Lane", customer = "Maria Alvarez").copy(title = "Fit the faucet", scheduled_at = nine.toInstant().toString())
        val due = task("b", customer = "Jake Thompson").copy(title = "Order a tank", due_at = nine.withHour(14).withMinute(30).toInstant().toString())
        show(visit, due)
        assertEquals(listOf("Tomorrow"), headings())
        val sign = TimestampFormat.zoneSign(nine, "en")
        compose.onNodeWithContentDescription("9:00 AM $sign", substring = true).assertExists()
        compose.onNodeWithContentDescription("2:30 PM $sign", substring = true).assertExists()
        compose.keepPicture("tasks-elsewhere")
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `only a visit that comes too late or that the customer confirmed has a sign`() {
        now = ZonedDateTime.now(ZoneId.of("America/Toronto"))
        val nine = now.plusDays(1).withHour(9).withMinute(0)
        val visit = task("a").copy(title = "Pick up breakers", scheduled_at = nine.toInstant().toString())
        val confirmed = task("b").copy(
            title = "Seal the driveway", scheduled_at = nine.plusHours(2).toInstant().toString(), confirmed_at = now.toInstant().toString(),
        )
        val late = task("c").copy(
            title = "Replace the panel", scheduled_at = nine.plusHours(4).toInstant().toString(), due_on = now.toLocalDate().toString(),
        )
        val due = task("d").copy(title = "Furnace inspection", due_on = nine.toLocalDate().toString())
        show(visit, confirmed, late, due)
        assertEquals(listOf("Tomorrow"), headings())
        compose.onAllNodesWithContentDescription("Confirmed").assertCountEquals(1)
        compose.onAllNodesWithContentDescription("After its due date", substring = true).assertCountEquals(1)
        compose.onAllNodesWithContentDescription("Due ", substring = true).assertCountEquals(1)
        compose.keepPicture("tasks-signs")
    }

    @Test
    fun `a long group shows 20 and offers the rest`() {
        show(*Array(130) { task("$it") })
        val list = compose.onNode(hasScrollToNodeAction())
        list.performScrollToNode(hasText("Show 110 more"))
        compose.onAllNodesWithText("Task 20").assertCountEquals(0)
        compose.onNodeWithText("Show 110 more").performClick()
        list.performScrollToNode(hasText("Task 129"))
    }

    @Test
    fun `one person's day has directions`() {
        show(*route, directions = true)
        compose.onNodeWithText("Directions").performClick()
        assertTrue(happened.single(), "destination=88" in happened.single())
    }

    @Test
    fun `everyone's day has none`() {
        show(*route)
        compose.onAllNodesWithText("Directions").assertCountEquals(0)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `someone who can only look has no circle to press`() {
        showDone = true
        show(
            task("a", daysAway = 0, street = "9 Mill Rd", customer = "Maria Alvarez", people = listOf("u7")), task("b"),
            canWrite = false, done = listOf(task("c", done = true)),
        )
        compose.onAllNodesWithContentDescription("Mark done").assertCountEquals(0)
        compose.onNode(hasText("Task a")).performClick()
        assertEquals(listOf("open a"), happened)
        compose.keepPicture("tasks-to-read")
    }

    @Test
    fun `the row and its circle are two controls`() {
        show(task("a"))
        compose.onNode(hasText("Task a")).performClick()
        compose.onNodeWithContentDescription("Mark done").performClick()
        assertEquals(listOf("open a", "done a true"), happened)
    }

    @Test
    fun `a row says who has it, and nothing when nobody does`() {
        show(task("a"), task("b", people = listOf("usr_2")))
        compose.onAllNodesWithText("Assign").assertCountEquals(0)
        compose.onAllNodesWithText("Unassigned").assertCountEquals(0)
        compose.onAllNodes(hasContentDescription("Sam Okafor", substring = true)).assertCountEquals(1)
    }

    @Test
    fun `people are left out when there is only one`() {
        show(task("a", people = listOf("usr_2")), showPeople = false)
        compose.onAllNodes(hasContentDescription("Sam Okafor", substring = true)).assertCountEquals(0)
    }

    @Test
    fun `while selecting, the whole row is one check box`() {
        show(task("a"), task("b"), selection = setOf("b"))
        compose.onNode(hasText("Task b"))
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, ToggleableState.On))
        compose.onNode(hasText("Task a")).performClick()
        assertEquals(listOf("pick a"), happened)
    }

    @Test
    fun `finished tasks come on request`() {
        show(task("a"), done = listOf(task("z", daysAway = 3, done = true, people = listOf("usr_2"))))
        compose.onAllNodesWithText("Task z").assertCountEquals(0)
        compose.onNodeWithText("Show done").performClick()
        // The day it was done, and not the one it was due.
        compose.onNode(hasText("Task z") and hasContentDescription("Done ", substring = true) and hasContentDescription("2020", substring = true)).assertExists()
        // Who finished it, and not who it was given to.
        compose.onAllNodes(hasContentDescription("Done by Dana Brightside", substring = true)).assertCountEquals(1)
        compose.onAllNodes(hasContentDescription("Sam Okafor", substring = true)).assertCountEquals(0)
        compose.onNodeWithText("Hide done").performClick()
        compose.onAllNodesWithText("Task z").assertCountEquals(0)
    }

    @Test
    fun `an empty list says what to do next`() {
        show()
        compose.onNodeWithText("No open tasks.").assertExists()
    }

    @Test
    fun `a list a filter emptied offers all of it again`() {
        show(onShowAll = { happened += "all" })
        compose.onNodeWithText("No tasks match.").assertExists()
        compose.onNodeWithText("Show all tasks").performClick()
        assertEquals(listOf("all"), happened)
    }
}
