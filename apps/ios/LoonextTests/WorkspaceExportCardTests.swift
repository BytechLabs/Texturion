import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class WorkspaceExportCardTests: XCTestCase {
    func testTheRowInBothThemes() async throws {
        try await picture("workspace export", rows: "")
        try await picture("workspace export being made", rows: row(status: "running"))
        try await picture(
            "workspace export ready",
            rows: row(
                status: "ready",
                files: #"{"name":"Harbour Painting 2026-12-03.zip","url":"https://files.test/1","size_bytes":48000000}"#
            )
        )
        try await picture("workspace export failed", rows: row(status: "failed"))
    }

    func testAsksForTheWorkspaceExportsOnly() async throws {
        let server = AnsweringServer([
            "GET /v1/exports": #"{"data":[],"next_cursor":null}"#,
            "POST /v1/exports": #"{"export_id":"e1","already_building":false}"#,
            "GET /v1/exports/e1": row(
                status: "ready", files: #"{"name":"a.zip","url":"https://files.test/fresh","size_bytes":1}"#
            ),
        ])
        let store = signedInStore()
        let repo = SettingsRepository(
            api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store
        )
        let started = try await repo.requestWorkspaceExport("c1")
        XCTAssertEqual(started.export_id, "e1")
        let page = try await repo.dataExports("c1", kind: "workspace")
        XCTAssertTrue(page.data.isEmpty)
        let linked = try await repo.exportWithLinks("c1", id: "e1")
        XCTAssertEqual(linked.files.map(\.url), ["https://files.test/fresh"])
    }

    func testOnlyOwnersAndAdminsMayTakeACopy() {
        XCTAssertTrue(MemberRole.has(MemberRole.owner, Capability.contactsBulk))
        XCTAssertTrue(MemberRole.has(MemberRole.admin, Capability.contactsBulk))
        for role in [MemberRole.member, MemberRole.readOnly, MemberRole.bookkeeper] {
            XCTAssertFalse(MemberRole.has(role, Capability.contactsBulk), role)
        }
    }

    private func row(status: String, files: String = "") -> String {
        """
        {"id":"e1","kind":"workspace","status":"\(status)","row_counts":{},"error":null,
        "requested_at":"2026-12-03T16:00:00Z","completed_at":"2026-12-03T16:00:09Z",
        "expires_at":"2026-12-10T16:00:09Z","files":[\(files)]}
        """
    }

    private func picture(_ name: String, rows: String) async throws {
        let me = Me(user_id: "u1", display_name: "Sam Rivera", memberships: [], email_state: nil, company: nil)
        let answers = ["GET /v1/exports": #"{"data":[\#(rows)],"next_cursor":null}"#]
        try await keepPictures(name, height: 140, answers: answers, until: "GET /v1/exports") { server in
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
                RowsCard(AnyView(WorkspaceExportRow(scope: scope)))
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
