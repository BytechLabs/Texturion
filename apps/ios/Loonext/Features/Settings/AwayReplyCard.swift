import SwiftUI

private let awayReplyTokens = ["first_name", "business_name"]

/// Whether customers are texted back while the business is closed, and with what.
@MainActor
struct AwayReplyCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let onOpenHours: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        CompanySwitchCard(
            anchor: "away-reply",
            scope: scope,
            settingKey: "away_enabled",
            saved: company.away_enabled,
            onByDefault: false,
            label: t("settings.awayEnable"),
            summary: MergeFields.messageInBox(sent, words: words),
            notice: { on in
                AnyView(Group {
                    // #721: with no hours set, only a closed date sends the reply.
                    if on, !hasBusinessHours(company.business_hours) {
                        ReachNote(text: t("settings.awayNoHours"))
                        Button(t("settings.afterHoursSetHours")) { onOpenHours() }
                            .buttonStyle(.secondary)
                            .padding(.top, 8)
                    }
                    if on, let savedAdvice, savedAdvice.tone == .warn {
                        EmergencyNotice(notice: savedAdvice)
                    }
                })
            },
            onCompanyUpdated: onCompanyUpdated
        ) { on in
            if on { form }
        }
    }

    private var words: [String: String] {
        MergeFields.messageWords(awayReplyTokens, businessName: company.name, locale: appLocale)
    }

    private var form: some View {
        AutoMessageForm(
            scope: scope,
            settingKey: "away_message",
            label: t("settings.awayMessageLabel"),
            words: words,
            saved: company.away_message,
            defaultText: awayDefaultText(company),
            onCompanyUpdated: onCompanyUpdated
        ) { message in
            // What needs changing stands above, whether the card is open or not.
            if let advice = advice(on: message), advice.tone == .hint {
                EmergencyNotice(notice: advice)
            }
        }
    }

    private var sent: String { company.away_message ?? awayDefaultText(company) }
    private var savedAdvice: AwayEmergencyNotice? { advice(on: sent) }

    /// With the emergency alert off, the Emergency card says so.
    private func advice(on message: String) -> AwayEmergencyNotice? {
        guard company.emergency_keyword_enabled else { return nil }
        return awayEmergencyNotice(
            emergencyEnabled: true,
            awayMessage: message,
            keywords: company.effectiveEmergencyWords,
            locale: appLocale
        )
    }
}

/// The product's own away message, in the language the business works in.
func awayDefaultText(_ company: CompanyView) -> String {
    defaultMessage(
        locale: company.locale,
        key: "settings.awayDefault",
        custom: company.away_message,
        effective: company.away_effective_message
    )
}

/// Where the away message and the emergency alert disagree.
struct EmergencyNotice: View {
    let notice: AwayEmergencyNotice?

    var body: some View {
        if let notice {
            ReachNote(text: notice.text, tone: notice.tone == .warn ? .warn : .neutral)
        }
    }
}
