import SwiftUI
import UIKit
import XCTest

@testable import Loonext

private let austin = #"{"code":"512","country":"US","region":"Texas"}"#

private struct SentRequest: Sendable {
    let route: String
    let body: JSONValue?
}

private actor SetupServer: HTTPClient {
    private let answers: [String: String]
    private(set) var sent: [SentRequest] = []

    init(_ answers: [String: String]) {
        self.answers = answers
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        let method = request.httpMethod ?? "GET"
        let query = method == "GET" ? "" : url.query.map { "?\($0)" } ?? ""
        let body = try request.httpBody.map { try JSONDecoder().decode(JSONValue.self, from: $0) }
        sent.append(SentRequest(route: "\(method) \(url.path)\(query)", body: body))
        let answer = answers["\(method) \(url.path)"]
        let status = answer == nil ? 404 : 200
        let response = try XCTUnwrap(
            HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)
        )
        return (Data((answer ?? "{}").utf8), response)
    }

    func hasAnswered(_ route: String) -> Bool {
        sent.contains { $0.route == route }
    }
}

/// Setting up a business from sign-in to paid.
@MainActor
final class SetupTests: XCTestCase {
    private let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)

    private func repository(_ server: SetupServer) -> SettingsRepository {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(
            Session(
                accessToken: "token",
                refreshToken: "refresh",
                expiresAt: Date().timeIntervalSince1970 + 3600,
                userId: "u1",
                email: "jo@example.test"
            )
        )
        return SettingsRepository(
            api: ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: server),
            sessionStore: store
        )
    }

    private func company(country: String = "US", areaCode: String = "512", usTexting: Bool = true) -> String {
        """
        {"id":"c1","name":"Harbour Painting","country":"\(country)","us_texting_enabled":\(usTexting),\
        "requested_area_code":"\(areaCode)","timezone":"America/Chicago","subscription_status":"incomplete",\
        "created_at":"2026-12-24T00:00:00Z","updated_at":"2026-12-24T00:00:00Z"}
        """
    }

    private func numbers(_ e164: [String]) -> String {
        let rows = e164.map { #"{"phone_number":"\#($0)","region":"Austin"}"# }.joined(separator: ",")
        return #"{"data":[\#(rows)],"best_effort_exhausted":false,"masked":false}"#
    }

    // MARK: - What is sent

    func testAUsBusinessIsMadeWithItsNumberAndUsTexting() async throws {
        let server = SetupServer(["POST /v1/companies": #"{"id":"c1"}"#])
        let number = NumberPick(country: "US", areaCode: "512", e164: "+15125550101")
        let id = try await repository(server).createCompany(name: "Harbour Painting", number: number, locale: "en")

        XCTAssertEqual(id, "c1")
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["POST /v1/companies"])
        XCTAssertEqual(sent.first?.body, .object([
            "name": .string("Harbour Painting"),
            "country": .string("US"),
            "requested_area_code": .string("512"),
            "chosen_number_e164": .string("+15125550101"),
            "us_texting_enabled": .bool(true),
            "locale": .string("en"),
        ]))
    }

    func testACanadianBusinessSendsAnAreaCodeAndNoUsTexting() async throws {
        let server = SetupServer(["POST /v1/companies": #"{"id":"c1"}"#])
        let number = NumberPick(country: "CA", areaCode: "416")
        _ = try await repository(server).createCompany(name: "Harbour Painting", number: number, locale: "fr-CA")

        let sent = await server.sent
        XCTAssertEqual(sent.first?.body, .object([
            "name": .string("Harbour Painting"),
            "country": .string("CA"),
            "requested_area_code": .string("416"),
            "us_texting_enabled": .bool(false),
            "locale": .string("fr-CA"),
        ]))
    }

    func testChangingAnUnpaidBusinessClearsTheOldNumberAndKeepsCanadianUsTexting() async throws {
        let canadian = company(country: "CA", areaCode: "416")
        let server = SetupServer(["GET /v1/company": canadian, "PATCH /v1/company": canadian])
        let repo = repository(server)
        let before = try await repo.company("c1")
        _ = try await repo.updateUnpaidCompany(
            before, name: "Harbour Painting", number: NumberPick(country: "CA", areaCode: "647")
        )

        let sent = await server.sent
        XCTAssertEqual(sent.last?.body, .object([
            "name": .string("Harbour Painting"),
            "country": .string("CA"),
            "requested_area_code": .string("647"),
            "chosen_number_e164": .null,
            "us_texting_enabled": .bool(true),
        ]))
    }

    func testThePaymentPageLeadsBackToThisApp() async throws {
        let server = SetupServer([
            "POST /v1/billing/checkout": #"{"url":"https://pay.example.test/one","session_id":"cs_1"}"#,
            "POST /v1/billing/confirm-checkout": #"{"confirmed":true}"#,
        ])
        let repo = repository(server)
        let page = try await repo.checkout("c1", plan: "starter", expectedCurrency: "usd")
        let isPaid = try await repo.confirmCheckout("c1", sessionId: page.session_id)

        XCTAssertTrue(isPaid)
        let sent = await server.sent
        XCTAssertEqual(
            sent.map(\.route),
            ["POST /v1/billing/checkout?return_to=ios", "POST /v1/billing/confirm-checkout"]
        )
        XCTAssertEqual(
            sent.first?.body,
            .object(["plan": .string("starter"), "expected_currency": .string("usd")])
        )
        XCTAssertEqual(sent.last?.body, .object(["sessionId": .string("cs_1")]))
    }

    func testThePlanPageLeadsBackToThisApp() async throws {
        let server = SetupServer(["POST /v1/billing/portal": #"{"url":"https://pay.example.test/plan"}"#])
        _ = try await repository(server).billingPortal("c1")

        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["POST /v1/billing/portal?return_to=ios"])
    }

    func testStripeCanOpenTheApp() throws {
        let types = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]])
        let schemes = types.compactMap { $0["CFBundleURLSchemes"] as? [String] }.flatMap { $0 }
        XCTAssertEqual(schemes, ["com.loonext.ios"])
    }

    // MARK: - Pictures

    func testThePagesInBothThemes() async throws {
        DesignFonts.register()
        let invite = Invite(
            id: "i1",
            company_id: "c9",
            email: "jo@example.test",
            role: "member",
            invited_by: "u2",
            expires_at: "",
            accepted_at: nil,
            revoked_at: nil,
            created_at: "2026-12-24T00:00:00Z",
            email_sent: nil,
            company_name: "Cove Electric",
            note: nil
        )
        try await picture("setup invited", WorkspaceSetup(me: me, invites: [invite]), until: nil)
        try await picture("setup business", WorkspaceSetup(me: me), until: "GET /v1/available-numbers")
        try await picture("setup plan", WorkspaceSetup(me: me, companyId: "c1"), until: "GET /v1/port-requests")
    }

    private func picture(_ name: String, _ setup: WorkspaceSetup, until lastRequest: String?) async throws {
        for (theme, scheme, style) in [
            ("light", ColorScheme.light, UIUserInterfaceStyle.light),
            ("dark", ColorScheme.dark, UIUserInterfaceStyle.dark),
        ] {
            let server = SetupServer([
                "GET /v1/area-codes": #"{"data":[\#(austin)]}"#,
                "GET /v1/available-numbers": numbers((1 ... 8).map { "+1512555010\($0)" }),
                "GET /v1/company": company(),
                "GET /v1/billing/checkout-currencies": #"{"starter":"usd","pro":"usd"}"#,
                "GET /v1/port-requests": #"{"data":[]}"#,
            ])
            let page = SetupView(
                repo: repository(server),
                setup: setup,
                onWorkspaceMade: { _ in },
                onJoin: { _, _ in },
                onRecheck: {},
                onSignOut: {}
            )
            .environment(\.appLocale, "en")
            .environment(\.colorScheme, scheme)

            let bounds = CGRect(x: 0, y: 0, width: 390, height: 844)
            let window = UIWindow(frame: bounds)
            window.overrideUserInterfaceStyle = style
            let host = UIHostingController(rootView: page)
            window.rootViewController = host
            window.isHidden = false
            host.view.frame = bounds
            host.view.layoutIfNeeded()

            if let lastRequest {
                var hasLoaded = await server.hasAnswered(lastRequest)
                var waits = 0
                while !hasLoaded, waits < 100 {
                    try await Task.sleep(for: .milliseconds(50))
                    hasLoaded = await server.hasAnswered(lastRequest)
                    waits += 1
                }
                XCTAssertTrue(hasLoaded, "\(name) never asked for \(lastRequest)")
            }
            try await Task.sleep(for: .milliseconds(400))

            let image = UIGraphicsImageRenderer(bounds: bounds).image { _ in
                XCTAssertTrue(host.view.drawHierarchy(in: bounds, afterScreenUpdates: true))
            }
            let attachment = XCTAttachment(image: image)
            attachment.name = "\(name) \(theme)"
            attachment.lifetime = .keepAlways
            add(attachment)
            window.isHidden = true
            window.rootViewController = nil
        }
    }
}
