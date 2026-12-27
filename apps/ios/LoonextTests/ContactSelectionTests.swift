import SwiftUI
import XCTest

@testable import Loonext

/// Several contacts at once: what is sent, and what the bar above the list offers.
@MainActor
final class ContactSelectionTests: XCTestCase {
    private func mutations(_ server: AnsweringServer) -> ContactMutations {
        let store = signedInStore()
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: server)
        return ContactMutations(api: api, multipart: MultipartClient(api: api, sessionStore: store))
    }

    private func contact(_ id: String, _ name: String) throws -> Contact {
        let json = """
        {"id":"\(id)","phone_e164":"+1415555010\(id)","name":"\(name)","tags":[],\
        "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}
        """
        return try JSONDecoder().decode(Contact.self, from: Data(json.utf8))
    }

    func testATagAnswersWithOnlyTheContactsItChanged() async throws {
        let server = AnsweringServer([
            "POST /v1/contacts/bulk": #"{"applied":[{"id":"2","previous":{"tagged":false}}],"failed":[]}"#
        ])
        let changed = try await mutations(server).changeTag(
            companyId: "c1", ids: ["1", "2"], tagId: "tag_1", isAdding: true
        )
        XCTAssertEqual(changed, ["2"])
        let sent = await server.sent
        XCTAssertEqual(
            sent.first?.body,
            .object(["action": .string("add_tag"), "ids": .array([.string("1"), .string("2")]), "tag_id": .string("tag_1")])
        )
    }

    func testDeletingMoreThanTheServerTakesAtOnceIsSentInParts() async throws {
        let server = AnsweringServer(["POST /v1/contacts/bulk": #"{"applied":[{"id":"1"}],"failed":[]}"#])
        let deleted = try await mutations(server).deleteAll(companyId: "c1", ids: (0..<201).map(String.init))
        XCTAssertEqual(deleted.count, 2)
        let requests = await server.sent.count
        XCTAssertEqual(requests, 2)
    }

    func testALongExportIsOneFileWithOneHeaderRow() async throws {
        let server = AnsweringServer(["GET /v1/contacts/export": "name,phone\r\nDana,+14155550101"])
        let file = try await mutations(server).exportPicked(companyId: "c1", ids: (0..<201).map(String.init))
        XCTAssertEqual(file, "name,phone\r\nDana,+14155550101\r\nDana,+14155550101")
    }

    func testAnExportKeepsTheCustomFieldOfTheList() async throws {
        for asked in ["q=smith", "tag_id=tag_1", "field=system", "value=Oil"] {
            let server = AnsweringServer(["GET /v1/contacts/export?*\(asked)": "name,phone"])
            let file = try await mutations(server).exportCsv(
                companyId: "c1", q: "smith", tagId: "tag_1", field: ContactFieldFilter(key: "system", value: "Oil")
            )
            XCTAssertEqual(file, "name,phone", asked)
        }
    }

    func testTheSelectionBarInBothThemes() async throws {
        let tag = try JSONDecoder().decode(Tag.self, from: Data(#"{"id":"tag_1","name":"VIP","color":null}"#.utf8))
        let picked = [try contact("1", "Dana Whitcomb"), try contact("2", "Priya Nair")]
        try await keepPictures("contacts selected", height: 140) { server in
            Color.clear.selectionBar(isShown: true) {
                ContactSelectionBar(
                    mutations: self.mutations(server),
                    deletion: RecordDeletionRepository(api: self.mutations(server).api),
                    companyId: "c1",
                    picked: picked,
                    shownCount: 5,
                    tags: [tag],
                    role: MemberRole.owner,
                    isExporting: false,
                    actionsForOne: { _ in [] },
                    onActionForOne: { _, _ in },
                    onSelectAll: {},
                    onClear: {},
                    onExport: {},
                    onMerge: { _ in },
                    onChanged: {},
                    onNotice: { _, _ in }
                )
            }
            .background(BrandColor.canvas)
        }
    }
}
