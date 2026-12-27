import SwiftUI

/// One option in `ChoiceCards`. `detail` says what choosing it means.
struct ChoiceOption<Value: Hashable> {
    let value: Value
    let title: String
    var detail: String?
    /// A figure at the far edge, such as a price. With large text it goes under the title.
    var trailing: String?
    /// The number `title` shows, which holding the row copies.
    var phoneNumber: String?

    init(
        _ value: Value,
        title: String,
        detail: String? = nil,
        trailing: String? = nil,
        phoneNumber: String? = nil
    ) {
        self.value = value
        self.title = title
        self.detail = detail
        self.trailing = trailing
        self.phoneNumber = phoneNumber
    }
}

/// #746: the one described choice, for a few options that each have a consequence worth
/// reading before choosing: who rings, what happens after hours, who may use a number
/// (web: `ChoiceCards`). A radio row for each option with its detail under the title.
/// Choosing the chosen option again does nothing. Three or four words with no
/// consequence are a `SegmentedControl`; a longer list is a `SelectField`.
///
/// `ChoiceCardsPatternGuardTests` fails on a hand-built radio row elsewhere.
struct ChoiceCards<Value: Hashable>: View {
    let options: [ChoiceOption<Value>]
    let selected: Value?
    var enabled: Bool
    let onSelect: @MainActor (Value) -> Void

    @Environment(\.dynamicTypeSize) private var textSize

    init(
        options: [ChoiceOption<Value>],
        selected: Value?,
        enabled: Bool = true,
        onSelect: @escaping @MainActor (Value) -> Void
    ) {
        self.options = options
        self.selected = selected
        self.enabled = enabled
        self.onSelect = onSelect
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(options.indices, id: \.self) { index in
                row(options[index])
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func row(_ option: ChoiceOption<Value>) -> some View {
        let isSelected = option.value == selected
        return Button {
            guard !isSelected else { return }
            onSelect(option.value)
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: isSelected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(isSelected ? BrandColor.olive : Color.secondary)
                    .padding(.top, 2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(option.title)
                        .font(.golos(16))
                        .foregroundStyle(Color.primary)
                    if textSize.isAccessibilitySize { figure(option) }
                    if let detail = option.detail {
                        Text(detail)
                            .font(.golos(13))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
                if !textSize.isAccessibilitySize { figure(option).fixedSize() }
            }
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityAddTraits(isSelected ? [.isSelected] : [])
        .phoneNumberCopyOnHold(option.phoneNumber)
    }

    @ViewBuilder
    private func figure(_ option: ChoiceOption<Value>) -> some View {
        if let trailing = option.trailing {
            Text(trailing)
                .font(.golos(16))
                .monospacedDigit()
                .foregroundStyle(Color.primary)
        }
    }
}
