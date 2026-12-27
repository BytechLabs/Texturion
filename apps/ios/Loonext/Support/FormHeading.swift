import SwiftUI

/// The heading over a group of rows in a form, written the way we wrote it. Before iOS 26 the
/// system turns the words of a plain section title into capitals. In a menu the plain title
/// is right.
struct FormHeading: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text).textCase(nil)
    }
}

extension Section where Parent == FormHeading, Content: View, Footer == EmptyView {
    @MainActor init(heading: String, @ViewBuilder content: () -> Content) {
        self.init(content: content, header: { FormHeading(heading) })
    }
}
