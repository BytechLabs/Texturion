import XCTest

@testable import Loonext

/// D226: a tick made with no signal stays on every screen that reads the task.
final class SavedTicksTests: XCTestCase {
    private let done = SavedTick(taskId: "t1", messageId: "m1", done: true, at: "2026-12-25T10:00:00Z")

    private func shown(_ json: String, status: String? = nil, _ tick: SavedTick) throws -> JSONValue {
        let data = showingSavedTicks(Data(json.utf8), query: ["status": status], ticks: [tick])
        return try JSONDecoder().decode(JSONValue.self, from: data)
    }

    private func value(_ json: String) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: Data(json.utf8))
    }

    func testAnOpenListLeavesOutWhatWasTicked() throws {
        XCTAssertEqual(
            try shown(
                #"{"data":[{"id":"t1","done":false,"status":"open"},{"id":"t2","done":false,"status":"open"}]}"#,
                status: "open",
                done
            ),
            try value(#"{"data":[{"id":"t2","done":false,"status":"open"}]}"#)
        )
    }

    func testADoneListLeavesOutWhatWasOpenedAgain() throws {
        let opened = SavedTick(taskId: "t1", messageId: nil, done: false, at: done.at)
        XCTAssertEqual(
            try shown(#"{"data":[{"id":"t1","done":true}]}"#, status: "done", opened),
            try value(#"{"data":[]}"#)
        )
    }

    func testTheTaskAndTheMessageItCameFromBothReadAsDone() throws {
        XCTAssertEqual(
            try shown(
                #"{"id":"t1","done":false,"status":"open","message":{"id":"m1","done_at":null}}"#,
                done
            ),
            try value(
                #"{"id":"t1","done":true,"status":"done","message":{"id":"m1","done_at":"2026-12-25T10:00:00Z"}}"#
            )
        )
    }

    func testMyDayLeavesItOutAndCountsOneLess() throws {
        XCTAssertEqual(
            try shown(
                #"{"my_tasks":[{"task_id":"t1"},{"task_id":"t2"}],"totals":{"my_tasks":2,"distinct_work":5}}"#,
                done
            ),
            try value(#"{"my_tasks":[{"task_id":"t2"}],"totals":{"my_tasks":1,"distinct_work":4}}"#)
        )
    }

    func testAChecklistReadsAsItWasLeftAndTheTaskStaysOpen() throws {
        let ticked = SavedTick(
            taskId: "t1", messageId: nil, done: false, at: done.at, checklist: ChecklistChange(id: "l1", done: true)
        )
        XCTAssertEqual(
            try shown(
                #"{"data":[{"id":"t1","done":false,"checklist":[{"id":"l1","text":"Mop","done":false}]}]}"#,
                status: "open",
                ticked
            ),
            try value(#"{"data":[{"id":"t1","done":false,"checklist":[{"id":"l1","text":"Mop","done":true}]}]}"#)
        )
    }

    func testALineComesBackWhereItWasAndIsNeverAddedTwice() {
        let lines = ["a", "b", "c"].map { ChecklistLine(id: $0, text: $0) }
        let without = ChecklistChange(remove: "b").applied(to: lines)
        XCTAssertEqual(without.map(\.id), ["a", "c"])
        let back = ChecklistChange(add: [lines[1]], at: 1)
        XCTAssertEqual(back.applied(to: without), lines)
        XCTAssertEqual(back.applied(to: lines), lines)
        XCTAssertEqual(ChecklistChange(id: "c", text: "Bins").applied(to: lines).map(\.text), ["a", "b", "Bins"])
    }

    func testAnAnswerThatSaysNothingAboutTheTaskIsLeftAlone() {
        let answer = Data(#"{"id":"t9","done":false}"#.utf8)
        XCTAssertEqual(showingSavedTicks(answer, query: [:], ticks: [done]), answer)
    }
}
