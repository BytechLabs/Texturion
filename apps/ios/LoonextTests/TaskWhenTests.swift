import XCTest
@testable import Loonext

/// The rules of the web's `task-when.test.ts`, on the same dates.
final class TaskWhenTests: XCTestCase {
    /// Wednesday 23 December 2026, 10 in the morning on this phone.
    private let clock = TaskClock(now: TaskWhenTests.at(23, 10), in: .current)

    private static func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute)
        )!
    }

    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date { Self.at(day, hour, minute) }

    private func task(_ id: String, on day: String? = nil, due: Date? = nil, booked: Date? = nil) -> TaskItem {
        TaskItem(
            id: id,
            company_id: "c1",
            message_id: nil,
            conversation_id: nil,
            title: id,
            description: "",
            assigned_user_id: nil,
            due_at: due.map { encodeDueAt($0) },
            due_on: day,
            scheduled_at: booked.map { encodeDueAt($0) },
            created_by_user_id: "u1",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
            done: false,
            status: "open",
            contact: nil,
            attachment_count: nil
        )
    }

    // MARK: taskWhen

    func testABookingToComeWinsThenTheDueDateThenAVisitThatHasPassed() {
        XCTAssertEqual(
            taskWhen(task("a", on: "2026-12-30", booked: at(24, 9)), clock: clock),
            TaskWhen(day: "2026-12-24", at: at(24, 9), booked: true)
        )
        XCTAssertEqual(
            taskWhen(task("a", on: "2026-12-30", booked: at(21, 9)), clock: clock),
            TaskWhen(day: "2026-12-30", at: nil, booked: false)
        )
        XCTAssertEqual(
            taskWhen(task("a", booked: at(21, 9)), clock: clock),
            TaskWhen(day: "2026-12-21", at: at(21, 9), booked: true)
        )
        XCTAssertNil(taskWhen(task("a"), clock: clock))
    }

    func testTheMenuMovesLateWorkToTodayAndAddsNoTime() {
        let late = task("a", on: "2026-12-18")
        XCTAssertEqual(dueFields(.today, for: late, clock: clock), ["due_on": "2026-12-23"])
        XCTAssertEqual(dueFields(.remove, for: late, clock: clock), ["due_at": .null])
    }

    func testAFinishedTaskSaysTheDayItWasDoneAndNotWhenItWasDue() {
        func words(_ doneAt: Date, underHeading: Bool = false, locale: String = MessageLocale.en) -> String? {
            var done = task("a", on: "2026-12-30", booked: at(21, 9))
            done.done = true
            done.done_at = encodeDueAt(doneAt)
            return DatedTask(done, clock: clock).whenWords(clock: clock, underHeading: underHeading, locale: locale)
        }
        XCTAssertEqual(words(at(18, 14)), "Done Dec 18")
        XCTAssertEqual(words(at(23, 9)), "Done today")
        XCTAssertEqual(words(at(23, 9), underHeading: true), "Today")
        XCTAssertEqual(words(at(18, 14), underHeading: true), "Dec 18")
        XCTAssertEqual(words(at(23, 9), locale: MessageLocale.frCA), "Terminée : aujourd'hui")

        var older = task("a", on: "2026-12-30")
        older.done = true
        XCTAssertNil(DatedTask(older, clock: clock).whenWords(clock: clock, locale: MessageLocale.en))
    }

    func testATickKeepsEverythingElseAboutTheTask() {
        let ticked = task("a", on: "2026-12-30", booked: at(24, 9)).ticked(true)
        XCTAssertEqual(ticked.status, "done")
        XCTAssertNotNil(parseWireTimestamp(ticked.done_at))
        XCTAssertEqual(ticked.due_on, "2026-12-30")
        XCTAssertEqual(ticked.scheduled_at, encodeDueAt(at(24, 9)))
        let opened = ticked.ticked(false)
        XCTAssertFalse(opened.done)
        XCTAssertEqual(opened.status, "open")
        XCTAssertNil(opened.done_at)
    }

    func testAVisitIsAheadUntilItsDayIsOver() {
        XCTAssertTrue(hasVisitAhead(task("a", booked: at(24, 9)), clock: clock))
        XCTAssertTrue(hasVisitAhead(task("a", booked: at(23, 8)), clock: clock))
        XCTAssertFalse(hasVisitAhead(task("a", booked: at(22, 9)), clock: clock))
        XCTAssertFalse(hasVisitAhead(task("a", on: "2026-12-30"), clock: clock))
    }

    // MARK: groupTasks

    func testEachTaskIsUnderItsDaySoonestFirstAndUntimedLast() {
        let groups = groupTasks([
            task("someday"),
            task("next month", on: "2027-01-20"),
            task("next week", on: "2026-12-28"),
            task("sunday", on: "2026-12-27"),
            task("tomorrow, any time", on: "2026-12-24"),
            task("tomorrow at 1", booked: at(24, 13)),
            task("tomorrow at 9", booked: at(24, 9)),
            task("this morning", due: at(23, 8)),
            task("tonight", due: at(23, 18)),
            task("last week", on: "2026-12-15"),
        ], clock: clock)
        XCTAssertEqual(groups.map(\.group), TaskDayGroup.allCases)
        XCTAssertEqual(groups.map { $0.rows.map(\.id) }, [
            ["last week", "this morning"],
            ["tonight"],
            ["tomorrow at 9", "tomorrow at 1", "tomorrow, any time"],
            ["sunday"],
            ["next week"],
            ["next month"],
            ["someday"],
        ])
    }

    func testABookingEarlierTodayIsNotLate() {
        let groups = groupTasks([task("visit", booked: at(23, 8))], clock: clock)
        XCTAssertEqual(groups.map(\.group), [.today])
    }

    func testTasksForTheSameMomentKeepTheirOrder() {
        let groups = groupTasks([task("b", on: "2026-12-24"), task("a", on: "2026-12-24")], clock: clock)
        XCTAssertEqual(groups.first?.rows.map(\.id), ["b", "a"])
    }

    // MARK: formatWhen

    private func said(_ task: TaskItem, underHeading: Bool = false, locale: String = MessageLocale.en) -> String? {
        taskWhen(task, clock: clock).map {
            formatWhen($0, clock: clock, underHeading: underHeading, locale: locale)
        }
    }

    func testADayIsAsShortAsItCanBeAndStillClear() {
        XCTAssertEqual(said(task("a", booked: at(24, 9)), underHeading: true), "9 AM")
        XCTAssertEqual(said(task("a", booked: at(24, 9))), "tomorrow 9 AM")
        XCTAssertEqual(said(task("a", due: at(23, 17, 30))), "today 5:30 PM")
        XCTAssertEqual(said(task("a", due: at(25, 15))), "Fri 3 PM")
        XCTAssertEqual(said(task("a", on: "2027-01-20")), "Jan 20")
        XCTAssertEqual(said(task("a", on: "2027-09-01")), "Sep 1, 2027")
        XCTAssertEqual(said(task("a", on: "2026-11-20")), "Nov 20")
    }

    func testAWeekdayAloneIsOnlyTheOneToCome() {
        // It is Wednesday. "Wed" and "Fri" can't be next week's, unless the heading above says so.
        XCTAssertEqual(said(task("a", booked: at(29, 9))), "Tue 9 AM")
        XCTAssertEqual(said(task("a", booked: at(30, 9))), "Dec 30, 9 AM")
        XCTAssertEqual(said(task("a", on: "2027-01-01")), "Jan 1")
        func inItsWeek(_ day: String) -> String? {
            taskWhen(task("a", on: day), clock: clock).map {
                formatWhen($0, clock: clock, underHeading: false, inItsWeek: true, locale: MessageLocale.en)
            }
        }
        XCTAssertEqual(inItsWeek("2027-01-01"), "Fri")
        XCTAssertEqual(inItsWeek("2027-01-04"), "Jan 4")
    }

    func testARowSaysWhenATaskIsDueAndAVisitOnlyItsTime() {
        func words(_ task: TaskItem, underHeading: Bool = false, locale: String? = MessageLocale.en) -> String? {
            DatedTask(task, clock: clock).whenWords(clock: clock, underHeading: underHeading, locale: locale)
        }
        XCTAssertEqual(words(task("a", due: at(25, 15))), "Due Fri 3 PM")
        XCTAssertEqual(words(task("a", booked: at(24, 9))), "tomorrow 9 AM")
        XCTAssertEqual(words(task("a", due: at(23, 8))), "Was due today 8 AM")
        XCTAssertEqual(words(task("a", due: at(23, 8)), underHeading: true), "Today 8 AM")
        XCTAssertEqual(words(task("a", on: "2026-12-24"), underHeading: true), "Due")
        XCTAssertEqual(words(task("a", due: at(24, 9)), underHeading: true), "Due 9 AM")
        XCTAssertEqual(words(task("a", booked: at(24, 9)), underHeading: true), "9 AM")
        XCTAssertNil(words(task("a")))
        XCTAssertEqual(words(task("a", booked: at(24, 9)), locale: MessageLocale.frCA), "demain 9\u{A0}h")
    }

    func testItSaysWhoGoesWhenItIsNotThePersonWhoseListThisIs() {
        func words(_ name: String?, underHeading: Bool, locale: String = MessageLocale.en) -> String? {
            var visit = task("a", booked: at(24, 9))
            visit.teammate_visit = TeammateVisit(name: name, starts_at: encodeDueAt(at(24, 9)))
            return DatedTask(visit, clock: clock).whenWords(clock: clock, underHeading: underHeading, locale: locale)
        }
        XCTAssertEqual(words("Dana Brightside", underHeading: true), "Dana is booked 9 AM")
        XCTAssertEqual(words(nil, underHeading: false), "Teammate is booked tomorrow 9 AM")
        XCTAssertEqual(words("Dana", underHeading: true, locale: MessageLocale.frCA), "Dana y va 9\u{A0}h")
    }

    func testAVisitAfterTheDayATaskIsDueNamesThatDayWhileItCanStillBeMet() {
        func missed(_ task: TaskItem) -> String? { DatedTask(task, clock: clock).dueBeforeVisit }
        XCTAssertEqual(missed(task("a", on: "2026-12-24", booked: at(28, 9))), "2026-12-24")
        XCTAssertEqual(missed(task("a", due: at(23, 18), booked: at(28, 9))), "2026-12-23")
        XCTAssertNil(missed(task("a", on: "2026-12-28", booked: at(28, 9))))
        XCTAssertNil(missed(task("a", on: "2026-12-22", booked: at(28, 9))))
        XCTAssertNil(missed(task("a", on: "2026-12-24")))
    }

    func testAtACustomerAVisitSaysThatItIsBooked() {
        func words(_ task: TaskItem) -> String? {
            DatedTask(task, clock: clock).namedWhenWords(clock: clock, locale: MessageLocale.en)
        }
        XCTAssertEqual(words(task("a", booked: at(24, 9))), "Booked tomorrow 9 AM")
        XCTAssertEqual(words(task("a", booked: at(21, 9))), "Was booked Dec 21, 9 AM")
        XCTAssertEqual(words(task("a", due: at(25, 15))), "Due Fri 3 PM")
        XCTAssertNil(words(task("a")))
    }

    func testOnlyADueDateThatHasPassedIsLate() {
        XCTAssertTrue(DatedTask(task("a", on: "2026-12-20"), clock: clock).isLate)
        XCTAssertFalse(DatedTask(task("a", booked: at(21, 9)), clock: clock).isLate)
        XCTAssertFalse(DatedTask(task("a"), clock: clock).isLate)
    }

    func testAnUntimedTaskUnderItsOwnDaySaysNothing() {
        XCTAssertEqual(said(task("a", on: "2026-12-24"), underHeading: true), "")
    }

    func testAPhoneOnAnotherClockIsToldWhoseTimeItIs() throws {
        let toronto = try XCTUnwrap(TimeZone(identifier: "America/Toronto"))
        let clock = TaskClock(now: try XCTUnwrap(parseWireTimestamp("2026-12-23T15:00:00Z")), in: toronto)
        let visit = try XCTUnwrap(visitWhen("2026-12-25T02:00:00Z", clock: clock))
        XCTAssertEqual(visit.day, "2026-12-24")
        let said = { (locale: String, zone: String) in
            formatWhen(visit, clock: clock, underHeading: false, locale: locale, phone: TimeZone(identifier: zone)!)
        }
        XCTAssertEqual(said("en", "America/Vancouver"), "tomorrow 9 PM EST")
        XCTAssertEqual(said("fr-CA", "America/Vancouver"), "demain 21\u{A0}h HNE")
        XCTAssertEqual(said("en", "America/New_York"), "tomorrow 9 PM")
    }

    func testFrenchTimesDropTheMinutesOnTheHour() {
        XCTAssertEqual(said(task("a", booked: at(24, 9)), underHeading: true, locale: MessageLocale.frCA), "9\u{A0}h")
        XCTAssertEqual(said(task("a", due: at(23, 17, 30)), underHeading: true, locale: MessageLocale.frCA), "17\u{A0}h\u{A0}30")
    }

    // MARK: days on a clock

    func testADayIsWrittenOnTheCalendarsOwnClock() throws {
        for zone in ["America/Toronto", "America/Los_Angeles"] {
            let calendar = workspaceCalendar(timeZoneId: zone, base: Calendar(identifier: .gregorian))
            let midnight = try XCTUnwrap(taskDay("2026-11-12", calendar: calendar))
            XCTAssertEqual(taskDateKey(midnight, calendar: calendar), "2026-11-12", zone)
        }
    }

    func testTheWorkspaceCalendarFallsBackToThePhonesZone() {
        XCTAssertEqual(workspaceCalendar(timeZoneId: "America/Toronto").timeZone.identifier, "America/Toronto")
        XCTAssertEqual(workspaceCalendar(timeZoneId: nil).timeZone, Calendar.current.timeZone)
        XCTAssertEqual(workspaceCalendar(timeZoneId: "Not/AZone").timeZone, Calendar.current.timeZone)
    }
}
