import XCTest

@testable import Loonext

/// The list For you leads with (D262), against the examples the website and Android run too.
final class NeedsYouTests: XCTestCase {
    private struct Row: Decodable, Need {
        let kind: NeedKind
        let id: String
        let at: String?

        private enum CodingKeys: String, CodingKey { case kind, id, at }

        init(from decoder: Decoder) throws {
            let row = try decoder.container(keyedBy: CodingKeys.self)
            let wire = try row.decode(String.self, forKey: .kind)
            kind = try XCTUnwrap(NeedKind(rawValue: wire), wire)
            id = try row.decode(String.self, forKey: .id)
            at = try row.decodeIfPresent(String.self, forKey: .at)
        }
    }

    private struct Example: Decodable {
        let name: String
        let needs: [Row]
        let order: [String]
        let first: [String]
    }

    private func examples() throws -> [Example] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let file = dir.appendingPathComponent("packages/shared/vectors/needs-you.json")
            if FileManager.default.fileExists(atPath: file.path) {
                return try JSONDecoder().decode([Example].self, from: Data(contentsOf: file))
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("needs-you vectors not found")
        return []
    }

    func testEverySharedExample() throws {
        let all = try examples()
        XCTAssertEqual(all.count, 11)
        for example in all {
            let inOrder = NeedsYou.inOrder(example.needs)
            XCTAssertEqual(inOrder.map(\.id), example.order, example.name)
            XCTAssertEqual(NeedsYou.first(inOrder).map(\.id), example.first, example.name)
        }
    }
}

/// What belongs in that list today.
@MainActor
final class NeedRowsTests: XCTestCase {
    /// Wednesday 23 December 2026, 10 in the morning on this phone.
    private let clock = TaskClock(now: NeedRowsTests.at(23, 10), in: .current)

    private static func at(_ day: Int, _ hour: Int = 14) -> Date {
        Calendar(identifier: .gregorian).date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour))!
    }

    private func time(_ day: Int) -> String { encodeDueAt(Self.at(day)) }

    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    /// `fields` is JSON, such as `"overdue":true`.
    private func isForToday(_ fields: String) throws -> Bool {
        let task: ForYouTask = try decode(#"{"task_id":"t1","title":"Paint the hallway"\#(fields)}"#)
        return task.isForToday(clock)
    }

    func testATaskIsForTodayWhenItIsLateTodayOrNeedsSortingOut() throws {
        XCTAssertTrue(try isForToday(#","due_on":"2026-12-20","overdue":true"#))
        XCTAssertTrue(try isForToday(#","scheduled_at":"\#(time(23))""#))
        XCTAssertTrue(try isForToday(#","calendar_hold":true"#))
    }

    func testATaskForAnotherDayWithNoDayOrATeammatesCanWait() throws {
        XCTAssertFalse(try isForToday(""))
        XCTAssertFalse(try isForToday(#","scheduled_at":"\#(time(24))""#))
        XCTAssertFalse(
            try isForToday(
                #","due_on":"2026-12-20","overdue":true,"teammate_visit":{"name":"Sam","starts_at":"\#(time(23))"}"#
            )
        )
    }

    func testTheDayReadsFailedTextTodaysVisitTheNewCustomerThenTheRest() throws {
        let day = try ForYouFixture(now: clock.now).forYou()
        XCTAssertEqual(day.needsYou(clock).map(\.id), ["c1", "t2", "c4", "t1", "c2", "c5", "c3"])
        XCTAssertEqual(day.waitingNotSent, 0)
    }

    func testADisputeToAnswerIsFirstAndItsConversationIsThereOnce() throws {
        let day: ForYou = try decode(#"""
        {"text_alerts":[{"conversation_id":"c1","kind":"text_failed",
          "contact":{"id":"p1","name":"Jake Thompson","phone_e164":"+14155560144"}}],
         "disputes":[{"conversation_id":"c1","amount_cents":45000,"currency":"usd","answer_by":"\#(time(22))",
          "contact":{"id":"p1","name":"Jake Thompson","phone_e164":"+14155560144"}}]}
        """#)
        let rows = day.needsYou(clock)
        XCTAssertEqual(rows.count, 1)
        guard case .dispute(let dispute) = rows.first else { return XCTFail("\(rows)") }
        XCTAssertEqual(dispute.amount_cents, 45000)
    }

    func testACustomerNobodyToldAboutAChangeStandsWithTheTextsThatDidNotGo() throws {
        let day: ForYou = try decode(#"""
        {"text_alerts":[{"conversation_id":"c1","kind":"text_failed",
          "contact":{"id":"p1","name":"Jake Thompson","phone_e164":"+14155560144"}}],
         "not_told":[
          {"id":"s1","conversation_id":"c1","body":"Moved.","recipient":"Jake Thompson","phone_e164":"+14155560144"},
          {"id":"s2","conversation_id":"c2","body":"Moved.","recipient":null,"phone_e164":"+14155560111","opted_out":true}],
         "waiting_on_you":[{"conversation_id":"c3","status":"open","last_message_at":"\#(time(22))"}]}
        """#)
        // One row for each conversation, and the text that failed says more.
        let rows = day.needsYou(clock)
        XCTAssertEqual(rows.map(\.id), ["c1", "c2", "c3"])
        guard case .textAlert(let alert) = rows[1] else { return XCTFail("\(rows[1])") }
        XCTAssertEqual(alert.kind, "not_told_opted_out")
        XCTAssertEqual(alert.contact.phone_e164, "+14155560111")
    }

    func testAMissedCallInTheListIsLeftOutOfTheRecentCalls() throws {
        let day = try ForYouFixture(now: clock.now).content()
        XCTAssertEqual(day.recentCalls.map(\.id), ["k1", "k2", "k3", "k3b", "k4"])
        XCTAssertEqual(day.callsToShow.map(\.id), ["k1", "k3", "k4"])
        // Two calls nobody picked up, one after the other, are one row.
        XCTAssertEqual(day.callsToShow.map(\.times), [1, 2, 1])
    }

    func testCustomersTheServerCountedButDidNotSendAreStillCounted() throws {
        let one = #""waiting_on_you":[{"conversation_id":"c1","status":"open","last_message_at":"\#(time(22))"}]"#
        let more: ForYou = try decode(#"{\#(one),"totals":{"waiting_on_you":3,"triage_conversations":2}}"#)
        XCTAssertEqual(more.waitingNotSent, 4)
        let uncounted: ForYou = try decode("{\(one)}")
        XCTAssertEqual(uncounted.waitingNotSent, 0)
    }

    func testACustomerOfSomebodyWhoIsOffWaitsWithTheOthers() throws {
        let day: ForYou = try decode(#"""
        {"waiting_on_you":[{"conversation_id":"c1","status":"open","last_message_at":"\#(time(21))"}],
         "covering":[{"conversation_id":"c2","status":"new","assignee_name":"Sam Rivera","last_message_at":"\#(time(22))"}],
         "totals":{"waiting_on_you":1,"covering":4}}
        """#)
        let rows = day.needsYou(clock)
        XCTAssertEqual(rows.map(\.id), ["c2", "c1"])
        guard case .waiting(let customer) = rows[0] else { return XCTFail("\(rows[0])") }
        XCTAssertEqual(customer.offToday, "Sam Rivera")
        XCTAssertEqual(day.waitingNotSent, 3)
    }
}
