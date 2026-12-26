import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class BillingAndUsageScreenTests: XCTestCase {
    func testBillingInBothThemes() async throws {
        try await billing("billing")
        try await billing("billing payment failed", fields: #""subscription_status":"past_due""#)
        try await billing("billing with an end date", fields: #""subscription_status":"active","cancel_at_period_end":true"#)
        let ended = Date().addingTimeInterval(-3 * 24 * 60 * 60).ISO8601Format()
        try await billing("billing after the plan ended", fields: #""subscription_status":"canceled","canceled_at":"\#(ended)""#)
    }

    func testUsageInBothThemes() async throws {
        try await usage("usage", fields: #""status":"quiet","used_segments":1240"#)
        try await usage(
            "usage running over",
            fields: #""status":"pacing","used_segments":2390,"overage_projection":{"projected_overage_cents":4200}"#
        )
        try await usage(
            "usage paused",
            fields: #""status":"capped","used_segments":7500,"overage_segments":5000,"projected_overage_cents":12500"#
        )
        try await usage(
            "usage past the plan",
            fields: #""status":"quiet","used_segments":2620,"overage_segments":120,"projected_overage_cents":300"#
        )
    }

    private func company(_ fields: String) throws -> CompanyView {
        try JSONDecoder().decode(CompanyView.self, from: Data("""
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
        "requested_area_code":"416","timezone":"America/Toronto","plan":"pro","billing_currency":"usd",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z",
        "billing_writes_enabled":true,"current_period_end":"2027-01-14T12:00:00Z","overage_cap_multiplier":3,
        "allowed_actions":["update_payment_method","change_plan","resubscribe"],\(fields)}
        """.utf8))
    }

    private func billing(_ name: String, fields: String = #""subscription_status":"active""#) async throws {
        let company = try company(fields)
        let answers = [
            "GET /v1/billing/pause": #"{"eligible":false,"reason":"not_provisioned"}"#,
            "GET /v1/referrals": #"{"code":"ABCD2345","link":"https://loonext.com/?ref=ABCD2345","referrals":[]}"#,
        ]
        try await keepPictures(name, height: 900, answers: answers, until: "GET /v1/billing/pause") { server in
            page { BillingSectionView(scope: scope(server), company: company, onRefreshCompany: {}) }
        }
    }

    private func usage(_ name: String, fields: String) async throws {
        let company = try company(#""subscription_status":"active""#)
        let answers = [
            "GET /v1/usage": """
            {\(fields),"currency":"usd","period_start":"2026-12-14T12:00:00Z",
            "period_end":"2027-01-14T12:00:00Z","included_segments":2500,"cap_segments":7500,
            "allowance_overage_cents":12250,
            "voice":{"used_minutes":310,"included_minutes":6000,"cap_minutes":18000},
            "delivery":{"delivered":1229,"failed":3,"by_country":[]}}
            """
        ]
        try await keepPictures(name, height: 560, answers: answers, until: "GET /v1/usage?lang=en") { server in
            page { UsageSectionView(scope: scope(server), company: company, onCompanyUpdated: { _ in }) }
        }
    }

    private func page<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 12) {
            content()
            Spacer()
        }
        .padding(16)
        .background(BrandColor.canvas)
    }

    private func scope(_ server: AnsweringServer) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Sam Rivera", memberships: [], email_state: nil, company: nil),
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }
}
