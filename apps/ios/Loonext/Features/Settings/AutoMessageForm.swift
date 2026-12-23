import SwiftUI

/// An automatic message with its own save button, shown once the words differ.
///
/// `content` is anything to say about the message as it is being typed.
@MainActor
struct AutoMessageForm<Content: View>: View {
    let scope: SettingsScope
    let settingKey: String
    let label: String
    let hint: String
    /// The owner's own words, or nil while the default goes out.
    let saved: String?
    let defaultText: String
    let saveLabel: String
    let savedNotice: String
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let content: (String) -> Content

    @State private var text: String
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        settingKey: String,
        label: String,
        hint: String,
        saved: String?,
        defaultText: String,
        saveLabel: String,
        savedNotice: String,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void,
        @ViewBuilder content: @escaping (String) -> Content
    ) {
        self.scope = scope
        self.settingKey = settingKey
        self.label = label
        self.hint = hint
        self.saved = saved
        self.defaultText = defaultText
        self.saveLabel = saveLabel
        self.savedNotice = savedNotice
        self.onCompanyUpdated = onCompanyUpdated
        self.content = content
        _text = State(initialValue: saved ?? defaultText)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var custom: String? { customMessage(text, defaultText: defaultText) }
    private var isChanged: Bool {
        custom != customMessage(saved ?? "", defaultText: defaultText)
    }

    var body: some View {
        Text(label)
            .font(.callout)
            .padding(.top, 12)
        AutoMessageField(
            label: label,
            text: $text,
            defaultText: defaultText,
            maxLength: 1000,
            enabled: canEdit && !saving,
            hint: hint
        )
        content(custom ?? defaultText)
        InlineError(error)
        if canEdit, isChanged {
            Button(
                saving ? AppStrings.translate(appLocale, "common.saving") : saveLabel
            ) { save() }
                .buttonStyle(.borderedProminent)
                .tint(BrandColor.olive)
                .disabled(saving)
                .padding(.top, 10)
        }
    }

    private func save() {
        error = nil
        saving = true
        let patch = JSONValue.object([settingKey: custom.map(JSONValue.string) ?? .null])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: patch)
                onCompanyUpdated(updated)
                scope.showMessage(savedNotice)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}
