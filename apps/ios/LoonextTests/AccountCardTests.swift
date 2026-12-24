import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class AccountCardTests: XCTestCase {
    func testTheAccountCardInBothThemes() async throws {
        try await picture("account google only", hasPassword: false, linkedAccounts: ["google"])
        try await picture("account both ways in", hasPassword: true, linkedAccounts: ["google", "apple"])
        try await picture("account password only", hasPassword: true, linkedAccounts: [])
    }

    func testAServerThatDoesNotSayIsReadAsAPasswordAccount() throws {
        let me = try decode(#"{"user_id":"u1","display_name":"Jo","memberships":[]}"#)
        XCTAssertTrue(me.has_password)
        XCTAssertEqual(me.linked_accounts, [])
    }

    func testTheWaysInAreReadFromTheServer() throws {
        let me = try decode(
            #"{"user_id":"u1","display_name":"Jo","memberships":[],"has_password":false,"linked_accounts":["google"]}"#
        )
        XCTAssertFalse(me.has_password)
        XCTAssertEqual(me.linked_accounts, ["google"])
    }

    private func decode(_ json: String) throws -> Me {
        try JSONDecoder().decode(Me.self, from: Data(json.utf8))
    }

    private func picture(_ name: String, hasPassword: Bool, linkedAccounts: [String]) async throws {
        let me = Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [],
            email_state: nil,
            has_password: hasPassword,
            linked_accounts: linkedAccounts,
            company: nil
        )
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
            VStack(spacing: 12) {
                DisplayNameCard(scope: scope)
                AccountCard(scope: scope)
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
