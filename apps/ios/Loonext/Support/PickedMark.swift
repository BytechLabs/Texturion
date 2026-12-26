import SwiftUI

/// The start of a row while rows are being picked: a box, filled with a tick when picked. It takes
/// the place and the size of what the row shows there, so picking moves nothing.
struct PickedMark: View {
    let isPicked: Bool
    var size: CGFloat = 44

    var body: some View {
        Image(systemName: isPicked ? "checkmark.square.fill" : "square")
            .font(.scaled(IconSize.large))
            .foregroundStyle(isPicked ? BrandColor.olive : BrandColor.muted500)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }

    /// What lies behind a picked row, on every list.
    static let rowTint = BrandColor.olive.opacity(0.12)
}
