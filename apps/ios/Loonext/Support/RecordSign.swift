import SwiftUI

/// Something out of the ordinary about a conversation or a task, by its own sign and one word.
struct RecordSign: View {
    let symbol: String
    let label: String
    var isAlert = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: symbol)
                .font(.scaled(IconSize.small, weight: .medium))
                .accessibilityHidden(true)
            Text(label).font(.golos(13, weight: .semibold))
        }
        .foregroundStyle(isAlert ? BrandColor.destructive : BrandColor.ink)
        .accessibilityElement(children: .combine)
    }
}
