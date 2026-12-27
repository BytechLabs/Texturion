import SwiftUI

/// The app-wide calls layer the integrator overlays ABOVE the tab bar (one
/// line in the shell, e.g. `.overlay(alignment: .bottom) { CallsOverlay(...) }`
/// with bottom padding clearing the bar): the persistent call chip (live
/// duration / incoming answer-decline / held count) and the full-screen
/// `InCallView` it expands into. Mounting this is also what registers the
/// softphone on app open, so the member is ring-eligible even before ever
/// visiting the calls surface.
@MainActor
struct CallsOverlay: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let openConversation: (String) -> Void

    private let manager: CallsManager
    private let service: CallsService
    @State private var expanded = false

    private var workspaceNumbers: [String]? {
        guard let company = me.company, company.id == companyId else { return nil }
        return company.numbers.compactMap(\.number_e164)
    }

    init(
        graph: AppGraph,
        companyId: String,
        me: Me,
        openConversation: @escaping (String) -> Void
    ) {
        self.graph = graph
        self.companyId = companyId
        self.me = me
        self.openConversation = openConversation
        self.manager = CallsManager.get(graph: graph)
        self.service = CallsService(api: graph.api)
    }

    var body: some View {
        VStack(spacing: 0) {
            // #168A/D: a softphone error with NO call presenting it (idle line)
            // — "Loonext needs the microphone to answer calls" after the ring
            // already ended, say. The in-call screen renders `error` too, but it
            // is not on screen for these, so the message had nowhere to land and
            // the tap simply did nothing. One calm dismissible line, the shape
            // Android's SoftphoneNotice uses.
            if let error = manager.state.error, manager.state.liveCalls.isEmpty {
                SoftphoneNotice(message: error) { manager.clearError() }
            }
            CallChip(manager: manager) { expanded = true }
        }
            .task(id: companyId) {
                manager.setWorkspaceNumbers(workspaceNumbers, companyId: companyId)
                manager.start(companyId: companyId, callerIdName: me.display_name)
            }
            .onChange(of: workspaceNumbers) { _, numbers in
                manager.setWorkspaceNumbers(numbers, companyId: companyId)
            }
            // Auto-surface the full screen the moment a call connects
            // (answering from the CallKit screen must land the user on the
            // in-call controls when they come back to the app).
            .onChange(of: manager.state.activeId) { _, next in
                if next != nil { expanded = true }
            }
            .fullScreenCover(isPresented: $expanded) {
                InCallView(
                    manager: manager,
                    service: service,
                    companyId: companyId,
                    openConversation: { id in
                        expanded = false
                        openConversation(id)
                    },
                    onClose: { expanded = false }
                )
            }
    }
}

/// The idle-line error line above the tab bar: what went wrong, and a way to
/// put it away. Calm, not alarming — nothing here is a failed send.
@MainActor
private struct SoftphoneNotice: View {
    let message: String
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Text(message)
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted700)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted500)
                    .frame(width: 28, height: 28)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.dismiss"))
        }
        .padding(.leading, 14)
        .padding(.trailing, 4)
        .padding(.vertical, 6)
        .floatingNotice()
        .padding(.horizontal, 12)
        .padding(.bottom, 4)
    }
}

/// The persistent chip above the tab bar. Nothing renders while the line is
/// idle. Ringing (no active call) shows Answer/Decline inline; a live call
/// shows identity + ticking duration + hang up; an ended call flashes
/// "Call ended" briefly, then dismisses itself.
@MainActor
struct CallChip: View {
    let manager: CallsManager
    let onExpand: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let snapshot = manager.state
        let ended = snapshot.calls.filter { $0.phase == .ended }
        let ringing = snapshot.calls.first { $0.phase == .ringing }
        let featured = snapshot.activeCall
            ?? snapshot.liveCalls.first { $0.phase != .ringing }
        let endedChip = (featured == nil && ringing == nil) ? ended.last : nil

        if let call = featured ?? ringing ?? endedChip {
            let isRingingChip = featured == nil && ringing != nil
            let heldCount = snapshot.liveCalls.count { $0.phase == .held }

            HStack(spacing: 8) {
                if call.phase == .ended {
                    identity(call, heldCount: heldCount)
                } else {
                    Button(action: onExpand) {
                        identity(call, heldCount: heldCount)
                    }
                    .buttonStyle(.plain)
                }
                chipActions(call: call, isRingingChip: isRingingChip)
            }
            .padding(.leading, 10)
            .padding(.trailing, 6)
            .padding(.vertical, 6)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 22))
            .overlay {
                RoundedRectangle(cornerRadius: 22).strokeBorder(BrandColor.inset)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .task(id: ended.map(\.id)) {
                guard !ended.isEmpty else { return }
                try? await Task.sleep(for: .milliseconds(2_500))
                if Task.isCancelled { return }
                for endedCall in ended {
                    manager.dismiss(endedCall.id)
                }
            }
        }
    }

    private func identity(_ call: CallSnapshot, heldCount: Int) -> some View {
        HStack(spacing: 9) {
            CallPhaseIcon(phase: call.phase)
            VStack(alignment: .leading, spacing: 3) {
                Text(call.peerName)
                    .font(.golos(13.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                HStack(spacing: 6) {
                    CallPhaseBadge(phase: call.phase)
                    if call.phase == .active, let anchor = call.activeSince {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            let timer = formatTimer(
                                elapsedMs: Int(context.date.timeIntervalSince(anchor) * 1000)
                            )
                            Text(heldCount > 0
                                ? AppStrings.translate(
                                    appLocale,
                                    "contactsTasks.timerOnHold",
                                    ["timer": timer, "count": "\(heldCount)"]
                                )
                                : timer
                            )
                            .font(.golos(11))
                            .foregroundStyle(BrandColor.muted700)
                            .monospacedDigit()
                            .lineLimit(1)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func chipActions(call: CallSnapshot, isRingingChip: Bool) -> some View {
        if isRingingChip {
            Button {
                manager.hangup(call.id)
            } label: {
                Image(systemName: "phone.down")
                    .font(.scaled(IconSize.standard, weight: .semibold, inside: 44))
                    .foregroundStyle(BrandColor.destructive)
                    .frame(width: 44, height: 44)
                    .background(BrandColor.destructiveContainer, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.decline"))
            Button {
                answerWithMicPreflight(call.id)
            } label: {
                Image(systemName: "phone")
                    .font(.scaled(IconSize.standard, weight: .semibold, inside: 44))
                    .foregroundStyle(BrandColor.onLime)
                    .frame(width: 44, height: 44)
                    .background(BrandColor.lime, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.answer"))
        } else if call.phase == .ended {
            Button {
                manager.dismiss(call.id)
            } label: {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .semibold, inside: 44))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(width: 44, height: 44)
                    .background(BrandColor.inset, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.dismiss"))
        } else {
            Button {
                manager.hangup(call.id)
            } label: {
                Image(systemName: "phone.down")
                    .font(.scaled(IconSize.standard, weight: .semibold, inside: 44))
                    .foregroundStyle(BrandColor.destructive)
                    .frame(width: 44, height: 44)
                    .background(BrandColor.destructiveContainer, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.hangUp"))
        }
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
                // A denial used to do NOTHING: the caller kept ringing, Answer
                // kept looking tappable, and nothing said why. (The place-call
                // paths already report this; the answer paths did not.)
                manager.reportUiError(
                    AppStrings.translate(appLocale, "contactsTasks.micNeededToAnswer")
                )
            }
        }
    }
}
