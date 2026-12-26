import SwiftUI

/// What a carrier turned down and what to change, in plain words with a sign beside it.
struct SignedReason: View {
    let domain: RejectionDomain
    let reason: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        let reading = readRejection(domain, reason, locale: appLocale)
        WithWarningSign {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(reading.known, id: \.what) { pair($0.what, $0.fix) }
                if reading.known.isEmpty {
                    pair(t("settingsMore.rejectionUnknownWhat"), t("settingsMore.rejectionUnknownFix"))
                }
                if let said = reading.said {
                    line(t("settingsMore.carrierSaid", ["reason": said]))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
        }
    }

    private func pair(_ what: String, _ fix: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            line(what, weight: .medium)
                .foregroundStyle(BrandColor.ink)
            line(fix)
                .foregroundStyle(BrandColor.muted600)
        }
    }

    private func line(_ words: String, weight: Font.Weight = .regular) -> some View {
        Text(words)
            .font(.golos(14, weight: weight))
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct WithWarningSign<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(NoteAmber.ink)
                .accessibilityHidden(true)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What to do about a field or a file that was turned down, right under it.
struct RefusedHelp: View {
    let text: String
    let systemImage: String

    init(_ text: String, systemImage: String = "exclamationmark.circle") {
        self.text = text
        self.systemImage = systemImage
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: systemImage)
                .font(.scaled(IconSize.small))
                .accessibilityHidden(true)
            Text(text)
                .font(.golos(12))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(BrandColor.destructive)
    }
}

/// What a rejected registration says above its form, and the one thing to do next: a jump to the
/// field that was wrong. The wait is stated, because a second one of unknown length is where
/// people give up, and the second refusal offers a person. Mirrors rejection-notice.tsx.
struct RejectionNotice: View {
    let scope: SettingsScope
    let reason: String?
    let submissionCount: Int?
    let onGoToField: (String) -> Void

    @State private var isAskingUs = false
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    /// Where "Take me to it" goes: the first objection that is about one field.
    private var field: String? {
        readRejection(.registration, reason).known.lazy.compactMap(\.field).first
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SignedReason(domain: .registration, reason: reason)
            ReadOnlyLine(resubmissionWait(.registration, locale: appLocale))
                .fixedSize(horizontal: false, vertical: true)
            WrappingRows(spacing: 8) {
                if let field {
                    Button(t("settingsMore.takeMeToIt")) { onGoToField(field) }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
                // Beside the form rather than in place of it: somebody who now knows what
                // to change should not wait for a reply first.
                if needsHumanHelp(submissionCount) {
                    Button(t("settingsMore.getHelp")) { isAskingUs = true }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .sheet(isPresented: $isAskingUs) {
            SupportMessageSheet(
                repo: scope.repo,
                companyId: scope.companyId,
                title: t("settingsMore.getHelp"),
                about: "registration_rejected",
                showMessage: scope.showMessage
            )
        }
    }
}
