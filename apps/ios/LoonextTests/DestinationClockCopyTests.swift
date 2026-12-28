import XCTest
@testable import Loonext

/// #225 — the composer's "what time is it there" line.
///
/// Ported 1:1 from the Android twin's DestinationClockCopyTest. Two things are
/// pinned, and both are about restraint: it appears ONLY when it is quiet
/// there, and it never claims more certainty than the rung it came from. The
/// failure mode is one app telling somebody a different hour than another,
/// which is worse than no hint at all.
final class DestinationClockCopyTests: XCTestCase {
    private func clock(
        hour: Int = 21,
        quiet: Bool = true,
        source: String = "area_code"
    ) -> DestinationClock {
        DestinationClock(
            timezone: "America/Toronto",
            source: source,
            local_hour: hour,
            quiet: quiet
        )
    }

    func testSaysNothingDuringTheDay() {
        // The whole design: silent when the answer would not change anything.
        XCTAssertNil(theirTimeLine(clock(hour: 14, quiet: false)))
    }

    func testSaysNothingWhenTheClockCouldNotBeResolved() {
        XCTAssertNil(theirTimeLine(nil))
    }

    func testGivesTheHourInPlainTwelveHourTermsWhenItIsQuiet() {
        let line = theirTimeLine(clock(hour: 21))
        XCTAssertNotNil(line)
        XCTAssertTrue(line!.contains("9\u{00A0}PM"), line!)
        XCTAssertTrue(line!.contains("where they are"), line!)
    }

    func testUsesACanadianFrenchHourForTheDestinationClock() throws {
        let line = try XCTUnwrap(theirTimeLine(clock(), locale: "fr-CA"))
        XCTAssertEqual(line, "Il est environ 21 h là-bas, d'après l'indicatif régional.")
        let midnight = try XCTUnwrap(theirTimeLine(clock(hour: 0, source: "contact"), locale: "fr-CA"))
        XCTAssertEqual(midnight, "Il est environ 0 h là-bas.")
    }

    func testHandlesMidnightAndNoonWithoutSayingZero() {
        XCTAssertTrue(theirTimeLine(clock(hour: 0))!.contains("12\u{00A0}AM"))
        // Noon is never quiet under the default window, but Texas Sundays make
        // it reachable — and "0pm" would be the giveaway nobody checked.
        XCTAssertTrue(theirTimeLine(clock(hour: 12))!.contains("12\u{00A0}PM"))
    }

    func testSaysWhenTheHourIsOurOwn() {
        XCTAssertEqual(theirTimeLine(clock(source: "contact")), "It's about 9\u{00A0}PM where they are.")
        XCTAssertEqual(theirTimeLine(clock()), "It's about 9\u{00A0}PM where they are.")
        // Our own clock must not read as the customer's.
        XCTAssertEqual(
            theirTimeLine(clock(source: "company")),
            "It's about 9\u{00A0}PM at your business. We don't know their time zone."
        )
    }

    func testAbsentServerFieldsDecodeToTheQuietDefault() throws {
        // An older server sending only the timezone: everything else must read
        // as "not quiet, weakest rung" rather than inventing an alarm.
        let json = #"{"timezone":"America/Toronto"}"#
        let decoded = try JSONDecoder().decode(DestinationClock.self, from: Data(json.utf8))
        XCTAssertFalse(decoded.isQuiet)
        XCTAssertEqual(decoded.rung, "company")
        XCTAssertEqual(decoded.hour, 0)
        // And with quiet false, the line is withheld entirely.
        XCTAssertNil(theirTimeLine(decoded))
    }
}
