import SwiftUI
import XCTest
@testable import Loonext

/// D352: the Planner with no signal shows the week and offers nothing that can't work.
@MainActor
final class PlannerOfflineTests: XCTestCase {
    private let today = taskDateKey(Date(), calendar: workspaceCalendar(timeZoneId: nil, base: Calendar(identifier: .gregorian)))

    private func week() -> String {
        let monday = PlannerClock.monday(of: today)
        let days = (0 ..< 14).map { PlannerClock.shift(monday, by: $0) }
        let hours = days.map { #""\#($0)":{"off":false,"start":"08:00","end":"17:00","free":"16:00"}"# }.joined(separator: ",")
        let people = ["Ana Silva", "Ben Carter", "Chris Doyle", "Dana Brightside", "Eli Novak", "Leo Park"].map {
            #"{"id":"\#($0)","name":"\#($0)","hours":{},"own_hours":false,"days":{\#(hours)},"time_off":[]}"#
        }
        let tasks = [
            ("garage", "Frame the garage", "Mercer Homes", "41 Quarry Road"), ("driveway", "Pour the driveway", "Dale Finch", "9 Harbour Lane"),
            ("drywall", "Drywall, second floor", "Oak Street Dental", "220 Oak Street"),
        ].map {
            #"{"id":"\#($0.0)","title":"\#($0.1)","done":false,"booked":true,"assignee_ids":[],"place":["\#($0.2)","\#($0.3)"]}"#
        }
        let visits = [("garage", "Ana Silva"), ("garage", "Ben Carter"), ("driveway", "Chris Doyle"), ("drywall", "Dana Brightside")].map {
            #"{"id":"\#($0.1)","task_id":"\#($0.0)","assignee_id":"\#($0.1)","date":"\#(today)","start":"08:00","end":"16:00"}"#
        }
        return """
        {"today":"\(today)","days":\(days),"people":[\(people.joined(separator: ","))],"tasks":[\(tasks.joined(separator: ","))],
        "bookings":[\(visits.joined(separator: ","))],"more_tasks":false}
        """
    }

    func testItSaysSoAndOffersNothing() async throws {
        let me = try JSONDecoder().decode(Me.self, from: Data("""
        {"user_id":"u1","email":"sam@example.com","display_name":"Sam Rivera",
        "memberships":[{"company_id":"co-1","name":"Brightside Plumbing","role":"owner","subscription_status":"active"}]}
        """.utf8))
        defer { ConnectionWatch.shared.offline = false }
        for (name, offline, locale) in [("with a signal", false, "en"), ("with no signal", true, "en"), ("with no signal in French", true, "fr-CA")] {
            ConnectionWatch.shared.offline = offline
            try await keepPictures(
                "planner \(name)", height: 844, locale: locale, answers: ["GET /v1/planner": week()],
                until: "GET /v1/planner", settle: .seconds(1)
            ) { server in
                Planner(graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "co-1", me: me, onTask: { _ in })
            }
        }
    }
}
