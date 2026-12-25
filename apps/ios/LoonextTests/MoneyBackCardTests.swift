import SwiftUI
import XCTest

@testable import Loonext

/// The 30-day guarantee on the Billing screen.
@MainActor
final class MoneyBackCardTests: XCTestCase {
    private let open = MoneyBack(until: "2026-03-31T17:00:00.000Z", asked_at: nil)
    private let asked = MoneyBack(until: "2026-03-31T17:00:00.000Z", asked_at: "2026-03-10T17:00:00.000Z")

    private func scope(_ server: AnsweringServer) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Dana Brightside", memberships: [], email_state: nil, company: nil),
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }

    func testAskingSendsOneRequestAndReadsWhenItWasAsked() async throws {
        let server = AnsweringServer([
            "POST /v1/billing/money-back":
                #"{"money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":"2026-03-10T17:00:00.000Z"}}"#,
        ])
        let answer = try await scope(server).repo.askMoneyBack("c1")
        XCTAssertEqual(answer.money_back, asked)
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["POST /v1/billing/money-back"])
    }

    func testTheWorkspaceSaysHowLongItLastsAndLeavesItOutWhenItIsOver() throws {
        let company = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,"plan":"pro",
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"
        """
        func decoded(_ rest: String) throws -> CompanyView {
            try JSONDecoder().decode(CompanyView.self, from: Data((company + rest).utf8))
        }
        let within = try decoded(#","money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":null}}"#)
        XCTAssertEqual(within.money_back, open)
        XCTAssertNil(try decoded(#","money_back":null}"#).money_back)
        XCTAssertNil(try decoded("}").money_back)
    }

    func testPictures() async throws {
        try await keepPictures("money back", height: 440) { server in
            VStack(alignment: .leading, spacing: 16) {
                MoneyBackCard(scope: scope(server), moneyBack: open, onRefreshCompany: {})
                MoneyBackCard(scope: scope(server), moneyBack: asked, onRefreshCompany: {})
            }
            .padding(16)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
        }
    }
}
