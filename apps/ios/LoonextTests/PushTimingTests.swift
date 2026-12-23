import XCTest

@testable import Loonext

/// One choice covers all nine kinds of notification (web: `push-timing-card.test.tsx`).
final class PushTimingTests: XCTestCase {
    private let everythingAtOnce = NotificationPrefs(email_enabled: true, push_enabled: true)

    private var kinds: [String] { OnCall.localisedCategoryLabels().map(\.key) }

    func testGroupingEverythingFillsInTheWindow() {
        let grouped = everythingAtOnce.withModes { _ in OnCall.deliveryBatched }
        XCTAssertEqual(
            grouped.delivery,
            Dictionary(uniqueKeysWithValues: kinds.map { ($0, OnCall.deliveryBatched) })
        )
        XCTAssertEqual(grouped.batch_window_minutes, 15)
        XCTAssertNil(grouped.summary_at)
    }

    func testOnceADayFillsInATime() {
        let daily = everythingAtOnce.withModes { _ in OnCall.deliverySummary }
        XCTAssertEqual(daily.summary_at, "17:00")
        XCTAssertNil(daily.batch_window_minutes)
    }

    func testStraightAwayClearsEveryKindAndKeepsTheDailySummary() {
        var prefs = everythingAtOnce
        prefs.delivery = ["voicemails": OnCall.deliverySummary]
        prefs.summary_at = "18:30"
        let atOnce = prefs.withModes { _ in OnCall.deliveryImmediate }
        XCTAssertEqual(atOnce.delivery, [:])
        XCTAssertEqual(atOnce.summary_at, "18:30")
    }

    func testChangingOneKindLeavesTheOthers() {
        var prefs = everythingAtOnce
        prefs.delivery = ["voicemails": OnCall.deliverySummary]
        let next = prefs.withModes { $0 == "missed_calls" ? OnCall.deliveryBatched : prefs.mode(of: $0) }
        XCTAssertEqual(
            next.delivery,
            ["voicemails": OnCall.deliverySummary, "missed_calls": OnCall.deliveryBatched]
        )
    }
}
