import SwiftUI

private struct PanelLineOpenedKey: EnvironmentKey {
    static let defaultValue: (@MainActor () -> Void)? = nil
}

private struct PanelRowOpenedKey: EnvironmentKey {
    static let defaultValue: (@MainActor (String) -> Void)? = nil
}

private struct OpenPanelLinesKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// For a picture of the page after its lines have been pressed.
    var openPanelLines: Bool {
        get { self[OpenPanelLinesKey.self] }
        set { self[OpenPanelLinesKey.self] = newValue }
    }

    /// Inside `PanelLines`: what to do once a row in a panel has opened, by the row's id.
    var panelRowOpened: (@MainActor (String) -> Void)? {
        get { self[PanelRowOpenedKey.self] }
        set { self[PanelRowOpenedKey.self] = newValue }
    }
}

private extension EnvironmentValues {
    /// Inside `PanelLines`, where a panel is one line until it is pressed: what to do once it has been.
    var panelLineOpened: (@MainActor () -> Void)? {
        get { self[PanelLineOpenedKey.self] }
        set { self[PanelLineOpenedKey.self] = newValue }
    }
}

/// D262: the panels nobody keeps open, a line each in one card. Pass only the ones with something in them.
struct PanelLines<Panel: View>: View {
    let ids: [String]
    /// Scrolls to a panel by its id.
    let bringIntoView: @MainActor (String) -> Void
    @ViewBuilder let panel: (String) -> Panel

    var body: some View {
        PaperCard {
            ForEach(Array(ids.enumerated()), id: \.element) { index, id in
                if index > 0 { RowDivider() }
                VStack(alignment: .leading, spacing: 0) { panel(id) }
                    .id(id)
                    .environment(\.panelLineOpened) { bringIntoView(id) }
                    .environment(\.panelRowOpened, bringIntoView)
            }
        }
    }
}

/// One panel of For you. As a line it is its name and the one figure that says
/// whether to look, and pressing it opens the rest where it stands.
struct PanelSection<Action: View, Content: View>: View {
    private let label: String
    private let figure: String?
    private let glance: TimedText?
    private let alert: String?
    private let failure: String?
    private let action: Action?
    private let opens: Bool
    private let content: Content

    @Environment(\.panelLineOpened) private var onOpened
    @Environment(\.openPanelLines) private var startsOpen
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var isOpen = false

    /// - Parameters:
    ///   - figure: What it adds up to.
    ///   - glance: The same for the line alone, where the open panel leads with it.
    ///   - alert: Only for something wrong. Opened, the rows say it themselves.
    ///   - failure: Only for something that never arrived. It stands in place of `alert`.
    ///   - opens: False when the figure is all there is: one plain row, with nothing to press.
    ///   - action: A control that changes what the panel shows.
    init(
        _ label: String,
        figure: String? = nil,
        glance: TimedText? = nil,
        alert: String? = nil,
        failure: String? = nil,
        opens: Bool = true,
        @ViewBuilder action: () -> Action,
        @ViewBuilder content: () -> Content
    ) {
        self.label = label
        self.figure = figure
        self.glance = glance
        self.alert = alert
        self.failure = failure
        self.action = action()
        self.opens = opens
        self.content = content()
    }

    var body: some View {
        if !opens {
            if onOpened != nil { plainRow } else { PaperCard { plainRow } }
        } else if onOpened != nil {
            line.onAppear { if startsOpen { isOpen = true } }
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
                .environment(\.rowDividerColor, BrandColor.muted250.opacity(0.35))
            }
        } else {
            VStack(alignment: .leading, spacing: 7) {
                heading
                PaperCard { content }
            }
        }
    }

    /// Among the lines it keeps the room their arrow takes, so the figures stay under each other.
    private var plainRow: some View {
        let isLarge = textSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 1))
            : AnyLayout(HStackLayout(spacing: 8))
        return layout {
            Text(label)
                .font(.golos(13.5, weight: .medium))
                .foregroundStyle(BrandColor.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let figure {
                Text(figure)
                    .font(.golos(13.5))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.muted600)
            }
            if onOpened != nil, !isLarge {
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .hidden()
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private var line: some View {
        Button(action: toggle) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(label)
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    if textSize.isAccessibilitySize { lineFigure }
                    if let wrong = failure ?? alert, !isOpen {
                        Text(wrong)
                            .font(.golos(12, weight: .semibold))
                            .foregroundStyle(failure == nil ? BrandColor.overdueAmber : BrandColor.destructive)
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !textSize.isAccessibilitySize { lineFigure }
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

    @ViewBuilder
    private var lineFigure: some View {
        if let said = figure.map(plainText) ?? glance, figure != nil || !isOpen {
            Text(said.visible)
                .font(.golos(13.5))
                .monospacedDigit()
                .lineLimit(textSize.isAccessibilitySize ? nil : 1)
                .accessibilityLabel(said.spoken)
        }
    }

    /// Past large text what stands at the end drops under the name.
    private var heading: some View {
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
        return layout {
            SectionLabel(label).accessibilityAddTraits(.isHeader)
            if !textSize.isAccessibilitySize { Spacer(minLength: 0) }
            if let action {
                action
            } else if let figure {
                SectionLabel(figure)
            }
        }
        .padding(.horizontal, 6)
    }

    private func toggle() {
        isOpen.toggle()
        guard isOpen, let onOpened else { return }
        // Low on the page the rows open out of sight, and it looks as if nothing happened.
        // They are laid out by the next turn.
        Task { @MainActor in
            withAnimation { onOpened() }
        }
    }
}

extension PanelSection where Action == EmptyView {
    init(
        _ label: String,
        figure: String? = nil,
        glance: TimedText? = nil,
        alert: String? = nil,
        failure: String? = nil,
        opens: Bool = true,
        @ViewBuilder content: () -> Content
    ) {
        self.label = label
        self.figure = figure
        self.glance = glance
        self.alert = alert
        self.failure = failure
        self.action = nil
        self.opens = opens
        self.content = content()
    }
}
