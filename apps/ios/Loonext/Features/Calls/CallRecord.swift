import SwiftUI

/// What can be done about a call. The log's rows and the call's own page share
/// it, so they can't differ.
@MainActor
struct CallRecord {
    let call: Call
    let role: String?

    func actions(blocked: [BlockedSender], canOpenDetails: Bool) -> [RecordAction] {
        callActions(
            CallActionsInput(
                hasConversation: call.conversation_id != nil,
                hasContact: call.contact_id != nil,
                callerE164: call.caller_e164,
                hasVoicemail: call.outcome == CallOutcome.voicemail
                    && (call.voicemail_seconds ?? 0) > 0,
                canDelete: RecordDeletion.canDelete(role: role),
                canMakeTask: call.outcome == CallOutcome.answered
                    && call.conversation_id != nil,
                canOpenDetails: canOpenDetails,
                canWrite: MemberRole.has(role, Capability.conversationsNote),
                blocked: blocked.contains { $0.phone_e164 == call.caller_e164 },
                allowedActions: call.allowed_actions,
                isOutbound: call.direction == "outbound"
            )
        )
    }

    /// Mic first, then authorize: a denial never reserves the line.
    func callBack(_ manager: CallsManager, locale: String?, notify: @escaping @MainActor (String) -> Void) {
        Haptics.confirm()
        let call = self.call
        Task { @MainActor in
            var allowed = manager.hasMicPermission
            if !allowed { allowed = await manager.requestMicPermission() }
            guard allowed else {
                notify(AppStrings.translate(locale, "contactsTasks.micNeededToPlace"))
                return
            }
            do {
                try await manager.placeCall(
                    displayName: callerDisplayName(call, locale: locale),
                    conversationId: call.conversation_id,
                    contactId: call.contact_id,
                    to: call.conversation_id == nil && call.contact_id == nil ? call.caller_e164 : nil
                )
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// Opens the conversation, or starts a new text to the number.
    func message(openConversation: (String) -> Void) {
        Haptics.tap()
        if let id = call.conversation_id {
            openConversation(id)
        } else if let number = call.caller_e164, !number.isBlank {
            AppRouter.shared.composeTo = number
        }
    }
}

/// Blocking a caller from a call: who is blocked, and the question before it.
struct CallBlocking: ViewModifier {
    let graph: AppGraph
    let companyId: String
    @Binding var blocked: [BlockedSender]
    /// The call whose caller is to be blocked or let through again.
    @Binding var asked: Call?
    let notify: @MainActor (String) -> Void

    @State private var blocking: String?
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var isAsking: Binding<Bool> {
        Binding(get: { blocking != nil }, set: { if !$0 { blocking = nil } })
    }

    func body(content: Content) -> some View {
        content
            // Quiet on failure: the action then reads "Block number", and
            // blocking twice is harmless.
            .task(id: companyId) {
                let found = try? await MessagingRepository(api: graph.api).blockedSenders(companyId: companyId)
                if let found, !Task.isCancelled { blocked = found }
            }
            .onChange(of: asked?.id) { _, _ in
                guard let number = asked?.caller_e164 else { return }
                asked = nil
                if let sender = blocked.first(where: { $0.phone_e164 == number }) {
                    unblock(sender)
                } else {
                    blocking = number
                }
            }
            .confirmDialog(
                t("thread.blockTitle"),
                isPresented: isAsking,
                message: t("thread.blockBody"),
                confirmLabel: t("thread.blockConfirm")
            ) {
                if let number = blocking { block(number) }
            }
    }

    private func block(_ number: String) {
        Task { @MainActor in
            do {
                let sender = try await MessagingRepository(api: graph.api)
                    .blockSender(companyId: companyId, phoneE164: number)
                blocked.append(sender)
                notify(t("thread.numberBlocked"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    private func unblock(_ sender: BlockedSender) {
        Task { @MainActor in
            do {
                try await MessagingRepository(api: graph.api).unblockSender(companyId: companyId, id: sender.id)
                blocked.removeAll { $0.id == sender.id }
                notify(t("thread.numberUnblocked"))
            } catch {
                notify(error.userMessage)
            }
        }
    }
}
