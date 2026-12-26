import SwiftUI

private struct PanelIsLineKey: EnvironmentKey {
    static let defaultValue = false
}

private extension EnvironmentValues {
    /// Inside `PanelLines`, where a panel is one line until it is pressed.
    var panelIsLine: Bool {
        get { self[PanelIsLineKey.self] }
        set { self[PanelIsLineKey.self] = newValue }
    }
}

/// D247: the panels nobody keeps open, a line each in one card. Pass only the ones with something in them.
struct PanelLines<Panel: View>: View {
    let ids: [String]
    @ViewBuilder let panel: (String) -> Panel

    var body: some View {
        PaperCard {
            ForEach(Array(ids.enumerated()), id: \.element) { index, id in
                if index > 0 { RowDivider() }
                panel(id)
            }
        }
        .environment(\.panelIsLine, true)
    }
}

/// One panel of For you. As a line it is its name and the one figure that says
/// whether to look, and pressing it opens the rest where it stands.
struct PanelSection<Action: View, Content: View>: View {
    private let label: String
    private let figure: String?
    private let glance: TimedText?
    private let alert: String?
    private let action: Action?
    private let content: Content

    @Environment(\.panelIsLine) private var isLine
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var isOpen = false

    /// - Parameters:
    ///   - figure: What it adds up to.
    ///   - glance: The same for the line alone, where the open panel leads with it.
    ///   - alert: Only for something wrong.
    ///   - action: A control that changes what the panel shows.
    init(
        _ label: String,
        figure: String? = nil,
        glance: TimedText? = nil,
        alert: String? = nil,
        @ViewBuilder action: () -> Action,
        @ViewBuilder content: () -> Content
    ) {
        self.label = label
        self.figure = figure
        self.glance = glance
        self.alert = alert
        self.action = action()
        self.content = content()
    }

    var body: some View {
        if isLine {
            line
            if isOpen {
                RowDivider()
                VStack(alignment: .leading, spacing: 0) {
                    if let action {
                        action
                            .frame(maxWidth: .infinity, alignment: .trailing)
                            .padding(.horizontal, 14)
                            .padding(.top, 6)
                    }
                    content
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(BrandColor.inset)
            }
        } else {
            VStack(alignment: .leading, spacing: 7) {
                heading
                PaperCard { content }
            }
        }
    }

    private var line: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(label)
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    // Opened, the rows say it themselves.
                    if !isOpen { alertText(size: 12) }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                if let said = figure.map(plainText) ?? glance, figure != nil || !isOpen {
                    Text(said.visible)
                        .font(.golos(13.5))
                        .monospacedDigit()
                        .lineLimit(1)
                        .accessibilityLabel(said.spoken)
                }
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .rotationEffect(.degrees(isOpen ? 180 : 0))
                    .accessibilityHidden(true)
            }
            .foregroundStyle(BrandColor.muted600)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isHeader)
    }

    /// Past large text what stands at the end drops under the name.
    private var heading: some View {
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
        return layout {
            SectionLabel(label).accessibilityAddTraits(.isHeader)
            alertText(size: SectionHeadingStyle.size)
            if !textSize.isAccessibilitySize { Spacer(minLength: 0) }
            if let action {
                action
            } else if let figure {
                SectionLabel(figure)
            }
        }
        .padding(.horizontal, 6)
    }

    @ViewBuilder
    private func alertText(size: CGFloat) -> some View {
        if let alert {
            Text(alert)
                .font(.golos(size, weight: .semibold))
                .foregroundStyle(BrandColor.overdueAmber)
        }
    }
}

extension PanelSection where Action == EmptyView {
    init(
        _ label: String,
        figure: String? = nil,
        glance: TimedText? = nil,
        alert: String? = nil,
        @ViewBuilder content: () -> Content
    ) {
        self.label = label
        self.figure = figure
        self.glance = glance
        self.alert = alert
        self.action = nil
        self.content = content()
    }
}
