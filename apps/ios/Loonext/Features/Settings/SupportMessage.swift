import SwiftUI

private let supportEmail = "support@loonext.com"

/// What the server takes (SUPPORT_MESSAGE_MAX in packages/shared).
private let supportMessageMax = 4000

/// Words in small print, ending in our address.
struct SupportEmailText: View {
    let words: String

    private var line: AttributedString {
        var email = AttributedString(supportEmail)
        email.link = URL(string: "mailto:\(supportEmail)")
        email.underlineStyle = .single
        return AttributedString(words + " ") + email + AttributedString(".")
    }

    var body: some View {
        Text(line)
            .font(.golos(12.5))
            .foregroundStyle(BrandColor.muted600)
            .tint(BrandColor.muted600)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Writes to us (D215). `about` names the notice the form was opened from, such as
/// `usage_cap`, and such a report may be sent without a word.
struct SupportMessageForm: View {
    let repo: SettingsRepository
    let companyId: String
    var about: String?
    @Binding var message: String
    /// Takes the sentence that says where our reply goes.
    let onSent: @MainActor (String) -> Void

    @State private var isSending = false
    @State private var error: String?
    @Environment(\.appLocale) private var appLocale

    private var words: String { message.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var smallPrint: String {
        [
            t("settings.helpReplyPromise"),
            t("settings.helpFixPromise"),
            t("settings.helpAttached"),
            t("settings.helpEmailPhoto"),
        ].joined(separator: " ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField(
                t("settings.helpMessageTitle"),
                text: $message,
                prompt: Text(t(about == nil ? "settings.helpMessageHint" : "settings.helpReportHint")),
                axis: .vertical
            )
            .textFieldStyle(.roundedBorder)
            .lineLimit(4 ... 10)
            .disabled(isSending)
            .onChange(of: message) { _, typed in
                if typed.count > supportMessageMax { message = String(typed.prefix(supportMessageMax)) }
            }
            InlineError(error)
            Button(t(isSending ? "settings.helpSending" : "settings.helpSend")) {
                Task { await send() }
            }
            .buttonStyle(.filled)
            .disabled(isSending || (about == nil && words.isEmpty))
            SupportEmailText(words: smallPrint)
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func send() async {
        isSending = true
        error = nil
        defer { isSending = false }
        do {
            let email = try await repo.sendSupportMessage(companyId, message: words, about: about)
            message = ""
            onSent(t("settings.helpSent", ["email": email]))
        } catch {
            self.error = error.userMessage
        }
    }
}

/// The same form over the page somebody was stuck on.
struct SupportMessageSheet: View {
    let repo: SettingsRepository
    let companyId: String
    let title: String
    let about: String
    let showMessage: (String) -> Void

    @State private var message = ""
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                SupportMessageForm(repo: repo, companyId: companyId, about: about, message: $message) { sent in
                    dismiss()
                    showMessage(sent)
                }
                .padding(16)
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(!message.isEmpty)
    }
}
