package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class AuditLogSectionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun show(rows: String, nextCursor: String? = null) {
        val next = if (nextCursor == null) "null" else "\"$nextCursor\""
        server.answer("GET /v1/audit-log", """{"data":[$rows],"next_cursor":$next}""")
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column { AuditLogSection(scope) } }
        }
    }

    private fun waitForText(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    private fun lastRequest() = server.asked.last { it.startsWith("GET /v1/audit-log") }

    @Test
    fun `shows the server's sentence and adds older changes under it`() {
        show(REMOVED, nextCursor = "2026-12-01|a1")
        waitForText("Sam removed Dana Lee from the workspace")

        server.answer("GET /v1/audit-log", """{"data":[$RENAMED],"next_cursor":null}""")
        compose.onNodeWithText("Show older").performClick()
        waitForText("Sam changed the workspace name to Harbour Painting")
        compose.onNodeWithText("Sam removed Dana Lee from the workspace").assertIsDisplayed()
        compose.waitUntil(5_000) { compose.onAllNodesWithText("Show older").fetchSemanticsNodes().isEmpty() }
    }

    @Test
    fun `an empty log has nothing to filter or export`() {
        show("")
        waitForText("No changes yet")
        compose.onNodeWithText("Who changed what in your workspace. Kept for 12 months.").assertIsDisplayed()
        compose.onNodeWithContentDescription("Filter").assertDoesNotExist()
        compose.onNodeWithContentDescription("More").assertDoesNotExist()
    }

    @Test
    fun `a filter asks the server again, says it is on, and clearing it brings everything back`() {
        show(REMOVED)
        waitForText("Sam removed Dana Lee from the workspace")
        compose.onNodeWithContentDescription("More").assertIsDisplayed()

        server.answer("GET /v1/audit-log", """{"data":[],"next_cursor":null}""")
        compose.onNodeWithContentDescription("Filter").performClick()
        waitForText("All changes")
        compose.onNodeWithContentDescription("Change: All changes").performClick()
        compose.onNodeWithText("Billing and account").performClick()
        waitForText("No changes match")
        assertTrue(lastRequest().contains("kind=billing"))
        compose.onNodeWithContentDescription("Filters: 1 on").assertExists()
        // Nothing to export.
        compose.onNodeWithContentDescription("More").assertDoesNotExist()

        server.answer("GET /v1/audit-log", """{"data":[$REMOVED],"next_cursor":null}""")
        compose.onAllNodesWithText("Clear filters").onFirst().performClick()
        waitForText("Sam removed Dana Lee from the workspace")
        assertFalse(lastRequest().contains("kind="))
    }

    @Test
    fun `a month runs to the start of the next one`() {
        val zone = ZoneId.of("America/Toronto")
        val today = LocalDate.of(2026, 12, 24)
        assertEquals(
            mapOf("since" to "2026-11-01T04:00:00Z", "until" to "2026-12-01T05:00:00Z"),
            auditWindow("2026-11", today, zone),
        )
        assertEquals(mapOf("since" to "2026-12-18T05:00:00Z"), auditWindow(AUDIT_LAST_WEEK, today, zone))
        assertEquals(emptyMap<String, String>(), auditWindow(null, today, zone))
    }

    @Test
    fun `offers every month the log still keeps`() {
        val months = auditMonths(LocalDate.of(2026, 12, 24))
        assertEquals(13, months.size)
        assertEquals(YearMonth.of(2026, 12), months.first())
        assertEquals(YearMonth.of(2025, 12), months.last())
    }

    private companion object {
        const val REMOVED =
            """{"id":"a1","summary":"Sam removed Dana Lee from the workspace","occurred_at":"2026-12-01T10:00:00Z"}"""
        const val RENAMED =
            """{"id":"a2","summary":"Sam changed the workspace name to Harbour Painting","occurred_at":"2026-11-02T10:00:00Z"}"""
    }
}
