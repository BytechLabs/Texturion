package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.LeadSource
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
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

    private fun number(id: String, label: String, e164: String) = PhoneNumberSummary(
        id = id,
        status = NumberStatus.ACTIVE,
        country = "US",
        number_e164 = e164,
        created_at = "2026-01-01T00:00:00Z",
        label = label,
    )

    private val twoLines = listOf(
        number("n1", "Main line", "+14155550100"),
        number("n2", "Truck line", "+14155550177"),
    )

    private fun answerSources(vararg rows: String) =
        server.answer("GET /v1/lead-sources", """{"data":[${rows.joinToString(",")}]}""")

    private fun source(id: String, name: String, onNumber: String? = null, archived: Boolean = false) =
        """{"id":"$id","name":"$name","created_at":"2026-01-01T00:00:00Z",""" +
            """"archived_at":${if (archived) "\"2026-11-01T00:00:00Z\"" else "null"},""" +
            """"number_ids":[${onNumber?.let { "\"$it\"" }.orEmpty()}]}"""

    private fun show(numbers: List<PhoneNumberSummary> = twoLines, role: String = "owner") {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = { said = it },
        )
        compose.setContent {
            LoonextTheme { Column { LeadSourceSettingsCard(scope, numbers) } }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitForSent(count: Int) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        server.sent.size == count
    }

    @Test
    fun `starting out, the usual places are one press each`() {
        answerSources()
        server.answer("POST /v1/lead-sources", source("s1", "Truck"))
        show()
        waitFor("Add the places you advertise")
        answerSources(source("s1", "Truck"))
        compose.onNodeWithText("Truck").performClick()
        waitForSent(1)
        assertEquals(listOf("""POST /v1/lead-sources {"name":"Truck"}"""), server.sent.toList())
        waitFor("Not tracked")
        compose.onNodeWithText("Main line").assertIsDisplayed()
    }

    @Test
    fun `a number says where its customers come from, and changes right there`() {
        answerSources(source("s1", "Truck", onNumber = "n2"), source("s2", "Google"))
        server.answer("PATCH /v1/numbers/n1/identity", "{}")
        show()
        waitFor("Main line")
        compose.onNodeWithText("Not tracked").performClick()
        compose.onAllNodesWithText("Google").fetchSemanticsNodes().let { assertEquals(2, it.size) }
        compose.onAllNodesWithText("Google")[1].performClick()
        waitForSent(1)
        assertEquals(
            listOf("""PATCH /v1/numbers/n1/identity {"lead_source_id":"s2"}"""),
            server.sent.toList(),
        )
    }

    @Test
    fun `one number asks nothing about itself`() {
        answerSources(source("s1", "Truck"))
        show(numbers = twoLines.take(1))
        waitFor("Yard sign")
        assertEquals(0, compose.onAllNodesWithText("Main line").fetchSemanticsNodes().size)
    }

    @Test
    fun `an archived source is folded away and comes back in one press`() {
        answerSources(source("s1", "Truck"), source("s3", "Home show", archived = true))
        server.answer("PATCH /v1/lead-sources/s3", source("s3", "Home show"))
        show()
        waitFor("Archived (1)")
        assertEquals(0, compose.onAllNodesWithText("Home show").fetchSemanticsNodes().size)
        compose.onNodeWithText("Archived (1)").performClick()
        compose.onNodeWithText("Bring back").performClick()
        waitForSent(1)
        assertEquals(listOf("""PATCH /v1/lead-sources/s3 {"archived":false}"""), server.sent.toList())
    }

    @Test
    fun `renaming keeps the name open and says why when it is refused`() {
        answerSources(source("s1", "Truck"), source("s2", "Google"))
        server.answers["PATCH /v1/lead-sources/s1"] = MockResponse(
            code = 422,
            body = """{"error":{"code":"validation_failed","message":"You already have a source called \"Google\"."}}""",
        )
        show()
        waitFor("Truck")
        compose.onNodeWithContentDescription("More actions for Truck").performClick()
        compose.onNodeWithText("Rename").performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("Google")
        compose.onNodeWithText("Save").performClick()
        waitFor("already have a source called")
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
    }

    @Test
    fun `someone who can't change settings sees the list and nothing to press`() {
        answerSources(source("s1", "Truck", onNumber = "n2"))
        show(role = "member")
        waitFor("Truck")
        listOf("Yard sign", "Other", "Main line").forEach {
            assertEquals(it, 0, compose.onAllNodesWithText(it).fetchSemanticsNodes().size)
        }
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
