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

    private func row(
        _ kind: String, _ id: String, _ title: String, _ text: String = "", at: String = "2026-12-19T15:00:00Z",
        cents: Int? = nil, state: String? = nil, message: String? = nil, ours: Bool = false, hourOnly: Bool = false
    ) -> JSONValue {
        .object([
            "kind": .string(kind), "id": .string(id), "title": .string(title), "text": .string(text),
            "conversation_id": .string("c1"), "message_id": message.map(JSONValue.string) ?? .null,
            "from_crew": .bool(ours), "at": .string(at), "all_day": .bool(at.count == 10), "hour_only": .bool(hourOnly),
            "amount_cents": cents.map { .number(Double($0)) } ?? .null,
            "currency": cents == nil ? .null : .string("usd"), "state": state.map(JSONValue.string) ?? .null,
        ])
    }

    private func reply(_ answer: String, _ rows: [JSONValue]) -> String {
        let body = JSONValue.object(["answer": .string(answer), "sources": .array(rows), "reason": .null])
        guard let data = try? JSONEncoder().encode(body) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    private var answer: String {
        reply("Two customers owe you $630 in total.", [
            row("payment", "p1", "Dana Whitcomb", "Kitchen repaint, second half", cents: 45_000),
            row("payment", "p2", "Marcus Bell", "Porch steps", cents: 18_000),
        ])
    }

    private var frenchAnswer: String {
        reply("Deux clients vous doivent 630 $ au total.", [
            row("payment", "p1", "Dana Whitcomb", "Peinture de la cuisine, deuxième moitié", cents: 45_000),
            row("payment", "p2", "Marcus Bell", "Marches du balcon", cents: 18_000),
        ])
    }

    private var story: String {
        reply("Dana agreed to $900 for the kitchen, half up front and half at the end. The first half is paid.", [
            row("quote", "q1", "Kitchen repaint", cents: 90_000, state: "accepted"),
            row("payment", "p0", "Kitchen repaint, first half", cents: 45_000, state: "paid"),
            row("conversation", "c1", "Dana Whitcomb", "Half up front, and half when it is done?",
                at: "2026-12-10T15:00:00Z", message: "m7", ours: true),
        ])
    }

    private var trouble: String {
        reply("Dana turned down the porch, and buying the primer is late.", [
            row("quote", "q2", "Porch steps", cents: 60_000, state: "declined"),
            row("task", "t7", "Buy the primer", at: "2026-12-21", state: "late"),
            row("conversation", "c4", "Dana Whitcomb", "The porch is too much for me.", at: "2026-12-18T15:00:00Z"),
        ])
    }

    private var booked: String {
        let visits = [
            ("Repaint the kitchen", "Dana Whitcomb"), ("Sand the porch steps", "Marcus Bell"),
            ("Look at the ceiling", "Priya Nair"), ("Second coat in the hall", "Tom Walsh"),
            ("Pick up the scaffolding", ""), ("Price the garage door", "Ola Berg"),
        ]
        return reply("Six tasks are booked on Friday.", visits.enumerated().map { index, visit in
            row("task", "b\(index)", visit.0, visit.1, at: "2027-01-08T\(14 + index):00:00Z", hourOnly: true)
        })
    }

    /// The signs and kinds the other pictures don't have.
    private var otherSigns: String {
        reply("Here is the rest.", [
            row("payment", "p5", "Sample colours", cents: 4_000, state: "refunded"),
            row("task", "t8", "Wash the rollers", at: "2026-12-21", state: "done"),
            row("note", "c1", "Dana Whitcomb", "Ask again in spring"),
            row("photo", "f1", ""),
        ])
    }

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
        XCTAssertEqual(talk.turns.first?.result?.sources.count, 2)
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
        let sources = try JSONDecoder().decode(LouAnswer.self, from: Data(story.utf8)).sources
        XCTAssertEqual(sources.map(\.state), ["accepted", "paid", nil])
        XCTAssertEqual(sources.map(\.from_crew), [false, false, true])
        XCTAssertEqual(sourceValue(sources[1], locale: MessageLocale.en)?.visible, "$450")
        XCTAssertNotNil(sourceValue(sources[2], locale: MessageLocale.en))
        let late = try JSONDecoder().decode(LouAnswer.self, from: Data(trouble.utf8)).sources[1]
        XCTAssertEqual(sourceValue(late, locale: MessageLocale.en)?.visible, "Dec 21")
        let visit = try JSONDecoder().decode(LouAnswer.self, from: Data(booked.utf8)).sources[0]
        XCTAssertEqual(
            sourceValue(visit, locale: MessageLocale.en, timeZone: try XCTUnwrap(TimeZone(identifier: "UTC")))?
                .visible.replacingOccurrences(of: "\u{202F}", with: " "),
            "2:00 PM"
        )
        XCTAssertNil(try sourceValue(source("file"), locale: MessageLocale.en))
    }

    func testTheLouTabInBothThemes() async throws {
        let on = #"{"ask_lou":true}"#
        let failed = #"{"answer":null,"sources":[],"reason":"model_error"}"#
        let cases: [(name: String, settings: String, reply: String?, role: String, locale: String)] = [
            ("ask lou open", on, nil, MemberRole.owner, MessageLocale.en),
            ("ask lou answer", on, answer, MemberRole.owner, MessageLocale.en),
            ("ask lou story", on, story, MemberRole.owner, MessageLocale.en),
            ("ask lou trouble", on, trouble, MemberRole.owner, MessageLocale.en),
            ("ask lou list", on, booked, MemberRole.owner, MessageLocale.en),
            ("ask lou other signs", on, otherSigns, MemberRole.owner, MessageLocale.en),
            ("ask lou answer french", on, frenchAnswer, MemberRole.owner, MessageLocale.frCA),
            ("ask lou failed", on, failed, MemberRole.owner, MessageLocale.en),
            ("ask lou off", #"{"ask_lou":false}"#, nil, MemberRole.owner, MessageLocale.en),
            ("ask lou off member", #"{"ask_lou":false}"#, nil, MemberRole.member, MessageLocale.en),
        ]
        for picture in cases {
            LouTalk.forgetAll()
            if let reply = picture.reply {
                let question = ["ask lou story", "ask lou trouble", "ask lou other signs"].contains(picture.name)
                    ? "How is it going with Dana?" : AppStrings.translate(picture.locale, "shell.louAskOwed")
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
