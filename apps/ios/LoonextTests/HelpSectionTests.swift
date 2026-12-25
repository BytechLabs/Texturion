import SwiftUI
import XCTest

@testable import Loonext

/// Writing to us: what is sent, what the reader is told, and how it looks.
@MainActor
final class HelpSectionTests: XCTestCase {
    private let route = "POST /v1/support"

    private func repo(_ server: AnsweringServer) -> SettingsRepository {
        let store = signedInStore()
        return SettingsRepository(api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store)
    }

    func testAMessageGoesOutWithWhatFailedLately() async throws {
        DiagnosticsLog.clear()
        DiagnosticsLog.record(.api, "request_failed", detail: "internal 500")
        let server = AnsweringServer([route: #"{"reply_to":"dana@crew.test"}"#])

        let email = try await repo(server).sendSupportMessage("c1", message: "Texts stopped.", about: "usage_cap")

        XCTAssertEqual(email, "dana@crew.test")
        let sent = await server.sent.first { $0.route == route }?.body
        guard case .object(let body)? = sent, case .array(let errors)? = body["recent_errors"] else {
            return XCTFail("nothing was sent")
        }
        XCTAssertEqual(body["message"], .string("Texts stopped."))
        XCTAssertEqual(body["about"], .string("usage_cap"))
        XCTAssertEqual(body["platform"], .string("ios"))
        XCTAssertEqual(errors.count, 1)
        DiagnosticsLog.clear()
    }

    func testTheAnswersCoverWhatPeopleAskMost() {
        let all = supportTopicKeys
            .map { AppStrings.translate(nil, $0.key) + AppStrings.translate(nil, $0.value) }
            .joined(separator: " ")
            .lowercased()
        for subject in ["registration", "spending cap", "stop", "transfer"] {
            XCTAssertTrue(all.contains(subject), "no answer mentions \(subject)")
        }
    }

    func testTheHelpPageInBothThemes() async throws {
        let me = Me(
            user_id: "u1", display_name: "Dana Brightside",
            memberships: [
                Membership(company_id: "c1", name: "Brightside", role: MemberRole.owner, subscription_status: "active")
            ],
            email_state: nil, company: nil
        )
        try await keepPictures("help", height: 760, answers: [:], until: nil) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            ScrollView {
                HelpSectionView(
                    scope: SettingsScope(
                        graph: graph,
                        repo: SettingsRepository(api: graph.api, sessionStore: store),
                        companyId: "c1", me: me, role: MemberRole.owner, showMessage: { _ in }
                    )
                )
                .padding(16)
            }
            .background(BrandColor.paper)
        }
        try await keepPictures("help report", height: 520, answers: [:], until: nil) { server in
            SupportMessageSheet(
                repo: repo(server), companyId: "c1", title: "Report this", about: "usage_cap", showMessage: { _ in }
            )
        }
    }
}
