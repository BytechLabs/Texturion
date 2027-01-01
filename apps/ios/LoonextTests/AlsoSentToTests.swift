import XCTest

@testable import Loonext

final class AlsoSentToTests: XCTestCase {
    private func message(_ id: String, _ direction: String, to numbers: String...) -> Message {
        let others = numbers.map { "{\"phone_e164\": \"\($0)\", \"contact_id\": null, \"name\": null}" }.joined(separator: ",")
        let json = """
        {"id": "\(id)", "conversation_id": "c1", "direction": "\(direction)", "body": "hi",
         "created_at": "2026-07-26T10:00:00Z", "also_to": \(numbers.isEmpty ? "null" : "[\(others)]")}
        """
        // A fixture that stops decoding is a broken test, not a passing one.
        return try! JSONDecoder().decode(Message.self, from: Data(json.utf8))
    }

    func testTheOthersAreNamedAtTheLastTextThatWentToThem() {
        let oldestFirst = [
            message("alone", "inbound"),
            message("first", "inbound", to: "+1", "+2"),
            message("ours", "outbound"),
            message("same", "inbound", to: "+2", "+1"),
            message("fewer", "inbound", to: "+2"),
            message("private", "inbound"),
            message("again", "inbound", to: "+2"),
        ]
        XCTAssertEqual(lastToSameOthers(oldestFirst.reversed()), ["same", "fewer", "again"])
    }

    func testSomebodyWithoutANameIsTheirNumber() {
        let others = [
            AlsoTo(phone_e164: "+14155550101", contact_id: "k2", name: "Dana Sample"),
            AlsoTo(phone_e164: "+14155550102", contact_id: nil, name: nil),
        ]
        XCTAssertEqual(alsoSentTo(others, locale: "en"), "Also sent to Dana Sample and (415)\u{00A0}555-0102")
        let more = others + [AlsoTo(phone_e164: "+14155550103", contact_id: nil, name: nil)]
        XCTAssertEqual(alsoSentTo(more, locale: "en"), "Also sent to Dana Sample and 2 others")
    }
}
