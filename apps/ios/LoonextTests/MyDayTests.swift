import CryptoKit
import Foundation
import XCTest
@testable import Loonext

/// D352: somebody's own day opens with no signal, also what they never looked at before.
@MainActor
final class MyDayTests: XCTestCase {
    private actor Server: HTTPClient {
        private(set) var asked: [String] = []
        private var status: Int? = 200
        private var gone: String?
        private var broken: String?

        func setStatus(_ status: Int?) { self.status = status }
        func setGone(_ path: String?) { gone = path }
        func setBroken(_ path: String?) { broken = path }
        func forgetAsked() { asked = [] }

        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            guard var status else { throw URLError(.notConnectedToInternet) }
            let url = try XCTUnwrap(request.url)
            if url.path == gone { status = 404 }
            if url.path == broken { status = 503 }
            let day = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "day" }?.value
            asked.append(url.path + (day.map { "?\($0)" } ?? ""))
            let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil))
            let refusal = #"{"error":{"code":"forbidden","message":"Forbidden"}}"#
            return (Data((status == 200 ? body(of: url) : refusal).utf8), response)
        }

        private func body(of url: URL) -> String {
            let last = url.lastPathComponent
            if last == "planner" {
                let visits = [
                    visit(1, "2027-01-06", "\"me\""), visit(2, "2027-01-07", "\"me\""), visit(3, "2027-01-08", "\"me\""),
                    visit(4, "2027-01-06", "\"sam\""), visit(5, "2027-01-06", "null"),
                ]
                return """
                {"today":"2027-01-06","days":["2027-01-04"],"people":[],"tasks":[],"more_tasks":false,
                "bookings":[\(visits.joined(separator: ","))]}
                """
            }
            if last == "activity" {
                return #"{"data":[{"kind":"comment","id":"n1","body":"The gate code is 4410","created_at":"2027-01-05T10:00:00Z"}],"next_cursor":null}"#
            }
            if url.path.contains("/tasks/") {
                return """
                {"id":"\(last)","company_id":"c1","title":"Job \(last)","contact":{"id":"\(MyDayTests.id(9))"},"done":false,"status":"open",
                "created_by_user_id":"me","created_at":"2027-01-01T00:00:00Z","updated_at":"2027-01-01T00:00:00Z"}
                """
            }
            return """
            {"id":"\(last)","company_id":"c1","phone_e164":"+14165550142","created_at":"2027-01-01T00:00:00Z",
            "updated_at":"2027-01-01T00:00:00Z"}
            """
        }

        private func visit(_ number: Int, _ date: String, _ who: String) -> String {
            """
            {"id":"b\(number)","task_id":"\(MyDayTests.id(number))","assignee_id":\(who),"date":"\(date)","start":"09:00","end":"10:00"}
            """
        }
    }

    nonisolated static func id(_ number: Int) -> String { "aaaa0000-0000-4000-8000-00000000000\(number)" }

    private let server = Server()
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)

    private func client() -> ApiClient {
        let sessions = SessionStore(storage: InMemorySessionStorage())
        sessions.save(Session(
            accessToken: "offline-fixture", refreshToken: "offline-refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600, userId: "me", email: "viewer@example.com"
        ))
        let cache = StoreCache(directory: folder, diskKey: SymmetricKey(size: .bits256))
        return ApiClient(sessionStore: sessions, auth: SupabaseAuth(), transport: server, offlineReads: cache)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testTodayAndTomorrowOpenWithNoSignalWithTheTaskAndTheCustomer() async throws {
        let api = client()
        await MyDay(api: api).keep(companyId: "c1", userId: "me", today: "2027-01-06")
        // Nobody else's visits, and nothing later.
        let asked = await server.asked
        XCTAssertEqual(asked, [
            "/v1/planner?2027-01-04", "/v1/tasks/\(Self.id(1))/activity", "/v1/tasks/\(Self.id(1))",
            "/v1/tasks/\(Self.id(2))/activity", "/v1/tasks/\(Self.id(2))", "/v1/contacts/\(Self.id(9))",
        ])

        await server.setStatus(nil)
        let week: PlannerWeek = try await api.get(
            "/v1/planner", query: PlannerWeek.query(day: "2027-01-04"), companyId: "c1"
        )
        XCTAssertEqual(week.bookings.count, 5)
        let isOwnKept = await api.isKept("/v1/tasks/\(Self.id(1))", companyId: "c1")
        XCTAssertTrue(isOwnKept)
        let isLaterKept = await api.isKept("/v1/tasks/\(Self.id(3))", companyId: "c1")
        XCTAssertFalse(isLaterKept)
        let task: TaskDetail = try await api.get("/v1/tasks/\(Self.id(1))", companyId: "c1")
        XCTAssertEqual(task.title, "Job \(Self.id(1))")
        let notes: Page<TaskFeedItem> = try await api.get("/v1/tasks/\(Self.id(1))/activity", companyId: "c1")
        XCTAssertEqual(notes.data.first?.body, "The gate code is 4410")
        let customer: Contact = try await api.get("/v1/contacts/\(Self.id(9))", companyId: "c1")
        XCTAssertEqual(customer.phone_e164, "+14165550142")
    }

    func testItIsReadAgainAfterHalfAnHourOrOnAnotherDay() async {
        var now = Date()
        let day = MyDay(api: client(), now: { now })
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let once = await server.asked.count
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let again = await server.asked.count
        XCTAssertEqual(again, once)
        now = now.addingTimeInterval(30 * 60)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let later = await server.asked.count
        XCTAssertEqual(later, 2 * once)
        // The weekend is close, so the next week is kept too.
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-08")
        let weeks = await server.asked.dropFirst(2 * once).prefix(2)
        XCTAssertEqual(Array(weeks), ["/v1/planner?2027-01-04", "/v1/planner?2027-01-11"])
    }

    func testAChangeInThePlannerDropsTheOldWeeksAndReadsOnlyThoseAgain() async throws {
        let api = client()
        let day = MyDay(api: api)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.forgetAsked()
        _ = try await api.raw("PUT", "/v1/planner/bookings", body: Data("{}".utf8), companyId: "c1")
        await server.setStatus(nil)
        let old: PlannerWeek? = try? await api.get("/v1/planner", query: PlannerWeek.query(day: "2027-01-04"), companyId: "c1")
        XCTAssertNil(old)
        let remembered: PlannerWeek? = await api.cachedGet(
            "/v1/planner", query: PlannerWeek.query(day: "2027-01-04"), companyId: "c1"
        )
        XCTAssertNil(remembered)
        await server.setStatus(200)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked
        XCTAssertEqual(asked, ["/v1/planner/bookings", "/v1/planner?2027-01-04"])
    }

    func testWhatThePhoneKeptIsNotTakenForAFreshAnswer() async {
        var now = Date()
        let day = MyDay(api: client(), now: { now })
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.forgetAsked()
        await server.setStatus(nil)
        now = now.addingTimeInterval(30 * 60)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.setStatus(200)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked.count
        XCTAssertEqual(asked, 6)
    }

    func testOneTaskThatIsGoneDoesNotCostTheOthers() async {
        await server.setGone("/v1/tasks/\(Self.id(1))")
        await MyDay(api: client()).keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let last = await server.asked.last
        XCTAssertEqual(last, "/v1/contacts/\(Self.id(9))")
    }

    private func contact(_ api: ApiClient, _ number: Int = 9) async -> Contact? {
        await api.cachedGet("/v1/contacts/\(Self.id(number))", companyId: "c1")
    }

    private func task(_ api: ApiClient) async -> TaskDetail? {
        await api.cachedGet("/v1/tasks/\(Self.id(1))", companyId: "c1")
    }

    func testAPlannerChangeWhoseAnswerWasLostIsLookedAtAgainAndTheWeekStaysMeanwhile() async {
        let api = client()
        let day = MyDay(api: api)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.setStatus(nil)
        _ = try? await api.raw("PUT", "/v1/planner/bookings", body: Data("{}".utf8), companyId: "c1")
        let week: PlannerWeek? = await api.cachedGet("/v1/planner", query: PlannerWeek.query(day: "2027-01-04"), companyId: "c1")
        XCTAssertEqual(week?.bookings.count, 5)
        await server.setStatus(200)
        await server.forgetAsked()
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked
        XCTAssertEqual(asked, ["/v1/planner?2027-01-04"])
    }

    func testADeletedCustomerTakesEverythingAlongForTheirNameIsInTheTaskToo() async {
        let api = client()
        let day = MyDay(api: api)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.setGone("/v1/contacts/\(Self.id(9))")
        let isGone = await api.renewKeptContact(companyId: "c1", contactId: Self.id(9))
        XCTAssertTrue(isGone)
        let kept = await task(api)
        XCTAssertNil(kept)
        await server.forgetAsked()
        // One the phone doesn't keep isn't read for a change somewhere else.
        let again = await api.renewKeptContact(companyId: "c1", contactId: Self.id(9))
        XCTAssertFalse(again)
        await day.keepAgain()
        let asked = await server.asked.count
        XCTAssertEqual(asked, 6)
    }

    func testAfterSeveralCustomersChangedAtOnceOnlyThoseOfTheDayAreReadAgain() async {
        let api = client()
        let day = MyDay(api: api)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await server.forgetAsked()
        let isGone = await api.renewKeptContact(companyId: "c1", contactId: nil)
        XCTAssertTrue(isGone)
        let dropped = await contact(api)
        XCTAssertNil(dropped)
        await day.keepAgain()
        let asked = await server.asked
        XCTAssertEqual(asked, ["/v1/contacts/\(Self.id(9))"])
    }

    func testACustomerDeletedWhileTheAppWasClosedGoesWithTheNextDayThatIsRead() async throws {
        let api = client()
        let _: Contact = try await api.get("/v1/contacts/\(Self.id(8))", companyId: "c1")
        for file in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) {
            let before = Date(timeIntervalSinceNow: -60)
            try FileManager.default.setAttributes([.modificationDate: before], ofItemAtPath: file.path)
        }
        await MyDay(api: api).keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let old = await contact(api, 8)
        XCTAssertNil(old)
        let today = await contact(api)
        XCTAssertNotNil(today)
    }

    func testNothingStaysOnceANumberOrARoleIsGoneAndANewNumberChangesNothing() async {
        let api = client()
        var isLess = await api.keepOnly(for: "c1", sees: ["n1", "n2", "role:member"])
        XCTAssertFalse(isLess)
        await MyDay(api: api).keep(companyId: "c1", userId: "me", today: "2027-01-06")
        isLess = await api.keepOnly(for: "c1", sees: ["n1", "n2", "n3", "role:member"])
        XCTAssertFalse(isLess)
        var kept = await task(api)
        XCTAssertNotNil(kept)
        isLess = await api.keepOnly(for: "c1", sees: ["n1", "n3", "role:member"])
        XCTAssertTrue(isLess)
        kept = await task(api)
        XCTAssertNil(kept)
        isLess = await api.keepOnly(for: "c1", sees: ["n1", "n3", "role:member"])
        XCTAssertFalse(isLess)
    }

    func testOneTaskTheServerCannotReadDoesNotCostTheOthersAndIsAskedForAgainSoon() async {
        var now = Date()
        let day = MyDay(api: client(), now: { now })
        await server.setBroken("/v1/tasks/\(Self.id(1))/activity")
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let last = await server.asked.last
        XCTAssertEqual(last, "/v1/contacts/\(Self.id(9))")
        await server.setBroken(nil)
        await server.forgetAsked()
        now = now.addingTimeInterval(2 * 60)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked.count
        XCTAssertEqual(asked, 6)
    }

    func testAServerInTroubleIsAskedAgainAfterTwoMinutes() async {
        var now = Date()
        let day = MyDay(api: client(), now: { now })
        await server.setStatus(503)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let once = await server.asked.count
        XCTAssertEqual(once, 1)
        await server.setStatus(200)
        now = now.addingTimeInterval(2 * 60)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked.count
        XCTAssertEqual(asked, 7)
    }

    func testWhatNobodyLookedAtForTwoWeeksGoes() async throws {
        let key = SymmetricKey(size: .bits256)
        await StoreCache(directory: folder, diskKey: key).write(Data("{}".utf8), for: "old") { true }
        let file = try XCTUnwrap(try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).first)
        let longAgo = Date(timeIntervalSinceNow: -15 * 24 * 60 * 60)
        try FileManager.default.setAttributes([.modificationDate: longAgo], ofItemAtPath: file.path)
        let cache = StoreCache(directory: folder, diskKey: key)
        let old = await cache.read("old")
        XCTAssertNil(old)
        await cache.write(Data("{}".utf8), for: "new") { true }
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        XCTAssertEqual(files.count, 1)
    }

    func testARoleThatCannotSeeThePlannerIsAskedOnce() async {
        let day = MyDay(api: client())
        await server.setStatus(403)
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        await day.keep(companyId: "c1", userId: "me", today: "2027-01-06")
        let asked = await server.asked.count
        XCTAssertEqual(asked, 1)
    }
}
