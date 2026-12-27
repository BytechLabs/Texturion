package com.loonext.android.features.tasks

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.model.BulkAppliedRow
import com.loonext.android.core.model.BulkTasksResult
import com.loonext.android.core.model.Task
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class TaskBulkBarTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun task(id: String, done: Boolean) = Task(
        id = id,
        company_id = "co_1",
        title = "Fit the faucet",
        created_by_user_id = "usr_1",
        done = done,
        created_at = "2026-07-01T00:00:00Z",
        updated_at = "2026-07-01T00:00:00Z",
    )

    @Test
    fun `mark not done is offered only when a done task is picked`() {
        val open = task("t1", done = false)
        var picked by mutableStateOf(listOf(open))
        val changes = mutableListOf<BulkTaskChange>()
        compose.setContent {
            LoonextTheme {
                Box {
                    TaskBulkBar(
                        picked = picked,
                        openTasks = listOf(open),
                        people = null,
                        meUserId = "usr_1",
                        canDelete = true,
                        saving = false,
                        loadTags = { emptyList() },
                        onSelectAll = {},
                        onLeave = {},
                        onChange = { changes += it },
                        onHeight = {},
                    )
                }
            }
        }

        compose.onNodeWithContentDescription("More actions").performClick()
        compose.onNodeWithText("Set priority").assertIsDisplayed()
        compose.onNodeWithText("Mark not done").assertDoesNotExist()

        picked = listOf(open, task("t2", done = true))
        compose.onNodeWithText("Mark not done").performClick()
        assertEquals(listOf(BulkTaskChange("mark_undone")), changes)
    }

    @Test
    fun `deleting several says how many customers are told`() {
        fun said(told: Int) = bulkTaskMessage(
            BulkTaskChange("delete"),
            BulkTasksResult(matched = 2, applied = listOf(BulkAppliedRow("t1"), BulkAppliedRow("t2")), customers_told = told),
            "en",
        )
        assertEquals("2 tasks moved to Trash", said(0))
        assertEquals("2 tasks moved to Trash. A text will tell the customer that their visit is canceled.", said(1))
        assertEquals("2 tasks moved to Trash. A text will tell 2 customers that their visit is canceled.", said(2))
    }
}
