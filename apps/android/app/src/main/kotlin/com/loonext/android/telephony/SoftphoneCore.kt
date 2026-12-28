package com.loonext.android.telephony

import com.loonext.android.core.diag.CallFlowLog
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** Discrete moments the Android layer (Jetpack Telecom) reacts to. */
sealed interface CoreEvent {
    /**
     * An inbound INVITE bound (#171). [call].sessionId carries the
     * authoritative server session when the `X-Loonext-Session` header was
     * present (§3.2 — the deterministic correlation); [legId] is the by-leg
     * fallback key for a header-less leg. [TelecomCallRegistry] keys the OS
     * call on the session (idempotent with the FCM-push trigger).
     */
    data class IncomingRinging(val call: CallSnapshot, val legId: String? = null) : CoreEvent
    data class OutgoingPlaced(val call: CallSnapshot) : CoreEvent
}

/**
 * The softphone's brain — registration lifecycle, the multi-call state, and
 * every live-call op — with the Telnyx SDK behind [SdkClient] and the server
 * behind [CallsApi], so the whole flow is unit-testable (a suspend-fake
 * [CallsApi] + a fake SDK). [SoftphoneManager] wraps this with the Android
 * plumbing (telecom, notifications, foreground service, watchdog triggers).
 *
 * Invariants (BINDING, from the calls domain contract + calls-v3 §10):
 * - The login token is minted ON CONNECT ONLY — never per call (rate-limited).
 *   Recovery reconnects mint fresh, which is also the auth-failure fix.
 * - #213: an OUTBOUND call is SERVER-dialed. placeCall does NOT dial the
 *   customer (that produced only the placer's own WebRTC leg, so a transfer
 *   grabbed the wrong leg and dropped the customer). It authorizes, registers a
 *   pending placement keyed on the server session S, and AUTO-answers the
 *   server-dialed placer (op) INVITE that arrives carrying X-Loonext-Session=S,
 *   presenting it as the outbound call to the customer.
 * - An answered INBOUND call's SDK leg is the RING leg — the customer
 *   call_session_id resolves via GET /v1/calls/live/by-leg/{ccid} before any
 *   live-call op can run.
 * - Max 2 concurrent PRESENTED calls; answering the second holds the first;
 *   inbound INVITEs beyond the ceiling are held SILENT (never declined — see
 *   the next rule) and promote when a slot frees.
 * - The client NEVER hangs up a RINGING leg except on explicit user action
 *   (decline/hangup). No staleness probe, no ceiling decline, no
 *   reconciliation kill: the server cancels every stale leg on every exit
 *   from `ringing`, and a decline on a forked INVITE is not provably scoped
 *   to this device (§10.1.4 — it would kill the ring on the member's other
 *   devices). Dismissal is SILENCE-only ([CallStateMachine.presentationSilenced]).
 * - ring-me only when holding no live leg, always with `no_local_leg:true`
 *   (§10.1.3 — the call is the attestation).
 * - An ANSWERED call is this device's alone, and it ends here when the server
 *   says its session ended, even when the leg's own BYE was lost.
 * - One owner of the connection: [ensureConnected] is the only place that builds
 *   the client, and it never does so while any call is live (#138).
 */
class SoftphoneCore(
    private val api: CallsApi,
    private val sdk: SdkClient,
    private val scope: CoroutineScope,
    private val now: () -> Long = { System.currentTimeMillis() },
    private val recoverDebounceMs: Long = 4_000,
    private val readyTimeoutMs: Long = 15_000,
    /**
     * #213: how long to wait for the server-dialed placer (op) INVITE after
     * authorize before giving up on a placement. Set just PAST the server's 45s
     * ring window so a late op INVITE can never arrive after the timeout fires and
     * be mistaken for a fresh inbound ring (matches web PLACEMENT_TIMEOUT_MS): by
     * the time this elapses the server-dialed op/oc legs have themselves timed out.
     * The normal INVITE arrives in ~1–3s.
    */
    private val placementTimeoutMs: Long = 48_000,
    /**
     * Client-owned UI copy. Production supplies the current reader locale;
     * the English default keeps the pure JVM harness deterministic.
     */
    private val translate: (String) -> String = { key ->
        AppStrings.translate(MessageLocale.DEFAULT, key)
    },
) {
    companion object {
        /**
         * #213: the synthetic "Calling…" chip id for a pending placement, keyed on
         * the server session S — mirrors the web `placement:<S>`. It carries the
         * outbound chip until the op INVITE arrives and reconciles it onto the real
         * SDK call id.
         */
        private const val PLACEMENT_PREFIX = "placement:"

        fun placementId(session: String): String = "$PLACEMENT_PREFIX$session"

        /** The session S back out of a placement chip id, or null if [id] is a
         *  real SDK call id (a reconciled placement / inbound leg). */
        fun placementSession(id: String): String? =
            if (id.startsWith(PLACEMENT_PREFIX)) id.removePrefix(PLACEMENT_PREFIX) else null

        /** Honest failure key when the op INVITE never arrives (mirror web). */
        private const val PLACEMENT_UNREACHABLE_KEY = "telephony.placementUnreachable"
        private const val RECENT_SESSION_LIMIT = 64
        private const val CONSULT_INVITE_TIMEOUT_MS = 28_000L

        /** How often a call is checked with the server while the phone line is down. */
        const val CALL_CHECK_MS = 10_000L

        /** The longest a new call waits for the check of the calls already here. */
        private const val CALL_CHECK_BUDGET_MS = 3_000L

        /** A server that returned no session S can't be correlated to an op
         *  INVITE — fail honestly rather than leave a silent dead chip. */
        private const val PLACEMENT_NO_SESSION_KEY = "telephony.placementNoSession"
    }

    private fun uiText(key: String): String = translate(key)

    /** ApiException.message remains stable English for logs; messageKey is UI. */
    private fun diagnosticText(key: String): String =
        AppStrings.translate(MessageLocale.DEFAULT, key)

    private val _state = MutableStateFlow(SoftphoneSnapshot())
    val state: StateFlow<SoftphoneSnapshot> = _state

    private val _events = MutableSharedFlow<CoreEvent>(extraBufferCapacity = 16)
    val events: SharedFlow<CoreEvent> = _events

    private val handles = mutableMapOf<String, SdkCallHandle>()
    private val watchJobs = mutableMapOf<String, Job>()

    /** Ground truth of what the SDK last reported per call — hold toggling
     *  must consult THIS, not the reduced UI state (which demotes to HELD
     *  structurally before the SDK has actually held anything). */
    private val sdkPhases = mutableMapOf<String, CallPhase>()

    /** Calls with a hold TOGGLE in flight — a second toggle would undo it. */
    private val pendingHoldToggle = mutableSetOf<String>()

    /** Handles whose by-leg resolution is running or done (resolve once). */
    private val resolvingLegs = mutableSetOf<String>()

    /**
     * #213: an outbound placement awaiting its server-dialed placer (op) INVITE.
     * The server dials the CUSTOMER (a real Call-Control leg) and rings THIS
     * member's own softphone as the placer (op) leg — the client NO LONGER dials.
     * The op INVITE arrives as an INBOUND SDK call carrying X-Loonext-Session=S;
     * we correlate it here, AUTO-answer it, and reconcile the "Calling…" chip —
     * never presenting it as an incoming ring.
     */
    private class PendingPlacement(
        val placementId: String,
        val peerName: String,
        val peerNumber: String,
        /** Armed once the socket is READY (the op INVITE can only arrive then);
         *  cancelled on connect, on reconcile, on cancel, or on client death. */
        var timer: Job? = null,
    )

    /** Placements awaiting their op INVITE, keyed by S (the call_session_id from
     *  POST /calls/browser). */
    private val pendingPlacements = mutableMapOf<String, PendingPlacement>()
    private var consultInviteWatchdog: Job? = null
    private var completingConsult = false
    private var resumeAfterConsult: String? = null

    /** Sessions the member CANCELLED during "Calling…" (hung up before the op
     *  INVITE arrived) — when the op INVITE for one of these lands it is DECLINED
     *  so the DO tears the server-dialed customer leg down. */
    private val cancelledPlacements = mutableSetOf<String>()

    /** A terminal update can arrive before the authorization response gives us the session ID. */
    private val recentlyEndedSessions = linkedSetOf<String>()

    /**
     * §10.1.4 held INVITEs — legs this device received but does NOT present
     * (a duplicate fork of a session already presented here, or an INVITE
     * beyond the two-call ceiling). No UI, no ringtone, no signaling; the
     * server (or the leg's own 45s timeout) reaps them, and a qualifying
     * presented-leg death promotes one to presentation.
     */
    private data class HeldInvite(
        val handle: SdkCallHandle,
        val callerName: String,
        val callerNumber: String,
        val reason: HoldReason,
        val headerSession: String? = null,
        val legId: String? = null,
        val transferTarget: Boolean,
    )

    private enum class HoldReason { DUPLICATE, CAPACITY }

    private val heldInvites = LinkedHashMap<String, HeldInvite>()
    private val heldWatchJobs = mutableMapOf<String, Job>()

    /**
     * #195 F2 — when each inbound leg (presented OR held) was FIRST seen, keyed
     * by leg id. A side map on purpose: [CallSnapshot] is a published shape and
     * must not grow a field for a private TTL. Entries die with the leg
     * (ENDED / releaseHeld / reap); a promotion keeps the ORIGINAL first-seen —
     * the TTL bounds the ring's total life, not its latest presentation.
     */
    private val ringFirstSeenMs = mutableMapOf<String, Long>()

    /** The single F2 sweep job — self-terminating when nothing is tracked. */
    private var ringTtlJob: Job? = null

    /** §10.1.4: held legs grouped by header session, for [SoftphoneSnapshot]. Held
     *  legs are invisible in `calls` by design, so this is how the Telecom registry
     *  learns a session still has an un-presented sibling leg — published on the
     *  snapshot (level-triggered), never via a fragile one-shot edge callback. */
    private fun heldLegsBySession(): Map<String, Set<String>> {
        val out = LinkedHashMap<String, MutableSet<String>>()
        for ((id, held) in heldInvites) {
            val session = held.headerSession ?: continue
            out.getOrPut(session) { LinkedHashSet() }.add(id)
        }
        return out
    }

    /** Re-publish the held-leg map onto the snapshot (no other state change). */
    private fun publishHeldLegs() {
        _state.update { it.copy(heldLegsBySession = heldLegsBySession()) }
    }

    private val connectMutex = Mutex()
    private var recoverJob: Job? = null
    private var callCheckJob: Job? = null

    /** The workspace to register for once the call on the current one has ended. */
    private var nextLine: Pair<String, String>? = null

    /** The app has moved to another workspace and its line waits for this call to end. */
    val switchWaiting: Boolean get() = nextLine != null

    /** Consecutive [SdkEvent.Error]s since the last READY (see the Error branch). */
    private var consecutiveSdkErrors = 0

    /**
     * The freshest `kind:'call'` wake push (session + caller + when) — the
     * only client-side clue tying a later INVITE to a server session, because
     * the Android SDK's INVITE carries no client_state. Consumed by the
     * §10.1 presentation-reconcile (silence-only) paths; refreshed on every
     * wake push / ring-me.
     */
    private var pushHintSession: String? = null
    private var pushHintIsTransfer = false
    private var pushHintCaller: String? = null
    private var pushHintAtMs: Long? = null

    /** Hook for a listener that must hear about swallowed failures (#168A). */
    var onInternalFailure: ((String, Throwable) -> Unit)? = null

    /** Hears each session whose ring-me the server answered. Evidence only
     *  (ring beacons); a listener that throws never reaches the wake path. */
    var onRingMeSent: ((String) -> Unit)? = null

    /** Hears each session a wake push named that the server says stopped ringing, so the
     *  ring the push raised can end now instead of at the ring window. */
    var onWakeSessionOver: ((String) -> Unit)? = null

    var companyId: String? = null
        private set
    private var callerIdName: String = ""

    /** Moves on with every [stop], so a connection begun before it is never finished. */
    private var registration = 0

    init {
        scope.launch {
            sdk.events.collect { event ->
                // One malformed event must neither kill this collector nor
                // the process (#168A) — swallow, report, keep listening.
                try {
                    onSdkEvent(event)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    onInternalFailure?.invoke("sdk-event", cause)
                }
            }
        }
        // Whatever ended the last call, this is where a connection it held back is made.
        scope.launch {
            state.map { CallWakePolicy.anyEngaged(it.calls) }
                .distinctUntilChanged()
                .drop(1)
                .collect { busy -> if (!busy) onLineClear() }
        }
    }

    private fun onLineClear() {
        val next = nextLine
        nextLine = null
        if (next != null) start(next.first, next.second) else scheduleRecover()
    }

    /**
     * Begin (or keep) registration for a company. Fire-and-forget and silent
     * on failure — texting is unaffected; the Call button and the watchdog
     * retry. Registering is also what makes this member ring-eligible.
     */
    fun start(companyId: String, callerIdName: String = "") {
        val switching = this.companyId != null && this.companyId != companyId
        if (switching && CallWakePolicy.anyEngaged(_state.value.calls)) {
            // The other workspace is a different credential, so taking its line drops the call.
            nextLine = companyId to callerIdName
            return
        }
        nextLine = null
        this.companyId = companyId
        if (callerIdName.isNotBlank()) this.callerIdName = callerIdName
        if (switching) {
            // A different company means a different credential — rebuild.
            sdk.disconnect()
            _state.update { CallStateMachine.disconnected(it) }
        }
        scope.launch {
            runCatching { ensureConnected() }
        }
    }

    /**
     * Take this device off the phone line: live calls end, rings go quiet, and
     * nothing connects again until [start]. A ringing call is not declined, so it
     * keeps ringing on the member's other devices.
     */
    fun stop() {
        registration++
        companyId = null
        callerIdName = ""
        nextLine = null
        recoverJob?.cancel()
        callCheckJob?.cancel()
        _state.value.calls
            .filterNot { it.direction == CallDirection.INBOUND && it.phase == CallPhase.RINGING }
            .forEach { hangup(it.id) }
        reapOnClientDeath()
        sdk.disconnect()
        watchJobs.values.forEach { it.cancel() }
        watchJobs.clear()
        handles.clear()
        sdkPhases.clear()
        pendingHoldToggle.clear()
        resolvingLegs.clear()
        cancelledPlacements.clear()
        ringFirstSeenMs.clear()
        consultInviteWatchdog?.cancel()
        consultInviteWatchdog = null
        completingConsult = false
        resumeAfterConsult = null
        pushHintSession = null
        pushHintIsTransfer = false
        pushHintCaller = null
        pushHintAtMs = null
        _state.value = SoftphoneSnapshot()
    }

    /**
     * Mint a fresh token and register. Single-flight, and a no-op unless the line is
     * down. A new client drops the calls of the old one, so while a call is live this
     * leaves the line to the SDK, which reconnects and picks the call up again.
     */
    private suspend fun ensureConnected() {
        connectMutex.withLock {
            val company = companyId ?: return
            val started = registration
            if (_state.value.status != SoftphoneStatus.DISCONNECTED) return
            // A call still being placed has no leg yet, and needs this connection to get one.
            if (_state.value.calls.any { CallWakePolicy.engagedLeg(it) && placementSession(it.id) == null }) {
                CallFlowLog.log("socket", "connect skipped - a call is live")
                return
            }
            _state.update { CallStateMachine.connecting(it) }
            try {
                val token = api.mintToken(company)
                if (company != companyId || started != registration) {
                    _state.update { CallStateMachine.disconnected(it) }
                    return
                }
                sdk.connect(token.token, callerIdName)
            } catch (cause: Exception) {
                _state.update { CallStateMachine.disconnected(it) }
                throw cause
            }
        }
    }

    private suspend fun awaitReady() {
        if (_state.value.status == SoftphoneStatus.READY) return
        withTimeoutOrNull(readyTimeoutMs) {
            state.first { it.status == SoftphoneStatus.READY }
        } ?: throw ApiException(
            code = ApiErrorCode.NETWORK,
            message = diagnosticText("common.errPhoneConnect"),
            httpStatus = 0,
            messageKey = "common.errPhoneConnect",
        )
    }

    /**
     * Recovery watchdog entry — call on network-regained / app-foreground /
     * socket-close. Debounced so a burst collapses into one attempt; no-op
     * while healthy; NEVER rebuilds while a call is live (#138) — the
     * call-end path re-arms it once the line clears.
     */
    fun scheduleRecover() {
        if (_state.value.status == SoftphoneStatus.READY) return
        if (recoverJob?.isActive == true) return
        CallFlowLog.log("recover", "recover scheduled debounce=${recoverDebounceMs}ms")
        recoverJob = scope.launch {
            delay(recoverDebounceMs)
            if (_state.value.status == SoftphoneStatus.READY) return@launch
            // #195 F3 honest gate: only a GENUINELY ENGAGED leg defers recovery
            // (#138's "never rebuild while a call is live"). A silenced/stale
            // RINGING zombie is presentation debris, not a call — letting it
            // wedge recovery is how a dead socket stayed dead for good.
            if (CallWakePolicy.anyEngaged(_state.value.calls)) return@launch
            runCatching { ensureConnected() }
        }
    }

    /** Status-pill tap: force a rebuild now (still refuses during a call). */
    fun retryNow() {
        // #195 F3: same honest gate as scheduleRecover — an engaged leg refuses
        // the rebuild; a zombie ring must never block the user's own retry.
        if (CallWakePolicy.anyEngaged(_state.value.calls)) return
        sdk.disconnect()
        _state.update { CallStateMachine.disconnected(it) }
        scope.launch { runCatching { ensureConnected() } }
    }

    /**
     * #195 F5 — the socket reset after a FAILED answer. Called (via the bridge)
     * when a registry teardown (bind deadline / ring window) kills a call the
     * user had ANSWERED: the leg never bound or never accepted, which is the
     * zombie-socket signature — the SDK claims READY but its legs never
     * materialize. If nothing is genuinely engaged, rebuild the socket outright
     * (mint-on-connect is the designed recovery), so at most ONE call is ever
     * lost to a zombie socket. State hygiene only — no leg is ever hung up here.
     */
    fun forceRecoverAfterAnswerFailure() {
        if (CallWakePolicy.anyEngaged(_state.value.calls)) {
            CallFlowLog.log("recover", "answer-failure rebuild skipped - engaged leg present")
            return
        }
        CallFlowLog.log("recover", "answer failed with no engaged leg - rebuilding socket")
        sdk.disconnect()
        _state.update { CallStateMachine.disconnected(it) }
        scope.launch { runCatching { ensureConnected() } }
    }

    fun clearError() {
        _state.update { CallStateMachine.clearError(it) }
    }

    /** Surface a client-side failure (mic permission, telecom refusal). */
    fun reportUiError(message: String) {
        _state.update { CallStateMachine.error(it, message) }
    }

    // ------------------------------------------------------------------ SDK

    private fun onSdkEvent(event: SdkEvent) {
        when (event) {
            is SdkEvent.Ready -> {
                CallFlowLog.log("socket", "Ready")
                consecutiveSdkErrors = 0
                _state.update { CallStateMachine.ready(it) }
                checkLiveCalls()
            }

            is SdkEvent.Disconnected -> {
                CallFlowLog.log("socket", "Disconnected")
                _state.update { CallStateMachine.disconnected(it) }
                // #195 F1: a dead client's RINGING legs and held INVITEs are
                // ZOMBIES — their phase flows can never emit after a rebuild,
                // so nothing else will ever clear them and they wedge every
                // gate that counts them. Reap the presentation state now
                // (never a BYE — the server owns the real legs).
                reapOnClientDeath()
                scheduleRecover()
                checkCallsWhileDown()
            }

            is SdkEvent.Error -> {
                // Often an auth/token failure — the SDK's own reconnect can't
                // fix a dead token; a fresh mint + registration can. Deferred
                // automatically while a call is live.
                //
                // QUIET BY DEFAULT: single socket errors are routine mobile
                // churn that [scheduleRecover] heals in seconds — surfacing
                // each one produced a phantom "Calling is temporarily
                // unavailable" popup while simply browsing. The user-visible
                // message is reserved for a PERSISTENT outage (3+ consecutive
                // failures without a READY in between) or an error while a
                // call is actually live.
                consecutiveSdkErrors++
                CallFlowLog.log(
                    "socket",
                    "Error consecutive=$consecutiveSdkErrors message=${event.message?.take(120)}",
                )
                val worthTelling =
                    _state.value.liveCalls.isNotEmpty() || consecutiveSdkErrors >= 3
                _state.update {
                    val down = CallStateMachine.disconnected(it)
                    if (worthTelling) {
                        CallStateMachine.error(
                            down,
                            uiText("telephony.temporarilyUnavailable"),
                        )
                    } else {
                        down
                    }
                }
                scheduleRecover()
                checkCallsWhileDown()
            }

            is SdkEvent.Incoming -> onIncoming(event)
        }
    }

    private fun onIncoming(event: SdkEvent.Incoming) {
        val id = event.call.id
        // #212 caller-id correctness: the INVITE `from` (event.callerNumber) is the
        // Telnyx-REWRITTEN value, a connection-owned number (the business number)
        // for WebRTC originations, NOT the real caller. The server rides the true
        // caller on the trusted `X-Loonext-Caller` header (same discipline as the
        // session header); prefer it for BOTH the number and the display, and fall
        // back to the untrusted INVITE `from` only for a header-less leg (an older
        // server, or the by-leg path). A null caller (CLIR/anonymous) sends no
        // header, so the fallback surfaces the INVITE value, which the caller
        // knows may be the business number; nothing here can distinguish it without
        // the business number, so the header is the whole correctness story.
        val headerCaller = TelecomCallReducer.callerFromHeaders(event.customHeaders)
        val headerName = TelecomCallReducer.callerNameFromHeaders(event.customHeaders)
        val number = headerCaller ?: event.callerNumber.orEmpty()
        CallFlowLog.log("sip", "INVITE received leg=${CallFlowLog.tail(id)} caller=${CallFlowLog.mask(number)}")
        if (_state.value.calls.any { it.id == id } || heldInvites.containsKey(id)) return
        // Name precedence: the trusted CNAM header, else (only when NO trusted
        // caller header exists) the INVITE's caller-id name, else the number.
        // When the header caller IS present the INVITE name is untrusted too (it
        // is the business number's CNAM), so it is deliberately skipped.
        val name = headerName
            ?: (if (headerCaller == null) event.callerName?.takeIf { it.isNotBlank() } else null)
            ?: number.ifBlank { uiText("contactsTasks.callUnknownCaller") }
        // §3.2 DETERMINISTIC correlation — the `X-Loonext-Session` header IS the
        // authoritative server session (never a caller/time guess). When present
        // the customer session is known at ring time; the OS call keys on it.
        val correlation = TelecomCallReducer.correlateInvite(event.customHeaders, event.legId)
        val headerSession =
            (correlation as? TelecomCallReducer.Correlation.Header)?.session
        val legId = event.legId
        val legKind = TelecomCallReducer.legKindFromHeaders(event.customHeaders)
        if (legKind == "consult-s") {
            val consultation = _state.value.consultation
            if (consultation != null && consultation.sessionId == headerSession && consultation.senderLegId == null) {
                acceptConsultSender(event.call, consultation)
            }
            return
        }
        val transferTarget = legKind == "transfer" || legKind == "consult-t"
        // #213: the server-dialed placer (op) leg for an outbound call THIS member
        // just placed. The server stamps X-Loonext-Session=S on the op dial, so a
        // match against a pending placement means this is OUR own outbound leg —
        // AUTO-answer it and reconcile the "Calling…" chip, NEVER the inbound-ring
        // path (its by-leg resolver is for inbound rings; S is already known here).
        if (headerSession != null) {
            // The server already ended this session and will tear down its leg.
            if (headerSession in recentlyEndedSessions) return
            pendingPlacements[headerSession]?.let { pending ->
                acceptPlacementOpLeg(event.call, headerSession, pending)
                return
            }
            if (cancelledPlacements.remove(headerSession)) {
                declineCancelledPlacement(event.call, headerSession)
                return
            }
            if (transferTarget) forgetOriginalRing(headerSession)
        }
        // §10.1.4 one presentation per session per device: the shared Telnyx
        // credential forks every leg's INVITE to all of a member's devices,
        // so a second INVITE for a session this device already presents is held
        // SILENT. BLOCKING-2a: two INVITEs can share ONE call_session_id (an
        // anonymous caller + a ring-me re-dial), so a caller-NUMBER match is not
        // enough — dedup on the deterministic header SESSION first (the OS call
        // is keyed on S; a second presented leg for S would let a reaped sibling
        // tear the shared OS call down). Fall back to the caller-number proxy for
        // header-absent legs.
        val presentedSessions = (
            _state.value.calls
                .filter { it.phase != CallPhase.ENDED && it.direction == CallDirection.INBOUND }
                .mapNotNull { it.sessionId } +
                heldInvites.values.mapNotNull { it.headerSession }
            ).toSet()
        val sessionDuplicate = headerSession != null && headerSession in presentedSessions
        val inboundCallers = _state.value.calls
            .filter { it.phase != CallPhase.ENDED && it.direction == CallDirection.INBOUND }
            .map { it.peerNumber } + heldInvites.values.map { it.callerNumber }
        val duplicate = sessionDuplicate || CallWakePolicy.holdInviteSilent(inboundCallers, number)
        // Beyond the two-call ceiling the extra INVITE is ALSO held, never
        // declined: the client never hangs up a leg outside user action
        // (§10.1.2), and a decline on a forked leg would kill the ring on the
        // member's other devices too. The server reaps unanswered legs; a
        // freed slot promotes it so the answer race still resolves.
        val overCeiling =
            _state.value.liveCalls.size >= CallStateMachine.MAX_CONCURRENT_CALLS
        if (duplicate || overCeiling) {
            holdInvite(
                event.call, name, number,
                if (duplicate) HoldReason.DUPLICATE else HoldReason.CAPACITY,
                headerSession, legId, transferTarget,
            )
            return
        }
        presentIncoming(event.call, name, number, headerSession, legId, transferTarget)
    }

    private fun forgetOriginalRing(session: String) {
        // The transfer INVITE proves the session has already been answered.
        // Its original unanswered forks may still be waiting for the server BYE.
        heldInvites.filterValues { it.headerSession == session && !it.transferTarget }
            .keys.toList().forEach { releaseHeld(it) }
        _state.value.calls.filter {
            it.sessionId == session && it.direction == CallDirection.INBOUND &&
                it.phase == CallPhase.RINGING && !it.transferTarget
        }.forEach { dropRingingPresentation(it.id) }
    }

    private fun acceptConsultSender(handle: SdkCallHandle, consultation: Consultation) {
        val original = _state.value.activeCall ?: return
        if (original.id != consultation.originalCallId) return
        val snapshot = CallSnapshot(
            id = handle.id,
            direction = CallDirection.OUTBOUND,
            peerName = consultation.targetName,
            peerNumber = original.peerNumber,
            phase = CallPhase.CONNECTING,
            consultSender = true,
        )
        handles[handle.id] = handle
        sdkPhases[handle.id] = CallPhase.CONNECTING
        consultInviteWatchdog?.cancel()
        requestHold(original.id, hold = true)
        _state.update {
            CallStateMachine.placing(it, snapshot).copy(consultation = consultation.copy(senderLegId = handle.id))
        }
        watch(handle)
        _events.tryEmit(CoreEvent.OutgoingPlaced(snapshot))
        runCatching { handle.accept(original.peerNumber.ifBlank { "unknown" }) }
            .onFailure { cause ->
                onInternalFailure?.invoke("consult-answer", cause)
                finishConsult(resumeCaller = true)
            }
    }

    /**
     * #213: THIS member's own server-dialed placer (op) leg arrived (its
     * X-Loonext-Session matched a pending placement). AUTO-answer it — the mic was
     * pre-granted at placeCall so the accept never re-prompts — and reconcile the
     * synthetic "Calling…" chip onto this real SDK call, keeping it an OUTBOUND
     * call to the customer. The session S is already known, so this leg NEVER runs
     * the by-leg resolver used for inbound rings (it stays OUTBOUND, and the
     * OUTBOUND-at-ACTIVE session backfill also skips it since sessionId is set).
     */
    private fun acceptPlacementOpLeg(
        handle: SdkCallHandle,
        session: String,
        pending: PendingPlacement,
    ) {
        pending.timer?.cancel()
        pendingPlacements.remove(session)
        val id = handle.id
        CallFlowLog.log(
            "place",
            "op INVITE bound for placement S=${CallFlowLog.tail(session)} leg=${CallFlowLog.tail(id)} - auto-answering",
        )
        handles[id] = handle
        sdkPhases[id] = CallPhase.CONNECTING
        // Answer the op INVITE. The customer is the party we dialed; there is no
        // "destination number" to route here beyond satisfying the SDK accept API,
        // so pass the stored customer number (a header-absent op leg would still
        // carry it from the placement).
        runCatching { handle.accept(pending.peerNumber.ifBlank { "unknown" }) }
            .onFailure { cause ->
                // #168A: degrade to an in-app line, never process death. The chip is
                // reconciled below regardless; a leg the SDK already tore down ends
                // itself through its phase flow.
                reportUiError(uiText("telephony.connectFailed"))
                onInternalFailure?.invoke("placement-accept", cause)
            }
        _state.update { CallStateMachine.placementConnected(it, pending.placementId, id, session) }
        watch(handle)
        // §7: present it to Telecom as an OUTGOING call (same audio ownership as a
        // normal outbound dial) — keyed on this real leg id, which is now the chip's.
        _state.value.calls.firstOrNull { it.id == id }?.let {
            _events.tryEmit(CoreEvent.OutgoingPlaced(it))
        }
    }

    /**
     * #213: the op INVITE for a placement the member CANCELLED during "Calling…"
     * arrived — DECLINE it (hang up) so the DO tears the call down and drops the
     * server-dialed customer leg. This IS explicit user action — the member's own
     * earlier cancel (which populated [cancelledPlacements] from [hangup]), simply
     * deferred until the op leg finally materialized — NOT a staleness/reconcile
     * kill. The op leg is presented nowhere, so there is no chip to clear.
     */
    private fun declineCancelledPlacement(handle: SdkCallHandle, session: String) {
        CallFlowLog.log(
            "place",
            "op INVITE for cancelled placement S=${CallFlowLog.tail(session)} - declining",
        )
        runCatching { handle.end() }
    }

    private fun presentIncoming(
        handle: SdkCallHandle,
        name: String,
        number: String,
        headerSession: String?,
        legId: String?,
        transferTarget: Boolean,
    ) {
        val otherLiveCalls = _state.value.liveCalls.size
        val snapshot = CallSnapshot(
            id = handle.id,
            direction = CallDirection.INBOUND,
            peerName = name,
            peerNumber = number,
            phase = CallPhase.RINGING,
            // §3.2: header-known customer session at ring time (else resolved
            // by-leg post-answer, as before, when the header was absent).
            sessionId = headerSession,
            transferTarget = transferTarget,
        )
        handles[handle.id] = handle
        sdkPhases[handle.id] = CallPhase.RINGING
        // F2: TTL clock — getOrPut so a promoted held fork keeps its ORIGINAL
        // first-seen (the TTL bounds the ring's total life).
        ringFirstSeenMs.getOrPut(handle.id) { now() }
        ensureRingTtlSweep()
        _state.update { CallStateMachine.incoming(it, snapshot) }
        watch(handle)
        _events.tryEmit(CoreEvent.IncomingRinging(snapshot, legId))
        // §10.1.1 present-from-state: fast path first (the ring is already
        // presenting), THEN the concurrent /state reconcile — a ringing-exit
        // verdict SILENCES the presentation (banner/ringer/notification down)
        // while the leg waits for the server BYE. Never a client hangup.
        if (!transferTarget) reconcilePresentation(inviteCaller = number, otherLiveCalls = otherLiveCalls)
    }

    /** Track a held INVITE (§10.1.4) until it dies or gets promoted. */
    private fun holdInvite(
        handle: SdkCallHandle,
        name: String,
        number: String,
        reason: HoldReason,
        headerSession: String? = null,
        legId: String? = null,
        transferTarget: Boolean,
    ) {
        val id = handle.id
        heldInvites[id] = HeldInvite(handle, name, number, reason, headerSession, legId, transferTarget)
        // F2: held INVITEs are subject to the same ring TTL as presented ones.
        ringFirstSeenMs.getOrPut(id) { now() }
        ensureRingTtlSweep()
        // Publish this held leg so the registry counts it as a live leg of the
        // session even though it is never presented — the presented leg's death
        // then re-homes the OS call here instead of tearing it down.
        publishHeldLegs()
        heldWatchJobs[id] = scope.launch {
            handle.phases.collect { phase ->
                if (phase == CallPhase.ENDED) releaseHeld(id)
            }
        }
    }

    /**
     * The user DECLINED [session] (§ Telecom reject) — STOP TRACKING every
     * silently-held fork of that session so [maybePromoteHeld] cannot promote one
     * into a fresh ring after the decline. Mirrors [applyRingingExit]: release
     * (untrack) only, never a client-side leg reject — the decline already dropped
     * this member server-side, and the leg's own BYE tears it down. A local reject
     * of a forked leg risks cancelling the ring on the member's other devices.
     */
    fun releaseHeldForSession(session: String) {
        heldInvites.entries
            .filter { it.value.headerSession == session }
            .map { it.key }
            .forEach { releaseHeld(it) }
    }

    /** Forget a held INVITE (its BYE arrived, or its session died). Re-publishing
     *  drops it from the snapshot's held map, so the registry's authoritative
     *  live-leg set for the session shrinks — if it was the leg an OS call had
     *  re-homed to, the registry ends that call rather than ringing forever.
     *  [promoteHeld] removes the entry itself (a promoted leg is still live — the
     *  snapshot's `calls` takes over reporting it) and re-publishes too. */
    private fun releaseHeld(id: String) {
        heldInvites.remove(id)
        heldWatchJobs.remove(id)?.cancel()
        // F2: the TTL clock dies with the held entry — unless this same leg is
        // still PRESENTED in `calls` (promotion keeps the original clock).
        if (_state.value.calls.none { it.id == id }) ringFirstSeenMs.remove(id)
        publishHeldLegs()
    }

    /**
     * A presented call ENDED — promote a held INVITE if one qualifies
     * (§10.1.4): a duplicate fork promotes only when its presented sibling
     * died still-RINGING and `/state` (when the session is knowable via the
     * push hint) still says `ringing`; a capacity-held ring promotes whenever
     * a slot frees. On doubt (state unreadable / session unknowable) the
     * INVITE promotes — suppressing an unverifiable real ring is worse than
     * briefly presenting a leg the server is about to BYE.
     */
    private fun maybePromoteHeld(endedRinging: CallSnapshot?) {
        if (heldInvites.isEmpty()) return
        val snapshot = _state.value
        if (snapshot.liveCalls.size >= CallStateMachine.MAX_CONCURRENT_CALLS) return
        val duplicateId = endedRinging?.let { ended ->
            heldInvites.entries.firstOrNull { (_, held) ->
                held.reason == HoldReason.DUPLICATE &&
                    // Match on the DETERMINISTIC header session first (BLOCKING-2a):
                    // an anonymous caller's two forks both have a BLANK number, so
                    // the caller-number proxy never matches them — yet the header
                    // session identifies them exactly. Fall back to the number proxy
                    // only for header-absent legs.
                    (
                        (held.headerSession != null && held.headerSession == ended.sessionId) ||
                            CallWakePolicy.sameCaller(held.callerNumber, ended.peerNumber)
                        )
            }?.key
        }
        val candidateId = duplicateId
            ?: heldInvites.entries.firstOrNull { it.value.reason == HoldReason.CAPACITY }?.key
            ?: return
        val held = heldInvites.getValue(candidateId)
        val verifySession = if (held.reason == HoldReason.DUPLICATE && !held.transferTarget) {
            CallWakePolicy.reconcileSession(
                hintSession = pushHintSession,
                hintAtMs = pushHintAtMs,
                nowMs = now(),
                otherLiveCalls = snapshot.liveCalls.size,
                hintCaller = pushHintCaller,
                inviteCaller = held.callerNumber,
            )
        } else {
            null
        }
        val company = companyId
        if (verifySession == null || company == null) {
            promoteHeld(candidateId)
            return
        }
        scope.launch {
            val live = runCatching { api.sessionState(company, verifySession) }.getOrNull()
            if (live != null && CallWakePolicy.isRingingExit(live.state)) {
                // The session is over — the fork must not ring a dead call.
                // Release (stop tracking) only; the server BYE ends the leg.
                releaseHeld(candidateId)
            } else if (heldInvites.containsKey(candidateId)) {
                promoteHeld(candidateId)
            }
        }
    }

    private fun promoteHeld(id: String) {
        val held = heldInvites.remove(id) ?: return
        heldWatchJobs.remove(id)?.cancel()
        if (_state.value.liveCalls.size >= CallStateMachine.MAX_CONCURRENT_CALLS) {
            // A slot filled while we deliberated — hold again.
            holdInvite(
                held.handle, held.callerName, held.callerNumber, HoldReason.CAPACITY,
                held.headerSession, held.legId, held.transferTarget,
            )
            return
        }
        // ORDERING INVARIANT (keep): the dying presented leg's removal was emitted
        // to `state` by onSdkPhase BEFORE this promotion runs, and presentIncoming's
        // IncomingRinging event is emitted AFTER. On the single Main.immediate FIFO
        // loop the state collector (SoftphoneManager.syncPlatform → setLiveLegs
        // re-home) therefore runs before the event collector (onIncomingRinging →
        // onLegBound → accept). That is what lets a promoted fork re-accept cleanly
        // after an answer-glare (accepted-but-never-active owner) without dead air.
        // Do NOT reorder promotion ahead of the dead leg's state removal.
        presentIncoming(
            held.handle, held.callerName, held.callerNumber, held.headerSession, held.legId, held.transferTarget,
        )
        // Drop it from the held map only AFTER it is in `calls`, so the session's
        // authoritative live-leg set (presented ∪ held) never transiently empties
        // and tears the re-homed OS call down a beat before the promotion lands.
        publishHeldLegs()
    }

    /**
     * §10.1.1 reconcile: correlate the fresh INVITE to a session via the wake
     * hint (conservative guards in [CallWakePolicy.reconcileSession]) and ask
     * `/state`. Runs concurrently — never blocks or delays the ring — and a
     * ringing-exit verdict only SILENCES presentation. Only a 200 dismisses:
     * a 404/network failure leaves the ring alone (the server BYE is the
     * backstop for a genuinely dead session).
     */
    private fun reconcilePresentation(inviteCaller: String?, otherLiveCalls: Int) {
        val company = companyId ?: return
        val session = CallWakePolicy.reconcileSession(
            hintSession = pushHintSession,
            hintAtMs = pushHintAtMs,
            nowMs = now(),
            otherLiveCalls = otherLiveCalls,
            hintCaller = pushHintCaller,
            inviteCaller = inviteCaller,
        ) ?: return
        scope.launch {
            val live = try {
                api.sessionState(company, session)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                return@launch
            }
            if (CallWakePolicy.isRingingExit(live.state) && !keepTransferRing(session, live.state)) {
                applyRingingExit(session)
            }
        }
    }

    /**
     * Terminal updates finish pending outgoing placements. Ringing-exit updates
     * silence the inbound presentation while the server cancels the leg.
     */
    fun onCallSessionUpdate(sessionId: String, state: String?) {
        if (sessionId.isBlank()) return
        if (state?.startsWith("ended_") == true) {
            recentlyEndedSessions.add(sessionId)
            if (recentlyEndedSessions.size > RECENT_SESSION_LIMIT) {
                recentlyEndedSessions.remove(recentlyEndedSessions.first())
            }
            pendingPlacements.remove(sessionId)?.let { pending ->
                pending.timer?.cancel()
                CallFlowLog.log("place", "placement ended S=${CallFlowLog.tail(sessionId)} state=$state")
                _state.update {
                    CallStateMachine.placementFailed(it, pending.placementId, uiText("contactsTasks.phaseEnded"))
                }
            }
            endAnsweredCalls(sessionId)
        }
        if (!CallWakePolicy.isRingingExit(state)) return
        if (keepTransferRing(sessionId, state)) return
        applyRingingExit(sessionId)
    }

    /**
     * The server ended [sessionId], so the answered call here is over too. The leg's own
     * BYE normally says so first; when it was lost, nothing else would ever end the call.
     */
    private fun endAnsweredCalls(sessionId: String) {
        _state.value.calls
            .filter { it.sessionId == sessionId && isAnswered(it) }
            .forEach { call ->
                CallFlowLog.log("reap", "session over - ending leg=${CallFlowLog.tail(call.id)}")
                val handle = handles[call.id]
                if (handle == null) {
                    _state.update { CallStateMachine.sdkPhase(it, call.id, CallPhase.ENDED, now()) }
                } else {
                    // Frees the microphone and the media. The leg is dead on the server.
                    runCatching { handle.end() }
                    onPhase(handle, CallPhase.ENDED)
                }
            }
    }

    private fun isAnswered(call: CallSnapshot): Boolean = placementSession(call.id) == null &&
        (call.phase == CallPhase.ACTIVE || call.phase == CallPhase.HELD || call.phase == CallPhase.CONNECTING)

    /**
     * Ask the server about every call on this device and end the ones that are over.
     * For the moments an ending may have been missed: the line came back, the app was
     * opened again, or a new call arrives while an old one still seems to be here.
     */
    fun checkLiveCalls() {
        if (_state.value.calls.none { CallWakePolicy.engagedLeg(it) && it.sessionId != null }) return
        scope.launch { endFinishedCalls() }
    }

    private suspend fun endFinishedCalls() {
        val company = companyId ?: return
        _state.value.calls
            .filter { CallWakePolicy.engagedLeg(it) && placementSession(it.id) == null }
            .mapNotNull { it.sessionId }
            .distinct()
            .forEach { session ->
                val live = try {
                    api.sessionState(company, session)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (_: Exception) {
                    return@forEach
                }
                if (live.state?.startsWith("ended_") != true) return@forEach
                onCallSessionUpdate(session, live.state)
                _state.value.calls
                    .filter { it.sessionId == session && it.phase == CallPhase.RINGING }
                    .forEach { dropRingingPresentation(it.id) }
            }
    }

    /** With the line down no BYE can arrive, so ask until it is back or no call is left. */
    private fun checkCallsWhileDown() {
        if (callCheckJob?.isActive == true) return
        callCheckJob = scope.launch {
            while (_state.value.status != SoftphoneStatus.READY && _state.value.calls.any(::isAnswered)) {
                delay(CALL_CHECK_MS)
                endFinishedCalls()
            }
        }
    }

    fun keepTransferRing(sessionId: String, state: String?): Boolean {
        if (state != CallWakePolicy.STATE_ANSWERED) return false
        val recentTransferPush = pushHintIsTransfer && pushHintSession == sessionId &&
            pushHintAtMs?.let { !CallWakePolicy.ringExpired(it, now()) } == true
        return _state.value.liveCalls.any { it.sessionId == sessionId && it.transferTarget } ||
            recentTransferPush
    }

    /**
     * `kind:'call_end'` revocation push (calls-v3 §9.2): the tray entry is
     * cancelled by tag in the messaging service; here the in-app surfaces
     * (banner, ringer, CallStyle notification) come down via the silenced
     * flag, and correlated held INVITEs stop being promotable. No telecom or
     * SDK interaction of any kind.
     */
    fun onCallEndPush(sessionId: String) {
        if (sessionId.isBlank()) return
        applyRingingExit(sessionId)
    }

    private fun applyRingingExit(sessionId: String) {
        // Held INVITEs correlated to the dead session must never promote
        // into it (the leg's own BYE still tears them down).
        if (pushHintSession == sessionId) {
            heldInvites.filterValues { held ->
                !CallWakePolicy.callerMismatch(pushHintCaller, held.callerNumber)
            }.keys.toList().forEach { releaseHeld(it) }
        }
        val ids = CallWakePolicy.dismissalsForRingingExit(
            calls = _state.value.calls,
            sessionId = sessionId,
            hintSession = pushHintSession,
            hintAtMs = pushHintAtMs,
            nowMs = now(),
            hintCaller = pushHintCaller,
        )
        if (ids.isEmpty()) return
        ids.forEach { id ->
            _state.update { CallStateMachine.presentationSilenced(it, id) }
        }
        if (pushHintSession == sessionId) {
            // One hint dismisses at most one ring — the NEXT call must not
            // inherit a stale correlation.
            pushHintSession = null
            pushHintCaller = null
            pushHintAtMs = null
        }
    }

    // ------------------------------------------------- zombie hygiene (#195)

    /**
     * #195 F1 — the SDK client died (socket [SdkEvent.Disconnected]): every
     * still-RINGING presented call and every held INVITE belonged to that
     * client, and their per-call flows can NEVER emit again after a rebuild.
     * Drop the presentation state (watchers cancelled, `calls`/held cleared)
     * so no immortal zombie wedges the wake/recovery gates. This is state
     * hygiene, not teardown: no BYE, no decline — the server owns the legs.
     */
    private fun reapOnClientDeath() {
        _state.value.calls
            .filter { it.phase == CallPhase.RINGING }
            .forEach { call ->
                CallFlowLog.log(
                    "reap",
                    "client died - dropping RINGING zombie leg=${CallFlowLog.tail(call.id)} " +
                        "caller=${CallFlowLog.mask(call.peerNumber)}",
                )
                dropRingingPresentation(call.id)
            }
        heldInvites.keys.toList().forEach { id ->
            CallFlowLog.log(
                "reap",
                "client died - releasing held INVITE leg=${CallFlowLog.tail(id)}",
            )
            releaseHeld(id)
        }
        // #213: a pending placement's op INVITE can never arrive on a dead socket —
        // fail it honestly now instead of leaving a "Calling…" chip hanging for the
        // full placement timeout (the timer is the backstop for a live socket).
        pendingPlacements.entries.toList().forEach { (session, pending) ->
            pending.timer?.cancel()
            pendingPlacements.remove(session)
            CallFlowLog.log("reap", "client died - failing pending placement S=${CallFlowLog.tail(session)}")
            _state.update {
                CallStateMachine.placementFailed(
                    it,
                    pending.placementId,
                    uiText(PLACEMENT_UNREACHABLE_KEY),
                )
            }
        }
    }

    /**
     * #195 F2 — one bounded sweep job while any inbound ring (presented or
     * held) is tracked; exits on its own once nothing is left, so it can
     * never leak. Each pass drops rings older than [CallWakePolicy.RING_TTL_MS]
     * — the server ring window (45s) plus grace, so the real leg is already
     * dead. Presentation state only; never a BYE.
     */
    private fun ensureRingTtlSweep() {
        if (ringTtlJob?.isActive == true) return
        ringTtlJob = scope.launch {
            while (ringFirstSeenMs.isNotEmpty()) {
                delay(CallWakePolicy.RING_TTL_SWEEP_MS)
                reapExpiredRings()
            }
        }
    }

    private fun reapExpiredRings() {
        val nowMs = now()
        _state.value.calls
            .filter { it.phase == CallPhase.RINGING && it.direction == CallDirection.INBOUND }
            .forEach { call ->
                val firstSeen = ringFirstSeenMs[call.id] ?: return@forEach
                if (!CallWakePolicy.ringExpired(firstSeen, nowMs)) return@forEach
                CallFlowLog.log(
                    "reap",
                    "ring TTL (${CallWakePolicy.RING_TTL_MS}ms) - dropping stale ring " +
                        "leg=${CallFlowLog.tail(call.id)} silenced=${call.silenced}",
                )
                dropRingingPresentation(call.id)
            }
        heldInvites.keys.toList().forEach { id ->
            val firstSeen = ringFirstSeenMs[id] ?: return@forEach
            if (!CallWakePolicy.ringExpired(firstSeen, nowMs)) return@forEach
            CallFlowLog.log(
                "reap",
                "ring TTL - releasing stale held INVITE leg=${CallFlowLog.tail(id)}",
            )
            releaseHeld(id)
        }
        // Ids no longer tracked anywhere (raced out between passes) — prune so
        // the sweep's own liveness check can reach empty.
        val tracked = _state.value.calls.map { it.id }.toSet() + heldInvites.keys
        ringFirstSeenMs.keys.retainAll(tracked)
    }

    /**
     * Drop ONE still-RINGING call's local presentation (F1/F2): cancel its
     * watcher, forget its handle, and remove it from `calls` through the same
     * silent-removal path a server-reaped ring takes. The snapshot change then
     * drives the platform teardown (setLiveLegs) exactly like a real ring
     * death. NEVER ends the leg — the server owns it.
     */
    private fun dropRingingPresentation(id: String) {
        watchJobs.remove(id)?.cancel()
        handles.remove(id)
        sdkPhases.remove(id)
        resolvingLegs.remove(id)
        pendingHoldToggle.remove(id)
        ringFirstSeenMs.remove(id)
        _state.update { CallStateMachine.sdkPhase(it, id, CallPhase.ENDED, now()) }
    }

    private fun watch(handle: SdkCallHandle) {
        watchJobs[handle.id] = scope.launch {
            handle.phases.collect { phase ->
                if (phase != null) onPhase(handle, phase)
            }
        }
    }

    private fun onPhase(handle: SdkCallHandle, phase: CallPhase) {
        val id = handle.id
        sdkPhases[id] = phase
        pendingHoldToggle.remove(id)
        val before = _state.value
        val prev = before.calls.firstOrNull { it.id == id } ?: return
        CallFlowLog.log("phase", "${phase.name} leg=${CallFlowLog.tail(id)} sess=${CallFlowLog.tail(prev.sessionId)}")
        _state.update { CallStateMachine.sdkPhase(it, id, phase, now()) }
        if (resumeAfterConsult == id) {
            resumeAfterConsult = null
            if (phase == CallPhase.HELD) requestHold(id, hold = false)
        }

        if (phase == CallPhase.ACTIVE) {
            // F2: an answered leg is no longer a ring — stop its TTL clock (a
            // live call must never be swept, and the sweep job can wind down).
            ringFirstSeenMs.remove(id)
            // One active audio path: SDK-hold whichever call was active before
            // this one connected (the reducer already demoted it in state).
            before.activeId?.let { previousActive ->
                if (previousActive != id) requestHold(previousActive, hold = true)
            }
            if (prev.direction == CallDirection.INBOUND && prev.sessionId == null) {
                resolveSession(handle)
            }
            if (prev.direction == CallDirection.OUTBOUND && prev.sessionId == null && !prev.consultSender) {
                // #211 FALLBACK ONLY: the server-minted session (S) is normally
                // stamped at placement from the authorize response, so this runs
                // only for a pre-#211 / kill-switch server that returned no id.
                // The SDK's telnyxSessionId is the SDK's OWN leg id, NOT S, which
                // the server never keys on, so a call that lands here can read
                // notes but cannot address transfer/consult server-side.
                handle.telnyxSessionId?.let { session ->
                    _state.update { CallStateMachine.sessionKnown(it, id, session) }
                }
            }
        }
        if (phase == CallPhase.ENDED) {
            val consultation = _state.value.consultation
            if (consultation?.senderLegId == id && !completingConsult) finishConsult(resumeCaller = true)
            if (consultation?.originalCallId == id) finishConsult(resumeCaller = false)
            handles.remove(id)
            sdkPhases.remove(id)
            resolvingLegs.remove(id)
            ringFirstSeenMs.remove(id) // F2: the TTL clock dies with the leg
            watchJobs.remove(id)?.cancel()
            // §10.1.4 promotion: a presented ring that died un-answered may
            // hand presentation to a held duplicate fork (if the session
            // still rings); any freed slot promotes a capacity-held INVITE.
            maybePromoteHeld(
                endedRinging = prev.takeIf {
                    it.phase == CallPhase.RINGING && it.direction == CallDirection.INBOUND
                },
            )
        }
    }

    /**
     * The answered inbound leg is the RING leg — resolve the CUSTOMER
     * call_session_id so transfer/notes/voicemail address the right call.
     * Retries briefly (the webhook ledger row can land a beat after answer);
     * live-call ops stay disabled until it lands.
     */
    private fun resolveSession(handle: SdkCallHandle) {
        val company = companyId ?: return
        if (!resolvingLegs.add(handle.id)) return
        scope.launch {
            var backoffMs = 600L
            repeat(6) {
                val ccid = handle.callControlId
                if (ccid != null) {
                    try {
                        val resolved = api.resolveByLeg(company, ccid)
                        _state.update {
                            CallStateMachine.sessionKnown(it, handle.id, resolved.call_session_id)
                        }
                        return@launch
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (_: Exception) {
                        // Not ledgered yet (or a blip) — retry below.
                    }
                }
                delay(backoffMs)
                backoffMs = (backoffMs * 2).coerceAtMost(5_000)
            }
            // Allow a fresh attempt if the caller retries a live-call op.
            resolvingLegs.remove(handle.id)
        }
    }

    // ------------------------------------------------------------------ ops

    /**
     * Place an outbound call. Exactly one origin: an existing thread, a
     * contact (no thread yet), or raw dialed digits. Gate refusals surface as
     * [ApiException] BY CODE (usage_cap_reached, subscription_inactive,
     * conflict "number on another call", validation_failed).
     *
     * #213: the client NO LONGER dials the customer. Dialing the customer from
     * here produced only the PLACER's own WebRTC leg, so customer_call_control_id
     * was stamped with the placer's leg and a blind transfer's bridge-steal
     * grabbed the placer and dropped the customer. Now the SERVER dials the
     * customer as a real Call-Control leg AND rings THIS member's own softphone as
     * the placer (op) leg. So placeCall authorizes, registers a PENDING PLACEMENT
     * keyed on the server session S, shows a "Calling…" chip, and WAITS for the op
     * INVITE (an inbound SDK call carrying X-Loonext-Session=S) which [onIncoming]
     * auto-answers and reconciles into this chip. No newCall.
     */
    suspend fun placeCall(
        displayName: String,
        conversationId: String? = null,
        contactId: String? = null,
        to: String? = null,
        phoneNumberId: String? = null,
        contactPhoneE164: String? = null,
    ) {
        // The server dials the customer as soon as it is asked. During a call the line can't be
        // rebuilt, so one that is down, or still another workspace's, would ring them for nobody.
        val cannotConnect = switchWaiting ||
            (CallWakePolicy.anyEngaged(_state.value.calls) && _state.value.status != SoftphoneStatus.READY)
        val company = companyId.takeUnless { cannotConnect } ?: throw ApiException(
            code = ApiErrorCode.NETWORK,
            message = diagnosticText("common.errCallingNotReady"),
            httpStatus = 0,
            messageKey = "common.errCallingNotReady",
        )
        if (_state.value.liveCalls.size >= CallStateMachine.MAX_CONCURRENT_CALLS) {
            throw ApiException(
                code = ApiErrorCode.CONFLICT,
                message = diagnosticText("common.errTwoCalls"),
                httpStatus = 0,
                messageKey = "common.errTwoCalls",
            )
        }
        val auth = api.authorizeBrowserCall(
            companyId = company,
            conversationId = conversationId,
            contactId = contactId,
            to = to,
            phoneNumberId = phoneNumberId,
            contactPhoneE164 = contactPhoneE164,
        )
        val session = auth.call_session_id
        if (session.isNullOrBlank()) {
            // A server that returned no S cannot be correlated to an op INVITE —
            // fail honestly rather than leave a silent dead chip. (Calls v3 always
            // mints S; the field stays nullable only for decode safety.)
            throw ApiException(
                code = ApiErrorCode.CONFLICT,
                message = diagnosticText(PLACEMENT_NO_SESSION_KEY),
                httpStatus = 409,
                messageKey = PLACEMENT_NO_SESSION_KEY,
            )
        }
        if (session in recentlyEndedSessions) {
            CallFlowLog.log("place", "placement ended before authorization returned S=${CallFlowLog.tail(session)}")
            reportUiError(uiText("contactsTasks.phaseEnded"))
            return
        }
        val placementId = placementId(session)
        val peerName = displayName.ifBlank { auth.to }
        // Arm the correlation + show the "Calling…" chip BEFORE (re)connecting, so
        // an op INVITE that races our readiness is still recognized as OUR own
        // placement (never mis-presented as an inbound ring). The customer is the
        // peer; the chip is OUTBOUND/CONNECTING with S already stamped.
        pendingPlacements[session] = PendingPlacement(placementId, peerName, auth.to)
        _state.update {
            CallStateMachine.placing(
                it,
                CallSnapshot(
                    id = placementId,
                    direction = CallDirection.OUTBOUND,
                    peerName = peerName,
                    peerNumber = auth.to,
                    phase = CallPhase.CONNECTING,
                    sessionId = session,
                ),
            )
        }
        CallFlowLog.log("place", "authorized S=${CallFlowLog.tail(session)} - awaiting op INVITE (no client dial)")
        // Make sure the phone is registered so the op INVITE can reach us (the same
        // registration that makes inbound ring work). No newCall.
        try {
            ensureConnected()
            awaitReady()
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            // Registration failed — the op INVITE can never reach us. Drop the chip;
            // the thrown ApiException carries the honest reason to the caller.
            pendingPlacements.remove(session)?.timer?.cancel()
            _state.update { CallStateMachine.dismissed(it, placementId) }
            throw cause
        }
        // Registered — arm the timeout window now (the op INVITE can only arrive
        // once we can receive it). If the op INVITE already landed during connect,
        // the placement was consumed above and there is nothing left to time out.
        pendingPlacements[session]?.let { pending ->
            pending.timer = scope.launch {
                delay(placementTimeoutMs)
                if (pendingPlacements.remove(session) != null) {
                    CallFlowLog.log("place", "placement timed out S=${CallFlowLog.tail(session)}")
                    _state.update {
                        CallStateMachine.placementFailed(
                            it,
                            placementId,
                            uiText(PLACEMENT_UNREACHABLE_KEY),
                        )
                    }
                }
            }
        }
    }

    /** Answer a ringing call; any active call is held first (call waiting). */
    fun answer(id: String) {
        val handle = handles[id] ?: return
        val call = _state.value.calls.firstOrNull { it.id == id } ?: return
        if (call.phase != CallPhase.RINGING) return
        _state.value.activeId?.let { if (it != id) requestHold(it, hold = true) }
        runCatching { handle.accept(call.peerNumber.ifBlank { "unknown" }) }
            .onFailure { cause ->
                // #168A: an SDK refusal degrades to an in-app line, never
                // process death. The call stays RINGING — the user can retry
                // or decline; a leg the SDK already tore down ends itself.
                reportUiError(uiText("telephony.answerFailed"))
                onInternalFailure?.invoke("answer", cause)
            }
        // The caller may have hung up in the same instant — the ring's end
        // event clears the chip silently.
    }

    /** Decline a ringing call / hang up a live one — same SDK verb. */
    fun hangup(id: String) {
        // #213: cancelling a placement still "Calling…" (no op INVITE yet). Its chip
        // id is placement:<S> and there is no SDK leg to end; mark S cancelled so the
        // op INVITE, when it arrives, is DECLINED (the DO then drops the server-dialed
        // customer), and clear the pending timer + chip.
        placementSession(id)?.let { session ->
            val pending = pendingPlacements.remove(session)
            if (pending != null) {
                pending.timer?.cancel()
                cancelledPlacements += session
                CallFlowLog.log("place", "placement cancelled S=${CallFlowLog.tail(session)} - will decline the op INVITE")
                _state.update { CallStateMachine.dismissed(it, id) }
                return
            }
        }
        val handle = handles[id]
        if (handle == null) {
            // Already torn down — just clear the chip.
            _state.update { CallStateMachine.dismissed(it, id) }
            return
        }
        runCatching { handle.end() }
    }

    /**
     * Universal user Decline (#171 R1) — the member-scoped server signal EVERY
     * user-facing Decline routes through (banner, full-screen activity,
     * notification shade, in-call second-ring). It ALWAYS POSTs
     * `decline-mine` — no session in the request — so the server drops THIS
     * member's device from the avenue set of every currently-ringing session.
     * That is the fix for the FOREGROUND live-socket ring: the Android SDK
     * exposes neither a session nor a ccid pre-answer, so the old per-session
     * path resolved null and silently dropped the decline, leaving the caller
     * ringing for the full window. decline-mine needs no resolution, so that
     * silent drop cannot recur.
     *
     * When the launching surface already KNOWS the session (a notification /
     * activity carrying the push `?call=<session>`), that session ALSO gets the
     * narrow per-session [postDecline] as a free fast path (both are idempotent
     * 200 no-ops server-side). Then the local ring leg — the given [callId],
     * else the sole wake-correlated ring — is torn down through [hangup], the
     * single lint-pinned SDK teardown path.
     */
    fun declineCurrent(callId: String? = null, sessionHint: String? = null) {
        // Fast path: a session the surface already knows (free — no resolution).
        sessionHint?.takeIf { it.isNotBlank() }?.let { postDecline(it) }
        // Universal fallback — ALWAYS fires, even with no session at all.
        postDeclineMine()
        // Local teardown of the presented ring (explicit user action).
        val id = callId
            ?: CallWakePolicy.matchLocalRing(_state.value.calls, pushHintCaller)
        id?.let { hangup(it) }
    }

    /**
     * The member-scoped decline-mine server signal ONLY — no local SDK
     * teardown (the OS/Telecom callback that triggers this already owns leg
     * teardown via the bridge, §3.3). Used by [TelecomCallRegistry] on an OS
     * reject / bind-deadline so the answer race resolves on a teammate's phone
     * without double-hanging the leg.
     */
    fun declineMineSignal() = postDeclineMine()

    /**
     * Per-session decline signal ONLY (IMPORTANT-4) — no local SDK teardown (the
     * OS/Telecom callback that triggers this owns leg teardown via the bridge).
     * Used by [TelecomCallRegistry] when MORE THAN ONE ring is presented, so
     * rejecting one does not decline the others (member-scoped decline-mine
     * would drop this device from every ringing session).
     */
    fun declineSessionSignal(session: String) = postDecline(session)

    /**
     * §3.2 by-leg fallback: resolve a header-less inbound leg to its customer
     * session server-side (`GET /v1/calls/live/by-leg/:legId`). Null on any
     * failure within the caller's deadline → the leg is uncorrelatable →
     * honest teardown (never a caller guess).
     *
     * #208 C1: the path parameter matches call_member_legs.call_control_id
     * server-side, so [legCcid] MUST be the leg's call_control_id, never its
     * Telnyx session uuid (a session id can only ever 404). A null/blank ccid
     * (the SDK often exposes none pre-answer) SKIPS the resolve outright and
     * returns null fast: with no valid key the HTTP call is a guaranteed 404,
     * so issuing it would only burn the caller's deadline.
     */
    suspend fun resolveSessionByLeg(legCcid: String?): String? {
        if (legCcid.isNullOrBlank()) {
            CallFlowLog.log("sip", "by-leg resolve skipped (no ccid)")
            return null
        }
        val company = companyId ?: return null
        return try {
            val session = api.resolveByLeg(company, legCcid).call_session_id
            CallFlowLog.log(
                "sip",
                "by-leg resolved ccid=${CallFlowLog.tail(legCcid)} sess=${CallFlowLog.tail(session)}",
            )
            session
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            CallFlowLog.log("sip", "by-leg resolve failed ccid=${CallFlowLog.tail(legCcid)}")
            null
        }
    }

    /** POST the member-scoped decline-mine (#171 R1). Best-effort like every
     *  telephony signal — the leg teardown and the server ladder are backstops. */
    private fun postDeclineMine() {
        val company = companyId ?: return
        scope.launch {
            try {
                api.declineMine(company)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                onInternalFailure?.invoke("decline-mine", cause)
            }
        }
    }

    /** POST the narrow per-session decline (the free fast path when the session
     *  is already known). Best-effort; decline-mine is the universal backstop. */
    private fun postDecline(session: String) {
        val company = companyId ?: return
        if (session.isBlank()) return
        scope.launch {
            try {
                api.decline(company, session)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: ApiException) {
                // The call already ended, so there is nothing left to decline.
                if (cause.httpStatus == 404) {
                    CallFlowLog.log("decline", "session already gone sess=${CallFlowLog.tail(session)}")
                } else {
                    onInternalFailure?.invoke("decline", cause)
                }
            } catch (cause: Exception) {
                onInternalFailure?.invoke("decline", cause)
            }
        }
    }

    /** Hold/unhold flip — unholding another call swaps the active audio. */
    fun toggleHold(id: String) {
        val call = _state.value.calls.firstOrNull { it.id == id } ?: return
        when (call.phase) {
            CallPhase.HELD -> {
                _state.value.activeId?.let { if (it != id) requestHold(it, hold = true) }
                requestHold(id, hold = false)
            }

            CallPhase.ACTIVE -> requestHold(id, hold = true)
            else -> Unit
        }
    }

    fun setMuted(id: String, muted: Boolean) {
        val handle = handles[id] ?: return
        runCatching { handle.setMuted(muted) }
        _state.update { CallStateMachine.muted(it, id, muted) }
    }

    fun dtmf(id: String, digit: String) {
        val handle = handles[id] ?: return
        runCatching { handle.dtmf(digit) }
    }

    fun dismiss(id: String) {
        _state.update { CallStateMachine.dismissed(it, id) }
    }

    /**
     * The SDK only has a hold TOGGLE, so command it strictly from the SDK's
     * own last-reported phase (never the reduced state, which demotes calls
     * structurally before the SDK follows) and never while a toggle is
     * already in flight — a doubled toggle would silently UNDO the hold.
     */
    private fun requestHold(id: String, hold: Boolean) {
        val handle = handles[id] ?: return
        val actual = sdkPhases[id] ?: return
        val eligible = if (hold) actual == CallPhase.ACTIVE else actual == CallPhase.HELD
        if (!eligible) return
        if (!pendingHoldToggle.add(id)) return
        runCatching { handle.toggleHold() }
            .onFailure { pendingHoldToggle.remove(id) }
    }

    // ------------------------------------------------------- live-call ops

    suspend fun liveFacts(sessionId: String): LiveCallFacts =
        api.liveFacts(requireCompany(), sessionId)

    /**
     * The always-200 `/state` read (§8.1) surfaced to the UI. #211: the
     * transfer affordance gates the OUTBOUND session on a serverAddressable
     * read of this. Mere [CallSnapshot.sessionId] presence no longer proves the
     * server owns the session; it is stamped at placement now, before the call
     * answers or even if it fell to a legacy/kill-switch path.
     */
    suspend fun sessionState(sessionId: String): LiveSessionState =
        api.sessionState(requireCompany(), sessionId)

    suspend fun transferTargets(sessionId: String): TransferTargets =
        api.transferTargets(requireCompany(), sessionId)

    suspend fun blindTransfer(sessionId: String, targetUserId: String): TransferAck =
        api.blindTransfer(requireCompany(), sessionId, targetUserId)

    suspend fun startConsult(sessionId: String, targetUserId: String, targetName: String) {
        val company = requireCompany()
        val original = _state.value.activeCall
        if (original?.sessionId != sessionId || original.phase != CallPhase.ACTIVE ||
            _state.value.liveCalls.size != 1 || _state.value.consultation != null
        ) {
            throw ApiException(ApiErrorCode.CONFLICT, uiText("contactsTasks.consultUnavailable"), 409)
        }
        val consultation = Consultation(sessionId, original.id, targetName)
        _state.update { it.copy(consultation = consultation) }
        consultInviteWatchdog = scope.launch {
            delay(CONSULT_INVITE_TIMEOUT_MS)
            val pending = _state.value.consultation
            if (pending?.sessionId == sessionId && pending.senderLegId == null) {
                finishConsult(resumeCaller = true)
                reportUiError(uiText("contactsTasks.consultUnavailable"))
            }
        }
        try {
            api.startConsult(company, sessionId, targetUserId)
        } catch (cause: Exception) {
            finishConsult(resumeCaller = true)
            throw cause
        }
    }

    suspend fun completeConsult() {
        val consultation = _state.value.consultation ?: return
        completingConsult = true
        try {
            api.completeConsult(requireCompany(), consultation.sessionId)
            finishConsult(resumeCaller = false)
        } catch (cause: Exception) {
            if (_state.value.liveCalls.none { it.id == consultation.senderLegId }) finishConsult(resumeCaller = true)
            throw cause
        } finally {
            completingConsult = false
        }
    }

    suspend fun cancelConsult() {
        val consultation = _state.value.consultation ?: return
        api.cancelConsult(requireCompany(), consultation.sessionId)
        finishConsult(resumeCaller = true)
    }

    private fun finishConsult(resumeCaller: Boolean) {
        val consultation = _state.value.consultation ?: return
        consultInviteWatchdog?.cancel()
        consultInviteWatchdog = null
        _state.update { it.copy(consultation = null) }
        if (resumeCaller) {
            val original = consultation.originalCallId
            if (original in pendingHoldToggle) resumeAfterConsult = original
            else requestHold(original, hold = false)
        }
    }

    /**
     * A `kind:'call'` wake (push or notification tap) — the calls-v3 §10.2
     * sequence:
     *  1. Any live local leg — presented or held — means the INVITE path owns
     *     presentation: the push is IGNORED (this rule holds at any push
     *     latency, so a slow Doze push can never flap a live banner).
     *  2. Otherwise register, read the always-200 `/state`, and only a
     *     still-`ringing` session gets ring-me — with `no_local_leg:true`,
     *     the §6 attestation (calling ring-me with no live leg IS the claim
     *     "nothing presents on this device").
     *  3. A `rang:false, recent_leg` ack with no INVITE inside ~4s licenses
     *     exactly one retry (it passes the debounce if the ring_me leg died).
     *
     * A 404 on either call (the push aged out / hidden number) is SILENT by
     * contract, as is ring-me's request-property 409; real failures propagate
     * so the caller (SoftphoneManager) can retry and tray-fall-back.
     *
     * [onConfirmed] runs once the server has agreed to ring this device.
     */
    suspend fun onIncomingCallPush(
        sessionId: String,
        callerHint: String? = null,
        transferId: String? = null,
        onConfirmed: () -> Unit = {},
    ) {
        val company = requireCompany()
        // Remember which session is (supposedly) ringing us — presentation
        // reconciliation correlates a later INVITE against this hint.
        pushHintSession = sessionId
        pushHintIsTransfer = transferId != null
        pushHintCaller = callerHint
        pushHintAtMs = now()
        // #195 F3 honest gate: only a GENUINELY ENGAGED leg (active/held/
        // connecting, or a non-silenced ring the user can see) means the
        // INVITE path owns presentation. A silenced/stale RINGING zombie or a
        // leftover held fork must never eat a wake push — that wedge is how
        // every later call went straight to voicemail until app restart.
        // The same goes for a call that ended without telling us, so ask first.
        if (_state.value.calls.none { it.sessionId == sessionId }) {
            withTimeoutOrNull(CALL_CHECK_BUDGET_MS) { endFinishedCalls() }
        }
        if (CallWakePolicy.anyEngaged(_state.value.calls)) {
            if (transferId != null) finishWake(sessionId)
            return
        }
        if (_state.value.calls.isNotEmpty() || heldInvites.isNotEmpty()) {
            CallFlowLog.log(
                "wake",
                "stale-only leg state (calls=${_state.value.calls.size} " +
                    "held=${heldInvites.size}) - wake proceeds anyway",
            )
        }
        ensureConnected()
        awaitReady()
        if (company != companyId || CallWakePolicy.anyEngaged(_state.value.calls)) {
            if (transferId != null) finishWake(sessionId)
            return
        }
        if (transferId == null) {
            val live = try {
                api.sessionState(company, sessionId)
            } catch (cause: ApiException) {
                if (cause.code != ApiErrorCode.NOT_FOUND) throw cause
                finishWake(sessionId)
                return
            }
            if (live.state != CallWakePolicy.STATE_RINGING) {
                if (CallWakePolicy.isRingingExit(live.state)) finishWake(sessionId)
                return
            }
        }
        val ack = requestRingMe(company, sessionId, transferId)
        if (ack?.reason == CallWakePolicy.REASON_NOT_YOUR_TURN) {
            finishWake(sessionId)
            return
        }
        if (ack != null && ack.rang != false) {
            // rang:true (or a pre-v3 server's bare `ok`) — an INVITE is
            // coming; refresh the hint clock so the correlation window tracks
            // the re-dial, not the original push.
            pushHintAtMs = now()
            onConfirmed()
            return
        }
        if (ack?.reason != CallWakePolicy.REASON_RECENT_LEG) {
            if (transferId != null && ack?.reason != "live_leg") finishWake(sessionId)
            return
        }
        // §10.2: one retry after ~4s, only if no INVITE landed meanwhile.
        // "Landed" means an ENGAGED leg (F3) — a fresh INVITE presents as a
        // non-silenced ring; a zombie must not swallow the one retry.
        delay(CallWakePolicy.RING_ME_RETRY_MS)
        if (company != companyId || CallWakePolicy.anyEngaged(_state.value.calls)) return
        val retry = requestRingMe(company, sessionId, transferId)
        if (retry != null && retry.rang != false) {
            pushHintAtMs = now()
            onConfirmed()
        } else if (retry?.reason == CallWakePolicy.REASON_NOT_YOUR_TURN ||
            (transferId != null && retry?.reason != "live_leg")
        ) {
            finishWake(sessionId)
        }
    }

    private fun finishWake(sessionId: String) {
        if (_state.value.calls.none { it.sessionId == sessionId }) {
            if (pushHintSession == sessionId) pushHintIsTransfer = false
            runCatching { onWakeSessionOver?.invoke(sessionId) }
        }
    }

    /** ring-me with the §6 attestation; 409/404 (request-property refusals,
     *  §8.3) are silent by contract — anything else propagates. */
    private suspend fun requestRingMe(company: String, sessionId: String, transferId: String?): RingAck? = try {
        api.ringMe(company, sessionId, noLocalLeg = true, transferId = transferId).also {
            runCatching { onRingMeSent?.invoke(sessionId) }
        }
    } catch (cause: ApiException) {
        if (cause.code == ApiErrorCode.CONFLICT || cause.code == ApiErrorCode.NOT_FOUND) {
            null
        } else {
            throw cause
        }
    }

    fun setAudioRoute(route: AudioRoute) {
        runCatching { sdk.setAudioRoute(route) }
    }

    private fun requireCompany(): String = companyId ?: throw ApiException(
        code = ApiErrorCode.NETWORK,
        message = diagnosticText("common.errCallingNotReady"),
        httpStatus = 0,
        messageKey = "common.errCallingNotReady",
    )
}
