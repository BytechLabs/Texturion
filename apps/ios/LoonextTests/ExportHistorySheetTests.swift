import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class ExportHistorySheetTests: XCTestCase {
    func testTheSheetInBothThemes() async throws {
        try await keepPictures("export texts and calls", height: 420) { _ in
            ExportHistorySheet(
                mutations: self.mutations(AnsweringServer([:])),
                companyId: "c1", contactId: "k1", isOwner: false, onDismiss: {}
            )
        }
    }

    func testAsksForALinkToTheirTextsAndCalls() async throws {
        let server = AnsweringServer(["POST /v1/contacts/k1/document": #"{"url":"https://files.test/1"}"#])
        let link = try await mutations(server).historyLink(
            companyId: "c1", contactId: "k1", locale: "en", from: "2026-12-01", to: "2026-12-24"
        )
        XCTAssertEqual(link.url, "https://files.test/1")
    }

    private func mutations(_ server: AnsweringServer) -> ContactMutations {
        let store = signedInStore()
        let api = AppGraph(sessionStore: store, transport: server).api
        return ContactMutations(api: api, multipart: MultipartClient(api: api, sessionStore: store))
    }
}
