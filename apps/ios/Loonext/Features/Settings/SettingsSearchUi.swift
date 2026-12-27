import SwiftUI

/// The section a setting is in, or that section's group when the setting has the section's own name.
func settingPlace(_ label: String, section: String, group: String) -> String? {
    [section, group].first { $0.caseInsensitiveCompare(label) != .orderedSame }
}

/// What the search found: each setting with where it lives.
/// A tap opens the section scrolled to the setting.
struct SettingsSearchResults: View {
    let query: String
    let visible: [SettingsSection]
    let onOpen: (SettingsSection, String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let results = searchPhoneSettings(query, locale: appLocale, visible: visible)
        if results.isEmpty {
            EmptyState(
                title: AppStrings.translate(
                    appLocale,
                    "settingsMore.searchEmpty",
                    ["query": query.trimmingCharacters(in: .whitespaces)]
                ),
                size: .panel
            )
        } else {
            PaperCard {
                ForEach(Array(results.enumerated()), id: \.element.id) { index, result in
                    if index > 0 { RowDivider() }
                    ItemRow(
                        title: result.label,
                        detail: settingPlace(
                            result.label,
                            section: AppStrings.translate(appLocale, result.section.titleKey),
                            group: AppStrings.translate(appLocale, result.group.titleKey)
                        ).map { TimedText(visible: $0, spoken: $0) },
                        onOpen: { onOpen(result.section, result.entry.anchor) }
                    )
                    .padding(.horizontal, 15)
                }
            }
        }
    }
}

/// Settings searched for "time zone", as the real search draws it: the box,
/// then the results. For the #238 accessibility audit and its screenshots.
@MainActor
func settingsSearchFixture() -> some View {
    SettingsSearchPreview()
}

private struct SettingsSearchPreview: View {
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let query = t("settingsMore.timezone")
        ScrollView {
            VStack(alignment: .leading, spacing: 13) {
                ScreenTitle(text: t("shell.settings"))
                SearchField(
                    query: .constant(query),
                    placeholder: t("settingsMore.searchPlaceholder"),
                    clearLabel: t("settingsMore.searchClear")
                )
                SettingsSearchResults(
                    query: query,
                    visible: Array(SettingsSection.allCases),
                    onOpen: { _, _ in }
                )
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 24)
        }
        .background(BrandColor.canvas)
    }
}
