import SwiftUI

/// An automatic message that saves as it is typed.
///
/// `content` is anything to say about the message as it is being typed.
@MainActor
struct AutoMessageForm<Content: View>: View {
    let scope: SettingsScope
    let settingKey: String
    let label: String
    let words: [String: String]
    let hint: String?
    let defaultText: String
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let content: (String) -> Content

    @State private var text: String
    @State private var autosave: DebouncedTextSave
    /// Nil until something is typed, then whether it went through.
    @State private var isSaved: Bool?
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    /// `saved` is the owner's own words, or nil while the default goes out.
    init(
        scope: SettingsScope,
        settingKey: String,
        label: String,
        words: [String: String] = [:],
        hint: String? = nil,
        saved: String?,
        defaultText: String,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void,
        @ViewBuilder content: @escaping (String) -> Content
    ) {
        self.scope = scope
        self.settingKey = settingKey
        self.label = label
        self.words = words
        self.hint = hint
        self.defaultText = defaultText
        self.onCompanyUpdated = onCompanyUpdated
        self.content = content
        _text = State(initialValue: saved ?? defaultText)
        _autosave = State(initialValue: DebouncedTextSave(saved ?? ""))
    }

    private var status: String? {
        guard let isSaved else { return nil }
        return AppStrings.translate(appLocale, isSaved ? "common.saved" : "common.saving")
    }

    var body: some View {
        AutoMessageField(
            label: label,
            text: Binding(
                get: { text },
                set: { next in
                    text = next
                    isSaved = nil
                    // Saved as "" while the default is in effect, whatever the box shows.
                    autosave.schedule(
                        customMessage(next, defaultText: defaultText) ?? "",
                        save: persist
                    )
                }
            ),
            defaultText: defaultText,
            maxLength: 1000,
            enabled: SettingsRoleGate.canEditWorkspace(scope.role),
            words: words,
            hint: hint,
            status: status
        )
        // Shut, the card would take the words that didn't get through with it.
        .keepsCardOpen(when: error != nil)
        .onDisappear {
            let lost = AppStrings.translate(appLocale, "contactsTasks.saveFailed")
            autosave.leave { AppRouter.shared.say(lost) }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
        InlineError(error)
        content(customMessage(text, defaultText: defaultText) ?? defaultText)
    }

    private func persist(_ words: String, over _: String) async -> Bool {
        isSaved = false
        do {
            let updated = try await scope.repo.updateCompany(
                scope.companyId,
                patch: .object([settingKey: words.isEmpty ? .null : .string(words)])
            )
            error = nil
            isSaved = true
            onCompanyUpdated(updated)
            return true
        } catch {
            isSaved = nil
            self.error = error.userMessage
            return false
        }
    }
}
