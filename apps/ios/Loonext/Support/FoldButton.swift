import SwiftUI

/// Opens and closes what sits below it, for the part most people never need.
struct FoldButton: View {
    let label: String
    @Binding var isOpen: Bool

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 6) {
                Text(label)
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small))
                    .rotationEffect(.degrees(isOpen ? 180 : 0))
                    .accessibilityHidden(true)
            }
        }
        .buttonStyle(.secondary)
    }
}
