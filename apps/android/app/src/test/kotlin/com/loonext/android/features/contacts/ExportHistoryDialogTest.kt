package com.loonext.android.features.contacts

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val ASK = "POST /v1/contacts/k1/document"
private const val OWNER_TOLD = "The owner gets an email about it."

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class ExportHistoryDialogTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var isClosed = false

    private fun show(isOwner: Boolean = true) = compose.setContent {
        LoonextTheme {
            ExportHistoryDialog(
                ContactMutations(server.graph.api, server.url), "co_1", "k1", isOwner,
                onDismiss = { isClosed = true },
            )
        }
    }

    private fun export() {
        compose.onNodeWithText("Export").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
    }

    @Test
    fun `one tap opens all of it in the browser`() {
        server.answer(ASK, """{"url":"https://files.test/1"}""")
        show()
        compose.onAllNodesWithText("From").assertCountEquals(0)

        export()

        compose.waitUntil(10_000) { compose.waitForIdle(); isClosed }
        assertEquals(listOf("""$ASK {"lang":"en"}"""), server.sent.toList())
        val opened = shadowOf(compose.activity.application).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, opened.action)
        assertEquals("https://files.test/1", opened.dataString)
    }

    @Test
    fun `chosen dates start from the last 30 days`() {
        server.answer(ASK, """{"url":"https://files.test/1"}""")
        show()
        compose.onNodeWithText("Choose dates").performClick()

        export()

        val today = LocalDate.now()
        assertEquals(
            listOf("""$ASK {"lang":"en","from":"${today.minusDays(30)}","to":"$today"}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `a refusal stays on the dialog`() {
        server.answers[ASK] = mockwebserver3.MockResponse(
            code = 404, body = """{"error":{"code":"not_found","message":"No such contact."}}""",
        )
        show()

        export()

        compose.waitUntil(10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText("No such contact.").fetchSemanticsNodes().isNotEmpty()
        }
        assertTrue(!isClosed)
        assertNull(shadowOf(compose.activity.application).nextStartedActivity)
    }

    @Test
    fun `anybody but the owner is told the owner hears about it`() {
        show(isOwner = false)
        compose.onNodeWithText(OWNER_TOLD, substring = true).assertIsDisplayed()
    }
}
