import Foundation
import XCTest

@testable import Loonext

/// The calendar card: its three calls, the new link, its words, and the choices that are
/// only visible in the source.
///
/// The session store is in memory because the simulator host has no keychain. Nothing can
/// be called to show that the link is stored nowhere, or that a new link is asked about
/// first, so those tests read the source file.
@MainActor
final class CalendarFeedCardTests: XCTestCase {

    // MARK: - Fixtures

    /// A transport that records what a server would have received, and answers
    /// by path.
    private final class Recorder: HTTPClient, @unchecked Sendable {
        struct Seen {
            let path: String
            let method: String
            let body: String
            let companyId: String?
        }

        private let route: @Sendable (String, String) -> (Int, String)
        /// `data(for:)` is a nonisolated async requirement, so this is reached
        /// off any actor. `withLock` at every site: `lock()`/`unlock()` are
        /// `@available(*, noasync)`.
        private let lock = NSLock()
        private var recorded: [Seen] = []

        init(route: @escaping @Sendable (String, String) -> (Int, String)) {
            self.route = route
        }

        var seen: [Seen] { lock.withLock { recorded } }

        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            let path = request.url?.path ?? ""
            let method = request.httpMethod ?? ""
            let bytes = request.httpBody ?? Data()
            lock.withLock {
                recorded.append(
                    Seen(
                        path: path,
                        method: method,
                        body: String(data: bytes, encoding: .utf8) ?? "",
                        companyId: request.value(forHTTPHeaderField: "X-Company-Id")
                    )
                )
            }
            let (status, payload) = route(path, method)
            let response = HTTPURLResponse(
                url: request.url ?? URL(string: "https://example.invalid")!,
                statusCode: status,
                httpVersion: nil,
                headerFields: nil
            )!
            return (Data(payload.utf8), response)
        }
    }

    private func repository(_ transport: Recorder) -> SettingsRepository {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(
            Session(
                accessToken: "token-1",
                refreshToken: "refresh-1",
                expiresAt: Date().timeIntervalSince1970 + 3600,
                userId: "user-1",
                email: "tech@example.com"
            )
        )
        // A harness that failed to seed a session would make every case below
        // fail as "signed out", which is not what any of them is about.
        XCTAssertNotNil(store.current(), "the harness failed to seed a session")
        return SettingsRepository(
            api: ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: transport),
            sessionStore: store
        )
    }

    /// A repo file, found by walking UP from this source rather than by counting
    /// directories — the test bundle lives in DerivedData. FAILS rather than
    /// skips when the file is not there: a scan that cannot read its subject has
    /// verified nothing.
    ///
    /// Line endings normalised, because every needle below is written with LF
    /// and a checkout on a Windows machine hands back CRLF.
    private func repoFile(_ relative: String) throws -> String {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let candidate = dir.appendingPathComponent(relative)
            if FileManager.default.fileExists(atPath: candidate.path) {
                return try String(contentsOf: candidate, encoding: .utf8)
                    .replacingOccurrences(of: "\r\n", with: "\n")
            }
            dir = dir.deletingLastPathComponent()
        }
        throw missingSource(relative)
    }

    private func collapsingWhitespace(_ source: String) -> String {
        source.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    /// A plain throwing function rather than a `get throws` property: this file
    /// is only ever compiled by CI, so nothing here reaches for a spelling the
    /// rest of the suite does not already use.
    private func cardSource() throws -> String {
        try repoFile("apps/ios/Loonext/Features/Settings/CalendarFeedCard.swift")
    }

    // MARK: - The three calls, on the wire

    func testTheStatusCallReadsTheCallersOwnFeedAndCarriesTheTenancy() async throws {
        let transport = Recorder { _, _ in
            (200, #"{"active":true,"created_at":"2026-08-01T00:00:00Z","last_read_at":"2026-08-16T12:00:00Z"}"#)
        }
        let repo = repository(transport)

        let status = try await repo.calendarFeed("c1")

        XCTAssertTrue(status.active)
        XCTAssertEqual(status.last_read_at, "2026-08-16T12:00:00Z")

        let sent = try XCTUnwrap(transport.seen.first, "nothing was sent")
        XCTAssertEqual(sent.path, "/v1/calendar/feed")
        // GET, not POST. The two share a path and only the verb tells "how is my
        // feed doing" apart from "replace my feed" — and the second is not
        // undoable from the member's side.
        XCTAssertEqual(sent.method, "GET")
        // Without the header the server answers for no workspace at all.
        XCTAssertEqual(sent.companyId, "c1")
        // There is no identifier anywhere in this feature: no route reads,
        // rotates or revokes somebody else's feed.
        XCTAssertFalse(sent.path.contains("user"), "path was \(sent.path)")
    }

    func testAFeedThatIsOffDecodesFromTheOneFieldTheServerSends() async throws {
        // The inactive payload is `{"active":false}` and nothing else. A model
        // that made the timestamps non-optional would throw here, and the card
        // would show a load failure to everybody who has never set this up —
        // which is everybody, on the first day.
        let transport = Recorder { _, _ in (200, #"{"active":false}"#) }
        let repo = repository(transport)

        let status = try await repo.calendarFeed("c1")

        XCTAssertFalse(status.active)
        XCTAssertNil(status.created_at)
        XCTAssertNil(status.last_read_at)
    }

    func testAFeedNothingHasPolledYetDecodesAsNeverRead() async throws {
        // Live, and `last_read_at` is an explicit null. This is the state the
        // whole "did I finish setting this up?" line exists for, and it is the
        // one a client that read null as an error would blank out.
        let transport = Recorder { _, _ in
            (200, #"{"active":true,"created_at":"2026-08-16T09:00:00Z","last_read_at":null}"#)
        }
        let repo = repository(transport)

        let status = try await repo.calendarFeed("c1")

        XCTAssertTrue(status.active)
        XCTAssertNil(status.last_read_at)
    }

    func testMintingSendsNothingFeatureSpecificAndReturnsTheOnlyCopyOfTheUrl() async throws {
        let transport = Recorder { _, _ in
            (201, #"{"url":"https://app.loonext.com/calendar/tok-abc/schedule.ics"}"#)
        }
        let repo = repository(transport)

        let minted = try await repo.createCalendarFeed("c1")

        XCTAssertEqual(minted.url, "https://app.loonext.com/calendar/tok-abc/schedule.ics")

        let sent = try XCTUnwrap(transport.seen.first, "nothing was sent")
        XCTAssertEqual(sent.path, "/v1/calendar/feed")
        XCTAssertEqual(sent.method, "POST")
        XCTAssertEqual(sent.companyId, "c1")
        /*
         * `{}`, not empty — this client cannot send a bodyless POST.
         *
         * `ApiClient.encode` returns `Data("{}")` when `body` is nil, so every
         * bodyless POST here goes out as an empty JSON object with a JSON
         * content type. The other two in the app do the same
         * (`/v1/company/widget-key/rotate`, `/v1/webhooks/{id}/secret`), and
         * the route parses no body either way.
         *
         * The first version of this asserted `isEmpty` and would have turned
         * `Gate / iOS` red — the one job that cannot be run on the machine
         * that wrote it. What it was reaching for is real and is asserted
         * instead: nothing FEATURE-SPECIFIC is sent, because a body invented
         * here would be a schema this endpoint does not have.
         */
        XCTAssertEqual(sent.body, "{}", "body was \(sent.body)")
    }

    func testRevokingDeletesAndReadsWhatTheServerActuallyDid() async throws {
        let transport = Recorder { _, _ in (200, #"{"revoked":true}"#) }
        let repo = repository(transport)

        let result = try await repo.revokeCalendarFeed("c1")

        XCTAssertTrue(result.revoked)

        let sent = try XCTUnwrap(transport.seen.first, "nothing was sent")
        XCTAssertEqual(sent.path, "/v1/calendar/feed")
        XCTAssertEqual(sent.method, "DELETE")
        XCTAssertEqual(sent.companyId, "c1")
    }

    func testRevokingSomethingAlreadyOffIsAnAnswerRatherThanAFailure() async throws {
        // The route answers 200 either way, on purpose: revoking a feed that was
        // already revoked is the outcome the caller wanted, and a 404 would only
        // tell somebody who pressed twice that they had done something wrong. A
        // client that treated `revoked: false` as an error would put that
        // sentence back.
        let transport = Recorder { _, _ in (200, #"{"revoked":false}"#) }
        let repo = repository(transport)

        let result = try await repo.revokeCalendarFeed("c1")

        XCTAssertFalse(result.revoked)
    }

    // MARK: - The words, held to the file that owns them

    func testEveryWordIsTheOneTheWebCatalogueWroteInBothLanguages() throws {
        let raw = try repoFile("apps/web/src/i18n/sections/calendarFeed.ts")
        guard let start = raw.range(of: "export const calendarFeedEn"),
              let split = raw.range(of: "export const calendarFeedFr")
        else {
            return XCTFail("calendarFeed.ts no longer has both language blocks")
        }
        let english = String(raw[start.upperBound ..< split.lowerBound])
        let french = String(raw[split.upperBound...])

        // The website connects Google and Microsoft calendars too, so it has words this
        // app doesn't. The other way round, a word only this app has would be a mistake.
        let keys = AppStrings.en.keys.filter { $0.hasPrefix("calendarFeed.") }.sorted()
        XCTAssertGreaterThan(keys.count, 20, "expected the calendar card's words")
        for key in keys {
            let name = key.dropFirst("calendarFeed.".count)
            let en = try XCTUnwrap(AppStrings.en[key], "no English for \(key)")
            let fr = try XCTUnwrap(AppStrings.frCA[key], "no French for \(key)")
            XCTAssertTrue(english.contains("\n  \(name):"), "the website has no English \(name)")
            XCTAssertTrue(french.contains("\n  \(name):"), "the website has no French \(name)")
            XCTAssertTrue(english.contains("\"\(en)\""), "the English \(name) differs from the website: \(en)")
            XCTAssertTrue(french.contains("\"\(fr)\""), "the French \(name) differs from the website: \(fr)")
        }
    }

    // MARK: - The new link

    func testTheCalendarButtonOpensTheLinkInAppleCalendar() {
        XCTAssertEqual(
            appleCalendarAddress("https://api.example.test/calendar/shown-once/schedule.ics"),
            "webcal://api.example.test/calendar/shown-once/schedule.ics"
        )
    }

    func testOnlyACalendarCountsAsAWorkingLink() async {
        let link = "https://api.example.test/calendar/shown-once/schedule.ics"
        let route = "GET /calendar/shown-once/schedule.ics"
        let server = AnsweringServer([route: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"])
        let calendar = await checkCalendarLink(link, transport: server)
        XCTAssertEqual(calendar, .working)

        await server.answer(route, with: "<!doctype html>")
        let page = await checkCalendarLink(link, transport: server)
        XCTAssertEqual(page, .broken(status: 200))

        await server.answer(route, status: 404, with: "Not found")
        let missing = await checkCalendarLink(link, transport: server)
        XCTAssertEqual(missing, .broken(status: 404))

        let offline = await checkCalendarLink(link, transport: NoConnection())
        XCTAssertEqual(offline, .unreachable)
    }

    private struct NoConnection: HTTPClient {
        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            throw URLError(.notConnectedToInternet)
        }
    }

    // MARK: - Who never sees this

    func testTheCardIsGatedOnTheCapabilityTheRoutesThemselvesAskFor() {
        // `/v1/calendar/feed` is behind `conversations.read` on all three verbs.
        // Every role in the table, not the two that are convenient.
        XCTAssertTrue(MemberRole.canReadConversations(MemberRole.owner), "owner")
        XCTAssertTrue(MemberRole.canReadConversations(MemberRole.admin), "admin")
        XCTAssertTrue(MemberRole.canReadConversations(MemberRole.member), "member")
        // A read-only observer HAS scheduled work to look at; the feed is a
        // read, and refusing them would be a rank check wearing a capability's
        // clothes.
        XCTAssertTrue(MemberRole.canReadConversations(MemberRole.readOnly), "read_only")

        // The bookkeeper's whole app is Settings, so they do open Account. They are the
        // one role with no scheduled work and no route that would answer them.
        XCTAssertFalse(MemberRole.canReadConversations(MemberRole.bookkeeper), "bookkeeper")
        XCTAssertFalse(MemberRole.canReadConversations(nil), "signed in, no membership")
        // Fail closed: a build that has not heard of a newer preset refuses
        // rather than guesses, which is the answer the server gives too.
        XCTAssertFalse(MemberRole.canReadConversations("estimator"), "a role from a newer server")
    }

    func testTheCardCanRenderNothingExceptBehindThatCheck() throws {
        // The predicate above is only worth something if the view cannot draw
        // around it. `body` is three lines for exactly this reason: it is small
        // enough to pin whole, so deleting the check changes it.
        let source = collapsingWhitespace(try cardSource())
        XCTAssertTrue(
            source.contains(
                "var body: some View { if MemberRole.canReadConversations(scope.role) { card } }"
            ),
            "CalendarFeedCard.body must be nothing but the capability gate"
        )
    }

    func testTheAccountPageShowsTheCard() throws {
        let source = try repoFile("apps/ios/Loonext/Features/Settings/AccountSection.swift")
        XCTAssertTrue(source.contains("CalendarFeedCard(scope: scope)"), "Account must show the calendar card")
    }

    // MARK: - What only the source shows

    func testTheUrlIsHeldNowhereButTheScreenItIsBeingReadFrom() throws {
        let source = try cardSource()

        // Nothing durable. The server keeps a hash, so a client that wrote the
        // plaintext anywhere would be the ONLY place in the product it survives
        // — and it would survive a backup, a sync and a device handover.
        for store in ["@AppStorage", "UserDefaults", "Keychain", "FileManager"] {
            XCTAssertFalse(
                source.contains(store),
                "the minted URL must not reach \(store)"
            )
        }
        XCTAssertTrue(
            source.contains("@State private var url: String?"),
            "the URL must be view state with no initial value"
        )
        // Exactly one place it is ever set from a response.
        XCTAssertEqual(
            source.components(separatedBy: "url = minted.url").count - 1, 1,
            "there must be exactly one assignment of the minted URL"
        )
    }

    func testANewLinkAndTurningItOffBothAskFirst() throws {
        let source = collapsingWhitespace(try cardSource())
        XCTAssertTrue(source.contains(#"ItemRow(title: t("calendarFeed.rotate"), onOpen: { show(.rotate) })"#))
        XCTAssertTrue(source.contains(#"ItemRow(title: t("calendarFeed.revoke"), onOpen: { show(.revoke) })"#))
        for key in ["rotateTitle", "rotateBody", "revokeTitle", "revokeBody"] {
            XCTAssertTrue(source.contains("calendarFeed.\(key)"), "the question does not say \(key)")
        }
        // The question stays open when it fails, and says so itself.
        XCTAssertTrue(source.contains("error: error,"))
    }

    func testTheCardIsTheOneCalendarSection() throws {
        let card = try cardSource()
        XCTAssertTrue(card.contains(#"anchor: "calendar""#), "the card is not the one Calendar anchor")
        for key in ["sectionTitle", "linkTitle", "sectionDescription", "create", "addToApple", "copy", "linkPrivate"] {
            XCTAssertTrue(card.contains("calendarFeed.\(key)"), "the card does not say \(key)")
        }
    }

    func testTheSourceScansAreActuallyReadingTheirSubjects() throws {
        // A scan that reads the wrong file passes forever.
        let card = try cardSource()
        XCTAssertTrue(card.contains("struct CalendarFeedCard: View"), "not reading the card")
        XCTAssertGreaterThan(card.count, 2000, "expected the whole card, saw \(card.count) bytes")

        let account = try repoFile("apps/ios/Loonext/Features/Settings/AccountSection.swift")
        XCTAssertTrue(
            account.contains("struct AccountSectionView: View"), "not reading the account page"
        )

        let web = try repoFile("apps/web/src/i18n/sections/calendarFeed.ts")
        XCTAssertTrue(
            web.contains("export const calendarFeedEn"),
            "not reading the catalogue the words were copied from"
        )
    }
}
