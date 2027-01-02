import SwiftUI

extension View {
    /// The cursor is in this field, with the keyboard up, as soon as it shows.
    ///
    /// On a slow phone a sheet that is still opening takes it away again, and then there is
    /// nothing to type with. So it is asked for until it has stayed a moment.
    func startsFocused(_ isFocused: FocusState<Bool>.Binding, if isWanted: Bool = true) -> some View {
        onAppear { if isWanted { isFocused.wrappedValue = true } }
            .task { if isWanted { await keepFocus(isFocused) } }
    }
}

@MainActor
private func keepFocus(_ isFocused: FocusState<Bool>.Binding) async {
    var stayed = 0
    for _ in 0 ..< 20 where stayed < 4 {
        try? await Task.sleep(for: .milliseconds(250))
        if Task.isCancelled { return }
        if isFocused.wrappedValue {
            stayed += 1
        } else if isCursorInAField {
            // They have gone on to another field.
            return
        } else {
            stayed = 0
            isFocused.wrappedValue = true
        }
    }
}

/// Whether the cursor is in any field on the screen.
@MainActor
private var isCursorInAField: Bool {
    UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .contains(where: \.holdsCursor)
}

private extension UIView {
    var holdsCursor: Bool { isFirstResponder || subviews.contains(where: \.holdsCursor) }
}
