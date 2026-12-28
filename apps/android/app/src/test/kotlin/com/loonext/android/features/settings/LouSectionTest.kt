package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val ROUTE = "/v1/company/ai-settings"
private const val INTAKE = "Pick out what a caller needs"
private const val TRANSCRIPT = "Write out a voicemail"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h2400dp")
class LouSectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun settings(transcribe: Boolean = true, intake: Boolean = true, business: String? = null) =
        """{"enrich_task_address":true,"enrich_task_due":true,"suggest_replies":true,"summarize_threads":true,
            "transcribe_voicemail":$transcribe,"voicemail_intake":$intake,"call_wrapup":true,
            "business_description":${business?.let { "\"$it\"" }}}"""

    private fun used(key: String, count: Int) =
        """{"key":"$key","label":"$key","used":$count,"cap":100,"enabled":true}"""

    private fun usage(vararg skills: String) =
        server.answer("GET /v1/usage", """{"used_segments":0,"included_segments":0,"ai":[${skills.joinToString()}]}""")

    @Before
    fun answers() {
        server.answer("GET $ROUTE", settings())
        server.answer("PATCH $ROUTE", settings())
        usage()
    }

    private fun show(role: String = "owner", waitFor: String = INTAKE) {
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) { LouSection(server.graph, "co_1", role) }
            }
        }
        waitFor(waitFor)
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun switch(name: String): SemanticsNodeInteraction = compose.onNode(isToggleable() and hasText(name))

    private fun waitForSave(): String {
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.any { it.startsWith("PATCH $ROUTE") } }
        return server.sent.last { it.startsWith("PATCH $ROUTE") }
    }

    @Test
    fun `a switch says how to use the skill and turns it off`() {
        show()
        compose.onNodeWithText("Press “Draft with Lou” in a conversation.", substring = true).assertExists()
        switch("Draft a reply").assertIsOn().performClick()
        val sent = waitForSave()
        assertTrue(sent, "\"suggest_replies\":false" in sent)
        assertFalse("A switch must leave the sentence about the business alone", "business_description" in sent)
        switch("Draft a reply").assertIsOff()
    }

    @Test
    fun `turning off written voicemails turns off what is read from them`() {
        show()
        switch(TRANSCRIPT).performClick()
        waitForSave()
        switch(INTAKE).assertIsOff()
    }

    @Test
    fun `a skill that needs written voicemails turns them on`() {
        server.answer("GET $ROUTE", settings(transcribe = false, intake = true))
        show()
        switch(INTAKE).assertIsOff().performClick()
        val sent = waitForSave()
        assertTrue(sent, "\"transcribe_voicemail\":true" in sent && "\"voicemail_intake\":true" in sent)
        switch(TRANSCRIPT).assertIsOn()
    }

    @Test
    fun `a switch that was not saved goes back and says why`() {
        server.answers["PATCH $ROUTE"] = MockResponse(code = 500, body = """{"error":{"code":"internal","message":"Please try again."}}""")
        show()
        switch("Draft a reply").performClick()
        waitFor("try again")
        switch("Draft a reply").assertIsOn()
    }

    @Test
    fun `the sentence about the business saves as it is typed`() {
        show()
        compose.onNode(hasSetTextAction()).performTextInput("We paint houses.")
        val sent = waitForSave()
        assertTrue(sent, "\"business_description\":\"We paint houses.\"" in sent)
        waitFor("Saved")
    }

    @Test
    fun `a sentence that couldn't be saved on leaving is said to be lost`() {
        var isOpen by mutableStateOf(true)
        val said = mutableListOf<String>()
        compose.setContent {
            LaunchedEffect(Unit) { server.graph.taskNotices.collect { said += it.text } }
            LoonextTheme { if (isOpen) Column { LouSection(server.graph, "co_1", "owner") } }
        }
        waitFor(INTAKE)
        server.refusal = MockResponse(code = 503, body = "{}")
        compose.onNode(hasSetTextAction()).performTextInput("We paint houses.")
        isOpen = false
        waitForSave()
        compose.waitUntil(10_000) { compose.waitForIdle(); said.isNotEmpty() }
        assertEquals(listOf("Couldn't save. Check your connection."), said)
    }

    @Test
    fun `a member sees what is on, without a switch`() {
        server.answer("GET $ROUTE", settings(transcribe = false))
        show(role = "member", waitFor = "Draft a reply")
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
        compose.onNodeWithText(TRANSCRIPT).assertDoesNotExist()
        compose.onNodeWithText(INTAKE).assertDoesNotExist()
        compose.onNodeWithText("Only owners and admins can change these.").assertExists()
        compose.onNodeWithText("What your business does").assertDoesNotExist()
    }

    @Test
    fun `a member reads what the business does as text`() {
        server.answer("GET $ROUTE", settings(business = "We paint houses."))
        show(role = "member")
        compose.onNodeWithText("We paint houses.").assertExists()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
    }

    @Test
    fun `the limit shows when it is close and when it is used up`() {
        usage(used("suggest_reply", 80), used("enrich", 100), used("call_wrapup", 12))
        show()
        waitFor("80 of 100 used this month.")
        compose.onNodeWithText("limit is used up", substring = true).assertExists()
        compose.onNodeWithText("12", substring = true).assertDoesNotExist()
    }
}
