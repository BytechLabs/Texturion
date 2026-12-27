import SwiftUI

/// One choice in a `SegmentedControl`.
struct SegmentedOption<Value: Hashable> {
    let value: Value
    let title: String

    init(_ value: Value, title: String) {
        self.value = value
        self.title = title
    }
}

/// #733: the one segmented control, the Paper & Olive one: an inset capsule track with
/// an ink pill under the chosen segment and muted labels on the rest (web:
/// `SegmentedControl`). It is not the flat grey system `.segmented` Picker, which the
/// guard now refuses.
///
/// `fill` stretches the segments across the width the track is given; off, the track
/// hugs its labels. `compact` is the smaller size for a header row. Reach it with a
/// binding, or with `selected` and `onSelect` where a choice has a side effect.
struct SegmentedControl<Value: Hashable>: View {
    enum Size { case regular, compact }

    let options: [SegmentedOption<Value>]
    let selected: Value
    let onSelect: @MainActor (Value) -> Void
    var size: Size
    var fill: Bool
    var horizontalPadding: CGFloat?
    var minSegmentWidth: CGFloat?
    var minSegmentHeight: CGFloat?
    var labelLines: Int
    /// What VoiceOver says for the whole group, such as "Theme".
    var label: String?

    init(
        options: [SegmentedOption<Value>],
        selected: Value,
        size: Size = .regular,
        fill: Bool = true,
        label: String? = nil,
        horizontalPadding: CGFloat? = nil,
        minSegmentWidth: CGFloat? = nil,
        minSegmentHeight: CGFloat? = nil,
        labelLines: Int = 1,
        onSelect: @escaping @MainActor (Value) -> Void
    ) {
        self.options = options
        self.selected = selected
        self.size = size
        self.fill = fill
        self.label = label
        self.horizontalPadding = horizontalPadding
        self.minSegmentWidth = minSegmentWidth
        self.minSegmentHeight = minSegmentHeight
        self.labelLines = labelLines
        self.onSelect = onSelect
    }

    init(
        options: [SegmentedOption<Value>],
        selection: Binding<Value>,
        size: Size = .regular,
        fill: Bool = true,
        label: String? = nil
    ) {
        self.init(
            options: options,
            selected: selection.wrappedValue,
            size: size,
            fill: fill,
            label: label,
            onSelect: { next in selection.wrappedValue = next }
        )
    }

    var body: some View {
        let row = fill ? AnyLayout(SegmentRow(spacing: 4)) : AnyLayout(HStackLayout(spacing: 4))
        return row {
            ForEach(options, id: \.value) { option in
                segment(option)
            }
        }
        .padding(4)
        .background(BrandColor.insetDeep, in: Capsule())
        .animation(.easeInOut(duration: 0.15), value: selected)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label ?? "")
    }

    private func segment(_ option: SegmentedOption<Value>) -> some View {
        let isSelected = option.value == selected
        return Button {
            onSelect(option.value)
        } label: {
            segmentLabel(option, isSelected: isSelected)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(option.title)
        .accessibilityAddTraits(isSelected ? [.isSelected] : [])
    }

    private func segmentLabel(_ option: SegmentedOption<Value>, isSelected: Bool) -> some View {
        let tight = size == .compact
        let minHeight: CGFloat = tight ? 32 : 36
        return Text(option.title)
            .font(.golos(tight ? 12 : 12.5, weight: .semibold))
            .monospacedDigit()
            .multilineTextAlignment(.center)
            .lineLimit(labelLines)
            .foregroundStyle(isSelected ? BrandColor.paper : BrandColor.muted700)
            .frame(maxWidth: fill ? CGFloat.infinity : nil)
            .padding(.horizontal, horizontalPadding ?? (tight ? 12 : 14))
            .padding(.vertical, tight ? 7 : 9)
            .frame(
                minWidth: minSegmentWidth,
                minHeight: minSegmentHeight ?? (labelLines > 1 ? 44 : minHeight)
            )
            .background(isSelected ? BrandColor.ink : Color.clear, in: Capsule())
            .contentShape(Capsule())
    }
}

/// Segments of equal width, unless a word would break in its share: then each gets the width
/// of its own words and an equal part of what is left.
struct SegmentRow: Layout {
    let spacing: CGFloat

    static func widths(natural: [CGFloat], available: CGFloat) -> [CGFloat] {
        guard !natural.isEmpty else { return [] }
        let share = available / CGFloat(natural.count)
        let spare = available - natural.reduce(0, +)
        guard spare >= 0, natural.contains(where: { $0 > share }) else {
            return natural.map { _ in max(share, 0) }
        }
        return natural.map { $0 + spare / CGFloat(natural.count) }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let natural = subviews.map { $0.sizeThatFits(.unspecified).width }
        let gaps = spacing * CGFloat(max(subviews.count - 1, 0))
        let width = proposal.width ?? natural.reduce(gaps, +)
        let widths = Self.widths(natural: natural, available: width - gaps)
        let heights = zip(subviews, widths).map { $0.sizeThatFits(ProposedViewSize(width: $1, height: nil)).height }
        return CGSize(width: width, height: heights.max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let natural = subviews.map { $0.sizeThatFits(.unspecified).width }
        let gaps = spacing * CGFloat(max(subviews.count - 1, 0))
        var x = bounds.minX
        for (segment, width) in zip(subviews, Self.widths(natural: natural, available: bounds.width - gaps)) {
            segment.place(
                at: CGPoint(x: x, y: bounds.midY),
                anchor: .leading,
                proposal: ProposedViewSize(width: width, height: bounds.height)
            )
            x += width + spacing
        }
    }
}

#Preview("Segmented control") {
    @Previewable @State var choice = 1
    return VStack(spacing: 16) {
        SegmentedControl(
            options: [
                SegmentedOption(0, title: "Open"),
                SegmentedOption(1, title: "Mine"),
                SegmentedOption(2, title: "All"),
            ],
            selection: $choice
        )
        SegmentedControl(
            options: [
                SegmentedOption(0, title: "Messages"),
                SegmentedOption(1, title: "Calls"),
            ],
            selection: $choice,
            fill: false
        )
    }
    .padding()
    .background(BrandColor.canvas)
}
