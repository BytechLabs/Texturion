import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class CloseWorkspaceCardTests: XCTestCase {
    func testTheCardAndWhatClosingDoesInBothThemes() async throws {
        try await keepPictures("close workspace", height: 420) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            let scope = SettingsScope(
                graph: graph,
                repo: SettingsRepository(api: graph.api, sessionStore: store),
                companyId: "c1",
                me: Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil),
                role: MemberRole.owner,
                showMessage: { _ in }
            )
            VStack {
                CloseWorkspaceCard(scope: scope, workspaceName: "Harbour Painting", onClosed: {})
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
        try await keepPictures("close workspace asked", height: 640) { _ in
            CloseWorkspaceSheet(
                workspaceName: "Harbour Painting", isClosing: false, problem: nil, onKeep: {}, onClose: {}
            )
            .background(BrandColor.canvas)
        }
    }

    func testClosingSendsTheCodeOnlyOnceThereIsOne() async throws {
        let server = AnsweringServer(["DELETE /v1/company": "{}"])
        let store = signedInStore()
        let repo = SettingsRepository(
            api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store
        )
        try await repo.closeWorkspace("c1", code: nil)
        try await repo.closeWorkspace("c1", code: "123456")
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["DELETE /v1/company", "DELETE /v1/company"])
        XCTAssertNil(sent.first?.body)
        XCTAssertEqual(sent.last?.body, JSONValue.object(["confirmation_code": .string("123456")]))
    }

    func testTheNameMatchesInAnyCaseAndNothingLessThanAllOfItDoes() {
        XCTAssertTrue(isNameTyped(" harbour painting", name: "Harbour Painting"))
        XCTAssertFalse(isNameTyped("Harbour", name: "Harbour Painting"))
        XCTAssertFalse(isNameTyped("", name: "Harbour Painting"))
    }
}
