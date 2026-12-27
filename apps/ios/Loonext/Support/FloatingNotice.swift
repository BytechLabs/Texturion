import SwiftUI

extension View {
    /// The surface of a short notice that floats over a screen: glass on iOS 26, and the
    /// material `ToastView` uses on iOS 17 and 18.
    @ViewBuilder
    func floatingNotice() -> some View {
        if #available(iOS 26.0, *) {
            glassEffect(.regular)
        } else {
            background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
    }
}
