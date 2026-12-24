import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class BlockedNumbersSectionTests: XCTestCase {
    private let blocked = """
    {"data":[
    {"id":"b1","phone_e164":"+14165550182","reason":"Kept texting about SEO","blocked_by":"u2",\
    "created_at":"2026-12-02T15:00:00Z","contact_name":"Dana Whitfield"},
    {"id":"b2","phone_e164":"+14165550147","reason":null,"blocked_by":null,"created_at":"2026-11-18T15:00:00Z"}
    ]}
    """

    func testAListWithoutNamesStillReads() throws {
        let sender = try JSONDecoder().decode(
            BlockedSender.self, from: Data(#"{"id":"b1","phone_e164":"+14165550182"}"#.utf8)
        )
        XCTAssertNil(sender.contact_name)
    }

    func testThePageInBothThemes() async throws {
        try await picture("blocked numbers", blocked)
        try await picture("blocked numbers none", #"{"data":[]}"#)
    }

    func testTheBannersInBothThemes() async throws {
        let nothing: @MainActor () -> Void = {}
        try await keepPictures("thread banners", height: 700) { _ in
            VStack(spacing: 0) {
                ComposerBannerCard(
                    banner: .optedOut(carrierBlocked: false),
                    fix: .removeOptOut,
                    actions: [BannerAction(labelKey: BannerFix.removeOptOut.labelKey, run: nothing)],
                    onReport: nothing
                )
                ComposerBannerCard(
                    banner: .subscription(SubscriptionStatus.pastDue),
                    fix: .updatePayment,
                    actions: [BannerAction(labelKey: BannerFix.updatePayment.labelKey, run: nothing)],
                    onReport: nothing
                )
                ComposerBannerCard(
                    banner: .usTextingOff,
                    fix: .addUsTexting,
                    actions: [
                        BannerAction(labelKey: BannerFix.addUsTexting.labelKey, run: nothing),
                        BannerAction(labelKey: "thread.callThemInstead", run: nothing),
                    ],
                    onReport: nothing
                )
                Spacer()
            }
            .background(BrandColor.paper)
        }
    }

    private func picture(_ name: String, _ blocked: String) async throws {
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        try await keepPictures(
            name,
            height: 500,
            answers: [
                "GET /v1/blocked-senders": blocked,
                "GET /v1/members": """
                {"data":[{"id":"m2","user_id":"u2","role":"member","display_name":"Sam Okafor",\
                "created_at":"2026-11-01T00:00:00Z"}]}
                """,
            ],
            until: "GET /v1/blocked-senders"
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            let scope = SettingsScope(
                graph: graph,
                repo: SettingsRepository(api: graph.api, sessionStore: store),
                companyId: "c1",
                me: me,
                role: "member",
                showMessage: { _ in }
            )
            VStack {
                BlockedNumbersSectionView(scope: scope)
                Spacer()
            }
            .padding(16)
            .background(BrandColor.paper)
        }
    }
}
