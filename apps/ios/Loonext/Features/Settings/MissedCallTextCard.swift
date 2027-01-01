import SwiftUI

/// Sent with no contact name, because most of these callers are new.
let missedCallTokens = ["business_name"]

/// Whether a caller nobody answered gets a text, and what it says.
@MainActor
struct MissedCallTextCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        CompanySwitchCard(
            anchor: "missed-call-text-back",
            scope: scope,
            settingKey: "mctb_enabled",
            saved: company.mctb_enabled,
            onByDefault: false,
            label: t("settings.textBackSwitch"),
            supporting: t("settings.textBackSwitchHelp"),
            summary: MergeFields.messageInBox(company.mctb_message ?? defaultText, words: words),
            notice: { _ in
                AnyView(Group {
                    if onlyHostedNumbers(company) {
                        ReachNote(text: t("settings.callingHostedOnly"))
                    }
                })
            },
            onCompanyUpdated: onCompanyUpdated
        ) { on in
            if on { form }
        }
    }

    private var words: [String: String] {
        MergeFields.messageWords(missedCallTokens, businessName: company.name, locale: appLocale)
    }

    private var defaultText: String { missedCallDefaultText(company) }

    private var form: some View {
        AutoMessageForm(
            scope: scope,
            settingKey: "mctb_message",
            label: t("settings.textBackMessageLabel"),
            words: words,
            saved: company.mctb_message,
            defaultText: defaultText,
            onCompanyUpdated: onCompanyUpdated
        ) { _ in EmptyView() }
    }
}

/// The product's own text to a missed caller, in the language the business works in.
func missedCallDefaultText(_ company: CompanyView) -> String {
    defaultMessage(
        locale: company.locale,
        key: "settings.textBackDefault",
        custom: company.mctb_message,
        effective: company.mctb_effective_message
    )
}
