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

    func testTheTasks() async throws {
        for phone in phones {
            try await keepPictures(
                "tasks\(phone.name)", width: phone.width, height: 800, locale: phone.locale, settle: .seconds(2)
            ) { _ in
                A11yTasksSurface()
            }
        }
    }

    func testATaskFromAText() async throws {
        let long = "Hi, our furnace stopped blowing warm air. Can you come look this week? We're at 22 Elm St. Rita Moreau"
        let french = "Bonjour, notre fournaise ne chauffe plus. Pouvez-vous passer cette semaine? On est au 22 rue Elm."
        for (name, words, width, locale) in [
            ("task from text", long, CGFloat(390), MessageLocale.en),
            ("task from short", "No hot water", CGFloat(390), MessageLocale.en),
            ("task from french", french, CGFloat(360), MessageLocale.frCA),
        ] {
            let text = try JSONDecoder().decode(Message.self, from: Data("""
            {"id":"m1","conversation_id":"c1","direction":"inbound","body":"\(words)","created_at":"\(ago(1))"}
            """.utf8))
            try await keepPictures(name, width: width, height: 700, locale: locale, settle: .seconds(1)) { _ in
                A11yNewTaskSurface(source: NewTaskContext.text(text, from: "(613) 555-0177", locale: locale))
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
