import SwiftUI

/// #726: one option in a row of choices.
///
/// A chosen chip is filled and carries a check; an unchosen one looks like any
/// other secondary button, so a single option is never mistaken for the answer.
/// The one chip every single-choice row on the phone uses: language, lead
/// source, work phase, the photo tool, the task pickers. The Android twin is
/// `ChoiceChip` in `ui/common`.
struct ChoiceChip: View {
    let label: String
    let chosen: Bool
    var disabled: Bool = false
    /// Drawn before the label until the chip is chosen: "plus" on one that adds a choice.
    var systemImage: String? = nil
    /// Said after the label, and shown as `noteSymbol`.
    var note: String? = nil
    var noteSymbol: String? = nil
    /// A touch-target floor for rows that sit among larger controls.
    var minHeight: CGFloat? = nil
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if let symbol = chosen ? "checkmark" : systemImage {
                    Image(systemName: symbol)
                        .font(.scaled(IconSize.small, weight: .bold))
                        .accessibilityHidden(true)
                }
                Text(label)
                    .font(.golos(13, weight: .semibold))
                if note != nil, let noteSymbol {
                    Image(systemName: noteSymbol)
                        .font(.scaled(IconSize.small, weight: .medium))
                        .accessibilityHidden(true)
                }
            }
            .foregroundStyle(chosen ? BrandColor.paper : BrandColor.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .frame(minHeight: minHeight)
            .background(chosen ? BrandColor.ink : BrandColor.ink.opacity(0.1), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .accessibilityLabel([label, note].compactMap { $0 }.joined(separator: ", "))
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }
}
