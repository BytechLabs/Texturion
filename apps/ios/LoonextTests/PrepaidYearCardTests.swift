import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class PrepaidYearCardTests: XCTestCase {
    func testTheCardInBothThemes() async throws {
        try await picture("pay for a year", offer: answer(eligible: true))
        try await picture(
            "paid for a year",
            offer: answer(
                eligible: false,
                open: #"{"plan":"starter","amount_cents":28900,"currency":"usd","granted_through":"2027-03-04T12:00:00Z","conversion":null}"#
            )
        )
    }

    func testStripeIsAskedToLeadBackToTheApp() async throws {
        let server = AnsweringServer(["POST /v1/billing/prepay": #"{"url":"https://stripe.test/pay"}"#])
        let store = signedInStore()
        let repo = SettingsRepository(
            api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store
        )
        let page = try await repo.buyPrepaidYear("c1")
        XCTAssertEqual(page.url, "https://stripe.test/pay")
        let asked = await server.hasAnswered("POST /v1/billing/prepay?return_to=ios")
        XCTAssertTrue(asked)
    }

    func testAnOfferNeedsAYesTwoPricesAndASaving() {
        XCTAssertEqual(
            prepaidYearFigures(offer()),
            PrepaidYearFigures(
                price: 29_000, monthlyTotal: 34_800, saving: 5_800, perDay: 79, currency: .usd
            )
        )
        XCTAssertNil(prepaidYearFigures(offer(eligible: false)))
        XCTAssertNil(prepaidYearFigures(offer(price: nil)))
        XCTAssertNil(prepaidYearFigures(offer(monthly: nil)))
        XCTAssertNil(prepaidYearFigures(offer(price: 34_800)))
    }

    private func offer(eligible: Bool = true, price: Int? = 29_000, monthly: Int? = 2_900) -> PrepayOffer {
        PrepayOffer(
            eligible: eligible, price_cents: price, monthly_cents: monthly,
            currency: "usd", months: 12, open: nil
        )
    }

    private func answer(eligible: Bool, open: String = "null") -> String {
        """
        {"eligible":\(eligible),"reason":null,"price_cents":41700,"monthly_cents":4450,
        "currency":"cad","months":12,"open":\(open)}
        """
    }

    private func picture(_ name: String, offer: String) async throws {
        let me = Me(user_id: "u1", display_name: "Sam Rivera", memberships: [], email_state: nil, company: nil)
        try await keepPictures(
            name, height: 420, answers: ["GET /v1/billing/prepay": offer], until: "GET /v1/billing/prepay"
        ) { server in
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
                PrepaidYearCard(scope: scope, canBuy: true)
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
