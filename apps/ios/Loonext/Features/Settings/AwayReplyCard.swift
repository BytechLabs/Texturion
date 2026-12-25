import SwiftUI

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
        SettingsCard(title: t("settings.awayTitle"), anchor: "away-reply") {
            CompanySwitchRow(
                scope: scope,
                settingKey: "away_enabled",
                saved: company.away_enabled,
                onByDefault: false,
                label: t("settings.awayEnable"),
                onCompanyUpdated: onCompanyUpdated
            ) { on in
                if on {
                    // #721: with no hours set, only a closed date sends the reply.
                    if !hasBusinessHours(company.business_hours) {
                        ReachNote(text: t("settings.awayNoHours"))
                        Button(t("settings.afterHoursSetHours")) { onOpenHours() }
                            .buttonStyle(.secondary)
                            .padding(.top, 8)
                    }
                    form
                }
            }
        }
    }

    private var form: some View {
        AutoMessageForm(
            scope: scope,
            settingKey: "away_message",
            label: t("settings.awayMessageLabel"),
            hint: t("settings.awayHint"),
            saved: company.away_message,
            defaultText: awayDefaultText(company),
            onCompanyUpdated: onCompanyUpdated
        ) { message in
            // {first_name} gets a sample name: the away reply does carry the contact's.
            let preview = applyMergeFields(
                message,
                contactName: sampleFirstName,
                businessName: company.name
            )
            if preview != message {
                PreviewBubble(label: t("settings.awayPreviewLabel"), text: preview)
            }
            // With the emergency alert off, the Emergency card says so.
            if company.emergency_keyword_enabled {
                EmergencyNotice(
                    notice: awayEmergencyNotice(
                        emergencyEnabled: true,
                        awayMessage: message,
                        keywords: company.effectiveEmergencyWords,
                        locale: appLocale
                    )
                )
            }
        }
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
