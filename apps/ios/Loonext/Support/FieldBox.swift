import SwiftUI

extension View {
    /// A text field's box, with the field's name above it so the name stays in view while typing.
    /// `isRefused` draws it as wrong; say why right under it.
    func fieldBox(_ label: String, isRefused: Bool = false) -> some View {
        modifier(FieldBox(label: label, isRefused: isRefused))
    }
}

private struct FieldBox: ViewModifier {
    let label: String
    let isRefused: Bool

    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 44

    func body(content: Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
            content
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .accessibilityLabel(label)
                .frame(minHeight: height)
                .padding(.horizontal, 14)
                .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(isRefused ? BrandColor.destructive : BrandColor.insetDeep, lineWidth: 1)
                )
        }
    }
}
