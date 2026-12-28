package com.loonext.android.telephony

import android.content.Context
import com.loonext.android.BuildConfig
import com.telnyx.webrtc.sdk.TelnyxClient
import com.telnyx.webrtc.sdk.TokenConfig
import com.telnyx.webrtc.sdk.model.AudioDevice
import com.telnyx.webrtc.sdk.model.CallState
import com.telnyx.webrtc.sdk.model.LogLevel
import com.telnyx.webrtc.sdk.model.SocketMethod
import com.telnyx.webrtc.sdk.model.SocketStatus
import com.telnyx.webrtc.sdk.model.TxServerConfiguration
import com.telnyx.webrtc.sdk.verto.receive.InviteResponse
import com.telnyx.webrtc.sdk.verto.receive.ReceivedMessageBody
import com.telnyx.webrtc.sdk.verto.receive.SocketResponse
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

// The rig's builds log the SDK's registration to logcat. DEBUG never prints the
// login token; VERTO would.
private val sdkLogLevel =
    if (BuildConfig.BUILD_TYPE.startsWith("nonprod")) LogLevel.DEBUG else LogLevel.ERROR

/**
 * The real [SdkClient] over the Telnyx Android WebRTC SDK (v3.5). One
 * TelnyxClient per registration; [connect] tears the old one down and builds
 * fresh — mint-on-connect is the whole recovery story (a dead token can't be
 * fixed by the SDK's own reconnect, a rebuild with a fresh mint can).
 */
class TelnyxSdkClient(
    context: Context,
    private val scope: CoroutineScope,
) : SdkClient {
    private val appContext = context.applicationContext

    private val _events = MutableSharedFlow<SdkEvent>(extraBufferCapacity = 32)
    override val events: SharedFlow<SdkEvent> = _events

    private var client: TelnyxClient? = null
    private var socketJob: Job? = null

    override fun connect(token: String, callerIdName: String) {
        disconnect()
        val next = TelnyxClient(appContext)
        client = next
        socketJob = scope.launch {
            next.socketResponseFlow.collect { response ->
                // #168A: one malformed/unexpected message must not kill this
                // collector (every future event) — or, uncaught, the process.
                runCatching { onSocketResponse(next, response) }
            }
        }
        next.connect(
            TxServerConfiguration(),
            TokenConfig(
                sipToken = token,
                sipCallerIDName = callerIdName.ifBlank { "Loonext" },
                sipCallerIDNumber = "",
                fcmToken = null,
                ringtone = null,
                ringBackTone = null,
                logLevel = sdkLogLevel,
                autoReconnect = true,
            ),
            null,
            true,
        )
    }

    override fun disconnect() {
        socketJob?.cancel()
        socketJob = null
        val previous = client
        client = null
        runCatching { previous?.disconnect() }
    }

    override fun newCall(
        callerIdName: String,
        callerIdNumber: String,
        destinationNumber: String,
        clientState: String,
    ): SdkCallHandle {
        val active = client ?: throw IllegalStateException("softphone is not connected")
        // The Android SDK base64-encodes its clientState argument internally;
        // hand it the DECODED tag so the wire carries the server's client_state
        // byte-for-byte (see ClientState).
        val call = active.newInvite(
            callerIdName,
            callerIdNumber,
            destinationNumber,
            ClientState.forAndroidSdk(clientState),
        )
        return TelnyxCallHandle(active, call)
    }

    override fun setAudioRoute(route: AudioRoute) {
        client?.setAudioOutputDevice(
            when (route) {
                AudioRoute.EARPIECE -> AudioDevice.PHONE_EARPIECE
                AudioRoute.SPEAKER -> AudioDevice.LOUDSPEAKER
                AudioRoute.BLUETOOTH -> AudioDevice.BLUETOOTH
            },
        )
    }

    private fun onSocketResponse(
        source: TelnyxClient,
        response: SocketResponse<ReceivedMessageBody>,
    ) {
        // A stale client's straggler events must not flip the fresh one's state.
        if (source !== client) return
        when (response.status) {
            SocketStatus.ESTABLISHED, SocketStatus.LOADING -> Unit
            SocketStatus.DISCONNECT -> _events.tryEmit(SdkEvent.Disconnected)
            SocketStatus.ERROR -> _events.tryEmit(SdkEvent.Error(response.errorMessage))
            SocketStatus.MESSAGERECEIVED -> onMessage(source, response.data)
        }
    }

    private fun onMessage(source: TelnyxClient, body: ReceivedMessageBody?) {
        when (body?.method) {
            SocketMethod.CLIENT_READY.methodName -> _events.tryEmit(SdkEvent.Ready)
            SocketMethod.INVITE.methodName -> {
                val invite = body.result as? InviteResponse ?: return
                val call = source.getActiveCalls()[invite.callId] ?: return
                // §3.2 DETERMINISTIC correlation: the server stamps
                // `X-Loonext-Session` on every member ring dial, and the SDK
                // surfaces it here as first-class custom headers ({name,value},
                // verified against telnyx-webrtc-android v3.5.0). Hand the raw
                // list up; [TelecomCallReducer.correlateInvite] reads the header
                // — NEVER a caller/time guess. legId is the by-leg fallback key
                // for any header-absent leg (an older server, or a dial path
                // that has not gained the header yet).
                val headers = runCatching {
                    invite.customHeaders?.mapNotNull { header ->
                        val name = header.name ?: return@mapNotNull null
                        name to (header.value ?: "")
                    }.orEmpty()
                }.getOrDefault(emptyList())
                // #208 C1: the by-leg key MUST be the leg's call_control_id.
                // GET /v1/calls/live/by-leg/:legId matches
                // call_member_legs.call_control_id server-side, and a Telnyx
                // SESSION uuid is never a ccid, so keying this on
                // getTelnyxSessionId made the fallback a guaranteed 404 (dead
                // code). Null is a real outcome (the SDK often exposes no ccid
                // pre-answer); the core then SKIPS the doomed resolve outright
                // instead of issuing it (see SoftphoneCore.resolveSessionByLeg).
                val legId = runCatching { call.getTelnyxCallControlId() }.getOrNull()
                _events.tryEmit(
                    SdkEvent.Incoming(
                        call = TelnyxCallHandle(source, call),
                        callerName = invite.callerIdName,
                        callerNumber = invite.callerIdNumber,
                        customHeaders = headers,
                        legId = legId,
                    ),
                )
            }
        }
    }
}

/**
 * One SDK call behind the testable handle interface.
 *
 * After a reconnect, such as Wi-Fi to mobile data, the SDK carries on with a NEW Call
 * under the same id, and mute, hold or a digit sent to the old one reach nothing. So
 * every use looks up the call the client has now. The state flow is shared by both.
 */
private class TelnyxCallHandle(
    private val client: TelnyxClient,
    private val first: com.telnyx.webrtc.sdk.Call,
) : SdkCallHandle {
    private val callId = first.callId
    override val id: String = callId.toString()

    private val call: com.telnyx.webrtc.sdk.Call
        get() = client.getActiveCalls()[callId] ?: first

    override val callControlId: String?
        get() = call.getTelnyxCallControlId()

    override val telnyxSessionId: String?
        get() = call.getTelnyxSessionId()?.toString()

    override val phases: Flow<CallPhase?> = first.callStateFlow.map { state ->
        when (state) {
            is CallState.NEW, is CallState.CONNECTING, is CallState.RINGING ->
                CallPhase.CONNECTING

            is CallState.ACTIVE -> CallPhase.ACTIVE
            is CallState.HELD -> CallPhase.HELD
            is CallState.DONE, is CallState.ERROR -> CallPhase.ENDED

            // Mid-call recovery states — the call keeps its current phase; a
            // failed recovery lands in DONE/ERROR on its own.
            else -> null
        }
    }

    override fun accept(destinationNumber: String) {
        client.acceptCall(callId, destinationNumber)
    }

    override fun end() {
        client.endCall(callId)
    }

    override fun toggleHold() {
        call.onHoldUnholdPressed(callId)
    }

    override fun setMuted(muted: Boolean) {
        call.setMuteState(muted)
    }

    override fun dtmf(digit: String) {
        call.dtmf(callId, digit)
    }
}
