import SwiftUI

/// Something to do about one line of a list.
struct LineAction: Identifiable {
    let id: String
    let label: String
    var isDestructive = false
    let onSelect: @MainActor () -> Void
}

/// What can be done with one line or one row, as the buttons of a menu.
struct LineActionButtons: View {
    let actions: [LineAction]

    var body: some View {
        ForEach(actions) { action in
            Button(role: action.isDestructive ? .destructive : nil) {
                action.onSelect()
            } label: {
                Text(action.label)
            }
        }
    }
}
