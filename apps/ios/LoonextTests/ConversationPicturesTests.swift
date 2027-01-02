import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of one conversation (D245) with everything in it a busy customer has: what
/// was said, the line under the name, and what is behind that line and the name.
/// `ConversationScreenTest.kt` draws the same customer on Android.
@MainActor
final class ConversationPicturesTests: XCTestCase {
    private let me = Me(
        user_id: "u1", display_name: "Jordan Lee",
        memberships: [
            Membership(company_id: "co1", name: "Lee Plumbing", role: "owner", subscription_status: "active"),
        ],
        email_state: nil, company: nil
    )

    override func tearDown() async throws {
        ComposerDrafts().clear("c1")
    }

    // MARK: - What the server says

    private func at(_ daysAgo: Int, _ hour: Int, _ minute: Int) -> String {
        let calendar = Calendar.current
        let day = calendar.date(byAdding: .day, value: -daysAgo, to: calendar.startOfDay(for: Date())) ?? Date()
        let time = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day) ?? day
        return ISO8601DateFormatter().string(from: time)
    }

    private func from(hours: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(hours * 3600))
    }

    private func said(_ id: String, _ at: String, _ direction: String, _ body: String, _ extra: String = "") -> String {
        let status = direction == "note" ? "null" : direction == "inbound" ? "\"received\"" : "\"delivered\""
        return """
        {"id":"\(id)","conversation_id":"c1","direction":"\(direction)","body":"\(body)","created_at":"\(at)",
         "status":\(status)\(extra)}
        """
    }

    private func note(_ id: String, _ at: String, _ body: String, _ extra: String = "") -> String {
        said(id, at, "note", body, #","sent_by_user_id":"u2""# + extra)
    }

    private func ours(_ id: String, _ at: String, _ body: String, by: String = "u1") -> String {
        said(id, at, "outbound", body, #","sent_by_user_id":"\#(by)""#)
    }

    private func task(_ id: String, _ title: String, _ extra: String = "", who: String = "u2", done: Bool = false) -> String {
        let name = who == "u2" ? "Sam Rivera" : "Jordan Lee"
        return """
        {"id":"\(id)","company_id":"co1","number":1,"conversation_id":"c1","title":"\(title)","description":"",
         "done":\(done),"status":"\(done ? "done" : "open")","created_by_user_id":"u1","viewer_level":"text","created_at":"\(at(4, 9, 0))",
         "updated_at":"\(at(4, 9, 0))","assignee_ids":["\(who)"],
         "assignees":[{"user_id":"\(who)","display_name":"\(name)"}]\(extra)}
        """
    }

    private func event(_ id: String, _ at: String, _ type: String, _ payload: String, by: String = "\"u1\"") -> String {
        """
        {"id":"\(id)","conversation_id":"c1","actor_user_id":\(by),"type":"\(type)","payload":\(payload),"created_at":"\(at)"}
        """
    }

    private var texts: [String] {
        [
            said(
                "m9", at(0, 8, 27), "inbound",
                "Sounds good. One more thing, the upstairs bathroom faucet has really low pressure. Can Sam look at that too?"
            ),
            note("n2", at(0, 7, 57), "Gate code changed to 7730. Dog is loose."),
            ours("m7", at(1, 10, 28), "I'll bring the haul-away trailer.", by: "u2"),
            ours("m6", at(1, 10, 27), "Quick update, the new unit is reserved. See you Thursday at 9!"),
            note(
                "n1", at(2, 10, 27), "Order the 50 gallon Rheem and an expansion tank.",
                #","has_task":true,"promoted_task":{"id":"t1","title":"Order the Rheem"}"#
            ),
            said("m3", at(3, 10, 38), "inbound", "Thursday 9 to 11 works great. It's the unit in the garage."),
            ours("m2", at(3, 10, 34), "Hi Maria! We can swap it Thursday. Would 9 to 11 work?"),
            said(
                "m1", at(3, 10, 27), "inbound", "Hi, our water heater is leaking. Can someone come this week?",
                #","done_at":"\#(at(3, 10, 40))""#
            ),
        ]
    }

    private var happened: [String] {
        [
            event(
                "e6", at(0, 7, 27), "call_completed",
                #"{"outcome":"answered","direction":"inbound","call_session_id":"s1","forward_seconds":272}"#, by: "null"
            ),
            event("e5", at(2, 10, 29), "task_created", #"{"task_id":"t1"}"#),
            event("e4", at(3, 10, 39), "tag_added", #"{"name":"Repeat customer"}"#),
            event("e3", at(3, 10, 31), "assigned", #"{"to":"u1"}"#),
        ]
    }

    private var openTasks: [String] {
        [
            task("t1", "Order the 50 gallon Rheem", #","message_id":"n1","due_at":"\#(at(-1, 9, 0))","due_time_set":true"#),
            task("t2", "Confirm the tank is in stock", done: true),
        ]
    }

    private var owed: String {
        """
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd",
         "description":"Water heater, second half","status":"requested","created_at":"\(at(6, 9, 0))",
         "allowed_actions":["mark_paid","remind","cancel"]}
        """
    }

    private var quoted: String {
        """
        {"id":"q1","conversation_id":"c1","contact_id":"k1","amount_cents":185000,"currency":"usd",
         "description":"Replace the water heater","status":"viewed","effective_status":"viewed",
         "expires_at":"\(from(hours: 200))","sent_at":"\(at(3, 11, 0))","created_at":"\(at(3, 11, 0))",
         "allowed_actions":["remind","revise","accept","decline","withdraw"],"task":null}
        """
    }

    private func customer(
        texts: [String]? = nil,
        events: [String]? = nil,
        tasks: [String]? = nil,
        owesMoney: Bool = true,
        quotes: [String]? = nil,
        pinned: [String] = [],
        status: String = "open",
        detail: String = ""
    ) -> [String: String] {
        func page(_ rows: [String]) -> String { #"{"data":[\#(rows.joined(separator: ","))],"next_cursor":null}"# }
        let said = texts ?? self.texts
        let route = "GET /v1/conversations/c1"
        let person = """
        "name":"Maria Alvarez","phone_e164":"+14155560111","address":"1214 Cypress Ave, San Rafael, CA",
        "notes":"Prefers mornings. Two labs in the yard, friendly.","consent_source":"attested",
        "consent_at":"\(at(3, 10, 27))"
        """
        let members = [("u1", "Jordan Lee"), ("u2", "Sam Rivera")].map { id, name in
            """
            {"id":"mem_\(id)","user_id":"\(id)","role":"member","display_name":"\(name)","created_at":"\(at(9, 9, 0))"}
            """
        }
        return [
            route: """
            {"id":"c1","company_id":"co1","contact_id":"k1","contact_phone_e164":"+14155560111","phone_number_id":"num1",
             "status":"\(status)","is_spam":false,"assigned_user_id":"u1","last_message_at":"\(at(0, 8, 27))",
             "last_read_at":"\(from(hours: -1))","created_at":"\(at(3, 10, 27))","updated_at":"\(at(0, 8, 27))",
             "viewer_level":"text","allowed_actions":["mark_new","mark_waiting","close","mark_spam","trash"],
             "destination_clock":{"timezone":"America/Los_Angeles","source":"area_code"},
             "tags":[{"id":"g1","name":"Repeat customer","color":"#15803D"}],
             "contact":{"id":"k1",\(person)},"messages":\(page(said))\(detail)}
            """,
            "\(route)/messages": page(said),
            "\(route)/messages?only=notes": page(said.filter { $0.contains(#""direction":"note""#) }),
            "\(route)/events": page(events ?? happened),
            "\(route)/tasks": #"{"data":[\#((tasks ?? openTasks).joined(separator: ","))]}"#,
            "\(route)/pinned": page(pinned),
            "\(route)/payment-requests": #"{"payment_requests":[\#(owesMoney ? owed : "")]}"#,
            "GET /v1/quotes": page(quotes ?? (owesMoney ? [quoted] : [])),
            "GET /v1/payments/account": #"{"connected":true,"readiness":"ready","currency":"usd","charges_enabled":true}"#,
            "GET /v1/contacts/k1": #"{"id":"k1","created_at":"\#(at(3, 10, 27))","updated_at":"\#(at(3, 10, 27))",\#(person)}"#,
            "GET /v1/members": page(members),
        ]
    }

    // MARK: - Pictures

    private func keepConversation(
        _ name: String, _ answers: [String: String], size: DynamicTypeSize = .large
    ) async throws {
        try await keepPictures(name, height: 844, answers: answers, until: "GET /v1/quotes") { server in
            ThreadView(
                graph: AppGraph(sessionStore: signedInStore(), transport: server),
                companyId: "co1", me: me, conversationId: "c1", onBack: {}
            )
            .dynamicTypeSize(size)
        }
    }

    private func keepBehind<Shown: View>(
        _ name: String, _ answers: [String: String]? = nil, writing: [TypedPrice] = [],
        @ViewBuilder _ shown: @escaping @MainActor (OpenConversation) -> Shown
    ) async throws {
        try await keepPictures(name, height: 844, answers: answers ?? customer(), until: "GET /v1/quotes") { server in
            BehindTheConversation(
                graph: AppGraph(sessionStore: signedInStore(), transport: server), me: me, writing: writing,
                shown: shown
            )
        }
    }

    func testTheConversation() async throws {
        try await keepConversation("conversation", customer())
    }

    /// The first waits for somebody to press Send, the second goes by itself.
    func testATextNobodyHasSent() async throws {
        func waiting(_ id: String, _ body: String, _ extra: String) -> String {
            """
            {"id":"\(id)","company_id":"co1","conversation_id":"c1","body":"\(body)","send_at":"\(from(hours: 20))",
             "clock_timezone":"America/Los_Angeles","allowed_actions":["edit","cancel"],\(extra)}
            """
        }
        let rows = [
            waiting(
                "s1", "Lee Plumbing: your visit has moved to Thursday, January 7 at 9 AM.",
                #""status":"held","needs_yes":true,"held_reason_key":"domain.scheduledHoldNeedsYes""#
            ),
            waiting("s2", "Reminder: we come by tomorrow at 9.", #""status":"pending""#),
        ]
        var answers = customer()
        answers["GET /v1/scheduled-messages"] = #"{"scheduled_messages":[\#(rows.joined(separator: ","))]}"#
        try await keepConversation("conversation with a text nobody has sent", answers)
        try await keepConversation(
            "conversation with a text nobody has sent in large text", answers, size: .accessibility3
        )
    }

    func testFilesSomebodyReported() async throws {
        func file(_ id: String, _ type: String, _ name: String) -> String {
            """
            {"id":"\(id)","content_type":"\(type)","size_bytes":193000,"file_name":"\(name)",
             "quarantined_at":"\(at(0, 9, 0))"}
            """
        }
        let files = [
            file("f1", "image/jpeg", "leak.jpg"), file("f2", "audio/mpeg", "voice.mp3"),
            file("f3", "application/pdf", "heater-spec.pdf"),
        ]
        let sent = said(
            "m10", at(0, 9, 10), "inbound", "Here is the leak.", #","attachments":[\#(files.joined(separator: ","))]"#
        )
        try await keepConversation("conversation files on hold", customer(texts: [sent] + texts, owesMoney: false))
    }

    /// A number without a name asks for one, and the box for it is ready to type in.
    func testACustomerWithoutAName() async throws {
        let unnamed = customer(owesMoney: false).mapValues {
            $0.replacingOccurrences(of: #""name":"Maria Alvarez","#, with: "")
        }
        try await keepConversation("conversation without a name", unnamed)
        try await keepBehind("a name to type", unnamed) { open in
            ContactPanelSheet(
                controller: open.controller, members: [], onOpenConversation: nil, onOpenContact: { _ in },
                onManageTags: {}, namesFirst: true
            )
        }
    }

    func testWritingANote() async throws {
        let drafts = ComposerDrafts()
        drafts.save("c1", text: "Bring the long ladder")
        drafts.saveMode("c1", mode: .note)
        defer { drafts.clear("c1") }
        try await keepConversation("conversation note", customer())
    }

    private func visitToday() -> String {
        let soon = Calendar.current.date(bySettingHour: 23, minute: 58, second: 0, of: Date()) ?? Date()
        return task(
            "t1", "Swap the water heater",
            #","scheduled_at":"\#(ISO8601DateFormatter().string(from: soon))""#, who: "u1"
        )
    }

    /// Somebody is driving there, or was and the visit got a later time. What the server knows about it is in `said`.
    private func onTheRoad(_ said: String, text: String? = nil) -> [String: String] {
        let coming = text ?? ours("m10", from(hours: 0), "On my way - about 30 minutes.")
        var answers = customer(texts: [coming] + texts, tasks: [visitToday()], owesMoney: false)
        answers["GET /v1/tasks/t1"] = """
        {"id":"t1","number":1,"company_id":"co1","conversation_id":"c1","title":"Swap the water heater","created_by_user_id":"u1",
         "done":false,"status":"open","created_at":"\(at(4, 9, 0))","updated_at":"\(at(4, 9, 0))","on_my_way":{"conversation_id":"c1","failed":false,\(said)}}
        """
        return answers
    }

    private var drives: String { #""coming":{"by":"u1","there_at":"\#(from(hours: 0.5))"},"choices":[],"late":true"# }

    /// The visit moved to just before midnight, and nobody told them. `more` is what can be done about it.
    private func stillExpects(_ more: String = #""tell":true"#) -> String {
        let promised = Calendar.current.date(bySettingHour: 23, minute: 30, second: 0, of: Date()) ?? Date()
        return """
        "expected":{"by":"u1","there_at":"\(ISO8601DateFormatter().string(from: promised))"},"late":true,\(more),
        "choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]
        """
    }

    private let newTime = TextOffer(
        id: "s1", task_id: "t1", conversation_id: "c1",
        body: "Lee Plumbing is running late, sorry. Your appointment is now at about 11:58 PM. Reply here if you need a different time.",
        recipient: "Maria Alvarez", phone_e164: "+14165550142"
    )

    private func ask(about offers: [TextOffer]) {
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        AskToText.shared.changed(tasks: ["t1"], offers: offers, api: api, companyId: "co1")
    }

    func testSomebodyOnTheRoadAndACustomerWhoExpectsThemEarlier() async throws {
        let waits = onTheRoad(stillExpects())
        try await keepConversation("conversation on the road", onTheRoad(drives))
        try await keepConversation("conversation still expects", waits)
        try await keepConversation("conversation still expects in large text", waits, size: .accessibility3)
        try await keepBehind("conversation still expects behind the line", waits) { open in self.behindTheLine(open) }
        let told = onTheRoad(#""choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]"#, text: ours("m10", from(hours: 0), newTime.body))
        try await keepConversation("conversation told the new time", told)
        ask(about: [newTime])
        defer { AskToText.shared.close() }
        try await keepPictures("conversation asked about the new time", height: 844, answers: waits, until: "GET /v1/quotes") { server in
            ThreadView(
                graph: AppGraph(sessionStore: signedInStore(), transport: server),
                companyId: "co1", me: me, conversationId: "c1", onBack: {}
            )
            .appNotices(bottom: 90)
        }
    }

    /// The line under the name, read without drawing it.
    private func lead(_ answers: [String: String]) async throws -> LeadLine {
        let graph = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer(answers))
        let controller = conversationController(graph)
        controller.start()
        for _ in 0..<100 {
            if controller.conversationTasks != nil, controller.conversation != nil { break }
            try await Task.sleep(for: .milliseconds(20))
        }
        let state = ThreadWorkState()
        func read() -> ThreadWork {
            ThreadWork(
                state, controller: controller, money: ThreadMoney(),
                viewer: WorkViewer(userId: "u1", memberNames: ["u1": "Jordan Lee", "u2": "Sam Rivera"], canWrite: true, canText: true),
                locale: "en", zone: .current, onBookTask: { _ in }, onLate: {}, onShowNote: { _ in }
            )
        }
        await state.readTrip(TripToRead(read(), controller), companyId: "co1", api: graph.api)
        return try XCTUnwrap(read().lead)
    }

    func testTheLineOffersRunningLate() async throws {
        let before = try await lead(onTheRoad(
            #""coming":null,"late":true,"choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]"#, text: texts[2]
        ))
        XCTAssertEqual(before.step?.label, "On my way")
        XCTAssertEqual(before.step?.instead?.label, "Running late")
        XCTAssertNil(before.told)

        // Nobody is there yet, so there is nothing to mark done.
        let driving = try await lead(onTheRoad(drives))
        XCTAssertTrue(driving.title.hasPrefix("You arrive about"), driving.title)
        XCTAssertEqual(driving.step?.actions.map(\.label), ["Running late"])

        let moved = try await lead(onTheRoad(stillExpects()))
        XCTAssertTrue(moved.title.hasPrefix("Still expects you about\u{00A0}11:30"), moved.title)
        XCTAssertTrue(moved.detail.hasPrefix("Booked today 11:58"), moved.detail)
        XCTAssertEqual(moved.tone, .late)
        XCTAssertEqual(moved.step?.actions.map(\.label), ["Tell them"])
        XCTAssertNil(moved.step?.instead)

        // Somebody else drives, so there is nothing to press.
        let watching = try await lead(onTheRoad(#""coming":{"by":"u2","there_at":"\#(from(hours: 0.5))"},"choices":[],"late":false"#))
        XCTAssertNil(watching.step)
    }

    func testTheLineWaitsForTheAnswerAboutTheNewTime() async throws {
        let waits = onTheRoad(stillExpects())
        // Whoever can't text them that can still say that it gets later.
        let untold = try await lead(onTheRoad(stillExpects(#""tell":false"#)))
        XCTAssertEqual(untold.step?.label, "On my way")

        // The question is the one place that asks.
        ask(about: [newTime])
        let asked = try await lead(waits)
        XCTAssertTrue(asked.title.hasPrefix("Still expects you about"), asked.title)
        XCTAssertNil(asked.step)

        // Swiped away, nobody has told them.
        AskToText.shared.close()
        let again = try await lead(waits)
        XCTAssertEqual(again.step?.label, "Tell them")

        // Their answer goes within a minute, so they are as good as told.
        let sending = try await lead(onTheRoad(stillExpects(#""sending":true"#)))
        XCTAssertNil(sending.told)
        XCTAssertEqual(sending.step?.label, "On my way")
    }

    func testAVisitTodayForSomebodyUrgent() async throws {
        let visit = visitToday()
        try await keepConversation(
            "conversation today",
            customer(tasks: [visit], owesMoney: false, detail: #","emergency_at":"\#(at(0, 8, 27))""#)
        )
    }

    func testOneThatIsClosedWithNothingOpen() async throws {
        try await keepConversation(
            "conversation closed",
            customer(tasks: [], owesMoney: false, status: "closed", detail: #","closed_at":"\#(at(0, 8, 40))""#)
        )
    }

    func testATextThatDidNotGoAndAVoicemail() async throws {
        let failed = ours("m8", at(0, 9, 10), "Sam can look at it Thursday too.")
            .replacingOccurrences(of: "\"delivered\"", with: "\"failed\"")
        let voicemail = event(
            "e9", at(0, 9, 40), "call_completed",
            """
            {"kind":"voicemail","outcome":"voicemail","call_session_id":"s9","recording_seconds":21,
             "voicemail_transcript":"Hi, it is Maria. The water is worse this morning. Can somebody call me back?"}
            """,
            by: "null"
        )
        try await keepConversation(
            "conversation failed", customer(texts: [failed] + texts, events: [voicemail] + happened, owesMoney: false)
        )
    }

    private var lostQuote: String {
        quoted.replacingOccurrences(of: "viewed", with: "draft")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: #"["send","edit","delete"]"#)
            .replacingOccurrences(of: #""task":null"#, with: #""failed_text":{"message_id":"m0","send_again":true}"#)
    }

    private func lostText(_ time: String) -> String {
        said(
            "m0", time, "outbound", "Lee Plumbing: Quote $1,850 for Replace the water heater. See it here: [private link]",
            #","sent_by_user_id":"u1","error_reason":"content_blocked","error_code":"10009","public_link_ids":["l1"]"#
        ).replacingOccurrences(of: "\"delivered\"", with: "\"failed\"")
    }

    func testAQuoteThatNeverArrived() async throws {
        let old = customer(texts: texts + [lostText(at(4, 9, 0))], quotes: [lostQuote])
        try await keepConversation("conversation not delivered", old)
        try await keepBehind("conversation not delivered behind the line", old) { open in self.behindTheLine(open) }
    }

    func testAQuoteThatNeverArrivedWhileItsTextIsInSight() async throws {
        try await keepConversation(
            "conversation not delivered in sight",
            customer(texts: [lostText(at(0, 8, 40))] + texts, owesMoney: false, quotes: [lostQuote])
        )
    }

    /// The older text names them in its menu, and the newest one under it.
    func testTextsThatWentToOthersToo() async throws {
        let dana = #"{"phone_e164":"+14155550122","contact_id":"k2","name":"Dana Sample"}"#
        func conversation(_ others: [String]) -> [String: String] {
            let people = #","also_to":[\#(others.joined(separator: ","))]"#
            return customer(
                texts: [
                    said("o2", at(0, 8, 34), "inbound", "Thank you all", people),
                    said("o1", at(0, 8, 31), "inbound", "Does Thursday at 9 work for everybody?", people),
                ] + texts,
                owesMoney: false
            )
        }
        func number(_ last: Int) -> String {
            #"{"phone_e164":"+141555501\#(last)","contact_id":null,"name":null}"#
        }
        try await keepConversation("conversation also sent to two", conversation([dana, number(77)]))
        try await keepConversation("conversation also sent to seven", conversation([dana] + (80...85).map(number)))
    }

    func testSomebodyWhoOptedOutWithAPinnedNote() async throws {
        let pinned = texts[1].replacingOccurrences(
            of: #","sent_by_user_id""#, with: #","pinned_at":"\#(at(0, 8, 0))","sent_by_user_id""#
        )
        try await keepConversation(
            "conversation opted out",
            customer(
                tasks: [task("t1", "Swap the water heater", #","scheduled_at":"\#(from(hours: 50))""#)],
                owesMoney: false, pinned: [pinned], detail: #","opted_out":true,"opt_out_source":"manual""#
            )
        )
    }

    func testWhatIsBehindTheLine() async throws {
        try await keepBehind("conversation behind the line") { open in self.behindTheLine(open) }
    }

    func testWhatIsBehindTheLineOnTheDayOfAVisit() async throws {
        let waits = task("t3", "Paint the railing", #","priority":"urgent","blocked_by":"Order the filters""#)
        try await keepBehind(
            "conversation behind the line today",
            customer(tasks: [visitToday(), task("t2", "Order the filters"), waits])
        ) { open in self.behindTheLine(open) }
    }

    func testAYesToAQuoteOffersTheBookingBesideIt() async throws {
        let yes = quoted.replacingOccurrences(of: "viewed", with: "accepted")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: #"["undo_acceptance"]"#)
            .replacingOccurrences(of: #""task":null"#, with: #""task":{"id":"t9","booked":false}"#)
        try await keepBehind(
            "conversation said yes behind the line",
            customer(tasks: [task("t9", "Replace the water heater"), task("t2", "Order the filters")], owesMoney: false, quotes: [yes])
        ) { open in self.behindTheLine(open) }
    }

    func testFinishedWorkAsksForItsMoney() async throws {
        let answers = customer(tasks: [], owesMoney: false, quotes: [finishedQuote(#","to_bill_cents":185000"#)])
        try await keepConversation("conversation to bill", answers)
        try await keepConversation("conversation to bill in large text", answers, size: .accessibility3)
        try await keepBehind("conversation to bill behind the line", answers) { open in self.behindTheLine(open) }

        let quoted = PaymentPrefill(quoteId: "q1", amountCents: 185_000, description: "Replace the water heater")
        let notQuoted = PaymentPrefill(taskId: "t9", description: "Replace the blower motor")
        try await keepForm("conversation to bill form", for: quoted)
        try await keepForm("conversation to bill form in large text", for: quoted, size: .accessibility5)
        try await keepForm("conversation payment for work", for: notQuoted)
        try await keepForm("conversation payment without cards", for: notQuoted, canCharge: false)
    }

    /// What they said yes to, when the work is done.
    private func finishedQuote(_ extra: String = "") -> String {
        quoted.replacingOccurrences(of: "viewed", with: "accepted")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: "[]")
            .replacingOccurrences(of: #""task":null"#, with: #""task":{"id":"t9","booked":true}\#(extra)"#)
    }

    private func keepForm(
        _ name: String, for work: PaymentPrefill, canCharge: Bool = true, size: DynamicTypeSize = .large
    ) async throws {
        try await keepPictures(name, height: 700) { _ in
            AskForPaymentSheet(
                canCharge: canCharge, businessName: "Lee Plumbing", currency: .usd, messageLocale: "en",
                agreed: work,
                onSend: { _, _, _ in nil }, onRecord: { _, _, _, _ in nil }, onDismiss: {}
            )
            .dynamicTypeSize(size)
            .background(BrandColor.canvas)
        }
    }

    /// The same conversation once they were asked: the text went out and the line waits for the money.
    func testFinishedWorkTheyWereAskedToPayFor() async throws {
        let asked = owed.replacingOccurrences(of: "45000", with: "185000")
            .replacingOccurrences(of: "Water heater, second half", with: "Replace the water heater")
            .replacingOccurrences(of: at(6, 9, 0), with: at(0, 8, 40))
        let words = paymentRequestSms(
            businessName: "Lee Plumbing", amountCents: 185_000, currency: .usd,
            description: "Replace the water heater", url: "https://app.loonext.com/pay/Ab3xY9", locale: "en"
        ).replacingOccurrences(of: "\n", with: "\\n")
        let text = ours("m10", at(0, 8, 40), words)
        var answers = customer(texts: [text] + texts, tasks: [], quotes: [finishedQuote()])
        answers["GET /v1/conversations/c1/payment-requests"] = #"{"payment_requests":[\#(asked)]}"#
        try await keepConversation("conversation asked for the money", answers)
        try await keepBehind("conversation asked for the money behind the line", answers) { open in self.behindTheLine(open) }
    }

    /// A bank took back what they paid in the autumn (D365).
    func testAPaymentTheirBankTookBack() async throws {
        let disputed = owed
            .replacingOccurrences(of: #""requested""#, with: #""paid""#)
            .replacingOccurrences(of: #"["mark_paid","remind","cancel"]"#, with: #"["answer_dispute","export_history"]"#)
            .replacingOccurrences(
                of: #"{"id""#,
                with: #"{"state":"disputed","paid_at":"\#(at(60, 9, 0))","disputed_at":"\#(at(1, 9, 0))","dispute":{"answer_by":"\#(at(-9, 16, 0))"},"id""#
            )
        var answers = customer(tasks: [], owesMoney: false)
        answers["GET /v1/conversations/c1/payment-requests"] = #"{"payment_requests":[\#(disputed)]}"#
        try await keepConversation("conversation disputed payment", answers)
        try await keepBehind("conversation disputed payment behind the line", answers) { open in self.behindTheLine(open) }
    }

    func testAQuoteThatRemindsThemByItself() async throws {
        let reminds = quoted.replacingOccurrences(
            of: #""task":null"#, with: #""task":null,"auto_remind":true,"next_reminder_at":"\#(from(hours: 48))""#
        )
        let answers = customer(tasks: [task("t2", "Order the filters")], owesMoney: false, quotes: [reminds])
        try await keepConversation("conversation quote reminds", answers)
        try await keepBehind("conversation quote reminds behind the line", answers) { open in self.behindTheLine(open) }
    }

    func testAQuoteWithSeveralPrices() async throws {
        let prices = quoted.replacingOccurrences(
            of: #""task":null"#,
            with: #""task":null,"options":[{"name":"New 50 gallon heater","amount_cents":185000},{"name":"New tankless heater","amount_cents":395000}]"#
        )
        let draft = prices.replacingOccurrences(of: "viewed", with: "draft")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: #"["send","edit","delete"]"#)
        let no = prices.replacingOccurrences(of: "viewed", with: "declined")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: #"["revise"]"#)
            .replacingOccurrences(of: #""task":null"#, with: #""decided_at":"\#(at(0, 8, 0))","task":null"#)
        let tasks = [task("t2", "Order the filters")]
        try await keepConversation(
            "conversation quote with prices", customer(tasks: tasks, owesMoney: false, quotes: [prices])
        )
        for (name, row) in [("offered", prices), ("draft", draft), ("declined", no)] {
            try await keepBehind(
                "conversation quote with prices \(name) behind the line",
                customer(tasks: tasks, owesMoney: false, quotes: [row])
            ) { open in self.behindTheLine(open) }
        }
    }

    /// Somebody new who wrote in the morning, before anybody was up.
    func testSomebodyNewWhoWasAskedQuestions() async throws {
        let automatic = #","automated":true,"automation":"front_desk""#
        let texts = [
            said("m3", at(0, 6, 36), "outbound", "What's your name?", automatic),
            said("m2", at(0, 6, 35), "inbound", "1214 Cypress Ave, San Rafael"),
            said("m1", at(0, 6, 33), "outbound", "We're out of the office right now.\\n\\nWhat's the address?", automatic),
            said("m0", at(0, 6, 32), "inbound", "Hi, there is water coming through my kitchen ceiling"),
        ]
        let nobody = customer(texts: texts, events: [], tasks: [], owesMoney: false)
        try await keepConversation("conversation new customer asked", nobody)
        let answered = [ours("m4", at(0, 6, 40), "This is Jordan. Keep the water off, I can be there at 8.")]
        try await keepConversation(
            "conversation new customer answered",
            customer(texts: answered + texts, events: [], tasks: [], owesMoney: false)
        )
    }

    func testACustomerWhoWasOfferedTimes() async throws {
        let yes = quoted.replacingOccurrences(of: "viewed", with: "accepted")
            .replacingOccurrences(of: #"["remind","revise","accept","decline","withdraw"]"#, with: #"["undo_acceptance"]"#)
            .replacingOccurrences(of: #""task":null"#, with: #""task":{"id":"t9","booked":false}"#)
        let starts = [at(-2, 8, 0), at(-3, 13, 0), at(-4, 8, 0)]
        let words = DateFormatter()
        words.locale = Locale(identifier: "en_US_POSIX")
        words.dateFormat = "EEE, MMM d 'at' h:mm a"
        let lines = starts.enumerated().map { index, start in
            #"\n\#(index + 1): \#(words.string(from: parseWireTimestamp(start) ?? Date()))"#
        }
        let asked = ours(
            "m8", at(0, 9, 10),
            "Lee Plumbing: when can we come by? Reply with the number that suits you." + lines.joined()
        )
        let times = starts.map { #"{"starts_at":"\#($0)","ends_at":"\#($0)"}"# }
        let answered = [said("m10", at(0, 9, 30), "inbound", "2"), asked]
        for (name, picked, clash, said) in [
            ("conversation offered times", "null", false, [asked]),
            ("conversation picked time", "2", false, answered),
            ("conversation picked time taken", "2", true, answered),
        ] {
            var answers = customer(
                texts: said + texts, tasks: [task("t9", "Replace the water heater"), task("t2", "Order the filters")],
                owesMoney: false, quotes: [yes]
            )
            answers["GET /v1/visit-offers"] = """
            {"offers":[{"id":"o1","task_id":"t9","conversation_id":"c1","picked":\(picked),"clash":\(clash),
             "times":[\(times.joined(separator: ","))]}]}
            """
            try await keepConversation(name, answers)
            try await keepBehind("\(name) behind the line", answers) { open in self.behindTheLine(open) }
        }
    }

    private func behindTheLine(_ open: OpenConversation) -> some View {
        ScrollView {
            WorkPanel(
                who: ["(415) 556-0111", "1214 Cypress Ave, San Rafael, CA"],
                tags: open.detail.tags, memo: "Prefers mornings. Two labs in the yard.",
                work: open.work, money: open.money, memberNames: open.names, canWrite: true, hasFiles: true,
                onRetryMoney: {},
                actions: WorkPanelActions(
                    onRetryTasks: {}, onTaskDone: { _ in }, onNewTask: {}, onOpenTask: { _ in },
                    onOpenGallery: {}, onOpenHistory: {}, onOpenDetails: {}
                )
            ) {
                if let quotes = open.moneyState.quotes, open.moneyState.form.isOpen {
                    QuoteFormView(model: quotes, form: open.moneyState.form, currency: .usd, onSent: {})
                }
            }
        }
    }

    func testWritingAQuoteUnderTheMoneyHeading() async throws {
        let prices = [
            TypedPrice(name: "New 50 gallon heater", amount: "1850"),
            TypedPrice(name: "New tankless heater, with the gas line moved", amount: "3950"),
        ]
        try await keepBehind("conversation writing a quote", writing: [prices[0]]) { open in self.behindTheLine(open) }
        try await keepBehind("conversation writing a quote with prices", writing: prices) { open in
            self.behindTheLine(open)
        }
    }

    func testWhatHappened() async throws {
        try await keepBehind("conversation what happened") { open in
            ScrollView {
                ThreadHistory(
                    controller: open.controller, memberNames: open.names, contactName: "Maria Alvarez",
                    tasks: open.work.tasks, onOpenTask: { _ in }, onOpenMessage: { _ in }
                )
            }
        }
    }

    func testTheCustomer() async throws {
        try await keepBehind("conversation customer") { open in
            ContactPanelSheet(
                controller: open.controller, members: open.controller.members,
                onOpenConversation: { _ in }, onOpenContact: { _ in }, onManageTags: {}
            )
        }
    }

    func testTheMenu() async throws {
        try await keepBehind("conversation menu") { open in self.menu(open) }
        try await keepBehind("conversation menu later") { open in self.menu(open, openedId: ConversationActionId.later) }
        try await keepBehind("conversation menu serious") { open in
            self.menu(open, openedId: ConversationActionId.stopBlockDelete)
        }
    }

    private func menu(_ open: OpenConversation, openedId: String? = nil) -> ConversationSheet {
        ConversationSheet(
            controller: open.controller, detail: open.detail, onFind: {}, onAssign: {},
            onMarkUnread: {}, onCatchUp: {}, onOptOut: {}, onRevokeOptOut: {}, onBlock: {}, onDismiss: {},
            onDeleteConversation: {}, canWrite: true, openedId: openedId
        )
    }
}

/// A conversation that has been read, for what is drawn from it.
@MainActor
private struct OpenConversation {
    let controller: ThreadController
    let detail: ConversationDetail
    let moneyState: ThreadMoneyState
    let money: ThreadMoney
    let work: ThreadWork
    let names: [String: String]
}

@MainActor
private func conversationController(_ graph: AppGraph) -> ThreadController {
    ThreadController(
        repo: MessagingRepository(api: graph.api),
        meApi: graph.meApi,
        contacts: ContactMutations(
            api: graph.api, multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
        ),
        companyId: "co1", conversationId: "c1", meUserId: "u1", tickTask: { _, _, _ in }
    )
}

/// Reads a conversation the way its screen does, and draws one part of it.
private struct BehindTheConversation<Shown: View>: View {
    let graph: AppGraph
    let me: Me
    /// The prices of a new quote that is being written.
    var writing: [TypedPrice] = []
    @ViewBuilder let shown: @MainActor (OpenConversation) -> Shown

    @State private var controller: ThreadController?
    @State private var money = ThreadMoneyState()
    @State private var work = ThreadWorkState()

    var body: some View {
        VStack(spacing: 0) {
            if let controller, let detail = controller.conversation {
                let open = read(controller, detail)
                let trip = TripToRead(open.work, controller)
                shown(open).task(id: trip) { await work.readTrip(trip, companyId: "co1", api: graph.api) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(BrandColor.paper)
        .modifier(
            ThreadPaymentsHost(
                api: graph.api,
                contacts: ContactMutations(
                    api: graph.api, multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
                ),
                companyId: "co1", conversationId: "c1", role: "owner", money: money,
                messageLocale: "en", businessName: nil, country: nil, paymentChangedTick: 0, onSent: {}
            )
        )
        .modifier(
            ThreadQuotesHost(
                api: graph.api, companyId: "co1", conversationId: "c1", quoteChangedTick: 0,
                onNotice: { _ in }, money: money
            )
        )
        .task {
            money.canSee = true
            if !writing.isEmpty {
                money.form.work = "Replace the water heater"
                money.form.prices = writing
                money.form.isNew = true
            }
            let opened = conversationController(graph)
            opened.start()
            controller = opened
        }
    }

    private func read(_ controller: ThreadController, _ detail: ConversationDetail) -> OpenConversation {
        let names = memberNames(controller.members, locale: "en")
        let read = ThreadMoney(
            money, canAct: true, offered: Set(controller.offers.map(\.task_id)), locale: "en", onBook: { _ in }, onSent: {}
        )
        return OpenConversation(
            controller: controller,
            detail: detail,
            moneyState: money,
            money: read,
            work: ThreadWork(
                work, controller: controller, money: read,
                viewer: WorkViewer(userId: "u1", memberNames: names, canWrite: true, canText: true),
                locale: "en", zone: .current, onBookTask: { _ in }, onShowNote: { _ in }
            ),
            names: names
        )
    }
}
