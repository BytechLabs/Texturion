import XCTest

@testable import Loonext

/// #246 — how a duplicate pair is named to somebody deciding whether to merge.
///
/// The words are the whole basis of that decision: get them wrong and a crew
/// merges two customers who are not the same person, which is the one mistake
/// here that costs more than doing nothing.
final class DuplicateLabelTests: XCTestCase {
    private func pair(_ first: String?, _ second: String?) -> DuplicatePair {
        DuplicatePair(
            contact_a: "1", name_a: first, phone_a: "+14155550104",
            contact_b: "2", name_b: second, phone_b: "+14155550105", reason: ""
        )
    }

    func testAPairIsCalledByTheNameBothHave() {
        XCTAssertEqual(
            duplicateTitle(pair("Dana Reyes", "dana reyes "), locale: MessageLocale.en), "Dana Reyes may be here twice"
        )
        for (first, second) in [("Dana Reyes", "Dana R"), ("Dana", nil), (nil, nil), (" ", " ")] {
            XCTAssertEqual(
                duplicateTitle(pair(first, second), locale: MessageLocale.en), "Two contacts may be one person"
            )
        }
    }

    func testAChoiceSaysTheNumberOnceAndWhenTheyWereLastActive() throws {
        func contact(_ at: String) throws -> Contact {
            let json = """
            {"id":"1","phone_e164":"+14155550104","created_at":"2026-07-01T00:00:00Z",\
            "updated_at":"2026-07-01T00:00:00Z","last_activity_at":\(at)}
            """
            return try JSONDecoder().decode(Contact.self, from: Data(json.utf8))
        }
        func choice(_ name: String?, _ contact: Contact?) -> ChoiceOption<String> {
            mergeChoice(id: "1", name: name, phone: "+14155550104", contact: contact, locale: MessageLocale.en)
        }
        let quiet = try contact("null")
        XCTAssertEqual(choice("Dana Reyes", quiet).title, "Dana Reyes")
        XCTAssertEqual(choice("Dana Reyes", quiet).detail, "(415) 555-0104\nNo texting activity yet")
        XCTAssertEqual(choice(" ", quiet).title, "(415) 555-0104")
        XCTAssertEqual(choice(" ", quiet).detail, "No texting activity yet")
        let active = try choice("Dana Reyes", contact(#""2026-07-01T12:00:00Z""#)).detail ?? ""
        XCTAssertTrue(active.hasPrefix("(415) 555-0104\nLast active "), "got \(active)")
        // Until it is read, nothing is claimed about it.
        XCTAssertEqual(choice("Dana Reyes", nil).detail, "(415) 555-0104\n\u{00A0}")
    }

    func testNamesThePersonAndTheNumberTogether() {
        XCTAssertEqual(
            "Mike ((415) 555-0501)",
            describeContact("Mike", "+14155550501")
        )
    }

    func testFallsBackToTheNumberWhenARecordHasNoName() {
        // A phantom contact from a typo usually has nothing else to show, and
        // an empty parenthesis would read as a bug.
        XCTAssertEqual("(415) 555-0501", describeContact(nil, "+14155550501"))
        XCTAssertEqual("(415) 555-0501", describeContact("   ", "+14155550501"))
    }

    func testShowsANumberItCannotFormatRatherThanHidingIt() {
        // An unparseable number is still the only thing distinguishing the two
        // records. Dropping it would leave the pair unidentifiable.
        XCTAssertEqual("+442071838750", describeContact(nil, "+442071838750"))
    }
}
