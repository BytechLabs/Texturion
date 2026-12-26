package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1800dp")
class DevicesSectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val viewer = previewMe()

    private fun device(id: String, client: String, agent: String, place: String = "Toronto", current: Boolean = false) =
        """{"id":"$id","client":"$client","user_agent":"$agent","location":"$place",
            "signed_in_at":"2026-07-01T09:00:00Z","last_active_at":"2026-07-20T09:00:00Z","current":$current}"""

    private fun person(id: String, name: String, role: String, userId: String = "u-$id") =
        """{"id":"$id","user_id":"$userId","role":"$role","display_name":"$name","created_at":"2026-01-01T00:00:00Z"}"""

    private fun page(rows: List<String>) = """{"data":[${rows.joinToString()}],"next_cursor":null}"""

    @Before
    fun devices() {
        server.answer(
            "GET /v1/sessions",
            page(
                listOf(device("d0", "android", "okhttp/4.12.0", current = true)) +
                    (1..8).map { device("d$it", "web", "curl/8.5.0", place = "Place $it") },
            ),
        )
        server.answer(
            "GET /v1/members",
            page(
                listOf(
                    person("m1", "Dana", "owner", userId = viewer.user_id),
                    person("m2", "Sam", "member"),
                ),
            ),
        )
        server.answer(
            "GET /v1/members/sessions",
            page(
                listOf("m1", "m2", "m2").mapIndexed { index, member ->
                    """{"id":"t$index","member_id":"$member","client":"ios","signed_in_at":"2026-07-01T09:00:00Z",
                        "last_active_at":"2026-07-20T09:00:00Z"}"""
                },
            ),
        )
        server.answer("POST /v1/sessions/revoke", """{"sessions":1,"devices":1}""")
        server.answer("POST /v1/members/m2/sessions/revoke", """{"sessions":2,"devices":2}""")
    }

    private fun show(role: String = "owner") {
        val scope = SettingsScope(
            server.graph, SettingsRepository(server.graph.api), "co_1", viewer, role, showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) { DevicesSection(scope) }
            }
        }
        waitFor("Your devices")
    }

    private fun count(text: String, substring: Boolean = false) =
        compose.onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().size

    private fun waitFor(text: String) = compose.waitUntil(10_000) { compose.waitForIdle(); count(text) > 0 }

    @Test
    fun `a long list stays short until it is asked for`() {
        show()
        assertEquals(4, count("Web browser"))
        compose.onNode(hasText("Show all 9") and hasClickAction()).performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(8, count("Web browser"))
        assertEquals(0, count("Show all 9"))
    }

    @Test
    fun `the text a browser sends about itself never shows`() {
        show()
        assertTrue(compose.onAllNodes(hasText("curl", substring = true)).fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun `sign-ins that read the same share a row, and its dialog signs them all out`() {
        server.answer(
            "GET /v1/sessions",
            page(
                listOf(
                    device("d0", "android", "okhttp/4.12.0", current = true),
                    device("d1", "android", "okhttp/4.12.0"),
                    device("d2", "android", "okhttp/4.11.0"),
                ),
            ),
        )
        show()
        assertEquals(2, count("Android app"))
        assertEquals(0, count("Sign out"))
        assertEquals(1, compose.onAllNodes(hasText("Android app") and hasClickAction()).fetchSemanticsNodes().size)

        assertEquals(0, count("Toronto", substring = true))
        assertEquals(0, count("sign-ins", substring = true))

        compose.onNode(hasText("Android app") and hasClickAction()).performScrollTo().performClick()
        waitFor("Sign out")
        assertEquals(1, count("Toronto", substring = true))
        assertTrue(server.sent.isEmpty())
        compose.onNode(hasText("Sign out") and hasClickAction()).performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.size == 2 }
        assertTrue(server.sent.first().contains("d1") && server.sent.last().contains("d2"))
    }

    @Test
    fun `a teammate has one row, which shows their devices and asks before signing them out`() {
        show()
        assertEquals(0, count("Dana"))
        assertEquals(0, count("iPhone or iPad"))
        compose.onNode(hasText("Sam") and hasClickAction()).performScrollTo().performClick()
        waitFor("iPhone or iPad")
        assertEquals(0, count("Sign Sam out?"))
        compose.onNode(hasText("Sign them out") and hasClickAction()).performClick()
        waitFor("Sign Sam out?")
        assertTrue(server.sent.isEmpty())
        compose.onNode(hasText("Sign them out") and hasClickAction()).performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertEquals("POST /v1/members/m2/sessions/revoke", server.sent.single().substringBefore(" {"))
    }

    @Test
    fun `a member sees their own devices and nobody else's`() {
        show(role = "member")
        assertEquals(0, count("Your team's devices"))
        assertTrue(server.asked.none { it.startsWith("GET /v1/members") })
    }

    @Test
    fun `the team card is left out while nobody else is signed in`() {
        server.answer("GET /v1/members/sessions", page(emptyList()))
        show()
        assertEquals(0, count("Your team's devices"))
    }

    @Test
    fun `an owner who works alone sees no team card`() {
        server.answer("GET /v1/members", page(listOf(person("m1", "Dana", "owner", userId = viewer.user_id))))
        show()
        assertEquals(0, count("Your team's devices"))
    }
}
