import SwiftUI

/// The other numbers a customer answers, in the Edit form.
///
/// A number here decides whose texts and calls these are, so that is said while one is being
/// added. The label is free text: a household names a person, a business names a line.
struct PhoneList: View {
    let phones: [ContactPhone]
    let onAdd: (_ label: String?, _ phone: String) async throws -> Void
    let onRemove: (_ phoneId: String) async throws -> Void
    let onMakePrimary: (_ phoneId: String) async throws -> Void

    @State private var adding = false
    @State private var draftLabel = ""
    @State private var draftPhone = ""
    @State private var work = ContactFormWork()

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(phones) { entry in
                ContactFormEntry(
                    label: contactEntryLabel(entry.label, or: "contactsTasks.phoneField", locale: appLocale),
                    value: formatPhone(entry.phone_e164),
                    note: entry.opted_out == true ? text("contactsTasks.phoneOptedOut") : nil,
                    menuLabel: text("contactsTasks.phoneActions")
                ) {
                    Button(text("contactsTasks.phoneMakeMain")) {
                        work.run { try await onMakePrimary(entry.id) }
                    }
                    Button(role: .destructive) {
                        work.run { try await onRemove(entry.id) }
                    } label: {
                        Text(AppStrings.translate(
                            appLocale, "contactsTasks.phoneRemove", ["number": entry.phone_e164]
                        ))
                    }
                }
            }
            if adding {
                TextField(text("contactsTasks.phonePlaceholder"), text: $draftPhone)
                    .contactFormInput()
                    .keyboardType(.phonePad)
                    .accessibilityLabel(text("contactsTasks.numberField"))
                TextField(text("contactsTasks.phoneLabelPlaceholder"), text: $draftLabel)
                    .contactFormInput()
                    .accessibilityLabel(text("contactsTasks.labelField"))
                Text(text("contactsTasks.phoneMatchNote"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
                ContactFormAdding(isReady: !draftPhone.isBlank && !work.isBusy, onAdd: add, onCancel: stopAdding)
            } else {
                ContactFormAddButton(title: text("contactsTasks.phoneAddAnother")) { adding = true }
            }
            if let failure = work.failure { ContactFormError(text: failure) }
        }
        .disabled(work.isBusy)
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func add() {
        let phone = draftPhone.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = draftLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        // A number somebody else has is refused, and what was typed stays to be corrected.
        work.run {
            try await onAdd(label.isEmpty ? nil : label, phone)
            stopAdding()
        }
    }

    private func stopAdding() {
        adding = false
        draftLabel = ""
        draftPhone = ""
        work.failure = nil
    }
}
