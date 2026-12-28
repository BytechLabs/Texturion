package com.loonext.android.telephony

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.WebRtcToken
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

/**
 * SoftphoneCore against a suspend-fake [CallsApi] and a fake SDK.
 *
 * DETERMINISM (this class was flaky on CI — two different tests, two runs):
 * the old harness used a real ApiClient + MockWebServer, so every api call
 * resumed the core's coroutines on OkHttp threads — OUTSIDE the
 * kotlinx-coroutines-test scheduler. With an Unconfined core scope that let
 * OkHttp threads run core state transitions concurrently with the test
 * thread (and let runTest fast-forward virtual time past delay-based
 * retries/watchdogs while real IO was in flight). Now:
 *  - [FakeCallsApi] answers inline in the caller's coroutine — ZERO foreign
 *    threads (ApiClient's HTTP behavior stays covered by
 *    core/net/ApiClientTest);
 *  - the core's scope runs on a StandardTestDispatcher sharing runTest's
 *    scheduler, so every `scope.launch` inside the core is queued and runs
 *    only when the test pumps it (`runCurrent()`) or suspends into it;
 *  - after every fire-and-forget action the test pumps, then asserts —
 *    one thread, one ordered queue, no interleaving left to chance.
 *
 * Covered invariants: #213 server-dialed outbound (placeCall does NOT dial —
 * it authorizes, shows a "Calling…" chip, then auto-answers the server-dialed
 * placer (op) INVITE correlated by X-Loonext-Session=S, with cancel-declines and
 * an honest timeout), by-leg resolution on inbound answer, mint-on-connect
 * (never per call), the call-waiting invariants, and the calls-v3 §10 client
 * protocol — ring-me eligibility (push while a leg is
 * live never rings; the §6 `no_local_leg` attestation; the recent_leg retry),
 * presentation dismissal on a ringing-exit (`call.updated` / `call_end` push,
 * SILENCE only — never a client hangup), and §10.1.4 one-presentation-per-
 * device (duplicate/over-ceiling INVITEs held silent, promoted when a slot
 * frees).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SoftphoneCoreTest {
    // The exact base64 the server would mint: btoa('oc_customer|<to>|<nonce>').
    private val serverClientState: String = java.util.Base64.getEncoder().encodeToString(
        "oc_customer|+15552223333|nonce-1".toByteArray(Charsets.UTF_8),
    )

    private val tokenMints = AtomicInteger(0)
    private var beforeMintReturns: () -> Unit = {}
    private val byLegHits = AtomicInteger(0)

    /** #211: the server-minted call_session_id (S) POST /calls/browser returns.
     *  Null models a pre-#211 / kill-switch server that emits no id. */
    private var authCallSessionId: String? = null

    /** Every key the by-leg resolve was issued with (#208 C1: must be a ccid). */
    private val byLegCcids = mutableListOf<String>()

    /** What the always-200 `/state` read (§8.1) answers per session. */
    private var sessionStateBehavior: (String) -> LiveSessionState = { session ->
        LiveSessionState(call_session_id = session, state = CallWakePolicy.STATE_RINGING)
    }

    /** The ring-me ack to return (§8.3), plus a record of every request's
     *  `no_local_leg` value — the §6 attestation, always `true` from v3. */
    private var ringMeBehavior: () -> RingAck =
        { RingAck(ok = true, rang = true, state = CallWakePolicy.STATE_RINGING) }
    private val ringMeNoLocalLeg = mutableListOf<Boolean>()
    private val authorizedFor = mutableListOf<String>()
    private val ringMeTransferIds = mutableListOf<String?>()

    /** Every session the per-session fast-path decline POSTed (#171 R1). */
    private val declinedSessions = mutableListOf<String>()
    private var declineFailure: Throwable? = null

    /** How many times the universal member-scoped decline-mine POSTed (#171 R1). */
    private val declineMineCalls = AtomicInteger(0)

    @Before
    fun setUp() {
        tokenMints.set(0)
        byLegHits.set(0)
        authCallSessionId = null
        byLegCcids.clear()
        sessionStateBehavior = { session ->
            LiveSessionState(call_session_id = session, state = CallWakePolicy.STATE_RINGING)
        }
        ringMeBehavior = { RingAck(ok = true, rang = true, state = CallWakePolicy.STATE_RINGING) }
        ringMeNoLocalLeg.clear()
        ringMeTransferIds.clear()
        declinedSessions.clear()
        declineMineCalls.set(0)
    }

    /**
     * Direct suspend-function fake of the [CallsApi] seam. Every call completes
     * synchronously in the caller's coroutine — the test scheduler owns every
     * hop (ApiClient's HTTP behavior stays covered by core/net/ApiClientTest).
     */
    private inner class FakeCallsApi : CallsApi {
        override suspend fun mintToken(companyId: String): WebRtcToken {
            tokenMints.incrementAndGet()
            beforeMintReturns()
            return WebRtcToken(token = "telnyx-jwt", sip_username = "sip-u1", expires_in_hours = 24)
        }

        override suspend fun authorizeBrowserCall(
            companyId: String,
            conversationId: String?,
            contactId: String?,
            to: String?,
            phoneNumberId: String?,
            contactPhoneE164: String?,
        ): BrowserCallAuth {
            authorizedFor += companyId
            return BrowserCallAuth(
                from = "+15550001111",
                to = "+15552223333",
                client_state = serverClientState,
                call_session_id = authCallSessionId,
            )
        }

        override suspend fun resolveByLeg(companyId: String, legCcid: String): LegResolution {
            byLegHits.incrementAndGet()
            byLegCcids += legCcid
            return LegResolution(call_session_id = "sess-real")
        }

        override suspend fun liveFacts(companyId: String, sessionId: String): LiveCallFacts =
            throw ApiException(ApiErrorCode.NOT_FOUND, "No route.", 404)

        override suspend fun sessionState(companyId: String, sessionId: String): LiveSessionState =
            sessionStateBehavior(sessionId)

        override suspend fun transferTargets(companyId: String, sessionId: String): TransferTargets =
            throw ApiException(ApiErrorCode.NOT_FOUND, "No route.", 404)

        override suspend fun startConsult(companyId: String, sessionId: String, targetUserId: String): TransferAck =
            TransferAck("consulting")

        override suspend fun completeConsult(companyId: String, sessionId: String): TransferAck =
            TransferAck("transferred")

        override suspend fun cancelConsult(companyId: String, sessionId: String): TransferAck =
            TransferAck("cancelled")

        override suspend fun blindTransfer(
            companyId: String,
            sessionId: String,
            targetUserId: String,
        ): TransferAck = throw ApiException(ApiErrorCode.NOT_FOUND, "No route.", 404)

        override suspend fun ringMe(
            companyId: String,
            sessionId: String,
            noLocalLeg: Boolean,
            transferId: String?,
        ): RingAck {
            ringMeNoLocalLeg += noLocalLeg
            ringMeTransferIds += transferId
            return ringMeBehavior()
        }

        override suspend fun decline(companyId: String, sessionId: String): DeclineAck {
            declinedSessions += sessionId
            declineFailure?.let { throw it }
            return DeclineAck(declined = true, state = "voicemail_greeting")
        }

        override suspend fun declineMine(companyId: String): DeclineMineAck {
            declineMineCalls.incrementAndGet()
            return DeclineMineAck(declined = true)
        }
    }

    private class FakeHandle(
        override val id: String,
        override val callControlId: String? = null,
        override val telnyxSessionId: String? = null,
    ) : SdkCallHandle {
        val phaseFlow = MutableStateFlow<CallPhase?>(null)
        override val phases: Flow<CallPhase?> = phaseFlow

        var accepted: String? = null
        var ended = false
        var holdToggles = 0
        var lastMuted: Boolean? = null
        val dtmfDigits = StringBuilder()

        /** #168A: simulate the SDK throwing out of acceptCall. */
        var acceptThrows: Throwable? = null

        override fun accept(destinationNumber: String) {
            acceptThrows?.let { throw it }
            accepted = destinationNumber
        }

        override fun end() {
            ended = true
            phaseFlow.value = CallPhase.ENDED
        }

        override fun toggleHold() {
            holdToggles++
        }

        override fun setMuted(muted: Boolean) {
            lastMuted = muted
        }

        override fun dtmf(digit: String) {
            dtmfDigits.append(digit)
        }
    }

    private class FakeSdk : SdkClient {
        private val _events = MutableSharedFlow<SdkEvent>(extraBufferCapacity = 32)
        override val events: SharedFlow<SdkEvent> = _events

        data class Placed(
            val callerIdName: String,
            val callerIdNumber: String,
            val destinationNumber: String,
            val clientState: String,
        )

        var connects = 0
        var disconnects = 0
        var readyOnConnect = true
        var nextOutboundSessionId: String? = null
        val placed = mutableListOf<Placed>()
        val outboundHandles = mutableListOf<FakeHandle>()

        override fun connect(token: String, callerIdName: String) {
            connects++
            if (readyOnConnect) _events.tryEmit(SdkEvent.Ready)
        }

        override fun disconnect() {
            disconnects++
        }

        override fun newCall(
            callerIdName: String,
            callerIdNumber: String,
            destinationNumber: String,
            clientState: String,
        ): SdkCallHandle {
            placed += Placed(callerIdName, callerIdNumber, destinationNumber, clientState)
            return FakeHandle("out-${placed.size}", telnyxSessionId = nextOutboundSessionId)
                .also { outboundHandles += it }
        }

        override fun setAudioRoute(route: AudioRoute) = Unit

        fun ring(
            handle: FakeHandle,
            name: String? = "Dana",
            number: String? = "+15557778888",
            headerSession: String? = null,
            headerCaller: String? = null,
            headerCallerName: String? = null,
            headerLegKind: String? = null,
        ) {
            val headers = buildList {
                headerSession?.let { add(TelecomCallReducer.HEADER_NAME to it) }
                headerCaller?.let { add(TelecomCallReducer.CALLER_HEADER_NAME to it) }
                headerCallerName?.let { add(TelecomCallReducer.CALLER_NAME_HEADER_NAME to it) }
                headerLegKind?.let { add(TelecomCallReducer.LEG_HEADER_NAME to it) }
            }
            _events.tryEmit(SdkEvent.Incoming(handle, name, number, customHeaders = headers))
        }

        /** A connection error, such as no network. The SDK keeps the call and reconnects. */
        fun fail() {
            _events.tryEmit(SdkEvent.Error("No Network Connection"))
        }

        /** #195 F1: the socket died (client rebuild ahead) — the zombie source. */
        fun drop() {
            _events.tryEmit(SdkEvent.Disconnected)
        }
    }

    private class Harness(
        val core: SoftphoneCore,
        val sdk: FakeSdk,
        val scope: CoroutineScope,
    )

    private fun TestScope.harness(
        virtualClock: Boolean = false,
        placementTimeoutMs: Long = 20_000,
        locale: String = MessageLocale.DEFAULT,
    ): Harness {
        // The core's scope shares runTest's scheduler through a
        // StandardTestDispatcher: every launch inside SoftphoneCore is queued
        // on the (single-threaded, virtual-time) test scheduler and runs only
        // under runCurrent()/first{} — never eagerly, never on another thread.
        // [virtualClock] additionally pins the core's `now` to the scheduler's
        // virtual time, so wall-clock policies (the #195 F2 ring TTL) can be
        // driven deterministically with advanceTimeBy. [placementTimeoutMs] pins
        // the #213 op-INVITE wait so the timeout path is drivable with advanceTimeBy.
        val scope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler))
        val sdk = FakeSdk()
        val core = if (virtualClock) {
            SoftphoneCore(
                FakeCallsApi(), sdk, scope,
                now = { testScheduler.currentTime },
                placementTimeoutMs = placementTimeoutMs,
                translate = { key -> AppStrings.translate(locale, key) },
            )
        } else {
            SoftphoneCore(
                FakeCallsApi(),
                sdk,
                scope,
                placementTimeoutMs = placementTimeoutMs,
                translate = { key -> AppStrings.translate(locale, key) },
            )
        }
        return Harness(core, sdk, scope)
    }

    /** Total-predicate wait — suspending into first{} drives the scheduler
     *  through start()'s mint→connect→Ready chain; nothing sampled early. */
    private suspend fun SoftphoneCore.awaitReady() {
        state.first { it.status == SoftphoneStatus.READY }
    }

    // --------------------------------------------- outbound (#213 server-dialed)

    @Test
    fun `placeCall does NOT dial the customer - it authorizes and shows a Calling chip`() = runTest {
        // #213: the client no longer dials. placeCall authorizes, registers a
        // pending placement keyed on S, and shows a CONNECTING outbound "Calling…"
        // chip for the customer — no newCall, no client-side customer leg.
        authCallSessionId = "S-op"
        val h = harness()
        h.core.start("company-1", "Sam")
        h.core.awaitReady()

        h.core.placeCall(displayName = "Ari", to = "+15552223333")
        runCurrent()

        assertTrue("the client NEVER dials the customer (#213)", h.sdk.placed.isEmpty())
        val call = h.core.state.value.calls.single()
        assertEquals(CallPhase.CONNECTING, call.phase)
        assertEquals(CallDirection.OUTBOUND, call.direction)
        assertEquals("the chip is the customer", "+15552223333", call.peerNumber)
        assertEquals("Ari", call.peerName)
        assertEquals("S is stamped at placement", "S-op", call.sessionId)
        assertEquals("no by-leg resolve for an outbound placement", 0, byLegHits.get())
        h.scope.cancel()
    }

    @Test
    fun `a server that returns no session fails placeCall honestly - no silent dead chip`() = runTest {
        // Calls v3 always mints S; if it is somehow absent there is no op INVITE to
        // correlate, so placeCall fails honestly rather than leaving a dead chip.
        authCallSessionId = null
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        try {
            h.core.placeCall(displayName = "Ari", to = "+15552223333")
            fail("expected conflict")
        } catch (cause: ApiException) {
            assertEquals(ApiErrorCode.CONFLICT, cause.code)
        }
        assertTrue("no dangling Calling… chip", h.core.state.value.calls.isEmpty())
        assertTrue(h.sdk.placed.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `the server-dialed op INVITE auto-answers and reconciles the Calling chip`() = runTest {
        // The server rings THIS member's own softphone as the placer (op) leg,
        // carrying X-Loonext-Session=S. The core auto-answers it and reconciles the
        // "Calling…" chip onto the real SDK call — still OUTBOUND to the customer,
        // never the inbound-ring path (no by-leg resolve; S already known).
        authCallSessionId = "S-op"
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.placeCall(displayName = "Ari", to = "+15552223333")
        runCurrent()
        assertEquals("placement:S-op", h.core.state.value.calls.single().id)

        val op = FakeHandle("op-leg-1")
        h.sdk.ring(op, name = "ignored", number = "+19995550100", headerSession = "S-op")
        runCurrent()

        assertEquals("the op INVITE is auto-answered", "+15552223333", op.accepted)
        assertFalse("auto-answer is not a decline", op.ended)
        val call = h.core.state.value.calls.single()
        assertEquals("the chip rekeys onto the real SDK call", "op-leg-1", call.id)
        assertEquals(CallDirection.OUTBOUND, call.direction)
        assertEquals("the customer stays the peer", "+15552223333", call.peerNumber)
        assertEquals("S-op", call.sessionId)
        assertEquals("op-leg-1", h.core.state.value.activeId)
        assertEquals("an op leg NEVER resolves by-leg (that is inbound-only)", 0, byLegHits.get())

        // It behaves as a normal outbound call from here — connects on ACTIVE.
        op.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        val active = h.core.state.value.calls.single()
        assertEquals(CallPhase.ACTIVE, active.phase)
        assertEquals("the server S survives (no SDK backfill)", "S-op", active.sessionId)
        h.scope.cancel()
    }

    @Test
    fun `an INVITE for a different session still rings as inbound - not swallowed by a placement`() = runTest {
        // A pending placement must only claim ITS OWN op leg (matching S). A genuine
        // inbound ring for another session presents normally.
        authCallSessionId = "S-op"
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.placeCall(displayName = "Ari", to = "+15552223333")
        runCurrent()

        val inbound = FakeHandle("in-9", callControlId = "ccid-9")
        h.sdk.ring(inbound, name = "Dana", number = "+15557778888", headerSession = "S-other")
        runCurrent()

        assertFalse("the unrelated INVITE is not declined", inbound.ended)
        val inboundCall = h.core.state.value.calls.first { it.id == "in-9" }
        assertEquals(CallDirection.INBOUND, inboundCall.direction)
        assertEquals(CallPhase.RINGING, inboundCall.phase)
        // The placement chip is untouched, still Calling….
        val placement = h.core.state.value.calls.first { it.id == "placement:S-op" }
        assertEquals(CallPhase.CONNECTING, placement.phase)
        h.scope.cancel()
    }

    @Test
    fun `cancelling during Calling declines the op INVITE when it arrives`() = runTest {
        // The member hangs up the "Calling…" chip before the op INVITE lands. The
        // placement is marked cancelled; when the op INVITE arrives it is DECLINED
        // (hung up) so the DO tears down the server-dialed customer leg.
        authCallSessionId = "S-op"
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.placeCall(displayName = "Ari", to = "+15552223333")
        runCurrent()

        h.core.hangup("placement:S-op")
        runCurrent()
        assertTrue("the Calling… chip is gone on cancel", h.core.state.value.calls.isEmpty())

        val op = FakeHandle("op-leg-1")
        h.sdk.ring(op, headerSession = "S-op")
        runCurrent()

        assertTrue("the op INVITE for a cancelled placement is declined", op.ended)
        assertTrue("it is never presented", h.core.state.value.calls.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `the server ending a pending placement clears Calling and suppresses late invites`() = runTest {
        authCallSessionId = "S-op"
        val h = harness(placementTimeoutMs = 20_000)
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.placeCall(displayName = "Ari", to = "+15552223333")

        h.core.onCallSessionUpdate("S-other", "ended_missed")
        h.core.onCallSessionUpdate("S-op", "answered")
        assertEquals(CallPhase.CONNECTING, h.core.state.value.calls.single().phase)

        h.core.onCallSessionUpdate("S-op", "ended_missed")
        assertTrue(h.core.state.value.calls.isEmpty())
        assertEquals("Call ended", h.core.state.value.error)

        for (id in listOf("op-late", "op-late-fork")) {
            val op = FakeHandle(id)
            h.sdk.ring(op, headerSession = "S-op")
            runCurrent()
            assertFalse(op.ended)
            assertNull(op.accepted)
        }
        advanceTimeBy(20_001)
        runCurrent()
        assertTrue(h.core.state.value.calls.isEmpty())
        assertEquals("Call ended", h.core.state.value.error)
        h.scope.cancel()
    }

    @Test
    fun `a placement response arriving after its terminal update stays closed`() = runTest {
        authCallSessionId = "S-op"
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onCallSessionUpdate("S-op", "ended_missed")

        h.core.placeCall(displayName = "Ari", to = "+15552223333")

        assertTrue(h.core.state.value.calls.isEmpty())
        assertEquals("Call ended", h.core.state.value.error)
        h.scope.cancel()
    }

    @Test
    fun `the op INVITE never arriving times the placement out with an honest error`() = runTest {
        authCallSessionId = "S-op"
        val h = harness(placementTimeoutMs = 20_000)
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.placeCall(displayName = "Ari", to = "+15552223333")
        runCurrent()
        assertEquals(CallPhase.CONNECTING, h.core.state.value.calls.single().phase)

        advanceTimeBy(20_001)
        runCurrent()

        assertTrue("the timed-out Calling… chip is dropped", h.core.state.value.calls.isEmpty())
        assertEquals(
            "Couldn't reach that number. Please try again.",
            h.core.state.value.error,
        )
        h.scope.cancel()
    }

    @Test
    fun `the token is minted on connect only - never per call`() = runTest {
        authCallSessionId = "S-A"
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        assertEquals(1, tokenMints.get())

        h.core.placeCall(displayName = "A", to = "+15552223333")
        runCurrent()
        val opA = FakeHandle("op-A")
        h.sdk.ring(opA, headerSession = "S-A")
        runCurrent()
        opA.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        opA.phaseFlow.value = CallPhase.ENDED
        runCurrent()

        authCallSessionId = "S-B"
        h.core.placeCall(displayName = "B", to = "+15552223333")
        runCurrent()

        assertEquals("two calls, still one mint", 1, tokenMints.get())
        assertEquals(1, h.sdk.connects)
        h.scope.cancel()
    }

    @Test
    fun `a second concurrent placeCall is refused before third-line abuse`() = runTest {
        // Two live placements already occupy both lines; a third is refused BEFORE
        // authorize (the placement chip counts as a live call).
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        authCallSessionId = "S-A"
        h.core.placeCall(displayName = "A", to = "+15552223333")
        runCurrent()
        authCallSessionId = "S-B"
        h.core.placeCall(displayName = "B", to = "+15552223333")
        runCurrent()
        try {
            authCallSessionId = "S-C"
            h.core.placeCall(displayName = "C", to = "+15552223333")
            fail("expected conflict")
        } catch (cause: ApiException) {
            assertEquals(ApiErrorCode.CONFLICT, cause.code)
        }
        h.scope.cancel()
    }

    // -------------------------------------------------------------- inbound

    @Test
    fun `answering an inbound call resolves the CUSTOMER session via by-leg`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val ringLeg = FakeHandle("in-1", callControlId = "ccid-ring-1")
        h.sdk.ring(ringLeg)
        runCurrent() // deliver the invite through the events collector
        assertEquals(CallPhase.RINGING, h.core.state.value.calls.single().phase)
        assertNull(h.core.state.value.calls.single().sessionId)

        h.core.answer("in-1")
        assertNotNull(ringLeg.accepted)
        ringLeg.phaseFlow.value = CallPhase.ACTIVE
        runCurrent() // phase watcher -> resolveSession -> by-leg -> sessionKnown

        // singleOrNull keeps the predicate TOTAL (a non-single emission is
        // "not yet", never a throw) — the CI flake that motivated this
        // harness was a single() here observing an in-between emission.
        val resolved = h.core.state.first { it.calls.singleOrNull()?.sessionId != null }
        assertEquals("sess-real", resolved.calls.single().sessionId)
        assertEquals(1, byLegHits.get())
        h.scope.cancel()
    }

    // ------------------------------------------- #212 caller-id header precedence

    @Test
    fun `the X-Loonext-Caller header wins over the Telnyx-rewritten INVITE from`() = runTest {
        // The INVITE `from` (number) is the Telnyx-rewritten business number for
        // WebRTC originations; the trusted header carries the REAL caller.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val leg = FakeHandle("in-212a")
        h.sdk.ring(
            leg,
            name = "Ace Plumbing", // untrusted business CNAM off the INVITE
            number = "+19995550100", // the rewritten business number
            headerCaller = "+15551234567", // the real caller
            headerCallerName = "Jane Doe",
        )
        runCurrent()

        val call = h.core.state.value.calls.single()
        assertEquals("+15551234567", call.peerNumber)
        assertEquals("Jane Doe", call.peerName)
        h.scope.cancel()
    }

    @Test
    fun `with no name header the header caller number is the display, not the INVITE CNAM`() = runTest {
        // When the trusted caller header is present but no CNAM header, the
        // INVITE's caller-id NAME is also untrusted (the business CNAM) and must
        // be skipped, so the real caller number is the display name.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val leg = FakeHandle("in-212b")
        h.sdk.ring(
            leg,
            name = "Ace Plumbing",
            number = "+19995550100",
            headerCaller = "+15551234567",
        )
        runCurrent()

        val call = h.core.state.value.calls.single()
        assertEquals("+15551234567", call.peerNumber)
        assertEquals("+15551234567", call.peerName)
        h.scope.cancel()
    }

    @Test
    fun `with no caller header the INVITE from is the fallback caller`() = runTest {
        // An older server / by-leg path sends no caller header, so the INVITE
        // values are the honest fallback (backward compatible).
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val leg = FakeHandle("in-212c")
        h.sdk.ring(leg, name = "Dana", number = "+15557778888")
        runCurrent()

        val call = h.core.state.value.calls.single()
        assertEquals("+15557778888", call.peerNumber)
        assertEquals("Dana", call.peerName)
        h.scope.cancel()
    }

    // ---------------------------------------------- #208 C1 by-leg resolve key

    @Test
    fun `the header-absent by-leg resolve passes the ccid through verbatim`() = runTest {
        // GET /v1/calls/live/by-leg/:legId matches call_member_legs.call_control_id
        // server-side. The resolve key handed in MUST reach the API untouched;
        // the (dead) pre-fix behavior keyed it on the leg's Telnyx SESSION uuid,
        // which can never match a ccid and 404'd unconditionally.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        assertEquals("sess-real", h.core.resolveSessionByLeg("ccid-abc-123"))
        assertEquals(listOf("ccid-abc-123"), byLegCcids)
        h.scope.cancel()
    }

    @Test
    fun `a null or blank ccid skips the by-leg resolve outright - no HTTP call`() = runTest {
        // #208 C1: with no ccid the resolve is a guaranteed 404, so it is
        // skipped (null fast) instead of burning the caller's resolve deadline
        // on a doomed HTTP round trip.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        assertNull(h.core.resolveSessionByLeg(null))
        assertNull(h.core.resolveSessionByLeg("  "))
        assertEquals("no doomed resolve is ever issued", 0, byLegHits.get())
        h.scope.cancel()
    }

    @Test
    fun `an unanswered ring that ends vanishes silently`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val ringLeg = FakeHandle("in-1")
        h.sdk.ring(ringLeg)
        runCurrent()
        // Another member won the race — the SDK ends our ring leg.
        ringLeg.phaseFlow.value = CallPhase.ENDED
        runCurrent()
        assertTrue(h.core.state.value.calls.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `answering a second call SDK-holds the first`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1", callControlId = "ccid-1")
        h.sdk.ring(first, name = "First", number = "+15551110001")
        runCurrent()
        h.core.answer("in-1")
        first.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()

        val second = FakeHandle("in-2", callControlId = "ccid-2")
        h.sdk.ring(second, name = "Second", number = "+15551110002")
        runCurrent()
        h.core.answer("in-2")

        assertEquals("the active first call got the SDK hold toggle", 1, first.holdToggles)
        assertNotNull(second.accepted)

        // The SDK confirms: first held, second active — one active audio path.
        first.phaseFlow.value = CallPhase.HELD
        runCurrent()
        second.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        val state = h.core.state.value
        assertEquals("in-2", state.activeId)
        assertEquals(CallPhase.HELD, state.calls.first { it.id == "in-1" }.phase)
        h.scope.cancel()
    }

    @Test
    fun `a third concurrent inbound is held SILENT, never declined`() = runTest {
        // calls-v3 §10.1.4/§10.1.2: the client NEVER hangs up a leg outside
        // user action. A ring beyond the two-call ceiling is HELD silent (no
        // UI, no signaling), never declined — a decline on a forked leg would
        // kill the ring on the member's other devices. The server reaps it.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1")
        h.sdk.ring(first, name = "First", number = "+15551110001")
        runCurrent()
        h.core.answer("in-1")
        first.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        val second = FakeHandle("in-2")
        h.sdk.ring(second, name = "Second", number = "+15551110002")
        runCurrent()

        val third = FakeHandle("in-3")
        h.sdk.ring(third, name = "Third", number = "+15551110003")
        runCurrent()

        assertFalse("the over-ceiling ring is held, never ended by the client", third.ended)
        assertEquals("only the two presented calls are in state", 2, h.core.state.value.calls.size)
        assertTrue(h.core.state.value.calls.none { it.id == "in-3" })
        h.scope.cancel()
    }

    @Test
    fun `unhold swaps the active audio - the other call is held first`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1")
        h.sdk.ring(first, name = "First", number = "+15551110001")
        runCurrent()
        h.core.answer("in-1")
        first.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        val second = FakeHandle("in-2")
        h.sdk.ring(second, name = "Second", number = "+15551110002")
        runCurrent()
        h.core.answer("in-2")
        first.phaseFlow.value = CallPhase.HELD
        runCurrent()
        second.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()

        // Swap back to the first call.
        h.core.toggleHold("in-1")
        assertEquals("second call got an SDK hold", 1, second.holdToggles)
        assertEquals("first call got an SDK unhold", 2, first.holdToggles)
        h.scope.cancel()
    }

    // ----------------------------------------------------- ring-me (§10.2)

    @Test
    fun `a wake push while a leg is already presenting never calls ring-me`() = runTest {
        // Scenario 1 (§14): the INVITE path owns presentation — a push (any
        // latency) while a live leg exists is IGNORED, never a ring-me.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = FakeHandle("in-1")
        h.sdk.ring(leg)
        runCurrent()

        h.core.onIncomingCallPush("sess-live", callerHint = "+15557778888")

        assertTrue("no ring-me while a leg presents", ringMeNoLocalLeg.isEmpty())
        assertEquals(CallPhase.RINGING, h.core.state.value.calls.single().phase)
        h.scope.cancel()
    }

    @Test
    fun `a wake push with no live leg reads state then ring-me with no_local_leg true`() = runTest {
        // Scenario 2/3 (§14): no live leg → read /state → still ringing →
        // ring-me with the §6 attestation (no_local_leg:true) on the FIRST call.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        h.core.onIncomingCallPush("sess-live")

        assertEquals("exactly one ring-me, asserted", listOf(true), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `a wake push whose session already exited ringing does not ring-me`() = runTest {
        // §8.1: /state is the truth — a session that already answered/voicemailed
        // gets no ring-me (the 4xx-inference era is over).
        sessionStateBehavior = { LiveSessionState(call_session_id = it, state = "answered") }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        h.core.onIncomingCallPush("sess-done")

        assertTrue(ringMeNoLocalLeg.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `a tapped call rings only once the server agrees to ring it`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        var confirmed = 0

        sessionStateBehavior = { LiveSessionState(call_session_id = it, state = "ended_answered") }
        h.core.onIncomingCallPush("sess-over") { confirmed++ }
        sessionStateBehavior = { throw ApiException(ApiErrorCode.NOT_FOUND, "No route.", 404) }
        h.core.onIncomingCallPush("sess-unknown") { confirmed++ }
        ringMeBehavior = { RingAck(ok = true, rang = false, state = "answered", reason = "not_ringing") }
        h.core.onIncomingCallPush("sess-transfer", transferId = "transfer-one") { confirmed++ }
        assertEquals(0, confirmed)
        assertTrue(h.core.state.value.calls.isEmpty())

        ringMeBehavior = { RingAck(ok = true, rang = true, state = CallWakePolicy.STATE_RINGING) }
        h.core.onIncomingCallPush("sess-transfer", transferId = "transfer-one") { confirmed++ }
        assertEquals(1, confirmed)
        h.scope.cancel()
    }

    @Test
    fun `stopping hangs up, goes quiet and stays off the line until started again`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val live = FakeHandle("live")
        h.sdk.ring(live, headerSession = "sess-live")
        runCurrent()
        h.core.answer(live.id)
        live.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        val waiting = FakeHandle("waiting")
        h.sdk.ring(waiting, number = "+15551112222", headerSession = "sess-waiting")
        runCurrent()

        h.core.stop()
        runCurrent()

        assertTrue("the live call is hung up", live.ended)
        assertFalse("a ring is left for the member's other devices", waiting.ended)
        assertEquals(1, h.sdk.disconnects)
        assertEquals(SoftphoneSnapshot(), h.core.state.value)
        assertNull(h.core.companyId)

        h.sdk.drop()
        h.core.scheduleRecover()
        h.core.retryNow()
        advanceTimeBy(60_000)
        runCurrent()
        assertEquals("nothing reconnects by itself", 1, h.sdk.connects)

        h.core.start("company-2")
        h.core.awaitReady()
        assertEquals(2, h.sdk.connects)
        h.scope.cancel()
    }

    @Test
    fun `stopping while a connection is being made leaves it unmade`() = runTest {
        val h = harness()
        beforeMintReturns = { h.core.stop() }
        h.core.start("company-1")
        runCurrent()

        assertEquals(1, tokenMints.get())
        assertEquals(0, h.sdk.connects)
        assertEquals(SoftphoneStatus.DISCONNECTED, h.core.state.value.status)

        beforeMintReturns = {}
        h.core.start("company-1")
        h.core.awaitReady()
        assertEquals(1, h.sdk.connects)
        h.scope.cancel()
    }

    @Test
    fun `a refused transfer wake clears the OS ring without retrying`() = runTest {
        sessionStateBehavior = { error("The transfer endpoint owns the state check") }
        ringMeBehavior = { RingAck(ok = true, rang = false, state = "answered", reason = "not_ringing") }
        val ended = mutableListOf<String>()
        val h = harness()
        h.core.onWakeSessionOver = { ended += it }
        h.core.start("company-1")
        h.core.awaitReady()

        h.core.onIncomingCallPush("sess-transfer", transferId = "transfer-one")

        assertEquals(listOf("transfer-one"), ringMeTransferIds)
        assertEquals(listOf("sess-transfer"), ended)
        h.scope.cancel()
    }

    @Test
    fun `transfer invite keeps ringing on an answered customer session`() = runTest {
        sessionStateBehavior = { LiveSessionState(call_session_id = it, state = "answered") }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-transfer", transferId = "transfer-one")
        h.sdk.ring(FakeHandle("transfer-leg"), headerSession = "sess-transfer", headerLegKind = "transfer")
        runCurrent()

        h.core.onCallSessionUpdate("sess-transfer", "answered")
        assertTrue(h.core.keepTransferRing("sess-transfer", "answered"))
        assertFalse(h.core.state.value.calls.single().silenced)

        h.core.onCallSessionUpdate("sess-transfer", "ended_answered")
        assertTrue(h.core.state.value.calls.single().silenced)
        h.scope.cancel()
    }

    @Test
    fun `a transfer is answerable while original ring legs await the server bye`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val session = "same-customer-session"
        h.core.onIncomingCallPush(session)
        val original = FakeHandle("original")
        h.sdk.ring(original, headerSession = session)
        runCurrent()
        h.core.onCallEndPush(session)
        assertTrue(h.core.state.value.calls.single().silenced)

        val lateFork = FakeHandle("late-original-fork")
        h.sdk.ring(lateFork, headerSession = session)
        runCurrent()
        val transfer = FakeHandle("transfer")
        h.sdk.ring(transfer, headerSession = session, headerLegKind = "transfer")
        runCurrent()

        assertEquals(transfer.id, h.core.state.value.calls.single().id)
        assertFalse(original.ended)
        assertFalse(lateFork.ended)
        assertTrue(h.core.state.value.heldLegsBySession.isEmpty())
        h.core.answer(transfer.id)
        assertNotNull(transfer.accepted)
        assertNull(original.accepted)
        h.scope.cancel()
    }

    @Test
    fun `consult autoanswers only on the sender device and resumes the caller after cancel`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val original = FakeHandle("caller")
        h.sdk.ring(original, headerSession = "sess-caller")
        runCurrent()
        h.core.answer(original.id)
        original.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()

        val unrequested = FakeHandle("unrequested")
        h.sdk.ring(unrequested, headerSession = "sess-caller", headerLegKind = "consult-s")
        runCurrent()
        assertEquals(null, unrequested.accepted)

        h.core.startConsult("sess-caller", "sam", "Sam")
        val consult = FakeHandle("consult")
        h.sdk.ring(consult, headerSession = "sess-caller", headerLegKind = "consult-s")
        runCurrent()
        assertTrue(consult.accepted != null)
        assertEquals(1, original.holdToggles)
        assertEquals(consult.id, h.core.state.value.consultation?.senderLegId)
        original.phaseFlow.value = CallPhase.HELD
        consult.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()

        h.core.cancelConsult()
        assertEquals(null, h.core.state.value.consultation)
        assertEquals(2, original.holdToggles)
        h.scope.cancel()
    }

    @Test
    fun `a not_found from state or ring-me is swallowed by contract`() = runTest {
        sessionStateBehavior = { throw ApiException(ApiErrorCode.NOT_FOUND, "Aged out.", 404) }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        // Must not throw — a 404 (push aged out / hidden number) is silent.
        h.core.onIncomingCallPush("sess-gone")
        assertTrue(ringMeNoLocalLeg.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `a wake push for a session that stopped ringing says so, so its ring can end`() = runTest {
        // The push raised a ring that repeats until cancelled; a late push for a call a
        // teammate already took must not ring on to the 45s window.
        suspend fun heardFor(session: String, state: (String) -> LiveSessionState): List<String> {
            sessionStateBehavior = state
            val heard = mutableListOf<String>()
            val h = harness()
            h.core.onWakeSessionOver = { heard += it }
            h.core.start("company-1")
            h.core.awaitReady()
            h.core.onIncomingCallPush(session)
            h.scope.cancel()
            return heard
        }

        assertEquals(
            listOf("sess-done"),
            heardFor("sess-done") { LiveSessionState(call_session_id = it, state = "answered") },
        )
        assertEquals(
            listOf("sess-gone"),
            heardFor("sess-gone") { throw ApiException(ApiErrorCode.NOT_FOUND, "Aged out.", 404) },
        )
        assertTrue(
            "still ringing: the ring stays",
            heardFor("sess-live") {
                LiveSessionState(call_session_id = it, state = CallWakePolicy.STATE_RINGING)
            }.isEmpty(),
        )
        assertTrue(
            "a state the server could not tell is not an ending",
            heardFor("sess-unknown") { LiveSessionState(call_session_id = it, state = null) }.isEmpty(),
        )
    }

    @Test
    fun `a throwing wake-over hook never breaks the wake path`() = runTest {
        sessionStateBehavior = { LiveSessionState(call_session_id = it, state = "answered") }
        val h = harness()
        h.core.onWakeSessionOver = { throw IllegalStateException("listener blew up") }
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-done")
        assertTrue(ringMeNoLocalLeg.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `ring-me request-property 409 is swallowed`() = runTest {
        ringMeBehavior = { throw ApiException(ApiErrorCode.CONFLICT, "Can't take calls.", 409) }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        // The 409 is a REQUEST property (§8.3), not session state — swallowed.
        h.core.onIncomingCallPush("sess-live")
        assertEquals(listOf(true), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `the ring-me beacon hook hears only a ring-me the server answered`() = runTest {
        val heard = mutableListOf<String>()

        val answered = harness()
        answered.core.onRingMeSent = { heard += it }
        answered.core.start("company-1")
        answered.core.awaitReady()
        answered.core.onIncomingCallPush("sess-live")
        assertEquals(listOf("sess-live"), heard)
        answered.scope.cancel()

        heard.clear()
        ringMeBehavior = { throw ApiException(ApiErrorCode.CONFLICT, "Can't take calls.", 409) }
        val refused = harness()
        refused.core.onRingMeSent = { heard += it }
        refused.core.start("company-1")
        refused.core.awaitReady()
        refused.core.onIncomingCallPush("sess-live")
        assertTrue("a refused ring-me is not evidence of one sent", heard.isEmpty())
        refused.scope.cancel()
    }

    @Test
    fun `a throwing ring-me beacon hook never breaks the wake path`() = runTest {
        val h = harness()
        h.core.onRingMeSent = { throw IllegalStateException("beacon blew up") }
        h.core.start("company-1")
        h.core.awaitReady()
        // Must not throw: evidence is never allowed to cost the ring.
        h.core.onIncomingCallPush("sess-live")
        assertEquals(listOf(true), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `ring-me propagates real failures so the caller can retry`() = runTest {
        ringMeBehavior = { throw ApiException(ApiErrorCode.INTERNAL_ERROR, "Broke.", 500) }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        try {
            h.core.onIncomingCallPush("sess-live")
            fail("expected internal_error")
        } catch (cause: ApiException) {
            assertEquals(ApiErrorCode.INTERNAL_ERROR, cause.code)
        }
        h.scope.cancel()
    }

    @Test
    fun `a recent_leg ack triggers exactly one retry after the debounce`() = runTest {
        // §10.2: rang:false/recent_leg with no INVITE inside the debounce window
        // licenses ONE retry (it passes the server debounce if the leg died).
        ringMeBehavior = {
            RingAck(ok = true, rang = false, state = "ringing", reason = CallWakePolicy.REASON_RECENT_LEG)
        }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        h.core.onIncomingCallPush("sess-live")

        assertEquals("one retry, both asserted", listOf(true, true), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `a non-retryable rang-false reason does not retry`() = runTest {
        ringMeBehavior = { RingAck(ok = true, rang = false, state = "ringing", reason = "live_leg") }
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-live")
        assertEquals("no retry for a non-recent_leg reason", listOf(true), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `a queued ring dismisses local presentation without retrying`() = runTest {
        val fixture = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "packages/shared/vectors/ring-me.json") }
            .first { it.isFile }
        val vector = Json.parseToJsonElement(fixture.readText()).jsonObject
        val request = vector.getValue("request").jsonObject
        val ack = Json.decodeFromJsonElement(RingAck.serializer(), vector.getValue("response"))
        ringMeBehavior = { ack }
        val h = harness()
        val ended = mutableListOf<String>()
        h.core.onWakeSessionOver = { ended.add(it) }
        h.core.start("company-1")
        h.core.awaitReady()

        h.core.onIncomingCallPush("sess-queued")

        assertEquals(listOf("sess-queued"), ended)
        assertEquals(listOf(request.getValue("no_local_leg").jsonPrimitive.boolean), ringMeNoLocalLeg)
        h.scope.cancel()
    }

    @Test
    fun `a wake push reuses a live registration - no re-connect, no re-mint`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        assertEquals(1, h.sdk.connects)
        h.core.onIncomingCallPush("sess-live")
        assertEquals(1, h.sdk.connects)
        assertEquals(1, tokenMints.get())
        h.scope.cancel()
    }

    // ----------------------------------------- presentation dismissal (§10.1)

    @Test
    fun `a call_updated ringing-exit SILENCES the presented ring, never ends the leg`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        // The wake push named the session + caller (the reconcile correlation).
        h.core.onIncomingCallPush("sess-x", callerHint = "+15557778888")

        val leg = FakeHandle("in-late")
        h.sdk.ring(leg) // caller +15557778888 matches the hint
        runCurrent()
        assertEquals(CallPhase.RINGING, h.core.state.value.calls.single().phase)

        // Realtime says the session answered elsewhere — silence, don't end.
        h.core.onCallSessionUpdate("sess-x", "answered")

        assertFalse("the client NEVER ends the leg — the server sends the BYE", leg.ended)
        val call = h.core.state.value.calls.single()
        assertTrue("presentation is silenced", call.silenced)
        assertEquals(CallPhase.RINGING, call.phase)
        h.scope.cancel()
    }

    @Test
    fun `a call_end push SILENCES the presented ring, never ends the leg`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-x", callerHint = "+15557778888")

        val leg = FakeHandle("in-late")
        h.sdk.ring(leg)
        runCurrent()

        h.core.onCallEndPush("sess-x")

        assertFalse(leg.ended)
        assertTrue(h.core.state.value.calls.single().silenced)
        h.scope.cancel()
    }

    @Test
    fun `a still-ringing call_updated leaves the presentation alone`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-x", callerHint = "+15557778888")
        val leg = FakeHandle("in-1")
        h.sdk.ring(leg)
        runCurrent()

        // state=ringing is NOT a ringing-exit — nothing is silenced.
        h.core.onCallSessionUpdate("sess-x", "ringing")

        assertFalse(leg.ended)
        assertFalse(h.core.state.value.calls.single().silenced)
        h.scope.cancel()
    }

    // ----------------------------------------------------- decline (#171 R1)

    @Test
    fun `declineCurrent always POSTs decline-mine and ends the local leg`() = runTest {
        // The FOREGROUND live-socket ring: no wake push, so no session is
        // knowable client-side — the exact case the old per-session decline
        // resolved null and silently dropped. decline-mine needs no session.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = FakeHandle("in-1")
        h.sdk.ring(leg, name = "Dana", number = "+15557778888")
        runCurrent()

        h.core.declineCurrent("in-1")
        runCurrent()

        assertEquals("decline-mine always fires — no session resolution", 1, declineMineCalls.get())
        assertTrue("no per-session decline without a known session", declinedSessions.isEmpty())
        assertTrue("decline is explicit user action — it ends the local leg", leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `declineCurrent with a known session ALSO fires the per-session fast path`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = FakeHandle("in-1")
        h.sdk.ring(leg, name = "Dana", number = "+15557778888")
        runCurrent()

        h.core.declineCurrent("in-1", sessionHint = "sess-known")
        runCurrent()

        assertEquals("the free per-session fast path fired", listOf("sess-known"), declinedSessions.toList())
        assertEquals("the universal decline-mine still fires", 1, declineMineCalls.get())
        assertTrue(leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `declineCurrent with no local leg still POSTs decline-mine`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        // The pre-INVITE push ring: no WebRTC leg exists yet, session known.
        h.core.declineCurrent(callId = null, sessionHint = "sess-pre-invite")
        runCurrent()

        assertEquals(listOf("sess-pre-invite"), declinedSessions.toList())
        assertEquals(1, declineMineCalls.get())
        assertTrue("no local leg to end", h.core.state.value.calls.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `declineCurrent with a null callId tears down the sole correlated ring`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        // A wake push correlates the sole ring by caller; a null callId falls
        // back to it for teardown (the activity's pre-INVITE decline path).
        h.core.onIncomingCallPush("sess-x", callerHint = "+15557778888")
        val leg = FakeHandle("in-late")
        h.sdk.ring(leg, name = "Dana", number = "+15557778888")
        runCurrent()

        h.core.declineCurrent()
        runCurrent()

        assertEquals("decline-mine fires with no callId and no session hint", 1, declineMineCalls.get())
        assertTrue("the sole correlated ring is torn down", leg.ended)
        h.scope.cancel()
    }

    // -------------------------------------------- one-per-device (§10.1.4)

    @Test
    fun `a duplicate INVITE for a caller already presenting is held silent`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1")
        h.sdk.ring(first, name = "Dana", number = "+15557778888")
        runCurrent()
        // The shared credential forks the same session's INVITE to this device
        // again (same caller — the only session proxy an INVITE carries).
        val fork = FakeHandle("in-1-fork")
        h.sdk.ring(fork, name = "Dana", number = "+15557778888")
        runCurrent()

        assertFalse("a forked duplicate is held, never ended", fork.ended)
        assertEquals("only the first INVITE presents", 1, h.core.state.value.calls.size)
        assertEquals("in-1", h.core.state.value.calls.single().id)
        h.scope.cancel()
    }

    @Test
    fun `a second INVITE carrying the SAME header session is held silent (BLOCKING-2a)`() = runTest {
        // Two INVITEs can share ONE call_session_id (an anonymous caller + a
        // ring-me re-dial) with DIFFERENT caller numbers — the caller-number
        // proxy would MISS the duplicate and present a second leg for S. The OS
        // call is keyed on S, so a second presented leg would let a reaped
        // sibling tear the shared OS call down. Dedup on the header session.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1")
        h.sdk.ring(first, name = "Dana", number = "+15557778888", headerSession = "S-shared")
        runCurrent()
        // Forked re-dial for the SAME session but a DIFFERENT caller number.
        val fork = FakeHandle("in-1-fork")
        h.sdk.ring(fork, name = "Ring Me", number = "+15550000000", headerSession = "S-shared")
        runCurrent()

        assertFalse("the same-session fork is held, never ended", fork.ended)
        assertEquals("only the first INVITE for S presents", 1, h.core.state.value.calls.size)
        assertEquals("in-1", h.core.state.value.calls.single().id)
        h.scope.cancel()
    }

    @Test
    fun `a held duplicate promotes when the presented sibling dies still ringing`() = runTest {
        // No push hint → the promotion can't verify the session, so it promotes
        // rather than suppress an unverifiable real ring (§10.1.4 doubt rule).
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val first = FakeHandle("in-1")
        h.sdk.ring(first, name = "Dana", number = "+15557778888")
        runCurrent()
        val fork = FakeHandle("in-1-fork")
        h.sdk.ring(fork, name = "Dana", number = "+15557778888")
        runCurrent()

        // The presented leg dies un-answered (its socket dropped); the forked
        // leg is still alive and must take over presentation.
        first.phaseFlow.value = CallPhase.ENDED
        runCurrent()

        val presented = h.core.state.value.calls.singleOrNull()
        assertNotNull("the fork promotes to presentation", presented)
        assertEquals("in-1-fork", presented!!.id)
        assertEquals(CallPhase.RINGING, presented.phase)
        assertFalse(fork.ended)
        h.scope.cancel()
    }

    // ------------------------------------------------- answer failure (#168A)

    @Test
    fun `an SDK throw on accept surfaces the error line and keeps the ring`() = runTest {
        val h = harness()
        var reportedTag: String? = null
        h.core.onInternalFailure = { tag, _ -> reportedTag = tag }
        h.core.start("company-1")
        h.core.awaitReady()

        val ringLeg = FakeHandle("in-1")
        ringLeg.acceptThrows = IllegalStateException("Call not found for ID: in-1")
        h.sdk.ring(ringLeg)
        runCurrent()

        h.core.answer("in-1")

        val state = h.core.state.value
        assertEquals("Couldn't answer. Try again.", state.error)
        assertEquals("the ring survives the failed answer", CallPhase.RINGING, state.calls.single().phase)
        assertEquals("answer", reportedTag)
        h.scope.cancel()
    }

    @Test
    fun `a decline for a call that already ended is not reported as a failure`() = runTest {
        val h = harness()
        val reported = mutableListOf<String>()
        h.core.onInternalFailure = { tag, _ -> reported += tag }
        h.core.start("company-1")
        h.core.awaitReady()

        declineFailure = ApiException(ApiErrorCode.NOT_FOUND, "No such call.", 404)
        h.core.declineSessionSignal("session-gone")
        runCurrent()
        assertTrue("the 404 is the call being over, not a failure: $reported", reported.isEmpty())

        declineFailure = ApiException(ApiErrorCode.INTERNAL_ERROR, "boom", 500)
        h.core.declineSessionSignal("session-500")
        runCurrent()
        assertEquals(listOf("decline"), reported)
        h.scope.cancel()
    }

    @Test
    fun `client-authored call errors follow the reader locale`() = runTest {
        val h = harness(locale = MessageLocale.FR_CA)
        h.core.start("company-1")
        h.core.awaitReady()

        val ringLeg = FakeHandle("in-fr")
        ringLeg.acceptThrows = IllegalStateException("Call not found for ID: in-fr")
        h.sdk.ring(ringLeg)
        runCurrent()

        h.core.answer("in-fr")

        assertEquals("Impossible de répondre. Réessayez.", h.core.state.value.error)
        h.scope.cancel()
    }

    // ------------------------------------------- zombie hygiene (#195 F1/F2/F3)

    @Test
    fun `socket death reaps RINGING presentation and held INVITEs - never a BYE`() = runTest {
        // F1: a dead client's RINGING legs and held forks are immortal zombies
        // (their flows can never emit after a rebuild) — Disconnected must clear
        // the presentation state without ever ending a leg.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()

        val presented = FakeHandle("in-1")
        h.sdk.ring(presented, name = "Dana", number = "+15557778888", headerSession = "S1")
        runCurrent()
        val fork = FakeHandle("in-1-fork")
        h.sdk.ring(fork, name = "Dana", number = "+15557778888", headerSession = "S1")
        runCurrent()
        assertEquals(1, h.core.state.value.calls.size)
        assertEquals(
            "the fork is tracked as a held leg of S1",
            setOf("in-1-fork"),
            h.core.state.value.heldLegsBySession["S1"],
        )

        h.sdk.drop()
        runCurrent()

        assertTrue("the zombie ring is gone from state", h.core.state.value.calls.isEmpty())
        assertTrue("held INVITEs are released", h.core.state.value.heldLegsBySession.isEmpty())
        assertFalse("state hygiene is NOT a hangup", presented.ended)
        assertFalse(fork.ended)
        h.scope.cancel()
    }

    @Test
    fun `a ring still RINGING past the TTL is dropped locally - never a BYE`() = runTest {
        // F2: the server ring window is 45s; a leg still ringing at 55s is a
        // zombie whose real leg is already dead. The sweep drops it from state.
        val h = harness(virtualClock = true)
        h.core.start("company-1")
        h.core.awaitReady()

        val leg = FakeHandle("in-1")
        h.sdk.ring(leg)
        runCurrent()
        assertEquals(CallPhase.RINGING, h.core.state.value.calls.single().phase)

        advanceTimeBy(CallWakePolicy.RING_TTL_MS + CallWakePolicy.RING_TTL_SWEEP_MS + 1)
        runCurrent()

        assertTrue("the stale ring was swept", h.core.state.value.calls.isEmpty())
        assertFalse("the sweep never ends the leg", leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `an answered call is never swept by the ring TTL`() = runTest {
        val h = harness(virtualClock = true)
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = FakeHandle("in-1", callControlId = "ccid-1")
        h.sdk.ring(leg)
        runCurrent()
        h.core.answer("in-1")
        leg.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()

        advanceTimeBy(CallWakePolicy.RING_TTL_MS * 3)
        runCurrent()

        assertEquals(
            "the live call outlasts every sweep",
            CallPhase.ACTIVE,
            h.core.state.value.calls.single().phase,
        )
        assertFalse(leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `a silenced zombie ring does not block a wake push for a new session`() = runTest {
        // F3: the honest gate. A silenced RINGING leg (its session exited
        // ringing; the BYE never came) used to swallow every later wake push —
        // straight to voicemail until app restart.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        h.core.onIncomingCallPush("sess-x", callerHint = "+15557778888")
        assertEquals(listOf(true), ringMeNoLocalLeg)

        val leg = FakeHandle("in-1")
        h.sdk.ring(leg, name = "Dana", number = "+15557778888")
        runCurrent()
        h.core.onCallSessionUpdate("sess-x", "answered")
        assertTrue(h.core.state.value.calls.single().silenced)

        // A NEW caller pushes — the zombie must not eat the ring-me.
        h.core.onIncomingCallPush("sess-y", callerHint = "+15550001111")

        assertEquals("the new session got its ring-me", listOf(true, true), ringMeNoLocalLeg)
        assertFalse("the silenced leg is still never ended by the client", leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `a visible ring still blocks a wake push`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = FakeHandle("in-1")
        h.sdk.ring(leg)
        runCurrent()

        h.core.onIncomingCallPush("sess-live", callerHint = "+15557778888")

        assertTrue("an ENGAGED ring keeps owning presentation", ringMeNoLocalLeg.isEmpty())
        h.scope.cancel()
    }

    @Test
    fun `retryNow refuses for an engaged ring but proceeds past a silenced zombie`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        assertEquals(1, h.sdk.connects)

        val leg = FakeHandle("in-1")
        h.sdk.ring(leg, headerSession = "S1")
        runCurrent()

        h.core.retryNow()
        runCurrent()
        assertEquals("a visible ring refuses the rebuild", 1, h.sdk.connects)

        h.core.onCallSessionUpdate("S1", "answered") // silence the ring
        assertTrue(h.core.state.value.calls.single().silenced)
        h.core.retryNow()
        runCurrent()

        assertEquals("a silenced zombie no longer wedges the rebuild", 2, h.sdk.connects)
        assertFalse("the rebuild is not a hangup", leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `forceRecoverAfterAnswerFailure rebuilds only when nothing is engaged`() = runTest {
        // F5: the socket reset after a failed answer — at most ONE call is ever
        // lost to a zombie socket; a genuinely engaged call blocks the reset.
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        assertEquals(1, h.sdk.connects)

        h.core.forceRecoverAfterAnswerFailure()
        runCurrent()
        assertEquals("idle line - socket rebuilt with a fresh mint", 2, h.sdk.connects)
        assertEquals(2, tokenMints.get())

        val leg = FakeHandle("in-1", callControlId = "ccid-1")
        h.sdk.ring(leg)
        runCurrent()
        h.core.answer("in-1")
        leg.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        h.core.forceRecoverAfterAnswerFailure()
        runCurrent()
        assertEquals("an engaged call refuses the reset", 2, h.sdk.connects)
        assertFalse(leg.ended)
        h.scope.cancel()
    }

    // ------------------------------------------- a call ends when it is over

    /** An inbound call of [session], answered and connected. */
    private fun TestScope.answered(h: Harness, session: String, id: String = "in-1"): FakeHandle {
        val leg = FakeHandle(id, callControlId = "ccid-$id")
        h.sdk.ring(leg, headerSession = session)
        runCurrent()
        h.core.answer(id)
        leg.phaseFlow.value = CallPhase.ACTIVE
        runCurrent()
        return leg
    }

    private fun Harness.phases() = core.state.value.liveCalls.map { it.phase }

    @Test
    fun `a call the server ended ends here even when its own goodbye was lost`() = runTest {
        for (state in listOf(CallPhase.ACTIVE, CallPhase.HELD)) {
            val h = harness()
            h.core.start("company-1")
            h.core.awaitReady()
            val leg = answered(h, "S1")
            leg.phaseFlow.value = state
            runCurrent()

            h.core.onCallSessionUpdate("S1", "ended_answered")
            runCurrent()

            assertEquals(emptyList<CallPhase>(), h.phases())
            assertTrue("the microphone is let go", leg.ended)
            h.scope.cancel()
        }
    }

    @Test
    fun `another call ending leaves this one alone`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = answered(h, "S1")

        h.core.onCallSessionUpdate("S2", "ended_answered")
        h.core.onCallSessionUpdate("S1", "answered")
        runCurrent()

        assertEquals(listOf(CallPhase.ACTIVE), h.phases())
        assertFalse(leg.ended)
        h.scope.cancel()
    }

    @Test
    fun `a new call rings after one whose ending never arrived`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        answered(h, "S1")
        sessionStateBehavior = { session ->
            LiveSessionState(session, state = if (session == "S1") "ended_answered" else "ringing")
        }

        h.core.onIncomingCallPush("S2", callerHint = "+15550001111")

        assertEquals("the new call asked to ring", listOf(true), ringMeNoLocalLeg)
        assertEquals(emptyList<CallPhase>(), h.phases())
        h.scope.cancel()
    }

    @Test
    fun `a call that is really going on keeps the phone line`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = answered(h, "S1")
        sessionStateBehavior = { LiveSessionState(it, state = "answered") }

        // The connection breaks. The SDK mends its own; a new client would drop the call.
        h.sdk.fail()
        runCurrent()
        assertEquals(SoftphoneStatus.DISCONNECTED, h.core.state.value.status)
        h.core.start("company-1")
        advanceTimeBy(30_000)
        runCurrent()

        assertEquals("nothing replaced the client", 1, h.sdk.connects)
        assertEquals(listOf(CallPhase.ACTIVE), h.phases())

        leg.phaseFlow.value = CallPhase.ENDED
        advanceTimeBy(5_000)
        runCurrent()
        assertEquals("connected again once the call is over", 2, h.sdk.connects)
        h.scope.cancel()
    }

    @Test
    fun `with the line down the server is asked, so a finished call still ends`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        answered(h, "S1")
        var over = false
        sessionStateBehavior = { LiveSessionState(it, state = if (over) "ended_answered" else "answered") }
        h.sdk.fail()
        advanceTimeBy(SoftphoneCore.CALL_CHECK_MS + 1)
        runCurrent()
        assertEquals(listOf(CallPhase.ACTIVE), h.phases())

        over = true
        advanceTimeBy(SoftphoneCore.CALL_CHECK_MS)
        runCurrent()

        assertEquals(emptyList<CallPhase>(), h.phases())
        h.scope.cancel()
    }

    @Test
    fun `changing workspace during a call waits for the call to end`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        val leg = answered(h, "S1")

        h.core.start("company-2")
        runCurrent()
        assertEquals(listOf(CallPhase.ACTIVE), h.phases())
        assertEquals("company-1", h.core.companyId)
        assertTrue(h.core.switchWaiting)
        assertTrue(runCatching { h.core.placeCall(displayName = "Ari", to = "+15552223333") }.isFailure)
        assertEquals("nobody is rung from the workspace that was left", emptyList<String>(), authorizedFor)

        leg.phaseFlow.value = CallPhase.ENDED
        runCurrent()
        assertFalse(h.core.switchWaiting)
        assertEquals("company-2", h.core.companyId)
        assertEquals(2, h.sdk.connects)
        h.scope.cancel()
    }

    @Test
    fun `a second call is not placed while the line is down under the first`() = runTest {
        val h = harness()
        h.core.start("company-1")
        h.core.awaitReady()
        answered(h, "S1")
        h.sdk.fail()
        runCurrent()

        assertTrue(runCatching { h.core.placeCall(displayName = "Ari", to = "+15552223333") }.isFailure)

        assertEquals("the customer's phone never rings for nobody", emptyList<String>(), authorizedFor)
        assertEquals(listOf(CallPhase.ACTIVE), h.phases())
        h.scope.cancel()
    }
}
