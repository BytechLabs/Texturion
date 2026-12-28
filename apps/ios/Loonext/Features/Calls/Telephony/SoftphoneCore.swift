import Foundation
import Observation

struct Consultation: Sendable {
    let sessionId: String
    let originalCallId: String
    let targetName: String
    var senderLegId: String? = nil
}

/// Discrete moments the platform layer (CallKit + PushKit) reacts to.
enum CoreEvent: Sendable, Equatable {
    case incomingRinging(CallSnapshot)
    case outgoingPlaced(CallSnapshot)
    /// The person's Answer reached the phone network.
    case answerSent(id: String)
}

/// #186 item 6 — whether a transient Telnyx SDK error is worth surfacing to the
/// user ("Calling is temporarily unavailable"). Only a PERSISTENT outage (3+
/// consecutive errors without a `.ready` between) or an error while a call is
/// actually live earns the message; a single socket error is routine mobile
/// churn that `scheduleRecover` heals in seconds. The Android `worthTelling`
/// gate; pure so it is unit-testable without the SDK.
enum SoftphoneErrorGate {
    /// Consecutive errors (no `.ready` between) that count as a real outage.
    static let persistentThreshold = 3

    static func shouldSurface(hasLiveCall: Bool, consecutiveErrors: Int) -> Bool {
        hasLiveCall || consecutiveErrors >= persistentThreshold
    }
}

/// The softphone's brain — registration lifecycle, the multi-call state, and
/// every live-call op — with the Telnyx SDK behind `SoftphoneSdk` and the
/// server behind `CallsBackend`, so the whole flow is unit-testable (fake SDK
/// + fake backend). `CallsManager` wraps this with the iOS plumbing (CallKit,
/// PushKit, audio session, watchdog triggers). A Swift port of the Android
/// `telephony/SoftphoneCore.kt`.
///
/// Invariants (BINDING, from the calls domain contract):
/// - The login token is minted ON CONNECT ONLY — never per call (rate-limited).
///   Recovery reconnects mint fresh, which is also the auth-failure fix.
/// - #213 OUTBOUND: the SERVER dials the customer; the client NEVER dials it.
///   `placeCall` authorizes (getting S), registers a pending placement, and
///   waits for the server-dialed placer (op) INVITE (an inbound SDK call
///   carrying `X-Loonext-Session=S`), auto-answers it, and reconciles it into
///   the "Calling…" chip as an OUTBOUND call whose customer session is S.
/// - An answered INBOUND call's SDK leg is the RING leg — the customer
///   call_session_id resolves via GET /v1/calls/live/by-leg/{ccid} before any
///   live-call op can run. (An OUTBOUND op leg already knows S — no by-leg.)
/// - Max 2 concurrent calls; answering the second holds the first; a third
///   inbound declines immediately so the answer race resolves elsewhere.
/// - Recovery never rebuilds the client while any call is live (#138).
/// - A call exists from the first moment anybody knows of it. One announced by a
///   push is in `state` before its INVITE, so every rule about calls counts it.
/// - Only `ensureConnected` opens a connection, for a registration and for a
///   push alike, and never while a call lives on the one there is.
/// - `hangup` always ends the call here, whatever the phone network answers.
@MainActor
@Observable
final class SoftphoneCore {
    static let maxConcurrentCalls = CallStateMachine.maxConcurrentCalls
    private static let recentSessionLimit = 64

    /// #228 — the reader's language, asked for at the moment a sentence is
    /// needed.
    ///
    /// `UiLocaleStore` rather than the `appLocale` environment, because this is
    /// not a view: the failures below are thrown from an authorize or a placement
    /// with no SwiftUI hierarchy around them. Same store the router publishes
    /// from, and the same one `AppLockGate` reads for the same reason — a
    /// captured locale would go stale the moment somebody changed the setting.
    private func t(_ key: String) -> String {
        AppStrings.translate(UiLocaleStore.shared.resolved, key)
    }

    @ObservationIgnored private let api: any CallsBackend
    @ObservationIgnored private let sdk: any SoftphoneSdk
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private let recoverDebounce: Duration
    @ObservationIgnored private let readyTimeout: Duration

    /// #213 — how long to wait for the server-dialed placer (op) INVITE after
    /// authorize before giving up on a placement. Set just PAST the server's 45s
    /// ring window so a late op INVITE can never arrive after the timeout fires
    /// and be mistaken for a fresh inbound ring (review M2). Mirrors the web
    /// `PLACEMENT_TIMEOUT_MS` (48s); injectable so the timeout path is unit-testable.
    @ObservationIgnored private let placementTimeout: Duration

    /// How long a pushed ring may wait for its INVITE.
    @ObservationIgnored private let inviteTimeout: Duration

    /// How long an answered ring may take to become a call.
    @ObservationIgnored private let answerTimeout: Duration
    @ObservationIgnored private let liveCheckEvery: Duration

    private(set) var state = SoftphoneSnapshot() {
        didSet {
            onState?(state)
            // A recovery that waited for a call to end happens now (#138).
            if oldValue.anyEngaged, !state.anyEngaged, state.status != .ready { scheduleRecover() }
        }
    }
    private(set) var consultation: Consultation?
    @ObservationIgnored private var consultInviteWatchdog: Task<Void, Never>?
    @ObservationIgnored private var consultSenderIds: Set<String> = []
    @ObservationIgnored private var completingConsult = false
    @ObservationIgnored private var resumeAfterConsult: String?

    /// Every state change, for the platform sync (CallKit reporting).
    @ObservationIgnored var onState: ((SoftphoneSnapshot) -> Void)?

    /// Discrete ring/place moments (CallKit report triggers).
    @ObservationIgnored var onEvent: ((CoreEvent) -> Void)?

    /// Each session whose ring-me the server answered. Evidence only (ring
    /// beacons): nothing on the wake path waits for it.
    @ObservationIgnored var onRingMeSent: ((String) -> Void)?

    @ObservationIgnored private var handles: [String: any SdkCallHandle] = [:]

    /// Ground truth of what the SDK last reported per call — hold commands
    /// must consult THIS, not the reduced UI state (which demotes to HELD
    /// structurally before the SDK has actually held anything).
    @ObservationIgnored private var sdkPhases: [String: CallPhase] = [:]

    /// Calls with a hold/unhold command in flight — a second command before
    /// the SDK reports back would fight the first.
    @ObservationIgnored private var pendingHold: Set<String> = []

    /// Handles whose by-leg resolution is running or done (resolve once).
    @ObservationIgnored private var resolvingLegs: Set<String> = []

    /// #195 F2 — when each RINGING inbound leg was FIRST seen, keyed by call id.
    /// A side map on purpose: `CallSnapshot` is a published shape and must not
    /// grow a field for a private TTL. Entries die with the leg (ended / reap).
    /// Mirrors the Android `ringFirstSeenMs`.
    @ObservationIgnored private var ringFirstSeen: [String: Date] = [:]

    /// The server session each genuine inbound ring's INVITE named in
    /// X-Loonext-Session, by call id. Evidence only (ring beacons): kept apart
    /// from the snapshot's `sessionId`, which gates live-call ops and waits for
    /// `resolveSession`. Pruned to the calls in state on every insert.
    @ObservationIgnored private var ringSessions: [String: String] = [:]

    /// Rings a VoIP push announced whose INVITE is still on its way, with what
    /// the push said: the next connection needs it to fetch that INVITE.
    @ObservationIgnored private var awaitingInvite: [String: [String: Any]] = [:]

    /// Awaited rings the person already answered. The INVITE is answered as it
    /// lands.
    @ObservationIgnored private var answerOnInvite: Set<String> = []

    /// Rings declined before their INVITE landed. The late INVITE is hung up
    /// instead of ringing again.
    @ObservationIgnored private var declinedEarly: [String] = []

    @ObservationIgnored private var connectTask: Task<Void, Error>?
    @ObservationIgnored private var recoverTask: Task<Void, Never>?
    @ObservationIgnored private var registrationTask: Task<Void, Never>?
    @ObservationIgnored private var liveCheckTask: Task<Void, Never>?

    /// #186 item 6 — consecutive `SdkEvent.error`s since the last `.ready`. A
    /// single socket error is routine mobile churn that `scheduleRecover` heals
    /// in seconds; surfacing each one popped a phantom "Calling is temporarily
    /// unavailable" while merely browsing. Mirrors the Android
    /// `consecutiveSdkErrors`.
    @ObservationIgnored private var consecutiveSdkErrors = 0

    /// #195 F2 — the single self-terminating ring-TTL sweep task (nil when no
    /// inbound ring is tracked).
    @ObservationIgnored private var ringTtlTask: Task<Void, Never>?

    @ObservationIgnored private(set) var companyId: String?
    @ObservationIgnored private var callerIdName = ""

    /// The PushKit VoIP token — attached to the NEXT registration so Telnyx's
    /// iOS push credential can ring this device while the socket is down.
    @ObservationIgnored private var pushDeviceToken: String?

    /// #213 — an outbound placement awaiting its server-dialed placer (op)
    /// INVITE, keyed by S (`call_session_id` from POST /v1/calls/browser). The
    /// SERVER dials the customer as a real Call-Control leg AND rings THIS
    /// member's own softphone as the placer (op) leg; that INVITE arrives as an
    /// *inbound* SDK call carrying `X-Loonext-Session=S`. `onIncoming` correlates
    /// it here, AUTO-answers it, and reconciles the "Calling…" chip — never a
    /// ring UI. The client NO LONGER dials the customer. A Swift port of the web
    /// `pendingPlacementsRef` (apps/web/src/lib/softphone/provider.tsx).
    private struct PendingPlacement {
        /// The synthetic "Calling…" chip id (= S) until the op INVITE rekeys it.
        let placementId: String
        /// The customer, for the chip + the op-leg peer fallback.
        let peer: (name: String, number: String)
        /// The call that was ACTIVE when this call was placed (nil if idle). It
        /// is SDK-held only when the op leg actually connects (#148 — never held
        /// against a placement that may still time out), so iOS never leaves two
        /// un-held legs fighting for the audio path (there is no single-sink
        /// swap like the web).
        let previousActiveId: String?
        /// Fires `placementFailed` if the op INVITE never lands in the window.
        let timeout: Task<Void, Never>
    }

    @ObservationIgnored private var pendingPlacements: [String: PendingPlacement] = [:]

    /// #213 — placements the user cancelled during "Calling…" (before the op
    /// INVITE landed). When the op INVITE arrives for a cancelled S it is
    /// DECLINED (hung up) so the DO tears down the server-dialed customer.
    @ObservationIgnored private var cancelledPlacements: Set<String> = []
    @ObservationIgnored private var recentlyEndedSessions: [String] = []

    init(
        api: any CallsBackend,
        sdk: any SoftphoneSdk,
        recoverDebounce: Duration = .seconds(4),
        readyTimeout: Duration = .seconds(15),
        // #213: past the server's 45s ring window so a late op INVITE can't arrive
        // after the timeout and be mistaken for a fresh inbound ring (matches web).
        placementTimeout: Duration = .seconds(48),
        inviteTimeout: Duration = .seconds(20),
        answerTimeout: Duration = CallWakePolicy.answerFailsafe,
        liveCheckEvery: Duration = .seconds(20),
        now: @escaping () -> Date = { Date() }
    ) {
        self.api = api
        self.sdk = sdk
        self.recoverDebounce = recoverDebounce
        self.readyTimeout = readyTimeout
        self.placementTimeout = placementTimeout
        self.inviteTimeout = inviteTimeout
        self.answerTimeout = answerTimeout
        self.liveCheckEvery = liveCheckEvery
        self.now = now
        sdk.onEvent = { [weak self] event in
            self?.onSdkEvent(event)
        }
    }

    /// Begin (or keep) registration for a company. Fire-and-forget and silent
    /// on failure — texting is unaffected; the Call button and the watchdog
    /// retry. Registering is also what makes this member ring-eligible.
    func start(companyId: String, callerIdName: String = "") {
        let switching = self.companyId != nil && self.companyId != companyId
        self.companyId = companyId
        if !callerIdName.isBlank { self.callerIdName = callerIdName }
        if switching {
            // A different company means a different credential — rebuild.
            letGoOfEveryCall()
            sdk.disconnect()
            state = CallStateMachine.disconnected(state)
        }
        Task { try? await self.ensureConnected() }
    }

    /// The session ended: hang up, leave the phone network and forget the
    /// workspace. Nothing here connects again until the next `start`.
    func stop() {
        companyId = nil
        callerIdName = ""
        letGoOfEveryCall()
        recoverTask?.cancel()
        recoverTask = nil
        registrationTask?.cancel()
        registrationTask = nil
        ringTtlTask?.cancel()
        ringTtlTask = nil
        consultInviteWatchdog?.cancel()
        consultInviteWatchdog = nil
        for pending in pendingPlacements.values { pending.timeout.cancel() }
        pendingPlacements = [:]
        cancelledPlacements = []
        recentlyEndedSessions = []
        consultation = nil
        consultSenderIds = []
        resumeAfterConsult = nil
        handles = [:]
        sdkPhases = [:]
        pendingHold = []
        resolvingLegs = []
        ringFirstSeen = [:]
        ringSessions = [:]
        awaitingInvite = [:]
        answerOnInvite = []
        declinedEarly = []
        consecutiveSdkErrors = 0
        sdk.disconnect()
        state = SoftphoneSnapshot()
    }

    /// The connection under every call is about to go. A ring is only dropped: a
    /// teammate may still answer it.
    private func letGoOfEveryCall() {
        for call in state.liveCalls {
            if call.phase == .ringing { dropRing(call.id) } else { hangup(call.id) }
        }
    }

    /// PushKit token arrival/rotation. Attaches to the next registration; if
    /// we're already registered WITHOUT it and the line is idle, rebuild now
    /// so a ring while backgrounded doesn't wait for the next recovery.
    func setPushDeviceToken(_ token: String?) {
        guard token != pushDeviceToken else { return }
        pushDeviceToken = token
        guard token != nil, companyId != nil else { return }
        // #195 F3: only a genuinely engaged leg defers the rebuild — a
        // silenced/stale ring must never wedge a token-driven reconnect.
        if state.status == .ready && !state.anyEngaged {
            retryNow()
        }
        // Mid-connect: the in-flight connect reads the fresh token itself.
    }

    /// Mint a fresh token and open the connection. The only place that does, so
    /// two can never cut each other off: single-flight, a no-op unless down, and
    /// never while a call lives on the connection there is. A ring that waits
    /// for its INVITE gets a connection that fetches it.
    func ensureConnected() async throws {
        guard companyId != nil else { return }
        // Single-flight: wait out any in-flight attempt (ignoring ITS
        // outcome), then re-evaluate — mirrors the Android mutex semantics,
        // where a waiter whose predecessor failed retries the mint itself.
        while let inFlight = connectTask {
            _ = try? await inFlight.value
        }
        guard state.status == .disconnected, !callOnTheLine, let company = companyId else { return }
        let task = Task<Void, Error> { [weak self] in
            // Clear the single-flight slot from INSIDE the attempt so waiters
            // resume with it already empty (no spin between them).
            defer { self?.connectTask = nil }
            guard let self else { return }
            self.state = CallStateMachine.connecting(self.state)
            do {
                let minted = try await self.api.mintToken(companyId: company)
                // Signed out, or switched workspace, while the token was made.
                guard self.companyId == company else { throw CancellationError() }
                // A call came in meanwhile, so the connection there was works.
                guard self.state.status != .ready, !self.callOnTheLine else { throw CancellationError() }
                // Said again, because a push that rang meanwhile asked for a
                // new connection, and this one is it.
                self.state = CallStateMachine.connecting(self.state)
                try self.sdk.connect(
                    token: minted.token,
                    callerIdName: self.callerIdName,
                    pushDeviceToken: self.pushDeviceToken,
                    pushedCall: self.oldestAwaitedPush
                )
            } catch {
                if self.state.status == .connecting {
                    self.state = CallStateMachine.disconnected(self.state)
                }
                throw error
            }
            self.watchRegistration()
        }
        connectTask = task
        try await task.value
    }

    /// A call the phone network is carrying to this phone right now.
    private var callOnTheLine: Bool {
        state.calls.contains { $0.isEngaged && handles[$0.id] != nil }
    }

    private var oldestAwaitedPush: [String: Any]? {
        state.calls.first { awaitingInvite[$0.id] != nil }.flatMap { awaitingInvite[$0.id] }
    }

    /// A connection that never says it is ready, nor that it failed, would leave
    /// the phone silent for good. It counts as failed after a while.
    private func watchRegistration() {
        registrationTask?.cancel()
        registrationTask = Task { [weak self, readyTimeout] in
            do { try await Task.sleep(for: readyTimeout) } catch { return }
            guard let self, self.state.status == .connecting else { return }
            self.state = CallStateMachine.disconnected(self.state)
            self.scheduleRecover()
        }
    }

    func awaitReady() async throws {
        if state.status == .ready { return }
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: readyTimeout)
        while state.status != .ready {
            if clock.now >= deadline {
                throw ApiError(
                    code: ApiErrorCode.network,
                    message: t("shell.phoneConnectFailed"),
                    httpStatus: 0
                )
            }
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    /// Recovery watchdog entry — call on network-regained / app-foreground /
    /// socket-close. Debounced so a burst collapses into one attempt; no-op
    /// while healthy; NEVER rebuilds while a call is live (#138) — the
    /// call-end path re-arms it once the line clears.
    func scheduleRecover() {
        guard companyId != nil, state.status != .ready, recoverTask == nil else { return }
        recoverTask = Task { [weak self, recoverDebounce] in
            try? await Task.sleep(for: recoverDebounce)
            guard let self else { return }
            self.recoverTask = nil
            if self.state.status == .ready { return }
            // `ensureConnected` itself refuses while a call is on the line.
            try? await self.ensureConnected()
        }
    }

    /// Status-pill tap: force a rebuild now (still refuses during a call).
    func retryNow() {
        // #195 F3: an engaged leg refuses the rebuild; a zombie ring must never
        // block the user's own retry.
        if state.anyEngaged { return }
        sdk.disconnect()
        state = CallStateMachine.disconnected(state)
        Task { try? await self.ensureConnected() }
    }

    /// #195 F5 — the socket reset after a FAILED answer: an ANSWERED ring never
    /// materialized as a live leg within the bind deadline (the zombie-socket
    /// signature — the SDK claims READY but its leg never binds). Drop the
    /// stuck ring's presentation (state hygiene, never a BYE — same path as the
    /// F1/F2 reap), then, if nothing else is genuinely engaged, rebuild the
    /// socket outright (mint-on-connect is the designed recovery) so at most
    /// ONE call is ever lost to a zombie socket. No leg is hung up here.
    private func forceRecoverAfterAnswerFailure(stuckId: String) {
        if let call = state.calls.first(where: { $0.id == stuckId }),
           call.phase == .ringing {
            dropRing(stuckId)
        }
        if state.anyEngaged { return }
        sdk.disconnect()
        state = CallStateMachine.disconnected(state)
        Task { try? await self.ensureConnected() }
    }

    // MARK: - Pushed rings

    /// A VoIP push rang. The call exists from this moment, INVITE or not. False
    /// when this phone can't take it.
    @discardableResult
    func ringFromPush(_ ring: CallSnapshot, companyId company: String, metadata: [String: Any]) -> Bool {
        // A push that launched the app comes before any screen named the
        // workspace.
        if companyId == nil { companyId = company }
        // The INVITE can win the race over an open connection.
        if let known = state.calls.first(where: { $0.id == ring.id }) { return known.phase == .ringing }
        guard !declinedEarly.contains(ring.id),
              state.liveCalls.count < Self.maxConcurrentCalls else { return false }
        // The connection from before the phone slept is dead, whatever it says,
        // and the push names the call a new one has to fetch. One that carries
        // a call, or waits for one already, brings this call too.
        let hasWorkingLine = callOnTheLine || !awaitingInvite.isEmpty
            || (state.status == .ready && (!pendingPlacements.isEmpty || consultation != nil))
        awaitingInvite[ring.id] = metadata
        ringFirstSeen[ring.id] = now()
        let ringing = CallStateMachine.incoming(state, ring)
        state = hasWorkingLine ? ringing : CallStateMachine.disconnected(ringing)
        ensureRingTtlSweep()
        Task { await self.fetchInvite(ring.id) }
        return true
    }

    /// Connect for an awaited ring, trying again while the phone finds its
    /// network, and let the ring go when no INVITE comes: somebody answered
    /// elsewhere, or the caller gave up.
    private func fetchInvite(_ id: String) async {
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: inviteTimeout)
        var connected = false
        while awaitingInvite[id] != nil, clock.now < deadline {
            if !connected {
                do {
                    try await ensureConnected()
                    connected = true
                } catch let error as ApiError where (400 ..< 500).contains(error.httpStatus) {
                    break
                } catch {
                    // No network yet. Tried again below.
                }
            }
            try? await Task.sleep(for: min(.seconds(1), inviteTimeout))
        }
        if awaitingInvite[id] != nil { dropRing(id) }
    }

    func clearError() {
        state = CallStateMachine.clearError(state)
    }

    /// Surface a client-side failure (mic permission, CallKit refusal).
    func reportUiError(_ message: String) {
        state = CallStateMachine.error(state, message)
    }

    // MARK: - SDK events

    private func onSdkEvent(_ event: SdkEvent) {
        switch event {
        case .ready:
            consecutiveSdkErrors = 0
            state = CallStateMachine.ready(state)

        case .disconnected:
            state = CallStateMachine.disconnected(state)
            // #195 F1: a dead client's RINGING legs are ZOMBIES — their phase
            // callbacks can never fire again after a rebuild, so nothing else
            // will ever clear them and they wedge every gate that counts them.
            // Reap the presentation now (never a BYE — the server owns legs).
            reapOnClientDeath()
            scheduleRecover()

        case .error:
            // Often an auth/token failure — the SDK's own reconnect can't fix
            // a dead token; a fresh mint + registration can. Deferred
            // automatically while a call is live.
            //
            // #186 item 6 — QUIET BY DEFAULT: a single socket error is routine
            // mobile churn that `scheduleRecover` heals in seconds. The
            // user-visible message is reserved for a PERSISTENT outage (3+
            // consecutive errors without a `.ready` between) or an error while a
            // call is actually live. Mirrors the Android `worthTelling` gate.
            consecutiveSdkErrors += 1
            let worthTelling = SoftphoneErrorGate.shouldSurface(
                hasLiveCall: !state.liveCalls.isEmpty,
                consecutiveErrors: consecutiveSdkErrors
            )
            let down = CallStateMachine.disconnected(state)
            state = worthTelling
                ? CallStateMachine.error(down, t("shell.callingTemporarilyUnavailable"))
                : down
            scheduleRecover()

        case .incoming(let call, let callerName, let callerNumber, let sessionHeader, let legKind):
            onIncoming(
                call,
                callerName: callerName,
                callerNumber: callerNumber,
                sessionHeader: sessionHeader,
                legKind: legKind
            )
        }
    }

    private func onIncoming(
        _ handle: any SdkCallHandle,
        callerName: String?,
        callerNumber: String?,
        sessionHeader: String?,
        legKind: String?
    ) {
        // An INVITE only comes in over a connection that works.
        if state.status != .ready { state = CallStateMachine.ready(state) }
        if let declined = declinedEarly.firstIndex(of: handle.id) {
            declinedEarly.remove(at: declined)
            handle.end()
            return
        }
        // A pushed ring that turns out to be something else than a ring to this
        // member (their own outbound leg, a call that is over) comes off the
        // screen.
        let isOwnLeg = legKind == "consult-s" || sessionHeader.map {
            recentlyEndedSessions.contains($0) || pendingPlacements[$0] != nil
                || cancelledPlacements.contains($0)
        } == true
        if isOwnLeg, awaitingInvite[handle.id] != nil { dropRing(handle.id) }
        if legKind == "consult-s" {
            if let pending = consultation, pending.sessionId == sessionHeader, pending.senderLegId == nil {
                acceptConsultSender(handle, pending: pending)
            }
            return
        }
        // #213: FIRST — is this THIS member's own server-dialed placer (op) leg
        // for a call they just placed? The server stamps X-Loonext-Session=S on
        // the placer dial; correlate it to the placement registered in placeCall.
        // Checked before the dedup/ceiling gates so an op leg is never declined
        // as an "over-ceiling" inbound ring.
        if let session = sessionHeader, !session.isEmpty {
            if recentlyEndedSessions.contains(session) { return }
            if let pending = pendingPlacements[session] {
                connectPlacement(pending, session: session, handle: handle, callerNumber: callerNumber)
                return
            }
            if cancelledPlacements.contains(session) {
                // The member cancelled during "Calling…" — decline the op leg so
                // the DO tears the call down (drops the server-dialed customer).
                cancelledPlacements.remove(session)
                handle.end()
                return
            }
        }
        let wasAwaited = awaitingInvite.removeValue(forKey: handle.id) != nil
        if !wasAwaited {
            if state.calls.contains(where: { $0.id == handle.id }) { return }
            // Beyond the two-call ceiling: decline immediately so the answer race
            // resolves elsewhere without waiting out the ring timeout.
            if state.liveCalls.count >= Self.maxConcurrentCalls {
                handle.end()
                return
            }
        }
        let number = callerNumber ?? ""
        let trimmedName = (callerName ?? "").trimmingCharacters(in: .whitespaces)
        let name = !trimmedName.isEmpty
            ? trimmedName
            : (number.isEmpty ? t("contactsTasks.callUnknownCaller") : number)
        let snapshot = CallSnapshot(
            id: handle.id,
            direction: .inbound,
            peerName: name,
            peerNumber: number,
            phase: .ringing,
            sessionId: legKind == "consult-t" ? sessionHeader : nil
        )
        handles[handle.id] = handle
        sdkPhases[handle.id] = .ringing
        if wasAwaited {
            state = CallStateMachine.identified(state, snapshot)
        } else {
            // #195 F2: start this ring's TTL clock and ensure the sweep is running.
            ringFirstSeen[handle.id] = now()
            state = CallStateMachine.incoming(state, snapshot)
        }
        if let session = sessionHeader, !session.isEmpty {
            let live = Set(state.calls.map(\.id))
            ringSessions = ringSessions.filter { live.contains($0.key) }
            ringSessions[handle.id] = session
        }
        watch(handle)
        ensureRingTtlSweep()
        onEvent?(.incomingRinging(snapshot))
        if answerOnInvite.remove(handle.id) != nil { sendAnswer(handle) }
    }

    private func acceptConsultSender(_ handle: any SdkCallHandle, pending: Consultation) {
        guard let original = state.activeCall, original.id == pending.originalCallId else { return }
        let snapshot = CallSnapshot(
            id: handle.id,
            direction: .outbound,
            peerName: pending.targetName,
            peerNumber: "",
            phase: .connecting
        )
        handles[handle.id] = handle
        sdkPhases[handle.id] = .connecting
        consultSenderIds.insert(handle.id)
        consultInviteWatchdog?.cancel()
        consultation?.senderLegId = handle.id
        requestHold(original.id, hold: true)
        state = CallStateMachine.placing(state, snapshot)
        watch(handle)
        handle.answer()
        onEvent?(.outgoingPlaced(snapshot))
    }

    /// The session an inbound ring's INVITE named, known from the moment it
    /// rings; nil for a ring whose INVITE carried none.
    func ringSessionId(for id: String) -> String? {
        ringSessions[id]
    }

    /// #213 — the server-dialed placer (op) INVITE for a pending placement
    /// arrived. AUTO-answer it (the mic was pre-granted before authorize, so no
    /// re-prompt) and reconcile it into the existing "Calling…" chip: rekey the
    /// synthetic S id onto the real SDK call id, KEEPING it OUTBOUND to the
    /// customer with S as the (already-known) server session. Because the chip
    /// stays `direction == .outbound` with `sessionId == S`, `onPhase` does NOT
    /// run the inbound by-leg resolver — the customer session is already known —
    /// which is exactly the web `placementSdkIds` carve-out, achieved here for
    /// free via the snapshot direction. Never presents the incoming-ring UI.
    private func connectPlacement(
        _ pending: PendingPlacement,
        session: String,
        handle: any SdkCallHandle,
        callerNumber: String?
    ) {
        pending.timeout.cancel()
        pendingPlacements.removeValue(forKey: session)
        let id = handle.id
        handles[id] = handle
        sdkPhases[id] = .connecting
        // The op leg's peer IS the customer. The server rides X-Loonext-Caller
        // (surfaced here as `callerNumber`) on the placer dial, and the
        // placement's stored customer number (= auth.to) is the header-less
        // fallback — both are the SAME server-side customer E.164 by
        // construction, so the "Calling…" chip's peer (set at placing to auth.to)
        // already carries it. `placementConnected` keeps that peer + the outbound
        // direction while rekeying onto the real SDK leg (web-exact).
        let customerNumber: String
        if let caller = callerNumber, !caller.isEmpty {
            customerNumber = caller
        } else {
            customerNumber = pending.peer.number
        }
        state = CallStateMachine.placementConnected(
            state,
            placementId: pending.placementId,
            id: id,
            sessionId: session,
            peerNumber: customerNumber
        )
        watch(handle)
        // The op leg now exists (#148): SDK-hold whatever call was active when
        // this call was placed, so its audio path yields to the connecting
        // outbound leg. The reducer also demotes it structurally when the op leg
        // goes `.active`; this makes the SDK match. `requestHold` is a no-op if
        // that call already ended or is no longer active.
        if let previousActive = pending.previousActiveId, previousActive != id {
            requestHold(previousActive, hold: true)
        }
        // Answer AFTER the watch is installed so the leg's `.active` transition
        // is never missed.
        handle.answer()
        if let placed = state.calls.first(where: { $0.id == id }) {
            // Present it to CallKit as OUTBOUND now (deferred from placeCall,
            // where no SDK-mapped UUID existed yet — see placeCall).
            onEvent?(.outgoingPlaced(placed))
        }
    }

    private func watch(_ handle: any SdkCallHandle) {
        handle.onPhase = { [weak self, weak handle] phase in
            guard let self, let handle, let phase else { return }
            self.onPhase(handle, phase)
        }
    }

    private func onPhase(_ handle: any SdkCallHandle, _ phase: CallPhase) {
        let id = handle.id
        // Word from a leg this phone already let go of changes nothing.
        guard handles[id] === handle else { return }
        sdkPhases[id] = phase
        pendingHold.remove(id)
        let before = state
        guard let prev = before.calls.first(where: { $0.id == id }) else { return }
        state = CallStateMachine.sdkPhase(state, id: id, phase: phase, now: now())
        if resumeAfterConsult == id {
            resumeAfterConsult = nil
            if phase == .held { requestHold(id, hold: false) }
        }

        if phase == .active {
            // #195 F2: an answered leg is no longer a ring — stop its TTL clock
            // (a live call must never be swept).
            ringFirstSeen.removeValue(forKey: id)
            keepCheckingLiveCalls()
            // One active audio path: SDK-hold whichever call was active before
            // this one connected (the reducer already demoted it in state).
            if let previousActive = before.activeId, previousActive != id {
                requestHold(previousActive, hold: true)
            }
            if prev.direction == .inbound && prev.sessionId == nil {
                resolveSession(handle)
            }
            if prev.direction == .outbound && prev.sessionId == nil && !consultSenderIds.contains(id),
               let session = handle.telnyxSessionId {
                state = CallStateMachine.sessionKnown(state, id: id, sessionId: session)
            }
        }
        if phase == .ended {
            if consultation?.senderLegId == id && !completingConsult { finishConsult(resumeCaller: true) }
            if consultation?.originalCallId == id { finishConsult(resumeCaller: false) }
            consultSenderIds.remove(id)
            handles.removeValue(forKey: id)
            sdkPhases.removeValue(forKey: id)
            resolvingLegs.remove(id)
            ringFirstSeen.removeValue(forKey: id) // #195 F2: clock dies with leg
        }
    }

    /// The answered inbound leg is the RING leg — resolve the CUSTOMER
    /// call_session_id so transfer/notes/voicemail address the right call.
    /// Retries briefly (the webhook ledger row can land a beat after answer);
    /// live-call ops stay disabled until it lands.
    private func resolveSession(_ handle: any SdkCallHandle) {
        guard let company = companyId else { return }
        let id = handle.id
        guard resolvingLegs.insert(id).inserted else { return }
        Task { [weak self, weak handle] in
            var backoffMs = 600
            for _ in 0 ..< 6 {
                guard let self, let handle else { return }
                if let ccid = handle.callControlId {
                    do {
                        let resolved = try await self.api.resolveByLeg(
                            companyId: company,
                            legCcid: ccid
                        )
                        self.state = CallStateMachine.sessionKnown(
                            self.state,
                            id: id,
                            sessionId: resolved.call_session_id
                        )
                        return
                    } catch is CancellationError {
                        return
                    } catch {
                        // Not ledgered yet (or a blip) — retry below.
                    }
                }
                do {
                    try await Task.sleep(for: .milliseconds(backoffMs))
                } catch {
                    return
                }
                backoffMs = min(backoffMs * 2, 5_000)
            }
            // Allow a fresh attempt if the caller retries a live-call op.
            self?.resolvingLegs.remove(id)
        }
    }

    // MARK: - Zombie hygiene (#195)

    /// #195 F1 — the SDK client died (`.disconnected`): every still-RINGING call
    /// belonged to that client and its per-call phase callback can NEVER fire
    /// again after a rebuild, so nothing else will ever clear it. Drop the
    /// ringing presentation now so no immortal zombie wedges the recovery/wake
    /// gates. State hygiene, not teardown: no BYE, no decline — the server owns
    /// the legs. A ring that waits for its INVITE stays: the next connection
    /// fetches it. (iOS has no held-INVITE concept, so the Android held-invite
    /// reap has no counterpart here.)
    private func reapOnClientDeath() {
        for call in state.calls where call.phase == .ringing && awaitingInvite[call.id] == nil {
            dropRing(call.id)
        }
    }

    /// #195 F2 — one self-terminating sweep while any inbound ring is tracked;
    /// exits on its own once nothing is left, so it can never leak. Each pass
    /// drops rings older than `CallWakePolicy.ringTtlSeconds` (the server ring
    /// window plus grace, so the real leg is already dead). Presentation state
    /// only; never a BYE.
    private func ensureRingTtlSweep() {
        guard ringTtlTask == nil else { return }
        ringTtlTask = Task { [weak self] in
            while true {
                try? await Task.sleep(for: CallWakePolicy.ringTtlSweep)
                guard let self, !self.ringFirstSeen.isEmpty else { break }
                self.reapExpiredRings()
                if self.ringFirstSeen.isEmpty { break }
            }
            self?.ringTtlTask = nil
        }
    }

    private func reapExpiredRings() {
        let current = now()
        let expiredIds: [String] = state.calls.compactMap { call -> String? in
            guard call.direction == .inbound, call.phase == .ringing else { return nil }
            guard let firstSeen = ringFirstSeen[call.id] else { return nil }
            return CallWakePolicy.ringExpired(firstSeen: firstSeen, now: current)
                ? call.id
                : nil
        }
        for id in expiredIds {
            dropRing(id)
        }
        // Prune stray timestamps for ids no longer ringing so the sweep's own
        // liveness check can reach empty.
        let tracked = Set(state.calls.filter { $0.phase == .ringing }.map(\.id))
        ringFirstSeen = ringFirstSeen.filter { tracked.contains($0.key) }
    }

    /// Drop ONE still-RINGING call's local presentation (F1/F2/F5): forget its
    /// handle and side-map entries, then remove it from `calls` through the same
    /// silent-removal path a server-reaped ring takes (the ENDED reducer filters
    /// a ringing call out). The state change drives the CallKit teardown
    /// (`syncCallKit` reports ended) exactly like a real ring death. NEVER ends
    /// the leg — the server owns it (no `handle.end`, no BYE).
    func dropRing(_ id: String) {
        guard state.calls.first(where: { $0.id == id })?.phase == .ringing else { return }
        awaitingInvite.removeValue(forKey: id)
        answerOnInvite.remove(id)
        handles.removeValue(forKey: id)
        sdkPhases.removeValue(forKey: id)
        resolvingLegs.remove(id)
        pendingHold.remove(id)
        ringFirstSeen.removeValue(forKey: id)
        state = CallStateMachine.sdkPhase(state, id: id, phase: .ended, now: now())
    }

    // MARK: - Ops

    /// Place an outbound call. Exactly one origin: an existing thread, a
    /// contact (no thread yet), or raw dialed digits. Gate refusals surface as
    /// `ApiError` BY CODE (usage_cap_reached, subscription_inactive, conflict
    /// "line on another call", validation_failed).
    ///
    /// #213: the SERVER now dials the customer (a real, controllable
    /// Call-Control leg) and rings THIS member's own softphone as the placer
    /// (op) leg — the client NO LONGER dials the customer (that only ever
    /// produced the placer's own WebRTC leg, so a blind transfer's bridge-steal
    /// grabbed the wrong leg and dropped the customer). Authorize returns S; we
    /// register a PENDING PLACEMENT keyed on S and show a "Calling…" chip, then
    /// wait for the op INVITE (an inbound SDK call carrying X-Loonext-Session=S)
    /// which `onIncoming` auto-answers and reconciles into this chip. No dial.
    ///
    /// CallKit is reported at reconcile-time (connectPlacement), not here: the
    /// op leg's SDK UUID — the one the Telnyx SDK keys its CallKit answer/end on
    /// — is unknown until the INVITE lands, and CallKit calls cannot be
    /// re-keyed, so the brief "Calling…" window is in-app-chip only.
    func placeCall(
        displayName: String,
        conversationId: String? = nil,
        contactId: String? = nil,
        to: String? = nil,
        phoneNumberId: String? = nil,
        contactPhoneE164: String? = nil
    ) async throws {
        guard let company = companyId else {
            throw ApiError(
                code: ApiErrorCode.network,
                message: t("shell.callingNotReady"),
                httpStatus: 0
            )
        }
        guard state.liveCalls.count < Self.maxConcurrentCalls else {
            throw ApiError(
                code: ApiErrorCode.conflict,
                message: t("shell.tooManyCalls"),
                httpStatus: 0
            )
        }
        let auth = try await api.authorizeBrowserCall(
            companyId: company,
            conversationId: conversationId,
            contactId: contactId,
            to: to,
            phoneNumberId: phoneNumberId,
            contactPhoneE164: contactPhoneE164
        )
        // Make sure the phone is registered so the op INVITE can reach us (the
        // same registration that makes inbound ring work). No newCall.
        try await ensureConnected()
        try await awaitReady()
        guard let sessionId = auth.call_session_id, !sessionId.isEmpty else {
            // A server that returned no S cannot be correlated to an op INVITE —
            // fail honestly rather than leave a silent dead chip. Mirrors web.
            throw ApiError(
                code: ApiErrorCode.conflict,
                message: t("shell.callStartFailedPleaseRetry"),
                httpStatus: 409
            )
        }
        if recentlyEndedSessions.contains(sessionId) {
            reportUiError(t("contactsTasks.phaseEnded"))
            return
        }
        let peer = (name: displayName.isBlank ? auth.to : displayName, number: auth.to)
        // The call currently holding the audio (if any) — held only when the op
        // leg connects (connectPlacement), never eagerly against a placement
        // that could still time out (#148).
        let previousActiveId = state.activeId
        // A per-placement timeout: if the op INVITE never arrives (server dial
        // failed after the 200, or the ring window lapsed), drop the chip + warn.
        let timeout = Task { [weak self, placementTimeout] in
            try? await Task.sleep(for: placementTimeout)
            guard let self else { return }
            guard self.pendingPlacements[sessionId] != nil else { return }
            self.pendingPlacements.removeValue(forKey: sessionId)
            self.state = CallStateMachine.placementFailed(
                self.state,
                placementId: sessionId,
                message: t("shell.lineUnreachable")
            )
        }
        pendingPlacements[sessionId] = PendingPlacement(
            placementId: sessionId,
            peer: peer,
            previousActiveId: previousActiveId,
            timeout: timeout
        )
        // The synthetic "Calling…" chip. Its id IS S (a server-minted UUID, so a
        // valid CallKit UUID once reconciled); it carries S as the session so a
        // transfer/consult affordance can light immediately. No leg to hold the
        // current active call against yet — the op leg going `.active` demotes
        // it structurally (onPhase), so nothing is held prematurely (#148).
        let snapshot = CallSnapshot(
            id: sessionId,
            direction: .outbound,
            peerName: peer.name,
            peerNumber: peer.number,
            phase: .connecting,
            sessionId: sessionId
        )
        state = CallStateMachine.placing(state, snapshot)
    }

    /// Answer a ringing call; any active call is held first (call waiting). One
    /// that still waits for its INVITE is answered as that lands. Every answer
    /// comes from CallKit, which hears `answerSent` when it is out. False when
    /// there is nothing to answer.
    @discardableResult
    func answer(_ id: String) -> Bool {
        guard state.calls.first(where: { $0.id == id })?.phase == .ringing else { return false }
        watchAnswer(id)
        if awaitingInvite[id] != nil {
            answerOnInvite.insert(id)
            return true
        }
        guard let handle = handles[id] else { return false }
        sendAnswer(handle)
        return true
    }

    private func sendAnswer(_ handle: any SdkCallHandle) {
        if let active = state.activeId, active != handle.id {
            requestHold(active, hold: true)
        }
        // The caller may have hung up in the same instant — the ring's end
        // event clears the call silently.
        handle.answer()
        onEvent?(.answerSent(id: handle.id))
    }

    /// #195 F5 — a failed answer never materializes a live leg. After the bind
    /// deadline the stuck ring is dropped and, only if nothing else is engaged,
    /// the zombie socket rebuilt, so at most ONE call is lost to it. A call that
    /// went active, or is gone, is left alone.
    private func watchAnswer(_ id: String) {
        Task { [weak self, answerTimeout] in
            try? await Task.sleep(for: answerTimeout)
            guard let self, self.state.calls.first(where: { $0.id == id })?.phase == .ringing
            else { return }
            self.forceRecoverAfterAnswerFailure(stuckId: id)
        }
    }

    func onCallSessionEnded(_ sessionId: String) {
        guard !sessionId.isEmpty else { return }
        if !recentlyEndedSessions.contains(sessionId) {
            recentlyEndedSessions.append(sessionId)
            if recentlyEndedSessions.count > Self.recentSessionLimit { recentlyEndedSessions.removeFirst() }
        }
        endCalls(of: sessionId)
        guard let pending = pendingPlacements.removeValue(forKey: sessionId) else { return }
        pending.timeout.cancel()
        state = CallStateMachine.placementFailed(
            state, placementId: pending.placementId, message: t("contactsTasks.phaseEnded")
        )
    }

    /// The server says the customer's call is over. The phone network's own
    /// goodbye is lost when the connection drops mid-call, and this phone then
    /// stayed in a call with nobody.
    private func endCalls(of sessionId: String) {
        for call in state.liveCalls where pendingPlacements[call.id] == nil {
            guard call.sessionId == sessionId || ringSessions[call.id] == sessionId else { continue }
            if call.phase == .ringing { dropRing(call.id) } else { hangup(call.id) }
        }
    }

    /// While a call is up, ask now and then. Both ways of hearing that the other
    /// side hung up need a connection, and a phone can lose that without noticing.
    private func keepCheckingLiveCalls() {
        guard liveCheckTask == nil else { return }
        liveCheckTask = Task { [weak self, liveCheckEvery] in
            while true {
                try? await Task.sleep(for: liveCheckEvery)
                guard let self, self.state.calls.contains(where: { $0.phase == .active || $0.phase == .held })
                else { break }
                await self.checkLiveCalls()
            }
            self?.liveCheckTask = nil
        }
    }

    /// Ask the server whether the calls on this phone are still going. Also for
    /// the moments an update may have been missed: back in the app, back online.
    func checkLiveCalls() async {
        guard let company = companyId else { return }
        for call in state.liveCalls where call.phase == .active || call.phase == .held {
            guard let session = call.sessionId ?? ringSessions[call.id],
                  let live = try? await api.sessionState(companyId: company, sessionId: session),
                  companyId == company, live.state?.hasPrefix("ended_") == true
            else { continue }
            onCallSessionEnded(session)
        }
    }

    /// Decline a ringing call / hang up a live one. Whatever the phone network
    /// answers, or doesn't, the call is over here when this returns.
    func hangup(_ id: String) {
        // #213: cancelling a placement that is still "Calling…" (no op INVITE
        // yet). Its chip id is S and there is no SDK call to hang up; mark S
        // cancelled so the op INVITE, when it arrives, is DECLINED (the DO then
        // drops the server-dialed customer), and clear the pending timer + chip.
        if let pending = pendingPlacements.removeValue(forKey: id) {
            pending.timeout.cancel()
            cancelledPlacements.insert(id)
            state = CallStateMachine.dismissed(state, id: id)
            return
        }
        if awaitingInvite[id] != nil {
            declinedEarly.append(id)
            if declinedEarly.count > Self.recentSessionLimit { declinedEarly.removeFirst() }
            dropRing(id)
            return
        }
        guard let handle = handles[id] else {
            // Already torn down — just clear the chip.
            state = CallStateMachine.dismissed(state, id: id)
            return
        }
        handle.end()
        onPhase(handle, .ended)
    }

    /// Hold or resume one call. Resuming puts another active call on hold.
    func setHeld(_ id: String, held: Bool) {
        guard let call = state.calls.first(where: { $0.id == id }) else { return }
        if held {
            if call.phase == .active { requestHold(id, hold: true) }
        } else if call.phase == .held {
            if let active = state.activeId, active != id {
                requestHold(active, hold: true)
            }
            requestHold(id, hold: false)
        }
    }

    func setMuted(_ id: String, muted: Bool) {
        guard let handle = handles[id] else { return }
        handle.setMuted(muted)
        state = CallStateMachine.muted(state, id: id, muted: muted)
    }

    func dtmf(_ id: String, digit: String) {
        guard let handle = handles[id] else { return }
        handle.dtmf(digit)
    }

    func dismiss(_ id: String) {
        state = CallStateMachine.dismissed(state, id: id)
    }

    /// Command hold/unhold strictly from the SDK's own last-reported phase
    /// (never the reduced state, which demotes calls structurally before the
    /// SDK follows) and never while a command is already in flight — a
    /// doubled command would fight the first.
    private func requestHold(_ id: String, hold: Bool) {
        guard let handle = handles[id], let actual = sdkPhases[id] else { return }
        let eligible = hold ? actual == .active : actual == .held
        guard eligible else { return }
        guard pendingHold.insert(id).inserted else { return }
        if hold {
            handle.hold()
        } else {
            handle.unhold()
        }
    }

    // MARK: - Live-call ops

    func liveFacts(sessionId: String) async throws -> LiveCallFacts {
        try await api.liveFacts(companyId: requireCompany(), sessionId: sessionId)
    }

    func transferTargets(sessionId: String) async throws -> TransferTargets {
        try await api.transferTargets(companyId: requireCompany(), sessionId: sessionId)
    }

    func blindTransfer(sessionId: String, targetUserId: String) async throws -> TransferAck {
        try await api.blindTransfer(
            companyId: requireCompany(),
            sessionId: sessionId,
            targetUserId: targetUserId
        )
    }

    func startConsult(sessionId: String, targetUserId: String, targetName: String) async throws {
        let company = try requireCompany()
        guard let original = state.activeCall, original.sessionId == sessionId, original.phase == .active,
              state.liveCalls.count == 1, consultation == nil else {
            throw ApiError(
                code: ApiErrorCode.conflict,
                message: t("contactsTasks.consultUnavailable"),
                httpStatus: 409,
                messageKey: "contactsTasks.consultUnavailable"
            )
        }
        consultation = Consultation(sessionId: sessionId, originalCallId: original.id, targetName: targetName)
        consultInviteWatchdog = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(28)) } catch { return }
            guard let self, let pending = self.consultation, pending.sessionId == sessionId,
                  pending.senderLegId == nil else { return }
            self.finishConsult(resumeCaller: true)
            self.state = CallStateMachine.error(self.state, self.t("contactsTasks.consultUnavailable"))
        }
        do {
            _ = try await api.startConsult(companyId: company, sessionId: sessionId, targetUserId: targetUserId)
        } catch {
            finishConsult(resumeCaller: true)
            throw error
        }
    }

    func completeConsult() async throws {
        guard let pending = consultation else { return }
        completingConsult = true
        defer { completingConsult = false }
        do {
            _ = try await api.completeConsult(companyId: requireCompany(), sessionId: pending.sessionId)
            finishConsult(resumeCaller: false)
        } catch {
            if let id = pending.senderLegId, handles[id] == nil { finishConsult(resumeCaller: true) }
            throw error
        }
    }

    func cancelConsult() async throws {
        guard let pending = consultation else { return }
        _ = try await api.cancelConsult(companyId: requireCompany(), sessionId: pending.sessionId)
        finishConsult(resumeCaller: true)
    }

    private func finishConsult(resumeCaller: Bool) {
        guard let pending = consultation else { return }
        consultInviteWatchdog?.cancel()
        consultInviteWatchdog = nil
        consultation = nil
        if resumeCaller {
            if pendingHold.contains(pending.originalCallId) { resumeAfterConsult = pending.originalCallId }
            else { requestHold(pending.originalCallId, hold: false) }
        }
    }

    /// Push-to-wake part 2: ensure the softphone is registered, then ask the
    /// server to re-ring THIS member for the still-ringing call. A conflict
    /// (already answered/ended — someone beat us) or not_found (the push aged
    /// out) is SILENT by contract; anything else propagates so the caller can
    /// retry.
    @discardableResult
    func onIncomingCallPush(sessionId: String, transferId: String? = nil) async throws -> RingAck? {
        let company = try requireCompany()
        do {
            guard !hasEngagedCall() else { return nil }
            if transferId == nil {
                let live = try await api.sessionState(companyId: company, sessionId: sessionId)
                guard live.state == "ringing", companyId == company else { return nil }
            }
            try await ensureConnected()
            try await awaitReady()
            let ack = try await requestRingMe(company: company, sessionId: sessionId, transferId: transferId)
            if ack?.rang == false, ack?.reason == "recent_leg" {
                try await Task.sleep(for: .seconds(4))
                return try await requestRingMe(company: company, sessionId: sessionId, transferId: transferId)
            }
            return ack
        } catch let error as ApiError
            where error.code == ApiErrorCode.conflict || error.code == ApiErrorCode.notFound {
            return nil
        }
    }

    private func requestRingMe(company: String, sessionId: String, transferId: String?) async throws -> RingAck? {
        guard companyId == company, !hasEngagedCall() else { return nil }
        let ack = try await api.ringMe(companyId: company, sessionId: sessionId, noLocalLeg: true, transferId: transferId)
        onRingMeSent?(sessionId)
        return ack
    }

    func hasEngagedCall() -> Bool {
        if !ringFirstSeen.isEmpty { reapExpiredRings() }
        return state.anyEngaged
    }

    func setAudioRoute(_ route: AudioRoute) {
        sdk.setAudioRoute(route)
    }

    private func requireCompany() throws -> String {
        guard let companyId else {
            throw ApiError(
                code: ApiErrorCode.network,
                message: t("shell.callingNotReady"),
                httpStatus: 0
            )
        }
        return companyId
    }
}

/// #212 caller-id — the trusted custom SIP headers the ring server stamps on the
/// INVITE. The Telnyx-rewritten INVITE `from` is a connection-owned number (the
/// business number) for WebRTC legs, NOT the caller, so these headers carry the
/// real caller. A Swift port of the Android `TelecomCallReducer` header
/// discipline; read case-insensitively and forward-compatibly (the name header
/// is absent until the server stamps it, per #211).
///
/// The iOS Telnyx SDK exposes them as `Call.inviteCustomHeaders: [String:String]?`
/// (a name-keyed dictionary), so the resolution runs at the SDK boundary
/// (`TelnyxSdkClient.trackIncoming`) before the `SdkEvent.incoming` fires — the
/// core then presents the already-preferred caller.
enum CallerHeaders {
    static let callerHeader = "X-Loonext-Caller"
    static let callerNameHeader = "X-Loonext-Caller-Name"

    /// #213 correlation — the server session `X-Loonext-Session` (= S) stamped on
    /// every member ring dial AND on the outbound placer (op) dial. The mirror of
    /// Android's `TelecomCallReducer.HEADER_NAME` / `correlateInvite`. The core
    /// matches this against its pending placements: a hit is THIS member's own
    /// server-dialed op leg (auto-answer it), anything else is a genuine inbound
    /// ring resolved the existing way.
    static let sessionHeader = "X-Loonext-Session"
    static let legHeader = "X-Loonext-Leg"

    static func legKind(from headers: [String: String]?) -> String? {
        value(headers, named: legHeader)
    }

    /// The server session off `X-Loonext-Session`, or nil when absent/blank.
    /// Case-insensitive, forward-compatible — same discipline as `caller`.
    static func session(from headers: [String: String]?) -> String? {
        value(headers, named: sessionHeader)
    }

    /// The real caller's E.164 off `X-Loonext-Caller`, or nil when absent/blank.
    static func caller(from headers: [String: String]?) -> String? {
        value(headers, named: callerHeader)
    }

    /// The caller display name off `X-Loonext-Caller-Name`, or nil.
    static func callerName(from headers: [String: String]?) -> String? {
        value(headers, named: callerNameHeader)
    }

    /// #212 caller-id precedence — prefer the trusted headers over the
    /// Telnyx-rewritten INVITE `from`/CNAM, matching the Android `onIncoming`
    /// resolution. When the caller header is present the INVITE name is the
    /// business number's CNAM and is deliberately dropped; the INVITE values are
    /// used only for a header-less leg (older server, or an anonymous/CLIR
    /// caller the server sends no header for).
    static func resolve(
        headers: [String: String]?,
        inviteNumber: String?,
        inviteName: String?
    ) -> (number: String?, name: String?) {
        let headerCaller = caller(from: headers)
        let headerName = callerName(from: headers)
        let number = headerCaller ?? inviteNumber
        let name = headerName ?? (headerCaller == nil ? inviteName : nil)
        return (number, name)
    }

    /// Case-insensitive header lookup returning the first non-blank value (the
    /// raw value, untrimmed — mirrors Android's `takeIf { isNotBlank() }`).
    private static func value(_ headers: [String: String]?, named: String) -> String? {
        guard let headers else { return nil }
        for (key, raw) in headers where key.caseInsensitiveCompare(named) == .orderedSame {
            if !raw.trimmingCharacters(in: .whitespaces).isEmpty { return raw }
        }
        return nil
    }
}
