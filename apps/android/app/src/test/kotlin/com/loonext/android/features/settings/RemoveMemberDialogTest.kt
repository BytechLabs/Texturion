package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.end
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RemoveMemberDialogTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    private var holdings = MockResponse(body = """{"conversations":1,"tasks":3}""")

    /** What each removal, and each new role, was sent as. */
    private val removals = LinkedBlockingQueue<String>()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.url.encodedPath.endsWith("/holdings") -> holdings
                else -> {
                    removals += "${request.method} ${request.url.encodedPath} ${request.url.query.orEmpty()}${request.body?.utf8().orEmpty()}".trim()
                    MockResponse(body = if (request.method == "PATCH") SAM else "{}")
                }
            }
        }
        server.start()
        graph = AppGraph(
            ApplicationProvider.getApplicationContext(),
            supabaseUrl = server.url("/gotrue").toString(),
            apiUrl = server.url("/").toString().trimEnd('/'),
            sessionPreferences = sessionPreferences.dataStore,
        )
        runBlocking {
            graph.sessionStore.save(
                Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "ana", "ana@example.com"),
            )
        }
    }

    @After
    fun tearDown() {
        graph.end()
        server.close()
    }

    private fun member(userId: String, name: String, role: String) =
        Member(id = "m-$userId", user_id = userId, role = role, created_at = "2026-01-01T00:00:00Z", display_name = name)

    private val scope
        get() = SettingsScope(
            graph = graph,
            repo = SettingsRepository(graph.api),
            companyId = "co_1",
            me = Me(user_id = "ana", display_name = "Ana", memberships = emptyList()),
            role = MemberRole.ADMIN,
            showMessage = {},
        )

    private val others = listOf(
        member("dana", "Dana", MemberRole.OWNER),
        member("ana", "Ana", MemberRole.ADMIN),
        member("kit", "Kit", MemberRole.BOOKKEEPER),
    )

    private fun openPerson(who: Member) {
        compose.setContent { MaterialTheme { MemberRow(scope, who, others - who, onChanged = {}) } }
        compose.onNodeWithText(who.display_name, substring = true).performClick()
    }

    private fun pick(now: String, role: String) {
        waitFor(now)
        compose.onAllNodesWithText(now).onLast().performClick()
        waitFor(role)
        compose.onNodeWithText(role).performClick()
    }

    private fun open() {
        val scope = scope
        compose.setContent {
            MaterialTheme {
                RemoveMemberDialog(
                    scope = scope,
                    member = member("sam", "Sam", MemberRole.MEMBER),
                    name = "Sam",
                    teammates = others,
                    onDismiss = {},
                    onRemoved = {},
                )
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) { shows(text) }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun remove(): String? {
        compose.waitUntil(30_000) {
            compose.onAllNodes(hasText("Remove") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Remove").performClick()
        return removals.poll(30, TimeUnit.SECONDS)
    }

    @Test
    fun `the work goes to whoever removes them`() {
        open()
        waitFor("Who takes over 1 conversation and 3 tasks?")
        waitFor("Ana (you)")
        assertEquals("DELETE /v1/members/m-sam reassign_to=ana", remove())
    }

    @Test
    fun `only people who can do the work are offered, or nobody yet`() {
        open()
        waitFor("Ana (you)")
        compose.onNodeWithText("Ana (you)").performClick()
        waitFor("Dana")
        assertEquals(false, shows("Kit"))
        compose.onNodeWithText("Nobody yet").performClick()
        assertEquals("DELETE /v1/members/m-sam", remove())
    }

    @Test
    fun `nothing is asked about somebody with no open work`() {
        holdings = MockResponse(body = """{"conversations":0,"tasks":0}""")
        open()
        assertEquals("DELETE /v1/members/m-sam reassign_to=ana", remove())
        assertEquals(false, shows("Ana (you)"))
    }

    @Test
    fun `a role that can't answer customers asks who takes over`() {
        openPerson(member("sam", "Sam", MemberRole.MEMBER))
        pick("Member", "View only")
        waitFor("Change Sam to View only?")
        waitFor("Who takes over 1 conversation and 3 tasks?")
        compose.waitUntil(30_000) {
            compose.onAllNodes(hasText("Change role") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Change role").performClick()
        assertEquals("""PATCH /v1/members/m-sam {"role":"read_only","reassign_to":"ana"}""", nextRoleChange())
    }

    @Test
    fun `a role that still answers customers asks nothing`() {
        openPerson(member("sam", "Sam", MemberRole.MEMBER))
        pick("Member", "Admin")
        assertEquals("""PATCH /v1/members/m-sam {"role":"admin"}""", nextRoleChange())
    }

    @Test
    fun `an admin is asked both things about their own role`() {
        openPerson(member("ana", "Ana", MemberRole.ADMIN))
        pick("Admin", "Bookkeeper")
        waitFor("Give up your own access?")
        waitFor("Nobody yet")
        compose.onNodeWithText("Change to Bookkeeper").performClick()
        assertEquals(
            """PATCH /v1/members/m-ana {"role":"bookkeeper","confirm_losing_access":true,"reassign_to":null}""",
            nextRoleChange(),
        )
    }

    /** Opening somebody also asks for their numbers. */
    private fun nextRoleChange(): String? =
        generateSequence { removals.poll(30, TimeUnit.SECONDS) }.firstOrNull { it.startsWith("PATCH") }

    private companion object {
        const val SAM = """{"id":"m-sam","user_id":"sam","role":"read_only","created_at":"2026-01-01T00:00:00Z"}"""
    }
}
