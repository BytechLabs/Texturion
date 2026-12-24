package com.loonext.android.features.tasks

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.ByteArrayOutputStream
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val CSV = "Task,Customer\r\nFit the faucet,Dana Reed"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class TaskExportTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun openMenu(role: String) {
        server.answer("GET /v1/tasks/export.csv", CSV)
        val me = previewMe().run { copy(memberships = memberships.map { it.copy(role = role) }) }
        compose.setContent {
            LoonextTheme { TasksTab(server.graph, "co_1", me, onOpenTask = {}) }
        }
        compose.onNodeWithContentDescription("More").performClick()
        waitForText("Select tasks")
    }

    private fun waitForText(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `saves the tasks on the list where the owner chooses`() {
        openMenu(MemberRole.OWNER)
        compose.onNodeWithText("Export CSV").performClick()
        val chosen = Uri.parse("content://files/tasks.csv")
        val saved = ByteArrayOutputStream()
        compose.runOnIdle {
            val screen = shadowOf(compose.activity)
            val asked = screen.nextStartedActivityForResult.intent
            assertEquals("tasks.csv", asked.getStringExtra(Intent.EXTRA_TITLE))
            shadowOf(compose.activity.contentResolver).registerOutputStream(chosen, saved)
            screen.receiveResult(asked, Activity.RESULT_OK, Intent().setData(chosen))
        }
        waitForText("Tasks exported.")
        assertEquals(CSV, saved.toString().removePrefix("\uFEFF"))
        assertEquals(
            listOf("GET /v1/tasks/export.csv?status=open&assigned_user_id=all&limit=100&lang=en"),
            server.asked.filter { "export" in it },
        )
    }

    @Test
    fun `a member has no export, because a task names a customer`() {
        openMenu(MemberRole.MEMBER)
        compose.onAllNodesWithText("Export CSV").assertCountEquals(0)
    }
}
