package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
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

    /** What each removal was sent as. */
    private val removals = LinkedBlockingQueue<String>()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.url.encodedPath.endsWith("/holdings") -> holdings
                else -> {
                    removals += "${request.method} ${request.url.encodedPath} ${request.url.query.orEmpty()}".trim()
                    MockResponse(body = "{}")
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
        runBlocking { graph.appScope.coroutineContext.job.cancelAndJoin() }
        server.close()
    }

    private fun member(userId: String, name: String, role: String) =
        Member(id = "m-$userId", user_id = userId, role = role, created_at = "2026-01-01T00:00:00Z", display_name = name)

    private fun open() {
        val scope = SettingsScope(
            graph = graph,
            repo = SettingsRepository(graph.api),
            companyId = "co_1",
            me = Me(user_id = "ana", display_name = "Ana", memberships = emptyList()),
            role = MemberRole.ADMIN,
            showMessage = {},
        )
        compose.setContent {
            MaterialTheme {
                RemoveMemberDialog(
                    scope = scope,
                    member = member("sam", "Sam", MemberRole.MEMBER),
                    name = "Sam",
                    teammates = listOf(
                        member("dana", "Dana", MemberRole.OWNER),
                        member("ana", "Ana", MemberRole.ADMIN),
                        member("kit", "Kit", MemberRole.BOOKKEEPER),
                    ),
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
}
