import SwiftUI

/// The app's own buttons: `.filled` for the one main action of a card, dialog or sheet, and
/// `.secondary` for the rest. The system draws a filled label white, which can't be read on
/// the light fills of the dark theme, and tints the others grey, which looks switched off.
struct CapsuleButtonStyle: ButtonStyle {
    let fill: Color
    let label: Color
    var minHeight: CGFloat?

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.controlSize) private var controlSize

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(controlSize == .small ? .golos(13, weight: .semibold) : .golos(15, weight: .medium))
            .foregroundStyle(label)
            .padding(padding)
            .frame(minHeight: minHeight)
            .background(fill, in: Capsule())
            .contentShape(TouchArea())
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.4)
    }

    private var padding: EdgeInsets {
        switch controlSize {
        case .large: EdgeInsets(top: 15, leading: 20, bottom: 15, trailing: 20)
        case .small: EdgeInsets(top: 7, leading: 12, bottom: 7, trailing: 12)
        default: EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16)
        }
    }
}

/// At least 44 points high, without moving anything around the button.
private struct TouchArea: Shape {
    func path(in rect: CGRect) -> Path {
        Path(rect.insetBy(dx: 0, dy: min(0, (rect.height - 44) / 2)))
    }
}

extension ButtonStyle where Self == CapsuleButtonStyle {
    static var filled: CapsuleButtonStyle { .filled(BrandColor.ink) }

    static func filled(_ fill: Color) -> CapsuleButtonStyle {
        CapsuleButtonStyle(fill: fill, label: BrandColor.paper)
    }

    static func filled(minHeight: CGFloat) -> CapsuleButtonStyle {
        CapsuleButtonStyle(fill: BrandColor.ink, label: BrandColor.paper, minHeight: minHeight)
    }

    static var secondary: CapsuleButtonStyle { .secondary(BrandColor.ink) }

    /// A wash of the label's own colour, so it shows on a card, a sheet and the page.
    static func secondary(_ label: Color) -> CapsuleButtonStyle {
        CapsuleButtonStyle(fill: label.opacity(0.1), label: label)
    }
}
