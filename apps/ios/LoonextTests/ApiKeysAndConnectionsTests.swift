import SwiftUI
import XCTest

@testable import Loonext

/// The two developer pages: loaded, being filled in, and when they can't load. What a press on a
/// connection opens is pictured by itself, since nothing here can press a row.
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
    "events":["task.created","task.completed","payment.paid"],"active":false,"consecutive_failures":0,\
    "disabled_reason":"webhooks.urlError.otherPort"}
    """
    private let failing = """
    {"id":"w4","url":"https://reviews.example.com/loonext","description":"Review requests",\
    "events":["task.completed"],"active":true,"consecutive_failures":2,\
    "last_success_at":"2026-12-01T15:00:00Z"}
    """
    private let paused = """
    {"id":"w5","url":"https://sheets.example.com/leads","description":"Leads spreadsheet",\
    "events":["contact.created"],"active":false,"consecutive_failures":0,\
    "last_success_at":"2026-11-20T15:00:00Z"}
    """
    private let unused = """
    {"id":"w6","url":"https://hooks.example.com/new-tool","description":null,\
    "events":["contact.created"],"active":true,"consecutive_failures":0}
    """

    private func endpoint(_ json: String) throws -> WebhookEndpoint {
        try JSONDecoder().decode(WebhookEndpoint.self, from: Data(json.utf8))
    }

    private func repository(_ server: AnsweringServer) -> SettingsRepository {
        let store = signedInStore()
        return SettingsRepository(api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store)
    }

    // MARK: - What the page and a press on a row offer

    func testTheOnesThatNeedSomebodyComeFirst() throws {
        let rows = try [unused, paused, failing, accounting, refused, stopped].map(endpoint)
        XCTAssertEqual(connectionsInOrder(rows).map(\.id), ["w3", "w2", "w4", "w6", "w5", "w1"])
    }

    func testStoppedPausedAndFailingAreToldApart() throws {
        XCTAssertEqual(try endpoint(stopped).health, .stopped)
        XCTAssertEqual(try endpoint(refused).health, .stopped)
        XCTAssertEqual(try endpoint(paused).health, .paused)
        XCTAssertEqual(try endpoint(failing).health, .failing)
        XCTAssertEqual(try endpoint(accounting).health, .healthy)
        XCTAssertEqual(try endpoint(unused).health, .never)
    }

    func testARowGoesByItsNameOrElseItsAddress() throws {
        XCTAssertEqual(try endpoint(accounting).title, "Accounting")
        XCTAssertEqual(try endpoint(unused).title, "https://hooks.example.com/new-tool")
    }

    func testOnlyAStoppedOrPausedConnectionHasAMainAction() throws {
        for json in [stopped, paused] {
            let off = try endpoint(json)
            XCTAssertEqual(off.neededAction, .turnOn)
            XCTAssertEqual(off.otherActions, [.edit, .forDeveloper, .delete])
        }
        for json in [accounting, failing, unused] {
            let on = try endpoint(json)
            XCTAssertNil(on.neededAction)
            XCTAssertEqual(on.otherActions, [.edit, .pause, .forDeveloper, .delete])
        }
    }

    func testARefusedAddressOffersOnlyANewOne() throws {
        let row = try endpoint(refused)
        XCTAssertEqual(row.refusedAddressKey, "webhooks.urlError.otherPort")
        XCTAssertEqual(row.neededAction, .changeAddress)
        XCTAssertEqual(row.otherActions, [.forDeveloper, .delete])
        XCTAssertEqual(row.developerActions, [.deliveries, .newKey])
        XCTAssertEqual(try endpoint(stopped).developerActions, [.test, .deliveries, .newKey])
        XCTAssertNil(try endpoint(stopped).refusedAddressKey)
    }

    func testDeletingAndANewKeyAskFirst() {
        XCTAssertEqual(ConnectionAction.delete.panel, .askDelete)
        XCTAssertEqual(ConnectionAction.newKey.panel, .askNewKey)
        XCTAssertEqual(ConnectionAction.changeAddress.panel, .form)
        for atOnce in [ConnectionAction.turnOn, .test, .pause] { XCTAssertNil(atOnce.panel) }
    }

    func testEveryWordOfAConnectionIsInBothLanguages() throws {
        let actions: [ConnectionAction] = [
            .turnOn, .changeAddress, .edit, .test, .pause, .forDeveloper, .deliveries, .newKey, .delete,
        ]
        let reason = try XCTUnwrap(endpoint(refused).refusedAddressKey)
        for key in actions.map(\.labelKey) + [reason] {
            XCTAssertNotNil(AppStrings.en[key], key)
            XCTAssertNotNil(AppStrings.frCA[key], key)
        }
    }

    func testTheFoldedRowSaysHowMuchIsSent() throws {
        let some = try endpoint(refused).events
        XCTAssertEqual(sentEventsLabel(some, locale: "en"), "3 of 15")
        XCTAssertEqual(sentEventsLabel(some, locale: "fr-CA"), "3 sur 15")
        // One only a newer server sends isn't among the choices.
        XCTAssertEqual(sentEventsLabel(some + ["form.sent"], locale: "en"), "3 of 15")
    }

    // MARK: - What each change sends

    func testPausingAndTurningBackOn() async throws {
        let server = AnsweringServer(["PATCH /v1/webhooks/w5": "{\"endpoint\":\(paused)}"])
        let repo = repository(server)
        let off = try await repo.updateWebhookEndpoint(
            "c1", id: "w5", body: UpdateWebhookEndpointBody(active: false)
        ).endpoint
        XCTAssertEqual(off.neededAction, .turnOn)

        let isOn = paused.replacingOccurrences(of: "\"active\":false", with: "\"active\":true")
        await server.answer("PATCH /v1/webhooks/w5", with: "{\"endpoint\":\(isOn)}")
        let on = try await repo.updateWebhookEndpoint(
            "c1", id: "w5", body: UpdateWebhookEndpointBody(active: true)
        ).endpoint
        XCTAssertNil(on.neededAction)

        let sent = await server.sent
        XCTAssertEqual(
            sent.map(\.body),
            [JSONValue.object(["active": .bool(false)]), JSONValue.object(["active": .bool(true)])]
        )
    }

    func testARefusedAddressIsSaidAtItsFieldAndOtherErrorsAreNot() async throws {
        let server = AnsweringServer([:])
        let repo = repository(server)
        func refusal(_ message: String) async -> String? {
            await server.answer(
                "POST /v1/webhooks", status: 422,
                with: "{\"error\":{\"code\":\"validation_failed\",\"message\":\"\(message)\"}}"
            )
            do {
                _ = try await repo.createWebhookEndpoint(
                    "c1", body: CreateWebhookEndpointBody(url: "https://office.example.com:8443", events: [])
                )
                return "saved"
            } catch {
                return refusedAddressKey(error)
            }
        }
        let port = await refusal("webhooks.urlError.otherPort")
        XCTAssertEqual(port, "webhooks.urlError.otherPort")
        let other = await refusal("A workspace may have at most 10 webhook endpoints.")
        XCTAssertNil(other)
    }

    // MARK: - Pictures

    func testApiKeysInBothThemes() async throws {
        let sixMinutesAgo = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-380))
        let keys = """
        {"cap":10,"live":1,"keys":[{"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0",\
        "scopes":["contacts:read","tasks:read","webhooks:manage"],"last_used_at":"\(sixMinutesAgo)"},\
        {"id":"k2","name":"Old website","token_prefix":"lnx_77ab01ff","scopes":["contacts:read"],\
        "revoked_at":"2026-11-25T15:00:00Z"}]}
        """
        try await picture("api keys", route: "GET /v1/api-keys", answer: keys) { ApiKeysSectionView(scope: $0) }
        for (name, more) in [("opened", ""), ("switched off opened", #","revoked_at":"2026-11-25T15:00:00Z""#)] {
            let json = """
            {"id":"k1","name":"Zapier","token_prefix":"lnx_4f2a91c0","scopes":["contacts:read","tasks:read"]\(more)}
            """
            let key = try JSONDecoder().decode(ApiKey.self, from: Data(json.utf8))
            try await picture("api key \(name)", height: 620) {
                ApiKeySheet(scope: $0, apiKey: key, onSwitchedOff: {})
            }
        }
        try await picture("api keys can't load", route: "GET /v1/api-keys") { ApiKeysSectionView(scope: $0) }
    }

    func testConnectionsInBothThemes() async throws {
        let rows = [accounting, paused, failing, stopped, refused, unused].joined(separator: ",")
        try await picture(
            "connections", route: "GET /v1/webhooks", answer: "{\"cap\":10,\"endpoints\":[\(rows)]}"
        ) { WebhooksSectionView(scope: $0) }
        try await picture(
            "connections none", route: "GET /v1/webhooks", answer: "{\"cap\":10,\"endpoints\":[]}"
        ) { WebhooksSectionView(scope: $0) }
        try await picture("connections can't load", route: "GET /v1/webhooks") { WebhooksSectionView(scope: $0) }
    }

    func testAnOpenedConnectionInBothThemes() async throws {
        let states = [
            ("stopped", stopped), ("refused", refused), ("failing", failing), ("paused", paused),
            ("working", accounting),
        ]
        for (state, json) in states {
            let row = try endpoint(json)
            try await picture("connection \(state)", height: 620) {
                ConnectionSheet(scope: $0, endpoint: row, onChanged: { _ in }, onDone: {}, onNewKey: { _ in })
            }
        }
    }

    func testDeliveriesInBothThemes() async throws {
        let deliveries = """
        {"deliveries":[\
        {"id":"d1","event_type":"message.received","status":"succeeded","attempts":1,"response_status":200,\
        "created_at":"2026-12-02T15:00:00Z"},\
        {"id":"d2","event_type":"task.created","status":"pending","attempts":2,"response_status":500,\
        "created_at":"2026-12-02T14:00:00Z"},\
        {"id":"d3","event_type":"voicemail.received","status":"failed","attempts":8,"response_status":404,\
        "created_at":"2026-12-01T14:00:00Z"},\
        {"id":"d4","event_type":"contact.created","status":"succeeded","attempts":1,"response_status":200,\
        "created_at":"2026-11-30T14:00:00Z"}]}
        """
        let route = "GET /v1/webhooks/w1/deliveries"
        try await picture("connection deliveries", route: route, answer: deliveries) {
            DeliveriesView(scope: $0, endpointId: "w1", isOn: true, onBack: {})
        }
        try await picture("connection deliveries can't load", route: route) {
            DeliveriesView(scope: $0, endpointId: "w1", isOn: true, onBack: {})
        }
    }

    func testFormsInBothThemes() async throws {
        let row = try endpoint(refused)
        try await picture("connection form new") {
            ConnectionForm(scope: $0, endpoint: nil, onSaved: { _ in })
        }
        try await picture("connection form refused address") {
            ConnectionForm(scope: $0, endpoint: row, onBack: {}, onSaved: { _ in })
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
