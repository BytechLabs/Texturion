import SwiftUI

/// An underlined link that belongs to the sentence above it. Any other action is a
/// `.secondary` button.
struct LinkButton: View {
    let title: String
    let action: @MainActor () -> Void

    init(_ title: String, action: @escaping @MainActor () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.golos(14, weight: .medium))
                .underline()
                .foregroundStyle(BrandColor.ink)
                .multilineTextAlignment(.leading)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
