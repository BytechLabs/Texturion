import SwiftUI
import XCTest

@testable import Loonext

private let askRoute = "POST /v1/lou/ask"
private let settingsRoute = "GET /v1/company/ai-settings"

/// Asking Lou: what is sent, what comes back, where a record opens, and how it looks.
@MainActor
final class LouTabTests: XCTestCase {
    override func setUp() async throws {
        LouTalk.forgetAll()
    }

    override func tearDown() async throws {
        LouTalk.forgetAll()
    }

    private let answer = """
    {"answer":"Two people. Dana Whitcomb owes $450 and Marcus Bell owes $180.","reason":null,"sources":[\
    {"kind":"payment","id":"p1","conversation_id":"c1","message_id":null,"title":"Dana Whitcomb",\
    "text":"Kitchen repaint, deposit","at":"2026-12-19T15:00:00Z","all_day":false,"amount_cents":45000,"currency":"usd"},\
    {"kind":"task","id":"t9","conversation_id":null,"message_id":null,"title":"Repaint the porch",\
    "text":"Marcus Bell, 12 Birch Lane","at":"2027-01-08","all_day":true,"amount_cents":null,"currency":null},\
    {"kind":"conversation","id":"c2","conversation_id":"c2","message_id":"m7","title":"",\
    "text":"I will send the rest on Friday","at":"2020-01-08T15:00:00Z","all_day":false,"amount_cents":null,"currency":null}]}
    """

    private func graph(_ server: AnsweringServer) -> AppGraph {
        AppGraph(sessionStore: signedInStore(), transport: server)
    }

    private func sent(to server: AnsweringServer) async throws -> [LouQuestion] {
        try await server.sent.filter { $0.route == askRoute }.map { sent in
            try JSONDecoder().decode(LouQuestion.self, from: JSONEncoder().encode(sent.body))
        }
    }

    func testAQuestionCarriesTheThreeBeforeIt() async throws {
        let server = AnsweringServer([askRoute: answer])
        let api = graph(server).api
        let talk = LouTalk.of("c1")
        for question in ["one", "two", "three", "four", "five"] {
            await talk.ask(question, through: api)
        }
        let questions = try await sent(to: server)
        XCTAssertEqual(questions.first?.earlier.count, 0)
        XCTAssertEqual(questions.last?.question, "five")
        XCTAssertEqual(questions.last?.earlier.map(\.question), ["two", "three", "four"])
        XCTAssertEqual(talk.turns.count, 5)
        XCTAssertFalse(talk.isWaiting)
    }

    func testAskingAgainReplacesTheFailureAndIsNotItsOwnHistory() async throws {
        let server = AnsweringServer([askRoute: #"{"answer":null,"sources":[],"reason":"model_error"}"#])
        let api = graph(server).api
        let talk = LouTalk.of("c1")
        await talk.ask("Who owes us?", through: api)
        XCTAssertEqual(talk.turns.first?.result?.reason, "model_error")

        await server.answer(askRoute, with: answer)
        await talk.askAgain(try XCTUnwrap(talk.turns.first), through: api)
        XCTAssertEqual(talk.turns.count, 1)
        XCTAssertEqual(talk.turns.first?.result?.sources.count, 3)
        let questions = try await sent(to: server)
        XCTAssertEqual(questions.last?.earlier.count, 0)
    }

    func testNoSignalIsAnAnswerThatCanBeAskedAgain() async {
        let talk = LouTalk.of("c1")
        await talk.ask("Who owes us?", through: graph(AnsweringServer([:])).api)
        XCTAssertEqual(talk.turns.first?.result?.reason, "unavailable")
        XCTAssertTrue(canAskAgain("unavailable"))
        XCTAssertFalse(canAskAgain("over_cap"))
        XCTAssertFalse(canAskAgain("unusable_output"))
    }

    func testTheTalkIsKeptPerWorkspaceAndForgottenAtSignOut() async {
        let server = AnsweringServer([askRoute: answer])
        await LouTalk.of("c1").ask("Who owes us?", through: graph(server).api)
        XCTAssertEqual(LouTalk.of("c1").turns.count, 1)
        XCTAssertTrue(LouTalk.of("c2").turns.isEmpty)
        LouTalk.forgetAll()
        XCTAssertTrue(LouTalk.of("c1").turns.isEmpty)
    }

    func testEveryFailureHasItsOwnWords() {
        for reason in ["disabled", "rate_limited", "over_cap", "subscription_inactive", "unusable_output", "model_error"] {
            let key = askLouFailureKey(reason)
            for locale in [MessageLocale.en, MessageLocale.frCA] {
                XCTAssertNotEqual(AppStrings.translate(locale, key), key, reason)
            }
        }
    }

    private func source(_ kind: String, conversation: String? = nil, message: String? = nil) throws -> LouSource {
        let fields: [String: JSONValue] = [
            "kind": .string(kind), "id": .string("x1"),
            "conversation_id": conversation.map(JSONValue.string) ?? .null,
            "message_id": message.map(JSONValue.string) ?? .null,
        ]
        return try JSONDecoder().decode(LouSource.self, from: JSONEncoder().encode(JSONValue.object(fields)))
    }

    func testARecordOpensWhereItLives() throws {
        let router = AppRouter()
        for kind in ["task", "contact", "call"] {
            try XCTUnwrap(louSourceOpening(source(kind), in: router))()
        }
        XCTAssertEqual(router.openTaskId, "x1")
        XCTAssertEqual(router.openContactId, "x1")
        XCTAssertEqual(router.openCallSessionId, "x1")

        try XCTUnwrap(louSourceOpening(source("quote", conversation: "c2", message: "m7"), in: router))()
        XCTAssertEqual(router.openConversationId, "c2")
        XCTAssertEqual(router.pendingHighlightMessageId, "m7")
        XCTAssertNil(try louSourceOpening(source("file"), in: router))
    }

    func testARowShowsItsAmountOrElseItsDate() throws {
        let sources = try JSONDecoder().decode(LouAnswer.self, from: Data(answer.utf8)).sources
        XCTAssertEqual(sources.count, 3)
        XCTAssertEqual(sourceValue(sources[0], locale: MessageLocale.en)?.visible, "$450")
        XCTAssertEqual(sourceValue(sources[1], locale: MessageLocale.en)?.visible, "Jan 8")
        XCTAssertNotNil(sourceValue(sources[2], locale: MessageLocale.en))
        XCTAssertNil(try sourceValue(source("file"), locale: MessageLocale.en))
    }

    func testTheLouTabInBothThemes() async throws {
        let on = #"{"ask_lou":true}"#
        let failed = #"{"answer":null,"sources":[],"reason":"model_error"}"#
        let cases: [(name: String, settings: String, reply: String?, role: String, locale: String)] = [
            ("ask lou open", on, nil, MemberRole.owner, MessageLocale.en),
            ("ask lou answer", on, answer, MemberRole.owner, MessageLocale.en),
            ("ask lou answer french", on, answer, MemberRole.owner, MessageLocale.frCA),
            ("ask lou failed", on, failed, MemberRole.owner, MessageLocale.en),
            ("ask lou off", #"{"ask_lou":false}"#, nil, MemberRole.owner, MessageLocale.en),
            ("ask lou off member", #"{"ask_lou":false}"#, nil, MemberRole.member, MessageLocale.en),
        ]
        for picture in cases {
            LouTalk.forgetAll()
            if let reply = picture.reply {
                let question = AppStrings.translate(picture.locale, "shell.louAskOwed")
                await LouTalk.of("c1").ask(question, through: graph(AnsweringServer([askRoute: reply])).api)
            }
            let me = Me(
                user_id: "u1", display_name: "Dana Brightside",
                memberships: [
                    Membership(company_id: "c1", name: "Brightside", role: picture.role, subscription_status: "active")
                ],
                email_state: nil, company: nil
            )
            try await keepPictures(picture.name, height: 780, answers: [settingsRoute: picture.settings]) { server in
                LouTab(graph: graph(server), companyId: "c1", me: me)
                    .environment(\.appLocale, picture.locale)
            }
        }
    }
}
