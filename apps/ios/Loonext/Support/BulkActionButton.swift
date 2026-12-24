import SwiftUI

/// One action in the bar shown while rows are selected.
@MainActor
struct BulkActionButton: View {
    let title: String
    let disabled: Bool
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) { Text(title).bulkActionPill() }
            .buttonStyle(.plain)
            .disabled(disabled)
    }
}

extension View {
    func bulkActionPill() -> some View {
        font(.golos(12.5, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(BrandColor.paper, in: Capsule())
    }
}
