package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.LeadSource
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class LeadSourceSettingsCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var said: String? = null

    private fun answerSources(vararg rows: String) =
        server.answer("GET /v1/lead-sources", """{"data":[${rows.joinToString(",")}]}""")

    private fun source(id: String, name: String, onNumber: String? = null, archived: Boolean = false) =
        """{"id":"$id","name":"$name","created_at":"2026-01-01T00:00:00Z",""" +
            """"archived_at":${if (archived) "\"2026-11-01T00:00:00Z\"" else "null"},""" +
            """"number_ids":[${onNumber?.let { "\"$it\"" }.orEmpty()}]}"""

    private fun show(role: String = "owner") {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = { said = it },
        )
        compose.setContent {
            LoonextTheme { Column { rememberLeadSources(scope)?.takeIf { it.all != null }?.let { LeadSourcesRow(it) } } }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun openList() {
        waitFor("Where customers come from")
        compose.onNodeWithText("Where customers come from").performClick()
        compose.waitForIdle()
    }

    private fun waitForSent(count: Int) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        server.sent.size == count
    }

    @Test
    fun `starting out, the usual places are one press each`() {
        answerSources()
        server.answer("POST /v1/lead-sources", source("s1", "Truck"))
        show()
        waitFor("Add the places you advertise")
        openList()
        answerSources(source("s1", "Truck"))
        compose.onNodeWithText("Truck").performClick()
        waitForSent(1)
        assertEquals(listOf("""POST /v1/lead-sources {"name":"Truck"}"""), server.sent.toList())
    }

    @Test
    fun `the page has one row, which names them`() {
        answerSources(source("s1", "Truck"), source("s2", "Google"), source("s3", "Home show", archived = true))
        show()
        waitFor("Truck, Google")
        compose.onNodeWithText("Yard sign").assertDoesNotExist()
    }

    @Test
    fun `an archived source is folded away and comes back in one press`() {
        answerSources(source("s1", "Truck"), source("s3", "Home show", archived = true))
        server.answer("PATCH /v1/lead-sources/s3", source("s3", "Home show"))
        show()
        openList()
        assertEquals(0, compose.onAllNodesWithText("Home show").fetchSemanticsNodes().size)
        compose.onNodeWithText("Archived (1)").performClick()
        compose.onNodeWithText("Home show").performClick()
        compose.onNodeWithText("Bring back").performClick()
        waitForSent(1)
        assertEquals(listOf("""PATCH /v1/lead-sources/s3 {"archived":false}"""), server.sent.toList())
    }

    @Test
    fun `pressing a source opens what can be done with it`() {
        answerSources(source("s1", "Truck"), source("s2", "Google"))
        server.answer("PATCH /v1/lead-sources/s1", source("s1", "Truck", archived = true))
        show()
        openList()
        compose.onNodeWithText("Truck").performClick()
        compose.onNodeWithText("Archive").performClick()
        waitForSent(1)
        assertEquals(listOf("""PATCH /v1/lead-sources/s1 {"archived":true}"""), server.sent.toList())
    }

    @Test
    fun `renaming keeps the name open and says why when it is refused`() {
        answerSources(source("s1", "Truck"), source("s2", "Google"))
        server.answers["PATCH /v1/lead-sources/s1"] = MockResponse(
            code = 422,
            body = """{"error":{"code":"validation_failed","message":"You already have a source called \"Google\"."}}""",
        )
        show()
        openList()
        compose.onNodeWithText("Truck").performClick()
        compose.onNodeWithText("Rename").performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("Google")
        compose.onNodeWithText("Save").performClick()
        waitFor("already have a source called")
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
    }

    @Test
    fun `someone who can't change settings isn't shown the list`() {
        answerSources(source("s1", "Truck", onNumber = "n2"))
        show(role = "member")
        compose.waitForIdle()
        compose.onNodeWithText("Where customers come from").assertDoesNotExist()
        assertEquals(emptyList<String>(), server.asked.filter { it.endsWith("lead-sources") })
    }

    @Test
    fun `a number has one source at a time`() {
        val sources = listOf(
            LeadSource(id = "s1", name = "Truck", number_ids = listOf("n1", "n2")),
            LeadSource(id = "s2", name = "Google"),
        )
        assertEquals(
            listOf(listOf("n2"), listOf("n1")),
            sources.withNumberOn("n1", "s2").map { it.number_ids },
        )
        assertEquals(
            listOf(listOf("n2"), emptyList()),
            sources.withNumberOn("n1", null).map { it.number_ids },
        )
    }
}
