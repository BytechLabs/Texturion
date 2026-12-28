import Foundation
@preconcurrency import CallKit
import AVFAudio

/// Thin CallKit shell (#161): one CXProvider + CXCallController pair, with
/// every user intent routed back through closures `CallsManager` installs.
/// The iOS twin of Android's self-managed telecom bridge
/// (`LoonextConnectionService`) — registering calls with CallKit is what buys
/// system audio-session priority, the lock-screen incoming UI, cellular-call
/// interop, and hardware (AirPods) answer/hangup.
///
/// The provider delegate runs on the MAIN queue (`setDelegate(_:queue: nil)`),
/// so the `@preconcurrency` conformance's main-actor assumption always holds.
@MainActor
final class CallKitBridge: NSObject {
    struct Callbacks {
        var performStart: (CXStartCallAction) -> Void = { $0.fulfill() }
        var performAnswer: (CXAnswerCallAction) -> Void = { $0.fail() }
        var performEnd: (CXEndCallAction) -> Void = { $0.fail() }
        var performSetHeld: (CXSetHeldCallAction) -> Void = { $0.fulfill() }
        var performSetMuted: (CXSetMutedCallAction) -> Void = { $0.fulfill() }
        var performDtmf: (CXPlayDTMFCallAction) -> Void = { $0.fulfill() }
        var didActivateAudio: (AVAudioSession) -> Void = { _ in }
        var didDeactivateAudio: (AVAudioSession) -> Void = { _ in }
        var didReset: () -> Void = {}
    }

    var callbacks = Callbacks()

    private let provider: CXProvider
    private let controller = CXCallController()

    override init() {
        let configuration = CXProviderConfiguration()
        configuration.supportsVideo = false
        // Two independent calls (call waiting), never a conference.
        configuration.maximumCallGroups = 2
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.phoneNumber, .generic]
        configuration.includesCallsInRecents = false
        provider = CXProvider(configuration: configuration)
        super.init()
        provider.setDelegate(self, queue: nil) // nil = main queue
    }

    // MARK: - Reports (state -> system)

    /// Report a ringing inbound call. REQUIRED synchronously on every VoIP
    /// push — iOS terminates apps that receive one and don't report a call.
    func reportIncoming(
        uuid: UUID,
        displayName: String,
        number: String,
        completion: (@MainActor (Error?) -> Void)? = nil
    ) {
        let update = callerUpdate(displayName: displayName, number: number)
        provider.reportNewIncomingCall(with: uuid, update: update) { error in
            guard let completion else { return }
            Task { @MainActor in completion(error) }
        }
    }

    func updateCaller(uuid: UUID, displayName: String, number: String) {
        provider.reportCall(with: uuid, updated: callerUpdate(displayName: displayName, number: number))
    }

    private func callerUpdate(displayName: String, number: String) -> CXCallUpdate {
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(
            type: number.isEmpty ? .generic : .phoneNumber,
            value: number.isEmpty ? displayName : number
        )
        update.localizedCallerName = displayName
        update.hasVideo = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsHolding = true
        update.supportsDTMF = true
        return update
    }

    /// Register an outgoing call with the system (CXStartCallAction); the
    /// dial itself already happened (authorize-then-dial, like Android
    /// reports to telecom after the SDK leg exists). A call in progress is put
    /// on hold in the same step, or the system refuses the second one.
    func startOutgoing(
        uuid: UUID,
        number: String,
        displayName: String,
        holding: UUID?,
        onFailure: @escaping @MainActor () -> Void
    ) {
        let handle = CXHandle(type: .phoneNumber, value: number)
        let action = CXStartCallAction(call: uuid, handle: handle)
        action.contactIdentifier = displayName
        let hold = holding.map { CXSetHeldCallAction(call: $0, onHold: true) }
        request([hold, action].compactMap { $0 }, onFailure: onFailure)
    }

    func reportOutgoingConnecting(uuid: UUID) {
        provider.reportOutgoingCall(with: uuid, startedConnectingAt: nil)
    }

    func reportOutgoingConnected(uuid: UUID) {
        provider.reportOutgoingCall(with: uuid, connectedAt: nil)
    }

    func reportEnded(uuid: UUID, reason: CXCallEndedReason) {
        provider.reportCall(with: uuid, endedAt: nil, reason: reason)
    }

    // MARK: - Requests (user intent -> system -> callbacks)

    func requestEnd(uuid: UUID, onFailure: @escaping @MainActor () -> Void) {
        request([CXEndCallAction(call: uuid)], onFailure: onFailure)
    }

    func requestMuted(uuid: UUID, muted: Bool, onFailure: @escaping @MainActor () -> Void) {
        request([CXSetMutedCallAction(call: uuid, muted: muted)], onFailure: onFailure)
    }

    /// Several at once is a swap: one call goes on hold as the other comes back.
    func requestHeld(_ changes: [(uuid: UUID, held: Bool)], onFailure: @escaping @MainActor () -> Void) {
        request(changes.map { CXSetHeldCallAction(call: $0.uuid, onHold: $0.held) }, onFailure: onFailure)
    }

    private func request(_ actions: [CXCallAction], onFailure: @escaping @MainActor () -> Void) {
        controller.request(CXTransaction(actions: actions)) { error in
            guard error != nil else { return }
            Task { @MainActor in onFailure() }
        }
    }

    func invalidate() {
        provider.invalidate()
    }
}

extension CallKitBridge: @preconcurrency CXProviderDelegate {
    func providerDidReset(_ provider: CXProvider) {
        callbacks.didReset()
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        callbacks.performStart(action)
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        callbacks.performAnswer(action)
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        callbacks.performEnd(action)
    }

    func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
        callbacks.performSetHeld(action)
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        callbacks.performSetMuted(action)
    }

    func provider(_ provider: CXProvider, perform action: CXPlayDTMFCallAction) {
        callbacks.performDtmf(action)
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        callbacks.didActivateAudio(audioSession)
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        callbacks.didDeactivateAudio(audioSession)
    }
}
