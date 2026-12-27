import SwiftUI

/// One line on Calls that turns on the text a missed caller gets. `TextBackSheet` shows its words
/// first. Put away with the cross, it stays away for that workspace on this device.
struct TextBackOffer: View {
    let onOpen: @MainActor () -> Void

    @AppStorage private var isPutAway: Bool
    @Environment(\.appLocale) private var appLocale

    init(companyId: String, onOpen: @escaping @MainActor () -> Void) {
        self.onOpen = onOpen
        _isPutAway = AppStorage(wrappedValue: false, "text_back_offer_put_away_\(companyId)")
    }

    var body: some View {
        if !isPutAway {
            // At the largest text sizes the words take several lines, which a capsule would cut.
            let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
            HStack(spacing: 0) {
                Button {
                    Haptics.tap()
                    onOpen()
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "text.bubble")
                            .font(.scaled(IconSize.standard, weight: .medium))
                            .accessibilityHidden(true)
                        Text(AppStrings.translate(appLocale, "settings.textBackSwitch"))
                            .font(.golos(13, weight: .medium))
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(BrandColor.ink)
                    .padding(.leading, 14)
                    .padding(.vertical, 8)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                Button {
                    Haptics.tap()
                    isPutAway = true
                } label: {
                    Image(systemName: "xmark")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .foregroundStyle(BrandColor.muted600)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(AppStrings.translate(appLocale, "thread.notNow"))
            }
            .background(BrandColor.paper, in: shape)
            .overlay { shape.strokeBorder(BrandColor.insetDeep, lineWidth: 1).allowsHitTesting(false) }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The text a missed caller gets, and the one button that turns it on.
@MainActor
struct TextBackSheet: View {
    let repo: SettingsRepository
    let company: CompanyView
    let onTurnedOn: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var isPending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var words: String {
        MergeFields.messageInBox(
            defaultMessage(
                locale: company.locale,
                key: "settings.textBackDefault",
                custom: company.mctb_message,
                effective: company.mctb_effective_message
            ),
            words: MergeFields.messageWords(
                missedCallTokens, businessName: company.name, locale: appLocale
            )
        )
    }

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "settings.textBackSwitch"),
            message: AppStrings.translate(appLocale, "shell.textBackOfferBody"),
            confirmLabel: AppStrings.translate(appLocale, "misc.turnOn"),
            pending: isPending,
            error: error,
            onConfirm: { Task { await turnOn() } },
            onDismiss: onDismiss
        ) {
            PreviewBubble(
                label: AppStrings.translate(appLocale, "shell.textBackOfferWords"),
                text: words
            )
        }
    }

    private func turnOn() async {
        isPending = true
        error = nil
        defer { isPending = false }
        do {
            _ = try await repo.updateCompany(
                company.id, patch: .object(["mctb_enabled": .bool(true)])
            )
            Haptics.confirm()
            onTurnedOn()
        } catch {
            self.error = error.userMessage
        }
    }
}
