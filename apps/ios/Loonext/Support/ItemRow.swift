import SwiftUI

/// #731: a row's name, which a group heading must stay clearly smaller than.
enum ItemRowStyle {
    static let titleSize: CGFloat = 15
}

/// One thing in a list: who it is, a line about it, one figure and one state.
/// There is no slot for a button. Pressing the row opens what can be done with the
/// thing, so a list never repeats the same actions on every line. A row with nothing
/// to open leaves out `onOpen` and draws no arrow. A row about a phone number passes it
/// as `copyValue`, so holding the row copies it. A row that unfolds what is under it passes
/// `isExpanded`, and one that leaves the app `isExternal`. With large text the figure stands
/// under the name, which would otherwise be squeezed to a few letters on each line.
@MainActor
struct ItemRow<Leading: View, Sign: View>: View {
    @Environment(\.dynamicTypeSize) private var textSize

    let title: String
    let copyValue: String?
    let detail: TimedText?
    let detailLines: Int
    let value: String?
    /// What VoiceOver says in place of `value`, when it is a compact time.
    let valueSpoken: String?
    let isExpanded: Bool?
    let isExternal: Bool
    let onOpen: (@MainActor () -> Void)?
    let leading: Leading
    let sign: Sign

    init(
        title: String,
        copyValue: String? = nil,
        detail: TimedText? = nil,
        detailLines: Int = 2,
        value: String? = nil,
        valueSpoken: String? = nil,
        isExpanded: Bool? = nil,
        isExternal: Bool = false,
        onOpen: (@MainActor () -> Void)? = nil,
        @ViewBuilder leading: () -> Leading,
        @ViewBuilder sign: () -> Sign
    ) {
        self.title = title
        self.copyValue = copyValue
        self.detail = detail
        self.detailLines = detailLines
        self.value = value
        self.valueSpoken = valueSpoken
        self.isExpanded = isExpanded
        self.isExternal = isExternal
        self.onOpen = onOpen
        self.leading = leading()
        self.sign = sign()
    }

    var body: some View {
        if let onOpen {
            Button { onOpen() } label: { content }
                .buttonStyle(.plain)
                .phoneNumberCopyOnHold(copyValue)
        } else {
            content.phoneNumberCopyOnHold(copyValue)
        }
    }

    private var arrow: String {
        if isExternal { return "arrow.up.right.square" }
        guard let isExpanded else { return "chevron.right" }
        return isExpanded ? "chevron.up" : "chevron.down"
    }

    @ViewBuilder private var figure: some View {
        if let value {
            let isUnderName = textSize.isAccessibilitySize
            Text(value)
                .accessibilityLabel(valueSpoken ?? value)
                .font(isUnderName ? .golos(12) : .golos(15, weight: .medium))
                .foregroundStyle(isUnderName ? BrandColor.muted600 : BrandColor.ink)
        }
    }

    private var content: some View {
        HStack(spacing: 12) {
            leading
            VStack(alignment: .leading, spacing: 2) {
                WrappingRows(spacing: 8) {
                    Text(title)
                        .font(.golos(ItemRowStyle.titleSize))
                        .foregroundStyle(BrandColor.ink)
                    sign
                }
                if let detail {
                    Text(detail.visible)
                        .spokenAs(detail)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                        .lineLimit(detailLines)
                }
                if textSize.isAccessibilitySize { figure }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !textSize.isAccessibilitySize { figure }
            if onOpen != nil {
                Image(systemName: arrow)
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted250)
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

extension ItemRow where Leading == EmptyView {
    init(
        title: String,
        copyValue: String? = nil,
        detail: TimedText? = nil,
        detailLines: Int = 2,
        value: String? = nil,
        valueSpoken: String? = nil,
        isExpanded: Bool? = nil,
        isExternal: Bool = false,
        onOpen: (@MainActor () -> Void)? = nil,
        @ViewBuilder sign: () -> Sign
    ) {
        self.init(
            title: title, copyValue: copyValue, detail: detail, detailLines: detailLines, value: value,
            valueSpoken: valueSpoken, isExpanded: isExpanded, isExternal: isExternal, onOpen: onOpen,
            leading: { EmptyView() }, sign: sign
        )
    }
}

extension ItemRow where Leading == EmptyView, Sign == EmptyView {
    init(
        title: String,
        copyValue: String? = nil,
        detail: TimedText? = nil,
        detailLines: Int = 2,
        value: String? = nil,
        valueSpoken: String? = nil,
        isExpanded: Bool? = nil,
        isExternal: Bool = false,
        onOpen: (@MainActor () -> Void)? = nil
    ) {
        self.init(
            title: title, copyValue: copyValue, detail: detail, detailLines: detailLines, value: value,
            valueSpoken: valueSpoken, isExpanded: isExpanded, isExternal: isExternal, onOpen: onOpen,
            leading: { EmptyView() }, sign: { EmptyView() }
        )
    }
}

/// The arrow at the end of a row that opens something.
struct RowChevron: View {
    var body: some View {
        Image(systemName: "chevron.right")
            .font(.scaled(IconSize.small, weight: .semibold))
            .foregroundStyle(BrandColor.muted500)
            .accessibilityHidden(true)
    }
}
