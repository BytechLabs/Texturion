import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class LeadSourceSettingsCardTests: XCTestCase {
    private let truck = #"{"id":"s1","name":"Truck","archived_at":null,"number_ids":["n2"]}"#
    private let google = #"{"id":"s2","name":"Google","archived_at":null,"number_ids":[]}"#
    private let homeShow = #"{"id":"s3","name":"Home show","archived_at":"2026-11-01T00:00:00Z","number_ids":[]}"#

    func testTheCardInBothThemes() async throws {
        try await picture("lead sources", height: 480, sources: [truck, google, homeShow])
        try await picture("lead sources empty", height: 260, sources: [])
    }

    func testTheNameFormInBothThemes() async throws {
        try await keepPictures("lead source name", height: 160) { _ in
            VStack {
                LeadSourceNameForm(initialName: "Yard sign", saveLabel: "Save", onSave: { _ in }, onClose: {})
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }

    func testANumberHasOneSourceAtATime() throws {
        let sources = try decode([truck, google])
        XCTAssertEqual(leadSources(sources, movingNumber: "n2", to: "s2").map(\.number_ids), [[], ["n2"]])
        XCTAssertEqual(leadSources(sources, movingNumber: "n2", to: nil).map(\.number_ids), [[], []])
    }

    /// A server from before `number_ids` still lists the sources.
    func testAListWithoutNumbersStillReads() throws {
        let sources = try decode([#"{"id":"s1","name":"Truck","archived_at":null}"#])
        XCTAssertEqual(sources.first?.number_ids, [])
    }

    func testWhatEachChangeSends() async throws {
        let server = AnsweringServer([
            "POST /v1/lead-sources": truck,
            "PATCH /v1/lead-sources/s1": truck,
        ])
        let repo = MessagingRepository(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        try await repo.createLeadSource(companyId: "c1", name: "Truck")
        try await repo.renameLeadSource(companyId: "c1", id: "s1", name: "Van")
        try await repo.setLeadSourceArchived(companyId: "c1", id: "s1", archived: true)
        let sent = await server.sent
        XCTAssertEqual(
            sent.map(\.route),
            ["POST /v1/lead-sources", "PATCH /v1/lead-sources/s1", "PATCH /v1/lead-sources/s1"]
        )
        XCTAssertEqual(
            sent.map(\.body),
            [
                JSONValue.object(["name": .string("Truck")]),
                JSONValue.object(["name": .string("Van")]),
                JSONValue.object(["archived": .bool(true)]),
            ]
        )
    }

    private func decode(_ rows: [String]) throws -> [LeadSource] {
        try JSONDecoder().decode([LeadSource].self, from: Data("[\(rows.joined(separator: ","))]".utf8))
    }

    private func picture(_ name: String, height: CGFloat, sources: [String]) async throws {
        let numbers = try JSONDecoder().decode(
            [PhoneNumberSummary].self,
            from: Data(
                """
                [{"id":"n1","label":"Main line","status":"active","country":"US","number_e164":"+14155550100",
                "requested_area_code":null,"created_at":"2026-01-01T00:00:00Z","source":null,"voice_enabled":true},
                {"id":"n2","label":"Truck line","status":"active","country":"US","number_e164":"+14155550177",
                "requested_area_code":null,"created_at":"2026-01-01T00:00:00Z","source":null,"voice_enabled":true}]
                """.utf8
            )
        )
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        let list = #"{"data":[\#(sources.joined(separator: ","))]}"#
        try await keepPictures(
            name, height: height, answers: ["GET /v1/lead-sources": list], until: "GET /v1/lead-sources"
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
                LeadSourceSettingsCard(scope: scope, numbers: numbers)
                Spacer()
            }
            .padding(.vertical, 16)
            .background(BrandColor.canvas)
        }
    }
}
