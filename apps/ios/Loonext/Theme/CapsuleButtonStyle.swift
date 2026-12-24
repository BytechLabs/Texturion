import SwiftUI

/// The app's own buttons: `.filled` for the one main action of a card, dialog or sheet, and
/// `.secondary` for the rest. The system draws a filled label white, which can't be read on
/// the light fills of the dark theme, and tints the others grey, which looks switched off.
struct CapsuleButtonStyle: ButtonStyle {
    let fill: Color
    let label: Color

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.controlSize) private var controlSize

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(label)
            .padding(padding)
            .background(fill, in: Capsule())
            .contentShape(Capsule())
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.4)
    }

    private var padding: EdgeInsets {
        switch controlSize {
        case .large: EdgeInsets(top: 15, leading: 20, bottom: 15, trailing: 20)
        case .small: EdgeInsets(top: 5, leading: 10, bottom: 5, trailing: 10)
        default: EdgeInsets(top: 7, leading: 14, bottom: 7, trailing: 14)
        }
    }
}

extension ButtonStyle where Self == CapsuleButtonStyle {
    static var filled: CapsuleButtonStyle { .filled(BrandColor.ink) }

    static func filled(_ fill: Color) -> CapsuleButtonStyle {
        CapsuleButtonStyle(fill: fill, label: BrandColor.paper)
    }

    static var secondary: CapsuleButtonStyle { .secondary(BrandColor.ink) }

    /// A wash of the label's own colour, so it shows on a card, a sheet and the page.
    static func secondary(_ label: Color) -> CapsuleButtonStyle {
        CapsuleButtonStyle(fill: label.opacity(0.1), label: label)
    }
}
