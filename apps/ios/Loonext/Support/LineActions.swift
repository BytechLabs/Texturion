import SwiftUI

/// Something to do about one line of a list.
struct LineAction: Identifiable {
    let id: String
    let label: String
    /// What it says under a button that already says the rest, such as "Cash".
    var short: String?
    var isDestructive = false
    let onSelect: @MainActor () -> Void
}

/// What can be done with one line or one row, as the buttons of a menu.
struct LineActionButtons: View {
    let actions: [LineAction]
    var isShort = false

    var body: some View {
        ForEach(actions) { action in
            Button(role: action.isDestructive ? .destructive : nil) {
                action.onSelect()
            } label: {
                Text(isShort ? action.short ?? action.label : action.label)
            }
        }
    }
}
