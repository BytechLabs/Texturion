import SwiftUI

/// #736: the panels this member has on the page, and every way to change that. Each change saves at once.
@MainActor
struct PageArrangement {
    private static let unassigned = "unassigned"

    let shown: [DashboardLayoutEntry]

    private let layout: DashboardLayout
    /// What #540's set puts away. The website and both phones keep the two in step.
    private let hidden: [String]
    private let locale: String?
    /// False for somebody who works alone: every task is theirs, so there is no list of tasks nobody has.
    private let hasTeammates: Bool
    /// The string is what VoiceOver hears.
    private let saveLayout: @MainActor (DashboardLayout?, String) -> Void
    private let saveHidden: @MainActor ([String]) -> Void

    /// - Parameter stored: Nil for the default.
    init(
        stored: DashboardLayout?,
        hidden: [String],
        locale: String?,
        hasTeammates: Bool = true,
        saveLayout: @escaping @MainActor (DashboardLayout?, String) -> Void,
        saveHidden: @escaping @MainActor ([String]) -> Void
    ) {
        let layout = stored ?? DashboardLayouts.standard
        self.layout = layout
        self.hidden = hidden
        self.locale = locale
        self.hasTeammates = hasTeammates
        self.saveLayout = saveLayout
        self.saveHidden = saveHidden
        shown = layout.panels.filter {
            !DashboardLayouts.isHidden(hidden, $0.id) && (hasTeammates || $0.id != Self.unassigned)
        }
    }

    var notShown: [String] {
        DashboardLayouts.panelIds.filter { id in
            !shown.contains { $0.id == id } && (hasTeammates || id != Self.unassigned)
        }
    }

    /// Puts one where another stands.
    func move(_ id: String, to target: String) {
        guard id != target, let place = shown.firstIndex(where: { $0.id == target }) else { return }
        saveLayout(DashboardLayouts.move(layout, id: id, to: target), say("inbox.forYouPanelMoved", id, [
            "position": String(place + 1),
            "count": String(shown.count),
        ]))
    }

    func show(_ id: String, size: String) {
        let named = size == DashboardLayouts.line
            ? AppStrings.translate(locale, "inbox.forYouSizeLine")
            : AppStrings.translate(locale, "inbox.forYouSizeThird")
        saveLayout(DashboardLayouts.show(layout, id: id, size: size), say("inbox.forYouPanelShows", id, ["size": named]))
        if DashboardLayouts.isHidden(hidden, id) { saveHidden(hidden.filter { $0 != id }) }
    }

    func hide(_ id: String) {
        saveLayout(DashboardLayouts.remove(layout, id: id), say("inbox.forYouPanelRemoved", id))
        if DashboardLayouts.isHideable(id), !hidden.contains(id) { saveHidden(hidden + [id]) }
    }

    func reset() {
        saveLayout(nil, "")
        if !hidden.isEmpty { saveHidden([]) }
    }

    private func say(_ key: String, _ id: String, _ vars: [String: String] = [:]) -> String {
        var said = vars
        said["panel"] = DashboardLayouts.label(id, locale: locale)
        return AppStrings.translate(locale, key, said)
    }
}

/// The page as one list, in its order. Each row is dragged to its place, and says
/// whether it is a line, stays open, or isn't there. Mirrors
/// `apps/web/src/components/for-you/arrange-page.tsx`.
struct ArrangeSheet: View {
    let page: PageArrangement
    let failed: Bool

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if failed {
                    Text(AppStrings.translate(appLocale, "inbox.forYouLayoutSaveFailed"))
                        .font(.golos(13.5))
                        .foregroundStyle(BrandColor.destructive)
                }
                Section {
                    ForEach(page.shown) { entry in
                        ArrangeRow(id: entry.id, size: entry.size, page: page)
                    }
                    .onMove(perform: move)
                    ForEach(page.notShown, id: \.self) { id in
                        ArrangeRow(id: id, size: nil, page: page)
                    }
                }
                .listRowBackground(BrandColor.paper)
                VStack(alignment: .leading, spacing: 12) {
                    Text(AppStrings.translate(appLocale, "inbox.forYouEmptyPart"))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                    Button(AppStrings.translate(appLocale, "inbox.forYouResetLayout")) { page.reset() }
                        .buttonStyle(.secondary)
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
            .scrollContentBackground(.hidden)
            .background(BrandColor.canvas.ignoresSafeArea())
            // What the handles come with. Nothing here is deleted or selected.
            .environment(\.editMode, .constant(.active))
            .navigationTitle(AppStrings.translate(appLocale, "inbox.forYouEditLayout"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.close")) { dismiss() }
                }
            }
        }
        .presentationDetents([.large])
    }

    private func move(_ from: IndexSet, _ gap: Int) {
        guard let start = from.first else { return }
        // The list counts the gap it was dropped in, which is one further on for a row moving down.
        page.move(page.shown[start].id, to: page.shown[gap > start ? gap - 1 : gap].id)
    }
}

/// One panel by name, and how it shows. `size` is nil for one that isn't on the page.
private struct ArrangeRow: View {
    let id: String
    let size: String?
    let page: PageArrangement

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private static let hidden = "hidden"

    private var label: String { DashboardLayouts.label(id, locale: appLocale) }

    /// The width a computer chose stays with it.
    private var open: String {
        guard let size, size != DashboardLayouts.line else { return DashboardLayouts.open }
        return size
    }

    var body: some View {
        // Past large text the choice drops under the name, so neither is cut.
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(spacing: 12))
        layout {
            name
            choice
        }
    }

    private var name: some View {
        let ids = page.shown.map(\.id)
        let place = ids.firstIndex(of: id)
        return Text(label)
            .font(.golos(15, weight: .medium))
            .foregroundStyle(size == nil ? BrandColor.muted600 : BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityActions {
                if let place, place > 0 {
                    Button(AppStrings.translate(appLocale, "inbox.forYouMoveUp")) { page.move(id, to: ids[place - 1]) }
                }
                if let place, place + 1 < ids.count {
                    Button(AppStrings.translate(appLocale, "inbox.forYouMoveDown")) { page.move(id, to: ids[place + 1]) }
                }
            }
    }

    private var choice: some View {
        SelectField(
            options: [
                SelectOption(DashboardLayouts.line, title: AppStrings.translate(appLocale, "inbox.forYouSizeLine")),
                SelectOption(open, title: AppStrings.translate(appLocale, "inbox.forYouSizeThird")),
                SelectOption(Self.hidden, title: AppStrings.translate(appLocale, "inbox.forYouSizeHidden")),
            ],
            selected: size ?? Self.hidden,
            label: AppStrings.translate(appLocale, "inbox.forYouHowItShows", ["panel": label]),
            quiet: true
        ) { picked in
            if picked == Self.hidden { page.hide(id) } else { page.show(id, size: picked) }
        }
    }
}
