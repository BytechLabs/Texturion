import SwiftUI

/// What a row of settings opens: its name, a sentence about it if it needs one, and what can be done with it.
@MainActor
struct SettingSheet<Content: View>: View {
    let title: String
    let message: TimedText?
    /// Set when the sheet swapped what it shows: back to what it showed first, in place of Close.
    let onBack: (@MainActor () -> Void)?
    @ViewBuilder let content: () -> Content

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        title: String,
        message: TimedText? = nil,
        onBack: (@MainActor () -> Void)? = nil,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.title = title
        self.message = message
        self.onBack = onBack
        self.content = content
    }

    /// For a sentence with no time in it, which VoiceOver reads as it is written.
    init(title: String, message: String, @ViewBuilder content: @escaping () -> Content) {
        self.init(title: title, message: TimedText(visible: message, spoken: message), content: content)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message {
                        Text(message.visible)
                            .spokenAs(message)
                            .font(.golos(15))
                            .foregroundStyle(BrandColor.muted600)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    VStack(alignment: .leading, spacing: 0) { content() }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if let onBack {
                    SheetDismissAction {
                        Button(AppStrings.translate(appLocale, "common.back")) { onBack() }
                    }
                } else {
                    SheetDismissAction(placement: .confirmationAction) {
                        Button(AppStrings.translate(appLocale, "common.close")) { dismiss() }
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
