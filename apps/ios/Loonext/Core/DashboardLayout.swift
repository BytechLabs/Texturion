import Foundation

/// #736: what follows the list of needs on the For you page, as panels a member
/// arranges: which ones, in what order, and whether each is one line that opens
/// where it stands or stays open (D258).
///
/// The hand-port of `packages/shared/src/dashboard-layout.ts`, minus
/// `placePanels`: a phone is one column, so every width of an open panel is
/// drawn the same here, and is kept and sent back.
///
/// The ids and sizes are STORED and sent to the Worker, so a drift is a phone
/// writing a layout the Worker drops, or dropping one the laptop saved.
struct DashboardLayoutEntry: Codable, Sendable, Equatable, Identifiable {
    let id: String
    var size: String
}

struct DashboardLayout: Codable, Sendable, Equatable {
    var panels: [DashboardLayoutEntry]
}

enum DashboardLayouts {

    /// Stable ids, in catalogue order.
    static let panelIds: [String] = [
        "unassigned",
        "tasks",
        "money_owed",
        "outstanding_quotes",
        "recent_calls",
        "response_time",
        "pipeline",
        "satisfaction",
        "lead_sources",
    ]

    static let line = "line"

    /// Kept open. A phone has one width; the website draws it a third wide.
    static let open = "third"

    static let sizes: [String] = [line, open, "two_thirds", "full"]

    /// The page nobody has arranged: one line for each.
    static let standard = DashboardLayout(panels: panelIds.map { DashboardLayoutEntry(id: $0, size: line) })

    /// A stored layout made safe to render. Unknown panels, repeats and bad
    /// sizes are dropped rather than refused, so a layout from a newer client
    /// still draws.
    static func normalise(_ raw: DashboardLayout?) -> DashboardLayout? {
        guard let raw else { return nil }
        var seen = Set<String>()
        var clean: [DashboardLayoutEntry] = []
        for entry in raw.panels {
            guard panelIds.contains(entry.id), !seen.contains(entry.id) else { continue }
            seen.insert(entry.id)
            clean.append(
                DashboardLayoutEntry(
                    id: entry.id,
                    size: sizes.contains(entry.size) ? entry.size : open
                )
            )
        }
        return DashboardLayout(panels: clean)
    }

    /// Puts a panel where another stands.
    static func move(_ layout: DashboardLayout, id: String, to target: String) -> DashboardLayout {
        guard let from = layout.panels.firstIndex(where: { $0.id == id }),
              let to = layout.panels.firstIndex(where: { $0.id == target }),
              from != to
        else { return layout }
        var panels = layout.panels
        let entry = panels.remove(at: from)
        panels.insert(entry, at: to)
        return DashboardLayout(panels: panels)
    }

    /// Shows a panel as a line or open: where it stands, or at the end when it wasn't on the page.
    static func show(_ layout: DashboardLayout, id: String, size: String) -> DashboardLayout {
        let entry = DashboardLayoutEntry(id: id, size: size)
        guard layout.panels.contains(where: { $0.id == id }) else {
            return DashboardLayout(panels: layout.panels + [entry])
        }
        return DashboardLayout(panels: layout.panels.map { $0.id == id ? entry : $0 })
    }

    static func remove(_ layout: DashboardLayout, id: String) -> DashboardLayout {
        DashboardLayout(panels: layout.panels.filter { $0.id != id })
    }

    /// The five panels the #540 hidden set can name. A hideable panel in that
    /// set is not shown even when the layout lists it.
    static func isHideable(_ id: String) -> Bool {
        DashboardPanels.Panel(rawValue: id) != nil
    }

    static func isHidden(_ hidden: [String], _ id: String) -> Bool {
        isHideable(id) && hidden.contains(id)
    }

    static func label(_ id: String, locale: String? = nil) -> String {
        AppStrings.translate(locale, labelKeys[id] ?? "inbox.forYouTitle")
    }

    static let labelKeys: [String: String] = [
        "unassigned": "inbox.forYouSectionUnassigned",
        "tasks": "inbox.forYouSectionTasks",
        "money_owed": "payments.owedTitle",
        "outstanding_quotes": "quotes.outstandingTitle",
        "recent_calls": "domain.panelRecentCalls",
        "response_time": "domain.panelResponseTime",
        "pipeline": "domain.panelPipeline",
        "satisfaction": "domain.panelSatisfaction",
        "lead_sources": "domain.panelLeadSources",
    ]
}
