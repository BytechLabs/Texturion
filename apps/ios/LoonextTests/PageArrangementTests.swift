import XCTest

@testable import Loonext

/// Every way a member can change which panels are on For you, and where.
@MainActor
final class PageArrangementTests: XCTestCase {
    private var layout: DashboardLayout?
    private var hidden: [String] = []
    private var heard: [String] = []

    private var page: PageArrangement {
        PageArrangement(
            stored: layout,
            hidden: hidden,
            locale: "en",
            saveLayout: { next, said in
                self.layout = next
                self.heard.append(said)
            },
            saveHidden: { self.hidden = $0 }
        )
    }

    private func lines(_ ids: String...) -> DashboardLayout {
        DashboardLayout(panels: ids.map { DashboardLayoutEntry(id: $0, size: DashboardLayouts.line) })
    }

    func testAPanelIsPutWhereAnotherStandsPastOneThatIsHidden() {
        layout = lines("unassigned", "pipeline", "tasks")
        hidden = ["pipeline"]
        page.move("tasks", to: "unassigned")
        XCTAssertEqual(layout, lines("tasks", "unassigned", "pipeline"))
        XCTAssertEqual(heard, ["My other tasks moved to position 1 of 2"])
        page.move("tasks", to: "tasks")
        XCTAssertEqual(heard.count, 1)
    }

    func testAPanelStaysOpenUntilItIsALineAgain() {
        page.show("recent_calls", size: DashboardLayouts.open)
        XCTAssertEqual(layout?.panels.first { $0.id == "recent_calls" }?.size, DashboardLayouts.open)
        page.show("recent_calls", size: DashboardLayouts.line)
        XCTAssertEqual(layout, DashboardLayouts.standard)
        XCTAssertEqual(heard, ["Recent calls, now Open", "Recent calls, now One line"])
    }

    func testAHiddenPanelComesBackAtTheEnd() {
        page.hide("response_time")
        XCTAssertEqual(hidden, ["response_time"])
        XCTAssertEqual(page.notShown, ["response_time"])
        page.show("response_time", size: DashboardLayouts.line)
        XCTAssertEqual(hidden, [])
        XCTAssertEqual(layout?.panels.last?.id, "response_time")
        XCTAssertEqual(page.notShown, [])
    }

    func testAPanelHiddenByAnOlderAppComesBackWhereItWas() {
        hidden = ["pipeline"]
        page.show("pipeline", size: DashboardLayouts.line)
        XCTAssertEqual(hidden, [])
        XCTAssertEqual(layout, DashboardLayouts.standard)
    }

    func testStartingAgainShowsEverything() {
        layout = lines("tasks")
        hidden = ["pipeline"]
        page.reset()
        XCTAssertNil(layout)
        XCTAssertEqual(hidden, [])
        XCTAssertEqual(page.shown.map(\.id), DashboardLayouts.panelIds)
    }
}
