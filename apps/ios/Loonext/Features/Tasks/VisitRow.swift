import SwiftUI

/// A visit in a list that is about to be saved. The tick takes it along or leaves it out, and
/// pressing the rest changes it.
struct VisitRow<Words: View>: View {
    let title: String
    /// Off, nothing happens to it.
    let isOn: Bool
    /// Nil where there is nothing to choose between.
    let onToggle: (@MainActor () -> Void)?
    /// Nil for one that this list can't change.
    let onOpen: (@MainActor () -> Void)?
    @ViewBuilder let words: () -> Words

    var body: some View {
        HStack(spacing: 0) {
            if let onToggle { tick(onToggle) }
            if let onOpen {
                Button(action: onOpen) { OpensRow(words: words).padding(.leading, edge) }
                    .buttonStyle(.plain)
            } else {
                VStack(alignment: .leading, spacing: 2, content: words)
                    .multilineTextAlignment(.leading)
                    .padding(.vertical, 10)
                    .padding(.leading, edge)
                    .padding(.trailing, 14)
                Spacer(minLength: 0)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .background(isOn ? BrandColor.limeChip : BrandColor.insetDeep, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var edge: CGFloat { onToggle == nil ? 14 : 0 }

    private func tick(_ onToggle: @escaping @MainActor () -> Void) -> some View {
        Button {
            Haptics.tap()
            onToggle()
        } label: {
            Image(systemName: isOn ? "checkmark.square.fill" : "square")
                .font(.scaled(IconSize.large))
                .foregroundStyle(isOn ? BrandColor.ink : BrandColor.muted600)
                .frame(minWidth: 48, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(isOn ? [.isToggle, .isSelected] : .isToggle)
    }
}

/// Words that open something, with the arrow that says so.
struct OpensRow<Words: View>: View {
    @ViewBuilder let words: () -> Words

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2, content: words)
                .multilineTextAlignment(.leading)
                .padding(.vertical, 10)
            Spacer(minLength: 0)
            RowChevron()
        }
        .padding(.trailing, 14)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}
