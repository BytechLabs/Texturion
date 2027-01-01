package com.loonext.android.features.settings

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class WorkspaceExportCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun open() {
        compose.onNodeWithText("Export your data").performClick()
        compose.waitForIdle()
    }

    private fun show() {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = MemberRole.ADMIN,
            showMessage = {},
        )
        compose.setContent { LoonextTheme { Column { WorkspaceExportRow(scope) } } }
    }

    private fun answer(vararg rows: String) =
        server.answer("GET /v1/exports", """{"data":[${rows.joinToString(",")}],"next_cursor":null}""")

    private fun row(status: String, files: String = "") =
        """{"id":"e1","status":"$status","requested_at":"2026-12-03T16:00:00Z",
           "completed_at":"2026-12-03T16:00:09Z","expires_at":"2026-12-10T16:00:09Z","files":[$files]}"""

    private fun file(number: Int, bytes: Long) =
        """{"name":"$number.zip","url":"https://files.test/$number","size_bytes":$bytes}"""

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    private fun nextOpened(): Intent {
        val app = shadowOf(compose.activity.application)
        compose.waitUntil(30_000) { compose.waitForIdle(); app.peekNextStartedActivity() != null }
        return app.nextStartedActivity
    }

    @Test
    fun `one tap makes the zip and one more opens it`() {
        answer()
        server.answer("POST /v1/exports", """{"export_id":"e1","already_building":false}""")
        show()
        compose.waitUntil(10_000) { compose.waitForIdle(); "GET /v1/exports?kind=workspace" in server.asked }
        open()
        compose.onNodeWithText("One zip file", substring = true).assertIsDisplayed()

        answer(row("running"))
        compose.onNodeWithText("Start the export").performClick()
        waitFor("Putting it together. We'll email you when it's ready.")
        assertEquals(listOf("POST /v1/exports {}"), server.sent.toList())

        answer(row("ready", file(1, 48_000_000)))
        // Past the card's pause between two looks, which waitUntil walks a frame at a time.
        compose.mainClock.advanceTimeBy(3_000)
        waitFor("Made on Dec 3, 2026. We delete it on Dec 10, 2026.")
        open()
        compose.onNodeWithText("One zip file", substring = true).assertDoesNotExist()
        server.answer("GET /v1/exports/e1", row("ready", file(7, 48_000_000)))
        compose.onNodeWithText("Download (46 MB)").performClick()
        val opened = nextOpened()
        assertEquals(Intent.ACTION_VIEW, opened.action)
        assertEquals("https://files.test/7", opened.dataString)
    }

    @Test
    fun `a workspace too big for one zip has a button for each part`() {
        val both = row("ready", listOf(file(1, 1_000_000_000), file(2, 400)).joinToString(","))
        answer(both)
        server.answer("GET /v1/exports/e1", both)
        show()
        waitFor("Made on Dec 3, 2026. We delete it on Dec 10, 2026.")
        open()
        compose.onNodeWithText("Download 1 of 2 (954 MB)").assertIsDisplayed()
        compose.onNodeWithText("Download 2 of 2 (400 B)").performClick()
        assertEquals("https://files.test/2", nextOpened().dataString)
    }

    @Test
    fun `a new one is made beside a finished one`() {
        answer(row("ready", file(1, 48_000_000)))
        server.answer("POST /v1/exports", """{"export_id":"e2","already_building":false}""")
        show()
        waitFor("Made on Dec 3, 2026. We delete it on Dec 10, 2026.")
        open()
        answer(row("running"))
        compose.onNodeWithText("Make a new export").performClick()
        waitFor("Putting it together. We'll email you when it's ready.")
        assertEquals(listOf("POST /v1/exports {}"), server.sent.toList())
    }

    @Test
    fun `a failed export says so and can be tried again`() {
        answer(row("failed"))
        show()
        waitFor("The last export didn't finish. Try again.")
        open()
        compose.onNodeWithText("Start the export").assertIsDisplayed()
    }
}
