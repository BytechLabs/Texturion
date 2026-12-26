package com.loonext.android.features.shell

import android.app.Application
import android.os.Looper
import androidx.lifecycle.viewModelScope
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val TEAM = "c1"

/** Somebody who was invited joins their team from the phone, and an owner reopens theirs. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class RootJoinTest {
    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private lateinit var root: RootViewModel

    @Volatile
    private var isMember = false

    @Volatile
    private var isClosed = false

    @Volatile
    private var reopenAnswer = MockResponse(body = "{\"plan_running\":true}")

    @Volatile
    private var acceptStatus = 201

    @Volatile
    private var invitesStatus = 200

    private val changes = mutableListOf<String>()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.method != "GET") {
                    synchronized(changes) { changes += "${request.method} ${request.url.encodedPath} ${request.body?.utf8()}" }
                }
                return when (request.url.encodedPath) {
                    "/v1/me" -> MockResponse(
                        body = if (request.method == "PATCH") """{"display_name":"Jo Painter"}""" else me(),
                    )
                    "/v1/invites/mine" -> MockResponse(code = invitesStatus, body = INVITES)
                    "/v1/invites/accept" -> if (acceptStatus == 201) {
                        isMember = true
                        MockResponse(
                            code = 201,
                            body = """{"id":"m1","user_id":"u1","role":"member","created_at":"2026-12-23T00:00:00Z","company_id":"$TEAM"}""",
                        )
                    } else {
                        MockResponse(code = acceptStatus, body = """{"error":{"code":"conflict","message":"This invite is no longer valid."}}""")
                    }
                    "/v1/company/reopen" -> reopenAnswer.also {
                        isMember = it.code == 200
                        isClosed = it.code != 200
                    }
                    else -> MockResponse(code = 404, body = "{}")
                }
            }
        }
        server.start()
        val origin = server.url("/").toString().trimEnd('/')
        graph = AppGraph(
            ApplicationProvider.getApplicationContext<Application>(),
            supabaseUrl = origin,
            apiUrl = origin,
            sessionPreferences = sessionPreferences.dataStore,
        )
        runBlocking {
            graph.sessionStore.save(
                Session(
                    accessToken = "test-token",
                    refreshToken = "test-refresh",
                    expiresAt = System.currentTimeMillis() / 1000 + 3600,
                    userId = "u1",
                    email = "tester@loonext.test",
                ),
            )
        }
    }

    @After
    fun tearDown() {
        root.viewModelScope.cancel()
        graph.appScope.cancel()
        // The next test reads the same active workspace.
        runBlocking { graph.prefs.setActiveCompany(null) }
        server.close()
    }

    private fun me(): String {
        val memberships = if (isMember) {
            """{"company_id":"$TEAM","name":"Harbour Painting","role":"member","subscription_status":"active"}"""
        } else {
            ""
        }
        val closed = if (isClosed) {
            """{"company_id":"$TEAM","name":"Harbour Painting","role":"owner","erased_on":"2027-01-23T18:00:00Z","plan_renews_on":null}"""
        } else {
            ""
        }
        return """{"user_id":"u1","display_name":"","memberships":[$memberships],"closed_workspaces":[$closed]}"""
    }

    private fun awaitState(what: String, matches: (RootState) -> Boolean) {
        val deadline = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            if (matches(root.state.value)) return
            Thread.sleep(10)
        }
        throw AssertionError("timed out waiting for $what: ${root.state.value}")
    }

    private fun invited(): RootState.NeedsWorkspace {
        root = RootViewModel(graph)
        awaitState("the invite") { it is RootState.NeedsWorkspace }
        return root.state.value as RootState.NeedsWorkspace
    }

    @Test
    fun `joining saves their name, accepts the invite and opens the team`() {
        val invite = invited().invites.single()
        assertEquals("Harbour Painting", invite.company_name)

        root.join(invite, "Jo Painter")
        awaitState("the team") { (it as? RootState.Ready)?.companyId == TEAM }

        assertEquals(
            listOf(
                """PATCH /v1/me {"display_name":"Jo Painter"}""",
                """POST /v1/invites/accept {"invite_id":"i1"}""",
            ),
            synchronized(changes) { changes.toList() },
        )
        assertEquals(TEAM, runBlocking { graph.prefs.currentCompanyId() })
    }

    @Test
    fun `an invite that was taken back says so and can be tried again`() {
        acceptStatus = 409
        val step = invited()
        root.join(step.invites.single(), "Jo Painter")
        awaitState("the reason") { (it as? RootState.NeedsWorkspace)?.failure != null }

        val refused = root.state.value as RootState.NeedsWorkspace
        assertEquals("This invite is no longer valid.", refused.failure)
        assertTrue(refused.isInviteRefused)
        assertNull(refused.opening)
    }

    /** Reopens and waits for the app. Returns whether the plan had to be started again. */
    private fun reopen(): Boolean {
        isClosed = true
        assertEquals("Harbour Painting", invited().me.closed_workspaces.single().name)
        var planEnded = false
        root.reopen(TEAM) { planEnded = true }
        awaitState("the workspace") { (it as? RootState.Ready)?.companyId == TEAM }
        assertEquals(listOf("POST /v1/company/reopen {}"), synchronized(changes) { changes.toList() })
        assertEquals(TEAM, runBlocking { graph.prefs.currentCompanyId() })
        return planEnded
    }

    @Test
    fun `an owner reopens their workspace and is back in it`() {
        assertFalse(reopen())
    }

    @Test
    fun `reopening after the plan ended asks for the plan`() {
        reopenAnswer = MockResponse(body = """{"plan_running":false}""")
        assertTrue(reopen())
    }

    @Test
    fun `a workspace that can't be reopened any more says so`() {
        isClosed = true
        reopenAnswer = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"This workspace is being erased."}}""")
        invited()
        root.reopen(TEAM) {}
        awaitState("the reason") { (it as? RootState.NeedsWorkspace)?.failure != null }
        assertEquals("This workspace is being erased.", (root.state.value as RootState.NeedsWorkspace).failure)
    }

    @Test
    fun `reopening asks for the second sign-in step first`() {
        isClosed = true
        reopenAnswer = MockResponse(code = 403, body = """{"error":{"code":"mfa_challenge_required","message":"Enter the code."}}""")
        invited()
        root.reopen(TEAM) {}
        awaitState("the code") { it == RootState.NeedsMfa(enrolmentRequired = false) }
    }

    @Test
    fun `not being able to read invites still offers setup`() {
        invitesStatus = 500
        assertEquals(emptyList<Any>(), invited().invites)
    }

    private companion object {
        val INVITES =
            """{"data":[{"id":"i1","company_id":"$TEAM","email":"tester@loonext.test","role":"member","invited_by":"u2","expires_at":"${Instant.now().plus(7, ChronoUnit.DAYS)}","created_at":"2026-12-23T00:00:00Z","company_name":"Harbour Painting"}]}"""
    }
}
