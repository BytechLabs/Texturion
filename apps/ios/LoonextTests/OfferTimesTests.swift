import XCTest

@testable import Loonext

/// Letting a customer pick when to come (D277): the same cases as the web's `offer-times.test.tsx`.
@MainActor
final class OfferTimesTests: XCTestCase {
    private let previewRoute = "POST /v1/visit-offers/preview"
    private let sendRoute = "POST /v1/visit-offers"

    private func task(due: String? = nil, booked: Bool = false, done: Bool = false, canText: Bool = true) -> PlannerTask {
        PlannerTask(
            id: "t1", title: "Repipe the bath", due: due, done: done, booked: booked, minutes: 120,
            assignee_ids: ["sam"],
            customer_text: canText ? CustomerText(customer: "Maria Alvarez") : nil
        )
    }

    /// From Monday 4 January 2027, with Sam off on the weekend.
    private func week(_ task: PlannerTask) -> PlannerWeek {
        let days = (0 ..< 14).map { PlannerClock.shift("2027-01-04", by: $0) }
        let working = Dictionary(uniqueKeysWithValues: days.enumerated().map { index, day in
            (day, PlannerDay(off: index % 7 > 4, start: "08:00", end: "17:00", free: "08:00"))
        })
        return PlannerWeek(
            today: "2027-01-04", days: days,
            people: [PlannerPerson(id: "sam", name: "Sam", hours: [:], own_hours: false, days: working)],
            tasks: [task], bookings: [], more_tasks: false
        )
    }

    private func time(_ day: String, _ start: String = "08:00", _ end: String = "10:00") -> OfferedTime {
        OfferedTime(date: "2027-01-\(day)", start: start, end: end)
    }

    /// The server's answer about these times. The one on the 6th is taken.
    private func preview(_ times: [OfferedTime]) -> String {
        let rows = times.map { time in
            #"{"date":"\#(time.date)","start":"\#(time.start)","end":"\#(time.end)","busy":\#(time.date == "2027-01-06")}"#
        }
        let lines = times.enumerated().map { #"\n\#($0 + 1): \#($1.date) at \#($1.start)"# }
        return """
        {"assignee_ids":["sam"],"times":[\(rows.joined(separator: ","))],
         "text":"Brightside: when can we come by?\(lines.joined())"}
        """
    }

    private var suggested: [OfferedTime] { [time("05"), time("06"), time("07")] }

    private func open(
        _ server: AnsweringServer, due: String? = nil, dates: [String] = ["2027-01-05"],
        times: BookingTimes = BookingTimes(start: "08:00", end: "10:00")
    ) -> OfferTimesModel {
        let task = task(due: due)
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        return OfferTimesModel(
            week: week(task), task: task, people: ["sam"], dates: dates, times: times,
            api: VisitOffersApi(api: api, companyId: "co1")
        )
    }

    private func answering() -> AnsweringServer {
        AnsweringServer([previewRoute: preview(suggested), sendRoute: #"{"id":"o1","message_id":"m1"}"#])
    }

    private func sent(_ route: String, by server: AnsweringServer) async -> [JSONValue] {
        await server.sent.filter { $0.route == route }.compactMap(\.body)
    }

    private func days(_ body: JSONValue?) -> [String] {
        guard case .array(let times)? = body?["times"] else { return [] }
        return times.compactMap { $0["date"]?.stringValue }
    }

    // MARK: - When the button is there

    func testOnlyANewVisitForACustomerWhoCanBeTextedCanBeOffered() {
        let booking = PlannerBooking(
            id: "b1", task_id: "t1", assignee_id: "sam", date: "2027-01-05", start: "08:00", end: "10:00"
        )
        XCTAssertTrue(task().canBeOffered())
        XCTAssertFalse(task(canText: false).canBeOffered())
        XCTAssertFalse(task(booked: true).canBeOffered())
        XCTAssertFalse(task(done: true).canBeOffered())
        XCTAssertFalse(task().canBeOffered(editing: booking))
        XCTAssertFalse(task().canBeOffered(repeats: TaskRepeatChoice.allCases.first))
    }

    // MARK: - What goes out

    func testTheTextIsTheServersAndGoesOutAsItWasRead() async throws {
        let server = answering()
        let model = open(server)
        XCTAssertTrue(model.isWaiting)
        XCTAssertFalse(model.isReady)
        await model.load()
        XCTAssertEqual(model.question, "Brightside: when can we come by?")
        XCTAssertEqual(model.rows.map(\.line), [
            "1: 2027-01-05 at 08:00", "2: 2027-01-06 at 08:00", "3: 2027-01-07 at 08:00",
        ])
        XCTAssertEqual(model.rows.map(\.isBusy), [false, true, false])
        XCTAssertFalse(model.canAdd)
        let asked = await sent(previewRoute, by: server)
        XCTAssertEqual(asked.first?["minutes"], .number(120))
        XCTAssertNil(asked.first?["times"])

        let went = await model.send()
        XCTAssertTrue(went)
        let bodies = await sent(sendRoute, by: server)
        XCTAssertEqual(bodies.count, 1)
        let body = try XCTUnwrap(bodies.first)
        XCTAssertEqual(body["task_id"], .string("t1"))
        XCTAssertEqual(body["assignee_ids"], .array([.string("sam")]))
        XCTAssertEqual(body["text"]?.stringValue?.components(separatedBy: "\n").count, 4)
        guard case .array(let times)? = body["times"] else { return XCTFail("no times") }
        XCTAssertEqual(times.map { $0["busy"] }, [.bool(false), .bool(true), .bool(false)])
    }

    func testATimeAfterTheDayTheTaskIsDueSaysSo() async {
        let model = open(answering(), due: "2027-01-05")
        await model.load()
        XCTAssertEqual(model.rows.map { model.pastDue($0)?.due }, [nil, "2027-01-05", "2027-01-05"])
        XCTAssertEqual(model.pastDue(model.rows[2])?.text(locale: "en"), "After its due date, Tue Jan 5")
    }

    func testTheDaysAlreadyChosenAreOffered() async {
        let server = answering()
        let two = open(server, dates: ["2027-01-08", "2027-01-05"])
        XCTAssertTrue(two.isWaiting)
        await server.answer(previewRoute, with: preview([time("05"), time("08")]))
        await two.load()
        XCTAssertTrue(two.isReady)
        let asked = await sent(previewRoute, by: server)
        XCTAssertEqual(days(asked.last), ["2027-01-05", "2027-01-08"])

        // More than a text can hold, so the server picks.
        let four = open(server, dates: ["05", "06", "07", "08"].map { "2027-01-\($0)" })
        XCTAssertNil(four.ask.times)
    }

    func testAWholeNightOrNoTimeAtAllIsNotALengthToAskFor() async {
        let server = answering()
        await open(server, times: BookingTimes(start: "08:00", end: "08:00")).load()
        await open(server, times: BookingTimes(start: "08:00", end: "21:00")).load()
        let asked = await sent(previewRoute, by: server)
        XCTAssertEqual(asked.map { $0["minutes"] }, [nil, nil])
    }

    // MARK: - Changing a time

    func testAChangedTimeKeepsItsLengthAndWaitsForTheNewText() async throws {
        let server = answering()
        let model = open(server)
        await model.load()
        let first = try XCTUnwrap(model.rows.first)
        model.toggle(first.id)
        XCTAssertEqual(model.openId, first.id)
        model.setStart(first.id, to: "13:00")
        XCTAssertEqual(model.rows.first?.time, time("05", "13:00", "15:00"))
        XCTAssertFalse(model.isReady)

        await server.answer(previewRoute, with: preview([time("05", "13:00", "15:00"), time("06"), time("07")]))
        await model.load()
        XCTAssertTrue(model.isReady)
        XCTAssertEqual(model.rows.first?.line, "1: 2027-01-05 at 13:00")
        // Pressing another time puts them in the order they are read, and the one on the 5th goes last.
        model.change(first.id) { $0.date = "2027-01-11" }
        XCTAssertEqual(model.number(of: first), 3)
        XCTAssertEqual(model.rows.first?.id, first.id)
        model.toggle(first.id)
        XCTAssertEqual(model.rows.last?.id, first.id)
        XCTAssertNil(model.openId)
    }

    func testATimeCanBeLeftOutUntilTwoAreLeftAndAnotherAdded() async throws {
        let server = answering()
        let model = open(server)
        await model.load()
        model.remove(try XCTUnwrap(model.rows.last?.id))
        XCTAssertFalse(model.canRemove)
        XCTAssertTrue(model.canAdd)
        XCTAssertFalse(model.isReady)

        await server.answer(previewRoute, with: preview([time("05"), time("06")]))
        await model.load()
        let went = await model.send()
        XCTAssertTrue(went)
        let bodies = await sent(sendRoute, by: server)
        XCTAssertEqual(days(bodies.last), ["2027-01-05", "2027-01-06"])

        model.add()
        XCTAssertEqual(model.rows.last?.time, time("07"))
        XCTAssertEqual(model.openId, model.rows.last?.id)
        XCTAssertFalse(model.canAdd)
    }

    func testATimeThatEndsAsItStartsIsNeitherAskedAboutNorSent() async throws {
        let server = answering()
        let model = open(server)
        await model.load()
        model.change(try XCTUnwrap(model.rows.first?.id)) { $0.end = "08:00" }
        await model.load()
        let went = await model.send()
        XCTAssertFalse(went)
        let asked = await sent(previewRoute, by: server)
        XCTAssertEqual(asked.count, 1)
    }

    func testRefusedTimesSayWhyAndCanStillBeChanged() async throws {
        let server = answering()
        await server.answer(
            previewRoute, status: 422,
            with: #"{"error":{"code":"validation_failed","message":"Choose two or three different times."}}"#
        )
        let model = open(server, dates: ["2027-01-05", "2027-01-06"])
        await model.load()
        guard case .refused(let message)? = model.failure else { return XCTFail("not refused") }
        XCTAssertEqual(message, "Choose two or three different times.")
        XCTAssertFalse(model.isWaiting)
        XCTAssertFalse(model.isReady)
        XCTAssertEqual(model.rows.map(\.line), [nil, nil])

        await server.answer(previewRoute, status: 503, with: "{}")
        model.retry()
        await model.load()
        guard case .notLoaded? = model.failure else { return XCTFail("nothing to try again") }
    }

    // MARK: - Pressing again

    func testPressingTwiceSendsOneText() async {
        let server = answering()
        let model = open(server)
        await model.load()
        async let first = model.send()
        async let second = model.send()
        let went = await [first, second]
        XCTAssertEqual(went.filter { $0 }.count, 1)
        let bodies = await sent(sendRoute, by: server)
        XCTAssertEqual(bodies.count, 1)
    }

    func testTheSameOfferIsAskedAboutAgainWhenNobodyAnswered() async {
        let server = answering()
        await server.answer(sendRoute, status: 503, with: "{}")
        let model = open(server)
        await model.load()
        let first = await model.send()
        XCTAssertFalse(first)
        XCTAssertNotNil(model.sendFailure)
        XCTAssertTrue(model.isReady)

        await server.answer(sendRoute, status: 200, with: #"{"id":"o1"}"#)
        let second = await model.send()
        XCTAssertTrue(second)
        let ids = await sent(sendRoute, by: server).map { $0["id"] }
        XCTAssertEqual(ids.count, 2)
        XCTAssertEqual(ids[0], ids[1])
    }

    func testARefusedOfferIsLookedAtAgainAndSentAsANewOne() async {
        let server = answering()
        await server.answer(
            sendRoute, status: 409,
            with: #"{"error":{"code":"conflict","message":"One of these times was just taken."}}"#
        )
        let model = open(server)
        await model.load()
        let first = await model.send()
        XCTAssertFalse(first)
        XCTAssertEqual(model.sendFailure, "One of these times was just taken.")
        XCTAssertFalse(model.isReady)

        await server.answer(sendRoute, status: 201, with: #"{"id":"o2"}"#)
        await model.load()
        let second = await model.send()
        XCTAssertTrue(second)
        let ids = await sent(sendRoute, by: server).compactMap { $0["id"]?.stringValue }
        XCTAssertEqual(Set(ids).count, 2)
    }
}

/// What a task and its conversation say while the customer has times to pick from.
@MainActor
final class VisitOfferTests: XCTestCase {
    private let utc = TimeZone(identifier: "UTC")!
    private var clock: TaskClock {
        TaskClock(now: parseWireTimestamp("2027-01-04T12:00:00Z") ?? Date(), in: utc)
    }

    private func offer(_ id: String = "o1", picked: Int? = nil, in conversationId: String = "c1") -> VisitOffer {
        VisitOffer(
            id: id, task_id: "t1", conversation_id: conversationId,
            times: [
                VisitOffer.Time(starts_at: "2027-01-06T08:00:00Z", ends_at: "2027-01-06T10:00:00Z"),
                VisitOffer.Time(starts_at: "2027-01-07T13:00:00Z", ends_at: "2027-01-07T15:00:00Z"),
            ],
            picked: picked
        )
    }

    func testItSaysWhichTimesAreOutOrTheOneTheyPicked() {
        XCTAssertEqual(offer().line(clock: clock, locale: "en", phone: utc), "Waiting for them to pick")
        XCTAssertEqual(offer().timesLine(clock: clock, locale: "en", phone: utc), "Wed 8 AM, Thu 1 PM")
        XCTAssertEqual(offer(picked: 2).line(clock: clock, locale: "en", phone: utc), "They picked Thu 1 PM")
        XCTAssertNil(offer(picked: 3).pickedTime)
    }

    func testWhereNothingElseSaysWhoseItIsTheLineHasTheName() {
        func line(_ at: String?, _ locale: String) -> String {
            VisitOffer.line(pickedAt: at, name: "Maria", clock: clock, locale: locale, phone: utc)
        }
        XCTAssertEqual(line(nil, "en"), "Maria is picking a time")
        XCTAssertEqual(line("2027-01-07T13:00:00Z", "en"), "Maria picked Thu\u{00A0}1\u{00A0}PM")
        XCTAssertEqual(line("2027-01-07T13:00:00Z", "fr-CA"), "Maria a choisi : jeu.\u{00A0}13\u{00A0}h")
    }

    func testAPhoneElsewhereIsToldTheZoneOnce() throws {
        let tokyo = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let line = offer().timesLine(clock: clock, locale: "en", phone: tokyo)
        let sign = TimestampFormat.zoneSign(clock.now, locale: "en", timeZone: utc)
        XCTAssertEqual(line, "Wed 8 AM, Thu 1 PM \(sign)")
    }

    func testAnAnswerStaysOverNewerTimesForTheSameTask() {
        XCTAssertEqual([offer("answered", picked: 1), offer("newer")].byTask["t1"]?.id, "answered")
    }

    func testAnHourInFrenchStaysInOnePiece() {
        XCTAssertEqual(
            "1: mar. 5 janv. à 8 h 00".withWholeHours, "1: mar. 5 janv. à 8\u{00A0}h\u{00A0}00"
        )
        XCTAssertEqual("9 h – 11 h, 3 heures".withWholeHours, "9\u{00A0}h – 11\u{00A0}h, 3 heures")
        XCTAssertEqual("Tue, Jan 5 at 8:00 AM".withWholeHours, "Tue, Jan 5 at 8:00 AM")
        XCTAssertEqual(
            offer(picked: 2).line(clock: clock, locale: "fr-CA", phone: utc), "Heure choisie : jeu. 13\u{00A0}h"
        )
        XCTAssertEqual(offer().timesLine(clock: clock, locale: "fr-CA", phone: utc), "Mer. 8\u{00A0}h, jeu. 13\u{00A0}h")
    }

    // MARK: - For you

    func testARowSaysTheTimeACustomerPicked() {
        func why(missed: ForYouMissedCall? = nil, _ offers: [VisitOffer]) -> String {
            WaitingCustomer(
                conversationId: "c1", at: "2027-01-04T11:00:00Z", isNew: false, contact: nil, said: nil, missed: missed
            )
            .why(picked: offers.pickedByConversation["c1"], clock: clock, locale: "en")
        }
        let zone = TimeZone.current
        let picked = "\(offer(picked: 2).line(clock: clock, locale: "en", phone: zone)), not booked yet"
        XCTAssertEqual(why([offer("other", picked: 1, in: "c2"), offer(picked: 2)]), picked)
        // Still waiting for them, or an answer that isn't one of the times.
        let nothing = why([])
        XCTAssertNotEqual(nothing, picked)
        XCTAssertEqual(why([offer()]), nothing)
        XCTAssertEqual(why([offer(picked: 3)]), nothing)
        XCTAssertEqual(
            why(missed: ForYouMissedCall(at: "2027-01-04T11:30:00Z", voicemail: false), [offer(picked: 2)]),
            AppStrings.translate("en", "thread.sysMissedCall")
        )
    }

    func testEverybodysOffersComeInOneRequest() async throws {
        let server = AnsweringServer(["GET /v1/visit-offers": #"""
        {"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","picked":1,"clash":true,"times":[]},
                   {"id":"o2","task_id":"t2","conversation_id":"c2","picked":null,"times":[]}]}
        """#])
        let api = VisitOffersApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api, companyId: "co1")
        let found = try await api.offers()
        XCTAssertEqual(found.map(\.clash), [true, false])
        let asked = await server.sent.map(\.route)
        XCTAssertEqual(asked, ["GET /v1/visit-offers"])
    }

    // MARK: - The task

    private func task(picked: Int?) async throws -> (AnsweringServer, TaskDetailModel) {
        let server = AnsweringServer([
            "GET /v1/tasks/t1": #"""
            {"id":"t1","company_id":"co1","conversation_id":"c1","title":"Repipe the bath","description":"","done":false,
             "status":"open","created_by_user_id":"u1","created_at":"2027-01-01T00:00:00Z",
             "updated_at":"2027-01-01T00:00:00Z"}
            """#,
            "GET /v1/visit-offers": """
            {"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","picked":\(picked.map(String.init) ?? "null"),
             "times":[{"starts_at":"2027-01-06T08:00:00Z","ends_at":"2027-01-06T10:00:00Z"},
                      {"starts_at":"2027-01-07T13:00:00Z","ends_at":"2027-01-07T15:00:00Z"}]}]}
            """,
            "POST /v1/visit-offers/o1/book": #"{"task_id":"t1"}"#,
            "DELETE /v1/visit-offers/o1": "{}",
        ])
        let model = TaskDetailModel(
            graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "co1", taskId: "t1"
        )
        await model.load()
        await model.loadOffer()
        await server.answer("GET /v1/visit-offers", with: #"{"offers":[]}"#)
        return (server, model)
    }

    private func routes(_ server: AnsweringServer, to method: String) async -> [String] {
        await server.sent.map(\.route).filter { $0.hasPrefix(method) }
    }

    private func waitUntilChanged(_ model: TaskDetailModel) async throws {
        for _ in 0 ..< 100 where model.isChangingOffer { try await Task.sleep(for: .milliseconds(20)) }
    }

    func testATaskBooksThePickedTimeOnce() async throws {
        let (server, model) = try await task(picked: 2)
        let offer = try XCTUnwrap(model.offer)
        XCTAssertEqual(offer.pickedTime?.starts_at, "2027-01-07T13:00:00Z")
        model.bookPicked(offer)
        model.bookPicked(offer)
        XCTAssertTrue(model.isChangingOffer)
        try await waitUntilChanged(model)
        let booked = await routes(server, to: "POST")
        XCTAssertEqual(booked, ["POST /v1/visit-offers/o1/book"])
        XCTAssertNil(model.offer)
    }

    func testNobodyTextsThemThatItIsBookedBeforeSomebodyPressesSend() async throws {
        let (server, model) = try await task(picked: 2)
        await server.answer("POST /v1/visit-offers/o1/book", with: #"""
        {"task_id":"t1","offers":[{"id":"s1","task_id":"t1","conversation_id":"c1","body":"You're booked for Thu 1 PM.",
         "recipient":"Maria Alvarez","phone_e164":"+14165550142","sends_at":null}]}
        """#)
        AppRouter.shared.notice = nil
        model.bookPicked(try XCTUnwrap(model.offer))
        try await waitUntilChanged(model)
        XCTAssertEqual(AskToText.shared.question?.offers.map(\.id), ["s1"])
        XCTAssertNil(AppRouter.shared.notice)
        let sent = await routes(server, to: "POST")
        XCTAssertEqual(sent, ["POST /v1/visit-offers/o1/book"])
        AskToText.shared.close()
    }

    func testATaskStopsWaiting() async throws {
        let (server, model) = try await task(picked: nil)
        model.stopWaiting(for: try XCTUnwrap(model.offer))
        try await waitUntilChanged(model)
        let ended = await routes(server, to: "DELETE")
        XCTAssertEqual(ended, ["DELETE /v1/visit-offers/o1"])
        XCTAssertNil(model.offer)
    }

    // MARK: - The conversation

    private var bookedTasks: [String] = []

    private func work(picked: Int?, clash: Bool = false) async throws -> (AnsweringServer, ThreadController, ThreadWork) {
        let soon = Date().addingTimeInterval(3 * 86_400)
        let answer = picked.map(String.init) ?? "null"
        let server = AnsweringServer([
            "GET /v1/conversations/c1": #"""
            {"id":"c1","company_id":"co1","contact_id":"k1","phone_number_id":"n1","status":"open","is_spam":false,
             "last_message_at":"2027-01-04T12:00:00Z","created_at":"2027-01-01T00:00:00Z","updated_at":"2027-01-04T12:00:00Z",
             "contact":{"id":"k1","name":"Maria Alvarez","phone_e164":"+14155550111"},"messages":{"data":[],"next_cursor":null}}
            """#,
            "GET /v1/conversations/c1/tasks": #"""
            {"data":[{"id":"t1","company_id":"co1","conversation_id":"c1","title":"Repipe the bath","description":"",
             "done":false,"status":"open","created_by_user_id":"u1","created_at":"2027-01-01T00:00:00Z",
             "updated_at":"2027-01-01T00:00:00Z"}]}
            """#,
            "GET /v1/visit-offers": """
            {"offers":[{"id":"o1","task_id":"t1","conversation_id":"c1","picked":\(answer),"clash":\(clash),
             "times":[{"starts_at":"\(encodeDueAt(soon))","ends_at":"\(encodeDueAt(soon.addingTimeInterval(7200)))"},
                      {"starts_at":"\(encodeDueAt(soon.addingTimeInterval(86_400)))","ends_at":"\(encodeDueAt(soon.addingTimeInterval(90_000)))"}]}]}
            """,
            "POST /v1/visit-offers/o1/book": #"{"task_id":"t1"}"#,
        ])
        let graph = AppGraph(sessionStore: signedInStore(), transport: server)
        let controller = ThreadController(
            repo: MessagingRepository(api: graph.api),
            meApi: graph.meApi,
            contacts: ContactMutations(
                api: graph.api, multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
            ),
            companyId: "co1", conversationId: "c1", meUserId: "u1", tickTask: { _, _, _ in }
        )
        controller.start()
        for _ in 0 ..< 100 where controller.offers.isEmpty || controller.conversationTasks == nil {
            try await Task.sleep(for: .milliseconds(20))
        }
        let work = ThreadWork(
            ThreadWorkState(), controller: controller, money: ThreadMoney(),
            viewer: WorkViewer(userId: "u1", memberNames: [:], canWrite: true, canText: true),
            locale: "en", zone: .current, onBookTask: { [weak self] in self?.bookedTasks.append($0) }, onShowNote: { _ in }
        )
        return (server, controller, work)
    }

    func testWhileTheyPickTheLineWaitsQuietly() async throws {
        let (_, _, work) = try await work(picked: nil)
        let lead = try XCTUnwrap(work.lead)
        XCTAssertTrue(lead.isQuiet)
        XCTAssertEqual(lead.title, "Repipe the bath")
        XCTAssertEqual(lead.detail, "Waiting for them to pick")
        XCTAssertNil(lead.step)
        XCTAssertEqual(work.tasks.first?.line, "Waiting for them to pick")
    }

    func testATimeThatIsTakenByNowIsSaidAndAnotherOneIsOffered() async throws {
        let (_, _, free) = try await work(picked: 2)
        XCTAssertEqual(free.lead?.warns, false)
        XCTAssertEqual(free.tasks.first?.clash, false)
        let (_, _, taken) = try await work(picked: 2, clash: true)
        let lead = try XCTUnwrap(taken.lead)
        XCTAssertTrue(lead.warns)
        XCTAssertEqual(lead.detail, "Not free then")
        XCTAssertEqual(lead.tone, .plain)
        XCTAssertEqual(lead.step?.label, "Book a time")
        lead.step?.actions.first?.onSelect()
        XCTAssertEqual(bookedTasks, ["t1"])
        XCTAssertEqual(taken.tasks.first?.clash, true)
    }

    func testATimeTheyPickedIsBookedFromTheLine() async throws {
        let (server, controller, work) = try await work(picked: 2)
        let lead = try XCTUnwrap(work.lead)
        XCTAssertEqual(lead.tone, .good)
        XCTAssertTrue(lead.title.hasPrefix("They picked "))
        XCTAssertEqual(lead.detail, "Repipe the bath")
        XCTAssertEqual(lead.step?.label, "Book it")
        lead.step?.actions.first?.onSelect()
        lead.step?.actions.first?.onSelect()
        for _ in 0 ..< 100 where controller.notice == nil {
            try await Task.sleep(for: .milliseconds(20))
        }
        XCTAssertEqual(controller.notice?.text, "Booked.")
        let booked = await server.sent.filter { $0.route == "POST /v1/visit-offers/o1/book" }
        XCTAssertEqual(booked.count, 1)
    }
}
