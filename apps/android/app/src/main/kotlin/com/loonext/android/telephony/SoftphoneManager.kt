package com.loonext.android.telephony

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ProcessLifecycleOwner
import com.loonext.android.core.diag.CallFlowLog
import com.loonext.android.core.diag.Telemetry
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.UiLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.ApiClient
import com.loonext.android.push.CallEndHandler
import com.loonext.android.push.CallWakeHandler
import com.loonext.android.push.PushContent
import com.loonext.android.push.PushHooks
import com.loonext.android.push.PushPrefs
import com.loonext.android.push.postPushNotification
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Collections

/**
 * The Android softphone (#155/#171): [SoftphoneCore] (registration, multi-call
 * leg state, live-call ops — pure and unit-tested) BRIDGED to two engines it
 * does not own — **Android Telecom** ([TelecomCallRegistry]: presentation +
 * audio ownership) and **Telnyx WebRTC** ([TelnyxSdkClient]: media).
 *
 * This class stopped being a presenter (docs/CALLS-CLIENT-V2.md §8). The OS
 * owns the ringing session, the audio mode, the mic FGS, and the route; this
 * bridge only connects/disconnects the Telnyx leg from the OS callbacks and
 * mirrors leg-state changes back to the OS call. Deleted with the rewrite (§6):
 * the self-managed `ConnectionService`, the `Ringer`, the incoming `CallStyle`
 * ring, the in-app banner, and ALL hand-rolled `AudioManager` focus/mode code
 * (§4.3 — we write ZERO audio-mode/focus code; Telecom owns the FGS/mode and
 * Telnyx sets `MODE_IN_COMMUNICATION`+focus internally on `acceptCall`).
 *
 * Crash-safe at every telephony boundary (#168A): a supervised scope with a
 * `CoroutineExceptionHandler`, per-emission guards, and `runCatching` around
 * every platform touch, and the #168D call-in-flight marker.
 */
class SoftphoneManager private constructor(
    private val appContext: Context,
    api: ApiClient,
) {
    companion object {
        /**
         * #195 F4 — the honest answer-failure line. ONE string, shared by the
         * bridge (which reports it into the core's error channel) and
         * [com.loonext.android.features.calls.CallActivity] (which matches on
         * it to replace the endless "Connecting…" with the truth).
         */
        private const val ANSWER_FAILED_KEY = "telephony.connectFailed"

        @Volatile
        private var instance: SoftphoneManager? = null

        /** Lazy process-wide singleton (Context + the app's ApiClient). */
        fun get(context: Context, api: ApiClient): SoftphoneManager =
            instance ?: synchronized(this) {
                instance ?: SoftphoneManager(context.applicationContext, api)
                    .also { instance = it }
            }

        /** The instance if the app already built one (never create from a
         *  callback that must not block startup). */
        fun peek(): SoftphoneManager? = instance
    }

    private val callMarker = CallInFlightMarker(appContext.filesDir)

    /** Ring beacons ride the app's session and HTTP client, never its errors list. */
    private val beaconApi: ApiClient = api

    /**
     * FCM/Telecom can build the singleton before Compose exists, so start with
     * the device language. ReadyShell replaces it with the full user > device >
     * workspace resolution as soon as the signed-in UI is available.
     */
    @Volatile
    private var readerLocale: String =
        UiLocale.normalizeDevice(UiLocale.deviceTag()) ?: MessageLocale.DEFAULT

    private fun copy(key: String): String = AppStrings.translate(readerLocale, key)

    fun setReaderLocale(locale: String) {
        readerLocale = locale
    }

    fun answerFailedMessage(): String = copy(ANSWER_FAILED_KEY)

    /**
     * #168A: an uncaught failure in ANY child coroutine used to reach the
     * default handler — Android kills the process for uncaught coroutine
     * exceptions — taking a live call down with it. The handler reports the
     * failure to PostHog and lets the process live.
     */
    private val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Main.immediate +
            CoroutineExceptionHandler { _, error ->
                Telemetry.captureNonFatal("softphone", error)
            },
    )
    private val sdk = TelnyxSdkClient(appContext, scope)
    private val core = SoftphoneCore(HttpCallsApi(api), sdk, scope, translate = ::copy)
    private val notifier = CallNotifier(appContext)
    private val proximityLock = ProximityLock(appContext)

    /** The one softphone state stream every surface renders from. */
    val state: StateFlow<SoftphoneSnapshot> = core.state

    /** Discrete ring/place moments (the overlay uses state; kept for parity). */
    val events: SharedFlow<CoreEvent> = core.events

    /** #202 read-side: the OS audio-route truth (confirmed endpoint + which
     *  endpoint kinds exist) the in-call route toggles render from. A getter
     *  because [registry] is declared later in construction order. */
    val audioRouteFacts: StateFlow<AudioRouteFacts>
        get() = registry.audioRouteFacts

    /**
     * The single owner of every OS-visible call (§3). Its [TelecomCallRegistry.Bridge]
     * performs the Telnyx-media ops on this bridge's leg state.
     */
    private val registry = TelecomCallRegistry(
        context = appContext,
        scope = scope,
        bridge = TelecomBridge(),
        onFailure = Telemetry::captureNonFatal,
    )

    /** Call ids the USER (or an OS reject) tore down — so a leg→scope mirror
     *  reports a LOCAL vs REMOTE disconnect honestly (§7 table). */
    private val userHungUp: MutableSet<String> = Collections.synchronizedSet(mutableSetOf())

    // syncPlatform's per-collector state. DECLARED BEFORE `init {}` on purpose: the
    // state collector launched in init runs syncPlatform SYNCHRONOUSLY on the first
    // StateFlow emission (immediate dispatch during construction), so any field it
    // reads must already be initialized. A ref-typed field declared AFTER init reads
    // as null there (a primitive reads as its default) — that null crashed
    // `liveInbound.keys + liveLegSessions` on the first inbound call (device-caught).

    /** #168D marker ownership (see [syncPlatform]). */
    private var markedCallInFlight = false

    /** Registry keys we pushed a live-leg set to last pass — so a session whose
     *  LAST leg just vanished (empty this pass) still gets a final setLiveLegs(∅),
     *  which is what ends the OS call. Confined to the single `core.state` collector. */
    private var liveLegSessions: Set<String> = emptySet()

    init {
        // Reap ring/"Connecting…" rows a PREVIOUS process died holding. Nothing is
        // registered yet, so any that exist are ghosts their owner could not cancel.
        runCatching { CallNotifier.sweepStale(appContext) }
        watchNetwork()
        watchForeground()
        core.onInternalFailure = Telemetry::captureNonFatal
        core.onRingMeSent = { session -> beacon(RingBeaconStage.RING_ME_SENT, session) }
        core.onWakeSessionOver = { session -> registry.endUnboundRing(session) }
        // #168A: per-emission guards — one bad snapshot must not kill the
        // collector (all future syncs) or the process.
        scope.launch {
            core.events.collect { event ->
                try {
                    onCoreEvent(event)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    Telemetry.captureNonFatal("core-event", cause)
                }
            }
        }
        scope.launch {
            core.state.collect { snapshot ->
                try {
                    syncPlatform(snapshot)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    Telemetry.captureNonFatal("sync-platform", cause)
                }
            }
        }
        scope.launch {
            combine(core.state, registry.audioRouteFacts) { snapshot, route ->
                shouldHoldProximityLock(snapshot.activeCall?.phase, route.endpointType)
            }.distinctUntilChanged().collect { hold ->
                runCatching { proximityLock.setHeld(hold) }
                    .onFailure { Telemetry.captureNonFatal("call-proximity", it) }
            }
        }
        // Claim the calls-wake seam (calls-v3 §10.2) — this install is THE one
        // wake handler; nothing else overwrites it.
        PushHooks.callWakeHandler = CallWakeHandler { content -> onCallWakePush(content) }
        // §9.2 `call_end` revocation: disconnect the OS call for the session
        // (the server-resolved teardown, capability-gated on the `call_end`
        // cap this client already registers) and bring the in-app leg down.
        PushHooks.callEndHandler = CallEndHandler { content ->
            val session = content.callSessionId ?: return@CallEndHandler true
            if (core.keepTransferRing(session, content.callEndReason)) return@CallEndHandler false
            runCatching { CallNotifier.cancelIncomingForSession(appContext, session) }
            runCatching {
                registry.disconnect(session, unansweredOnly = content.callEndReason == CallWakePolicy.STATE_ANSWERED)
            }
            core.onCallEndPush(session)
            true
        }
    }

    // ------------------------------------------------------- the Telnyx bridge

    /**
     * The Telnyx-media side of the two engines (§8). Telecom owns presentation
     * + audio; these ops act on [SoftphoneCore]'s leg for a session. Every one
     * is best-effort and must never throw back into a Telecom callback.
     */
    private inner class TelecomBridge : TelecomCallRegistry.Bridge {
        override fun acceptLeg(session: String): Boolean =
            legFor(session)?.let {
                answer(it.id)
                beacon(RingBeaconStage.ANSWERED, it.sessionId ?: serverSessionFor(session))
                true
            } ?: false

        override fun endLeg(session: String) {
            legFor(session)?.let { hangup(it.id) }
        }

        override fun holdLeg(session: String, hold: Boolean) {
            val call = legFor(session) ?: return
            val isHeld = call.phase == CallPhase.HELD
            if (hold != isHeld) core.toggleHold(call.id)
        }

        /** Member-scoped server signal ONLY — the OS callback that triggered
         *  this already owns the leg teardown (§3.3). */
        override fun declineMine() {
            // Member-scoped: it declines every ring on this device, so each one
            // still ringing with a known session gets its own beacon.
            core.state.value.calls
                .filter { it.direction == CallDirection.INBOUND && it.phase == CallPhase.RINGING }
                .forEach { beacon(RingBeaconStage.DECLINED, it.sessionId) }
            core.declineMineSignal()
        }

        override fun releaseHeldSession(session: String) = core.releaseHeldForSession(session)

        /** #195 F4/F5: an ANSWERED call was reaped before media materialized —
         *  tell the user the truth and reset the socket that failed them (the
         *  core skips the reset when any leg is genuinely engaged). */
        override fun onAnswerFailedTeardown(session: String) {
            CallFlowLog.log(
                "answer",
                "answered call never connected sess=${CallFlowLog.tail(session)} - surfacing failure",
            )
            core.reportUiError(answerFailedMessage())
            core.forceRecoverAfterAnswerFailure()
        }

        /** Per-session decline (IMPORTANT-4) — drop this device from ONLY the
         *  rejected session, so a reject with another ring live doesn't decline
         *  both. The OS callback already owns the leg teardown. */
        override fun declineSession(session: String) {
            beacon(RingBeaconStage.DECLINED, serverSessionFor(session))
            core.declineSessionSignal(session)
        }

        /** Follower route mirror (§4.2/§4.3) — Telnyx follows Telecom's endpoint. */
        override fun mirrorRouteToTelnyx(route: AudioRoute) = core.setAudioRoute(route)

        override fun onCallRegistered(session: String, callerName: String, callerNumber: String) {
            notifier.showConnecting(session, callerName)
        }

        override fun onCallUnregistered(session: String) {
            notifier.cancelConnecting(session)
        }

        override fun showIncomingCall(session: String, callerName: String, callerNumber: String) {
            if (notifier.showIncoming(session, callerName, callerNumber)) {
                beacon(RingBeaconStage.RINGING_SHOWN, serverSessionFor(session))
            }
        }

        override fun updateIncomingCall(session: String, callerName: String, callerNumber: String) {
            notifier.updateIncoming(session, callerName, callerNumber)
        }

        override fun onIncomingCallAdded(session: String) {
            beacon(RingBeaconStage.OS_REPORTED, serverSessionFor(session))
        }

        override fun cancelIncomingCall(session: String) {
            notifier.cancelIncoming(session)
        }

        private fun legFor(session: String): CallSnapshot? {
            // Match on the customer session (the steady-state key) OR the leg's
            // own id — a header-absent OS call is keyed on the leg id, since its
            // session only resolves post-answer (IMPORTANT-2).
            val calls = core.state.value.calls.filter {
                it.direction == CallDirection.INBOUND && it.phase != CallPhase.ENDED &&
                    (it.sessionId == session || it.id == session)
            }
            return calls.firstOrNull { it.phase == CallPhase.RINGING } ?: calls.firstOrNull()
        }
    }

    // ------------------------------------------------------ wake path (§5/§10.2)

    /**
     * A `kind:'call'` push. §5 wake path: register the OS incoming call NOW
     * (locked included) so the system shows its incoming UI pre-INVITE, THEN
     * ring-me so the Telnyx leg binds to the already-registered call by header.
     * One retry on a real failure; a ring is never dropped silently.
     */
    private fun onCallWakePush(content: PushContent) {
        // #195 F8: stamp the wake moment FIRST — the app-graph cache warmer
        // consults it so a call-wake process start never races ten screen
        // prefetches against the token mint / ring-me.
        PushHooks.lastCallWakeAtMs = System.currentTimeMillis()
        val session = content.callSessionId
        // Until the other workspace's line is ours, Answer could not connect its call.
        if (session == null || core.switchWaiting) {
            postPushNotification(appContext, content)
            return
        }
        val callerHint = content.callerNumber ?: CallWakePolicy.callerHintFromPushBody(content.body)
        // §5: OS shows the incoming UI from the push, pre-INVITE (idempotent
        // with the INVITE trigger — one Telecom call per session).
        runCatching { registerIncomingWake(session, content.callerName.orEmpty(), callerHint.orEmpty(), content.transferId) }
        scope.launch {
            try {
                core.onIncomingCallPush(session, callerHint, content.transferId)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                delay(1_500)
                if (core.companyId == null) return@launch
                try {
                    core.onIncomingCallPush(session, callerHint, content.transferId)
                } catch (cause: CancellationException) {
                    throw cause
                } catch (_: Exception) {
                    postPushNotification(appContext, content)
                }
            }
        }
    }

    // -------------------------------------------------------------- lifecycle

    /** #168D: the interrupted-call line is claimed at most once per process. */
    @Volatile
    private var postCrashChecked = false

    /**
     * Register (or keep) the softphone for a company. Idempotent and silent on
     * failure. Also registers the self-managed PhoneAccount with Telecom (via
     * [TelecomCallRegistry.registerOnce]) — no manual `registerPhoneAccount`.
     */
    fun start(companyId: String, callerIdName: String = "") {
        runCatching { registry.registerOnce() }
        surfaceInterruptedCallOnce()
        core.start(companyId, callerIdName)
    }

    /**
     * #168 part D: if the LAST crash happened while the 'call in flight' marker
     * was up, the process died mid-call — say so, once, calmly.
     */
    private fun surfaceInterruptedCallOnce() {
        if (postCrashChecked) return
        postCrashChecked = true
        runCatching {
            val markerSetAt = callMarker.setAtMs() ?: return
            val interrupted = PostCrashHonesty.callInterruptedByCrash(
                markerSetAtMs = markerSetAt,
                lastCrashAtMs = PostCrashHonesty.lastCrashAtMs(appContext),
            )
            callMarker.clear()
            if (interrupted) {
                core.reportUiError(copy("telephony.interruptedByCrash"))
            }
        }
    }

    /** The session ended: hang up, stop ringing, and leave the phone line until [start]. */
    fun stop() {
        scope.launch {
            runCatching { core.stop() }.onFailure { Telemetry.captureNonFatal("softphone-stop", it) }
            runCatching { registry.disconnectAll() }
            runCatching { CallForegroundService.stop(appContext) }
        }
    }

    fun retryNow() = core.retryNow()

    fun clearError() = core.clearError()

    /**
     * The wake for a tapped notification or link (calls-v3 §10.2). It asks the
     * server to ring this device and shows nothing until the server does.
     * conflict/not_found are swallowed by contract.
     */
    suspend fun onIncomingCallPush(sessionId: String, callerHint: String? = null, transferId: String? = null) {
        core.onIncomingCallPush(sessionId, callerHint, transferId) {
            if (transferId != null) {
                runCatching {
                    registerIncomingWake(sessionId, "", callerHint.orEmpty(), transferId)
                }
            }
        }
    }

    private fun registerIncomingWake(sessionId: String, callerName: String, callerNumber: String, transferId: String?) {
        registry.ensureIncomingCall(sessionId, callerName, callerNumber, transferId)
        if (transferId == null) return
        core.state.value.liveCalls.firstOrNull { it.sessionId == sessionId && it.transferTarget }?.let {
            registry.onLegBound(sessionId, it.id)
        }
    }

    /**
     * Realtime `call.updated` reconciliation (calls-v3 §9.1/§10.1): a
     * ringing-exit state tears down this device's OS call for the session
     * (the server also sends the BYE / `call_end`).
     */
    fun onCallSessionUpdate(sessionId: String, state: String?) {
        if (core.keepTransferRing(sessionId, state)) return
        if (CallWakePolicy.isRingingExit(state)) {
            runCatching { registry.disconnect(sessionId, unansweredOnly = state == CallWakePolicy.STATE_ANSWERED) }
        }
        core.onCallSessionUpdate(sessionId, state)
    }

    fun hasMicPermission(): Boolean =
        appContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

    /** The company the softphone last registered. */
    fun currentCompanyId(): String? = core.companyId

    // -------------------------------------------------------------------- ops

    suspend fun placeCall(
        displayName: String,
        conversationId: String? = null,
        contactId: String? = null,
        to: String? = null,
        phoneNumberId: String? = null,
        contactPhoneE164: String? = null,
    ) = core.placeCall(
        displayName = displayName,
        conversationId = conversationId,
        contactId = contactId,
        to = to,
        phoneNumberId = phoneNumberId,
        contactPhoneE164 = contactPhoneE164,
    )

    /** Answer the incoming call for [session] from the app's own ring surface
     *  (the `CallStyle` notification / [CallActivity]) — self-managed
     *  Telecom has no OS answer surface, so this is how the user answers. Drives
     *  the Telecom registry's answer (OS answer + accept the Telnyx leg). */
    fun answerIncoming(session: String) {
        CallFlowLog.log("answer", "answerIncoming requested sess=${CallFlowLog.tail(session)}")
        runCatching {
            markedCallInFlight = true
            callMarker.set()
        }
        val handled = runCatching { registry.answerFromNotification(session) }.getOrDefault(false)
        // No registry entry (cold process, or the OS call already cleaned up):
        // never let Answer be a no-op — accept the core's ringing leg for this
        // session directly, matching how the bridge resolves a leg.
        val leg = if (handled) {
            null
        } else {
            core.state.value.calls.firstOrNull {
                it.direction == CallDirection.INBOUND && it.phase == CallPhase.RINGING &&
                    (it.sessionId == session || it.id == session)
            }
        }
        if (!handled && leg == null) {
            // Nothing to answer — a STALE ring (its process died, the notification
            // outlived it). Starting the foreground service here would hold the
            // process, the mic and an "Ongoing call" row forever with no call and
            // nothing left to stop it. Reap the ghost instead.
            runCatching { markedCallInFlight = false; callMarker.clear() }
            runCatching { CallNotifier.cancelIncomingForSession(appContext, session) }
            // #195 F6: only release the process/mic hold when NOTHING is live —
            // mirror the syncPlatform guard. A ghost answer for one session must
            // never stop the FGS out from under a REAL registered ring or live
            // call (that kills the mic mid-ring/mid-call).
            val coreIdle = core.state.value.calls.none { it.phase != CallPhase.ENDED }
            if (!registry.hasActiveCalls() && coreIdle) {
                runCatching { CallForegroundService.stop(appContext) }
            } else {
                CallFlowLog.log(
                    "answer",
                    "ghost reap kept the call FGS - another call is live sess=${CallFlowLog.tail(session)}",
                )
            }
            return
        }
        // Re-assert the call foreground service now that we're really answering. If
        // it started at RING time before RECORD_AUDIO was granted it is running
        // phoneCall-only, which does not carry the background mic-capture right;
        // restarting re-evaluates the type and upgrades it to include microphone
        // (idempotent — same notification id, no user-visible change).
        runCatching {
            CallForegroundService.start(appContext, copy("telephony.ongoingCall"), ongoing = true)
        }
        leg?.let {
            runCatching { core.answer(it.id) }
            // This path bypasses the bridge's accept, which would otherwise send it.
            beacon(RingBeaconStage.ANSWERED, it.sessionId)
        }
    }

    /**
     * Answer a RINGING leg from an IN-APP surface. An inbound ring must go through
     * the registry (OS answer transition + accept + cancel the ring notification):
     * calling [answer] straight into the core left the `CallStyle` ring posted for
     * the whole call, and its Decline could later hang up the live call.
     */
    fun answerRinging(call: CallSnapshot) {
        if (call.direction == CallDirection.INBOUND) {
            answerIncoming(call.sessionId ?: call.id)
        } else {
            answer(call.id)
        }
    }

    /** Decline the incoming call for [session] from the app's own ring. A Decline
     *  must NEVER be a local-only no-op: if the registry has no entry (a cold /
     *  killed process where the SDK never bound this ring), route a member-scoped
     *  fire-and-forget server decline so the caller stops ringing. */
    fun declineIncoming(session: String) {
        CallFlowLog.log("answer", "declineIncoming sess=${CallFlowLog.tail(session)}")
        beacon(RingBeaconStage.DECLINED, serverSessionFor(session))
        val handled = runCatching { registry.declineFromNotification(session) }.getOrDefault(false)
        if (!handled) runCatching { core.declineCurrent(sessionHint = session) }
    }

    /** Answer a ringing call (any active call is held first). */
    fun answer(id: String) {
        // #168D: stamp the in-flight marker at the ANSWER moment — the crash
        // this issue chases happened between accept and ACTIVE.
        runCatching {
            markedCallInFlight = true
            callMarker.set()
        }
        // Every accept path must re-assert the FGS: one started at ring time (before
        // RECORD_AUDIO existed) is phoneCall-only and carries no background mic right.
        runCatching {
            CallForegroundService.start(appContext, copy("telephony.ongoingCall"), ongoing = true)
        }
        core.answer(id)
    }

    /** Decline a ringing call / hang up a live one. */
    fun hangup(id: String) {
        userHungUp.add(id)
        core.state.value.calls
            .firstOrNull {
                it.id == id && it.direction == CallDirection.INBOUND && it.phase == CallPhase.RINGING
            }
            ?.let { beacon(RingBeaconStage.DECLINED, it.sessionId) }
        core.hangup(id)
    }

    /** Hang up from the ongoing-call notice: the call it shows, or one still connecting. */
    fun hangUpFromNotice() {
        val call = noticeCall(core.state.value)
        if (call != null) hangup(call.id) else registry.endAnswered()
    }

    private fun noticeCall(snapshot: SoftphoneSnapshot): CallSnapshot? =
        snapshot.activeCall ?: snapshot.liveCalls.firstOrNull { it.phase != CallPhase.RINGING }

    // ------------------------------------------------------------ ring beacons

    /**
     * The server session behind a registry key. The key IS the session when the
     * INVITE carried `X-Loonext-Session`; otherwise it is the leg's own id, which
     * the server cannot join a beacon to, so the leg's resolved session is used
     * (null until an answer resolves it).
     */
    private fun serverSessionFor(key: String): String? {
        val leg = core.state.value.calls.firstOrNull { it.id == key }
        return if (leg != null) leg.sessionId else key
    }

    /** Called from Telecom callbacks, so it must never throw back into one. */
    private fun beacon(stage: RingBeaconStage, session: String?) {
        runCatching {
            RingBeacons.emit(
                context = appContext,
                api = beaconApi,
                companyId = core.companyId ?: PushPrefs.companyId(appContext),
                sessionId = session,
                stage = stage,
            )
        }
    }

    /** Universal user Decline (#171 R1) — member-scoped decline-mine + optional
     *  per-session + local teardown, routed through the core. */
    fun declineCurrent(callId: String? = null, sessionHint: String? = null) {
        callId?.let { userHungUp.add(it) }
        core.declineCurrent(callId, sessionHint)
    }

    fun toggleHold(id: String) = core.toggleHold(id)

    fun setMuted(id: String, muted: Boolean) = core.setMuted(id, muted)

    fun dtmf(id: String, digit: String) = core.dtmf(id, digit)

    fun dismiss(id: String) = core.dismiss(id)

    /** §4.2: the user's route choice flows through Telecom (authoritative
     *  router); Telnyx follows. We never lead the route from the SDK. */
    fun setAudioRoute(route: AudioRoute) = registry.requestRoute(route)

    suspend fun liveFacts(sessionId: String): LiveCallFacts = core.liveFacts(sessionId)

    /** #211: the always-200 `/state` read the in-call surface uses to confirm an
     *  OUTBOUND session is serverAddressable (answered) before lighting Transfer. */
    suspend fun sessionState(sessionId: String): LiveSessionState =
        core.sessionState(sessionId)

    suspend fun transferTargets(sessionId: String): TransferTargets =
        core.transferTargets(sessionId)

    suspend fun blindTransfer(sessionId: String, targetUserId: String): TransferAck =
        core.blindTransfer(sessionId, targetUserId)

    suspend fun startConsult(sessionId: String, targetUserId: String, targetName: String) =
        core.startConsult(sessionId, targetUserId, targetName)

    suspend fun completeConsult() = core.completeConsult()

    suspend fun cancelConsult() = core.cancelConsult()

    // ----------------------------------------------------------- core events

    private fun onCoreEvent(event: CoreEvent) {
        when (event) {
            is CoreEvent.IncomingRinging -> onIncomingRinging(event)
            is CoreEvent.OutgoingPlaced -> {
                // §7: outbound registers with Telecom too (same audio ownership).
                registry.ensureOutgoingCall(
                    event.call.id, event.call.peerName, event.call.peerNumber,
                )
            }
        }
    }

    /**
     * An inbound INVITE bound. §3.2: when the `X-Loonext-Session` header set the
     * session, the OS call keys on it (idempotent with the FCM push) and the leg
     * binds by MATCHING the header — never the caller. Header absent → by-leg
     * fallback within [TelecomCallReducer.LEG_RESOLVE_DEADLINE_MS] → honest
     * teardown (never a mystery call, never a caller guess).
     */
    private fun onIncomingRinging(event: CoreEvent.IncomingRinging) {
        val call = event.call
        val session = call.sessionId
        if (session != null) {
            registry.ensureIncomingCall(session, call.peerName, call.peerNumber)
            registry.onLegBound(session, call.id)
            return
        }
        // §3.2 header ABSENT. The header is the shipped steady state (the server
        // stamps X-Loonext-Session on every ring dial, and transfer/consult
        // dials are gaining it too), so this is a legacy/edge path, but a
        // legitimate inbound call must NEVER be dropped (IMPORTANT-2). The
        // by-leg resolve is BEST-EFFORT, keyed on the leg's call_control_id
        // (#208 C1: that is what GET /by-leg matches server-side; the old
        // Telnyx-session-uuid key could only ever 404). The SDK often exposes
        // no ccid pre-answer; the core then skips the doomed resolve outright
        // (null fast, no HTTP) and the customer session lands AFTER answer via
        // the core's resolveSession. Present regardless; never hang up a real
        // call here.
        val legId = event.legId
        scope.launch {
            val resolved = withTimeoutOrNull(TelecomCallReducer.LEG_RESOLVE_DEADLINE_MS) {
                core.resolveSessionByLeg(legId)
            }
            if (resolved != null) {
                registry.ensureIncomingCall(resolved, call.peerName, call.peerNumber)
                registry.onLegBound(resolved, call.id)
            } else {
                // Present the OS call keyed on the leg's own id — never a hangup.
                // The customer session (for server-side ops) is filled in by the
                // core's post-answer resolveSession; the leg's own BYE and the
                // §5 ring-window backstop cover teardown.
                Telemetry.captureNonFatal(
                    "incoming-header-absent",
                    IllegalStateException(
                        "inbound leg presented without a correlated session (header absent, by-leg unresolved) — best-effort",
                    ),
                )
                registry.ensureIncomingCall(call.id, call.peerName, call.peerNumber)
                registry.onLegBound(call.id, call.id)
            }
        }
    }

    // ----------------------------------------------------- state -> platform

    /**
     * Drive the OS-facing surfaces from the one leg-state snapshot. Telecom now
     * owns presentation; this method shrank to (1) the App→OS leg→scope mirror
     * (§7/§8), (2) the ongoing-call notification mirror, and (3) the #168D
     * call-in-flight marker. Everything the old `syncPlatform` did — telecom
     * report, ringer, notification ring, audio focus — is now the OS's job.
     */
    private fun syncPlatform(snapshot: SoftphoneSnapshot) {
        val byId = snapshot.calls.associateBy { it.id }

        // App→OS. Two things per pass, both level-triggered off this one snapshot:
        //  1. Tell the registry the AUTHORITATIVE live-leg set of every inbound
        //     session — presented legs ∪ silently-held legs. A RINGING leg's death
        //     is invisible in `calls` (CallStateMachine drops it) and held legs are
        //     never in `calls`, so this recomputed-every-pass set is how the
        //     registry learns a session's last leg is gone (end the OS call) or its
        //     owner died with a sibling still live (re-home) — see setLiveLegs.
        //  2. Drive each present leg's own state (the §7/§8 leg→scope mirror).
        val liveInbound = LinkedHashMap<String, MutableSet<String>>()
        for (call in snapshot.calls) {
            if (call.direction != CallDirection.INBOUND || call.phase == CallPhase.ENDED) continue
            liveInbound.getOrPut(call.sessionId ?: call.id) { LinkedHashSet() }.add(call.id)
        }
        for ((session, held) in snapshot.heldLegsBySession) {
            liveInbound.getOrPut(session) { LinkedHashSet() }.addAll(held)
        }
        runCatching {
            // Every session with legs now, plus every one that had legs last pass
            // (so a now-empty session gets its final setLiveLegs(∅) → teardown).
            for (session in liveInbound.keys + liveLegSessions) {
                registry.setLiveLegs(session, liveInbound[session] ?: emptySet())
            }
            for (call in snapshot.calls) {
                val legState = legStateFor(call)
                when (call.direction) {
                    CallDirection.INBOUND ->
                        registry.driveInbound(call.sessionId ?: call.id, call.id, legState)

                    CallDirection.OUTBOUND -> registry.driveOutbound(call.id, legState)
                }
            }
        }.onFailure { Telemetry.captureNonFatal("sync-scope", it) }
        liveLegSessions = liveInbound.keys.toSet()

        // The ongoing-call surface is the FOREGROUND SERVICE's notification — there
        // is exactly one, and it lives and dies with the service. We only update its
        // content here; we never post a second row (an app-posted notification
        // sharing the service's id could not be cancelled while the service ran,
        // which is what left an "ongoing call" stuck after hanging up).
        runCatching {
            val featured = noticeCall(snapshot)
            if (featured != null) {
                CallForegroundService.start(
                    appContext,
                    title = CallNotifier.ringTitle(featured.peerName, featured.peerNumber),
                    text = if (featured.phase == CallPhase.HELD) {
                        copy("telephony.callOnHold")
                    } else {
                        copy("telephony.callInProgress")
                    },
                    sinceMs = featured.activeSinceMs,
                    ongoing = true,
                )
                // The "Connecting…" row hands off to the ongoing one. Cancel by the
                // LEG ID, which is what it was posted under — an outbound call has no
                // sessionId until it goes ACTIVE (and it never equals the leg id), so
                // cancelling by session left a second call row up for the whole call.
                notifier.cancelConnecting(featured.id)
                featured.sessionId?.let { notifier.cancelConnecting(it) }
            } else if (
                snapshot.calls.none { it.phase != CallPhase.ENDED } &&
                !registry.hasActiveCalls()
            ) {
                // No call of any kind is live — release the service (and with it the
                // notification) here too, not only from the registry's cleanup, so a
                // hang-up can never strand an "ongoing call" row.
                //
                // The registry check is LOAD-BEARING: a push-woken ring registers the
                // call before its Telnyx leg binds, so `snapshot.calls` is briefly
                // EMPTY while the phone is ringing — and an empty list satisfies
                // `none {}`. Without this we would stop the service mid-ring and lose
                // the microphone for the answer.
                CallForegroundService.stop(appContext)
            }
        }.onFailure { Telemetry.captureNonFatal("sync-notification", it) }

        // #168D: the 'call in flight' marker — up while any answered/placed leg
        // lives, down when the line clears (only this process's own stamp).
        runCatching {
            val anyInFlight = snapshot.calls.any {
                it.phase == CallPhase.CONNECTING ||
                    it.phase == CallPhase.ACTIVE ||
                    it.phase == CallPhase.HELD
            }
            val lineIdle = snapshot.calls.none { it.phase != CallPhase.ENDED }
            if (anyInFlight && !markedCallInFlight) {
                markedCallInFlight = true
                callMarker.set()
            } else if (lineIdle && markedCallInFlight) {
                markedCallInFlight = false
                callMarker.clear()
            }
        }

        // Reap teardown-tracking for calls that are gone.
        userHungUp.retainAll { byId.containsKey(it) }
    }

    /** Map a leg's [CallPhase] to the richer [TelecomCallReducer.LegState] the
     *  §7 mirror table consumes (LOCAL vs REMOTE hangup from who tore down). */
    private fun legStateFor(call: CallSnapshot): TelecomCallReducer.LegState = when (call.phase) {
        CallPhase.CONNECTING -> TelecomCallReducer.LegState.DIALING
        CallPhase.RINGING -> TelecomCallReducer.LegState.RINGING
        CallPhase.ACTIVE -> TelecomCallReducer.LegState.ACTIVE
        CallPhase.HELD -> TelecomCallReducer.LegState.HELD
        CallPhase.ENDED ->
            if (call.id in userHungUp) TelecomCallReducer.LegState.DONE_LOCAL
            else TelecomCallReducer.LegState.DONE_REMOTE
    }

    // -------------------------------------------------- watchdog triggers

    private fun watchNetwork() {
        val connectivity =
            appContext.getSystemService(android.net.ConnectivityManager::class.java) ?: return
        runCatching {
            connectivity.registerDefaultNetworkCallback(
                object : android.net.ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: android.net.Network) {
                        core.checkLiveCalls()
                        core.scheduleRecover()
                    }
                },
            )
        }
    }

    private fun watchForeground() {
        scope.launch {
            ProcessLifecycleOwner.get().lifecycle.addObserver(
                LifecycleEventObserver { _, event ->
                    if (event == Lifecycle.Event.ON_START) {
                        core.checkLiveCalls()
                        core.scheduleRecover()
                    }
                },
            )
        }
    }
}
