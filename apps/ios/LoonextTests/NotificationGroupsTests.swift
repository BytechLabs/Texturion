import SwiftUI
import XCTest

@testable import Loonext

/// The texts of one conversation on one day are one row. Same cases as the website's.
@MainActor
final class NotificationGroupsTests: XCTestCase {
    private func item(
        _ id: String,
        _ at: String,
        type: String = NotificationType.inboundMessage,
        thread: String? = "thread-1",
        unread: Bool = false
    ) -> NotificationItem {
        NotificationItem(
            id: id, type: type, conversation_id: thread, message_id: "m-\(id)", task_id: nil,
            contact: nil, created_at: at, unread: unread
        )
    }

    private func calendar(_ zone: String) throws -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: zone))
        return calendar
    }

    /// Each row as "newest id x how many".
    private func shape(_ items: [NotificationItem], _ zone: String = "UTC") throws -> [String] {
        groupNotifications(items, calendar: try calendar(zone)).map { "\($0.newest.id)x\($0.count)" }
    }

    func testAConversationsTextsOfOneDayAreOneRowWhereTheNewestWas() throws {
        XCTAssertEqual(
            try shape([
                item("a", "2026-03-10T15:00:00Z", type: NotificationType.missedCall),
                item("b", "2026-03-10T14:00:00Z"),
                item("c", "2026-03-10T13:00:00Z", thread: "thread-2"),
                item("d", "2026-03-10T12:00:00Z"),
                item("e", "2026-03-10T11:00:00Z"),
            ]),
            ["ax1", "bx3", "cx1"]
        )
    }

    func testOnlyTextsAreGrouped() throws {
        XCTAssertEqual(
            try shape([
                item("a", "2026-03-10T15:00:00Z", type: NotificationType.missedCall),
                item("b", "2026-03-10T14:00:00Z", type: NotificationType.missedCall),
                item("c", "2026-03-10T13:00:00Z", type: NotificationType.mention),
            ]),
            ["ax1", "bx1", "cx1"]
        )
    }

    func testTextsWithoutAConversationStayApart() throws {
        XCTAssertEqual(
            try shape([
                item("a", "2026-03-10T15:00:00Z", thread: nil),
                item("b", "2026-03-10T14:00:00Z", thread: nil),
            ]),
            ["ax1", "bx1"]
        )
    }

    func testTheDayIsTheReadersOwn() throws {
        // 11:30 PM and 12:30 AM in Toronto, and the same day in UTC.
        let texts = [item("a", "2026-03-10T04:30:00Z"), item("b", "2026-03-10T03:30:00Z")]
        XCTAssertEqual(try shape(texts), ["ax2"])
        XCTAssertEqual(try shape(texts, "America/Toronto"), ["ax1", "bx1"])
    }

    func testARowIsUnreadWhileAnyTextIsAndHandsBackOnlyThose() throws {
        let rows = groupNotifications(
            [
                item("a", "2026-03-10T15:00:00Z"),
                item("b", "2026-03-10T14:00:00Z", unread: true),
                item("c", "2026-03-10T13:00:00Z", unread: true),
            ],
            calendar: try calendar("UTC")
        )
        XCTAssertEqual(rows.map { $0.unread.map(\.id) }, [["b", "c"]])
    }

    func testPressingARowMarksEveryTextItStandsForRead() async throws {
        let server = AnsweringServer([
            "GET /v1/notifications": Self.feed,
            "GET /v1/notifications/unread-count": #"{"count":3}"#,
            "POST /v1/notifications/n1/read": #"{"newly_read":true}"#,
            "POST /v1/notifications/n2/read": #"{"newly_read":true}"#,
        ])
        let graph = AppGraph(sessionStore: signedInStore(), transport: server)
        let model = NotificationsFeedModel(api: NotificationsFeedApi(api: graph.api), companyId: "groups-1")
        await model.refresh()
        let first = try XCTUnwrap(groupNotifications(model.items).first)
        XCTAssertEqual(first.count, 2)

        model.markRead(first.unread)

        XCTAssertEqual(model.unreadCount, 1)
        XCTAssertEqual(model.items.filter(\.unread).map(\.id), ["n3"])
        var waits = 0
        while await !server.hasAnswered("POST /v1/notifications/n2/read"), waits < 100 {
            try await Task.sleep(for: .milliseconds(20))
            waits += 1
        }
        let sent = await server.sent.map(\.route).filter { $0.hasPrefix("POST") }
        XCTAssertEqual(sent, ["POST /v1/notifications/n1/read", "POST /v1/notifications/n2/read"])
    }

    func testTheListInBothThemes() async throws {
        try await keepList("notifications")
        try await keepList("notifications french", locale: MessageLocale.frCA)
        try await keepList("notifications in large text", size: .accessibility2)
    }

    func testTheListWhileAlertsArePausedInBothThemes() async throws {
        let midnight = ISO8601DateFormatter().string(
            from: Calendar.current.startOfDay(for: Date(timeIntervalSinceNow: 86_400))
        )
        for (name, isPushPaused, locale) in [
            ("notifications paused", true, MessageLocale.en),
            ("notifications paused french", true, MessageLocale.frCA),
            ("notifications emails paused", false, MessageLocale.en),
        ] {
            let pause = #","alert_pause":{"email_paused":true,"push_paused":\#(isPushPaused),"resets_at":"\#(midnight)"}"#
            try await keepList(name, pause: pause, locale: locale)
        }
    }

    private func keepList(
        _ name: String, pause: String = "", locale: String = MessageLocale.en, size: DynamicTypeSize = .large
    ) async throws {
        try await keepPictures(
            name, height: 620, locale: locale,
            answers: [
                "GET /v1/notifications": Self.feed,
                "GET /v1/notifications/unread-count": #"{"count":3\#(pause)}"#,
            ],
            until: "GET /v1/notifications/unread-count"
        ) { server in
            NotificationsView(
                graph: AppGraph(sessionStore: signedInStore(), transport: server),
                companyId: "groups-2",
                meUserId: "u1",
                onOpenConversation: { _, _ in },
                onOpenTask: { _ in },
                onOpenWebhooks: {}
            )
            .dynamicTypeSize(size)
        }
    }

    /// Two new texts from one person, then one of everything else.
    private static var feed: String {
        let rows: [(id: String, type: String, thread: String, name: String, minutes: Double, unread: Bool)] = [
            ("n1", NotificationType.inboundMessage, "t1", "Aaron Whitfield", 1, true),
            ("n2", NotificationType.inboundMessage, "t1", "Aaron Whitfield", 2, true),
            ("n3", NotificationType.missedCall, "t2", "Dana Reyes", 50, true),
            ("n4", NotificationType.inboundMessage, "t3", "Bartholomew Featherstonehaugh-Montgomery of Kingston", 1600, false),
            ("n5", NotificationType.taskAssigned, "t4", "Priya Nair", 1700, false),
            ("n6", NotificationType.mention, "t5", "Marcus Bell", 3000, false),
        ]
        let format = ISO8601DateFormatter()
        let items = rows.map { row in
            let at = format.string(from: Date(timeIntervalSinceNow: -60 * row.minutes))
            return """
            {"id":"\(row.id)","type":"\(row.type)","conversation_id":"\(row.thread)","message_id":null,\
            "task_id":"k1","contact":{"id":"c-\(row.thread)","name":"\(row.name)","phone_e164":"+14155550134"},\
            "created_at":"\(at)","unread":\(row.unread)}
            """
        }
        return #"{"data":["# + items.joined(separator: ",") + #"],"next_cursor":null}"#
    }
}
