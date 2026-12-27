import AVFAudio
import Combine
import SwiftUI
import AVKit

/// The live-call surface: identity + duration, hold/mute/route/DTMF, blind
/// transfer with honest busy flags, add-note (opens the conversation), and
/// call-waiting (answer the 2nd holds the 1st; the core auto-declines a 3rd).
/// Presented full-screen by `CallsOverlay` above the shell.
/// Paper & Olive reskin per specs 26/32 (in-call), 04 (ring), 05 (transfer):
/// deep-inset canvas, ringed avatar, paper control circles with 10.5pt
/// labels, warm-brick End-call pill, lime Answer.
@MainActor
struct InCallView: View {
    let manager: CallsManager
    let service: CallsService
    let companyId: String
    let openConversation: (String) -> Void
    let onClose: @MainActor () -> Void

    @State private var dtmfOpen = false
    @State private var transferOpen = false
    @State private var transferSessionId: String?
    /// The route the OS says we are on. It owns routing — the picker in this
    /// same bar, a headset being plugged in, or CarPlay can all change it — so
    /// the old standalone bool went stale and lit the wrong button.
    @State private var routeIsSpeaker = false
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

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var compactHeight: Bool { vSizeClass == .compact }
    private var avatarSize: CGFloat { compactHeight ? 76 : 112 }
    private var avatarRingInner: CGFloat { compactHeight ? 94 : 130 }
    private var avatarRingOuter: CGFloat { compactHeight ? 110 : 150 }
    private var avatarBlockHeight: CGFloat { compactHeight ? 112 : 152 }

    private var snapshot: SoftphoneSnapshot { manager.state }

    private var featured: CallSnapshot? {
        snapshot.activeCall
            ?? snapshot.liveCalls.first { $0.phase != .ringing }
            ?? snapshot.liveCalls.first
            ?? snapshot.calls.last
    }

    var body: some View {
        // #180: the live-call surface fills the viewport and distributes its
        // rhythm on tall screens, but scrolls the instant the fixed content
        // (avatar, controls, End-call pill, Hide) can't fit — so no control is
        // ever stranded on a short/square viewport.
        GeometryReader { proxy in
            ScrollView {
                callColumn
                    .frame(maxWidth: .infinity, minHeight: proxy.size.height)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(BrandColor.insetDeep.ignoresSafeArea())
        .onAppear { routeIsSpeaker = currentRouteIsSpeaker() }
        // The OS spoke: confirm, or revert a request it never honoured. This
        // also catches route changes nobody asked for here, such as plugging in
        // a headset or the picker in this same bar.
        .onReceive(
            NotificationCenter.default.publisher(
                for: AVAudioSession.routeChangeNotification
            )
        ) { _ in
            routeIsSpeaker = currentRouteIsSpeaker()
            speakerPending = nil
        }
        // A request the OS never answered: drop the optimism rather than keep a
        // lit button that is lying about where the sound is going.
        .task(id: speakerPending) {
            guard speakerPending != nil else { return }
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled { speakerPending = nil }
        }
        .task(id: snapshot.liveCalls.isEmpty) {
            if snapshot.liveCalls.isEmpty {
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

    /// The identity + controls + actions column. Its top rhythm collapses under
    /// a compact vertical size class (landscape / square) so the whole surface
    /// stays on screen; the scroll backstop covers anything shorter still.
    private var callColumn: some View {
        VStack(spacing: 0) {
            Spacer().frame(height: compactHeight ? 14 : 48)

            if let featured {
                ZStack {
                    Circle()
                        .stroke(BrandColor.lime.opacity(0.55), lineWidth: 2)
                        .frame(width: avatarRingInner, height: avatarRingInner)
                    Circle()
                        .stroke(
                            BrandColor.ink.opacity(0.2),
                            style: StrokeStyle(lineWidth: 2, dash: [2, 5])
                        )
                        .frame(width: avatarRingOuter, height: avatarRingOuter)
                    InitialsAvatar(name: featured.peerName, size: avatarSize)
                }
                .frame(height: avatarBlockHeight)
                Spacer().frame(height: compactHeight ? 10 : 20)
                let numberIsName = !featured.peerNumber.isEmpty
                    && (featured.peerName == featured.peerNumber || featured.peerName == formatPhone(featured.peerNumber))
                Group {
                    if numberIsName {
                        CopyablePhoneNumber(number: featured.peerNumber, label: featured.peerName)
                    } else {
                        Text(featured.peerName).kerning(-0.26)
                    }
                }
                    .font(.display(26))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.center)
                if !featured.peerNumber.isEmpty, !numberIsName {
                    CopyablePhoneNumber(number: featured.peerNumber)
                        .font(.golos(12.5))
                        .foregroundStyle(BrandColor.muted600)
                        .padding(.top, 4)
                }
                Spacer().frame(height: 8)
                CallPhaseLine(call: featured)
            }

            Spacer().frame(height: 12)
            if let error = snapshot.error {
                Text(error)
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted500)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
            }

            // Other calls: held lines to swap back to, or a ringing 2nd call.
            let others = snapshot.liveCalls.filter { $0.id != featured?.id && $0.id != manager.consultation?.originalCallId }
            if !others.isEmpty {
                Spacer().frame(height: 16)
                VStack(spacing: 8) {
                    ForEach(others) { other in
                        OtherCallRow(call: other, manager: manager)
                    }
                }
                .padding(.horizontal, 22)
            }

            Spacer(minLength: compactHeight ? 16 : 0)

            if let consultation = manager.consultation {
                ConsultActions(
                    consultation: consultation,
                    senderConnected: featured?.id == consultation.senderLegId && featured?.phase == .active,
                    manager: manager
                )
                .padding(.horizontal, 22)
            }
            if let featured, featured.phase != .ringing {
                controls(for: featured)
            }

            Spacer().frame(height: compactHeight ? 16 : 22)

            if let featured, featured.phase == .ringing {
                // The in-app ring layout (spec 04): brick Decline, lime Answer.
                ringActions(for: featured)
            } else {
                endCallBar
            }

            Spacer().frame(height: 14)
            HStack {
                Button(t("contactsTasks.hide"), action: onClose)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .accessibilityLabel(t("contactsTasks.hideCallScreen"))
                Spacer()
                // Bluetooth/AirPods routing is system-owned on iOS.
                AudioRoutePicker()
                    .frame(width: 44, height: 44)
                    .background(BrandColor.paper, in: Circle())
            }
            .padding(.horizontal, 22)
            Spacer().frame(height: 16)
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

    /// Decline / Answer circles for a featured ringing call (spec 04) — the
    /// same manager calls the chip uses, with the mic preflight.
    private func ringActions(for call: CallSnapshot) -> some View {
        HStack {
            VStack(spacing: 8) {
                Button {
                    Haptics.reject()
                    manager.hangup(call.id)
                } label: {
                    Image(systemName: "phone.down")
                        .font(.scaled(24, weight: .medium, inside: 72))
                        .foregroundStyle(BrandColor.destructive)
                        .frame(width: 72, height: 72)
                        .background(BrandColor.destructiveContainer, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("contactsTasks.decline"))
                Text(t("contactsTasks.decline"))
                    .font(.golos(11, weight: .semibold))
                    .foregroundStyle(BrandColor.muted700)
            }
            Spacer()
            VStack(spacing: 8) {
                Button {
                    Haptics.confirm()
                    answerWithMicPreflight(call.id)
                } label: {
                    Image(systemName: "phone")
                        .font(.scaled(24, weight: .medium, inside: 72))
                        .foregroundStyle(BrandColor.onLime)
                        .frame(width: 72, height: 72)
                        .background(BrandColor.lime, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("contactsTasks.answer"))
                Text(t("contactsTasks.answer"))
                    .font(.golos(11, weight: .bold))
                    .foregroundStyle(BrandColor.ink)
            }
        }
        .padding(.horizontal, 48)
    }

    private func answerWithMicPreflight(_ id: String) {
        if manager.hasMicPermission {
            manager.answer(id)
            return
        }
        Task {
            if await manager.requestMicPermission() {
                manager.answer(id)
            } else {
                // A denial used to do NOTHING — the caller kept ringing and
                // Answer kept looking tappable, with no explanation.
                manager.reportUiError(t("contactsTasks.micNeededToAnswer"))
            }
        }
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
                    title: noteControlLabel(
                        linked: conversationId != nil,
                        resolving: conversationId == nil && !noteLookupGaveUp
                    ),
                    enabled: conversationId != nil
                ) {
                    if let conversationId { openConversation(conversationId) }
                }
                .frame(maxWidth: .infinity)
                ControlToggle(
                    on: speakerPending ?? routeIsSpeaker,
                    systemImage: "speaker.wave.2",
                    label: "Speaker",
                    title: "Speaker"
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
                if let title {
                    Text(title)
                        .font(.golos(10.5, weight: on ? .bold : .semibold))
                        .foregroundStyle(on ? BrandColor.ink : BrandColor.muted700)
                        // Larger than this, the words under the buttons run into each other.
                        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityLabel(label)
        // Announce the on/off state (e.g. "Speaker, selected") — the toggle was
        // otherwise a silent icon flip for VoiceOver.
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// "Incoming call" / "Calling…" / live timer / "On hold" / "Call ended".
struct CallPhaseLine: View {
    let call: CallSnapshot

    var body: some View {
        VStack(spacing: 4) {
            CallPhaseBadge(phase: call.phase)
            if call.phase == .active, let anchor = call.activeSince {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(formatTimer(
                        elapsedMs: Int(context.date.timeIntervalSince(anchor) * 1000)
                    ))
                    .font(.golos(48, weight: .regular))
                    .foregroundStyle(BrandColor.ink)
                    .monospacedDigit()
                }
            }
        }
    }
}

/// A held line to swap to, or a ringing second call (answer holds current).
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
            if call.phase == .ringing {
                Button {
                    Haptics.reject()
                    manager.hangup(call.id)
                } label: {
                    Text(t("contactsTasks.decline")).fixedSize()
                }
                .buttonStyle(.secondary(BrandColor.destructive))
                .controlSize(.small)
                .accessibilityLabel(t("contactsTasks.decline"))
                Button {
                    Haptics.confirm()
                    answerWithMicPreflight()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "phone")
                            .font(.scaled(12, weight: .semibold))
                        Text(t("contactsTasks.answer"))
                            .font(.golos(11.5, weight: .bold))
                            .fixedSize()
                    }
                    .foregroundStyle(BrandColor.onLime)
                    .padding(.horizontal, 15)
                    .padding(.vertical, 8)
                    .background(BrandColor.lime, in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("contactsTasks.answer"))
            } else if call.phase == .held {
                Button {
                    Haptics.tap()
                    manager.toggleHold(call.id)
                } label: {
                    Text(t("contactsTasks.swap"))
                        .font(.golos(11.5, weight: .semibold))
                        .foregroundStyle(BrandColor.muted900)
                        .padding(.horizontal, 15)
                        .padding(.vertical, 8)
                        .background(BrandColor.inset, in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("contactsTasks.swap"))
            }
        }
        .frame(maxWidth: largeText ? .infinity : nil, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, 12)
        .background(
            BrandColor.paper,
            in: RoundedRectangle(cornerRadius: 18, style: .continuous)
        )
    }

    private func answerWithMicPreflight() {
        if manager.hasMicPermission {
            manager.answer(call.id)
            return
        }
        Task {
            if await manager.requestMicPermission() {
                manager.answer(call.id)
            } else {
                manager.reportUiError(t("contactsTasks.micNeededToAnswer"))
            }
        }
    }
}

/// In-call DTMF keypad for IVR navigation — digits send immediately.
private struct DtmfSheet: View {
    let onDigit: (String) -> Void

    @State private var sent = ""

    private let rows: [[String]] = [
        ["1", "2", "3"],
        ["4", "5", "6"],
        ["7", "8", "9"],
        ["*", "0", "#"],
    ]

    var body: some View {
        VStack(spacing: 10) {
            Text(sent.isEmpty ? "Keypad" : sent)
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
                HStack {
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

// MARK: - Previews (inline mock CallSnapshots — the live surface renders from
// CallsManager state, which has no injection seam by design, so the previews
// exercise the visual components with mock data)

private func previewSnapshot(
    id: String,
    name: String,
    number: String,
    phase: CallPhase,
    direction: CallDirection = .inbound,
    muted: Bool = false,
    activeSince: Date? = nil
) -> CallSnapshot {
    CallSnapshot(
        id: id,
        direction: direction,
        peerName: name,
        peerNumber: number,
        phase: phase,
        muted: muted,
        sessionId: nil,
        activeSince: activeSince
    )
}

#Preview("In-call states") {
    inCallControlsFixture()
}

/// The live-call pieces on one screen: phase lines, the held and ringing rows,
/// and the control toggles. Shared by the preview and the #238 accessibility
/// audit.
@MainActor
@ViewBuilder
func inCallControlsFixture() -> some View {
    let manager = CallsManager.get(graph: AppGraph())
    let caller = "Dana Whitcomb"
    VStack(spacing: 24) {
        VStack(spacing: 8) {
            InitialsAvatar(name: caller, size: 112)
            Text(caller)
                .font(.display(26))
                .foregroundStyle(BrandColor.ink)
            Text("(415) 555-0134")
                .font(.golos(12.5))
                .foregroundStyle(BrandColor.muted600)
            CallPhaseLine(call: previewSnapshot(
                id: "a",
                name: caller,
                number: "+14155550134",
                phase: .active,
                activeSince: Date().addingTimeInterval(-272)
            ))
        }
        CallPhaseLine(call: previewSnapshot(
            id: "b", name: "Ari", number: "+15559998888", phase: .ringing
        ))
        CallPhaseLine(call: previewSnapshot(
            id: "c", name: "Ari", number: "+15559998888", phase: .held
        ))
        OtherCallRow(
            call: previewSnapshot(
                id: "d", name: "Ari Benson", number: "+15559998888", phase: .ringing
            ),
            manager: manager
        )
        OtherCallRow(
            call: previewSnapshot(
                id: "e", name: "Marta Reyes", number: "+15551230000", phase: .held
            ),
            manager: manager
        )
        HStack(alignment: .top, spacing: 12) {
            ControlToggle(on: true, systemImage: "mic.slash", label: "Unmute", title: "Unmute") {}
            ControlToggle(on: false, systemImage: "circle.grid.3x3", label: "Keypad", title: "Keypad") {}
            ControlToggle(on: false, systemImage: "pause", label: "Hold", title: "Hold") {}
            ControlToggle(
                on: false,
                systemImage: "arrow.left.arrow.right",
                label: "Transfer",
                title: "Transfer",
                enabled: false
            ) {}
        }
    }
    .padding()
    .background(BrandColor.insetDeep)
}

// #180 responsive matrix — the live surface renders from CallsManager state
// (no injection seam by design), so these prove the callColumn + scroll
// backstop compile and lay out at a landscape and a square ratio.

#Preview("In-call · landscape frame") {
    let graph = AppGraph()
    InCallView(
        manager: CallsManager.get(graph: graph),
        service: CallsService(api: graph.api),
        companyId: "co-preview",
        openConversation: { _ in },
        onClose: {}
    )
    .frame(width: 740, height: 360)
}

#Preview("In-call · 1:1 square frame") {
    let graph = AppGraph()
    InCallView(
        manager: CallsManager.get(graph: graph),
        service: CallsService(api: graph.api),
        companyId: "co-preview",
        openConversation: { _ in },
        onClose: {}
    )
    .frame(width: 400, height: 400)
}
