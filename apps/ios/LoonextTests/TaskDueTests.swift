import XCTest
@testable import Loonext

/// A due date on this phone's clock. Every date is in December 2026, where the 23rd is a Wednesday.
final class TaskDueTests: XCTestCase {
    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute)
        )!
    }

    func testADayOnItsOwnWinsOverAnExactTime() {
        let nine = encodeDueAt(at(24, 9))
        XCTAssertEqual(TaskDue(dueOn: "2026-12-28", dueAt: nine), TaskDue(day: "2026-12-28"))
        XCTAssertEqual(TaskDue(dueOn: nil, dueAt: nine), TaskDue(at: at(24, 9)))
        XCTAssertNil(TaskDue(dueOn: nil, dueAt: nil))
    }

    func testAnotherDayKeepsTheTimeThatWasSet() {
        XCTAssertEqual(TaskDue.on("2026-12-28", sameTimeAs: at(24, 9, 30)), TaskDue(at: at(28, 9, 30)))
        XCTAssertEqual(TaskDue.on("2026-12-28", sameTimeAs: nil), TaskDue(day: "2026-12-28"))
    }

    func testANewDayKeepsTheTimeUnlessItHasPassedTodayAndAddsNone() {
        let afternoon = at(24, 15)
        XCTAssertEqual(
            TaskDue.on("2026-12-25", keeping: at(20, 9, 30), now: afternoon), TaskDue(at: at(25, 9, 30))
        )
        XCTAssertEqual(
            TaskDue.on("2026-12-24", keeping: at(20, 9, 30), now: afternoon), TaskDue(day: "2026-12-24")
        )
        XCTAssertEqual(
            TaskDue.on("2026-12-25", keeping: nil, now: afternoon), TaskDue(day: "2026-12-25")
        )
    }

    func testTheQuickDaysAreTodayTomorrowAndNextMonday() {
        XCTAssertEqual(
            quickDueDays(from: "2026-12-24").map(\.day), ["2026-12-24", "2026-12-25", "2026-12-28"]
        )
    }

    func testADayIsLateOnceItIsOverAndATimeOnceItHasPassed() {
        let now = at(23, 10)
        XCTAssertFalse(TaskDue(day: "2026-12-23").isPast(now: now))
        XCTAssertTrue(TaskDue(day: "2026-12-22").isPast(now: now))
        XCTAssertTrue(TaskDue(at: at(23, 9)).isPast(now: now))
        XCTAssertFalse(TaskDue(at: at(23, 11)).isPast(now: now))
    }

    func testTheServerGetsADayOrATimeAndANullToClearIt() {
        XCTAssertEqual(taskDueFields(TaskDue(day: "2026-12-24")), ["due_on": "2026-12-24"])
        XCTAssertEqual(
            taskDueFields(TaskDue(at: at(24, 9))), ["due_at": .string(encodeDueAt(at(24, 9)))]
        )
        XCTAssertEqual(taskDueFields(nil), ["due_at": .null])
    }

    func testNextWeekIsTheMondayAfterThisWeek() {
        XCTAssertEqual(nextMonday(after: "2026-12-23"), "2026-12-28")
        XCTAssertEqual(nextMonday(after: "2026-12-27"), "2026-12-28")
        XCTAssertEqual(nextMonday(after: "2026-12-28"), "2027-01-04")
    }
}
