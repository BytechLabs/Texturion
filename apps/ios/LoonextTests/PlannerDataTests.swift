import XCTest

@testable import Loonext

/// 24 December 2026 is a Thursday. Ana works 8 to 5 and is busy until 1 today; Ben has weekends off.
final class PlannerDataTests: XCTestCase {
    private let days = (0 ..< 14).map { PlannerClock.shift("2026-12-21", by: $0) }

    private func booking(
        _ id: String, _ taskId: String, _ personId: String?, _ date: String, start: String = "08:00", end: String = "13:00"
    ) -> PlannerBooking {
        PlannerBooking(id: id, task_id: taskId, assignee_id: personId, date: date, start: start, end: end)
    }

    private func task(
        _ id: String, due: String? = nil, booked: Bool = false, minutes: Int? = nil, people: [String] = []
    ) -> PlannerTask {
        PlannerTask(id: id, title: id, due: due, done: false, booked: booked, minutes: minutes, assignee_ids: people)
    }

    private func makeWeek(people: [String] = ["ana", "ben"]) -> PlannerWeek {
        let crew = people.map { id -> PlannerPerson in
            var working: [String: PlannerDay] = [:]
            for (index, date) in days.enumerated() {
                let busy = id == "ana" && date == "2026-12-24"
                working[date] = PlannerDay(
                    off: index % 7 > 4, start: "08:00", end: "17:00", free: busy ? "13:00" : "08:00"
                )
            }
            return PlannerPerson(id: id, name: id, hours: [:], own_hours: false, days: working)
        }
        return PlannerWeek(
            today: "2026-12-24",
            days: days,
            people: crew,
            tasks: [
                task("roof", booked: true, people: ["ana"]),
                task("sink", due: "2026-12-30", minutes: 45),
                task("gate", due: "2026-12-22", people: ["ben", "someone-who-left"]),
                task("shed"),
            ],
            bookings: [booking("b1", "roof", "ana", "2026-12-24")],
            more_tasks: false
        )
    }

    private func choice(_ taskId: String, _ people: [String], _ dates: [String]) -> BookingChoice {
        BookingChoice(
            taskId: taskId, assigneeIds: people, dates: dates, times: BookingTimes(start: "09:00", end: "11:00")
        )
    }

    // MARK: Who shares a row

    private struct RowCase: Decodable {
        struct Who: Decodable {
            let id: String
            let away: [String]?
        }

        struct Visit: Decodable {
            let who: String
            let task: String
            let date: String
            let start: String
            let end: String
            let warning: PlannerWarning?
        }

        let name: String
        let dates: [String]
        let people: [Who]
        let visits: [Visit]
        let rows: [[String]]

        var week: PlannerWeek {
            let open = PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00")
            let crew = people.map { who -> PlannerPerson in
                let away = who.away.map { [TimeOff(id: "off", from: $0[0], to: $0[1])] }
                let days = Dictionary(uniqueKeysWithValues: dates.map { ($0, open) })
                return PlannerPerson(id: who.id, name: who.id, hours: [:], own_hours: false, days: days, time_off: away)
            }
            let booked = visits.enumerated().map { index, visit in
                PlannerBooking(
                    id: "b\(index)", task_id: visit.task, assignee_id: visit.who, date: visit.date,
                    start: visit.start, end: visit.end, warning: visit.warning
                )
            }
            return PlannerWeek(
                today: dates[0], days: dates, people: crew, tasks: [], bookings: booked, more_tasks: false
            )
        }
    }

    private struct StandInCase: Decodable {
        struct Who: Decodable {
            let id: String
            let off: [String]?
        }

        struct Can: Decodable, Equatable {
            let id: String
            let instead: String
        }

        let name: String
        let people: [Who]
        let visits: [RowCase.Visit]
        let onTask: [String]?
        let held: [RowCase.Visit]?
        let going: [String]
        let dates: [String]
        let start: String
        let end: String
        let can: Can?

        var week: PlannerWeek {
            let all = ["2026-12-28", "2026-12-29", "2026-12-30"]
            let crew = people.map { who -> PlannerPerson in
                let days = Dictionary(uniqueKeysWithValues: all.map { date in
                    (date, PlannerDay(off: who.off?.contains(date) ?? false, start: "08:00", end: "17:00", free: "08:00"))
                })
                return PlannerPerson(id: who.id, name: who.id, hours: [:], own_hours: false, days: days)
            }
            let booked = visits.enumerated().map { index, visit in
                PlannerBooking(
                    id: "b\(index)", task_id: visit.task, assignee_id: visit.who, date: visit.date, start: visit.start, end: visit.end
                )
            }
            let tasks = [("paint", onTask ?? []), ("fence", [])].map { id, whose in
                PlannerTask(id: id, title: id, due: nil, done: false, booked: false, minutes: nil, assignee_ids: whose)
            }
            var week = PlannerWeek(today: all[0], days: all, people: crew, tasks: tasks, bookings: booked, more_tasks: false)
            week.held = held?.map {
                HeldTime(task_id: $0.task, assignee_id: $0.who, date: $0.date, start: $0.start, end: $0.end)
            }
            return week
        }
    }

    /// The website's and Android's own cases.
    private func vectors<Case: Decodable>(_ name: String) throws -> [Case] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let file = dir.appendingPathComponent("packages/shared/vectors/\(name).json")
            if FileManager.default.fileExists(atPath: file.path) {
                return try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("\(name) vectors not found")
        return []
    }

    private struct FreeCase: Decodable {
        let name: String
        let free: String
        let booked: [[String]]
        let planned: [[String]]
        let next: String
    }

    func testTheNextFreeTimePassesVisitsThatAreOnlyPlannedOnEveryClient() throws {
        let cases: [FreeCase] = try vectors("planner-free")
        XCTAssertEqual(cases.count, 7)
        let day = "2026-12-22"
        for one in cases {
            let working = PlannerDay(off: false, start: "08:00", end: "17:00", free: one.free)
            let week = PlannerWeek(
                today: day, days: [day],
                people: [PlannerPerson(id: "sam", name: "Sam", hours: [:], own_hours: false, days: [day: working])],
                tasks: [],
                bookings: one.booked.enumerated().map { index, visit in
                    PlannerBooking(id: "b\(index)", task_id: "paint", assignee_id: "sam", date: day, start: visit[0], end: visit[1])
                },
                more_tasks: false
            )
            let crew = week.with(one.planned.map {
                FilledVisit(task_id: "quote", title: "Quote", date: day, start: $0[0], end: $0[1], assignee_ids: ["sam"])
            })
            XCTAssertEqual(crew.people[0].days[day]?.free, one.next, one.name)
            XCTAssertEqual(crew.bookings.count, one.booked.count + one.planned.count, one.name)
        }
    }

    func testAVisitSomebodyChangedTakesThePlaceOfTheOneWorkedOut() throws {
        let day = "2026-12-22"
        func visit(_ task: String, _ start: String) -> FilledVisit {
            FilledVisit(task_id: task, title: task, date: day, start: start, end: "12:00", assignee_ids: ["sam"])
        }
        func saved(_ task: String) -> SavedBooking {
            SavedBooking(id: task, task_id: task, assignee_id: "sam", date: day, start: "08:00", end: "12:00")
        }
        let filled = FilledWeek(
            people: nil, visits: [visit("paint", "08:00"), visit("fence", "10:00")], save: [saved("paint"), saved("fence")],
            texts: [], left: 0
        )
        let choice = BookingChoice(
            taskId: "paint", assigneeIds: ["mia"], dates: ["2026-12-23"], times: BookingTimes(start: "09:00", end: "11:00")
        )
        let looked = PlannerWeek(today: day, days: [day, "2026-12-23"], people: [], tasks: [], bookings: [], more_tasks: false)
        let changed = filled.with(["paint": ChosenVisit(choice: choice, looked: looked)])
        XCTAssertEqual(changed.visits.map(\.task_id), ["fence", "paint"])
        XCTAssertEqual(changed.visits[1].date, "2026-12-23")
        XCTAssertEqual(changed.save.map(\.assignee_id), ["sam", "mia"])
        XCTAssertEqual(changed.texts, ["paint"])
    }

    func testPeopleWhoseDaysAreTheSameShareARowOnEveryClient() throws {
        let cases: [RowCase] = try vectors("planner-rows")
        XCTAssertEqual(cases.count, 8)
        for one in cases {
            XCTAssertEqual(one.week.rows(on: one.dates).map { $0.people.map(\.id) }, one.rows, one.name)
        }
    }

    func testSomebodyWhoCanGoTakesThePlaceOfOneWhoCantOnEveryClient() throws {
        let cases: [StandInCase] = try vectors("planner-stand-in")
        XCTAssertEqual(cases.count, 9)
        for one in cases {
            let times = BookingTimes(start: one.start, end: one.end)
            let found = one.week.standIn(for: BookingChoice(taskId: "paint", assigneeIds: one.going, dates: one.dates, times: times))
            XCTAssertEqual(found.map { StandInCase.Can(id: $0.goes.id, instead: $0.instead.id) }, one.can, one.name)
        }
    }

    // MARK: Days and times

    func testItOpensOnTheNextDayWithWorkInItUnlessADayWasPicked() throws {
        func week(_ opensOn: String) throws -> PlannerWeek {
            try JSONDecoder().decode(PlannerWeek.self, from: Data("""
            {"today":"2026-12-27"\(opensOn),"days":[],"people":[],"tasks":[],"bookings":[],"more_tasks":false}
            """.utf8))
        }
        let sunday = try week(#","opens_on":"2026-12-28""#)
        XCTAssertEqual(sunday.openingDay(from: "2026-12-27"), "2026-12-28")
        XCTAssertEqual(sunday.openingDay(from: "2026-12-23"), "2026-12-23")
        XCTAssertEqual(try week("").openingDay(from: "2026-12-27"), "2026-12-27", "an older server doesn't say")
    }

    func testATaskSaysWhoseItIsAndWhere() throws {
        let known = #"{"id":"a","title":"Fix the sink","place":["Maria Alvarez","1214 Cypress Ave"],"done":false,"booked":true,"assignee_ids":[]}"#
        let task = try JSONDecoder().decode(PlannerTask.self, from: Data(known.utf8))
        XCTAssertEqual(task.placeLine, "Maria Alvarez, 1214 Cypress Ave")
        let older = try JSONDecoder().decode(PlannerTask.self, from: Data(#"{"id":"a","title":"Fix the sink","done":false,"booked":true,"assignee_ids":[]}"#.utf8))
        XCTAssertNil(older.placeLine)
    }

    func testAWeekStartsOnMonday() {
        XCTAssertEqual(PlannerClock.monday(of: "2026-12-24"), "2026-12-21")
        XCTAssertEqual(PlannerClock.monday(of: "2026-12-21"), "2026-12-21")
        XCTAssertEqual(PlannerClock.monday(of: "2026-12-27"), "2026-12-21")
        XCTAssertEqual(PlannerClock.monday(of: "2027-01-01"), "2026-12-28")
    }

    func testDaysShiftAcrossMonthsAndClockChanges() {
        XCTAssertEqual(PlannerClock.shift("2026-12-28", by: 7), "2027-01-04")
        XCTAssertEqual(PlannerClock.shift("2026-03-07", by: 2), "2026-03-09")
        XCTAssertEqual(PlannerClock.shift("2026-11-02", by: -2), "2026-10-31")
        XCTAssertEqual(PlannerClock.dayNumber("2026-12-04"), "4")
    }

    func testTimesWrapPastMidnight() {
        XCTAssertEqual(PlannerClock.time("09:30", plus: 90), "11:00")
        XCTAssertEqual(PlannerClock.time("23:00", plus: 120), "01:00")
        XCTAssertEqual(PlannerClock.minutes(from: "09:30", to: "11:00"), 90)
        XCTAssertEqual(PlannerClock.minutes(from: "22:00", to: "02:00"), 240)
    }

    // MARK: What a booking starts with

    func testThePeopleAreWhoTheTaskIsAlreadyWith() {
        let week = makeWeek()
        XCTAssertEqual(week.likelyPeople(BookingStart(taskId: "gate", assigneeIds: ["ana"])), ["ana"])
        XCTAssertEqual(week.likelyPeople(BookingStart(taskId: "gate")), ["ben"])
        XCTAssertEqual(week.likelyPeople(BookingStart(taskId: "sink")), [])
        XCTAssertEqual(week.likelyPeople(BookingStart(booking: week.bookings[0])), ["ana"])
        XCTAssertEqual(week.likelyPeople(BookingStart(booking: booking("b2", "gate", nil, "2026-12-24"))), [])
        XCTAssertEqual(makeWeek(people: ["ana"]).likelyPeople(BookingStart()), ["ana"])
    }

    func testTheDayIsTheNextOneWithTimeLeft() {
        let week = makeWeek()
        XCTAssertEqual(week.nextWorkingDay("ana", from: "2026-12-24"), "2026-12-24")
        XCTAssertEqual(week.nextWorkingDay("ana", from: "2026-12-26"), "2026-12-28")
        XCTAssertEqual(week.nextWorkingDay(nil, from: "2026-12-27"), "2026-12-28")
        XCTAssertEqual(week.nextWorkingDay("ana", from: "2027-02-01"), "2027-02-01")
    }

    func testAWeekendNobodySaidTheyWorkIsOfferedOnlyWhenAskedFor() {
        let days = ["2026-12-26", "2026-12-27", "2026-12-28"]
        let working = Dictionary(uniqueKeysWithValues: days.map {
            ($0, PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00", rest: $0 < "2026-12-28"))
        })
        let ana = PlannerPerson(id: "ana", name: "Ana", hours: [:], own_hours: false, days: working)
        let week = PlannerWeek(today: days[0], days: days, people: [ana], tasks: [], bookings: [], more_tasks: false)
        XCTAssertEqual(week.nextWorkingDay("ana"), "2026-12-28")
        XCTAssertEqual(week.nextWorkingDay("ana", from: "2026-12-27"), "2026-12-27")
        XCTAssertEqual(week.workingDay("ana", after: "2026-12-25"), "2026-12-28")
        XCTAssertEqual(week.workingDay("ana", after: "2026-12-28"), "2026-12-29")
    }

    func testAnotherDayIsForThePeopleOfTheVisitBeforeIt() {
        let week = makeWeek()
        XCTAssertEqual(week.likelyPeople(BookingStart(taskId: "gate", after: week.bookings[0])), ["ana"])
    }

    func testOneDayStartsWhenThePersonIsFreeAndSeveralAreWholeDays() {
        let week = makeWeek()
        XCTAssertEqual(
            week.usualTimes(task: week.task("sink"), assigneeId: "ana", dates: ["2026-12-24"]),
            BookingTimes(start: "13:00", end: "13:45")
        )
        XCTAssertEqual(
            week.usualTimes(task: nil, assigneeId: "ben", dates: ["2026-12-24"]),
            BookingTimes(start: "08:00", end: "10:00")
        )
        XCTAssertEqual(
            week.usualTimes(task: week.task("sink"), assigneeId: "ana", dates: ["2026-12-29", "2026-12-28"]),
            BookingTimes(start: "08:00", end: "17:00")
        )
        XCTAssertEqual(
            week.usualTimes(task: nil, assigneeId: nil, dates: ["2026-12-24"]),
            BookingTimes(start: "08:00", end: "10:00")
        )
        XCTAssertEqual(
            week.usualTimes(task: nil, assigneeId: "ana", dates: []),
            BookingTimes(start: "08:00", end: "10:00")
        )
    }

    // MARK: What is wrong

    func testABookingSaysWhoIsBusyOffOrOutsideTheirHours() {
        let made = makeWeek()
        let open = ["mon": DayHours(open: "08:00", close: "17:00")]
        let ana = PlannerPerson(id: "ana", name: "ana", hours: open, own_hours: false, days: made.people[0].days)
        var week = PlannerWeek(
            today: made.today, days: made.days, people: [ana, made.people[1]], tasks: made.tasks,
            bookings: made.bookings, more_tasks: false
        )
        func clash(_ start: String, _ end: String, _ people: [String] = ["ana"], _ dates: [String] = ["2026-12-24"]) -> PlannerWarning? {
            week.clash(of: BookingChoice(
                taskId: "sink", assigneeIds: people, dates: dates, times: BookingTimes(start: start, end: end)
            ))
        }
        XCTAssertEqual(clash("12:00", "14:00", ["ben", "ana"]), PlannerWarning(reason: "overlap", title: "roof"))
        XCTAssertEqual(clash("13:00", "14:00", ["ana"], ["2026-12-26", "2026-12-24"]), PlannerWarning(reason: "off"))
        XCTAssertEqual(clash("07:30", "08:00"), PlannerWarning(reason: "hours"))
        XCTAssertEqual(clash("22:00", "02:00"), PlannerWarning(reason: "hours"))
        XCTAssertNil(clash("13:00", "14:00"))
        XCTAssertNil(clash("08:00", "13:00", []))
        // Nobody set hours, and a day that has passed is nobody's problem.
        XCTAssertNil(clash("06:00", "07:00", ["ben"]))
        XCTAssertNil(clash("08:00", "13:00", ["ana"], ["2026-12-23"]))
        // What is done is in nobody's way.
        week.tasks[0] = PlannerTask(
            id: "roof", title: "roof", due: nil, done: true, booked: true, minutes: nil, assignee_ids: []
        )
        XCTAssertNil(clash("12:00", "14:00"))
    }

    func testAVisitAfterTheDayItsTaskIsDueSaysSo() {
        var sink = task("sink", due: "2026-12-24")
        func late(_ task: PlannerTask, today: String = "2026-12-24", on date: String = "2026-12-26") -> PlannerWarning? {
            PlannerWeek(today: today, days: [today], people: [], tasks: [task], bookings: [], more_tasks: false)
                .pastDue(task.id, on: date)
        }
        XCTAssertEqual(late(sink), PlannerWarning(reason: "due", due: "2026-12-24"))
        XCTAssertEqual(late(sink)?.text(locale: "en"), "After its due date, Thu Dec 24")
        XCTAssertNil(late(sink, on: "2026-12-24"))
        // It was late already, or the repeat made the date.
        XCTAssertNil(late(sink, today: "2026-12-25"))
        sink.repeats = true
        XCTAssertNil(late(sink))
    }

    func testAVisitShowsWhatTheServerFoundUntilItIsChanged() {
        let week = makeWeek()
        var visit = week.bookings[0]
        visit.warning = PlannerWarning(reason: "travel", minutes: 20)
        let same = BookingChoice(
            taskId: "roof", assigneeIds: ["ana"], dates: ["2026-12-24"], times: BookingTimes(start: "08:00", end: "13:00")
        )
        XCTAssertEqual(week.clash(of: same, editing: [visit]), visit.warning)
        XCTAssertNil(week.clash(of: choice("roof", ["ana"], ["2026-12-24"]), editing: [visit]))
    }

    func testTheNoticeSaysWhereAVisitWent() {
        let week = makeWeek()
        let visit = week.bookings[0]
        func said(_ dates: [String], start: String = "08:00", end: String = "13:00", people: [String] = ["ana"]) -> String {
            let choice = BookingChoice(
                taskId: "roof", assigneeIds: people, dates: dates, times: BookingTimes(start: start, end: end)
            )
            return week.bookedMessage(choice, was: visit, locale: "en")
        }
        let moved = said(["2026-12-28"])
        XCTAssertTrue(moved.hasPrefix("Moved to Mon Dec 28, 8"), moved)
        XCTAssertTrue(said(["2026-12-24"], start: "09:00", end: "14:00").hasPrefix("Moved to Thu Dec 24, 9"))
        XCTAssertTrue(said(["2026-12-24"], people: ["ben"]).hasSuffix("for Thu Dec 24."))
        XCTAssertFalse(week.bookedMessage(choice("roof", ["ana"], ["2026-12-28"]), locale: "en").contains("Moved"))
    }

    func testSomebodyWhoWorksAloneIsNotNamed() {
        var alone = makeWeek()
        alone.people = alone.people.filter { $0.id == "ana" }
        let booked = choice("roof", ["ana"], ["2026-12-28"])
        XCTAssertEqual(alone.bookedMessage(booked, locale: "en"), "Booked for Mon Dec 28.")
        XCTAssertNotEqual(makeWeek().bookedMessage(booked, locale: "en"), "Booked for Mon Dec 28.")
    }

    // MARK: What is saved

    func testACrewOverSeveralDaysIsOneBookingEach() {
        let change = makeWeek().change(for: choice("sink", ["ana", "ben"], ["2026-12-29", "2026-12-28"]))
        XCTAssertEqual(change.save.map(\.date), ["2026-12-28", "2026-12-28", "2026-12-29", "2026-12-29"])
        XCTAssertEqual(change.save.map(\.assignee_id), ["ana", "ben", "ana", "ben"])
        XCTAssertEqual(Set(change.save.map(\.id)).count, 4)
        XCTAssertTrue(change.save.allSatisfy { $0.id == $0.id.lowercased() })
        XCTAssertEqual(change.remove, [])
    }

    func testBookingTheSameDayAgainChangesTheBookingAlreadyThere() {
        let change = makeWeek().change(for: choice("roof", ["ana"], ["2026-12-24"]))
        XCTAssertEqual(change.save.map(\.id), ["b1"])
        XCTAssertEqual(change.save.first?.start, "09:00")
    }

    func testMovingABookingKeepsItAndAddingADayMakesAnother() {
        let week = makeWeek()
        let moved = week.change(for: choice("roof", ["ben"], ["2026-12-28"]), editing: [week.bookings[0]])
        XCTAssertEqual(moved.save.map(\.id), ["b1"])
        XCTAssertEqual(moved.remove, [])

        let longer = week.change(for: choice("roof", ["ana"], ["2026-12-24", "2026-12-28"]), editing: [week.bookings[0]])
        XCTAssertEqual(longer.save.count, 2)
        XCTAssertEqual(longer.save[0].id, "b1")
        XCTAssertNotEqual(longer.save[1].id, "b1")
        XCTAssertEqual(longer.remove, [])
    }

    func testACrewMovesTogether() {
        var week = makeWeek()
        week.bookings.append(booking("b2", "roof", "ben", "2026-12-24"))
        week.bookings.append(booking("b3", "roof", nil, "2026-12-24"))
        let visit = week.visit(of: week.bookings[0])
        XCTAssertEqual(visit.map(\.id), ["b1", "b2"])
        XCTAssertEqual(week.likelyPeople(BookingStart(booking: week.bookings[1])), ["ana", "ben"])

        // The crew's visit is one of two still to take off. What is over stays.
        week.bookings.insert(booking("b0", "roof", "ana", "2026-12-23"), at: 0)
        XCTAssertEqual(week.visitsLeft(with: visit).map { $0.map(\.id) }, [["b1", "b2"], ["b3"]])

        let moved = week.change(for: choice("roof", ["ben", "ana"], ["2026-12-28"]), editing: visit)
        XCTAssertEqual(moved.save.map(\.id), ["b2", "b1"])
        XCTAssertEqual(moved.save.map(\.assignee_id), ["ben", "ana"])
        XCTAssertEqual(moved.remove, [])

        let alone = week.change(for: choice("roof", ["ben"], ["2026-12-28"]), editing: visit)
        XCTAssertEqual(alone.save.map(\.id), ["b2"])
        XCTAssertEqual(alone.remove, ["b1"])
    }

    func testDaysLookedAtLaterCanBeBookedToo() {
        let week = makeWeek()
        let later = PlannerWeek(
            today: week.today, days: ["2027-01-03", "2027-01-04"],
            people: [PlannerPerson(
                id: "ana", name: nil, hours: [:], own_hours: false,
                days: ["2027-01-04": PlannerDay(off: false, start: "07:00", end: "15:00", free: "10:00")]
            )],
            tasks: [], bookings: [week.bookings[0], booking("b9", "roof", "ana", "2027-01-04")], more_tasks: false
        )
        let all = week.withDays(of: [later])
        XCTAssertEqual(all.days.count, 15)
        XCTAssertEqual(all.bookings.map(\.id), ["b1", "b9"])
        XCTAssertEqual(all.usualTimes(task: nil, assigneeId: "ana", dates: ["2027-01-04"]).start, "10:00")
        XCTAssertEqual(all.usualTimes(task: nil, assigneeId: "ana", dates: ["2026-12-24"]).start, "13:00")
        XCTAssertEqual(all.change(for: choice("roof", ["ana"], ["2027-01-04"])).save.map(\.id), ["b9"])
    }

    func testAPlannedTimeStaysWhenSomebodyGoesAlong() {
        var week = makeWeek()
        let day = ["2026-12-24"]
        let planned = PlannedTime(dates: day, times: BookingTimes(start: "15:00", end: "16:00"))
        for people in [["ben"], ["ben", "ana"], []] {
            XCTAssertEqual(week.timesInPlan(planned, who: ["ben"], people: people, dates: day), planned.times)
        }
        // Somebody else, and another day, are free at another time. It takes as long as before.
        XCTAssertEqual(
            week.timesInPlan(planned, who: ["ben"], people: ["ana"], dates: day), BookingTimes(start: "13:00", end: "14:00")
        )
        let friday = week.timesInPlan(planned, who: ["ben"], people: ["ben"], dates: ["2026-12-25"])
        XCTAssertEqual(friday, BookingTimes(start: friday.start, end: PlannerClock.time(friday.start, plus: 60)))
        XCTAssertNotEqual(friday, planned.times)
        // One that is booked keeps the time it has, unless somebody is busy then and another time is free.
        let moves = PlannerBooking(
            id: "m1", task_id: "shed", assignee_id: "ben", date: "2026-12-28", start: "14:00", end: "15:30"
        )
        let kept = week.timesInPlan(planned, who: ["ben"], people: ["ana"], dates: day, booking: moves)
        XCTAssertEqual(kept, BookingTimes(start: "14:00", end: "15:30"))
        let early = PlannerBooking(
            id: "m1", task_id: "shed", assignee_id: "ben", date: "2026-12-28", start: "09:00", end: "10:00"
        )
        let free = week.timesInPlan(planned, who: ["ben"], people: ["ana"], dates: day, booking: early)
        XCTAssertEqual(free, BookingTimes(start: "13:00", end: "14:00"))
        week.bookings.append(booking("b2", "gate", "ana", "2026-12-24", start: "13:00", end: "17:00"))
        let full = week.timesInPlan(planned, who: ["ben"], people: ["ana"], dates: day, booking: early)
        XCTAssertEqual(full, BookingTimes(start: "09:00", end: "10:00"))
    }

    func testAVisitSaysWhoseTimeItMayBecomeWhileACustomerIsChoosing() {
        var week = makeWeek()
        let day = "2026-12-24"
        week.held = [HeldTime(task_id: "fence", assignee_id: "ana", date: day, start: "15:00", end: "16:00", customer: "Maria")]
        func clash(_ start: String, _ end: String, by person: String = "ana", task: String = "gate") -> PlannerWarning? {
            let times = BookingTimes(start: start, end: end)
            return week.clash(of: BookingChoice(taskId: task, assigneeIds: [person], dates: [day], times: times))
        }
        let says = PlannerWarning(reason: "offered", customer: "Maria")
        XCTAssertEqual(clash("15:30", "17:00"), says)
        XCTAssertNil(clash("16:00", "17:00"))
        XCTAssertNil(clash("15:30", "17:00", by: "ben"))
        // Their own visit, at one of the times they were offered.
        XCTAssertNil(clash("15:00", "16:00", task: "fence"))
        let clock = TaskClock(now: PlannerClock.day("2026-12-22"), in: .gmt)
        XCTAssertEqual(says.text(locale: "en", clock: clock), "Also offered to Maria")
        let nobody = PlannerWarning(reason: "offered")
        XCTAssertEqual(nobody.text(locale: "fr-CA", clock: clock), "Aussi proposée à un client")
    }

    func testAVisitSaysWhichTimeTheCustomerPickedWhenItGoesToAnotherOne() {
        var week = makeWeek()
        let day = "2026-12-24"
        week.tasks = [PlannerTask(
            id: "t9", title: "Fix the tap", due: nil, done: false, booked: false, minutes: 60, assignee_ids: [],
            offer: OfferedDay(picked_at: "2026-12-24T15:00:00Z", picked: PickedVisit(date: day, start: "15:00", end: "16:00")),
            customer_text: CustomerText(customer: "Maria")
        )]
        func clash(_ start: String, _ dates: [String]) -> PlannerWarning? {
            let times = BookingTimes(start: start, end: PlannerClock.time(start, plus: 60))
            return week.clash(of: BookingChoice(taskId: "t9", assigneeIds: ["ana"], dates: dates, times: times))
        }
        let says = PlannerWarning(reason: "picked", pickedAt: "2026-12-24T15:00:00Z", customer: "Maria")
        XCTAssertNil(clash("15:00", [day]))
        XCTAssertEqual(clash("14:00", [day]), says)
        XCTAssertEqual(clash("15:00", [day, "2026-12-25"]), says)
        let now = PlannerClock.day("2026-12-22")
        let words = says.text(locale: "en", clock: TaskClock(now: now, in: .gmt))
        XCTAssertEqual(words?.hasPrefix("Maria picked Thu\u{00A0}3\u{00A0}PM"), true, words ?? "nothing")
        // Another day, or somebody else, keeps the time they agreed to.
        let planned = PlannedTime(dates: [day], times: BookingTimes(start: "15:00", end: "16:00"))
        let friday = week.timesInPlan(planned, who: [], people: ["ana"], dates: ["2026-12-25"], booking: week.tasks[0].agreed)
        XCTAssertEqual(friday, planned.times)
    }

    /// Two visits of a day that is moved: one stays or goes elsewhere, and only that changes in what is saved.
    func testADayMovesWithoutWhatStaysAndWithWhatSomebodyChose() throws {
        var week = makeWeek()
        week.bookings = [booking("b1", "roof", "ana", "2026-12-24"), booking("b2", "shed", "ben", "2026-12-24")]
        let crews = week.bookings.map { [$0] }
        func moved(_ booking: PlannerBooking) -> MovedVisit {
            MovedVisit(
                ids: [booking.id], task_id: booking.task_id, title: booking.task_id, date: "2026-12-28", start: booking.start,
                end: booking.end, assignee_ids: [booking.assignee_id ?? ""]
            )
        }
        func saved(_ booking: PlannerBooking, _ date: String) -> SavedBooking {
            SavedBooking(
                id: booking.id, task_id: booking.task_id, assignee_id: booking.assignee_id, date: date, start: booking.start,
                end: booking.end
            )
        }
        let all = DayMove(
            to: "2026-12-28", visits: week.bookings.map(moved), save: week.bookings.map { saved($0, "2026-12-28") },
            remove: [], texts: ["roof"]
        )
        func day(_ keep: [String], _ chosen: [String: ChosenVisit] = [:]) -> DayBeingMoved {
            DayBeingMoved(week: week, crews: crews, keep: keep, chosen: chosen, move: all)
        }
        XCTAssertEqual(day([]).moving.map(\.visit.date), ["2026-12-28", "2026-12-28"])
        XCTAssertEqual(day([]).change(all), BookingChange(save: all.save, remove: [], texts: ["roof"]))
        XCTAssertEqual(day(["b1"]).moving.map(\.visit.task_id), ["shed"])

        // Ana goes to the shed too, while she is at the roof.
        let monday = choice("shed", ["ana"], ["2026-12-28"])
        let other = day([], ["b2": ChosenVisit(choice: monday, looked: week)])
        let visit = try XCTUnwrap(other.place(crews[1]))
        XCTAssertEqual(visit.was, VisitTimes(start: "08:00", end: "13:00"))
        XCTAssertEqual(other.warned(visit, crews[1]).warning?.reason, "overlap")
        let change = other.change(all)
        XCTAssertEqual(change.save.map(\.id), ["b1", "b2"])
        XCTAssertEqual(change.save.map(\.assignee_id), ["ana", "ana"])
        XCTAssertEqual(change.save.map(\.start), ["08:00", "09:00"])
        XCTAssertEqual(change.texts, ["roof", "shed"])
        // The time the roof leaves is free for the shed.
        let today = day([], ["b2": ChosenVisit(choice: choice("shed", ["ana"], ["2026-12-24"]), looked: week)])
        XCTAssertNil(today.warned(try XCTUnwrap(today.place(crews[1])), crews[1]).warning)
    }

    func testMovingOntoADayAlreadyBookedLeavesOneBooking() {
        var week = makeWeek()
        week.bookings.append(booking("b2", "roof", "ana", "2026-12-28"))
        let change = week.change(for: choice("roof", ["ana"], ["2026-12-28"]), editing: [week.bookings[0]])
        XCTAssertEqual(change.save.map(\.id), ["b2"])
        XCTAssertEqual(change.remove, ["b1"])
    }

    func testAVisitNobodyHasYetIsFilledBeforeAnotherIsAdded() {
        var week = makeWeek()
        week.bookings = [booking("b1", "roof", nil, "2026-12-24")]
        let change = week.change(for: choice("roof", ["ana", "ben"], ["2026-12-24"]))
        XCTAssertEqual(change.save.map(\.assignee_id), ["ana", "ben"])
        XCTAssertEqual(change.save[0].id, "b1")
        XCTAssertNotEqual(change.save[1].id, "b1")
    }

    func testTakingEverybodyOffABookingKeepsTheVisit() {
        let week = makeWeek()
        let change = week.change(for: choice("roof", [], ["2026-12-24"]), editing: [week.bookings[0]])
        XCTAssertEqual(change.save.map(\.id), ["b1"])
        XCTAssertNil(change.save[0].assignee_id)
        XCTAssertEqual(change.remove, [])
    }

    func testABookingAsksForTheCustomersTextAndLeavesTheirReminderAlone() {
        let change = makeWeek().change(for: choice("roof", ["ana"], ["2026-12-24"]))
        XCTAssertEqual(change.texts, ["roof"])
        XCTAssertNil(change.reminders)
    }

    func testTheVisitsAfterThisOneChangeOnlyWhenAsked() throws {
        var choice = choice("roof", ["ana"], ["2026-12-24"])
        XCTAssertNil(makeWeek().change(for: choice).later)
        choice.later = true
        let request = BookingsRequest(day: "2026-12-21", task: nil, change: makeWeek().change(for: choice))
        XCTAssertEqual(request.later, true)
        let sent = try JSONDecoder().decode(BookingChange.self, from: JSONEncoder().encode(request))
        XCTAssertEqual(sent.later, true)
    }

    func testTheWeekShowsAChangeBeforeTheServerAnswers() {
        let before = makeWeek()
        XCTAssertEqual(before.toBook.map(\.id), ["gate", "sink", "shed"])

        let after = before.applying(before.change(for: choice("sink", ["ana"], ["2026-12-24"])))
        XCTAssertEqual(after.toBook.map(\.id), ["gate", "shed"])
        XCTAssertEqual(after.bookings(for: "ana", on: "2026-12-24").map(\.task_id), ["roof", "sink"])
        XCTAssertEqual(after.applying(BookingChange(remove: ["b1"])).bookings.map(\.task_id), ["sink"])
    }

    func testDaysOffRunFromTheFirstPressedToTheLast() {
        let first = PlannerClock.daysPicked([], pressing: "2026-12-30")
        XCTAssertEqual(first, ["2026-12-30"])
        let range = PlannerClock.daysPicked(first, pressing: "2027-01-02")
        XCTAssertEqual(range, ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"])
        XCTAssertEqual(PlannerClock.daysPicked(range, pressing: "2026-12-31"), ["2026-12-31"])
        XCTAssertEqual(PlannerClock.daysPicked(first, pressing: "2026-12-29"), ["2026-12-29"])
        XCTAssertEqual(PlannerClock.daysPicked(first, pressing: "2026-12-30"), [])
    }

    // MARK: The server's answers

    func testAWeekFromTheServerIsRead() throws {
        let json = """
        {"today":"2026-12-24","days":["2026-12-21"],"more_tasks":true,
         "people":[{"id":"ana","name":null,"own_hours":true,
           "hours":{"mon":{"open":"08:00","close":"17:00"},"sun":null},
           "time_off":[{"id":"off-1","from":"2026-12-24","to":"2026-12-26"}],
           "days":{"2026-12-21":{"off":false,"start":"08:00","end":"17:00","free":"09:30"}}}],
         "tasks":[{"id":"roof","title":"Roof","due":null,"done":false,"booked":true,"minutes":null,"assignee_ids":["ana"],
           "repeats":true,"repeat":{"id":"s1","kind":"schedule","unit":"week","every":2,"ends":{"kind":"never"},"stopped":false}},
          {"id":"gate","title":"Gate","due":"2026-12-23","done":false,"booked":false,"minutes":null,"assignee_ids":[],"repeat":null}],
         "bookings":[
           {"id":"b1","task_id":"roof","assignee_id":"ana","date":"2026-12-21","start":"08:00","end":"09:30","warning":null},
           {"id":"b2","task_id":"roof","assignee_id":"ana","date":"2026-12-21","start":"09:30","end":"10:00",
            "warning":{"reason":"travel","minutes":12.4}}]}
        """
        let week = try JSONDecoder().decode(PlannerWeek.self, from: Data(json.utf8))
        XCTAssertEqual(week.person("ana")?.shownName(locale: "en"), "Teammate")
        XCTAssertEqual(week.person("ana")?.days["2026-12-21"]?.free, "09:30")
        XCTAssertEqual(week.person("ana")?.time_off, [TimeOff(id: "off-1", from: "2026-12-24", to: "2026-12-26")])
        XCTAssertEqual(week.tasks[0].repeat.map { taskRepeatSummary($0, locale: "en") }, "Repeats every 2 weeks")
        XCTAssertNil(week.tasks[1].repeat)
        XCTAssertEqual(week.tasks.map { $0.isOverdue(on: week.today) }, [false, true])
        XCTAssertNil(week.bookings[0].warning)
        XCTAssertEqual(week.bookings[1].warning?.text(locale: "en"), "Needs 13 more min to drive there")
    }

    func testTheCustomersOfWhoeverRunsLateAreToldSo() throws {
        let json = """
        {"to":"2026-12-24","visits":[
          {"task_id":"roof","title":"Roof","date":"2026-12-24","start":"10:30","end":"11:30",
           "was":{"start":"10:00","end":"11:00"},"assignee_ids":["ana"],"warning":null},
          {"task_id":"fence","title":"Fence","date":"2026-12-24","start":"14:00","end":"15:00",
           "was":null,"assignee_ids":["ana"],"warning":null}],
         "save":[{"id":"b1","task_id":"roof","assignee_id":"ana","date":"2026-12-24","start":"10:30","end":"11:30"}],
         "remove":[],"texts":["roof"],"full":[]}
        """
        let move = try JSONDecoder().decode(DayMove.self, from: Data(json.utf8))
        XCTAssertEqual(move.visits.map(\.was), [VisitTimes(start: "10:00", end: "11:00"), nil])
        var change = move.change
        XCTAssertNil(BookingsRequest(day: "2026-12-21", change: change).late)
        change.late = true
        let request = BookingsRequest(day: "2026-12-21", change: change)
        XCTAssertEqual(request.late, true)
        XCTAssertEqual(request.texts, ["roof"])
        XCTAssertEqual(RunningLateSheet.query(person: "ana", minutes: 60), ["person": "ana", "by": "60"])
    }

    func testASaveAnswersWithTheTextsToAskAboutAndWhatUndoSendsBack() throws {
        let json = """
        {"week":{"today":"2026-12-24","days":[],"people":[],"tasks":[],"bookings":[],"more_tasks":false},
         "offers":[{"id":"text-1","task_id":"roof","conversation_id":"c1","body":"Your visit moved.","recipient":null,
           "phone_e164":"+14165550142","sends_at":null}],
         "undo":{"save":[{"id":"b2","task_id":"gate","assignee_id":null,"date":"2026-12-24","start":"08:00","end":"09:00"}],"remove":["b1"],"assignees":[],"reminders":[{"task_id":"roof","on":true}],"texts":["roof"],
         "series":[{"id":"s1","visits":null,"assignee_ids":["ana"]}],"saved_at":"2026-12-24T17:00:00.000Z"}}
        """
        let saved = try JSONDecoder().decode(SavedBookings.self, from: Data(json.utf8))
        XCTAssertEqual(saved.offers?.map(\.body), ["Your visit moved."])
        // What was taken off is only in what puts it back.
        XCTAssertEqual(saved.tasks(of: BookingChange(remove: ["b2"])), ["gate"])
        let again = BookingsRequest(day: "2026-12-21", task: nil, change: saved.undo)
        XCTAssertEqual(again.reminders, [ReminderChoice(task_id: "roof", on: true)])
        XCTAssertEqual(again.texts, ["roof"])
        XCTAssertEqual(again.series, .array([
            .object(["id": .string("s1"), "visits": .null, "assignee_ids": .array([.string("ana")])]),
        ]))
        XCTAssertEqual(again.saved_at, "2026-12-24T17:00:00.000Z")
    }

    func testAWarningThisVersionDoesNotKnowSaysNothing() {
        XCTAssertNil(PlannerWarning(reason: "weather").text(locale: "en"))
        XCTAssertEqual(PlannerWarning(reason: "overlap", title: "Roof").text(locale: "fr-CA"), "Chevauche Roof")
    }

    /// A task's page knows when its visit starts, and the form needs the booking itself.
    func testATasksVisitIsFoundByWhenItStartsOnTheBusinessClock() throws {
        let clock = TaskClock(in: try XCTUnwrap(TimeZone(identifier: "America/New_York")))
        let start = try XCTUnwrap(parseWireTimestamp("2026-12-29T14:00:00Z"))
        let bookings = ["2026-12-28", "2026-12-29"].map {
            PlannerBooking(id: $0, task_id: "roof", assignee_id: "ana", date: $0, start: "09:00", end: "12:00")
        }
        let week = PlannerWeek(
            today: "2026-12-27", days: ["2026-12-28", "2026-12-29"], people: [], tasks: [], bookings: bookings,
            more_tasks: false
        )
        XCTAssertEqual(week.booking(of: "roof", at: start, clock: clock)?.id, "2026-12-29")
        XCTAssertNil(week.booking(of: "roof", at: start.addingTimeInterval(1800), clock: clock))
        XCTAssertNil(week.booking(of: "sink", at: start, clock: clock))
    }

    func testCompanyHoursAreSentAsNull() {
        let body = PlannerWeek.hoursBody(day: "2026-12-21", assigneeId: "ana", hours: nil)
        XCTAssertEqual(body, .object([
            "day": .string("2026-12-21"), "days": .number(14), "assignee_id": .string("ana"), "hours": .null,
        ]))

        let monday = DayForm(weekday: "mon", enabled: true, open: "07:00", close: "15:00")
        let sunday = DayForm(weekday: "sun", enabled: false, open: "09:00", close: "17:00")
        guard case .object(let own) = PlannerWeek.hoursBody(
            day: "2026-12-21", assigneeId: "ana", hours: [monday, sunday]
        ) else { return XCTFail("The hours are not an object") }
        XCTAssertEqual(own["hours"], .object(["mon": .object(["open": .string("07:00"), "close": .string("15:00")])]))
    }

    func testMovingADayAsksForItsCustomersTexts() {
        let move = DayMove(to: "2026-12-29", visits: [], save: [], remove: ["b1"], texts: ["t1"])
        XCTAssertEqual(move.change, BookingChange(remove: ["b1"], texts: ["t1"]))
        XCTAssertEqual(
            DayMoveAsk(from: "2026-12-28", person: "sam", giveTo: "mia").query.compactMapValues { $0 },
            ["from": "2026-12-28", "person": "sam", "give_to": "mia"]
        )
        XCTAssertEqual(DayMoveAsk(from: "2026-12-28", keep: ["b1", "b2"]).query["keep"], "b1,b2")
        XCTAssertEqual(DayMoveAsk(from: "2026-12-28", person: "sam", isShared: true).query["share"], "true")
    }

    func testSomebodyWhoIsOffNeedsCoverOnlyWhileOthersWork() {
        func day(off: Bool) -> PlannerDay { PlannerDay(off: off, start: "08:00", end: "17:00", free: "08:00") }
        func week(benIsOff: Bool) -> PlannerWeek {
            PlannerWeek(
                today: "2026-12-28", days: ["2026-12-28", "2026-12-29"],
                people: [
                    PlannerPerson(
                        id: "ana", name: "Ana", hours: [:], own_hours: false, days: ["2026-12-28": day(off: true)],
                        time_off: [TimeOff(id: "o1", from: "2026-12-28", to: "2026-12-28")]
                    ),
                    PlannerPerson(id: "ben", name: "Ben", hours: [:], own_hours: false, days: ["2026-12-28": day(off: benIsOff)]),
                ],
                tasks: [], bookings: [], more_tasks: false
            )
        }
        XCTAssertTrue(week(benIsOff: false).needsCover("ana", on: "2026-12-28"))
        XCTAssertFalse(week(benIsOff: true).needsCover("ana", on: "2026-12-28"))
        XCTAssertFalse(week(benIsOff: false).needsCover("ana", on: "2026-12-29"))
        XCTAssertFalse(week(benIsOff: false).needsCover("ben", on: "2026-12-28"))
        XCTAssertFalse(week(benIsOff: false).needsCover(nil, on: "2026-12-28"))
    }

    func testADayHasWorkWhenOneOfThoseAskedAboutIsBookedOrAnybodyWhenNobodyIsNamed() {
        let week = makeWeek()
        XCTAssertEqual([["ana"], ["ben"], []].map { week.hasWork($0, on: "2026-12-24") }, [true, false, true])
        XCTAssertFalse(week.hasWork([], on: "2026-12-25"))
        // Whoever is going to the task that is being booked, it has that day already.
        XCTAssertTrue(week.hasWork(["ben"], on: "2026-12-24", taskId: week.bookings[0].task_id))
    }

    func testAJobThatRanAllWeekWaitsForMoreDaysUntilItHasThem() {
        var week = makeWeek()
        for index in week.tasks.indices where week.tasks[index].id == "roof" { week.tasks[index].goes_on = true }
        XCTAssertTrue(week.toBook.contains { $0.id == "roof" })
        let after = week.applying(week.change(for: choice("roof", ["ana"], ["2026-12-24"])))
        XCTAssertFalse(after.toBook.contains { $0.id == "roof" })
    }

    func testVisitsWithTheSameHoursAndPeopleAreOneLine() {
        func visit(_ date: String, _ start: String = "08:00", _ people: [String] = ["ana", "ben"]) -> FilledVisit {
            FilledVisit(
                task_id: "roof", title: "Mend the roof", date: date, start: start, end: "16:00", assignee_ids: people,
                carried: true
            )
        }
        let visits = [
            visit("2026-12-28"), visit("2026-12-29"), visit("2026-12-30", "09:00"), visit("2026-12-31"),
            visit("2027-01-01", "08:00", ["ana"]),
        ]
        XCTAssertEqual(
            visits.alike.map { $0.map(\.date) },
            [["2026-12-28", "2026-12-29", "2026-12-31"], ["2026-12-30"], ["2027-01-01"]]
        )
        XCTAssertEqual(
            PlannerClock.runs(visits.alike[0].map(\.date)),
            ["2026-12-28" ... "2026-12-29", "2026-12-31" ... "2026-12-31"]
        )
    }

    func testVisitsPastTheWeekOnScreenAreCounted() {
        let week = makeWeek()
        let visits = [week.days[6], week.days[7]].map {
            FilledVisit(task_id: $0, title: "Mend the roof", date: $0, start: "08:00", end: "10:00", assignee_ids: [])
        }
        XCTAssertEqual(FilledWeek(people: nil, visits: visits, save: [], texts: [], left: 0).later(than: week), 1)
    }

    func testATaskLeftOutOfBookingEverythingIsNotSaved() {
        let bookings = ["t1", "t2"].map {
            SavedBooking(id: "b-\($0)", task_id: $0, assignee_id: "sam", date: "2026-12-29", start: "09:00", end: "11:00")
        }
        let filled = FilledWeek(people: nil, visits: [], save: bookings, texts: ["t1", "t2"], left: 0)
        let kept = filled.without(["t2"])
        XCTAssertEqual(kept.change, BookingChange(save: [bookings[0]], texts: ["t1"]))
    }

    func testABookingCanMakeItsTaskRepeat() throws {
        let change = BookingChange(repeat: BookingRepeat(task_id: "t1", unit: "week", every: 2))
        let sent = try JSONEncoder().encode(BookingsRequest(day: "2026-12-28", task: nil, change: change))
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        let rule = try XCTUnwrap(body["repeat"] as? [String: Any])
        XCTAssertEqual(rule["unit"] as? String, "week")
        XCTAssertEqual(rule["every"] as? Int, 2)
        XCTAssertNil(rule["due_on"])
    }
}
