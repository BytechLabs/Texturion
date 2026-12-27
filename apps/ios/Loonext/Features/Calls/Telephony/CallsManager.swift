import Foundation
import Observation
import CallKit
import AVFAudio
import Network
import UIKit

/// The iOS softphone (#161): `SoftphoneCore` (registration, multi-call
/// state, live-call ops — pure and unit-tested) wrapped with the platform
/// plumbing that can't run in a unit test:
///
/// - Telnyx SDK binding (`TelnyxSdkClient`)
/// - CallKit (`CallKitBridge`) — lock-screen ring UI, system audio session,
///   cellular interop, AirPods answer/hangup, the ongoing call in the Dynamic
///   Island or the status bar. The system owns every call: it alone rings and
///   takes the answer, and mute, hold and end pressed in the app go to it as
///   CXTransactions first
/// - PushKit VoIP (`VoipPushAdapter`) — the token rides every SDK login
///   (TxConfig.pushDeviceToken) so Telnyx's iOS push credential rings the
///   device; on a VoIP push the CallKit report happens SYNCHRONOUSLY
///   (mandatory) before the SDK wakes
/// - recovery watchdog triggers: network regained + app foregrounded (the
///   debounce, the never-during-a-live-call rule, and the fresh-mint-on-
///   auth-failure behavior all live in the core)
/// - audio-session fallback when CallKit refuses a call
///
/// Created lazily via `get(graph:)` — one instance per process, alive for
/// the process lifetime (the phone must ring on whatever company was last
/// started). Construct it AT APP LAUNCH (one line in the app init) so a
/// cold-start VoIP push finds the PushKit delegate already installed.
@MainActor
@Observable
final class CallsManager {
    private static var instance: CallsManager?

    /// Lazy process-wide singleton.
    static func get(graph: AppGraph) -> CallsManager {
        if let instance { return instance }
        let manager = CallsManager(
            backend: CallsService(api: graph.api),
            prefs: graph.prefs,
            sessionStore: graph.sessionStore
        )
        instance = manager
        return manager
    }

    /// The instance if the app already built one — never create from a
    /// system callback.
    static func peek() -> CallsManager? { instance }

    @ObservationIgnored private let backend: CallsService
    @ObservationIgnored private let prefs: AppPrefs
    @ObservationIgnored private let sessionStore: SessionStore
    @ObservationIgnored private let sdkClient: TelnyxSdkClient
    @ObservationIgnored private let core: SoftphoneCore
    @ObservationIgnored private let callKit: CallKitBridge
    @ObservationIgnored private let voipPush: VoipPushAdapter
    @ObservationIgnored private let voipPushPolicy = VoipPushPolicy()
    @ObservationIgnored private var workspaceNumbers: (companyId: String, numbers: Set<String>)?

    /// What the system has been told about one call. The entry exists exactly as
    /// long as the system shows the call.
    private struct SystemCall {
        /// The phase last seen, which tells a ring that went away from a call
        /// the other side ended.
        var phase: CallPhase
        /// Answer was pressed on the system's screen.
        var answered = false
        /// That press, until the answer is out. The system starts the sound once
        /// it is settled.
        var answerAction: CXAnswerCallAction?
        var onHold = false
        /// An outgoing call whose "connected" moment was reported.
        var saidConnected = false
        /// When the system took a ring whose INVITE has not yet named its
        /// session. Ring-beacon evidence only.
        var tookRingAt: Date?
    }

    /// By call id (the lowercased CallKit UUID).
    @ObservationIgnored private var systemCalls: [String: SystemCall] = [:]

    /// True while we hold a manually-activated audio session because CallKit
    /// refused the call (the Android audio-focus-fallback twin).
    @ObservationIgnored private var audioFallbackActive = false

    @ObservationIgnored private let pathMonitor = NWPathMonitor()

    /// The one softphone state every surface renders from.
    var state: SoftphoneSnapshot { core.state }
    var consultation: Consultation? { core.consultation }

    private init(backend: CallsService, prefs: AppPrefs, sessionStore: SessionStore) {
        self.backend = backend
        self.prefs = prefs
        self.sessionStore = sessionStore
        let sdkClient = TelnyxSdkClient()
        self.sdkClient = sdkClient
        self.core = SoftphoneCore(api: backend, sdk: sdkClient)
        self.callKit = CallKitBridge()
        self.voipPush = VoipPushAdapter()

        wireCore()
        wireCallKit()
        wirePushKit()
        watchNetwork()
        watchForeground()
    }

    // MARK: - Lifecycle

    /// Register (or keep) the softphone for a company. Idempotent and silent
    /// on failure — texting is never blocked by calling; the status pill and
    /// the watchdog retry.
    func start(companyId: String, callerIdName: String = "") {
        voipPush.start()
        core.start(companyId: companyId, callerIdName: callerIdName)
    }

    /// The session ended, by the person or by the server. The phone stops
    /// ringing for the workspace and a call in progress ends.
    func endSession() {
        sdkClient.stopCallPushes()
        core.stop()
        workspaceNumbers = nil
    }

    func setWorkspaceNumbers(_ numbers: [String]?, companyId: String) {
        workspaceNumbers = numbers.map { (companyId, Set($0)) }
    }

    func onCallSessionEnded(_ sessionId: String, companyId: String) {
        guard core.companyId == companyId else { return }
        core.onCallSessionEnded(sessionId)
    }

    /// Status-pill tap — force a re-registration now (refused mid-call).
    func retryNow() { core.retryNow() }

    func clearError() { core.clearError() }

    /// Surface a client-side failure (mic permission, CallKit refusal) on the
    /// same error surface InCallView already renders. Without this the mic
    /// preflights had nowhere to report a denial and simply did nothing.
    func reportUiError(_ message: String) { core.reportUiError(message) }

    var hasMicPermission: Bool {
        AVAudioApplication.shared.recordPermission == .granted
    }

    func requestMicPermission() async -> Bool {
        await AVAudioApplication.requestRecordPermission()
    }

    /// iOS has not asked about the microphone on this phone yet.
    var canAskForMicrophone: Bool {
        AVAudioApplication.shared.recordPermission == .undetermined
    }

    /// A call answered on the system's own screen connects without passing any
    /// of the app's Answer buttons, so a missing microphone is dealt with here:
    /// asked for if it never was, and said out loud if it is off.
    private func askForMicrophoneAfterAnswer() {
        guard !hasMicPermission else { return }
        Task { [weak self] in
            guard let self, await !self.requestMicPermission() else { return }
            self.reportUiError(
                AppStrings.translate(UiLocaleStore.shared.resolved, "contactsTasks.micNeededToAnswer")
            )
        }
    }

    // MARK: - Ops

    /// Authorize + place an outbound call (exactly one of conversation /
    /// contact / raw number). Callers MUST preflight the mic permission —
    /// `hasMicPermission` — before invoking (a denial never reserves the
    /// line). Gate refusals surface as ApiError by code.
    func placeCall(
        displayName: String,
        conversationId: String? = nil,
        contactId: String? = nil,
        to: String? = nil,
        phoneNumberId: String? = nil,
        contactPhoneE164: String? = nil
    ) async throws {
        try await core.placeCall(
            displayName: displayName,
            conversationId: conversationId,
            contactId: contactId,
            to: to,
            phoneNumberId: phoneNumberId,
            contactPhoneE164: contactPhoneE164
        )
    }

    /// Hang up a live call; dismiss an ended chip.
    func hangup(_ id: String) {
        guard systemCalls[id] != nil, let uuid = UUID(uuidString: id) else {
            end(id)
            return
        }
        callKit.requestEnd(uuid: uuid) { [weak self] in self?.end(id) }
    }

    /// The one way a call ends from this phone, wherever End or Decline was
    /// pressed. It never waits for the phone network, so it always works.
    private func end(_ id: String) {
        signalDecline(id)
        systemCallOver(id, reason: .remoteEnded)
        core.hangup(id)
    }

    private func signalDecline(_ id: String) {
        let call = core.state.calls.first { $0.id == id }
        guard call?.direction == .inbound, call?.phase == .ringing,
              let company = core.companyId ?? prefs.activeCompanyId else { return }
        let session = core.ringSessionId(for: id)
        beacon(.declined, sessionId: session)
        // Declined from the lock screen, the app is suspended the moment CallKit
        // lets go. Without this the server may never hear, and the caller waits.
        let time = UIApplication.shared.beginBackgroundTask(withName: "decline-call")
        Task {
            try? await backend.decline(companyId: company, sessionId: session)
            UIApplication.shared.endBackgroundTask(time)
        }
    }

    /// Hold, or resume. Resuming one of two calls is one step for the system:
    /// the other goes on hold with it.
    func toggleHold(_ id: String) {
        guard let call = core.state.calls.first(where: { $0.id == id }),
              call.phase == .active || call.phase == .held else { return }
        let hold = call.phase == .active
        var changes = [(id: id, held: hold)]
        if !hold, let active = core.state.activeId, active != id {
            changes.insert((id: active, held: true), at: 0)
        }
        let known = changes.compactMap { change in
            systemCalls[change.id] == nil
                ? nil
                : UUID(uuidString: change.id).map { (uuid: $0, held: change.held) }
        }
        guard known.count == changes.count else {
            core.setHeld(id, held: hold)
            return
        }
        callKit.requestHeld(known) { [weak self] in self?.core.setHeld(id, held: hold) }
    }

    func setMuted(_ id: String, muted: Bool) {
        guard systemCalls[id] != nil, let uuid = UUID(uuidString: id) else {
            core.setMuted(id, muted: muted)
            return
        }
        callKit.requestMuted(uuid: uuid, muted: muted) { [weak self] in
            self?.core.setMuted(id, muted: muted)
        }
    }

    func dtmf(_ id: String, digit: String) { core.dtmf(id, digit: digit) }

    func dismiss(_ id: String) { core.dismiss(id) }

    func setAudioRoute(_ route: AudioRoute) { core.setAudioRoute(route) }

    func liveFacts(sessionId: String) async throws -> LiveCallFacts {
        try await core.liveFacts(sessionId: sessionId)
    }

    func transferTargets(sessionId: String) async throws -> TransferTargets {
        try await core.transferTargets(sessionId: sessionId)
    }

    func blindTransfer(sessionId: String, targetUserId: String) async throws -> TransferAck {
        try await core.blindTransfer(sessionId: sessionId, targetUserId: targetUserId)
    }

    func startConsult(sessionId: String, targetUserId: String, targetName: String) async throws {
        try await core.startConsult(sessionId: sessionId, targetUserId: targetUserId, targetName: targetName)
    }

    func completeConsult() async throws { try await core.completeConsult() }

    func cancelConsult() async throws { try await core.cancelConsult() }

    /// Push-to-wake part 2 — the notification tap router calls this with the
    /// call_session_id parsed from a `kind:'call'` push (`/calls?call=<id>`):
    /// ensure the SDK is registered, then POST ring-me. conflict (already
    /// answered/ended) and not_found are swallowed by contract; other
    /// failures propagate to the caller.
    func onIncomingCallPush(sessionId: String, transferId: String? = nil) async throws {
        beacon(.pushReceived, sessionId: sessionId)
        let ack = try await core.onIncomingCallPush(sessionId: sessionId, transferId: transferId)
        if ack?.reason == "not_your_turn" {
            PushCoordinator.clearRingNotification(sessionId)
        }
    }

    // MARK: - Ring beacons

    /// Evidence for "my phone didn't ring"; never in the way of the call.
    private func beacon(_ stage: RingBeaconStage, sessionId: String?, at: Date = Date()) {
        RingBeacons.emit(
            stage,
            sessionId: sessionId,
            companyId: core.companyId ?? prefs.activeCompanyId,
            api: backend.api,
            at: at
        )
    }

    /// The member answering or ending an inbound call that is still ringing.
    private func beaconIfRinging(_ stage: RingBeaconStage, _ id: String) {
        let call = core.state.calls.first { $0.id == id }
        beacon(stage, sessionId: RingBeacons.ringingSession(call, ringSession: core.ringSessionId(for: id)))
    }

    /// CallKit accepted an incoming report. The ring is on screen once that
    /// and the INVITE behind it have both happened, in whichever order; a
    /// pushed ring is taken before its INVITE names the session, so the
    /// moment is kept until it does.
    private func beaconCallKitTookRing(_ id: String) {
        if let session = core.ringSessionId(for: id) {
            beacon(.osReported, sessionId: session)
            beacon(.ringingShown, sessionId: session)
        } else {
            systemCalls[id]?.tookRingAt = Date()
        }
    }

    /// The INVITE for `call` arrived.
    private func beaconRingArrived(_ call: CallSnapshot) {
        guard let session = core.ringSessionId(for: call.id),
              let tookAt = systemCalls[call.id]?.tookRingAt
        else { return }
        systemCalls[call.id]?.tookRingAt = nil
        beacon(.osReported, sessionId: session, at: tookAt)
        beacon(.ringingShown, sessionId: session)
    }

    // MARK: - Core -> platform

    private func wireCore() {
        core.onEvent = { [weak self] event in
            switch event {
            case .incomingRinging(let call):
                self?.reportIncomingToCallKit(call)
                self?.beaconRingArrived(call)
            case .outgoingPlaced(let call):
                self?.reportOutgoingToCallKit(call)
            case .answerSent(let id):
                self?.systemCalls[id]?.answerAction?.fulfill()
                self?.systemCalls[id]?.answerAction = nil
            }
        }
        core.onState = { [weak self] snapshot in
            self?.syncCallKit(snapshot)
        }
        core.onRingMeSent = { [weak self] session in
            self?.beacon(.ringMeSent, sessionId: session)
        }
    }

    private func reportIncomingToCallKit(_ call: CallSnapshot) {
        guard let uuid = UUID(uuidString: call.id) else { return }
        if systemCalls[call.id] != nil {
            callKit.updateCaller(uuid: uuid, displayName: call.peerName, number: call.peerNumber)
            return
        }
        reportRing(uuid: uuid, displayName: call.peerName, number: call.peerNumber)
    }

    /// Hand a new ring to the system. When it refuses, a Focus is on or the
    /// member blocked the number, and the phone stays quiet. The others still
    /// ring.
    private func reportRing(uuid: UUID, displayName: String, number: String) {
        let id = uuid.uuidString.lowercased()
        systemCalls[id] = SystemCall(phase: .ringing)
        callKit.reportIncoming(uuid: uuid, displayName: displayName, number: number) { [weak self] error in
            guard let self else { return }
            guard error != nil else {
                self.beaconCallKitTookRing(id)
                return
            }
            self.systemCalls.removeValue(forKey: id)?.answerAction?.fail()
            self.core.dropRing(id)
        }
    }

    private func reportOutgoingToCallKit(_ call: CallSnapshot) {
        guard let uuid = UUID(uuidString: call.id) else { return }
        let active = core.state.calls.first {
            $0.id != call.id && $0.phase == .active && systemCalls[$0.id]?.onHold == false
        }
        systemCalls[call.id] = SystemCall(phase: call.phase)
        callKit.startOutgoing(
            uuid: uuid,
            number: call.peerNumber,
            displayName: call.peerName,
            holding: active.flatMap { UUID(uuidString: $0.id) }
        ) { [weak self] in
            // The system refused the start action (another app's unholdable
            // call). The SDK leg exists — keep the call, own the audio.
            self?.systemCalls.removeValue(forKey: call.id)
            self?.syncAudioFallback()
        }
    }

    /// Take a call off the system's screen.
    private func systemCallOver(_ id: String, reason: CXCallEndedReason) {
        guard let call = systemCalls.removeValue(forKey: id) else { return }
        call.answerAction?.fail()
        if let uuid = UUID(uuidString: id) { callKit.reportEnded(uuid: uuid, reason: reason) }
    }

    /// Drive CallKit (and the audio fallback) from the one state snapshot.
    private func syncCallKit(_ snapshot: SoftphoneSnapshot) {
        let byId = Dictionary(uniqueKeysWithValues: snapshot.calls.map { ($0.id, $0) })

        for (id, known) in systemCalls {
            let call = byId[id]
            guard call == nil || call?.phase == .ended else { continue }
            // A ring that vanished un-answered = a teammate won the race
            // or the caller gave up — never this member's "call ended".
            let rangOnly = call == nil && known.phase == .ringing
            systemCallOver(id, reason: rangOnly ? (known.answered ? .failed : .answeredElsewhere) : .remoteEnded)
        }

        for call in snapshot.calls {
            // A pushed ring can be answered before its INVITE, when there is no
            // session to report it under; the leg going active is then the first
            // moment there is.
            if call.direction == .inbound, call.phase == .active {
                beacon(.answered, sessionId: core.ringSessionId(for: call.id) ?? call.sessionId)
            }
            guard let known = systemCalls[call.id], known.phase != call.phase,
                  let uuid = UUID(uuidString: call.id) else { continue }
            systemCalls[call.id]?.phase = call.phase
            if call.phase == .active, call.direction == .outbound, !known.saidConnected {
                systemCalls[call.id]?.saidConnected = true
                callKit.reportOutgoingConnected(uuid: uuid)
            }
            // A hold that began here (a second call, asking a teammate first)
            // shows on the system's screen too.
            let held = call.phase == .held
            if held || known.phase == .held, known.onHold != held {
                callKit.requestHeld([(uuid: uuid, held: held)]) {}
            }
        }

        syncAudioFallback()
    }

    /// Audio-session fallback only matters while CallKit isn't holding the
    /// session for us (a refused report) — the Android audio-focus twin.
    private func syncAudioFallback() {
        let needsFallback = core.state.calls.contains {
            $0.phase == .active && systemCalls[$0.id] == nil
        }
        if needsFallback && !audioFallbackActive {
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(
                .playAndRecord,
                mode: .voiceChat,
                options: [.allowBluetooth]
            )
            try? session.setActive(true)
            audioFallbackActive = true
        } else if !needsFallback && audioFallbackActive {
            audioFallbackActive = false
            try? AVAudioSession.sharedInstance().setActive(
                false,
                options: [.notifyOthersOnDeactivation]
            )
        }
    }

    // MARK: - CallKit -> core

    private func wireCallKit() {
        callKit.callbacks.performStart = { [weak self] action in
            // #213: the SERVER dialed the customer and the op leg is already
            // auto-answered by the time we report the outbound to CallKit
            // (at placement reconcile) — this transaction just registers it
            // with the system, which then learns who is being called.
            action.fulfill()
            let id = action.callUUID.uuidString.lowercased()
            guard let self, let call = self.core.state.calls.first(where: { $0.id == id }) else { return }
            self.callKit.updateCaller(
                uuid: action.callUUID, displayName: call.peerName, number: call.peerNumber
            )
        }
        callKit.callbacks.performAnswer = { [weak self] action in
            let id = action.callUUID.uuidString.lowercased()
            guard let self, self.systemCalls[id] != nil else {
                action.fail()
                return
            }
            self.beaconIfRinging(.answered, id)
            self.askForMicrophoneAfterAnswer()
            self.systemCalls[id]?.answered = true
            self.systemCalls[id]?.answerAction = action
            // Settled by `answerSent`: at once, or when a pushed ring's INVITE
            // lands.
            if !self.core.answer(id) {
                self.systemCalls[id]?.answerAction = nil
                action.fail()
            }
        }
        callKit.callbacks.performEnd = { [weak self] action in
            guard let self else {
                action.fail()
                return
            }
            let id = action.callUUID.uuidString.lowercased()
            // Settling the action is what tells the system, so the entry goes
            // first and nothing reports the end a second time.
            let known = self.systemCalls.removeValue(forKey: id)
            known?.answerAction?.fail()
            self.end(id)
            action.fulfill()
        }
        callKit.callbacks.performSetHeld = { [weak self] action in
            let id = action.callUUID.uuidString.lowercased()
            self?.systemCalls[id]?.onHold = action.isOnHold
            self?.core.setHeld(id, held: action.isOnHold)
            action.fulfill()
        }
        callKit.callbacks.performSetMuted = { [weak self] action in
            let id = action.callUUID.uuidString.lowercased()
            self?.core.setMuted(id, muted: action.isMuted)
            action.fulfill()
        }
        callKit.callbacks.performDtmf = { [weak self] action in
            let id = action.callUUID.uuidString.lowercased()
            for digit in action.digits {
                self?.core.dtmf(id, digit: String(digit))
            }
            action.fulfill()
        }
        callKit.callbacks.didActivateAudio = { [weak self] session in
            self?.sdkClient.enableAudioSession(session)
        }
        callKit.callbacks.didDeactivateAudio = { [weak self] session in
            self?.sdkClient.disableAudioSession(session)
        }
        callKit.callbacks.didReset = { [weak self] in
            guard let self else { return }
            // The system tore our calls down — end every SDK leg honestly.
            let known = self.systemCalls
            self.systemCalls = [:]
            for call in known.values { call.answerAction?.fail() }
            for call in self.core.state.liveCalls { self.core.hangup(call.id) }
        }
    }

    // MARK: - PushKit

    private func wirePushKit() {
        voipPush.onToken = { [weak self] token in
            self?.core.setPushDeviceToken(token)
        }
        voipPush.onPush = { [weak self] payload, completion in
            self?.handleVoipPush(payload: payload, completion: completion)
        }
        // Install the delegate NOW — a cold-start VoIP push is redelivered
        // the moment the registry exists, and iOS requires the CallKit
        // report to happen inside that delivery.
        voipPush.start()
    }

    /// A Telnyx VoIP push: report to CallKit synchronously (mandatory), then
    /// hand the ring to the core, which fetches its INVITE. From here on it is a
    /// call like any other.
    private func handleVoipPush(
        payload: [AnyHashable: Any],
        completion: @escaping () -> Void
    ) {
        let signedIn = sessionStore.current() != nil
        let wake = voipPushPolicy.wake(
            activeCompanyId: signedIn ? core.companyId : nil,
            lastCompanyId: signedIn ? prefs.activeCompanyId : nil
        )
        let numbers: Set<String>?
        if case .connect(let companyId) = wake, workspaceNumbers?.companyId == companyId {
            numbers = workspaceNumbers?.numbers
        } else {
            numbers = nil
        }
        // iOS insists every push shows a call. With nobody signed in it is taken
        // down at once, and it never says who was calling.
        let push = voipPushPolicy.incoming(
            wake == .failed ? [:] : payload,
            workspaceNumbers: numbers,
            locale: UiLocaleStore.shared.resolved
        )
        // The INVITE can win the race over an open connection. iOS still wants
        // its report, and refuses the double; the call keeps what it knows.
        if systemCalls[push.id] != nil {
            callKit.reportIncoming(uuid: push.uuid, displayName: push.displayName, number: push.number)
            completion()
            return
        }
        reportRing(uuid: push.uuid, displayName: push.displayName, number: push.number)
        completion()

        let ring = CallSnapshot(
            id: push.id,
            direction: .inbound,
            peerName: push.displayName,
            peerNumber: push.number,
            phase: .ringing
        )
        // Nobody signed in, declined already, or two calls are up: take the
        // ring down instead of leaving a screen with nothing behind it.
        guard case .connect(let company) = wake,
              core.ringFromPush(ring, companyId: company, metadata: push.metadata) else {
            systemCallOver(push.id, reason: .failed)
            return
        }
    }

    // MARK: - Watchdog triggers

    private func watchNetwork() {
        pathMonitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in
                self?.core.scheduleRecover()
                await self?.core.checkLiveCalls()
            }
        }
        pathMonitor.start(queue: DispatchQueue.global(qos: .utility))
    }

    private func watchForeground() {
        NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { _ in
            Task { @MainActor in
                CallsManager.instance?.core.scheduleRecover()
                await CallsManager.instance?.core.checkLiveCalls()
            }
        }
    }
}
