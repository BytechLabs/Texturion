import SwiftUI

struct LinkedSourceTask: Codable, Identifiable, Sendable {
    let id: String
    let title: String
    let done: Bool
}

// D64: an answered call can become a task. The pure parts are free functions so
// they unit-test without a view.

// MARK: - Pure helpers

/// Who rang, for a task promoted from a call: name, else number, else unknown.
func taskCallerName(_ call: TaskSourceCall, locale: String?) -> String {
    if let name = call.caller_name, !name.isBlank { return name }
    if let number = call.caller_e164, !number.isBlank { return formatPhone(number) }
    return AppStrings.translate(locale, "contactsTasks.callUnknownCaller")
}

/// Who a task is for: their name, else their number. Nil when it is for nobody.
func taskCustomerName(_ contact: TaskContact?, call: TaskSourceCall?, locale: String?) -> String? {
    let names = [contact?.name, call?.caller_name].compactMap { $0 }
    if let name = names.first(where: { !$0.isBlank }) { return name }
    if let number = contact?.phone_e164, !number.isBlank { return formatPhone(number) }
    return call.map { taskCallerName($0, locale: locale) }
}

/// The carrier session id of a timeline line that narrates an ANSWERED call,
/// else nil. A voicemail or transfer line carries a `kind`, and an outbound or
/// missed call is not one a task can come from: the server refuses anything but
/// an answered call. Mirrors the web's system-line.tsx.
func answeredCallSessionId(of event: ConversationEvent) -> String? {
    guard event.type == "call_completed" else { return nil }
    guard event.payload["outcome"]?.stringValue == "answered" else { return nil }
    guard event.payload["kind"] == nil else { return nil }
    guard let session = event.payload["call_session_id"]?.stringValue, !session.isBlank
    else { return nil }
    return session
}

/// "3:42 PM, Talked for 4 min": when it was, and how long they spoke.
func taskCallMeta(_ call: TaskSourceCall, locale: String?) -> TimedText {
    timedText(locale: locale) { time in
        let when = time(call.started_at)
        guard call.forward_seconds > 0 else { return when }
        let talk = AppStrings.translate(
            locale,
            "contactsTasks.callTalkTime",
            ["duration": formatCallDuration(call.forward_seconds, locale: locale)]
        )
        return "\(when), \(talk)"
    }
}

// MARK: - Promoting a call

/// "Make a task" on an answered call or a voicemail. The caller renders it only for one
/// that landed in a conversation.
struct CallTaskButton: View {
    let graph: AppGraph
    let companyId: String
    let conversationId: String
    let callerName: String
    /// The call log knows the call by its id, a conversation only by its session.
    var callId: String?
    var sessionId: String?
    var voicemailDraft: VoicemailTaskDraft?
    /// #734: a menu item sets this true to start the same flow without the button
    /// being drawn; it is set back to false once the flow has started.
    var requested: Binding<Bool>?
    /// With words where it stands on its own, and only its icon at the end of a line.
    var withWords = false

    @State private var newTask: NewTaskContext?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 0) {
            if withWords {
                Button(AppStrings.translate(appLocale, "recordMenu.makeTask"), action: open)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            } else {
                iconButton
            }
        }
        .newTaskSheet($newTask, graph: graph, companyId: companyId)
        .onChange(of: requested?.wrappedValue ?? false) { _, wanted in
            if wanted {
                requested?.wrappedValue = false
                open()
            }
        }
    }

    private var iconButton: some View {
        Button(action: open) {
            Image(systemName: "text.badge.plus")
                .font(.scaled(IconSize.standard, weight: .medium, inside: 44))
                .foregroundStyle(BrandColor.muted500)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(AppStrings.translate(appLocale, "thread.makeTaskFromCall"))
    }

    private func open() {
        newTask = .call(
            in: conversationId, with: callerName, callId: callId, sessionId: sessionId,
            voicemail: voicemailDraft, locale: appLocale
        )
    }
}

extension NewTaskContext {
    /// A task from a call, with what its voicemail asked for already in it.
    static func call(
        in conversationId: String,
        with callerName: String,
        callId: String? = nil,
        sessionId: String?,
        voicemail: VoicemailTaskDraft?,
        locale: String?
    ) -> NewTaskContext {
        NewTaskContext(
            conversationId: conversationId,
            contactName: callerName,
            title: voicemail?.title
                ?? AppStrings.translate(locale, "thread.callTaskTitle", ["name": callerName]),
            callId: voicemail?.call_id ?? callId,
            callSessionId: sessionId,
            voicemailNotes: voicemail.map { $0.description ?? "" }
        )
    }
}
