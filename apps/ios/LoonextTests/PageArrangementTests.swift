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
            saveHidden: { self.hidden = $0 },
            announce: { self.heard.append($0) }
        )
    }

    private func lines(_ ids: String...) -> DashboardLayout {
        DashboardLayout(panels: ids.map { DashboardLayoutEntry(id: $0, size: DashboardLayouts.line) })
    }

    func testAnArrowMovesPastAPanelThatIsPutAway() {
        layout = lines("unassigned", "pipeline", "tasks")
        hidden = ["pipeline"]
        page.move("tasks", by: -1)
        XCTAssertEqual(layout, lines("tasks", "unassigned", "pipeline"))
        XCTAssertEqual(heard, ["My other tasks moved to position 1 of 3"])
        page.move("tasks", by: -1)
        XCTAssertEqual(heard.count, 1)
    }

    func testAPanelStaysOpenUntilItIsALineAgain() {
        page.keepOpen("recent_calls", true)
        XCTAssertEqual(layout?.panels.first { $0.id == "recent_calls" }?.size, DashboardLayouts.open)
        page.keepOpen("recent_calls", false)
        XCTAssertEqual(layout, DashboardLayouts.standard)
    }

    func testTakenOffAndPutBackLandsAtTheEnd() {
        page.takeOff("response_time")
        XCTAssertEqual(hidden, ["response_time"])
        XCTAssertEqual(page.addable, ["response_time"])
        page.putBack("response_time")
        XCTAssertEqual(hidden, [])
        XCTAssertEqual(layout?.panels.last?.id, "response_time")
        XCTAssertEqual(page.addable, [])
    }

    func testAPanelPutAwayInSettingsComesBackWhereItWas() {
        hidden = ["pipeline"]
        page.putBack("pipeline")
        XCTAssertEqual(hidden, [])
        XCTAssertNil(layout)
        XCTAssertEqual(heard.count, 1)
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
