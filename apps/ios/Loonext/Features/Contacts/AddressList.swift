import SwiftUI

/// The other places a customer is at, in the Edit form.
///
/// The one the van goes to says so, since its place in the list tells nobody anything.
struct AddressList: View {
    let addresses: [ContactAddress]
    let onAdd: (_ label: String?, _ address: String) async throws -> Void
    let onMakePrimary: (_ addressId: String) async throws -> Void
    let onRemove: (_ addressId: String) async throws -> Void

    @State private var adding = false
    @State private var draftLabel = ""
    @State private var draftAddress = ""
    @State private var work = ContactFormWork()

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(addresses) { entry in
                ContactFormEntry(
                    label: contactEntryLabel(entry.label, or: "contactsTasks.address", locale: appLocale),
                    value: entry.address,
                    note: entry.is_primary ? text("contactsTasks.addressPrimary") : nil,
                    menuLabel: AppStrings.translate(
                        appLocale, "recordMenu.moreActionsFor", ["name": entry.address]
                    )
                ) {
                    if !entry.is_primary {
                        Button(text("contactsTasks.addressMakePrimary")) {
                            work.run { try await onMakePrimary(entry.id) }
                        }
                    }
                    Button(role: .destructive) {
                        work.run { try await onRemove(entry.id) }
                    } label: {
                        Text(AppStrings.translate(
                            appLocale, "contactsTasks.addressRemove", ["address": entry.address]
                        ))
                    }
                }
            }
            if adding {
                TextField(text("contactsTasks.addressPlaceholder"), text: $draftAddress)
                    .contactFormInput()
                    .accessibilityLabel(text("contactsTasks.address"))
                TextField(text("contactsTasks.addressLabelPlaceholder"), text: $draftLabel)
                    .contactFormInput()
                    .accessibilityLabel(text("contactsTasks.labelField"))
                ContactFormAdding(isReady: !draftAddress.isBlank && !work.isBusy, onAdd: add, onCancel: stopAdding)
            } else {
                ContactFormAddButton(title: text("contactsTasks.addressAddAnother")) { adding = true }
            }
            if let failure = work.failure { ContactFormError(text: failure) }
        }
        .disabled(work.isBusy)
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func add() {
        let address = draftAddress.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = draftLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        work.run {
            try await onAdd(label.isEmpty ? nil : label, address)
            stopAdding()
        }
    }

    private func stopAdding() {
        adding = false
        draftLabel = ""
        draftAddress = ""
        work.failure = nil
    }
}
