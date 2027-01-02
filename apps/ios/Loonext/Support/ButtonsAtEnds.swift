import SwiftUI

/// The way out at the start of the line and the main button at its end, under each other when
/// their words don't fit beside each other: large text, or French. Then the main one is on top.
struct ButtonsAtEnds<First: View, Main: View>: View {
    @ViewBuilder let first: () -> First
    @ViewBuilder let main: () -> Main

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                first()
                Spacer(minLength: 8)
                main()
            }
            VStack(alignment: .leading, spacing: 8) {
                main()
                first()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
