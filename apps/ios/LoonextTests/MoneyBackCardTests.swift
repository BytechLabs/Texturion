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
        let within = try decoded(#","money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":null}}"#)
        XCTAssertEqual(within.money_back, open)
        XCTAssertNil(try decoded(#","money_back":null}"#).money_back)
        XCTAssertNil(try decoded("}").money_back)
    }

    func testPictures() async throws {
        try await keepPictures("money back", height: 200) { server in
            page { MoneyBackCard(scope: scope(server), moneyBack: open, onAsked: { _ in }) }
        }
        let asked = try decoded(
            #","billing_writes_enabled":true,"current_period_end":"2026-04-01T17:00:00Z","#
                + #""money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":"2026-03-10T17:00:00.000Z"}}"#
        )
        let answers = ["GET /v1/billing/pause": #"{"eligible":false,"reason":"not_provisioned"}"#]
        try await keepPictures(
            "billing with the money back asked for", height: 900, answers: answers, until: "GET /v1/billing/pause"
        ) { server in
            page { BillingSectionView(scope: scope(server), company: asked, onRefreshCompany: {}) }
        }
    }

    private func page(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 16) { content() }
            .padding(16)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
    }

    private func decoded(_ rest: String) throws -> CompanyView {
        let company = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,"plan":"pro",
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"
        """
        return try JSONDecoder().decode(CompanyView.self, from: Data((company + rest).utf8))
    }
}
