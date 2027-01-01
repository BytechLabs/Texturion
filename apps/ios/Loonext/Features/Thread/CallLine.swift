import SwiftUI

/// A call, where it happened (D245): one line that opens the call's own page, or a
/// voicemail on the customer's side, since it is something they said. Holding either
/// makes a task from it. The other thing drawn here is a file of theirs that could not
/// be kept, said in one quiet line.
///
/// Mirrors `apps/web/src/components/thread/call-line.tsx`.
struct CallLine: View {
    let graph: AppGraph
    let companyId: String
    let event: ConversationEvent
    /// When it was, unless what is above already says so.
    let time: String?
    let memberNames: [String: String]
    let contactName: String
    /// Whether holding it can make a task.
    var canWrite = true

    @State private var newTask: NewTaskContext?
    @Environment(\.appLocale) private var appLocale

    private var sessionId: String? { event.payload["call_session_id"]?.stringValue }
    private var isVoicemail: Bool { event.payload["kind"]?.stringValue == "voicemail" }

    private var callKind: CallPill.Kind {
        if event.payload["direction"]?.stringValue == "outbound" { return .ours }
        return event.payload["outcome"]?.stringValue == "missed" ? .missed : .theirs
    }

    private var sentence: String {
        eventLine(event, memberNames: memberNames, contactName: contactName, locale: appLocale)
    }

    var body: some View {
        Group {
            if event.type == "call_completed", let sessionId {
                if isVoicemail {
                    held(voicemail(sessionId))
                } else {
                    held(
                        CallPill(
                            sentence: sentence,
                            time: time,
                            kind: callKind
                        ) { open(sessionId) }
                    )
                }
            } else {
                Text(sentence)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 2)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .newTaskSheet($newTask, graph: graph, companyId: companyId)
    }

    private func open(_ sessionId: String) {
        AppRouter.shared.openCallSessionId = sessionId
    }

    @ViewBuilder
    private func held(_ call: some View) -> some View {
        let answered = answeredCallSessionId(of: event)
        if canWrite, answered != nil || event.voicemail_task != nil {
            call.contextMenu {
                Button {
                    newTask = .call(
                        in: event.conversation_id, with: contactName, sessionId: answered,
                        voicemail: event.voicemail_task, locale: appLocale
                    )
                } label: {
                    Label(
                        AppStrings.translate(appLocale, "thread.makeTaskFromCall"),
                        systemImage: "text.badge.plus"
                    )
                }
            }
        } else {
            call
        }
    }

    private func voicemail(_ sessionId: String) -> some View {
        let words = voicemailTranscript(of: event)
        return VStack(alignment: .leading, spacing: 6) {
            Button { open(sessionId) } label: {
                HStack(spacing: 4) {
                    Text(AppStrings.translate(appLocale, "thread.sysLeftVoicemail"))
                        .font(.golos(13, weight: .semibold))
                    Image(systemName: "chevron.right")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .accessibilityHidden(true)
                }
                .foregroundStyle(BrandColor.ink)
                .frame(minHeight: 24)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if let words {
                Text(words)
                    .font(.golos(16))
                    .lineSpacing(3)
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let intake = event.voicemail_intake?.localisedLines(appLocale), !intake.isEmpty {
                VoicemailIntakeSummary(lines: intake)
            }
            VoicemailPlayerRow(
                service: CallsService(api: graph.api),
                companyId: companyId,
                sessionId: sessionId,
                seconds: event.payload["voicemail_seconds"]?.intValue ?? 0,
                // Only one written before its words were kept still has to ask for them.
                transcriptShown: words != nil
            )
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(BrandColor.bubbleIn, in: speechShape(MessageDirection.inbound))
        .contentShape(speechShape(MessageDirection.inbound))
        .onTapGesture { open(sessionId) }
        .contentShape(.contextMenuPreview, speechShape(MessageDirection.inbound))
        .padding(.trailing, otherSide)
    }
}

/// One call on one white line, in the middle, because it is nobody's side.
struct CallPill: View {
    /// Who called, and whether anybody picked up when it was them.
    enum Kind { case ours, theirs, missed }

    let sentence: String
    let time: String?
    let kind: Kind
    let onOpen: @MainActor () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 8) {
                Image(systemName: symbol)
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(kind == .missed ? BrandColor.destructive : BrandColor.ink)
                    .accessibilityHidden(true)
                WrappingRows(spacing: 8, lineSpacing: 0) {
                    Text(sentence).foregroundStyle(BrandColor.ink)
                    if let time { Text(time).foregroundStyle(BrandColor.muted500) }
                }
                .font(.golos(13))
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .frame(minHeight: 44)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.plain)
        .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 18, style: .continuous))
        .frame(maxWidth: .infinity, alignment: kind == .ours ? .trailing : .leading)
    }

    private var symbol: String {
        switch kind {
        case .ours: "phone.arrow.up.right"
        case .theirs: "phone.arrow.down.left"
        case .missed: "phone.down"
        }
    }
}
