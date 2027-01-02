import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of the inbox, Tasks, Calls and Settings under the header each really has, and of letting a
/// customer pick a time: in English on an ordinary phone, and in French on the narrowest one.
@MainActor
final class MainScreenPicturesTests: XCTestCase {
    private func ago(_ hours: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(-hours * 3600))
    }

    private func conversation(
        _ id: String, _ name: String?, _ words: String, hours: Double, isUnread: Bool = false, by sender: String? = nil, extra: String = ""
    ) -> String {
        let named = name.map { "\"\($0)\"" } ?? "null"
        return """
        {"id":"\(id)","company_id":"co-1","contact_id":"k-\(id)","phone_number_id":"n1","status":"open",
         "is_spam":false,"last_message_at":"\(ago(hours))","created_at":"\(ago(500))","updated_at":"\(ago(hours))",
         "contact":{"id":"k-\(id)","name":\(named),"phone_e164":"+14165550\(id)"},
         "tags":[],"unread":\(isUnread),
         "last_message":{"id":"m-\(id)","direction":"\(sender == nil ? "inbound" : "outbound")","body":"\(words)",
          "created_at":"\(ago(hours))","sent_by_name":"\(sender ?? "")","has_attachments":false}\(extra)}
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
                conversation("120", "Rob Tanner", "Parts are in, see you at 2.", hours: 5, by: "Sam Okafor", extra: #","assigned_user_id":"u2""#),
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
        let refused = waiting("1", .task, "Quote the new boiler", refusal: "You can't add tasks any more.")
        let rows = [refused] + (2 ... 6).map { waiting("\($0)", .task, "Basement job \($0)") }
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

    func testSomebodysOwnTasks() async throws {
        let kept = KeptTaskWho(companyId: A11yFixtureData.companyId, userId: A11yFixtureData.me().user_id)
        kept.keep(.me)
        defer { kept.keep(.everyone) }
        for phone in phones {
            try await keepPictures(
                "tasks, just me\(phone.name)", width: phone.width, height: 620, locale: phone.locale, settle: .seconds(2)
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

    func testAFinishedTaskSaysWhereItsMoneyStands() async throws {
        let asked = """
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"cad","description":"Replace the blower motor",
         "status":"STATUS","created_at":"\(ago(0))","expires_at":"\(ago(-14))","allowed_actions":["mark_paid","cancel"]}
        """
        let stands = [
            "task to bill": """
            "to_bill":{"quote_id":"q1","conversation_id":"c1","amount_cents":45000,"currency":"cad","description":"Replace the blower motor"}
            """,
            "task owed": #""payment":"# + asked.replacingOccurrences(of: "STATUS", with: "requested"),
            "task paid": #""payment":"# + asked.replacingOccurrences(of: "STATUS", with: "paid")
                .replacingOccurrences(of: #"["mark_paid","cancel"]"#, with: #"["mark_unpaid"],"paid_by":"cash","paid_at":"\#(ago(0))""#),
            "task asks for its work": #""ask_in":"c1""#,
            "task without card payments": #""ask_in":"c1""#,
            "task settled": #""settled":{"quote_id":"q1","amount_cents":45000,"currency":"cad"}"#,
        ]
        for (name, money) in stands {
            let answers = [
                "GET /v1/tasks/t9": """
                {"id":"t9","number":57,"company_id":"co-1","conversation_id":"c1","message_id":"m9","title":"Replace the blower motor",
                 "created_by_user_id":"u1","created_at":"\(ago(90))","updated_at":"\(ago(1))","done":true,"status":"done",
                 "done_at":"\(ago(1))","contact":{"id":"k1","name":"Rita Gagnon","phone_e164":"+16135550177"},\(money)}
                """,
                "GET /v1/members": A11yFixtureData.body(path: "/v1/members", query: "") ?? "",
                "GET /v1/payments/account": name == "task without card payments"
                    ? #"{"connected":false,"readiness":"not_connected","currency":"cad","charges_enabled":false}"#
                    : #"{"connected":true,"readiness":"ready","currency":"cad","charges_enabled":true}"#,
            ]
            // The one before had another account.
            await PayoutAccountCache.shared.invalidate(companyId: A11yFixtureData.companyId)
            for phone in name == "task to bill" ? phones : Array(phones.prefix(1)) {
                try await keepPictures(
                    name + phone.name, width: phone.width, height: 700, locale: phone.locale,
                    answers: answers, settle: .seconds(1)
                ) { server in
                    NavigationStack {
                        TaskDetailView(
                            graph: AppGraph(sessionStore: signedInStore(), transport: server),
                            companyId: A11yFixtureData.companyId, me: A11yFixtureData.me(), taskId: "t9",
                            onOpenConversation: { _, _ in }
                        )
                    }
                }
            }
        }
    }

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

    // MARK: - Letting a customer pick a time (D277)

    /// Monday 4 January 2027, for a crew of four who are off on the weekend.
    private var week: PlannerWeek { weekWithTask(due: nil) }

    private func weekWithTask(due: String?) -> PlannerWeek {
        let days = (0 ..< 14).map { PlannerClock.shift("2027-01-04", by: $0) }
        let working = Dictionary(uniqueKeysWithValues: days.enumerated().map { index, day in
            (day, PlannerDay(off: index % 7 > 4, start: "08:00", end: "17:00", free: "08:00"))
        })
        var task = PlannerTask(
            id: "t1", title: "Replace the water heater", due: due, done: false, booked: false, minutes: 120,
            assignee_ids: ["Sam Rivera"],
            customer_text: CustomerText(customer: "Maria Alvarez")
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
        // The busy one is followed by one after the day the task is due.
        let week = weekWithTask(due: isBusy ? "2027-01-06" : nil)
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
