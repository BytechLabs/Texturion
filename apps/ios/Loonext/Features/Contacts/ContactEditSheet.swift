import SwiftUI

let contactFormSpacing: CGFloat = 22

/// Everything about a customer that can be changed, in one form. Each field saves by itself.
struct ContactEditSheet: View {
    let mutations: ContactMutations
    let companyId: String
    let contact: Contact
    let fields: [ContactFieldDef]
    let workspaceTags: [Tag]
    /// Nil until it is read, and then the choice that follows it can't name it.
    let companyLocale: String?
    /// How they agreed to be texted. Nil when nothing was recorded.
    let consent: String?
    /// What the link that opened it asks about.
    let place: ContactPlace?
    let onChanged: @MainActor () -> Void
    let onNewTag: @MainActor () async -> Void
    let onDone: @MainActor () -> Void

    @State private var zone = ContactFormWork()
    @State private var language = ContactFormWork()
    @State private var saves = FormSaves()
    @State private var isClosing = false
    /// The field to scroll to, because it couldn't be saved.
    @State private var unsaved: String?
    /// Only then is there a way out that saves nothing.
    @State private var isStuck = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    form
                        .padding(.horizontal, 18)
                        .padding(.vertical, 16)
                        .contentMaxWidth()
                }
                .scrollDismissesKeyboard(.interactively)
                .showsFormErrors(proxy)
                .onChange(of: unsaved) { _, field in
                    if let field { withAnimation { proxy.scrollTo(fieldId(field), anchor: .center) } }
                }
                .task {
                    guard place == .timezone else { return }
                    // The form has no height to scroll through until it is on screen.
                    try? await Task.sleep(for: .milliseconds(350))
                    withAnimation { proxy.scrollTo(ContactPlace.timezone, anchor: .center) }
                }
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .navigationTitle(t("contactsTasks.editContact"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if isStuck {
                    SheetDismissAction {
                        Button(t("common.cancel")) {
                            saves.forget()
                            onDone()
                        }
                    }
                }
                SheetDismissAction(placement: .confirmationAction) {
                    Button(t("contactsTasks.done"), action: finish)
                        .disabled(isClosing)
                }
            }
        }
        .onDisappear {
            let lost = t("contactsTasks.saveFailed")
            saves.leave { AppRouter.shared.say(lost) }
        }
    }

    /// Whatever didn't save says so where it was typed, and the form stays.
    private func finish() {
        isClosing = true
        unsaved = nil
        Task {
            unsaved = await saves.finish()
            isClosing = false
            if unsaved == nil { onDone() } else { isStuck = true }
        }
    }

    private func fieldId(_ field: String) -> String {
        "\(contact.id)|\(field)"
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: contactFormSpacing) {
            autosaving("name", contact.name, "contactsTasks.nameField", "contactsTasks.addAName", contactNameMax)
            autosaving(
                "business_name", contact.business_name,
                "contactsTasks.businessField", "contactsTasks.businessPlaceholder", contactNameMax
            )
            VStack(alignment: .leading, spacing: 10) {
                ContactDetailText(label: t("contactsTasks.phoneMain"), value: formatPhone(contact.phone_e164))
                numbers
            }
            VStack(alignment: .leading, spacing: 10) {
                autosaving(
                    "address", contact.address,
                    "contactsTasks.address", "contactsTasks.addAnAddress", contactAddressMax
                )
                addresses
            }
            autosaving(
                "email", contact.email,
                "contactsTasks.emailField", "contactsTasks.emailPlaceholder", contactEmailMax,
                keyboard: .emailAddress
            )
            autosaving(
                "notes", contact.notes,
                "contactsTasks.notesField", "contactsTasks.notesPlaceholder", contactNotesMax,
                multiline: true
            )
            if !fields.isEmpty {
                CustomFields(defs: fields, values: contact.custom_fields ?? [:], saves: saves) { answers in
                    _ = try await mutations.updateCustomFields(
                        companyId: companyId, contactId: contact.id, values: answers
                    )
                    onChanged()
                }
                .id(fieldId(CustomFields.name))
            }
            tags
            timezone.id(ContactPlace.timezone)
            languageField
            if let consent {
                Text(consent)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            }
        }
    }

    // MARK: - Fields

    private func autosaving(
        _ field: String,
        _ value: String?,
        _ labelKey: String,
        _ placeholderKey: String,
        _ maxLength: Int,
        multiline: Bool = false,
        keyboard: UIKeyboardType = .default
    ) -> some View {
        ContactAutosaveField(
            label: t(labelKey),
            initial: value ?? "",
            maxLength: maxLength,
            placeholder: t(placeholderKey),
            multiline: multiline,
            keyboard: keyboard,
            saves: saves,
            name: field
        ) { next, was in
            try await write(field, value: next, was: was)
        }
        .id(fieldId(field))
    }

    private func write(_ field: String, value: String?, was: String? = nil) async throws {
        _ = try await mutations.updateField(
            companyId: companyId, contactId: contact.id, field: field, value: value, was: was
        )
        onChanged()
    }

    /// Nil follows the workspace.
    private func saveLocale(_ locale: String?) async throws {
        try await write("locale", value: locale)
    }

    private var numbers: some View {
        PhoneList(
            phones: contact.phones ?? [],
            onAdd: { label, phone in
                _ = try await mutations.addPhone(
                    companyId: companyId, contactId: contact.id,
                    body: ContactPhoneBody(phone_e164: phone, label: label)
                )
                onChanged()
            },
            onRemove: { phoneId in
                try await mutations.removePhone(companyId: companyId, contactId: contact.id, phoneId: phoneId)
                onChanged()
            },
            onMakePrimary: { phoneId in
                try await mutations.makePrimaryPhone(companyId: companyId, contactId: contact.id, phoneId: phoneId)
                onChanged()
            }
        )
    }

    /// The server picks the main one again when the main one goes, so each change reads them back.
    private var addresses: some View {
        AddressList(
            addresses: otherAddresses(contact),
            onAdd: { label, address in
                _ = try await mutations.addAddress(
                    companyId: companyId, contactId: contact.id,
                    body: ContactAddressBody(address: address, label: label)
                )
                onChanged()
            },
            onMakePrimary: { addressId in
                _ = try await mutations.makeAddressPrimary(
                    companyId: companyId, contactId: contact.id, addressId: addressId
                )
                onChanged()
            },
            onRemove: { addressId in
                try await mutations.removeAddress(
                    companyId: companyId, contactId: contact.id, addressId: addressId
                )
                onChanged()
            }
        )
    }

    private var tags: some View {
        ContactTagsField(
            tags: contact.tags ?? [],
            available: workspaceTags,
            onAdd: { tagId, name in
                _ = try await mutations.addTag(
                    companyId: companyId, contactId: contact.id, tagId: tagId, name: name
                )
                if tagId == nil { await onNewTag() }
                onChanged()
            },
            onRemove: { tagId in
                try await mutations.removeTag(companyId: companyId, contactId: contact.id, tagId: tagId)
                onChanged()
            }
        )
    }

    private var timezone: some View {
        ContactFormField(label: t("settingsMore.timezone")) {
            TimezoneSelect(value: contact.timezone_resolved ?? "", enabled: !zone.isBusy) { picked in
                zone.run { try await write("timezone", value: picked) }
            }
            if contact.timezone != nil {
                Button(t("contactsTasks.useAreaCode")) { zone.run { try await write("timezone", value: nil) } }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 44)
                    .disabled(zone.isBusy)
            }
            if let failure = zone.failure { ContactFormError(text: failure) }
        }
    }

    private var languageField: some View {
        ContactFormField(label: t("contactsTasks.theirLanguage")) {
            SelectField(
                options: contactLanguageOptions(
                    stored: contact.locale, companyLocale: companyLocale, locale: appLocale
                ),
                selected: contact.locale,
                label: t("contactsTasks.theirLanguage"),
                enabled: !language.isBusy,
                fillsWidth: true
            ) { picked in
                language.run { try await saveLocale(picked) }
            }
            if let failure = language.failure { ContactFormError(text: failure) }
        }
    }
}

/// Following the workspace comes first and names the language it follows. That language is a
/// choice of its own only for a customer already set to it.
func contactLanguageOptions(
    stored: String?, companyLocale: String?, locale: String?
) -> [SelectOption<String?>] {
    let followed = companyLocale.flatMap { MessageLocale.all.contains($0) ? $0 : nil }
    let follow = SelectOption<String?>(
        nil, title: inheritedLocaleLabel(companyLocale: companyLocale, locale: locale)
    )
    return [follow] + choicesBesideDefault(MessageLocale.all, default: followed, stored: stored)
        .map { SelectOption<String?>($0, title: MessageLocale.label($0)) }
}

/// The choice that follows the workspace. A language that isn't known yet isn't named.
func inheritedLocaleLabel(companyLocale: String?, locale: String? = nil) -> String {
    guard let companyLocale, MessageLocale.all.contains(companyLocale) else {
        return AppStrings.translate(locale, "contactsTasks.sameAsWorkspace")
    }
    return AppStrings.translate(
        locale,
        "contactsTasks.sameAsWorkspaceNamed",
        ["language": MessageLocale.label(companyLocale)]
    )
}
