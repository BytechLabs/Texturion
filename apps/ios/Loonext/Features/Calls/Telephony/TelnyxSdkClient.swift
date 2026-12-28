import Foundation
import AVFAudio
@preconcurrency import TelnyxRTC

/// The real `SoftphoneSdk` over the Telnyx iOS WebRTC SDK (TelnyxRTC 4.x).
/// One TxClient per registration; `connect` tears the old one down and builds
/// fresh — mint-on-connect is the whole recovery story (a dead token can't be
/// fixed by the SDK's own reconnect, a rebuild with a fresh mint can).
///
/// `@preconcurrency import`: the SDK predates strict concurrency; its
/// delegate calls back on its own threads, so every callback hops onto the
/// main actor before touching state.
@MainActor
final class TelnyxSdkClient: SoftphoneSdk {
    var onEvent: ((SdkEvent) -> Void)?

    private var client: TxClient?
    /// Hears the client above and no other, so nothing a replaced connection
    /// still says can touch the calls of the one that took its place.
    private var ear: TelnyxEar?
    private var handles: [UUID: TelnyxCallHandle] = [:]

    /// The audio session CallKit has turned on, kept so that a client built
    /// after that moment gets it too and the call isn't silent.
    private var activeAudio: AVAudioSession?

    func connect(
        token: String,
        callerIdName: String,
        pushDeviceToken: String?,
        pushedCall: [String: Any]?
    ) throws {
        disconnect()
        let next = TxClient()
        let nextEar = TelnyxEar(owner: self)
        next.delegate = nextEar
        client = next
        ear = nextEar
        if let activeAudio { next.enableAudioSession(audioSession: activeAudio) }
        let config = TxConfig(
            token: token,
            // Registering the PushKit VoIP token at login is what lets the
            // Telnyx iOS push credential ring this device while the socket
            // is down. Nil until PushKit hands us one (simulator, or the
            // entitlement missing) — calls then ring only while connected.
            pushDeviceToken: pushDeviceToken,
            reconnectClient: true
        )
        if let pushedCall {
            // Connects too, and names the call whose INVITE it has to bring.
            try next.processVoIPNotification(
                txConfig: config,
                serverConfiguration: TxServerConfiguration(),
                pushMetaData: pushedCall
            )
        } else {
            try next.connect(txConfig: config)
        }
    }

    func disconnect() {
        guard let previous = client else { return }
        client = nil
        ear = nil
        previous.delegate = nil
        previous.disconnect()
        handles.removeAll()
    }

    /// Signed out: the carrier stops waking this phone for the workspace's
    /// calls. Asked over the open connection, so before `disconnect`. A phone
    /// that is offline still gets those pushes; `CallsManager` takes them down.
    func stopCallPushes() {
        client?.disablePushNotifications()
    }

    func newCall(
        callerIdName: String,
        callerIdNumber: String,
        destinationNumber: String,
        clientState: String
    ) throws -> any SdkCallHandle {
        guard let active = client else {
            throw ApiError(
                code: ApiErrorCode.network,
                // #228: `UiLocaleStore` rather than the `appLocale` environment
                // — this is the SDK seam, not a view, and the store is the same
                // answer the router publishes.
                message: AppStrings.translate(
                    UiLocaleStore.shared.resolved, "shell.callingNotReady"
                ),
                httpStatus: 0
            )
        }
        let callId = UUID()
        // The iOS SDK sends clientState to the wire AS-IS (see ClientState) —
        // this argument must already be the server's base64 value.
        let call = try active.newCall(
            callerName: callerIdName.isBlank ? "Loonext" : callerIdName,
            callerNumber: callerIdNumber,
            destinationNumber: destinationNumber,
            callId: callId,
            clientState: clientState
        )
        let handle = makeHandle(call, callId)
        handles[callId] = handle
        return handle
    }

    func setAudioRoute(_ route: AudioRoute) {
        switch route {
        case .speaker:
            client?.setSpeaker()
        case .earpiece:
            client?.setEarpiece()
        }
    }

    /// MUST be driven from CXProviderDelegate didActivate/didDeactivate.
    func enableAudioSession(_ session: AVAudioSession) {
        activeAudio = session
        client?.enableAudioSession(audioSession: session)
    }

    func disableAudioSession(_ session: AVAudioSession) {
        activeAudio = nil
        client?.disableAudioSession(audioSession: session)
    }

    // MARK: - From the SDK

    private func makeHandle(_ call: TelnyxRTC.Call, _ callId: UUID) -> TelnyxCallHandle {
        TelnyxCallHandle(call: call, uuid: callId) { [weak self] in
            self?.client?.getCall(callId: callId)
        }
    }

    fileprivate func isListening(to one: TelnyxEar) -> Bool { one === ear }

    fileprivate func trackIncoming(_ call: TelnyxRTC.Call) {
        guard let info = call.callInfo else { return }
        let callId = info.callId
        if handles[callId] != nil { return }
        let handle = makeHandle(call, callId)
        handles[callId] = handle
        // #212 caller-id: the INVITE `from` (info.callerNumber) is Telnyx-
        // rewritten to the business number for WebRTC legs, so prefer the
        // trusted `X-Loonext-Caller` custom SIP headers the ring server stamps
        // (Call.inviteCustomHeaders); the INVITE value is the fallback only for
        // a header-less leg (older server, or an anonymous/CLIR caller).
        let resolved = CallerHeaders.resolve(
            headers: call.inviteCustomHeaders,
            inviteNumber: info.callerNumber,
            inviteName: info.callerName
        )
        // #213: the server session (S) off the INVITE's X-Loonext-Session header —
        // present on both a genuine inbound ring and THIS member's own
        // server-dialed placer (op) leg. The core disambiguates via its pending
        // placements. For an op leg the resolved `callerNumber` is already the
        // customer (X-Loonext-Caller), so no extra plumbing is needed for the peer.
        let sessionHeader = CallerHeaders.session(from: call.inviteCustomHeaders)
        onEvent?(.incoming(
            call: handle,
            callerName: resolved.name,
            callerNumber: resolved.number,
            sessionHeader: sessionHeader,
            legKind: CallerHeaders.legKind(from: call.inviteCustomHeaders)
        ))
    }

    fileprivate func routePhase(_ callId: UUID, _ phase: CallPhase?) {
        guard let handle = handles[callId] else { return }
        handle.onPhase?(phase)
        if phase == .ended {
            handles.removeValue(forKey: callId)
        }
    }

    // Pure enum mapping — no state touched, callable from SDK delegate threads.
    nonisolated static func phase(from state: CallState) -> CallPhase? {
        switch state {
        case .NEW, .CONNECTING, .RINGING:
            return .connecting
        case .ACTIVE:
            return .active
        case .HELD:
            return .held
        case .DONE:
            return .ended
        case .RECONNECTING, .DROPPED:
            // Mid-call recovery states — the call keeps its current phase; a
            // failed recovery lands in DONE on its own.
            return nil
        }
    }
}

/// One client's delegate. Each callback hops to the main actor, where it counts
/// only while its client is still the one in use.
@MainActor
private final class TelnyxEar: NSObject {
    private weak var owner: TelnyxSdkClient?

    init(owner: TelnyxSdkClient) {
        self.owner = owner
    }

    private var listener: TelnyxSdkClient? {
        guard let owner, owner.isListening(to: self) else { return nil }
        return owner
    }
}

extension TelnyxEar: TxClientDelegate {
    nonisolated func onSocketConnected() {
        // Connected != registered; READY is the ring-eligible moment.
    }

    nonisolated func onSocketDisconnected() {
        Task { @MainActor in self.listener?.onEvent?(.disconnected) }
    }

    nonisolated func onClientError(error: Error) {
        let message = error.localizedDescription
        Task { @MainActor in self.listener?.onEvent?(.error(message)) }
    }

    nonisolated func onClientReady() {
        Task { @MainActor in self.listener?.onEvent?(.ready) }
    }

    nonisolated func onPushDisabled(success: Bool, message: String) {}

    nonisolated func onSessionUpdated(sessionId: String) {}

    nonisolated func onCallStateUpdated(callState: CallState, callId: UUID) {
        let mapped = TelnyxSdkClient.phase(from: callState)
        Task { @MainActor in self.listener?.routePhase(callId, mapped) }
    }

    nonisolated func onIncomingCall(call: TelnyxRTC.Call) {
        Task { @MainActor in self.listener?.trackIncoming(call) }
    }

    nonisolated func onRemoteCallEnded(callId: UUID, reason: CallTerminationReason?) {
        Task { @MainActor in self.listener?.routePhase(callId, .ended) }
    }

    /// The INVITE of a call a push announced: the same path as any other.
    nonisolated func onPushCall(call: TelnyxRTC.Call) {
        Task { @MainActor in self.listener?.trackIncoming(call) }
    }
}

/// One SDK call behind the testable handle seam.
@MainActor
private final class TelnyxCallHandle: SdkCallHandle {
    let id: String
    let uuid: UUID
    private let first: TelnyxRTC.Call
    private let current: () -> TelnyxRTC.Call?

    /// After a dropped connection the SDK carries the call on in a new object;
    /// hanging up or muting the old one does nothing.
    private var call: TelnyxRTC.Call { current() ?? first }

    var onPhase: ((CallPhase?) -> Void)?

    init(call: TelnyxRTC.Call, uuid: UUID, current: @escaping () -> TelnyxRTC.Call?) {
        self.first = call
        self.current = current
        self.uuid = uuid
        self.id = uuid.uuidString.lowercased()
    }

    var callControlId: String? { call.telnyxCallControlId }

    var telnyxSessionId: String? { call.telnyxSessionId?.uuidString.lowercased() }

    func answer() {
        guard let live = current() else {
            // The leg died with its connection: take the ring down rather than
            // leave an Answer that does nothing.
            onPhase?(.ended)
            return
        }
        live.answer()
    }

    func end() {
        call.hangup()
    }

    func hold() {
        call.hold()
    }

    func unhold() {
        call.unhold()
    }

    func setMuted(_ muted: Bool) {
        if muted {
            call.muteAudio()
        } else {
            call.unmuteAudio()
        }
    }

    func dtmf(_ digit: String) {
        call.dtmf(dtmf: digit)
    }
}
