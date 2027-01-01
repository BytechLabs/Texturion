import SwiftUI
import XCTest

@testable import Loonext

/// What Settings > Numbers shows, and what it says about a transfer. Twin of Android's `NumberListTest`.
@MainActor
final class NumbersSectionTests: XCTestCase {
    private let line = "+14165550142"

    // MARK: - Fixtures

    private func decode<Row: Decodable>(_ json: String) throws -> Row {
        try JSONDecoder().decode(Row.self, from: Data(json.utf8))
    }

    private func row(
        _ id: String = "n1",
        status: String = NumberStatus.active,
        source: String? = "provisioned",
        e164: String? = "+14165550142"
    ) -> PhoneNumberSummary {
        PhoneNumberSummary(
            id: id,
            status: status,
            country: "CA",
            number_e164: e164,
            requested_area_code: nil,
            created_at: "2026-01-01T00:00:00Z",
            source: source,
            voice_enabled: nil,
            suspended_at: nil,
            released_at: nil,
            failure_reason: nil,
            provision_attempts: nil,
            retrying: nil
        )
    }

    private func transfer(
        _ status: String = PortStatus.ported,
        messaging: String? = "ported",
        isBlocked: Bool = false,
        switchDate: String? = nil
    ) throws -> PortRequest {
        func quoted(_ value: String?) -> String { value.map { "\"\($0)\"" } ?? "null" }
        return try decode(
            """
            {"id":"p1","phone_e164":"\(line)","country":"CA","status":"\(status)",\
            "messaging_port_status":\(quoted(messaging)),"foc_date":\(quoted(switchDate)),\
            "assignment_blocked":\(isBlocked)}
            """
        )
    }

    private func landline(_ status: String, hasPapers: Bool = false) throws -> TextEnablementOrder {
        try decode(
            """
            {"id":"o1","phone_e164":"\(line)","country":"CA","status":"\(status)",\
            "has_loa":\(hasPapers),"has_bill":\(hasPapers)}
            """
        )
    }

    private func registration(
        campaign: String?, brand: String = RegistrationStatus.approved, deactivatedAt: String? = nil
    ) throws -> RegistrationDetailPair {
        let off = deactivatedAt.map { ",\"deactivated_at\":\"\($0)\"" } ?? ""
        let texts = campaign.map { "{\"kind\":\"campaign\",\"status\":\"\($0)\"\(off)}" } ?? "null"
        return try decode("{\"brand\":{\"kind\":\"brand\",\"status\":\"\(brand)\"},\"campaign\":\(texts)}")
    }

    // MARK: - Which cards there are

    func testAWorkingOrHeldNumberGetsACardHoweverItArrived() {
        let rows = ["provisioned", "ported", "hosted"].flatMap { source in
            [NumberStatus.active, NumberStatus.suspended].map { status in
                row("\(source) \(status)", status: status, source: source)
            }
        }
        XCTAssertEqual(numbersWithCard(rows).map(\.id), rows.map(\.id))
    }

    func testABoughtNumberShowsWhileItIsSetUpAndAfterThatFailed() {
        let rows = [
            row("setting up", status: NumberStatus.provisioning),
            row("failed", status: NumberStatus.provisionFailed),
            row("older server", status: NumberStatus.provisioning, source: nil),
        ]
        XCTAssertEqual(numbersWithCard(rows).map(\.id), ["setting up", "failed", "older server"])
    }

    func testANumberOnItsWayOrGivenUpGetsNone() {
        let rows = [
            row(status: NumberStatus.provisioning, source: "ported", e164: nil),
            row(status: NumberStatus.provisioning, source: "hosted"),
            row(status: NumberStatus.released),
        ]
        XCTAssertTrue(numbersWithCard(rows).isEmpty)
    }

    func testATransferStaysUntilItsNumberCanText() throws {
        let moved = [row(source: "ported")]
        XCTAssertTrue(isTransferOpen(try transfer(PortStatus.inProcess), in: []))
        XCTAssertTrue(isTransferOpen(try transfer(PortStatus.exception), in: []))
        XCTAssertTrue(isTransferOpen(try transfer(messaging: "activating"), in: moved))
        XCTAssertTrue(isTransferOpen(try transfer(isBlocked: true), in: moved))
        XCTAssertFalse(isTransferOpen(try transfer(), in: moved))
        XCTAssertFalse(isTransferOpen(try transfer(messaging: "not_applicable"), in: moved))
    }

    func testACancelledTransferGoesAtOnce() throws {
        XCTAssertFalse(isTransferOpen(try transfer(PortStatus.cancelPending), in: []))
        XCTAssertFalse(isTransferOpen(try transfer(PortStatus.cancelled), in: []))
    }

    func testAFinishedTransferSaysNothingOverANumberOnHoldOrGivenUp() throws {
        let moved = try transfer(messaging: "activating")
        XCTAssertFalse(isTransferOpen(moved, in: [row(status: NumberStatus.suspended, source: "ported")]))
        XCTAssertFalse(isTransferOpen(moved, in: []))
    }

    func testALandlineOrderGoesOnceTextingIsOnOrWasStopped() throws {
        for status in [TextEnablementStatus.pending, TextEnablementStatus.inProgress, TextEnablementStatus.failed] {
            XCTAssertTrue(isLandlineOrderOpen(try landline(status)), status)
        }
        XCTAssertFalse(isLandlineOrderOpen(try landline(TextEnablementStatus.completed)))
        XCTAssertFalse(isLandlineOrderOpen(try landline(TextEnablementStatus.cancelled)))
    }

    func testALandlineAsksForItsPapersUntilBothAreInOrTheCarrierWantsBetterOnes() throws {
        XCTAssertTrue(needsDocuments(try landline(TextEnablementStatus.pending)))
        XCTAssertFalse(needsDocuments(try landline(TextEnablementStatus.pending, hasPapers: true)))
        XCTAssertTrue(needsDocuments(try landline(TextEnablementStatus.actionRequired, hasPapers: true)))
        XCTAssertFalse(needsDocuments(try landline(TextEnablementStatus.inProgress)))
    }

    func testRegistrationIsUnfinishedUntilTheCampaignIsApprovedAndStillOn() throws {
        func isUnfinished(_ pair: RegistrationDetailPair) -> Bool {
            isRegistrationUnfinished(country: "US", usTextingEnabled: false, registration: pair)
        }
        XCTAssertTrue(isUnfinished(try registration(campaign: nil)))
        XCTAssertTrue(isUnfinished(try registration(campaign: RegistrationStatus.pending)))
        XCTAssertTrue(
            isUnfinished(
                try registration(campaign: RegistrationStatus.approved, brand: RegistrationStatus.rejected)
            )
        )
        XCTAssertTrue(
            isUnfinished(
                try registration(campaign: RegistrationStatus.approved, deactivatedAt: "2026-02-01T00:00:00Z")
            )
        )
        XCTAssertFalse(isUnfinished(try registration(campaign: RegistrationStatus.approved)))
    }

    func testACanadianWorkspaceHasNothingToFinishUntilItTurnsUsTextingOn() throws {
        let nothing = try registration(campaign: nil)
        XCTAssertFalse(isRegistrationUnfinished(country: "CA", usTextingEnabled: false, registration: nothing))
        XCTAssertTrue(isRegistrationUnfinished(country: "CA", usTextingEnabled: true, registration: nothing))
    }

    // MARK: - The transfer's steps

    private func states(_ port: PortRequest) -> [PortStepState] { portSteps(port).map(\.state) }

    func testEachStepFinishesInTurn() throws {
        XCTAssertEqual(states(try transfer(PortStatus.draft, messaging: nil)), [.active, .todo, .todo, .todo])
        XCTAssertEqual(states(try transfer(PortStatus.inProcess, messaging: nil)), [.done, .active, .todo, .todo])
        XCTAssertEqual(
            states(try transfer(PortStatus.focDateConfirmed, messaging: nil)), [.done, .done, .active, .todo]
        )
        XCTAssertEqual(states(try transfer(messaging: "activating")), [.done, .done, .done, .active])
        XCTAssertEqual(states(try transfer()), [.done, .done, .done, .done])
    }

    func testTextingIsNotLiveWhileTheOldProviderStillHoldsIt() throws {
        XCTAssertEqual(states(try transfer(isBlocked: true)).last, .active)
    }

    func testNothingIsUnderWayAfterTheCarrierTurnedItBack() throws {
        XCTAssertFalse(states(try transfer(PortStatus.exception, messaging: nil)).contains(.active))
    }

    func testTheSentenceNamesTheDayOfTheSwitch() throws {
        let port = try transfer(
            PortStatus.focDateConfirmed, messaging: nil, switchDate: "2026-12-24T15:00:00+00:00"
        )
        let utc = try XCTUnwrap(TimeZone(identifier: "UTC"))
        XCTAssertTrue(try XCTUnwrap(portStateLine(port, timeZone: utc)).contains("Thursday, December 24"))
        XCTAssertTrue(
            try XCTUnwrap(portStateLine(port, locale: "fr-CA", timeZone: utc)).contains("jeudi 24 décembre")
        )
        XCTAssertEqual(portRowLine(port, timeZone: utc), "Thursday, December 24")
        XCTAssertEqual(portRowLine(port, locale: "fr-CA", timeZone: utc), "Le jeudi 24 décembre")
    }

    func testBeforeAndAfterThatDayTheRowSaysWhatItWaitsFor() throws {
        XCTAssertEqual(portRowLine(try transfer(PortStatus.submitted, messaging: nil)), "Waiting for your current carrier")
        XCTAssertEqual(portRowLine(try transfer(messaging: "activating")), "Turning on texting")
        XCTAssertEqual(portRowLine(try transfer(messaging: "activating"), locale: "fr-CA"), "Activation des textos")
    }

    func testARefusalIsLeftToTheNoticeThatExplainsIt() throws {
        XCTAssertNil(portStateLine(try transfer(PortStatus.exception, messaging: nil)))
    }

    func testEveryOtherStateSaysWhatIsHappening() throws {
        let sentences = try [
            transfer(PortStatus.draft, messaging: nil),
            transfer(PortStatus.submitted, messaging: nil),
            transfer(PortStatus.focDateConfirmed, messaging: nil),
            transfer(messaging: "activating"),
            transfer(messaging: "exception"),
            transfer(isBlocked: true),
        ].compactMap { portStateLine($0) }
        XCTAssertEqual(Set(sentences).count, 6, "each state has its own sentence")
        XCTAssertFalse(sentences.contains { $0.contains("settingsMore.") || $0.contains("{") })
    }

    // MARK: - The screen

    func testTheScreenInBothThemes() async throws {
        try await picture("numbers one", numbers: [number("+14155550100")], height: 900)
        try await picture(
            "numbers in review",
            numbers: [number("+14155550100")],
            registration: #"""
            {"brand":{"kind":"brand","status":"submitted","submitted_at":"2026-12-24T17:00:00Z"},
            "campaign":{"kind":"campaign","status":"draft","allowed_actions":["edit","submit"]}}
            """#,
            height: 900
        )
        try await picture(
            "numbers on their way",
            numbers: [number("+14155550100")],
            ports: """
            {"id":"p1","phone_e164":"+14155550142","country":"US","status":"foc-date-confirmed",\
            "foc_date":"2026-12-29T17:00:00+00:00","allowed_actions":["cancel"]},\
            {"id":"p2","phone_e164":"+14155550143","country":"US","status":"exception",\
            "rejection_reason":"ACCOUNT_NUMBER_MISMATCH","allowed_actions":["edit","fix_and_resubmit","cancel"]}
            """,
            landlines: """
            {"id":"o1","phone_e164":"+14155550177","country":"US","status":"pending",\
            "allowed_actions":["upload_documents","cancel"]}
            """,
            height: 1_900
        )
    }

    func testHowANumberAnswersInBothThemes() async throws {
        try await answering("number answers")
        try await answering("number answers ring open", opened: .ring_strategy)
        try await answering("number answers greeting open", opened: .voicemail_greeting)
    }

    private func answering(_ name: String, opened: NumberSetting? = nil) async throws {
        let company = try workspace()
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        try await keepPictures(
            name,
            height: 1_100,
            answers: [
                "GET /v1/voicemail-greetings": """
                {"data":[{"id":"g1","name":"Weekend greeting","created_at":"2026-09-14T15:00:00Z"}],"next_cursor":null}
                """,
                "GET /v1/numbers/n1/identity": """
                {"label":{"value":"Main office","inherited":false},\
                "voicemail_greeting":{"value":"You've reached the main office. Leave a message.","inherited":false},\
                "away_message":{"value":null,"inherited":true},"mctb_enabled":{"value":true,"inherited":true},\
                "mctb_message":{"value":null,"inherited":true},"timezone":{"value":null,"inherited":true},\
                "business_hours":{"value":null,"inherited":true},"voicemail_greeting_id":{"value":null,"inherited":true},\
                "after_hours_calls":{"value":"voicemail","inherited":false},\
                "after_hours_greeting_id":{"value":null,"inherited":true},\
                "ring_strategy":{"value":"in_turn","inherited":false},"ring_seconds":{"value":25,"inherited":true}}
                """,
            ],
            until: "GET /v1/numbers/n1/identity"
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            NumberIdentitySheet(
                scope: SettingsScope(
                    graph: graph,
                    repo: SettingsRepository(api: graph.api, sessionStore: store),
                    companyId: "c1",
                    me: me,
                    role: "owner",
                    showMessage: { _ in }
                ),
                company: company,
                number: row(e164: "+14155550100"),
                openRow: opened
            )
        }
    }

    private func number(_ e164: String) -> String {
        """
        {"id":"n\(e164)","status":"active","country":"US","number_e164":"\(e164)","source":"provisioned",\
        "has_own_settings":false,"created_at":"2026-01-01T00:00:00Z"}
        """
    }

    private func workspace() throws -> CompanyView {
        try decode(
            """
            {"id":"c1","name":"Brightside Plumbing","country":"US","us_texting_enabled":true,\
            "requested_area_code":"415","timezone":"America/Los_Angeles","subscription_status":"active",\
            "plan":"pro","billing_currency":"usd","billing_writes_enabled":true,\
            "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}
            """
        )
    }

    private func picture(
        _ name: String, numbers: [String], ports: String = "", landlines: String = "",
        registration: String? = nil, height: CGFloat
    ) async throws {
        func page(_ rows: String) -> String { "{\"data\":[\(rows)],\"next_cursor\":null}" }
        let company = try workspace()
        let me = Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        let approved = #""status":"approved","submission_count":1,"approved_at":"2026-09-14T15:00:00Z"}"#
        try await keepPictures(
            name,
            height: height,
            answers: [
                "GET /v1/numbers": page(numbers.joined(separator: ",")),
                "GET /v1/port-requests": page(ports),
                "GET /v1/text-enablements": page(landlines),
                "GET /v1/registration": registration
                    ?? "{\"brand\":{\"kind\":\"brand\",\(approved),\"campaign\":{\"kind\":\"campaign\",\(approved)}",
                "GET /v1/lead-sources": page(""),
            ],
            until: "GET /v1/lead-sources"
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            ScrollView {
                VStack(spacing: 0) {
                    NumbersSectionView(
                        scope: SettingsScope(
                            graph: graph,
                            repo: SettingsRepository(api: graph.api, sessionStore: store),
                            companyId: "c1",
                            me: me,
                            role: "owner",
                            showMessage: { _ in }
                        ),
                        company: company,
                        onRefreshCompany: {},
                        onOpenPlans: {}
                    )
                }
            }
            .background(BrandColor.canvas)
        }
    }
}
