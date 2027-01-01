import XCTest

@testable import Loonext

/// #720: the labels, in both languages, pinned to a zone and a "now".
final class TimestampFormatTests: XCTestCase {
    private let toronto = TimeZone(identifier: "America/Toronto")!
    // Tue 3:00 PM EST.
    private let now = Date(timeIntervalSince1970: 1_794_340_800)

    private func short(_ at: String, _ locale: String = "en") -> String {
        TimestampFormat.label(at, style: .short, locale: locale, now: now, timeZone: toronto)
    }

    private func long(_ at: String, _ locale: String = "en") -> String {
        TimestampFormat.label(at, style: .long, locale: locale, now: now, timeZone: toronto)
    }

    func testNowIs20261110T200000Z() throws {
        let expected = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-11-10T20:00:00Z"))
        XCTAssertEqual(now, expected)
    }

    func testATimeZoneHasTheNamePeopleSay() {
        XCTAssertEqual(TimestampFormat.timezoneName("America/Toronto", locale: "en"), "Eastern Time")
        XCTAssertNotEqual(TimestampFormat.timezoneName("America/Toronto", locale: "fr-CA"), "Eastern Time")
        XCTAssertEqual(TimestampFormat.timezoneName("Not/AZone", locale: "en"), "Not/AZone")
    }

    func testATimeZoneInAListIsNamedWithItsCity() {
        XCTAssertEqual(
            TimestampFormat.timezoneLabel("America/Los_Angeles", locale: "en"), "Pacific Time (Los Angeles)"
        )
        XCTAssertEqual(
            TimestampFormat.timezoneLabel("America/Winnipeg", locale: "en"), "Central Time (Winnipeg)"
        )
        let french = TimestampFormat.timezoneLabel("America/Toronto", locale: "fr-CA")
        XCTAssertTrue(french.hasPrefix("Heure"), french)
        XCTAssertTrue(french.hasSuffix("(Toronto)"), french)
    }

    func testCalendarNamesAndBillingDatesFollowTheReaderAndTheSuppliedZone() throws {
        let day = try XCTUnwrap(parseWireTimestamp("2026-11-12T17:00:00Z"))
        XCTAssertEqual(TimestampFormat.monthAndDay(day, locale: "fr-CA", timeZone: toronto), "12 novembre")
        XCTAssertEqual(TimestampFormat.monthAndDay(day, locale: "en", timeZone: toronto), "November 12")

        let instant = "2026-12-01T00:15:00Z"
        XCTAssertEqual(TimestampFormat.longDate(instant, locale: "fr-CA", timeZone: .gmt), "1 décembre 2026")
        XCTAssertEqual(TimestampFormat.longDate(instant, locale: "fr-CA", timeZone: toronto), "30 novembre 2026")
        XCTAssertEqual(TimestampFormat.longDate(instant, locale: "en", timeZone: .gmt), "December 1, 2026")
    }

    func testARangeOfDaysNamesTheMonthOnce() {
        func range(_ first: String, _ last: String, _ locale: String) -> String {
            TimestampFormat.dayRange(PlannerClock.day(first), PlannerClock.day(last), locale: locale, timeZone: .gmt)
        }
        XCTAssertEqual(range("2026-12-21", "2026-12-27", "en"), "Dec 21 – 27")
        XCTAssertEqual(range("2026-12-28", "2027-01-03", "en"), "Dec 28 – Jan 3")
        XCTAssertEqual(range("2026-12-21", "2026-12-27", "fr-CA"), "21 – 27 déc.")
    }

    func testARangeOfTimesIsAsShortAsItCanBe() {
        func range(_ start: String, _ end: String, _ locale: String) -> String {
            TimestampFormat.clockRange(wallClockDate(start), wallClockDate(end), locale: locale, timeZone: .gmt)
        }
        XCTAssertEqual(range("09:00", "11:00", "en"), "9 – 11 AM")
        XCTAssertEqual(range("09:00", "17:00", "en"), "9 AM – 5 PM")
        XCTAssertEqual(range("13:30", "15:00", "en"), "1:30 – 3:00 PM")
        XCTAssertEqual(range("22:00", "02:00", "en"), "10 PM – 2 AM")
        XCTAssertEqual(range("09:00", "11:00", "fr-CA"), "9\u{A0}h – 11\u{A0}h")
        XCTAssertEqual(range("13:30", "15:00", "fr-CA"), "13\u{A0}h\u{A0}30 – 15\u{A0}h\u{A0}00")
    }

    func testShortLabelsFollowTheBuckets() {
        XCTAssertEqual(short("2026-11-10T19:59:40Z"), "now")
        XCTAssertEqual(short("2026-11-10T19:48:00Z"), "12m")
        XCTAssertEqual(short("2026-11-10T18:42:00Z"), "1:42 PM")
        XCTAssertEqual(short("2026-11-09T20:42:00Z"), "Yesterday")
        XCTAssertEqual(short("2026-11-11T20:42:00Z"), "Tomorrow")
        XCTAssertEqual(short("2026-11-07T20:42:00Z"), "Sat")
        XCTAssertEqual(short("2026-09-09T19:42:00Z"), "Sep 9")
        XCTAssertEqual(short("2025-09-09T19:42:00Z"), "Sep 9, 2025")
    }

    func testMinutesAreShortTheWayFrenchWritesThem() {
        let at = Date(timeIntervalSince1970: 1_700_000_000)
        XCTAssertEqual(
            TimestampFormat.label(at, locale: "fr-CA", now: at.addingTimeInterval(12 * 60), timeZone: .gmt),
            "12\u{00a0}min"
        )
    }

    func testLongLabelsAddTheTime() {
        XCTAssertEqual(long("2026-11-09T20:42:00Z"), "Yesterday 3:42 PM")
        XCTAssertEqual(long("2026-11-11T20:42:00Z"), "Tomorrow 3:42 PM")
        XCTAssertEqual(long("2026-11-07T20:42:00Z"), "Sat 3:42 PM")
        XCTAssertEqual(long("2026-09-09T19:42:00Z"), "Sep 9, 3:42 PM")
        XCTAssertEqual(long("2025-09-09T19:42:00Z"), "Sep 9, 2025, 3:42 PM")
    }

    func testAPlannedTimeIsTheWeekdayAndAShortClockWithNoYear() {
        func planned(_ iso: String, _ locale: String = "en") -> String {
            TimestampFormat.label(iso, style: .schedule, locale: locale, now: now, timeZone: toronto)
        }
        XCTAssertEqual(planned("2026-11-10T22:00:00Z"), "5 PM")
        XCTAssertEqual(planned("2026-11-10T22:46:00Z"), "5:46 PM")
        XCTAssertEqual(planned("2026-11-11T13:00:00Z"), "Wed 8 AM")
        XCTAssertEqual(planned("2026-11-20T13:00:00Z"), "Nov 20, 8 AM")
        XCTAssertEqual(planned("2027-01-04T13:00:00Z"), "Jan 4, 8 AM")
        XCTAssertEqual(planned("2026-11-11T13:00:00Z", "fr-CA"), "mer. 8\u{A0}h")
    }

    func testFrenchWords() {
        XCTAssertEqual(short("2026-11-10T19:59:40Z", "fr-CA"), "maintenant")
        XCTAssertEqual(short("2026-11-09T20:42:00Z", "fr-CA"), "Hier")
        XCTAssertEqual(short("2026-11-11T20:42:00Z", "fr-CA"), "Demain")
    }

    func testExactNamesTheWeekdayDateTimeAndZone() {
        XCTAssertEqual(
            TimestampFormat.exact("2026-11-10T20:42:00Z", locale: "en", timeZone: toronto),
            "Tue, Nov 10, 2026, 3:42 PM EST"
        )
        XCTAssertEqual(
            TimestampFormat.exact("2026-09-09T19:42:00Z", locale: "en", timeZone: toronto),
            "Wed, Sep 9, 2026, 3:42 PM EDT"
        )
    }

    func testSpokenIsTheLabelThenTheExactTime() {
        XCTAssertEqual(
            TimestampFormat.spoken(
                "2026-11-09T20:42:00Z", locale: "en", now: now, timeZone: toronto),
            "Yesterday 3:42 PM, Mon, Nov 9, 2026, 3:42 PM EST"
        )
    }

    func testATimeMinutesAgoIsSpokenAsTheExactTimeAlone() {
        XCTAssertEqual(
            TimestampFormat.spoken(
                ISO8601DateFormatter().string(from: now.addingTimeInterval(-12 * 60)),
                locale: "en", now: now, timeZone: toronto),
            "Tue, Nov 10, 2026, 2:48 PM EST"
        )
    }

    func testABadTimestampIsBlank() {
        XCTAssertEqual(short("not a date"), "")
        XCTAssertEqual(TimestampFormat.exact(nil, locale: "en", timeZone: toronto), "")
    }
}
