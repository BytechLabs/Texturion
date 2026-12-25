import SwiftUI
import XCTest

@testable import Loonext

/// The two developer pages: loaded, being filled in, and when they can't load.
@MainActor
final class ApiKeysAndConnectionsTests: XCTestCase {
    private let accounting = """
    {"id":"w1","url":"https://hooks.example.com/loonext","description":"Accounting",\
    "events":["message.received","task.created"],"active":true,"consecutive_failures":0,\
    "last_success_at":"2026-12-02T15:00:00Z"}
    """
    private let stopped = """
    {"id":"w2","url":"https://schedule.example.com/in","description":"Scheduling tool",\
    "events":["task.created"],"active":false,"consecutive_failures":20,\
    "disabled_reason":"webhooks.disabled.tooManyFailures"}
    """

    private let refused = """
    {"id":"w3","url":"https://office.example.com:8443/in","description":"Office tool",\
    "events":["task.created"],"active":false,"consecutive_failures":0,\
    "disabled_reason":"webhooks.urlError.otherPort"}
    """

    func testApiKeysInBothThemes() async throws {
        let keys = """
        {"cap":10,"live":1,"keys":[{"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0",\
        "scopes":["contacts:read","tasks:read","webhooks:manage"],"last_used_at":null},\
        {"id":"k2","name":"Old website","token_prefix":"lnx_77ab01ff","scopes":["contacts:read"],\
        "revoked_at":"2026-11-25T15:00:00Z"}]}
        """
        try await picture("api keys", route: "GET /v1/api-keys", answer: keys) { ApiKeysSectionView(scope: $0) }
        try await picture("api keys can't load", route: "GET /v1/api-keys") { ApiKeysSectionView(scope: $0) }
    }

    func testConnectionsInBothThemes() async throws {
        let endpoints = "{\"cap\":5,\"endpoints\":[\(accounting),\(stopped),\(refused)]}"
        try await picture("connections", route: "GET /v1/webhooks", answer: endpoints) { WebhooksSectionView(scope: $0) }
        try await picture("connections can't load", route: "GET /v1/webhooks") { WebhooksSectionView(scope: $0) }
    }

    func testDeliveriesInBothThemes() async throws {
        let deliveries = """
        {"deliveries":[\
        {"id":"d1","event_type":"message.received","status":"succeeded","attempts":1,"response_status":200,\
        "created_at":"2026-12-02T15:00:00Z"},\
        {"id":"d2","event_type":"task.created","status":"pending","attempts":2,"response_status":500,\
        "created_at":"2026-12-02T14:00:00Z"}]}
        """
        let route = "GET /v1/webhooks/w1/deliveries"
        try await picture("connection deliveries", route: route, answer: deliveries) {
            DeliveriesView(scope: $0, endpointId: "w1", onHide: {})
        }
        try await picture("connection deliveries can't load", route: route) {
            DeliveriesView(scope: $0, endpointId: "w1", onHide: {})
        }
    }

    func testFormsInBothThemes() async throws {
        let endpoint = try JSONDecoder().decode(WebhookEndpoint.self, from: Data(accounting.utf8))
        try await picture("connection form", height: 1150) {
            ConnectionForm(scope: $0, endpoint: endpoint, onClose: {}, onSaved: { _ in })
        }
        try await picture("api key form", height: 800) {
            CreateApiKeyCard(scope: $0, onCancel: {}, onCreated: { _ in })
        }
    }

    /// Without an `answer` the server refuses, as it does when something is wrong.
    private func picture<Page: View>(
        _ name: String,
        height: CGFloat = 700,
        route: String? = nil,
        answer: String? = nil,
        page: @MainActor @escaping (SettingsScope) -> Page
    ) async throws {
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        var answers: [String: String] = [:]
        if let route, let answer { answers[route] = answer }
        try await keepPictures(name, height: height, answers: answers, until: route) { server in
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
            .padding(.vertical, 16)
            .background(BrandColor.canvas)
        }
    }
}
