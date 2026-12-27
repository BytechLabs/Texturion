import XCTest

@testable import Loonext

/// What the contact page says about somebody: only what is filled in, once, in one order.
final class ContactDetailRowsTests: XCTestCase {
    private let toronto = TimeZone(identifier: "America/Toronto")!
    /// Noon in Toronto, 9 in the morning in Vancouver.
    private let now = ISO8601DateFormatter().date(from: "2026-12-23T17:00:00Z")!

    private func contact(_ more: String = "") throws -> Contact {
        let json = """
        {"id":"k1","phone_e164":"+14165550134","created_at":"2026-07-01T00:00:00Z",
         "updated_at":"2026-07-01T00:00:00Z"\(more)}
        """
        return try JSONDecoder().decode(Contact.self, from: Data(json.utf8))
    }

    private func rows(
        _ contact: Contact, fields: [ContactFieldDef] = [], locale: String = MessageLocale.en
    ) -> [ContactDetailRow] {
        contactDetailRows(contact, fields: fields, locale: locale)
    }

    private let questions = [
        ContactFieldDef(key: "gate", label: "Gate code"),
        ContactFieldDef(key: "dog", label: "Dog", kind: "checkbox"),
        ContactFieldDef(key: "since", label: "Warranty", kind: "date"),
    ]

    func testNothingFilledInHasNoRows() throws {
        XCTAssertEqual(rows(try contact(), fields: questions), [])
        XCTAssertEqual(rows(try contact(#","business_name":" ","email":"","timezone_resolved":"America/Toronto""#)), [])
    }

    func testWhatIsFilledInIsInOneOrder() throws {
        let somebody = try contact("""
        ,"business_name":"Whitcomb Realty","address":"88 Queen St","email":"dana@example.com","notes":"Ring twice",
        "phones":[{"id":"p1","phone_e164":"+14165550177","label":"Office","created_at":"2026-07-01T00:00:00Z"}],
        "addresses":[{"id":"a1","label":"Rental","address":"41 Bay St","is_primary":false,
                      "created_at":"2026-07-01T00:00:00Z"}],
        "custom_fields":{"dog":"yes","since":"2027-05-01","old":"gone"},
        "tags":[{"id":"t1","name":"Landlord"}],"timezone_resolved":"America/Vancouver","locale":"fr-CA"
        """)
        let read = rows(somebody, fields: questions)
        XCTAssertEqual(read.map(\.label), [
            "Business", "Office", "Address", "Rental", "Email", "Notes", "Dog", "Warranty", "Tags",
        ])
        XCTAssertEqual(
            read.map(\.value),
            [
                "Whitcomb Realty", "(416) 555-0177", "88 Queen St", "41 Bay St", "dana@example.com", "Ring twice",
                "Yes", "May 1, 2027", "",
            ]
        )
        XCTAssertEqual(read[1].kind, .phone("+14165550177", isOptedOut: false))
        XCTAssertEqual(read[3].kind, .address)
        XCTAssertEqual(read[4].kind, .email)
    }

    func testTheirClockIsSaidOnlyWhenItDiffers() throws {
        func clock(_ zone: String?, _ locale: String = MessageLocale.en) throws -> String? {
            let somebody = try contact(zone.map { #","timezone_resolved":"\#($0)""# } ?? "")
            return theirClock(somebody, locale: locale, now: now, timeZone: toronto)
        }
        XCTAssertEqual(try clock("America/Los_Angeles"), "9:00 AM there")
        XCTAssertEqual(try clock("America/Halifax", MessageLocale.frCA), "13\u{A0}h\u{A0}00 là-bas")
        XCTAssertNil(try clock("America/Toronto"))
        XCTAssertNil(try clock("America/New_York"))
        XCTAssertNil(try clock("Nowhere/AtAll"))
        XCTAssertNil(try clock(nil))
    }

    func testTheAnswersReadInFrench() throws {
        let somebody = try contact(#","custom_fields":{"dog":"no","since":"2027-05-01"}"#)
        XCTAssertEqual(
            rows(somebody, fields: questions, locale: MessageLocale.frCA).map(\.value), ["Non", "1 mai 2027"]
        )
    }

    func testTheMainAddressIsNotAlsoOneOfTheOthers() throws {
        func place(_ id: String, _ address: String, isPrimary: Bool = false) -> String {
            #"{"id":"\#(id)","address":"\#(address)","is_primary":\#(isPrimary),"created_at":"2026-07-01T00:00:00Z"}"#
        }
        let places = [place("a1", " 88 queen st ", isPrimary: true), place("a2", "41 Bay St"), place("a3", " ")]
        let somebody = try contact(#","address":"88 Queen St","addresses":[\#(places.joined(separator: ","))]"#)
        XCTAssertEqual(otherAddresses(somebody).map(\.id), ["a2"])
        XCTAssertEqual(rows(somebody).map(\.label), ["Address", "Address"])
    }

    func testAnAddressAndAnEmailOpenWhereTheyBelong() {
        XCTAssertEqual(mapURL("88 Queen St & 2nd")?.host, "maps.apple.com")
        XCTAssertEqual(
            mapURL("88 Queen St")?.absoluteString, "https://maps.apple.com/?q=88%20Queen%20St"
        )
        XCTAssertEqual(mailURL(" dana@example.com ")?.absoluteString, "mailto:dana@example.com")
    }

    func testAListShowsFiveBeforeTheRest() {
        XCTAssertEqual(cappedContactRows(Array(1...7), showAll: false), [1, 2, 3, 4, 5])
        XCTAssertEqual(cappedContactRows(Array(1...7), showAll: true).count, 7)
    }

    func testTheLanguageChoicesNameTheOneTheyFollowOnce() {
        func titles(stored: String?) -> [String] {
            contactLanguageOptions(stored: stored, companyLocale: MessageLocale.en, locale: MessageLocale.en)
                .map(\.title)
        }
        let follow = inheritedLocaleLabel(companyLocale: MessageLocale.en, locale: MessageLocale.en)
        XCTAssertEqual(titles(stored: nil), [follow, MessageLocale.label(MessageLocale.frCA)])
        XCTAssertEqual(titles(stored: MessageLocale.en).count, 3)
    }
}
