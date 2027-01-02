import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class AutomaticTextsSectionTests: XCTestCase {
    private static let reminderRules = """
    {"rules":[{"id":"r1","position":0,"offset_minutes":1440,
    "body":"Reminder: {business_name} is coming {job_day} at {job_time}.","enabled":true},
    {"id":"r2","position":1,"offset_minutes":120,
    "body":"{business_name} will be there soon.","enabled":false}],
    "suggested":[],"cap":2}
    """

    private func company(_ extra: String = "", isOn: Bool = true) throws -> CompanyView {
        let json = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "business_hours":{"mon":{"open":"08:00","close":"17:00"}},
        "mctb_enabled":\(isOn),"away_enabled":\(isOn),"away_message":"Back at eight.",
        "emergency_effective_keywords":["URGENT","SOS"],
        "front_desk_enabled":\(isOn),"front_desk_effective_questions":[
        {"kind":"address","text":"What's the address?"},
        {"kind":"photo","text":"Could you send a photo of what needs doing?"}],
        "front_desk_default_texts":{"name":"What's your name?","other":""},
        "front_desk_thanks":"Thanks. Harbour Painting will get back to you.",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"\(extra)}
        """
        return try JSONDecoder().decode(CompanyView.self, from: Data(json.utf8))
    }

    private func scope(_ server: AnsweringServer) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil),
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }

    func testWhatCanBeAskedAndAdded() throws {
        let address = AskedQuestion(kind: "address", text: "Where?")
        let own = AskedQuestion(kind: "other", text: " ")
        XCTAssertEqual(addableQuestions([address]), ["photo", "name", "other"])
        XCTAssertEqual(addableQuestions([address, own]), ["photo", "name", "other"])
        XCTAssertEqual(addableQuestions([address, own, own]), [])
        XCTAssertEqual(writtenQuestions([AskedQuestion(kind: "address", text: " Where? "), own]), [address])
        XCTAssertEqual(try company().front_desk_effective_questions?.map(\.kind), ["address", "photo"])
    }

    func testThePagesInBothThemes() async throws {
        try await keepPage("automatic texts", height: 900, company())
        // A new workspace: the crew is alerted, and nothing goes to a customer by itself.
        try await keepPage(
            "automatic texts at the start", height: 1100, company(isOn: false), open: "emergency-words",
            rules: #"{"rules":[],"suggested":[],"cap":2}"#
        )
        try await keepPage("automatic texts one open", height: 1300, company(), open: "missed-call-text-back")
        try await keepPage("automatic texts questions open", height: 1400, company(), open: "front-desk")
        try await keepPage(
            "automatic texts more", height: 1700, company(#","hold_rating_ask_on_reply":false"#)
        )
        let open = try company()
        let around = { (hours: Double) in
            ISO8601DateFormatter().string(from: Date().addingTimeInterval(hours * 60 * 60))
        }
        let answers = [
            "GET /v1/members": """
            {"data":[{"id":"m1","user_id":"u1","role":"owner","display_name":"Jo Painter",
            "created_at":"2026-01-01T00:00:00Z"},{"id":"m2","user_id":"u2","role":"member",
            "display_name":"Sam Rivera","created_at":"2026-01-01T00:00:00Z"}]}
            """,
            "GET /v1/on-call": """
            {"data":[{"id":"s1","user_id":"u2","starts_at":"\(around(-2))","ends_at":"\(around(10))"},
            {"id":"s2","user_id":"u1","starts_at":"\(around(48))","ends_at":"\(around(60))"}]}
            """,
        ]
        try await keepPictures(
            "business hours", height: 1200, answers: answers, until: "GET /v1/on-call"
        ) { server in
            page { HoursSectionView(scope: scope(server), company: open, onCompanyUpdated: { _ in }) }
        }
    }

    private func keepPage(
        _ name: String, height: CGFloat, _ company: CompanyView, open anchor: String? = nil,
        rules: String = reminderRules
    ) async throws {
        try await keepPictures(
            name,
            height: height,
            answers: ["GET /v1/appointment-reminders": rules],
            until: "GET /v1/appointment-reminders"
        ) { server in
            page {
                AutomaticTextsSectionView(
                    scope: scope(server), company: company, onCompanyUpdated: { _ in }, onOpenHours: {}
                )
                .environment(\.settingsAnchor, anchor)
            }
        }
    }

    private func page<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
        .background(BrandColor.canvas)
    }
}
