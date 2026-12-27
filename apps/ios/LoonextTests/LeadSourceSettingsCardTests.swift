import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class LeadSourceSettingsCardTests: XCTestCase {
    private let truck = #"{"id":"s1","name":"Truck","archived_at":null,"number_ids":["n2"]}"#
    private let google = #"{"id":"s2","name":"Google","archived_at":null,"number_ids":[]}"#
    private let homeShow = #"{"id":"s3","name":"Home show","archived_at":"2026-11-01T00:00:00Z","number_ids":[]}"#

    func testTheRowInBothThemes() async throws {
        try await picture("lead sources", height: 120, sources: [truck, google, homeShow]) {
            RowsCard(AnyView(LeadSourcesRow(sources: $0)))
        }
        try await picture("lead sources empty", height: 120, sources: []) {
            RowsCard(AnyView(LeadSourcesRow(sources: $0)))
        }
    }

    func testTheChoiceOnANumberInBothThemes() async throws {
        try await picture("number source", height: 480, sources: [truck, google, homeShow]) {
            NumberSourceSheet(numberId: "n2", sources: $0, onChosen: {})
        }
    }

    func testANumberOnASourceIsAskedAboutEvenWhenItIsTheOnlyOne() async throws {
        let list = try await loaded([truck, homeShow])
        XCTAssertEqual(list.source(ofNumber: "n2")?.name, "Truck")
        XCTAssertNil(list.source(ofNumber: "n1"))
        XCTAssertTrue(list.asksAboutNumbers(count: 1))
        let untracked = try await loaded([google])
        XCTAssertFalse(untracked.asksAboutNumbers(count: 1))
        XCTAssertTrue(untracked.asksAboutNumbers(count: 2))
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

    private func loaded(_ sources: [String]) async throws -> LeadSourceList {
        let server = AnsweringServer(["GET /v1/lead-sources": page(sources)])
        let list = LeadSourceList(scope: scope(server))
        try await list.load()
        return list
    }

    private func page(_ sources: [String]) -> String { #"{"data":[\#(sources.joined(separator: ","))]}"# }

    private func scope(_ server: AnsweringServer) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil),
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }

    private func picture<Content: View>(
        _ name: String, height: CGFloat, sources: [String], @ViewBuilder content: (LeadSourceList) -> Content
    ) async throws {
        let list = try await loaded(sources)
        try await keepPictures(name, height: height) { _ in
            VStack {
                content(list)
                Spacer(minLength: 0)
            }
            .background(BrandColor.canvas)
        }
    }
}
