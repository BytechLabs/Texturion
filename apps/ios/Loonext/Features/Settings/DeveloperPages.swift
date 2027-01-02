import SwiftUI

/// What the page is for, and the public page that tells a developer how it works.
struct DeveloperIntro: View {
    let text: String

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ReadOnlyLine(text)
            LinkButton(AppStrings.translate(appLocale, "webhooks.developerGuide")) {
                openExternal(AppStrings.translate(appLocale, "webhooks.developerGuidePage"))
            }
        }
        .padding(.horizontal, 16)
    }
}

/// A key the server can never show again. It stays on the page until the person says they saved
/// it: a toast would be gone before they reached the other app.
struct ShownOnceCard: View {
    let title: String
    let explanation: String
    let secret: String
    let copyLabel: String
    let copiedLabel: String
    let doneLabel: String
    let onDone: () -> Void

    @State private var isCopied = false

    var body: some View {
        SettingsCard(title: title) {
            VStack(alignment: .leading, spacing: 12) {
                ReadOnlyLine(explanation)
                Text(secret)
                    .font(.caption.monospaced())
                    .textSelection(.enabled)
                WrappingRows(spacing: 8) {
                    Button(isCopied ? copiedLabel : copyLabel) {
                        UIPasteboard.general.string = secret
                        isCopied = true
                    }
                    .buttonStyle(.filled)
                    Button(doneLabel, action: onDone)
                        .buttonStyle(.secondary)
                }
            }
        }
    }
}

/// A page's way to add another, and why it can't when the limit is reached.
struct AddAnotherButton: View {
    let label: String
    /// Set when no more can be added.
    let limit: String?
    let action: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button(label, action: action)
                .buttonStyle(.secondary)
                .disabled(limit != nil)
            if let limit { ReadOnlyLine(limit) }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
    }
}
