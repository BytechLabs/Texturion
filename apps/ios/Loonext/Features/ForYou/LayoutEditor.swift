import SwiftUI

/// #736: the panels this member has on the page, and every way to change that. Each change saves at once.
@MainActor
struct PageArrangement {
    let shown: [DashboardLayoutEntry]

    private let layout: DashboardLayout
    /// What #540's set puts away. The website and both phones keep the two in step.
    private let hidden: [String]
    private let locale: String?
    /// The string is what VoiceOver hears.
    private let saveLayout: @MainActor (DashboardLayout?, String) -> Void
    private let saveHidden: @MainActor ([String]) -> Void
    private let announce: @MainActor (String) -> Void

    /// - Parameter stored: Nil for the default.
    init(
        stored: DashboardLayout?,
        hidden: [String],
        locale: String?,
        saveLayout: @escaping @MainActor (DashboardLayout?, String) -> Void,
        saveHidden: @escaping @MainActor ([String]) -> Void,
        announce: @escaping @MainActor (String) -> Void
    ) {
        let layout = stored ?? DashboardLayouts.standard
        self.layout = layout
        self.hidden = hidden
        self.locale = locale
        self.saveLayout = saveLayout
        self.saveHidden = saveHidden
        self.announce = announce
        shown = layout.panels.filter { !DashboardLayouts.isHidden(hidden, $0.id) }
    }

    var addable: [String] {
        DashboardLayouts.panelIds.filter { id in !shown.contains { $0.id == id } }
    }

    func move(_ id: String, by delta: Int) {
        // Past its neighbour on the page, which a panel that is put away may stand before.
        guard let place = shown.firstIndex(where: { $0.id == id }), shown.indices.contains(place + delta),
              let from = position(id, in: layout), let to = position(shown[place + delta].id, in: layout)
        else { return }
        let next = DashboardLayouts.move(layout, id: id, delta: to - from)
        saveLayout(next, say("inbox.forYouPanelMoved", id, [
            "position": String(to + 1),
            "count": String(next.panels.count),
        ]))
    }

    func keepOpen(_ id: String, _ open: Bool) {
        saveLayout(
            DashboardLayouts.resize(layout, id: id, size: open ? DashboardLayouts.open : DashboardLayouts.line),
            open ? say("inbox.forYouPanelStaysOpen", id) : say("inbox.forYouPanelIsLine", id)
        )
    }

    func takeOff(_ id: String) {
        saveLayout(DashboardLayouts.remove(layout, id: id), say("inbox.forYouPanelRemoved", id))
        if DashboardLayouts.isHideable(id), !hidden.contains(id) { saveHidden(hidden + [id]) }
    }

    func putBack(_ id: String) {
        let said = say("inbox.forYouPanelAdded", id)
        if position(id, in: layout) == nil {
            saveLayout(DashboardLayouts.add(layout, id: id), said)
        } else {
            announce(said)
        }
        if DashboardLayouts.isHidden(hidden, id) { saveHidden(hidden.filter { $0 != id }) }
    }

    func reset() {
        saveLayout(nil, "")
        if !hidden.isEmpty { saveHidden([]) }
    }

    private func position(_ id: String, in layout: DashboardLayout) -> Int? {
        layout.panels.firstIndex(where: { $0.id == id })
    }

    private func say(_ key: String, _ id: String, _ vars: [String: String] = [:]) -> String {
        var said = vars
        said["panel"] = DashboardLayouts.label(id, locale: locale)
        return AppStrings.translate(locale, key, said)
    }
}

/// Arranging the page: its panels by name and nothing else, so a long one never
/// has to be scrolled past. Arrows rather than dragging, which VoiceOver can't do
/// and a list this long scrolls away from.
struct ArrangePanels: View {
    let page: PageArrangement
    let failed: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(AppStrings.translate(appLocale, "inbox.forYouEditingHintPhone"))
                .font(.golos(13.5))
                .foregroundStyle(BrandColor.muted600)
            if failed {
                Text(AppStrings.translate(appLocale, "inbox.forYouLayoutSaveFailed"))
                    .font(.golos(13.5))
                    .foregroundStyle(BrandColor.destructive)
            }
            if !page.shown.isEmpty { panels }
            if !page.addable.isEmpty { offers }
            Button(AppStrings.translate(appLocale, "inbox.forYouResetLayout")) { page.reset() }
                .buttonStyle(.secondary)
        }
    }

    private var panels: some View {
        PaperCard {
            ForEach(Array(page.shown.enumerated()), id: \.element.id) { index, entry in
                if index > 0 { RowDivider() }
                ArrangeRow(
                    entry: entry,
                    page: page,
                    isFirst: index == 0,
                    isLast: index == page.shown.count - 1
                )
            }
        }
    }

    private var offers: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(label: AppStrings.translate(appLocale, "inbox.forYouAddPanel"))
            PaperCard {
                ForEach(Array(page.addable.enumerated()), id: \.element) { index, id in
                    if index > 0 { RowDivider() }
                    addRow(id)
                }
            }
        }
    }

    private func addRow(_ id: String) -> some View {
        Button { page.putBack(id) } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(DashboardLayouts.label(id, locale: appLocale))
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    Text(DashboardLayouts.note(id, locale: appLocale))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "plus")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct ArrangeRow: View {
    let entry: DashboardLayoutEntry
    let page: PageArrangement
    let isFirst: Bool
    let isLast: Bool

    @Environment(\.appLocale) private var appLocale

    private var label: String { DashboardLayouts.label(entry.id, locale: appLocale) }
    private var staysOpen: Bool { entry.size != DashboardLayouts.line }

    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 1) {
                Text(label)
                    .font(.golos(13.5, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                if staysOpen {
                    Text(AppStrings.translate(appLocale, "inbox.forYouStaysOpen"))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button { page.move(entry.id, by: -1) } label: { icon("chevron.up") }
                .accessibilityLabel(AppStrings.translate(appLocale, "inbox.forYouMoveEarlier", ["panel": label]))
                .disabled(isFirst)
                .opacity(isFirst ? 0.4 : 1)
            Button { page.move(entry.id, by: 1) } label: { icon("chevron.down") }
                .accessibilityLabel(AppStrings.translate(appLocale, "inbox.forYouMoveLater", ["panel": label]))
                .disabled(isLast)
                .opacity(isLast ? 0.4 : 1)
            Menu {
                if staysOpen {
                    Button(AppStrings.translate(appLocale, "inbox.forYouShowAsLine")) { page.keepOpen(entry.id, false) }
                } else {
                    Button(AppStrings.translate(appLocale, "inbox.forYouKeepOpen")) { page.keepOpen(entry.id, true) }
                }
                Button(AppStrings.translate(appLocale, "inbox.forYouTakeOff")) { page.takeOff(entry.id) }
            } label: {
                icon("ellipsis")
            }
            .accessibilityLabel(AppStrings.translate(appLocale, "inbox.forYouPanelOptions", ["panel": label]))
        }
        .buttonStyle(.plain)
        .padding(.leading, 16)
        .padding(.trailing, 4)
        .padding(.vertical, 4)
    }

    private func icon(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.scaled(IconSize.standard, weight: .medium))
            .foregroundStyle(BrandColor.ink)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }
}
