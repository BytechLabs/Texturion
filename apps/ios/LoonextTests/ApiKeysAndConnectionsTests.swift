import SwiftUI
import XCTest

@testable import Loonext

/// The two developer pages, loaded and when they can't load.
@MainActor
final class ApiKeysAndConnectionsTests: XCTestCase {
    func testApiKeysInBothThemes() async throws {
        let keys = """
        {"cap":10,"live":1,"keys":[{"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0",\
        "scopes":["contacts:read","tasks:read"],"created_at":"2026-11-02T15:00:00Z","last_used_at":null}]}
        """
        try await picture("api keys", route: "GET /v1/api-keys", answer: keys) { ApiKeysSectionView(scope: $0) }
        try await picture("api keys can't load", route: "GET /v1/api-keys") { ApiKeysSectionView(scope: $0) }
    }

    func testConnectionsInBothThemes() async throws {
        let endpoints = """
        {"cap":5,"endpoints":[{"id":"w1","url":"https://example.com/hook","description":"Accounting",\
        "events":["message.received"],"active":true,"consecutive_failures":0,"created_at":"2026-11-02T15:00:00Z"}]}
        """
        try await picture("connections", route: "GET /v1/webhooks", answer: endpoints) { WebhooksSectionView(scope: $0) }
        try await picture("connections can't load", route: "GET /v1/webhooks") { WebhooksSectionView(scope: $0) }
    }

    /// Without an `answer` the server refuses, as it does when something is wrong.
    private func picture<Page: View>(
        _ name: String,
        route: String,
        answer: String? = nil,
        page: @MainActor @escaping (SettingsScope) -> Page
    ) async throws {
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        try await keepPictures(
            name,
            height: 700,
            answers: answer.map { [route: $0] } ?? [:],
            until: route
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            VStack {
                page(
                    SettingsScope(
                        graph: graph,
                        repo: SettingsRepository(api: graph.api, sessionStore: store),
                        companyId: "c1",
                        me: me,
                        role: "owner",
                        showMessage: { _ in }
                    )
                )
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
