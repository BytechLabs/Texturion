import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class WorkspaceSectionTests: XCTestCase {
    private let gateCode = #"{"key":"gate_code","label":"Gate code","kind":"text","options":null,"position":0}"#
    private let property = """
    {"key":"property_type","label":"Property type","kind":"select","options":["House","Condo"],"position":1}
    """

    func testThePageInBothThemes() async throws {
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        let company = try JSONDecoder().decode(
            CompanyView.self,
            from: Data(
                #"""
                {"id":"c1","name":"Harbour Painting","country":"US","us_texting_enabled":true,
                "requested_area_code":"512","timezone":"America/Chicago","subscription_status":"active",
                "plan":"pro","created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}
                """#.utf8
            )
        )
        try await keepPictures(
            "workspace",
            height: 1200,
            answers: [
                "GET /v1/contact-fields": #"{"data":[\#(gateCode),\#(property)],"cap":10}"#,
                "GET /v1/exports": #"{"data":[],"next_cursor":null}"#,
                "GET /v1/registration": #"""
                {"brand":{"id":"b","kind":"brand","status":"approved","data":{"companyName":"Harbour Painting LLC"}},
                "campaign":null}
                """#,
            ],
            until: "GET /v1/exports"
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            ScrollView {
                VStack(spacing: 0) {
                    WorkspaceSectionView(
                        scope: SettingsScope(
                            graph: graph,
                            repo: SettingsRepository(api: graph.api, sessionStore: store),
                            companyId: "c1",
                            me: me,
                            role: MemberRole.owner,
                            showMessage: { _ in }
                        ),
                        company: company,
                        onCompanyUpdated: { _ in },
                        onOpenNumbers: {},
                        onClosed: {}
                    )
                }
            }
            .background(BrandColor.canvas)
        }
    }

    func testAFieldKindIsNamedInTheReadersLanguage() {
        XCTAssertEqual(
            ContactFields.kinds.map { AppStrings.translate("fr-CA", ContactFields.kindKey($0)) },
            ["Texte", "Nombre", "Date", "Liste déroulante", "Oui / non"]
        )
    }
}
