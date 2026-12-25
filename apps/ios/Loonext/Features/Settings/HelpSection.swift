import SwiftUI

/// The questions people write in with most, and their answers. The same as SUPPORT_TOPICS in
/// packages/shared.
let supportTopicKeys: KeyValuePairs<String, String> = [
    "settings.helpFaqUsSendQ": "settings.helpFaqUsSendA",
    "settings.helpFaqPendingQ": "settings.helpFaqPendingA",
    "settings.helpFaqStoppedQ": "settings.helpFaqStoppedA",
    "settings.helpFaqNotGotQ": "settings.helpFaqNotGotA",
    "settings.helpFaqPortQ": "settings.portTransferWindow",
]

/// Help: write to us, and the questions people write in with most.
struct HelpSectionView: View {
    let scope: SettingsScope

    @State private var message = ""
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: t("settings.helpMessageTitle"), anchor: "help-message") {
            SupportMessageForm(
                repo: scope.repo, companyId: scope.companyId, message: $message, onSent: { scope.showMessage($0) }
            )
        }

        SettingsCard(title: t("settings.helpFaqTitle"), anchor: "help-faq") {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(supportTopicKeys.enumerated()), id: \.offset) { index, topic in
                    if index > 0 { RowDivider() }
                    HelpQuestion(question: t(topic.key), answer: t(topic.value))
                }
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

private struct HelpQuestion: View {
    let question: String
    let answer: String

    @State private var isOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { isOpen.toggle() } label: {
                HStack(spacing: 12) {
                    Text(question)
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down")
                        .font(.scaled(IconSize.small))
                        .foregroundStyle(BrandColor.muted600)
                        .rotationEffect(.degrees(isOpen ? 180 : 0))
                        .accessibilityHidden(true)
                }
                .padding(.vertical, 8)
                .frame(minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if isOpen {
                ReadOnlyLine(answer).padding(.bottom, 12)
            }
        }
    }
}
