import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of the inbox, Tasks and Calls under the header each really has, and of letting a
/// customer pick a time: in English on an ordinary phone, and in French on the narrowest one.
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

    func testTheCalls() async throws {
        for phone in phones {
            try await keepPictures(
                "calls\(phone.name)", width: phone.width, height: 800, locale: phone.locale
            ) { _ in
                callLogFixture()
            }
        }
    }

    // MARK: - Letting a customer pick a time (D277)

    /// Monday 4 January 2027, for a crew of four who are off on the weekend.
    private var week: PlannerWeek {
        let days = (0 ..< 14).map { PlannerClock.shift("2027-01-04", by: $0) }
        let working = Dictionary(uniqueKeysWithValues: days.enumerated().map { index, day in
            (day, PlannerDay(off: index % 7 > 4, start: "08:00", end: "17:00", free: "08:00"))
        })
        var task = PlannerTask(
            id: "t1", title: "Replace the water heater", due: nil, done: false, booked: false, minutes: 120,
            assignee_ids: ["Sam Rivera"],
            customer_text: CustomerText(customer: "Maria Alvarez", on: true, from: "2027-01-04T08:00")
        )
        task.place = ["Maria Alvarez", "1428 Alder St"]
        return PlannerWeek(
            today: "2027-01-04", days: days,
            people: ["Dana Brightside", "Leo Park", "Mia Chen", "Sam Rivera"].map {
                PlannerPerson(id: $0, name: $0, hours: [:], own_hours: false, days: working)
            },
            tasks: [task], bookings: [], more_tasks: false
        )
    }

    /// Suggested times are always free, so only one that was changed can be taken.
    private func offered(_ locale: String, secondIsBusy: Bool) -> [String: String] {
        let isFrench = locale == MessageLocale.frCA
        let lines = isFrench
            ? "Brightside Plumbing : quand pouvons-nous passer? Répondez avec le numéro de votre choix."
                + #"\n1: mar. 5 janv. à 8 h 00\n2: mer. 6 janv. à 13 h 00\n3: jeu. 7 janv. à 8 h 00"#
            : "Brightside Plumbing: when can we come by? Reply with the number that suits you."
                + #"\n1: Tue, Jan 5 at 8:00 AM\n2: Wed, Jan 6 at 1:00 PM\n3: Thu, Jan 7 at 8:00 AM"#
        return [
            "POST /v1/visit-offers/preview": """
            {"assignee_ids":["Sam Rivera"],"text":"\(lines)","times":[
             {"date":"2027-01-05","start":"08:00","end":"10:00","busy":false},
             {"date":"2027-01-06","start":"13:00","end":"15:00","busy":\(secondIsBusy)},
             {"date":"2027-01-07","start":"08:00","end":"10:00","busy":false}]}
            """,
        ]
    }

    private func offers(_ server: AnsweringServer) -> VisitOffersApi {
        VisitOffersApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api, companyId: "co-1")
    }

    func testBookingSomebodyWhoCanPickATime() async throws {
        let week = week
        for phone in phones {
            try await keepPictures(
                "book or let them pick\(phone.name)", width: phone.width, height: 800, locale: phone.locale
            ) { server in
                BookingSheet(
                    week: week, start: BookingStart(taskId: "t1", date: "2027-01-05"), loadWeek: { _ in week },
                    onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: nil,
                    offers: offers(server), onOffered: { _ in }
                )
            }
        }
    }

    private func keepOffer(
        _ name: String, width: CGFloat, locale: String, opens: Int? = nil, isBusy: Bool = false, size: DynamicTypeSize = .large
    ) async throws {
        let week = week
        let task = try XCTUnwrap(week.tasks.first)
        try await keepPictures(
            name, width: width, height: 800, locale: locale, answers: offered(locale, secondIsBusy: isBusy || opens != nil),
            until: "POST /v1/visit-offers/preview"
        ) { server in
            OpenedOffer(
                model: OfferTimesModel(
                    week: week, task: task, people: task.assignee_ids, dates: ["2027-01-05"],
                    times: BookingTimes(start: "08:00", end: "10:00"), api: offers(server)
                ),
                opens: opens
            )
            .dynamicTypeSize(size)
        }
    }

    func testTheTextACustomerPicksATimeFrom() async throws {
        for phone in phones {
            try await keepOffer("offer times\(phone.name)", width: phone.width, locale: phone.locale)
            try await keepOffer("offer times busy\(phone.name)", width: phone.width, locale: phone.locale, isBusy: true)
            try await keepOffer("offer times open\(phone.name)", width: phone.width, locale: phone.locale, opens: 1)
        }
        try await keepOffer(
            "offer times open small large text", width: 320, locale: MessageLocale.en, opens: 1, size: .accessibility2
        )
    }

    private func at(_ daysAhead: Int, _ hour: Int) -> String {
        let calendar = Calendar.current
        let day = calendar.date(byAdding: .day, value: daysAhead, to: calendar.startOfDay(for: Date())) ?? Date()
        return ISO8601DateFormatter().string(from: day.addingTimeInterval(Double(hour) * 3600))
    }

    private func keepTask(_ name: String, picked: Int?, clash: Bool = false) async throws {
        let task = """
        {"id":"t1","company_id":"\(A11yFixtureData.companyId)","number":12,"conversation_id":"c1",
         "title":"Replace the water heater","description":"","done":false,"status":"open","created_by_user_id":"u1",
         "created_at":"\(ago(50))","updated_at":"\(ago(2))","viewer_level":"text","allowed_actions":["complete","trash"],
         "assignee_ids":["u1"],"contact":{"id":"k1","name":"Maria Alvarez","phone_e164":"+14155550111"},
         "addr_street":"1428 Alder St","addr_city":"Sacramento"}
        """
        let times = [(2, 8), (3, 13), (4, 8)].map { day, hour in
            #"{"starts_at":"\#(at(day, hour))","ends_at":"\#(at(day, hour + 2))"}"#
        }
        let offer = """
        {"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","picked":\(picked.map(String.init) ?? "null"),"clash":\(clash),
         "times":[\(times.joined(separator: ","))]}]}
        """
        let answers = [
            "GET /v1/tasks/t1": task,
            "GET /v1/visit-offers": offer,
            "GET /v1/tasks/t1/activity": #"{"data":[],"next_cursor":null}"#,
            "GET /v1/tasks/t1/links": #"{"data":[],"next_cursor":null}"#,
            "GET /v1/members": A11yFixtureData.body(path: "/v1/members", query: "") ?? "",
        ]
        for phone in phones {
            try await keepPictures(
                name + phone.name, width: phone.width, height: 800, locale: phone.locale, answers: answers,
                settle: .seconds(2)
            ) { server in
                NavigationStack {
                    TaskDetailView(
                        graph: AppGraph(sessionStore: signedInStore(), transport: server),
                        companyId: A11yFixtureData.companyId, me: A11yFixtureData.me(), taskId: "t1",
                        onOpenConversation: { _, _ in }
                    )
                }
            }
        }
    }

    func testATaskWhoseCustomerPicksATime() async throws {
        try await keepTask("task offered times", picked: nil)
        try await keepTask("task picked time", picked: 2)
        try await keepTask("task picked time taken", picked: 2, clash: true)
    }
}

/// The step as it is pushed over the booking, with one of its times open.
private struct OpenedOffer: View {
    @State var model: OfferTimesModel
    let opens: Int?

    var body: some View {
        NavigationStack(path: .constant([1])) {
            Color.clear.navigationDestination(for: Int.self) { _ in
                OfferTimesView(model: model) { _ in }
            }
        }
        .task(id: model.rows.count) {
            if let opens, model.openId == nil, model.rows.indices.contains(opens) { model.toggle(model.rows[opens].id) }
        }
    }
}
