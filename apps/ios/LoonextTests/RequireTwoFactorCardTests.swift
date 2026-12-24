import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class RequireTwoFactorCardTests: XCTestCase {
    func testTheOwnersSwitchInBothThemes() async throws {
        let nextMonth = ISO8601DateFormatter().string(from: Date().addingTimeInterval(14 * 24 * 60 * 60))
        try await picture("require two-factor off", policy: "")
        try await picture(
            "require two-factor on",
            policy: #""mfa_required_at":"2026-12-01T15:00:00Z","mfa_grace_until":"\#(nextMonth)","#
        )
    }

    func testSavingSendsHowLongTheTeamGets() async throws {
        let server = AnsweringServer(["PUT /v1/company/mfa": #"{"required":true,"grace_until":null}"#])
        let store = signedInStore()
        let repo = SettingsRepository(
            api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store
        )
        let answer = try await repo.setWorkspaceMfa("c1", required: true)
        XCTAssertEqual(answer.required, true)
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["PUT /v1/company/mfa"])
        XCTAssertEqual(
            sent.first?.body, JSONValue.object(["required": .bool(true), "grace_days": .number(14)])
        )
    }

    private func company(_ policy: String) throws -> CompanyView {
        try JSONDecoder().decode(
            CompanyView.self,
            from: Data(
                """
                {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
                "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
                \(policy)"mfa_setup":{"enrolled":true,"grace_until":null,"team":{"enrolled":2,"total":5}},
                "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}
                """.utf8
            )
        )
    }

    private func picture(_ name: String, policy: String) async throws {
        let workspace = try company(policy)
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        try await keepPictures(name, height: 260) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            let scope = SettingsScope(
                graph: graph,
                repo: SettingsRepository(api: graph.api, sessionStore: store),
                companyId: "c1",
                me: me,
                role: MemberRole.owner,
                showMessage: { _ in }
            )
            VStack {
                RequireTwoFactorCard(scope: scope, company: workspace, onChanged: {})
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
