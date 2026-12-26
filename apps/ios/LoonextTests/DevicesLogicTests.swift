import XCTest
@testable import Loonext

/// #236 — the pieces of the signed-in-devices screen that are logic
/// rather than layout. Ported 1:1 from the Android twin's DevicesLogicTest so
/// the two clients promise the same words and the same order; this file is
/// where a silent hand-port divergence would be caught, since neither app can
/// see the other's copy.
final class DevicesLogicTests: XCTestCase {
    private func session(
        _ id: String,
        client: String = SessionClient.ios,
        current: Bool = false,
        lastActive: String = "2026-07-28T10:00:00Z",
        place: String? = nil,
        agent: String? = nil
    ) -> DeviceSession {
        DeviceSession(
            id: id,
            client: client,
            user_agent: agent,
            location: place,
            signed_in_at: "2026-07-01T10:00:00Z",
            last_active_at: lastActive,
            current: current
        )
    }

    func testNamesEachAppAndSaysSoPlainlyWhenItDoesNotKnow() {
        XCTAssertEqual(deviceClientLabel(SessionClient.web), "Web browser")
        XCTAssertEqual(deviceClientLabel(SessionClient.android), "Android app")
        XCTAssertEqual(deviceClientLabel(SessionClient.ios), "iPhone or iPad")
        // A client that predates the X-Client header. "Unrecognised device" is
        // the row somebody SHOULD look twice at, so it must not read as a bug.
        XCTAssertEqual(deviceClientLabel(SessionClient.unknown), "Unrecognised device")
        XCTAssertEqual(deviceClientLabel("something-new"), "Unrecognised device")
    }

    private func teammate(
        _ id: String, _ name: String, role: String = MemberRole.member, removedAt: String? = nil
    ) throws -> Member {
        let removed = removedAt.map { "\"\($0)\"" } ?? "null"
        let json = """
        {"id":"m-\(id)","user_id":"u-\(id)","role":"\(role)","display_name":"\(name)",
        "deactivated_at":\(removed),"created_at":"2026-01-01T00:00:00Z"}
        """
        return try JSONDecoder().decode(Member.self, from: Data(json.utf8))
    }

    private func signedIn(_ memberId: String, _ lastActive: String) throws -> WorkspaceSession {
        let json = """
        {"id":"\(memberId)-\(lastActive)","member_id":"\(memberId)",
        "signed_in_at":"2026-07-01T10:00:00Z","last_active_at":"\(lastActive)"}
        """
        return try JSONDecoder().decode(WorkspaceSession.self, from: Data(json.utf8))
    }

    func testOffersTheSignOutsTheServerWillTake() throws {
        let members = [
            try teammate("owner", "Sam", role: MemberRole.owner),
            try teammate("admin", "Avery", role: MemberRole.admin),
            try teammate("tech", "Riley"),
            try teammate("gone", "Alex", removedAt: "2026-06-01T00:00:00Z"),
        ]
        XCTAssertEqual(teammatesToSignOut(members, viewerId: "u-owner").map(\.id), ["m-admin", "m-tech"])
        XCTAssertEqual(teammatesToSignOut(members, viewerId: "u-admin").map(\.id), ["m-tech"])
    }

    func testGivesEachTeammateOneRowLatestFirst() throws {
        let rows = devicesByTeammate(
            [
                try signedIn("m-tech", "2026-07-20T12:00:00Z"),
                try signedIn("m-tech", "2026-07-21T12:00:00Z"),
                try signedIn("m-admin", "2026-07-26T12:00:00Z"),
                try signedIn("m-somebody-else", "2026-07-28T12:00:00Z"),
            ],
            teammates: [
                try teammate("tech", "Riley"), try teammate("admin", ""), try teammate("away", "Jo"),
            ],
            fallbackName: "A teammate"
        )
        XCTAssertEqual(rows, [
            TeammateDevices(
                memberId: "m-admin", name: "A teammate", count: 1, lastActiveAt: "2026-07-26T12:00:00Z"
            ),
            TeammateDevices(
                memberId: "m-tech", name: "Riley", count: 2, lastActiveAt: "2026-07-21T12:00:00Z"
            ),
        ])
    }

    func testPutsSignInsOfTheSameNameAndPlaceOnOneLineWithTheLatestTime() {
        let chrome = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"
        let web = SessionClient.web
        let devices = foldDevices([
            session("old", client: web, lastActive: "2026-07-20T10:00:00Z", place: "Toronto", agent: chrome),
            session("new", client: web, lastActive: "2026-07-28T10:00:00Z", place: "Toronto", agent: chrome + " x"),
            session("elsewhere", client: web, lastActive: "2026-07-19T10:00:00Z", place: "Hamilton", agent: chrome),
            session("no place", client: web, lastActive: "2026-07-18T10:00:00Z", agent: chrome),
            session("the app", lastActive: "2026-07-17T10:00:00Z", place: "Toronto"),
        ])
        XCTAssertEqual(devices.map(\.sessionIds), [["new", "old"], ["elsewhere"], ["no place"], ["the app"]])
        XCTAssertEqual(devices.first?.name, "Chrome on Windows")
        XCTAssertEqual(devices.first?.lastActiveAt, "2026-07-28T10:00:00Z")
    }

    func testKeepsThePhoneInYourHandFirstAndAloneWhateverItsActivitySays() {
        let devices = foldDevices([
            session("twin", lastActive: "2026-07-28T18:00:00Z"),
            session("this-phone", current: true, lastActive: "2026-07-20T09:00:00Z"),
            session("second-twin", lastActive: "2026-07-25T09:00:00Z"),
        ])
        XCTAssertEqual(devices.map(\.sessionIds), [["this-phone"], ["twin", "second-twin"]])
        XCTAssertEqual(devices.first?.isCurrent, true)
    }

    func testLeavesAnEmptyListEmptyRatherThanInventingARow() {
        XCTAssertTrue(foldDevices([]).isEmpty)
    }

    func testEveryClientKindHasASymbol() {
        // A missing SF Symbol renders as a blank box, which in a security list
        // reads as a broken row rather than an unknown device.
        for kind in [
            SessionClient.web, SessionClient.android, SessionClient.ios,
            SessionClient.unknown, "future-client",
        ] {
            XCTAssertFalse(deviceClientSymbol(kind).isEmpty)
        }
    }

    func testAbsentServerFieldsDecodeToTheSafeAnswer() throws {
        // An older server, or a row written before X-Client existed: `client`
        // and `current` absent must mean "unknown device, not this one" rather
        // than failing the whole list to decode.
        let json = """
        {"id":"s1","signed_in_at":"2026-07-01T10:00:00Z","last_active_at":"2026-07-02T10:00:00Z"}
        """
        let decoded = try JSONDecoder().decode(DeviceSession.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.clientKind, SessionClient.unknown)
        XCTAssertFalse(decoded.isCurrent)
    }
}
