import SwiftUI

/// The text a customer will get about a change to their visit, before it goes.
struct BookingCorrectionSheet: View {
    let repository: MessagingRepository
    let companyId: String
    let notice: BookingCorrectionNotice
    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale
    @State private var editing = false
    @State private var draft = ""
    @State private var saving = false
    @State private var error: String?

    private func t(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }

    var body: some View {
        ScrollView {
            sheet
        }
        .presentationDetents([.medium, .large])
    }

    private var sheet: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(notice.recipient.map { t("contactsTasks.correctionQueued", ["name": $0]) }
                 ?? t("contactsTasks.correctionQueuedAnonymous"))
                .font(.headline)
            if editing {
                TextEditor(text: $draft)
                    .frame(minHeight: 90)
                    .accessibilityLabel(t("contactsTasks.correctionEdit"))
            }
            if let error { Text(error).foregroundStyle(BrandColor.destructive) }
            HStack {
                Button(t(editing ? "common.save" : "contactsTasks.correctionEdit")) {
                    if editing {
                        Task { await submit(cancel: false) }
                    } else {
                        draft = notice.body
                        editing = true
                    }
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(saving || (editing && (draft.isBlank || draft.count > 1600)))
                Button(t("contactsTasks.correctionCancel"), role: .destructive) {
                    Task { await submit(cancel: true) }
                }
                .buttonStyle(.secondary(BrandColor.destructive))
                .controlSize(.small)
                .disabled(saving)
                Spacer()
                Button(t("common.close")) { dismiss() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
        .padding(20)
    }

    private func submit(cancel: Bool) async {
        saving = true
        defer { saving = false }
        do {
            if cancel {
                try await repository.cancelScheduledMessage(companyId: companyId, id: notice.id)
            } else {
                _ = try await repository.rescheduleMessage(companyId: companyId, id: notice.id, body: draft)
            }
            dismiss()
        } catch {
            self.error = error.userMessage
        }
    }
}
