package com.loonext.android.core.net

import com.loonext.android.BuildConfig
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.auth.awaitText
import com.loonext.android.core.data.OfflineReadCache
import com.loonext.android.core.data.SavedTick
import com.loonext.android.core.data.isOfflineRead
import com.loonext.android.core.data.showSavedTicks
import com.loonext.android.core.diag.RecentErrors
import com.loonext.android.core.ownership.HandoverConfirmation
import com.loonext.android.core.ownership.ProofDemand
import com.loonext.android.core.ownership.ProofDesk
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

/**
 * The /v1 API client: bearer injection from [SessionStore], X-Company-Id
 * tenancy header, proactive token refresh, single-flight refresh on 401,
 * SPEC §7 envelope decoding, and Idempotency-Key passthrough for the send
 * paths that require it.
 */
class ApiClient(
    val http: OkHttpClient,
    private val baseUrl: String,
    private val sessionStore: SessionSource,
    private val supabaseAuth: SupabaseAuth,
    private val offlineReads: OfflineReadCache? = null,
    private val isOffline: () -> Boolean = { false },
    /** D226: ticks still waiting for a signal, shown in everything that is read. */
    private val savedTicks: suspend () -> List<SavedTick> = { emptyList() },
    /** Where a request waits while the person types the code the server wants first. */
    val proofs: ProofDesk = ProofDesk(CoroutineScope(SupervisorJob() + Dispatchers.Default)),
) {
    companion object {
        /**
         * #195 F8 — the telephony-critical endpoints that must never queue
         * behind the process-start cache-warmer burst: the Telnyx token mint
         * and every live-call signal (ring-me / state / decline / by-leg).
         * These ride [telephonyHttp]'s private dispatcher + connection pool,
         * so ten screen prefetches on a cold cell socket cannot starve the
         * one request a ringing call is waiting on.
         */
        fun isTelephonyCriticalPath(path: String): Boolean =
            path == "/v1/webrtc/token" || path.startsWith("/v1/calls/live/")
    }

    /** #195 F8: own dispatcher + pool; shares TLS/timeouts with [http]. */
    private val telephonyHttp: OkHttpClient = http.newBuilder()
        .dispatcher(okhttp3.Dispatcher())
        .connectionPool(okhttp3.ConnectionPool(3, 5, java.util.concurrent.TimeUnit.MINUTES))
        .build()

    /**
     * #555/#549: `coerceInputValues` is the one that matters, and its absence was
     * a whole class of blank screen.
     *
     * kotlinx.serialization tolerates a MISSING key on a property with a default
     * and THROWS on an explicit `null` unless the property is nullable. PostgREST
     * emits an explicit null for every nullable column it selects. So
     * `ConversationDetail.spam_signals` — `List<SpamSignal> = emptyList()`, backed
     * by a nullable jsonb column the spam classifier fills in later — made
     * `GET /v1/conversations/:id` undecodable for every thread that had never been
     * scored, which is most of them. Tapping a call entry opens that thread, the
     * decode threw, and `Throwable.userMessage()` turned it into "Something went
     * wrong." with the reason discarded.
     *
     * That was ONE of about two hundred fields with the same shape. Coercing an
     * explicit null onto the declared default fixes the class rather than the
     * instance, and `NullTolerantDecodeTest` pins both the flag and the behaviour.
     *
     * The cost, stated: an invalid ENUM value now also falls back to its default
     * rather than throwing, so a server sending a state this build has not heard of
     * degrades quietly instead of blanking the screen. That is the right trade for
     * a phone in a truck — and it is only quiet because the decode failures that
     * DO remain are now recorded (see `userMessage`), not because nobody is
     * watching.
     */
    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        encodeDefaults = true
        coerceInputValues = true
    }

    private val refreshMutex = Mutex()

    private val _signedOut = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Fires when the refresh token itself is rejected — UI returns to login. */
    val signedOut: SharedFlow<Unit> = _signedOut

    /** Fires with every fresh access token — realtime re-auths from this. */
    private val _tokenRefreshed = MutableSharedFlow<String>(extraBufferCapacity = 1)
    val tokenRefreshed: SharedFlow<String> = _tokenRefreshed

    suspend inline fun <reified T> get(
        path: String,
        query: Map<String, String?> = emptyMap(),
        companyId: String? = null,
        /** Fails with no signal, where others get what the phone kept. */
        onlyFresh: Boolean = false,
    ): T = readGet(path, query, companyId, onlyFresh) { value -> decodeBody(path, value) }

    /** What the phone kept of this, without asking the server. */
    internal suspend inline fun <reified T> kept(path: String, query: Map<String, String?>, companyId: String): T? =
        keptBody(path, query, companyId)?.let { body -> runCatching { decodeBody<T>(path, body) }.getOrNull() }

    @PublishedApi
    internal suspend fun keptBody(path: String, query: Map<String, String?>, companyId: String): String? {
        val userId = sessionStore.current()?.userId ?: return null
        val body = offlineReads?.read(keptKey(userId, companyId, path, query)) ?: return null
        return showSavedTicks(body, query, savedTicks()).takeIf { sessionStore.current()?.userId == userId }
    }

    /** Whether this opens with no signal. */
    internal suspend fun isKept(path: String, companyId: String): Boolean {
        val userId = sessionStore.current()?.userId ?: return false
        return offlineReads?.has(keptKey(userId, companyId, path, emptyMap())) == true
    }

    /** Each changes when what the phone kept of it is gone, or may be old. */
    internal val keptClears get() = offlineReads?.clears ?: 0
    internal val plannerChanges get() = offlineReads?.plannerChanges ?: 0
    internal val contactChanges get() = offlineReads?.contactChanges ?: 0

    internal suspend fun forgetContactsBefore(time: Long, companyId: String, needed: Collection<String>) {
        val userId = sessionStore.current()?.userId ?: return
        offlineReads?.forgetContactsBefore(time, needed.map { keptKey(userId, companyId, "/v1/contacts/${pathSegment(it)}", emptyMap()) })
    }

    /**
     * What the phone keeps is for somebody who [sees] these numbers in this role. When one of them is
     * gone, all of it goes. Returns whether it did. This is asked each time the numbers are read, because
     * the word that they changed doesn't reach a phone in a pocket.
     */
    suspend fun keepOnlyFor(companyId: String, sees: List<String>): Boolean {
        val cache = offlineReads ?: return false
        val userId = sessionStore.current()?.userId ?: return false
        val key = keptKey(userId, companyId, "sees", emptyMap())
        val before = cache.read(key)?.split(',').orEmpty()
        val isLess = !sees.containsAll(before)
        if (isLess) cache.clear()
        cache.write(key, sees.joinToString(",")) { sessionStore.current()?.userId == userId }
        return isLess
    }

    /**
     * Reads a changed customer again where the phone keeps them. Null is several at once. A customer who
     * is gone is also in their tasks and visits, so then everything goes, and this returns true.
     */
    suspend fun renewKeptContact(companyId: String, contactId: String?): Boolean {
        val cache = offlineReads ?: return false
        if (contactId == null) {
            cache.forgetContacts()
            return true
        }
        val path = "/v1/contacts/${pathSegment(contactId)}"
        val userId = sessionStore.current()?.userId ?: return false
        val key = keptKey(userId, companyId, path, emptyMap())
        val used = cache.doubt(key) ?: return false
        try {
            readGet(path, emptyMap(), companyId, onlyFresh = true) { }
            cache.setUsed(key, used)
        } catch (failure: ApiException) {
            if (failure.httpStatus !in setOf(403, 404, 410)) return false
            cache.clear()
            return true
        }
        return false
    }

    private fun keptKey(userId: String, companyId: String, path: String, query: Map<String, String?>): String = json.encodeToString(
        listOf(userId, companyId, path) + query.toSortedMap().mapNotNull { (name, value) -> value?.let { listOf(name, it) } }.flatten(),
    )

    @PublishedApi
    internal suspend fun <T> readGet(
        path: String,
        query: Map<String, String?>,
        companyId: String?,
        onlyFresh: Boolean,
        decode: (String) -> T,
    ): T {
        val cache = offlineReads
        val userId = if (cache != null && companyId != null) sessionStore.current()?.userId else null
        if (cache == null || companyId == null || userId == null || !isOfflineRead(path, query, userId)) {
            return decode(showSavedTicks(raw("GET", path, query = query, companyId = companyId), query, savedTicks()))
        }
        val key = keptKey(userId, companyId, path, query)
        val asked = cache.mark(key)
        suspend fun fromCache(): T? {
            if (onlyFresh) return null
            val saved = cache.read(key) ?: return null
            if (sessionStore.current()?.userId != userId) return null
            return runCatching { decode(showSavedTicks(saved, query, savedTicks())) }.getOrNull()
        }
        if (isOffline()) fromCache()?.let { return it }
        return try {
            val body = raw("GET", path, query = query, companyId = companyId, expectedUserId = userId)
            val response = decode(showSavedTicks(body, query, savedTicks()))
            cache.write(key, body) { sessionStore.current()?.userId == userId && asked == cache.mark(key) }
            response
        } catch (failure: ApiException) {
            if (failure.httpStatus in setOf(401, 403, 404, 410)) cache.remove(key)
            if (failure.code == ApiErrorCode.NETWORK) fromCache()?.let { return it }
            throw failure
        }
    }

    suspend inline fun <reified T, reified B> post(
        path: String,
        body: B,
        companyId: String? = null,
        idempotencyKey: String? = null,
        expectedUserId: String? = null,
        query: Map<String, String?> = emptyMap(),
    ): T = decodeBody(
        path,
        raw(
            "POST",
            path,
            query = query,
            body = json.encodeToString(body),
            companyId = companyId,
            idempotencyKey = idempotencyKey,
            expectedUserId = expectedUserId,
        ),
    )

    suspend inline fun <reified T> post(
        path: String,
        companyId: String? = null,
        expectedUserId: String? = null,
        query: Map<String, String?> = emptyMap(),
    ): T = decodeBody(
        path,
        raw("POST", path, query, body = "{}", companyId = companyId, expectedUserId = expectedUserId),
    )

    suspend inline fun <reified T, reified B> patch(
        path: String,
        body: B,
        companyId: String? = null,
        expectedUserId: String? = null,
    ): T = decodeBody(
        path,
        raw("PATCH", path, body = json.encodeToString(body), companyId = companyId, expectedUserId = expectedUserId),
    )

    suspend inline fun <reified T, reified B> put(
        path: String,
        body: B,
        companyId: String? = null,
    ): T = decodeBody(
        path,
        raw("PUT", path, body = json.encodeToString(body), companyId = companyId),
    )

    /**
     * Decode a SUCCESSFUL (2xx) response body. A mismatch between the client
     * model and what the server sent throws [ApiDecodeException] — distinct
     * from [ApiException] because the ACTION ALREADY SUCCEEDED server-side.
     * Mutation callers must treat it as success (toast success + refetch),
     * never as a failed action: conflating the two is how "task created but
     * 'Something went wrong' shown" happened (and the decline-mine crash
     * before it). The mismatch itself is a client-model bug to report, not a
     * user-facing failure.
     */
    inline fun <reified T> decodeBody(path: String, bodyText: String): T = try {
        json.decodeFromString(bodyText)
    } catch (cause: Exception) {
        // #555: recorded HERE, at the one place these are constructed, rather than
        // inside the formatter that turns them into a sentence. A decode failure
        // used to be completely anonymous — the caller caught it, showed
        // "Something went wrong.", and the path and the missing field went nowhere.
        // The founder could see the screen and nobody could see the reason.
        //
        // RecentErrors scrubs phone numbers and emails and keeps a bounded ring
        // that the support email carries, so the next report can arrive with
        // the failing route attached instead of a description of a blank page.
        RecentErrors.record("decode $path ${decodeSummary(cause)}")
        throw ApiDecodeException(path, cause)
    }

    suspend fun delete(path: String, companyId: String? = null, query: Map<String, String?> = emptyMap()) {
        raw("DELETE", path, query = query, companyId = companyId)
    }

    /**
     * DELETE whose response body matters. Most of ours return 204 and the
     * plain [delete] is right; account deletion (#346) reports what it
     * actually did, and a screen that says "deleted" without reading that is
     * guessing.
     */
    suspend inline fun <reified T> deleteReturning(
        path: String,
        companyId: String? = null,
        query: Map<String, String?> = emptyMap(),
    ): T = decodeBody(path, raw("DELETE", path, query = query, companyId = companyId))

    /**
     * Execute a request and return the response body text. When the server wants a code first,
     * the person is asked for it and the same request goes out again.
     */
    suspend fun raw(
        method: String,
        path: String,
        query: Map<String, String?> = emptyMap(),
        body: String? = null,
        companyId: String? = null,
        idempotencyKey: String? = null,
        expectedUserId: String? = null,
    ): String {
        val isPlannerChange = method != "GET" && path.startsWith("/v1/planner")
        val answer = try {
            send(method, path, query, body, companyId, idempotencyKey, expectedUserId)
        } catch (refusal: ApiException) {
            if (isPlannerChange && refusal.code == ApiErrorCode.NETWORK) offlineReads?.doubtPlanner()
            val userId = sessionStore.current()?.userId
            if (refusal.prove == null || companyId == null || userId == null) throw refusal
            proofs.outlastingTheScreen {
                prove(refusal, companyId, userId)
                // An authenticator set up during this sign-in is followed by the emailed code.
                try {
                    send(method, path, query, body, companyId, idempotencyKey, userId)
                } catch (next: ApiException) {
                    if (next.prove == null || next.code == refusal.code) throw next
                    prove(next, companyId, userId)
                    send(method, path, query, body, companyId, idempotencyKey, userId)
                }
            }
        }
        if (isPlannerChange) offlineReads?.forgetPlanner()
        return answer
    }

    /** Returns once the person proved it. Throws [refusal] when nobody can be asked. */
    private suspend fun prove(refusal: ApiException, companyId: String, userId: String) {
        val kind = HandoverConfirmation.kindOf(refusal.code) ?: throw refusal
        val action = refusal.prove ?: throw refusal
        val given = proofs.ask(ProofDemand(kind, action, companyId, userId)) ?: throw refusal
        if (!given) {
            throw ApiException(
                refusal.code,
                refusal.message,
                refusal.httpStatus,
                messageKey = "common.errCodeNotEntered",
            )
        }
    }

    /**
     * One request, as the signed-in person. 401 triggers ONE
     * single-flight refresh + retry; a second 401 (or a failed refresh) signs
     * the user out.
     */
    private suspend fun send(
        method: String,
        path: String,
        query: Map<String, String?>,
        body: String?,
        companyId: String?,
        idempotencyKey: String?,
        expectedUserId: String?,
    ): String {
        val session = freshSession() ?: throw ApiException(
            ApiErrorCode.UNAUTHORIZED,
            "You're signed out.",
            401,
            messageKey = "common.errSignedOut",
        )
        val first =
            execute(method, path, query, body, session.requireUser(expectedUserId), companyId, idempotencyKey)
        if (first.status != 401) return first.expectSuccess(json)

        // Access token rejected — refresh once (single-flight) and retry.
        // Force past the expiry check: the server just told us it's dead.
        val refreshed = refreshNow(staleToken = session.accessToken)
        if (refreshed == null) {
            _signedOut.tryEmit(Unit)
            throw ApiException(
                ApiErrorCode.UNAUTHORIZED,
                "Session expired.",
                401,
                messageKey = "common.errSessionExpired",
            )
        }
        val second =
            execute(method, path, query, body, refreshed.requireUser(expectedUserId), companyId, idempotencyKey)
        if (second.status == 401) {
            // A freshly issued token was refused, so the server has ended this session.
            if (endSession(refreshed)) _signedOut.tryEmit(Unit)
        }
        return second.expectSuccess(json)
    }

    /** Clears [refused]. False when somebody has signed in again since it was used, and stays signed in. */
    private suspend fun endSession(refused: Session): Boolean = refreshMutex.withLock {
        val current = sessionStore.current() ?: return@withLock true
        if (current.accessToken != refused.accessToken) return@withLock false
        withContext(NonCancellable) { sessionStore.clear() }
        true
    }

    private fun Session.requireUser(expectedUserId: String?): String {
        if (expectedUserId != null && userId != expectedUserId) {
            throw CancellationException()
        }
        return accessToken
    }

    /** Returns a session whose access token is not (about to be) expired. */
    suspend fun freshSession(): Session? {
        val session = sessionStore.current() ?: return null
        if (!session.isExpired()) return session
        return refreshNow()
    }

    /**
     * Single-flight refresh. [staleToken] is the access token the server just
     * rejected — when the stored token still equals it, refresh even if the
     * clock says it's fine; when it differs, someone already refreshed.
     */
    private suspend fun refreshNow(staleToken: String? = null): Session? =
        refreshMutex.withLock {
        val current = sessionStore.current() ?: return null
        val alreadyReplaced = staleToken != null && current.accessToken != staleToken
        if ((staleToken == null || alreadyReplaced) && !current.isExpired()) return current
        return try {
            // GoTrue ROTATES the refresh token: the moment the call returns, the
            // one in the store is spent. Every caller here is cancellable (each
            // rememberCacheFirst LaunchedEffect is re-keyed on realtime ticks and
            // cancelled on navigation), and Call.await() propagates cancellation —
            // so without this shield a cancelled screen fetch could abort between
            // the rotation and the save, leaving the store holding a token the
            // server has already revoked and forcing a spurious sign-out. The
            // mutex serialises refreshes but is not a cancellation shield.
            // NonCancellable keeps rotate+persist together; the cancelled caller
            // still returns immediately afterwards.
            withContext(NonCancellable) {
                val next = supabaseAuth.refresh(current.refreshToken).toSession()
                sessionStore.save(next)
                _tokenRefreshed.tryEmit(next.accessToken)
                next
            }
        } catch (cause: ApiException) {
            // Transient — keep the session (iOS parity, ApiClient.swift). Only
            // a network error counted as transient here, so a Supabase 5xx
            // during a platform blip, or a GoTrue 429 when a whole crew shares
            // one office IP, fell through to the clear() below and signed
            // someone out of a session that was still perfectly valid. This
            // path runs roughly hourly on every active device. A refresh token
            // is only actually dead when the server SAYS so (a 4xx), and
            // losing it costs a full re-login.
            if (cause.isTransient()) throw cause
            // Refresh token rejected — the session is truly dead.
            sessionStore.clear()
            null
        }
    }

    class RawResponse(
        val status: Int,
        val bodyText: String,
        /** #253: what was being called, so a recorded failure can be looked up. */
        private val label: String = "",
    ) {
        fun expectSuccess(json: Json): String {
            if (status in 200..299) return bodyText
            val parsed = try {
                json.decodeFromString<ErrorEnvelope>(bodyText)
            } catch (_: Exception) {
                null
            }
            val code = parsed?.error?.code ?: ApiErrorCode.INTERNAL_ERROR
            // #253: every API failure the app ever sees passes through here,
            // which makes it the one place a recent-errors ring can be filled
            // without asking three hundred call sites to remember. The path
            // goes in with the status: "500" alone cannot be looked up.
            val requestId = parsed?.error?.request_id
            // #555: the reference goes in the ring too, so the line the support
            // email carries is the line that finds the failure in the logs.
            RecentErrors.record(
                listOfNotNull(label, "$status", code, requestId).joinToString(" ").trim(),
            )
            // #228: the server's English sentence remains useful to old builds
            // and diagnostics. New endpoints may pair it with a catalogue key,
            // which keeps the same specific instruction in the reader's locale.
            // Only a locally composed fallback invents its key here.
            val serverMessage = parsed?.error?.message
            throw ApiException(
                code = code,
                message = serverMessage ?: "Something went wrong. Try again.",
                httpStatus = status,
                requestId = requestId,
                messageKey = parsed?.error?.message_key
                    ?: if (serverMessage == null) "common.somethingWentWrong" else null,
                messageVars = parsed?.error?.message_vars.orEmpty(),
                prove = parsed?.error?.prove,
            )
        }
    }

    private suspend fun execute(
        method: String,
        path: String,
        query: Map<String, String?>,
        body: String?,
        accessToken: String,
        companyId: String?,
        idempotencyKey: String?,
    ): RawResponse {
        val url = apiUrl(baseUrl, path, query)
        val requestBody: RequestBody? = body?.toRequestBody(JSON_MEDIA)
        val request = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $accessToken")
            // #236: which app is calling, so the signed-in-devices list can
            // say "Android app" instead of guessing from a user agent. Set
            // here, on every request — one that skipped it would show up in
            // somebody's security screen as an unrecognised device.
            .header("X-Client", "android")
            // #339: which build. Same reasoning as X-Client — a request that
            // omitted it reports as "no version", which is the bucket a
            // server-set floor blocks.
            .header("X-App-Version", BuildConfig.VERSION_NAME)
            .apply {
                if (companyId != null) header("X-Company-Id", companyId)
                if (idempotencyKey != null) header("Idempotency-Key", idempotencyKey)
            }
            .method(method, requestBody)
            .build()
        // #195 F8: telephony-critical calls ride their own dispatcher/pool.
        val client = if (isTelephonyCriticalPath(path)) telephonyHttp else http
        val answer = try {
            client.newCall(request).awaitText()
        } catch (cause: IOException) {
            // "The server said no" and "the server was never reached" are the
            // two answers a support conversation is actually trying to tell
            // apart, so they are recorded as different lines.
            RecentErrors.record("$method $path unreachable")
            throw ApiException(
                ApiErrorCode.NETWORK,
                "Can't reach Loonext. Check your connection.",
                0,
                messageKey = "common.errNetwork",
            )
        }
        return RawResponse(answer.status, answer.text, label = "$method $path")
    }
}
