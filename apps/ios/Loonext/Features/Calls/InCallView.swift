import AVFAudio
import Combine
import SwiftUI
import AVKit

/// The live-call surface: identity + duration, hold/mute/route/DTMF, blind
/// transfer with honest busy flags, add-note (opens the conversation), and the
/// swap to a held call. It shows what the iPhone's calling system holds and adds
/// what that has no buttons for; a ring, a second one too, is the system's own.
/// Presented full-screen by `CallsOverlay` above the shell.
/// Paper & Olive reskin per specs 26/32 (in-call), 05 (transfer):
/// deep-inset canvas, ringed avatar, paper control circles with 10.5pt
/// labels, warm-brick End-call pill.
@MainActor
struct InCallView: View {
    let manager: CallsManager
    let service: CallsService
    let graph: AppGraph
    let companyId: String
    let userId: String
    /// They may write down what the customer asks for.
    let canWrite: Bool
    let openConversation: (String) -> Void
    let openWork: (_ conversationId: String) -> Void
    let openTask: @MainActor (String) -> Void
    let onClose: @MainActor () -> Void
    /// A call to draw without one going on, for pictures and the accessibility
    /// audit.
    var pictured: SoftphoneSnapshot?
    var picturedWork: CallFacts?

    /// What is open for whoever is on the line, once it is known whose call it is.
    @State private var work: CallFacts?
    @State private var newTask: NewTaskContext?
    /// Goes up when they made a task, which then stands here.
    @State private var made = 0
    @State private var dtmfOpen = false
    @State private var transferOpen = false
    @State private var transferSessionId: String?
    /// The route the OS says we are on. It owns routing — the picker in this
    /// same bar, a headset being plugged in, or CarPlay can all change it — so
    /// the old standalone bool went stale and lit the wrong button.
    @State private var routeIsSpeaker = false
    /// Whether there is more to choose from than the earpiece and the speaker.
    @State private var hasOtherRoute = false
    /// A tap holds an OPTIMISTIC choice only until the OS confirms or reverts,
    /// the same shape as Android's pendingRoute.
    @State private var speakerPending: Bool?
    @State private var conversationId: String?
    /// #516: the lookup below ran its four attempts and found nothing. Kept
    /// apart from `conversationId == nil` so the Note control can tell "still
    /// looking" from "looked, and there is nothing".
    @State private var noteLookupGaveUp = false
    /// #211: whether the server can actually address this call. A successful
    /// live read is the proof; a session id alone is not. An outbound call that
    /// fell to the legacy webhook path still carries a session id but has no
    /// live record behind it, so transferring it would fail after the tap.
    @State private var serverAddressable = false

    /// #180: in landscape / square viewports the vertical size class is compact
    /// — collapse the identity block's rhythm so the controls and End-call pill
    /// stay on screen (and the scroll backstop guarantees reachability below).
    @Environment(\.verticalSizeClass) private var vSizeClass
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    @Environment(\.workspaceZone) private var workspaceZone

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var compactHeight: Bool { vSizeClass == .compact }
    private var snapshot: SoftphoneSnapshot { pictured ?? manager.state }

    private var featured: CallSnapshot? {
        snapshot.activeCall
            ?? answeredCalls.first
            ?? snapshot.calls.last { $0.phase != .ringing }
    }

    private var answeredCalls: [CallSnapshot] {
        snapshot.liveCalls.filter { $0.phase != .ringing }
    }

    /// Held calls to swap back to.
    private var otherCalls: [CallSnapshot] {
        answeredCalls.filter { $0.id != featured?.id && $0.id != manager.consultation?.originalCallId }
    }

    var body: some View {
        // #180: what the call is about takes what the buttons leave, and scrolls
        // only when it can't get smaller. Only a phone on its side is too low to
        // keep all the buttons in place. There End still stays.
        VStack(spacing: 0) {
            topBar
            if compactHeight {
                ScrollView {
                    details(showsFace: true)
                    workCard()
                    controls
                }
            } else {
                // The circle gives way first, then the large clock. The buttons never do.
                ViewThatFits(in: .vertical) {
                    about(showsFace: !textSize.isAccessibilitySize)
                    about()
                    about(isBrief: true)
                    // What is booked may scroll. "New task" stays in sight.
                    VStack(spacing: 0) {
                        ScrollView {
                            details(isBrief: true)
                            workCard(offersTask: false)
                        }
                        workCard(showsLine: false)
                    }
                }
                .frame(maxHeight: .infinity, alignment: .top)
                controls
            }
            endCallBar
                .padding(.top, 12)
                .padding(.bottom, compactHeight ? 8 : 16)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(BrandColor.insetDeep.ignoresSafeArea())
        .onAppear {
            routeIsSpeaker = currentRouteIsSpeaker()
            hasOtherRoute = otherRouteIsConnected()
        }
        // The OS spoke: confirm, or revert a request it never honoured. This
        // also catches route changes nobody asked for here, such as plugging in
        // a headset or the picker in this same bar.
        .onReceive(
            NotificationCenter.default.publisher(
                for: AVAudioSession.routeChangeNotification
            )
        ) { _ in
            routeIsSpeaker = currentRouteIsSpeaker()
            hasOtherRoute = otherRouteIsConnected()
            speakerPending = nil
        }
        // A request the OS never answered: drop the optimism rather than keep a
        // lit button that is lying about where the sound is going.
        .task(id: speakerPending) {
            guard speakerPending != nil else { return }
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled { speakerPending = nil }
        }
        .task(id: answeredCalls.isEmpty) {
            if answeredCalls.isEmpty {
                // A brief beat so "Call ended" registers, then close.
                try? await Task.sleep(for: .milliseconds(400))
                if !Task.isCancelled { onClose() }
            }
        }
        // The notes deep-link AND the transfer gate: one live read answers both.
        // Brief retries because the live record can land a beat after the SDK
        // reports the call active (the same reasoning as Android's retry loop).
        .task(id: featured?.sessionId) {
            conversationId = nil
            serverAddressable = false
            noteLookupGaveUp = false
            guard let session = featured?.sessionId else { return }
            if pictured != nil {
                conversationId = session
                serverAddressable = true
                return
            }
            for attempt in 0 ..< 4 {
                if let facts = try? await manager.liveFacts(sessionId: session) {
                    conversationId = facts.conversation_id
                    serverAddressable = true
                    return
                }
                if Task.isCancelled { return }
                if attempt < 3 { try? await Task.sleep(for: .milliseconds(1_200)) }
            }
            noteLookupGaveUp = true
        }
        .task(id: "\(conversationId ?? "") \(made)") {
            guard let conversationId else { return work = nil }
            await readWork(conversationId)
        }
        .newTaskSheet($newTask, graph: graph, companyId: companyId) { _ in made += 1 }
        .sheet(isPresented: $dtmfOpen) {
            if let featured {
                DtmfSheet { digit in manager.dtmf(featured.id, digit: digit) }
            }
        }
        .sheet(isPresented: $transferOpen, onDismiss: { transferSessionId = nil }) {
            if let session = transferSessionId {
                TransferSheet(
                    manager: manager,
                    service: service,
                    companyId: companyId,
                    sessionId: session
                )
            }
        }
    }

    private var topBar: some View {
        HStack {
            PaperIconButton(
                systemImage: "chevron.down",
                label: t("contactsTasks.hideCallScreen"),
                action: onClose
            )
            Spacer()
            if hasOtherRoute {
                // The iPhone's own list of what sound can go to.
                AudioRoutePicker()
                    .frame(width: 44, height: 44)
                    .background(BrandColor.paper, in: Circle())
            }
        }
        .padding(.horizontal, 22)
        .padding(.top, 8)
    }

    /// Who is on the line, and above the buttons what they have booked.
    private func about(showsFace: Bool = false, isBrief: Bool = false) -> some View {
        VStack(spacing: 0) {
            details(showsFace: showsFace, isBrief: isBrief)
            Spacer(minLength: 0)
            workCard()
        }
    }

    /// While a teammate is asked first, the call on top isn't the customer's.
    @ViewBuilder
    private func workCard(showsLine: Bool = true, offersTask: Bool = true) -> some View {
        if let work, let featured, let conversationId, manager.consultation == nil {
            let line = showsLine
                ? CallWorkLine(work, me: userId, clock: TaskClock(in: workspaceZone), locale: appLocale)
                : nil
            let offersTask = offersTask && canWrite
            if line != nil || offersTask {
                CallWorkCard(
                    line: line,
                    offersTask: offersTask,
                    onNewTask: { makeTask(of: featured, in: conversationId) },
                    onOpen: { open($0, in: conversationId) }
                )
                .padding(.horizontal, 22)
                .padding(.top, 12)
            }
        }
    }

    /// The conversation lists them all, where there is more than one.
    private func open(_ line: CallWorkLine, in conversationId: String) {
        if line.hasMore { openWork(conversationId) } else { openTask(line.taskId) }
    }

    private func makeTask(of call: CallSnapshot, in conversationId: String) {
        guard let session = call.sessionId else { return }
        newTask = .thisCall(session, from: call.peerName, conversationId: conversationId)
    }

    /// A call outlasts a weak signal, so it is read again rather than asked about.
    private func readWork(_ conversationId: String) async {
        if let picturedWork { work = picturedWork }
        guard pictured == nil else { return }
        while !Task.isCancelled {
            if let read = await CallFacts.read(graph.api, companyId: companyId, conversationId: conversationId) {
                work = read
                return
            }
            try? await Task.sleep(for: .seconds(4))
        }
    }

    /// Who is on the line, and the calls on hold.
    private func details(showsFace: Bool = false, isBrief: Bool = false) -> some View {
        VStack(spacing: 0) {
            Spacer().frame(height: 8)

            if let featured {
                if showsFace {
                    callerCircle(featured.peerName)
                    Spacer().frame(height: 10)
                }
                let numberIsName = !featured.peerNumber.isEmpty
                    && (featured.peerName == featured.peerNumber || featured.peerName == formatPhone(featured.peerNumber))
                Group {
                    if numberIsName {
                        CopyablePhoneNumber(number: featured.peerNumber, label: featured.peerName, minimumHeight: 44)
                    } else {
                        Text(featured.peerName).kerning(-0.26)
                    }
                }
                    .font(.display(26))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.center)
                    // Large already. Any larger, a name takes the buttons' room.
                    .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                    .padding(.horizontal, 22)
                let hasNumber = !featured.peerNumber.isEmpty && !numberIsName
                let isOneLine = isBrief && !textSize.isAccessibilitySize
                let layout = isOneLine ? AnyLayout(HStackLayout(spacing: 12)) : AnyLayout(VStackLayout(spacing: 0))
                layout {
                    if hasNumber {
                        CopyablePhoneNumber(number: featured.peerNumber, minimumHeight: 44)
                            .font(.golos(12.5))
                            .foregroundStyle(BrandColor.muted600)
                            .dynamicTypeSize(...DynamicTypeSize.accessibility3)
                    }
                    CallPhaseLine(call: featured, isBrief: isBrief)
                }
                // The room to press the number lies partly under the name.
                .padding(.top, hasNumber ? -8 : 8)
            }

            Spacer().frame(height: 12)
            if let error = snapshot.error {
                Text(error)
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted500)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
            }

            if !otherCalls.isEmpty {
                Spacer().frame(height: 16)
                VStack(spacing: 8) {
                    ForEach(otherCalls) { other in
                        OtherCallRow(call: other, manager: manager)
                    }
                }
                .padding(.horizontal, 22)
            }

            if let consultation = manager.consultation {
                ConsultActions(
                    consultation: consultation,
                    senderConnected: featured?.id == consultation.senderLegId && featured?.phase == .active,
                    manager: manager
                )
                .padding(.horizontal, 22)
                .padding(.top, 16)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func callerCircle(_ name: String) -> some View {
        let size: CGFloat = 76
        return ZStack {
            Circle()
                .stroke(BrandColor.lime.opacity(0.55), lineWidth: 2)
                .frame(width: size + 18, height: size + 18)
            Circle()
                .stroke(
                    BrandColor.ink.opacity(0.2),
                    style: StrokeStyle(lineWidth: 2, dash: [2, 5])
                )
                .frame(width: size + 36, height: size + 36)
            InitialsAvatar(name: name, size: size)
        }
        .frame(height: size + 38)
    }

    @ViewBuilder
    private var controls: some View {
        if let featured {
            controls(for: featured)
                .padding(.top, 16)
                .padding(.bottom, 10)
        }
    }

    /// The warm-brick full-width End-call pill (specs 26/32).
    private var endCallBar: some View {
        Button {
            Haptics.reject()
            if let featured { manager.hangup(featured.id) }
        } label: {
            HStack(spacing: 10) {
                Text(t("contactsTasks.endCall"))
                    .font(.golos(15, weight: .semibold))
                Spacer()
                Image(systemName: "phone.down")
                    .font(.scaled(19, weight: .medium, inside: 44))
                    .frame(width: 44, height: 44)
                    .background(BrandColor.destructive.opacity(0.12), in: Circle())
            }
            .foregroundStyle(BrandColor.destructive)
            .padding(.leading, 24)
            .padding(.trailing, 8)
            .padding(.vertical, 8)
            .background(BrandColor.destructiveContainer, in: Capsule())
        }
        .buttonStyle(.plain)
        .disabled(featured == nil)
        .accessibilityLabel(t("contactsTasks.hangUp"))
        .padding(.horizontal, 22)
    }

    @ViewBuilder
    private func controls(for featured: CallSnapshot) -> some View {
        VStack(spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                ControlToggle(
                    on: featured.muted,
                    systemImage: featured.muted ? "mic.slash" : "mic",
                    label: featured.muted ? t("contactsTasks.unmute") : t("contactsTasks.mute"),
                    title: featured.muted ? t("contactsTasks.unmute") : t("contactsTasks.mute")
                ) {
                    manager.setMuted(featured.id, muted: !featured.muted)
                }
                .frame(maxWidth: .infinity)
                ControlToggle(
                    on: false,
                    systemImage: "circle.grid.3x3",
                    label: t("contactsTasks.keypad"),
                    title: t("contactsTasks.keypad"),
                    enabled: featured.phase == .active
                ) {
                    dtmfOpen = true
                }
                .frame(maxWidth: .infinity)
                ControlToggle(
                    on: featured.phase == .held,
                    systemImage: featured.phase == .held ? "play" : "pause",
                    label: featured.phase == .held ? t("contactsTasks.resume") : t("contactsTasks.hold"),
                    title: featured.phase == .held ? t("contactsTasks.resume") : t("contactsTasks.hold")
                ) {
                    manager.toggleHold(featured.id)
                }
                .frame(maxWidth: .infinity)
            }
            HStack(alignment: .top, spacing: 12) {
                ControlToggle(
                    on: false,
                    systemImage: "arrow.left.arrow.right",
                    label: t("contactsTasks.transfer"),
                    title: t("contactsTasks.transfer"),
                    // Transfer needs the CUSTOMER session — resolved via
                    // by-leg for inbound answers — AND a live record the server
                    // can address; disabled until both land.
                    enabled: manager.consultation == nil && serverAddressable && featured.phase == .active
                ) {
                    transferSessionId = featured.sessionId
                    transferOpen = true
                }
                .frame(maxWidth: .infinity)
                ControlToggle(
                    on: false,
                    systemImage: "text.bubble",
                    label: t("contactsTasks.addNoteAction"),
                    title: t(noteControlKey(
                        linked: conversationId != nil,
                        resolving: conversationId == nil && !noteLookupGaveUp
                    )),
                    enabled: conversationId != nil
                ) {
                    if let conversationId { openConversation(conversationId) }
                }
                .frame(maxWidth: .infinity)
                ControlToggle(
                    on: speakerPending ?? routeIsSpeaker,
                    systemImage: "speaker.wave.2",
                    label: t("contactsTasks.speaker"),
                    title: t("contactsTasks.speaker")
                ) {
                    let next = !(speakerPending ?? routeIsSpeaker)
                    speakerPending = next
                    manager.setAudioRoute(next ? .speaker : .earpiece)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(.horizontal, 24)
    }
}

/// One round in-call control: 60pt paper circle, outline icon, 10.5pt Golos
/// label beneath. Active state inverts to ink (specs 26/32).
private struct ControlToggle: View {
    let on: Bool
    let systemImage: String
    let label: String
    var title: String? = nil
    var enabled = true
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.scaled(20, weight: .regular, inside: 60))
                    .foregroundStyle(on ? BrandColor.paper : BrandColor.ink)
                    .frame(width: 60, height: 60)
                    .background(
                        on ? BrandColor.ink : BrandColor.paper,
                        in: Circle()
                    )
                    .opacity(enabled ? 1 : 0.4)
                if let title {
                    Text(title)
                        .font(.golos(10.5, weight: on ? .bold : .semibold))
                        .foregroundStyle(on ? BrandColor.ink : BrandColor.muted700)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
            }
            // Larger than this, the words run into each other.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel(label)
        // Announce the on/off state (e.g. "Speaker, selected") — the toggle was
        // otherwise a silent icon flip for VoiceOver.
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// "Incoming call" / "Calling…" / live timer / "On hold" / "Call ended".
struct CallPhaseLine: View {
    let call: CallSnapshot
    /// A low screen: a small clock, and nothing beside it.
    var isBrief = false

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        VStack(spacing: 4) {
            // With large words, or little room, the running clock says it alone.
            if call.phase != .active || call.activeSince == nil || !(isBrief || textSize.isAccessibilitySize) {
                CallPhaseBadge(phase: call.phase)
            }
            if call.phase == .active, let anchor = call.activeSince {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(formatTimer(
                        elapsedMs: Int(context.date.timeIntervalSince(anchor) * 1000)
                    ))
                    .font(.golos(isBrief ? 20 : 48, weight: .regular))
                    .foregroundStyle(BrandColor.ink)
                    .monospacedDigit()
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
            }
        }
    }
}

/// A held line to swap to.
private struct OtherCallRow: View {
    let call: CallSnapshot
    let manager: CallsManager

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let largeText = textSize.isAccessibilitySize
        let layout = largeText
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(spacing: 10))
        layout {
            VStack(alignment: .leading, spacing: 2) {
                Text(call.peerName)
                    .font(.golos(13.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                CallPhaseBadge(phase: call.phase)
            }
            if !largeText { Spacer(minLength: 0) }
            if call.phase == .held {
                Button {
                    Haptics.tap()
                    manager.toggleHold(call.id)
                } label: {
                    Text(t("contactsTasks.swap"))
                        .frame(maxWidth: largeText ? .infinity : nil)
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .frame(maxWidth: largeText ? .infinity : nil, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, 12)
        .background(
            BrandColor.paper,
            in: RoundedRectangle(cornerRadius: 18, style: .continuous)
        )
    }
}

/// In-call DTMF keypad for IVR navigation — digits send immediately.
private struct DtmfSheet: View {
    let onDigit: (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var sent = ""

    private let rows: [[String]] = [
        ["1", "2", "3"],
        ["4", "5", "6"],
        ["7", "8", "9"],
        ["*", "0", "#"],
    ]

    var body: some View {
        VStack(spacing: 10) {
            Text(sent.isEmpty ? AppStrings.translate(appLocale, "contactsTasks.keypad") : sent)
                .font(.golos(22, weight: .semibold))
                .foregroundStyle(sent.isEmpty ? BrandColor.muted400 : BrandColor.ink)
                .padding(.vertical, 12)
                .monospacedDigit()
            ForEach(rows, id: \.self) { row in
                HStack(spacing: 24) {
                    ForEach(row, id: \.self) { key in
                        Button {
                            Haptics.tap()
                            sent += key
                            onDigit(key)
                        } label: {
                            Text(key)
                                .font(.golos(22, weight: .semibold))
                                .foregroundStyle(BrandColor.ink)
                                .frame(width: 60, height: 60)
                                .background(BrandColor.paper, in: Circle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            Spacer(minLength: 16)
        }
        .padding(.horizontal, 24)
        .padding(.top, 16)
        .presentationDetents([.medium])
        .presentationBackground(BrandColor.canvas)
    }
}

private struct ConsultActions: View {
    let consultation: Consultation
    let senderConnected: Bool
    let manager: CallsManager

    @Environment(\.appLocale) private var appLocale
    @State private var pending = false
    @State private var errorText: String?

    var body: some View {
        PaperCard {
            VStack(alignment: .leading, spacing: 8) {
                Text(AppStrings.translate(appLocale, "contactsTasks.consultingWith", ["who": consultation.targetName]))
                    .font(.golos(13, weight: .semibold))
                if let errorText { Text(errorText).font(.golos(11)).foregroundStyle(BrandColor.muted500) }
                WrappingRows(spacing: 8) {
                    Button(AppStrings.translate(appLocale, "contactsTasks.backToCaller")) { settle(complete: false) }
                        .buttonStyle(.secondary)
                        .disabled(pending)
                    Button(AppStrings.translate(appLocale, "contactsTasks.handOver")) { settle(complete: true) }
                        .buttonStyle(.secondary)
                        .disabled(pending || !senderConnected)
                }
                .font(.golos(12, weight: .semibold))
            }
            .padding(12)
        }
    }

    private func settle(complete: Bool) {
        pending = true
        errorText = nil
        Task {
            defer { pending = false }
            do {
                if complete { try await manager.completeConsult() }
                else { try await manager.cancelConsult() }
            } catch {
                errorText = error.userMessage
            }
        }
    }
}

private struct TransferSheet: View {
    let manager: CallsManager
    let service: CallsService
    let companyId: String
    let sessionId: String

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private struct Row: Identifiable {
        let id: String
        let name: String
        let busy: Bool
        let hasPushChannel: Bool?
    }

    @State private var state: LoadState<[Row]> = .loading
    @State private var transferring = false
    @State private var errorText: String?
    @State private var reloadKey = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(t("contactsTasks.transferThisCall"))
                    .font(.display(21))
                    .foregroundStyle(BrandColor.ink)
                Text(t("contactsTasks.transferHoldNote"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted500)
            }
            .padding(.top, 20)

            switch state {
            case .loading:
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .padding(.vertical, 24)
            case .failed(let message):
                LoadError(message: message, variant: .inline) { reloadKey += 1 }
                    .padding(.vertical, 12)
            case .ready(let rows):
                if rows.isEmpty {
                    Text(t("contactsTasks.noTeammatesAvailable"))
                        .font(.golos(12.5))
                        .foregroundStyle(BrandColor.muted500)
                        .padding(.vertical, 24)
                } else {
                    ScrollView {
                        PaperCard {
                            ForEach(rows) { row in
                                transferRow(row)
                                if row.id != rows.last?.id {
                                    RowDivider().padding(.leading, 66)
                                }
                            }
                        }
                    }
                }
            }

            if let errorText {
                Text(errorText)
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted500)
            }
            Text(t("contactsTasks.directTransferNote"))
                .font(.golos(11))
                .foregroundStyle(BrandColor.muted300)
                .frame(maxWidth: .infinity)
                .multilineTextAlignment(.center)
            Spacer(minLength: 16)
        }
        .padding(.horizontal, 20)
        .presentationDetents([.medium, .large])
        .presentationBackground(BrandColor.canvas)
        .task(id: "\(sessionId)|\(reloadKey)") { await reload() }
    }

    @ViewBuilder
    private func transferRow(_ row: Row) -> some View {
        let actionLayout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .trailing, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 11) {
                InitialsAvatar(name: row.name, size: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text(row.name)
                        .font(.golos(13.5, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                    HStack(spacing: 5) {
                        Circle()
                            .fill(row.busy ? BrandColor.muted300 : BrandColor.lime)
                            .frame(width: 6, height: 6)
                        Text(row.busy ? t("contactsTasks.onACall") : t("contactsTasks.available"))
                            .font(.golos(11, weight: row.busy ? .regular : .semibold))
                            .foregroundStyle(row.busy ? BrandColor.muted500 : BrandColor.olive)
                    }
                    if let available = row.hasPushChannel {
                        Text(available ? t("contactsTasks.transferAlertsAvailable") : t("contactsTasks.transferNoAlerts"))
                            .font(.golos(11))
                            .foregroundStyle(BrandColor.muted500)
                    }
                }
            }
            actionLayout {
                Button {
                    transfer(to: row, talkFirst: false)
                } label: {
                    Text(t("contactsTasks.transfer"))
                        .font(.golos(11.5, weight: .semibold))
                        .foregroundStyle(BrandColor.paper)
                        .padding(.horizontal, 15)
                        .frame(minHeight: 44)
                        .background(BrandColor.ink, in: Capsule())
                }
                .buttonStyle(.plain)
                Button {
                    transfer(to: row, talkFirst: true)
                } label: {
                    Text(t("contactsTasks.talkFirst"))
                }
                .buttonStyle(.secondary)
                .controlSize(.large)
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
            .disabled(row.busy || transferring)
            .opacity(row.busy || transferring ? 0.45 : 1)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 13)
    }

    private func reload() async {
        state = .loading
        errorText = nil
        do {
            let targets = try await manager.transferTargets(sessionId: sessionId).targets
            let members = try await service.members(companyId: companyId).data
            let names = Dictionary(
                members.map { ($0.user_id, $0.display_name) },
                uniquingKeysWith: { first, _ in first }
            )
            state = .ready(targets.map { target in
                Row(
                    id: target.user_id,
                    name: {
                        let name = names[target.user_id] ?? ""
                        return name.isBlank ? t("contactsTasks.teammate") : name
                    }(),
                    busy: target.busy,
                    hasPushChannel: target.has_push_channel
                )
            })
        } catch {
            state = .failed(error.userMessage)
        }
    }

    private func transfer(to row: Row, talkFirst: Bool) {
        Haptics.confirm()
        transferring = true
        errorText = nil
        Task {
            defer { transferring = false }
            do {
                if talkFirst {
                    try await manager.startConsult(sessionId: sessionId, targetUserId: row.id, targetName: row.name)
                } else {
                    _ = try await manager.blindTransfer(sessionId: sessionId, targetUserId: row.id)
                }
                dismiss()
            } catch {
                errorText = error.userMessage
            }
        }
    }
}

/// Whether sound is currently coming out of the loudspeaker. Read from the
/// session rather than remembered, because the OS is the one that decides.
@MainActor
private func currentRouteIsSpeaker() -> Bool {
    AVAudioSession.sharedInstance().currentRoute.outputs
        .contains { $0.portType == .builtInSpeaker }
}

/// Whether a headset or a car is connected. With only the phone itself, the
/// Speaker button already says all there is to choose.
@MainActor
private func otherRouteIsConnected() -> Bool {
    let others: Set<AVAudioSession.Port> = [.bluetoothHFP, .bluetoothLE, .bluetoothA2DP, .carAudio]
    let session = AVAudioSession.sharedInstance()
    return session.currentRoute.outputs.contains { others.contains($0.portType) }
        || (session.availableInputs ?? []).contains { others.contains($0.portType) }
}

/// System audio-route picker (AirPods / Bluetooth / CarPlay) — routing is
/// OS-owned on iOS; this is the honest native control for it.
private struct AudioRoutePicker: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let view = AVRoutePickerView()
        view.prioritizesVideoDevices = false
        return view
    }

    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {}
}

#if DEBUG
// MARK: - Fixtures

/// What a pictured call is doing.
enum PicturedCall { case alone, withOneOnHold, muted, onHold }

/// A call that has been going on for a while.
func callsFixture(_ pictured: PicturedCall) -> SoftphoneSnapshot {
    func call(_ id: String, _ name: String, _ number: String, _ phase: CallPhase) -> CallSnapshot {
        CallSnapshot(
            id: id,
            direction: .inbound,
            peerName: name,
            peerNumber: number,
            phase: phase,
            muted: pictured == .muted,
            sessionId: id,
            activeSince: phase == .active ? Date().addingTimeInterval(-272) : nil
        )
    }
    let first = call("a", "Dana Whitcomb", "+14155550134", pictured == .onHold ? .held : .active)
    let second = call("b", "Marta Reyes", "+14155550187", .held)
    return SoftphoneSnapshot(
        status: .ready,
        calls: pictured == .withOneOnHold ? [first, second] : [first],
        activeId: pictured == .onHold ? nil : "a"
    )
}

/// The screen people see during a call, for the preview, the pictures and the
/// #238 accessibility audit.
@MainActor
func inCallFixture(_ pictured: PicturedCall, work: CallFacts = .fixture(.visit)) -> some View {
    let graph = AppGraph()
    return InCallView(
        manager: CallsManager.get(graph: graph),
        service: CallsService(api: graph.api),
        graph: graph,
        companyId: "co-preview",
        userId: "user-1",
        canWrite: true,
        openConversation: { _ in },
        openWork: { _ in },
        openTask: { _ in },
        onClose: {},
        pictured: callsFixture(pictured),
        picturedWork: work
    )
}

#Preview("In a call") { inCallFixture(.withOneOnHold) }

#Preview("In a call, on its side") { inCallFixture(.withOneOnHold).frame(width: 740, height: 360) }

#Preview("In a call, square") { inCallFixture(.withOneOnHold).frame(width: 400, height: 400) }
#endif
