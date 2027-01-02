import SwiftUI

/// A whole page with little on it, in the middle of the screen: a step to get past, or a notice.
/// It scrolls when it doesn't fit (large text, or the keyboard is open), so its button is
/// always within reach.
struct ScrollingPage<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        GeometryReader { screen in
            ScrollView {
                content()
                    .frame(maxWidth: .infinity, minHeight: screen.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}
