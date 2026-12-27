package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.momentInWords
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Templates and tags: plain rows that open what can be done with them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1800dp")
class TemplatesSectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Before
    fun saved() {
        server.answer(
            "GET /v1/templates",
            """{"data":[{"id":"t1","name":"On my way","body":"See you in about 20 minutes.",
                "created_at":"2026-07-01T09:00:00Z","updated_at":"2026-07-20T09:00:00Z","updated_by_name":"Dana"}],
                "next_cursor":null}""",
        )
        server.answer(
            "GET /v1/tags/usage",
            """{"data":[{"tag_id":"g1","name":"Warranty","uses":12,"description":"Free return visits"},
                {"tag_id":"g2","name":"Wrnty","uses":0,"last_used":"2026-07-01T09:00:00Z"}]}""",
        )
    }

    private fun show(role: String = "owner") {
        val scope = SettingsScope(
            server.graph, SettingsRepository(server.graph.api), "co_1", previewMe(), role, showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    TemplatesSection(scope, previewCompany(), onCompanyUpdated = {})
                }
            }
        }
        waitFor("On my way")
        waitFor("Warranty")
    }

    private fun count(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    private fun waitFor(text: String) = compose.waitUntil(10_000) { compose.waitForIdle(); count(text) > 0 }

    @Test
    fun `each saved reply and tag is one press, and no button repeats down a list`() {
        show()
        for (name in listOf("On my way", "Warranty", "Wrnty")) {
            compose.onNode(hasText(name) and hasClickAction()).assertIsEnabled()
        }
        for (label in listOf("Edit", "Delete", "Describe", "Merge", "by Dana", "Saved replies")) assertEquals(label, 0, count(label))
        assertEquals(1, count("New saved reply"))
        assertEquals("how often a tag is used", 1, count("12 conversations"))
        assertEquals(1, count("Never used"))
    }

    // The editor is a dialog with fields in it, which never comes to rest here, so what it
    // says is tested below the screen.

    @Test
    fun `the list names the blanks in a template`() {
        server.answer(
            "GET /v1/templates",
            """{"data":[{"id":"t1","name":"On my way","body":"Hi {first_name}, we're on our way.",
                "created_at":"2026-07-01T09:00:00Z","updated_at":"2026-07-20T09:00:00Z"}],"next_cursor":null}""",
        )
        show()
        assertEquals(1, count("Hi [first name], we're on our way."))
    }

    @Test
    fun `a time in a sentence is in words`() {
        val now = Instant.parse("2026-07-20T09:30:00Z")
        assertEquals("just now", momentInWords("2026-07-20T09:29:40Z", "en", now))
        assertEquals("1 minute ago", momentInWords("2026-07-20T09:29:00Z", "en", now))
        assertEquals("il y a 8 minutes", momentInWords("2026-07-20T09:21:50Z", "fr-CA", now))
        assertEquals("yesterday", momentInWords("2026-07-19T09:30:00Z", "en", now))
        assertEquals("hier", momentInWords("2026-07-19T09:30:00Z", "fr-CA", now))
    }

    @Test
    fun `who can create tags is one switch in the tag list`() {
        show()
        assertEquals(1, count("Only owners and admins can create tags"))
        assertEquals(0, count("Who can create tags"))
    }

    @Test
    fun `somebody who may not edit gets rows with nothing to press`() {
        show(role = "member")
        assertTrue(compose.onAllNodes(hasClickAction()).fetchSemanticsNodes().isEmpty())
    }
}
