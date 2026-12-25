import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class AutomaticTextsSectionTests: XCTestCase {
    private static let reminderRules = """
    {"rules":[{"id":"r1","position":0,"offset_minutes":1440,
    "body":"Reminder: {business_name} is coming {job_day} at {job_time}.","enabled":true}],
    "suggested":[],"cap":2}
    """

    private func company(_ extra: String = "") throws -> CompanyView {
        let json = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "business_hours":{"mon":{"open":"08:00","close":"17:00"}},
        "mctb_enabled":true,"away_enabled":true,"away_message":"Back at eight.",
        "emergency_effective_keywords":["URGENT","SOS"],
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"\(extra)}
        """
        return try JSONDecoder().decode(CompanyView.self, from: Data(json.utf8))
    }

    private func scope(_ server: AnsweringServer) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil),
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }

    func testThePagesInBothThemes() async throws {
        try await keepPage("automatic texts", height: 1900, company())
        try await keepPage(
            "automatic texts more", height: 2700, company(#","hold_rating_ask_on_reply":false"#)
        )
        let open = try company()
        try await keepPictures("business hours", height: 1200) { server in
            page { HoursSectionView(scope: scope(server), company: open, onCompanyUpdated: { _ in }) }
        }
    }

    private func keepPage(_ name: String, height: CGFloat, _ company: CompanyView) async throws {
        try await keepPictures(
            name,
            height: height,
            answers: ["GET /v1/appointment-reminders": Self.reminderRules],
            until: "GET /v1/appointment-reminders"
        ) { server in
            page {
                AutomaticTextsSectionView(
                    scope: scope(server), company: company, onCompanyUpdated: { _ in }, onOpenHours: {}
                )
            }
        }
    }

    private func page<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
        .background(BrandColor.canvas)
    }
}
