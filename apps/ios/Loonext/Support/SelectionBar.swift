import SwiftUI

/// The one thing people do most to the picked rows of a list.
enum SelectionMainAction {
    case button(title: String, systemImage: String, isEnabled: Bool = true, run: @MainActor () -> Void)
    case tags(TagsMenu)
}

/// What can be done to the picked rows of a list, always in one row: a way out, how many are
/// picked, one main action, and a menu with the rest.
struct SelectionBar<MenuItems: View>: View {
    /// Nil when everything the filter matches is picked, which nobody has counted.
    let count: Int?
    let onLeave: @MainActor () -> Void
    var main: SelectionMainAction?
    var isBusy = false
    /// What the menu's button is called when one row is picked and the menu is that row's own.
    var menuLabel: String?
    /// False when nothing in the menu is allowed: no button that opens an empty menu.
    var hasMenu = true
    @ViewBuilder let menu: () -> MenuItems

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onLeave) { icon("xmark") }
                .buttonStyle(.plain)
                .accessibilityLabel(text("inbox.bulkClearSelectionAria"))
            Text(countText)
                .font(.golos(14, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(BrandColor.ink)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            mainButton
                .buttonStyle(.filled)
                .lineLimit(1)
                .fixedSize()
            if isBusy {
                ProgressView().frame(width: 44, height: 44)
            } else if hasMenu {
                Menu(content: menu) { icon("ellipsis") }
                    .accessibilityLabel(menuLabel ?? text("recordMenu.moreActions"))
            }
        }
        .disabled(isBusy)
        // Past this the row would hold the button and nothing else.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    @ViewBuilder
    private var mainButton: some View {
        switch main {
        case let .button(title, systemImage, isEnabled, run):
            Button(title, systemImage: systemImage, action: run)
                .labelStyle(.titleAndIcon)
                .disabled(!isEnabled)
        case let .tags(menu):
            menu.menuStyle(.button).labelStyle(.titleAndIcon)
        case nil:
            EmptyView()
        }
    }

    private func icon(_ name: String) -> some View {
        Image(systemName: name)
            .font(.scaled(IconSize.standard, weight: .semibold, inside: 44))
            .foregroundStyle(BrandColor.ink)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }

    private var countText: String {
        guard let count else { return text("common.bulkSelectedAllMatching") }
        return text("common.bulkSelectedCount", ["count": String(count)])
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

extension View {
    /// Leaves the space and takes away the rest: a button that steps aside while rows are being picked.
    func stepsAside(isPicking: Bool) -> some View {
        opacity(isPicking ? 0 : 1)
            .disabled(isPicking)
            .accessibilityHidden(isPicking)
    }

    /// Where a list's `SelectionBar` goes. It lies over the foot of the list, so picking the first
    /// row moves nothing, and the last row can still be scrolled clear of it.
    func selectionBar(
        isShown: Bool,
        @ViewBuilder bar: () -> some View
    ) -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) {
            if isShown {
                bar()
                    .padding(4)
                    .frame(maxWidth: .infinity)
                    // The shadow is the bar's own. On the whole view, every button would cast one too.
                    .background {
                        RoundedRectangle(cornerRadius: 22, style: .continuous)
                            .fill(BrandColor.cream)
                            .shadow(color: BrandColor.inkFixed.opacity(0.18), radius: 12, x: 0, y: 4)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 8)
                    // No slivers of rows between the bar and what is under it.
                    .background {
                        VStack(spacing: 0) {
                            Color.clear
                            BrandColor.canvas
                        }
                        .ignoresSafeArea(edges: .bottom)
                    }
                    // Read before the list, which can be long.
                    .accessibilityElement(children: .contain)
                    .accessibilitySortPriority(1)
            }
        }
    }
}
