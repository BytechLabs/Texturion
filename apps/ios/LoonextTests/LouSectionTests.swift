import SwiftUI
import XCTest

@testable import Loonext

/// The Lou page: what each switch changes, what is sent, and how it looks.
@MainActor
final class LouSectionTests: XCTestCase {
    private func turned(
        _ key: String, _ on: Bool, from settings: CompanyAiSettings
    ) throws -> CompanyAiSettings {
        var changed = settings
        try XCTUnwrap(louSkills[key]).turn(&changed, on)
        return changed
    }

    private func isOn(_ key: String, _ settings: CompanyAiSettings) throws -> Bool {
        try XCTUnwrap(louSkills[key]).isOn(settings)
    }

    private let allOn = CompanyAiSettings(
        enrich_task_address: true, enrich_task_due: true, voicemail_intake: true
    )

    func testEverySwitchTurnsItsOwnSkillOffAndOn() throws {
        for key in louSkills.keys {
            let off = try turned(key, false, from: allOn)
            XCTAssertFalse(try isOn(key, off), key)
            XCTAssertTrue(try isOn(key, turned(key, true, from: off)), key)
        }
    }

    func testReadingAVoicemailNeedsItWrittenOut() throws {
        let off = try turned("voicemail_transcript", false, from: allOn)
        XCTAssertFalse(try isOn("voicemail_intake", off))
        let on = try turned("voicemail_intake", true, from: off)
        XCTAssertTrue(on.transcribe_voicemail)
    }

    func testSomebodyWhoCannotChangeThemSeesOnlyWhatIsOn() throws {
        let some = try turned("voicemail_intake", false, from: turned("suggest_reply", false, from: allOn))
        XCTAssertEqual(louRowsShown(some, canEdit: true).map(\.key).count, louSkills.count)
        XCTAssertEqual(
            louRowsShown(some, canEdit: false).map(\.key),
            ["thread_summary", "enrich", "voicemail_transcript", "call_wrapup"]
        )
    }

    func testASwitchSendsEverySettingAndLeavesTheDescriptionAlone() async throws {
        let route = "PATCH /v1/company/ai-settings"
        let server = AnsweringServer([route: "{}"])
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        let repo = SettingsRepository(api: graph.api, sessionStore: store)

        try await repo.updateAiSettings("c1", turned("call_wrapup", false, from: allOn))
        try await repo.updateAiSettings("c1", allOn, businessDescription: "")

        let switches = [
            "enrich_task_address", "enrich_task_due", "suggest_replies", "transcribe_voicemail",
            "voicemail_intake", "summarize_threads",
        ]
        var expected = Dictionary(uniqueKeysWithValues: switches.map { ($0, JSONValue.bool(true)) })
        expected["call_wrapup"] = .bool(false)
        let sent = await server.sent.filter { $0.route == route }
        XCTAssertEqual(sent.first?.body, .object(expected))
        expected["call_wrapup"] = .bool(true)
        expected["business_description"] = .string("")
        XCTAssertEqual(sent.last?.body, .object(expected))
    }

    func testTheLouPageInBothThemes() async throws {
        for (name, role, locale) in [
            ("lou", MemberRole.owner, MessageLocale.en),
            ("lou french", MemberRole.owner, MessageLocale.frCA),
            ("lou member", MemberRole.member, MessageLocale.en),
        ] {
            let answers = [
                "GET /v1/company/ai-settings": """
                {"enrich_task_address":true,"enrich_task_due":true,"suggest_replies":true,"summarize_threads":true,\
                "transcribe_voicemail":true,"voicemail_intake":false,"call_wrapup":true,\
                "business_description":"We fix and replace plumbing in homes around Toronto."}
                """,
                "GET /v1/usage": """
                {"ai":[{"key":"suggest_reply","label":"drafted replies","used":172,"cap":200,"enabled":true},\
                {"key":"enrich","label":"tasks filled in","used":14,"cap":300,"enabled":true}]}
                """,
            ]
            let me = Me(
                user_id: "u1", display_name: "Dana Brightside",
                memberships: [
                    Membership(company_id: "c1", name: "Brightside", role: role, subscription_status: "active")
                ],
                email_state: nil, company: nil
            )
            try await keepPictures(
                name, height: 1000, answers: answers, until: "GET /v1/company/ai-settings"
            ) { server in
                LouTab(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "c1", me: me
                )
                .environment(\.appLocale, locale)
            }
        }
    }
}
