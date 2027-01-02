import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of the inbox, Tasks, Calls and Settings under the header each really has: in English on an
/// ordinary phone, and in French on the narrowest one.
@MainActor
final class MainScreenPicturesTests: XCTestCase {
    private func ago(_ hours: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(-hours * 3600))
    }

    private func conversation(
        _ id: String, _ name: String?, _ words: String, hours: Double, isUnread: Bool = false, extra: String = ""
    ) -> String {
        let named = name.map { "\"\($0)\"" } ?? "null"
        return """
        {"id":"\(id)","company_id":"co-1","contact_id":"k-\(id)","phone_number_id":"n1","status":"open",
         "is_spam":false,"last_message_at":"\(ago(hours))","created_at":"\(ago(500))","updated_at":"\(ago(hours))",
         "contact":{"id":"k-\(id)","name":\(named),"phone_e164":"+14165550\(id)"},
         "tags":[],"unread":\(isUnread),
         "last_message":{"id":"m-\(id)","direction":"inbound","body":"\(words)","created_at":"\(ago(hours))",
          "has_attachments":false}\(extra)}
        """
    }

    private var answers: [String: String] {
        func page(_ rows: [String]) -> String { #"{"data":[\#(rows.joined(separator: ","))],"next_cursor":null}"# }
        let waiting = """
        {"id":"s1","company_id":"co-1","conversation_id":"134","body":"Reminder: we come by tomorrow at 9.",
         "status":"pending","clock_timezone":"America/Toronto","clock_source":"area_code","send_at":"\(ago(-20))","created_at":"\(ago(2))",
         "conversations":{"contacts":{"name":"Dana Whitcomb","phone_e164":"+14165550134"}}}
        """
        return [
            "GET /v1/conversations": page([
                conversation("134", "Dana Whitcomb", "Can you come by Tuesday to look at the fence?", hours: 0.2, isUnread: true),
                conversation("177", nil, "Hi, do you fix gutters?", hours: 1.5, isUnread: true),
                conversation("120", "Rob Tanner", "Thanks, see you Thursday.", hours: 5, extra: #","assigned_user_id":"u2""#),
                conversation(
                    "143", "Bartholomew Featherstonehaugh", "The gate sticks again.", hours: 30,
                    extra: #","muted":true"#
                ),
                conversation("151", "Marie Tremblay", "Parfait, merci !", hours: 200),
                conversation("162", "Lee Brennan", "Is the quote still good?", hours: 260, isUnread: true),
                conversation("168", "Ada Moss", "We will take the cedar one, the second from the left.", hours: 330),
                conversation("172", "Priya Natarajan", "Thank you!", hours: 420),
            ]),
            "GET /v1/conversations?*pinned=only": page([]),
            "GET /v1/members": A11yFixtureData.body(path: "/v1/members", query: "") ?? "",
            "GET /v1/tasks": A11yFixtureData.body(path: "/v1/tasks", query: "") ?? "",
            "GET /v1/scheduled-messages": #"{"scheduled_messages":[\#(waiting)]}"#,
        ]
    }

    private let phones: [(name: String, width: CGFloat, locale: String)] = [
        ("", 390, MessageLocale.en), (" french", 360, MessageLocale.frCA),
    ]

    private func keepInbox(_ name: String, _ section: ConversationsSection) async throws {
        for phone in phones {
            try await keepPictures(
                name + phone.name, width: phone.width, height: 800, locale: phone.locale,
                answers: answers, settle: .seconds(1)
            ) { server in
                VStack(spacing: 4) {
                    ConversationsSections(selection: .constant(section)).padding(.horizontal, 18)
                    InboxTab(
                        graph: AppGraph(sessionStore: signedInStore(), transport: server),
                        companyId: A11yFixtureData.companyId, me: A11yFixtureData.me(),
                        showsScheduled: section == .scheduled
                    )
                }
                .background(BrandColor.canvas)
            }
        }
    }

    func testTheInbox() async throws {
        try await keepInbox("inbox", .messages)
    }

    func testTheTextsWaitingToGoOut() async throws {
        try await keepInbox("scheduled", .scheduled)
    }

    /// D351: what was written with no signal stands over the list it will be in.
    private func keepWaiting(_ name: String, _ rows: [QueuedSend], screen: @escaping (AppGraph) -> some View) async throws {
        for phone in phones {
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            defer { try? FileManager.default.removeItem(at: folder) }
            let store = Outbox(defaults: try XCTUnwrap(UserDefaults(suiteName: folder.lastPathComponent)), mediaRoot: folder)
            for row in rows { XCTAssertTrue(store.put(row)) }
            try await keepPictures(
                name + phone.name, width: phone.width, height: 800, locale: phone.locale, answers: answers, settle: .seconds(2)
            ) { server in
                screen(AppGraph(sessionStore: signedInStore(), transport: server, outboxStore: store))
                    .background(BrandColor.canvas)
            }
        }
    }

    private func waiting(_ id: String, _ kind: QueuedKind, _ title: String, refusal: String? = nil) -> QueuedSend {
        QueuedSend(
            localId: id, companyId: A11yFixtureData.companyId, conversationId: "",
            body: "Hi Maria, it's Sam from Brightside. I can look at the leak on Tuesday morning.",
            createdAt: ago(1), attempts: 1, lastError: refusal ?? "No signal", blocked: refusal != nil,
            ownerUserId: "u1", kind: kind, title: title
        )
    }

    func testFirstTextsWaitingForASignal() async throws {
        var night = waiting("1", .firstText, "Marie-Christine Thibodeau-Lafleur", refusal: "It's about 10 PM for this customer.")
        night.asksAboutNight = true
        try await keepWaiting("inbox with first texts waiting", [night, waiting("2", .firstText, "(514) 555-0142")]) { graph in
            InboxTab(graph: graph, companyId: A11yFixtureData.companyId, me: A11yFixtureData.me())
        }
    }

    func testNewTasksWaitingForASignal() async throws {
        let rows = [
            waiting("1", .task, "Quote the new boiler", refusal: "You can't add tasks any more."),
            waiting("2", .task, "Order the shower valve"), waiting("3", .task, "Basement job"),
        ]
        try await keepWaiting("tasks with new ones waiting", rows) { graph in
            TasksTab(graph: graph, companyId: A11yFixtureData.companyId, me: A11yFixtureData.me())
        }
    }

    func testTheTasks() async throws {
        for phone in phones {
            try await keepPictures(
                "tasks\(phone.name)", width: phone.width, height: 800, locale: phone.locale, settle: .seconds(2)
            ) { _ in
                A11yTasksSurface()
            }
        }
    }

    /// A customer's words, and the address Lou found in them.
    private struct TextToUse {
        let name: String
        let words: String
        var address = "null"
        var width = CGFloat(390)
        var locale = MessageLocale.en
    }

    private let long = TextToUse(
        name: "text",
        words: """
        Hi, our furnace stopped blowing warm air. Can you come look this week? We're at 22 Elm St. \
        The side door is open after four, and please mind the dog, she is friendly but jumps up at \
        everybody who comes in. Thank you, Rita Moreau
        """,
        address: #"{"street":"22 Elm St","city":"Kingston"}"#
    )
    private let short = TextToUse(name: "short", words: "No hot water")
    private let french = TextToUse(
        name: "french",
        words: "Bonjour, notre fournaise ne chauffe plus. Pouvez-vous passer cette semaine? On est au 22 rue Elm.",
        address: #"{"street":"22 rue Elm","city":"Gatineau"}"#,
        width: 360, locale: MessageLocale.frCA
    )

    private func message(_ text: TextToUse) -> String {
        """
        {"id":"\(text.name)","conversation_id":"c1","direction":"inbound","body":"\(text.words)","created_at":"\(ago(1))"}
        """
    }

    private let nobodyElse = """
    {"data":[{"id":"mem1","user_id":"u1","role":"owner","deactivated_at":null,"created_at":"2026-01-01T00:00:00Z",
    "display_name":"Sam Rivera"}],"next_cursor":null}
    """

    func testATaskFromAText() async throws {
        for text in [long, short, french] {
            let source = NewTaskContext.text(
                try JSONDecoder().decode(Message.self, from: Data(message(text).utf8)),
                from: "(613) 555-0177", locale: text.locale
            )
            try await keepPictures(
                "task from \(text.name)", width: text.width, height: 700, locale: text.locale,
                answers: [
                    "GET /v1/members": nobodyElse,
                    "GET /v1/company/ai-settings": "{}",
                    "POST /v1/tasks/enrich": #"{"address":\#(text.address),"address_provenance":"message"}"#,
                ],
                // What Lou read is kept for the next time, so the dark one doesn't ask again.
                until: "GET /v1/company/ai-settings", settle: .seconds(1)
            ) { server in
                NewTaskSheet(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "c1",
                    source: source, onCreated: { _ in }
                )
            }
        }
    }

    /// Its page afterwards. A short text is the whole name, so it isn't there a second time.
    func testThePageOfATaskFromAText() async throws {
        for text in [long, short, french] {
            let route = "GET /v1/tasks/t1"
            let nothing = #"{"data":[],"next_cursor":null}"#
            let task = """
            {"id":"t1","company_id":"co-1","number":12,"title":"\(TaskName.fromText(text.words))","description":"",
            "created_by_user_id":"u1","created_at":"\(ago(1))","updated_at":"\(ago(1))","done":false,"status":"open",
            "allowed_actions":["complete","trash"],"assignee_ids":["u1"],"conversation_id":"c1","message_id":"\(text.name)",
            "contact":{"id":"k1","name":"Rita Moreau"},"source":{"kind":"message","id":"\(text.name)"},
            "source_message":\(message(text))}
            """
            try await keepPictures(
                "page of task from \(text.name)", width: text.width, height: 700, locale: text.locale,
                answers: [
                    route: task, "\(route)/links": nothing, "\(route)/activity": nothing,
                    "\(route)/record-activity": nothing, "GET /v1/members": nobodyElse, "GET /v1/tags": nothing,
                ],
                until: route, settle: .seconds(1)
            ) { server in
                NavigationStack {
                    TaskDetailView(
                        graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "co-1",
                        me: A11yFixtureData.me(), taskId: "t1", onOpenConversation: { _, _ in }
                    )
                }
            }
        }
    }

    func testTheCalls() async throws {
        for phone in phones {
            try await keepPictures(
                "calls\(phone.name)", width: phone.width, height: 800, locale: phone.locale
            ) { _ in
                callLogFixture()
            }
        }
    }

    func testTheSettings() async throws {
        for phone in phones {
            try await keepPictures(
                "settings\(phone.name)", width: phone.width, height: 1500, locale: phone.locale
            ) { _ in
                settingsIndexFixture()
            }
        }
    }

    func testTheOfferToTextMissedCallersBack() async throws {
        let company = try XCTUnwrap(A11yFixtureData.me().company)
        for phone in phones {
            try await keepPictures(
                "calls text back\(phone.name)", width: phone.width, height: 800, locale: phone.locale
            ) { _ in
                callLogFixture(showsTextBackOffer: true)
            }
            try await keepPictures(
                "calls text back sheet\(phone.name)", width: phone.width, height: 440, locale: phone.locale
            ) { server in
                let store = signedInStore()
                TextBackSheet(
                    repo: SettingsRepository(
                        api: AppGraph(sessionStore: store, transport: server).api, sessionStore: store
                    ),
                    company: company, onTurnedOn: {}, onDismiss: {}
                )
            }
        }
        try await keepPictures(
            "calls text back large text french", width: 360, height: 800, locale: MessageLocale.frCA
        ) { _ in
            callLogFixture(showsTextBackOffer: true).environment(\.dynamicTypeSize, .accessibility3)
        }
    }
}
