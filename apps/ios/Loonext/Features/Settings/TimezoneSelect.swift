import SwiftUI

/// Every time zone a US or Canadian number can be in, by name, plus the one already
/// stored if it is somewhere else. `stored` is empty until it loads.
func timezoneOptions(stored: String, locale: String?) -> [PickerOption<String>] {
    Set(Nanp.timezones + [stored])
        .filter { !$0.isEmpty }
        .map { PickerOption($0, title: TimestampFormat.timezoneLabel($0, locale: locale)) }
        .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
}

/// The time zone field for a business, a number and a contact (web: `TimezoneSelect`).
struct TimezoneSelect: View {
    let value: String
    var enabled: Bool = true
    let onSelect: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SearchablePicker(
            options: timezoneOptions(stored: value, locale: appLocale),
            selected: value,
            label: AppStrings.translate(appLocale, "settingsMore.timezone"),
            placeholder: AppStrings.translate(appLocale, "settingsMore.chooseTimezone"),
            enabled: enabled,
            onSelect: onSelect
        )
    }
}
