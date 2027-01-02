import SwiftUI

/// A name with its time, or words with their button, on one line. In large text the second
/// goes under the first, so neither is cut and no word breaks in two.
///
/// The first one takes the free width with `.frame(maxWidth: .infinity, alignment: .leading)`,
/// not with a `Spacer`, which would grow downwards in large text.
struct BesideOrUnder<Content: View>: View {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 3
    @ViewBuilder let content: () -> Content

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: lineSpacing))
            : AnyLayout(HStackLayout(spacing: spacing))
        layout { content() }
    }
}
