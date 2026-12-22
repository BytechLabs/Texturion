package com.loonext.android.features.shell

import android.app.Application
import android.os.Looper
import androidx.lifecycle.viewModelScope
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import java.time.Duration
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val COMPANY = "c1"

/** A server that cannot answer for a moment must not take the app off the screen. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class RootServerErrorTest {
    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private lateinit var root: RootViewModel

    @Volatile
    private var meStatus = 200

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when (request.url.encodedPath) {
                "/v1/me" -> if (meStatus == 200) {
                    MockResponse(
                        body = """{"user_id":"u1","display_name":"Dana","memberships":[{"company_id":"$COMPANY","name":"Northside","role":"owner","subscription_status":"active"}]}""",
                    )
                } else {
                    MockResponse(code = meStatus, body = """{"error":{"code":"internal_error","message":"boom"}}""")
                }
                else -> MockResponse(code = 404, body = "{}")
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
        root = RootViewModel(graph)
        awaitState("the workspace") { it == ready(stale = false) }
    }

    @After
    fun tearDown() {
        root.viewModelScope.cancel()
        graph.appScope.cancel()
        // The next test reads the same active workspace.
        runBlocking { graph.prefs.setActiveCompany(null) }
        server.close()
    }

    private fun ready(stale: Boolean) =
        (root.state.value as? RootState.Ready)?.copy(companyId = COMPANY, stale = stale)

    private fun awaitState(what: String, matches: (RootState) -> Boolean) {
        val deadline = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            if (matches(root.state.value)) return
            Thread.sleep(10)
        }
        throw AssertionError("timed out waiting for $what: ${root.state.value}")
    }

    @Test
    fun `a server error keeps the workspace, marks it stale, and asks again by itself`() {
        meStatus = 500
        root.switchWorkspace(COMPANY)
        awaitState("the stale workspace") { it == ready(stale = true) }

        meStatus = 200
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(31))
        awaitState("the refreshed workspace") { it == ready(stale = false) }
    }

    @Test
    fun `a refusal still leaves the workspace`() {
        meStatus = 403
        root.switchWorkspace(COMPANY)
        awaitState("the failure") { it is RootState.Failed }
        assertTrue(root.state.value is RootState.Failed)
        assertEquals("boom", (root.state.value as RootState.Failed).message)
    }
}
