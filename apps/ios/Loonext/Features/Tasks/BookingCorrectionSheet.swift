import SwiftUI

/// The text a customer who was told the old time will get about the new one. It goes a few
/// minutes after the change unless it's stopped here.
struct BookingCorrectionSheet: View {
    let repository: MessagingRepository
    let companyId: String
    let notice: BookingCorrectionNotice

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale
    @State private var draft: String
    @State private var saving = false
    @State private var error: String?

    init(repository: MessagingRepository, companyId: String, notice: BookingCorrectionNotice) {
        self.repository = repository
        self.companyId = companyId
        self.notice = notice
        _draft = State(initialValue: notice.body)
    }

    private var changed: Bool { draft != notice.body }

    private func t(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(notice.recipient.map { t("contactsTasks.correctionText", ["name": $0]) }
                     ?? t("contactsTasks.correctionTextAnonymous"))
                    .font(.golos(17, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                TextField(t("contactsTasks.correctionEdit"), text: $draft, axis: .vertical)
                    .font(.golos(15))
                    .lineLimit(2...10)
                    .padding(12)
                    .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .onChange(of: draft) { _, typed in
                        if typed.count > ScheduledSend.bodyMax { draft = String(typed.prefix(ScheduledSend.bodyMax)) }
                    }
                InlineError(error)
                HStack(spacing: 8) {
                    Button(t(changed ? "common.save" : "common.close")) {
                        if changed {
                            finish { _ = try await repository.changeScheduledMessage(companyId: companyId, id: notice.id, ScheduledTextChange(body: draft)) }
                        } else {
                            dismiss()
                        }
                    }
                    .buttonStyle(.filled)
                    .disabled(draft.isBlank)
                    Button(t("contactsTasks.correctionCancel")) {
                        finish { try await repository.cancelScheduledMessage(companyId: companyId, id: notice.id) }
                    }
                    .buttonStyle(.secondary)
                }
                .font(.golos(15, weight: .medium))
            }
            .padding(20)
            .disabled(saving)
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(changed || saving)
    }

    /// Closes once `change` has gone through.
    private func finish(_ change: @escaping @MainActor () async throws -> Void) {
        saving = true
        Task {
            defer { saving = false }
            do {
                try await change()
                dismiss()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

extension BookingCorrectionNotice {
    /// Said instead of the sheet when the change was saved after its screen closed.
    func queuedLine(locale: String?) -> String {
        recipient.map { AppStrings.translate(locale, "contactsTasks.correctionQueued", ["name": $0]) }
            ?? AppStrings.translate(locale, "contactsTasks.correctionQueuedAnonymous")
    }
}
