import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class AuditLogSectionTests: XCTestCase {
    private var toronto: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Toronto")!
        return calendar
    }

    private func day(_ iso: String) throws -> Date {
        try XCTUnwrap(ISO8601DateFormatter().date(from: iso))
    }

    func testAMonthRunsToTheStartOfTheNextOne() throws {
        var filters = AuditFilters()
        filters.kind = .team
        filters.period = .month(try day("2026-11-01T04:00:00Z"))
        let query = filters.query(lang: "fr-CA", calendar: toronto)
        XCTAssertEqual(query["since"], "2026-11-01T04:00:00Z")
        XCTAssertEqual(query["until"], "2026-12-01T05:00:00Z")
        XCTAssertEqual(query["kind"], "team")
        XCTAssertEqual(query["lang"], "fr-CA")
    }

    func testSaysHowManyFiltersAreOn() {
        var filters = AuditFilters()
        XCTAssertEqual(filters.count, 0)
        filters.actor = "u1"
        filters.period = .lastWeek
        XCTAssertEqual(filters.count, 2)
    }

    func testTheLastWeekStartsSixDaysAgo() throws {
        var filters = AuditFilters()
        filters.period = .lastWeek
        let query = filters.query(lang: "en", now: try day("2026-12-24T17:00:00Z"), calendar: toronto)
        XCTAssertEqual(query["since"], "2026-12-18T05:00:00Z")
        XCTAssertEqual(query["until"], String?.none)
    }

    func testOffersEveryMonthTheLogStillKeeps() throws {
        let months = AuditFilters.months(now: try day("2026-12-24T17:00:00Z"), calendar: toronto)
        XCTAssertEqual(months.count, 13)
        XCTAssertEqual(months.first, try day("2026-12-01T05:00:00Z"))
        XCTAssertEqual(months.last, try day("2025-12-01T05:00:00Z"))
    }

    func testTheScreenInBothThemes() async throws {
        let rows = """
        {"id":"a1","summary":"Sam Rivera turned off the missed-call text-back","occurred_at":"2026-12-24T16:00:00Z"},
        {"id":"a2","summary":"Sam Rivera removed Dana Lee from the workspace","occurred_at":"2026-12-24T14:00:00Z"},
        {"id":"a3","summary":"Dana Lee exported 412 customers","occurred_at":"2026-12-23T21:00:00Z"},
        {"id":"a4","summary":"Dana Lee moved the conversation with Maria Alvarez to the Trash",\
        "occurred_at":"2026-12-23T19:00:00Z"},
        {"id":"a5","summary":"Sam Rivera limited (415) 555-0100 to 3 people","occurred_at":"2026-12-22T19:00:00Z"}
        """
        try await picture("audit log", rows: rows, next: "\"x|y\"")
        try await picture("audit log empty", rows: "", next: "null")
        let team = """
        {"id":"a2","summary":"Sam Rivera removed Dana Lee from the workspace","occurred_at":"2026-12-24T14:00:00Z"},
        {"id":"a6","summary":"Sam Rivera changed Priya Patel from Member to Admin","occurred_at":"2026-12-20T14:00:00Z"}
        """
        try await picture("audit log filtered", rows: team, next: "null", filters: AuditFilters(kind: .team))
    }

    private func picture(_ name: String, rows: String, next: String, filters: AuditFilters = AuditFilters()) async throws {
        let me = Me(user_id: "u1", display_name: "Sam Rivera", memberships: [], email_state: nil, company: nil)
        try await keepPictures(
            name,
            height: 640,
            answers: [
                "GET /v1/audit-log": #"{"data":[\#(rows)],"next_cursor":\#(next)}"#,
                "GET /v1/members": #"{"data":[]}"#,
            ],
            until: "GET /v1/audit-log"
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            VStack {
                AuditLogSectionView(
                    scope: SettingsScope(
                        graph: graph,
                        repo: SettingsRepository(api: graph.api, sessionStore: store),
                        companyId: "c1",
                        me: me,
                        role: MemberRole.owner,
                        showMessage: { _ in }
                    ),
                    filters: filters
                )
                Spacer()
            }
            .padding(.top, 12)
            .background(BrandColor.canvas)
        }
    }
}
