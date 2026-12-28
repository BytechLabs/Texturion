import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class RingCardTests: XCTestCase {
    /// The same figures as the website's `ring-card.test.tsx`.
    func testHowManyRingsAndPhonesALengthGives() {
        XCTAssertEqual([45, 30, 15].map(ringsIn), [8, 5, 3])
        XCTAssertEqual([10, 15, 45].map(phonesReached), [1, 2, 4])
    }

    func testTheCardInBothThemes() async throws {
        try await picture("how phones ring", strategy: "all", seconds: 45)
        try await picture("how phones ring in turn", strategy: "in_turn", seconds: 25)
    }

    private func picture(_ name: String, strategy: String, seconds: Int) async throws {
        let workspace = try JSONDecoder().decode(
            CompanyView.self,
            from: Data(
                """
                {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
                "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
                "ring_strategy":"\(strategy)","ring_seconds":\(seconds),
                "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}
                """.utf8
            )
        )
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        try await keepPictures(name, height: 420) { server in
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
                // Found by a search, it is open.
                RingCard(scope: scope, company: workspace, onCompanyUpdated: { _ in })
                    .environment(\.settingsAnchor, "phone-ringing")
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
