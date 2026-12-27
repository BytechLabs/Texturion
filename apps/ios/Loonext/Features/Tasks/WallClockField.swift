import SwiftUI

/// A time as "13:00", on the business's clock whatever this phone's says.
struct WallClockField: View {
    let label: String
    let value: String
    let onChange: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(label)
            DatePicker(
                label,
                selection: Binding(
                    get: { wallClockDate(value) },
                    set: { onChange(wallClockHhmm($0)) }
                ),
                displayedComponents: .hourAndMinute
            )
            .labelsHidden()
            .environment(\.timeZone, .gmt)
            .environment(\.locale, Locale(identifier: appLocale))
            .frame(minHeight: 44)
        }
    }
}
