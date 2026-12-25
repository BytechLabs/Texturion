import SwiftUI

/// The theme switcher: the shared `SegmentedControl` with the three theme choices.
///
/// `theme` binds to `AppPrefs.theme` ("system" | "light" | "dark").
struct ThemeSegmentedControl: View {
    @Binding var theme: String

    @Environment(\.appLocale) private var appLocale

    private var options: [SegmentedOption<String>] {
        [
            SegmentedOption(
                AppPrefs.Theme.system,
                title: AppStrings.translate(appLocale, "account.themeSystem")
            ),
            SegmentedOption(
                AppPrefs.Theme.light,
                title: AppStrings.translate(appLocale, "account.themeLight")
            ),
            SegmentedOption(
                AppPrefs.Theme.dark,
                title: AppStrings.translate(appLocale, "account.themeDark")
            ),
        ]
    }

    var body: some View {
        SegmentedControl(
            options: options,
            selected: theme,
            label: AppStrings.translate(appLocale, "account.theme"),
            horizontalPadding: 4,
            labelLines: 2
        ) {
            theme = $0
        }
    }
}

#Preview("Theme switcher") {
    @Previewable @State var theme = AppPrefs.Theme.system
    return ThemeSegmentedControl(theme: $theme)
        .padding()
        .background(BrandColor.canvas)
}
