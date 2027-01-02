package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class NoticeOpensPlannerTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var start by mutableStateOf<TasksStart?>(null)
    private var links by mutableIntStateOf(0)

    private fun open(next: TasksStart?) = compose.runOnIdle {
        links++
        start = next
    }

    private fun waitForPlanner(isOpen: Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithContentDescription("Back").fetchSemanticsNodes().isNotEmpty() == isOpen
    }

    private fun waitForAsked(part: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        server.asked.any { part in it }
    }

    @Test
    fun `a notice opens the planner on its day, and the next one closes it`() {
        compose.setContent {
            LoonextTheme {
                TasksTab(
                    server.graph, "co_1", previewMe(), onOpenTask = {},
                    startWith = start, onStarted = { start = null }, linksOpened = links,
                )
            }
        }
        open(TasksStart.Planner(LocalDate.parse("2031-03-19")))
        waitForPlanner(isOpen = true)
        waitForAsked("/v1/planner?")
        assertTrue(server.asked.toString(), server.asked.filter { "/v1/planner?" in it }.all { "2031-03-17" in it })

        open(TasksStart.Of(ASSIGNEE_ME))
        waitForPlanner(isOpen = false)
        waitForAsked("assigned_user_id=me")

        compose.onNodeWithContentDescription("Planner").performClick()
        waitForPlanner(isOpen = true)
        open(null)
        waitForPlanner(isOpen = false)
    }
}
