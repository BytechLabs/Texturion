import XCTest
@testable import Loonext

/// A due date on the business's clock. Every date is in December 2026, where the 23rd is a Wednesday.
final class TaskDueTests: XCTestCase {
    private let clock = TaskClock(in: .current)

    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute)
        )!
    }

    func testADayOnItsOwnWinsOverAnExactTime() {
        let nine = encodeDueAt(at(24, 9))
        XCTAssertEqual(TaskDue(dueOn: "2026-12-28", dueAt: nine, clock: clock), TaskDue(day: "2026-12-28"))
        XCTAssertEqual(TaskDue(dueOn: nil, dueAt: nine, clock: clock), TaskDue(at: at(24, 9), clock: clock))
        XCTAssertNil(TaskDue(dueOn: nil, dueAt: nil, clock: clock))
    }

    func testAnotherDayKeepsTheTimeThatWasSet() {
        XCTAssertEqual(TaskDue.on("2026-12-28", sameTimeAs: at(24, 9, 30), clock: clock), TaskDue(at: at(28, 9, 30), clock: clock))
        XCTAssertEqual(TaskDue.on("2026-12-28", sameTimeAs: nil, clock: clock), TaskDue(day: "2026-12-28"))
    }

    func testANewDayKeepsTheTimeUnlessItHasPassedTodayAndAddsNone() {
        let afternoon = TaskClock(now: at(24, 15), in: .current)
        XCTAssertEqual(
            TaskDue.on("2026-12-25", keeping: at(20, 9, 30), clock: afternoon), TaskDue(at: at(25, 9, 30), clock: clock)
        )
        XCTAssertEqual(
            TaskDue.on("2026-12-24", keeping: at(20, 9, 30), clock: afternoon), TaskDue(day: "2026-12-24")
        )
        XCTAssertEqual(
            TaskDue.on("2026-12-25", keeping: nil, clock: afternoon), TaskDue(day: "2026-12-25")
        )
    }

    func testATimeIsTheOneTheBusinesssClockSays() throws {
        let tokyo = TaskClock(in: try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo")))
        let nine = try XCTUnwrap(parseWireTimestamp("2026-12-24T00:30:00Z"))
        XCTAssertEqual(TaskDue(at: nine, clock: tokyo).day, "2026-12-24")
        let next = TaskDue.on("2026-12-28", sameTimeAs: nine, clock: tokyo)
        XCTAssertEqual(next.at, parseWireTimestamp("2026-12-28T00:30:00Z"))
    }

    func testTheQuickDaysAreTodayTomorrowAndNextMonday() {
        XCTAssertEqual(
            quickDueDays(from: "2026-12-24").map(\.day), ["2026-12-24", "2026-12-25", "2026-12-28"]
        )
    }

    func testADayIsLateOnceItIsOverAndATimeOnceItHasPassed() {
        let now = TaskClock(now: at(23, 10), in: .current)
        XCTAssertFalse(TaskDue(day: "2026-12-23").isPast(now))
        XCTAssertTrue(TaskDue(day: "2026-12-22").isPast(now))
        XCTAssertTrue(TaskDue(at: at(23, 9), clock: clock).isPast(now))
        XCTAssertFalse(TaskDue(at: at(23, 11), clock: clock).isPast(now))
    }

    func testTheServerGetsADayOrATimeAndANullToClearIt() {
        XCTAssertEqual(taskDueFields(TaskDue(day: "2026-12-24")), ["due_on": "2026-12-24"])
        XCTAssertEqual(
            taskDueFields(TaskDue(at: at(24, 9), clock: clock)), ["due_at": .string(encodeDueAt(at(24, 9)))]
        )
        XCTAssertEqual(taskDueFields(nil), ["due_at": .null])
    }

    func testNextWeekIsTheMondayAfterThisWeek() {
        XCTAssertEqual(nextMonday(after: "2026-12-23"), "2026-12-28")
        XCTAssertEqual(nextMonday(after: "2026-12-27"), "2026-12-28")
        XCTAssertEqual(nextMonday(after: "2026-12-28"), "2027-01-04")
    }
}
