import SwiftUI
import XCTest

@testable import Loonext

/// What a task in the queue says about itself. The website's `task-rows.test.tsx` covers the same cases.
final class QueuedTaskTextTests: XCTestCase {
    /// Wednesday 23 December 2026, 10 in the morning on this phone.
    private let clock = TaskClock(now: QueuedTaskTextTests.at(23, 10), in: .current)

    private static func at(_ day: Int, _ hour: Int) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour)
        )!
    }

    private func time(_ day: Int, _ hour: Int) -> String { encodeDueAt(Self.at(day, hour)) }

    /// `fields` is JSON, such as `"overdue":true`.
    private func task(_ id: String = "t1", _ fields: String...) throws -> ForYouTask {
        try decode(#"{"task_id":"\#(id)","title":"Paint the hallway""# + fields.map { "," + $0 }.joined() + "}")
    }

    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func timing(_ task: some QueuedTask, _ locale: String = "en") -> QueuedTaskTiming? {
        queuedTaskTiming(task, clock: clock, locale: locale)
    }

    func testMyVisitIsTheDateHoweverLateTheTaskIs() throws {
        let booked = try task(
            "t1", #""due_at":"\#(time(21, 9))","overdue":true,"scheduled_at":"\#(time(24, 9))""#
        )
        XCTAssertEqual(timing(booked)?.text.visible, "Booked tomorrow 9 AM")
        XCTAssertEqual(timing(booked, "fr-CA")?.text.visible, "Planifiée : demain 9\u{A0}h")
        XCTAssertEqual(timing(booked)?.late, false)
        XCTAssertEqual(timing(booked)?.booked, true)
    }

    func testATeammatesVisitNamesWhoIsGoing() throws {
        let sam = try task("t1", #""teammate_visit":{"name":"Sam","starts_at":"\#(time(23, 14))"}"#)
        XCTAssertEqual(timing(sam)?.text.visible, "Sam is booked today 2 PM")
        let unnamed = try task("t1", #""teammate_visit":{"name":null,"starts_at":"\#(time(23, 14))"}"#)
        XCTAssertEqual(timing(unnamed)?.text.visible, "Teammate is booked today 2 PM")
    }

    func testADueDayNeedsNoTime() throws {
        XCTAssertEqual(timing(try task("t1", #""due_on":"2026-12-23""#))?.text.visible, "Due today")
        XCTAssertEqual(timing(try task("t1", #""due_at":"\#(time(25, 15))""#))?.text.visible, "Due Fri 3 PM")
        let late = try task("t1", #""due_on":"2026-12-20","overdue":true"#)
        XCTAssertEqual(timing(late)?.text.visible, "Overdue since Dec 20")
        XCTAssertEqual(timing(late)?.late, true)
        XCTAssertEqual(timing(late)?.booked, false)
    }

    func testVoiceOverHearsTheWholeDate() throws {
        let spoken = try XCTUnwrap(timing(try task("t1", #""scheduled_at":"\#(time(24, 9))""#))).text.spoken
        XCTAssertTrue(spoken.contains("Dec 24, 2026"), spoken)
    }

    func testATaskWithNothingPlannedSaysNothing() throws {
        XCTAssertNil(timing(try task()))
        XCTAssertEqual(queuedTaskPlace(try task()), "")
    }

    func testWhoAndWhereAreSaidTogetherOrAlone() throws {
        let both = try task("t1", #""customer":"Maria Alvarez","address":"14 Birch Lane""#)
        XCTAssertEqual(queuedTaskPlace(both), "Maria Alvarez, 14 Birch Lane")
        let unassigned: ForYouTriageTask = try decode(
            #"{"task_id":"t2","title":"Quote","customer":" ","address":"14 Birch Lane"}"#
        )
        XCTAssertEqual(queuedTaskPlace(unassigned), "14 Birch Lane")
    }

    func testFinishingATaskTakesItOffTheListAndTheCounts() throws {
        let queue: ForYou = try decode(
            #"""
            {"my_tasks":[{"task_id":"t1","title":"One"},{"task_id":"t2","title":"Two"}],
             "totals":{"my_tasks":2}}
            """#
        )
        let left = queue.withoutMyTask("t1")
        XCTAssertEqual(left.my_tasks.map(\.task_id), ["t2"])
        XCTAssertEqual(left.totals?.my_tasks, 1)
        XCTAssertEqual(queue.withoutMyTask("gone").my_tasks.count, 2)
    }

    func testClearingAReminderTakesItOffTheList() throws {
        let queue: ForYou = try decode(
            #"""
            {"follow_ups":[{"conversation_id":"c1","status":"open","last_message_at":"2026-12-01T09:00:00Z",
                            "due_at":"2026-12-20T09:00:00Z"}]}
            """#
        )
        XCTAssertTrue(queue.withoutReminder("c1").follow_ups.isEmpty)
        XCTAssertEqual(queue.withoutReminder("gone").follow_ups.count, 1)
    }
}
