import SwiftUI
import XCTest

@testable import Loonext

private let austin = #"{"code":"512","country":"US","region":"Texas"}"#

/// Setting up a business from sign-in to paid.
@MainActor
final class SetupTests: XCTestCase {
    private let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)

    private func repository(_ server: AnsweringServer) -> SettingsRepository {
        let store = signedInStore()
        return SettingsRepository(
            api: ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: server),
            sessionStore: store
        )
    }

    private func port(actions: String = #""edit","cancel""#) -> String {
        """
        {"id":"p1","phone_e164":"+15125550177","country":"US","status":"draft","allowed_actions":[\(actions)]}
        """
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

    func testReopeningAsksForThatWorkspaceAndSaysWhetherItsPlanRuns() async throws {
        let server = AnsweringServer(["POST /v1/company/reopen": #"{"plan_running":false}"#])
        let graph = AppGraph(sessionStore: signedInStore(), transport: server)
        let reopened = try await graph.meApi.reopenWorkspace("c1")

        XCTAssertFalse(reopened.plan_running)
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["POST /v1/company/reopen"])
    }

    func testAnAnswerWithoutClosedWorkspacesStillReads() throws {
        let answer = #"{"user_id":"u1","display_name":"Jo Painter","memberships":[]}"#
        let me = try JSONDecoder().decode(Me.self, from: Data(answer.utf8))
        XCTAssertTrue(me.closed_workspaces.isEmpty)
        XCTAssertTrue(me.locked_workspaces.isEmpty)
    }

    func testAUsBusinessIsMadeWithItsNumberAndUsTexting() async throws {
        let server = AnsweringServer(["POST /v1/companies": #"{"id":"c1"}"#])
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
        let server = AnsweringServer(["POST /v1/companies": #"{"id":"c1"}"#])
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
        let server = AnsweringServer(["GET /v1/company": canadian, "PATCH /v1/company": canadian])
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

    func testAMovedNumberSendsItsDetailsAndTheDayAskedFor() {
        var form = PortForm(entityName: "Harbour Painting", authPersonName: "Jo Painter")
        XCTAssertFalse(form.hasAccount())
        form.accountNumber = "778812"
        XCTAssertTrue(form.hasAccount())
        XCTAssertFalse(form.hasPin())
        form.pinPasscode = "4021"
        XCTAssertFalse(form.hasAddress)
        form.street = "14 Birch Lane"
        form.locality = "Austin"
        form.adminArea = "TX"
        form.postalCode = "78701"
        XCTAssertTrue(form.isComplete(asksForPin: true))

        let body = form.createBody(
            e164: "+15125550177", wireless: true, wantsBridgeNumber: true, day: "2027-01-12"
        )
        XCTAssertEqual(body, .object([
            "entity_name": .string("Harbour Painting"),
            "auth_person_name": .string("Jo Painter"),
            "account_number": .string("778812"),
            "pin_passcode": .string("4021"),
            "service_street": .string("14 Birch Lane"),
            "service_locality": .string("Austin"),
            "service_admin_area": .string("TX"),
            "service_postal_code": .string("78701"),
            "phone_e164": .string("+15125550177"),
            "wants_bridge_number": .bool(true),
            "foc_datetime_requested": .string("2027-01-12T12:00:00.000Z"),
        ]))
    }

    func testThePaymentPageLeadsBackToThisApp() async throws {
        let server = AnsweringServer([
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
        let server = AnsweringServer(["POST /v1/billing/portal": #"{"url":"https://pay.example.test/plan"}"#])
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
        var refused = WorkspaceSetup(me: me, invites: [invite])
        refused.failure = "This invite has expired or was already used. Ask your team for a new one."
        refused.isInviteRefused = true
        try await picture("setup invite refused", refused, until: nil)
        let closed = ClosedWorkspace(
            company_id: "c8",
            name: "Harbour Painting",
            role: MemberRole.owner,
            erased_on: "2027-01-23T18:00:00Z",
            plan_renews_on: "2027-01-08T18:00:00Z"
        )
        let owner = Me(
            user_id: "u1", display_name: "Jo Painter", memberships: [], closed_workspaces: [closed],
            email_state: nil, company: nil
        )
        try await picture("setup closed", WorkspaceSetup(me: owner), until: nil)
        let lockedOut = Me(
            user_id: "u1", display_name: "Jo Painter", memberships: [],
            locked_workspaces: [LockedWorkspace(company_id: "c9", name: "Cedar Plumbing")],
            email_state: nil, company: nil
        )
        try await picture("setup locked", WorkspaceSetup(me: lockedOut), until: nil)
        try await picture("setup name", WorkspaceSetup(me: me), until: nil)
        try await picture("setup plan", WorkspaceSetup(me: me, companyId: "c1"), until: "GET /v1/port-requests")
    }

    func testThePlanOfACanadianBusinessAndOfANumberOnItsWay() async throws {
        let setup = WorkspaceSetup(me: me, companyId: "c1")
        try await picture("setup plan canada", setup, until: "GET /v1/port-requests", answers: [
            "GET /v1/company": company(country: "CA", areaCode: "416", usTexting: false),
            "GET /v1/billing/checkout-currencies": #"{"starter":"cad","pro":"cad"}"#,
        ])
        try await picture("setup plan moving", setup, until: "GET /v1/port-requests", answers: [
            "GET /v1/port-requests": #"{"data":[\#(port())]}"#,
        ])
    }

    func testTheMovePagesInBothThemes() async throws {
        let company = try JSONDecoder().decode(CompanyView.self, from: Data(company().utf8))
        let check = try JSONDecoder().decode(
            PortabilityCheck.self,
            from: Data(#"{"portable":true,"country":"US","is_wireless":true,"messaging_capable":true}"#.utf8)
        )
        let pages: [(String, MovePage)] = [("carrier", .carrier), ("address", .address), ("timing", .timing)]
        for (name, page) in pages {
            try await keepPictures("setup move \(name)", height: 844) { server in
                MoveNumberStep(
                    repo: repository(server),
                    moving: MovingNumber(e164: "+15125550177", check: check),
                    company: company,
                    authorizedPerson: "Jo Painter",
                    startsAt: page,
                    onBack: {},
                    onBeforeSave: {},
                    onDone: {},
                    onSignOut: {}
                )
            }
        }
    }

    func testTheNumberPagesInBothThemes() async throws {
        try await keepPictures(
            "setup number",
            height: 844,
            answers: [
                "GET /v1/area-codes": #"{"data":[\#(austin)]}"#,
                "GET /v1/available-numbers": numbers((1 ... 8).map { "+1512555010\($0)" }),
            ],
            until: "GET /v1/available-numbers"
        ) { server in
            NumberStep(
                repo: repository(server),
                pick: .constant(NumberPick(country: "US", areaCode: "512", e164: "+15125550101")),
                onContinue: { _ in },
                onUseOwn: {},
                onBack: {},
                onSignOut: {}
            )
        }
        try await keepPictures("setup own number", height: 844) { server in
            OwnNumberStep(
                repo: repository(server),
                number: .constant("(512) 555-0177"),
                onMove: { _, _ in throw URLError(.badServerResponse) },
                onBack: {},
                onSignOut: {}
            )
        }
        try await keepPictures("setup own number refused", height: 844) { server in
            OwnNumberStep(
                repo: repository(server),
                number: .constant("(512) 555-0177"),
                onMove: { _, _ in throw URLError(.badServerResponse) },
                onBack: {},
                onSignOut: {},
                refusal: "We can't transfer this number: This number's carrier doesn't release numbers."
            )
        }
    }

    private func picture(
        _ name: String, _ setup: WorkspaceSetup, until lastRequest: String?, answers: [String: String] = [:]
    ) async throws {
        try await keepPictures(
            name,
            height: 844,
            answers: [
                "GET /v1/area-codes": #"{"data":[\#(austin)]}"#,
                "GET /v1/available-numbers": numbers((1 ... 8).map { "+1512555010\($0)" }),
                "GET /v1/company": company(),
                "GET /v1/billing/checkout-currencies": #"{"starter":"usd","pro":"usd"}"#,
                "GET /v1/port-requests": #"{"data":[]}"#,
            ].merging(answers) { $1 },
            until: lastRequest
        ) { server in
            SetupView(
                repo: repository(server),
                setup: setup,
                onWorkspaceMade: { _ in },
                onJoin: { _, _ in },
                onReopen: { _ in },
                onRecheck: {},
                onSignOut: {}
            )
        }
    }
}
