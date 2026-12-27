import SwiftUI

/// Whether a quote reminds the customer by itself while they haven't answered (D290).
struct RemindChoice: View {
    @Binding var isOn: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Toggle(
            AppStrings.translate(appLocale, "quotes.remindChoice", [
                "first": String(Quotes.reminderDays.first),
                "last": String(Quotes.reminderDays.last),
            ]),
            isOn: $isOn
        )
        .tint(BrandColor.accentMark)
    }
}
