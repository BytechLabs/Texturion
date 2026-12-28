package com.loonext.android.core.net

import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.data.OfflineReadCache
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.SocketEffect
import okhttp3.OkHttpClient
import okio.buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@Serializable
private data class Pong(val ok: Boolean)

private class FakeSessions(initial: Session?) : SessionSource {
    val flow = MutableStateFlow(initial)
    override val session = flow
    var cleared = false

    override suspend fun current(): Session? = flow.value

    override suspend fun save(session: Session) {
        flow.value = session
    }

    override suspend fun clear() {
        cleared = true
        flow.value = null
    }
}

private fun liveSession(token: String = "token-1") = Session(
    accessToken = token,
    refreshToken = "refresh-1",
    // Far future — not expired.
    expiresAt = System.currentTimeMillis() / 1000 + 3600,
    userId = "user-1",
    email = "a@b.c",
)

class ApiClientTest {
    private lateinit var api: MockWebServer
    private lateinit var gotrue: MockWebServer
    private lateinit var sessions: FakeSessions

    @Before
    fun setUp() {
        api = MockWebServer().also { it.start() }
        gotrue = MockWebServer().also { it.start() }
        sessions = FakeSessions(liveSession())
    }

    @After
    fun tearDown() {
        api.close()
        gotrue.close()
    }

    @get:Rule val temp = TemporaryFolder()

    private fun client(offlineReads: OfflineReadCache? = null) = ApiClient(
        http = OkHttpClient(),
        baseUrl = api.url("/").toString().trimEnd('/'),
        sessionStore = sessions,
        supabaseAuth = SupabaseAuth(
            client = OkHttpClient(),
            supabaseUrl = gotrue.url("/").toString().trimEnd('/'),
            publishableKey = "pk",
        ),
        offlineReads = offlineReads,
    )

    @Test
    fun `the body is read off the thread that called`() {
        val readers = java.util.concurrent.ConcurrentLinkedQueue<String>()
        val watching = OkHttpClient.Builder().addInterceptor { chain ->
            val response = chain.proceed(chain.request())
            val inner = response.body!!
            val watched = object : okio.ForwardingSource(inner.source()) {
                override fun read(sink: okio.Buffer, byteCount: Long): Long {
                    readers += Thread.currentThread().name
                    return super.read(sink, byteCount)
                }
            }
            response.newBuilder().body(
                object : okhttp3.ResponseBody() {
                    override fun contentType() = inner.contentType()
                    override fun contentLength() = inner.contentLength()
                    override fun source() = watched.buffer()
                },
            ).build()
        }.build()
        val api2 = ApiClient(
            http = watching,
            baseUrl = api.url("/").toString().trimEnd('/'),
            sessionStore = sessions,
            supabaseAuth = SupabaseAuth(
                client = OkHttpClient(),
                supabaseUrl = gotrue.url("/").toString().trimEnd('/'),
                publishableKey = "pk",
            ),
        )
        api.enqueue(MockResponse.Builder().body("""{"ok":true}""").build())
        val caller = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "the-caller") }
        try {
            kotlinx.coroutines.runBlocking(caller.asCoroutineDispatcher()) { api2.raw("GET", "/ping") }
        } finally {
            caller.shutdown()
        }
        assertTrue(readers.toString(), readers.isNotEmpty() && readers.none { it.startsWith("the-caller") })
    }

    private fun cutShort(body: String) =
        MockResponse.Builder().body(body).onResponseBody(SocketEffect.CloseSocket()).build()

    @Test
    fun `an answer cut off halfway is no signal`() = runTest {
        api.enqueue(cutShort("""{"ok":true}""".padEnd(4_000)))
        val failure = runCatching { client().get<Pong>("/ping") }.exceptionOrNull()
        assertEquals(ApiErrorCode.NETWORK, (failure as? ApiException)?.code)
    }

    @Test
    fun `an answer cut off halfway shows the saved copy`() = runTest {
        val key = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        val client = client(OfflineReadCache(temp.newFolder(), key))
        api.enqueue(MockResponse(body = """{"ok":true}"""))
        client.get<Pong>("/v1/for-you", companyId = "c1")
        api.enqueue(cutShort("""{"ok":false}""".padEnd(4_000)))
        assertTrue(client.get<Pong>("/v1/for-you", companyId = "c1").ok)
    }

    @Test
    fun `a refresh cut off halfway keeps the session`() = runTest {
        sessions.flow.value = liveSession().copy(expiresAt = 1)
        gotrue.enqueue(cutShort("{}".padEnd(4_000)))
        val failure = runCatching { client().get<Pong>("/ping") }.exceptionOrNull()
        assertEquals(ApiErrorCode.NETWORK, (failure as? ApiException)?.code)
        assertFalse(sessions.cleared)
    }

    @Test
    fun `sends bearer, company id, and idempotency headers`() = runTest {
        api.enqueue(MockResponse(body = """{"ok":true}"""))
        val result: Pong = client().post(
            "/v1/messages/send",
            mapOf("body" to "hi"),
            companyId = "company-1",
            idempotencyKey = "key-1",
        )
        assertTrue(result.ok)
        val recorded = api.takeRequest()
        assertEquals("Bearer token-1", recorded.headers["Authorization"])
        assertEquals("company-1", recorded.headers["X-Company-Id"])
        assertEquals("key-1", recorded.headers["Idempotency-Key"])
        // #236: on EVERY request, not per call site. A request that skipped it
        // would surface in somebody's signed-in-devices screen as an
        // unrecognised device — the exact row the feature teaches them to
        // worry about.
        assertEquals("android", recorded.headers["X-Client"])
    }

    @Test
    fun `a scoped action cannot use a new account`() = runTest {
        api.enqueue(MockResponse(body = """{"ok":true}"""))
        try {
            client().post<Pong>("/v1/on-call/alerts/alert-1/acknowledge", expectedUserId = "old-user")
            fail("An old action must be cancelled")
        } catch (_: CancellationException) {
            assertEquals(0, api.requestCount)
        }
    }

    @Test
    fun `decodes the SPEC error envelope and surfaces the code`() = runTest {
        api.enqueue(
            MockResponse(
                code = 409,
                body = """{"error":{"code":"quiet_hours_confirmation_required","message":"It's late there.","message_key":"apiErrors.contactImportUnreadableFlag","message_vars":{"header":"DNC"}}}""",
            ),
        )
        try {
            client().get<Pong>("/v1/conversations", companyId = "c")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(ApiErrorCode.QUIET_HOURS_CONFIRMATION_REQUIRED, e.code)
            assertEquals("It's late there.", e.message)
            assertEquals(409, e.httpStatus)
            assertEquals("apiErrors.contactImportUnreadableFlag", e.messageKey)
            assertEquals(mapOf("header" to "DNC"), e.messageVars)
        }
    }

    @Test
    fun `a 401 refreshes once and retries with the new token`() = runTest {
        api.enqueue(MockResponse(code = 401, body = """{"error":{"code":"unauthorized","message":"nope"}}"""))
        api.enqueue(MockResponse(body = """{"ok":true}"""))
        gotrue.enqueue(
            MockResponse(
                body = """{"access_token":"token-2","refresh_token":"refresh-2",
                    "expires_in":3600,"user":{"id":"user-1","email":"a@b.c"}}""",
            ),
        )

        val result: Pong = client().get("/v1/me")
        assertTrue(result.ok)

        assertEquals("Bearer token-1", api.takeRequest().headers["Authorization"])
        assertEquals("Bearer token-2", api.takeRequest().headers["Authorization"])
        assertEquals("token-2", sessions.flow.value?.accessToken)
    }

    @Test
    fun `a rejected refresh clears the session`() = runTest {
        api.enqueue(MockResponse(code = 401, body = """{"error":{"code":"unauthorized","message":"nope"}}"""))
        gotrue.enqueue(
            MockResponse(code = 400, body = """{"error_code":"refresh_token_not_found","msg":"gone"}"""),
        )
        try {
            client().get<Pong>("/v1/me")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(ApiErrorCode.UNAUTHORIZED, e.code)
        }
        assertTrue(sessions.cleared)
        assertNull(sessions.flow.value)
    }

    @Test
    fun `a session the server has ended is cleared`() = runTest {
        repeat(2) {
            api.enqueue(MockResponse(code = 401, body = """{"error":{"code":"unauthorized","message":"nope"}}"""))
        }
        gotrue.enqueue(
            MockResponse(
                body = """{"access_token":"token-2","refresh_token":"refresh-2",
                    "expires_in":3600,"user":{"id":"user-1","email":"a@b.c"}}""",
            ),
        )
        try {
            client().get<Pong>("/v1/me")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(ApiErrorCode.UNAUTHORIZED, e.code)
        }
        assertTrue(sessions.cleared)
    }

    @Test
    fun `a second step still to do leaves the session alone`() = runTest {
        for (code in listOf("mfa_required", "mfa_challenge_required", "mfa_reprove_required")) {
            api.enqueue(MockResponse(code = 403, body = """{"error":{"code":"$code","message":"nope"}}"""))
            try {
                client().get<Pong>("/v1/me")
                fail("expected ApiException")
            } catch (e: ApiException) {
                assertEquals(code, e.code)
            }
        }
        assertFalse(sessions.cleared)
        assertEquals(0, gotrue.requestCount)
    }

    @Test
    fun `a late refusal does not end a newer sign-in`() = runTest {
        api.dispatcher = object : mockwebserver3.Dispatcher() {
            override fun dispatch(request: mockwebserver3.RecordedRequest): MockResponse {
                if (request.headers["Authorization"] == "Bearer token-2") sessions.flow.value = liveSession("token-3")
                return MockResponse(code = 401, body = """{"error":{"code":"unauthorized","message":"nope"}}""")
            }
        }
        gotrue.enqueue(
            MockResponse(
                body = """{"access_token":"token-2","refresh_token":"refresh-2",
                    "expires_in":3600,"user":{"id":"user-1","email":"a@b.c"}}""",
            ),
        )
        val client = client()
        var signedOut = 0
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { client.signedOut.collect { signedOut++ } }
        try {
            client.get<Pong>("/v1/me")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(ApiErrorCode.UNAUTHORIZED, e.code)
        }
        assertFalse(sessions.cleared)
        assertEquals(0, signedOut)
        assertEquals("token-3", sessions.flow.value?.accessToken)
    }

    @Test
    fun `an expired token refreshes proactively before the request`() = runTest {
        sessions.flow.value = liveSession().copy(
            expiresAt = System.currentTimeMillis() / 1000 - 10,
        )
        gotrue.enqueue(
            MockResponse(
                body = """{"access_token":"token-2","refresh_token":"refresh-2",
                    "expires_in":3600,"user":{"id":"user-1","email":"a@b.c"}}""",
            ),
        )
        api.enqueue(MockResponse(body = """{"ok":true}"""))

        val result: Pong = client().get("/v1/me")
        assertTrue(result.ok)
        assertEquals("Bearer token-2", api.takeRequest().headers["Authorization"])
        assertNotNull(sessions.flow.value)
    }

    // --- #268: a bad minute at the auth server is not a dead session ---

    @Test
    fun `a 429 during refresh keeps the session`() = runTest {
        // A whole crew behind one office IP hits GoTrue's refresh rate limit.
        // The refresh token is untouched; signing everyone out would cost each
        // of them a full re-login for a limit that clears in seconds.
        sessions.flow.value = liveSession().copy(
            expiresAt = System.currentTimeMillis() / 1000 - 10,
        )
        gotrue.enqueue(MockResponse(code = 429, body = """{"msg":"rate limited"}"""))

        try {
            client().get<Pong>("/v1/me")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(429, e.httpStatus)
        }
        assertFalse(sessions.cleared)
        assertNotNull(sessions.flow.value)
    }

    @Test
    fun `a 503 during refresh keeps the session`() = runTest {
        // Supabase returns 503 for half a minute during a platform deploy.
        sessions.flow.value = liveSession().copy(
            expiresAt = System.currentTimeMillis() / 1000 - 10,
        )
        gotrue.enqueue(MockResponse(code = 503, body = """{"msg":"unavailable"}"""))

        try {
            client().get<Pong>("/v1/me")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(503, e.httpStatus)
        }
        assertFalse(sessions.cleared)
        assertNotNull(sessions.flow.value)
    }

    @Test
    fun `only the server refusing the token counts as a dead session`() {
        // The rule both clients share: a 4xx is a rejection, everything else
        // is weather (iOS Core/ApiError.swift).
        assertTrue(ApiException(ApiErrorCode.NETWORK, "offline", 0).isTransient())
        assertTrue(ApiException(ApiErrorCode.RATE_LIMITED, "slow down", 429).isTransient())
        assertTrue(ApiException(ApiErrorCode.INTERNAL_ERROR, "boom", 500).isTransient())
        assertTrue(ApiException(ApiErrorCode.INTERNAL_ERROR, "gateway", 503).isTransient())
        assertFalse(ApiException(ApiErrorCode.UNAUTHORIZED, "gone", 400).isTransient())
        assertFalse(ApiException(ApiErrorCode.UNAUTHORIZED, "gone", 401).isTransient())
        assertFalse(ApiException(ApiErrorCode.FORBIDDEN, "no", 403).isTransient())
    }
}
