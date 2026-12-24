import SwiftUI

/// One customer's texts, photos and calls as one page, for a dispute or an insurance claim.
/// An export by anybody else is reported to the owner, so the sheet says so first.
struct ExportHistorySheet: View {
    let mutations: ContactMutations
    let companyId: String
    let contactId: String
    let isOwner: Bool
    let onDismiss: @MainActor () -> Void

    @State private var hasDates = false
    @State private var from = Calendar.current.date(byAdding: .day, value: -30, to: Date()) ?? Date()
    @State private var to = Date()
    @State private var isPending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: t("recordMenu.exportHistory"),
            message: t(isOwner ? "contactsTasks.exportHistoryNote" : "contactsTasks.exportHistoryNoteOwnerTold"),
            confirmLabel: t("contactsTasks.exportHistoryConfirm"),
            pending: isPending,
            error: error,
            onConfirm: { Task { await export() } },
            onDismiss: onDismiss
        ) {
            VStack(alignment: .leading, spacing: 12) {
                SegmentedControl(
                    options: [
                        SegmentedOption(false, title: t("contactsTasks.exportAll")),
                        SegmentedOption(true, title: t("contactsTasks.exportDates")),
                    ],
                    selection: $hasDates
                )
                if hasDates {
                    DatePicker(t("settingsMore.exportFrom"), selection: $from, displayedComponents: .date)
                    DatePicker(t("settingsMore.exportTo"), selection: $to, in: from..., displayedComponents: .date)
                }
            }
            .padding(.top, 16)
        }
    }

    private func export() async {
        isPending = true
        error = nil
        defer { isPending = false }
        do {
            let link = try await mutations.historyLink(
                companyId: companyId, contactId: contactId, locale: appLocale,
                from: hasDates ? isoDayString(from, calendar: .current) : nil,
                to: hasDates ? isoDayString(to, calendar: .current) : nil
            )
            openExternal(link.url)
            onDismiss()
        } catch {
            self.error = error.userMessage
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
