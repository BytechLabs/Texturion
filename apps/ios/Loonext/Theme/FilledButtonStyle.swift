import SwiftUI

/// The filled button a card, dialog or sheet has one of. `.borderedProminent` always
/// draws its label white, which can't be read on the light fills of the dark theme.
struct FilledButtonStyle: ButtonStyle {
    let fill: Color

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.controlSize) private var controlSize

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(BrandColor.paper)
            .padding(.horizontal, controlSize == .large ? 20 : 14)
            .padding(.vertical, controlSize == .large ? 15 : 7)
            .background(fill, in: Capsule())
            .contentShape(Capsule())
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.4)
    }
}

extension ButtonStyle where Self == FilledButtonStyle {
    static var filled: FilledButtonStyle { FilledButtonStyle(fill: BrandColor.ink) }

    static func filled(_ fill: Color) -> FilledButtonStyle { FilledButtonStyle(fill: fill) }
}
