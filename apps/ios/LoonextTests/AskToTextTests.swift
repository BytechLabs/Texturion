import SwiftUI
import XCTest

@testable import Loonext

/// D317: nothing texts a customer until somebody presses Send. Web twin: `ask-to-text.test.tsx`.
@MainActor
final class AskToTextTests: XCTestCase {
    private let send = "POST /v1/scheduled-messages/send"
    private let drop = "POST /v1/scheduled-messages/drop"
    private var server = AnsweringServer([:])
    private var asking = AskToText()

    private static let words = "Harbour Painting: your visit has moved to Thursday, January 7 at 9 AM. "
        + "Reply here if that doesn't work."

    override func setUp() async throws {
        UiLocaleStore.shared.setUserLocale("en")
        server = AnsweringServer([drop: ""])
        asking = AskToText()
        AppRouter.shared.notice = nil
    }

    override func tearDown() async throws {
        AskToText.shared.close()
        AppRouter.shared.notice = nil
        UiLocaleStore.shared.setUserLocale(nil)
    }

    private func offer(
        _ id: String, _ recipient: String?, task: String? = nil, body: String? = nil, sendsAt: String? = nil,
        visit: OfferedVisit? = nil
    ) -> TextOffer {
        TextOffer(
            id: id, task_id: task ?? "task-\(id)", conversation_id: "cv-\(id)",
            body: body ?? "Your appointment is now Thu 9 AM, \(id).", recipient: recipient,
            phone_e164: "+14165550142", sends_at: sendsAt, visit: visit
        )
    }

    private var maria: TextOffer { offer("a", "Maria Lopez") }

    private func moved(_ undo: @escaping @MainActor () -> Void = {}) -> ThreadNotice {
        Toast.undoable(id: 1, text: "Moved to Thu, Jan 7.", locale: "en", undo: undo)
    }

    private func ask(_ tasks: [String] = [], _ offers: [TextOffer], done: ThreadNotice? = nil) {
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        asking.changed(tasks: tasks, offers: offers, done: done, api: api, companyId: "co-1")
    }

    private func answered(_ ids: String...) async {
        let sent = ids.map { #"{"id":"\#($0)","sends_at":null}"# }.joined(separator: ",")
        await server.answer(send, with: #"{"sent":[\#(sent)]}"#)
    }

    private func asked() async -> [String] { await server.sent.map(\.route) }

    private func body(_ index: Int = 0) async -> JSONValue? { await server.sent[index].body }

    private func text(_ id: String, _ words: String? = nil) -> JSONValue {
        var text: [String: JSONValue] = ["id": .string(id)]
        if let words { text["body"] = .string(words) }
        return .object(text)
    }

    // MARK: - The question

    func testWhoOptedOutIsNamedAndNotAskedAbout() {
        var ana = offer("b", "Ana Whitfield")
        ana.opted_out = true
        ask([], [maria, ana], done: moved())
        XCTAssertEqual(asking.question?.title("en"), "Text Maria Lopez about it?")
        XCTAssertEqual(
            asking.question.flatMap { TextQuestion.whoOptedOut($0.optedOut, "en") },
            "Ana Whitfield opted out and can’t be texted."
        )

        // With nobody left to ask about, it is an ordinary notice.
        asking.close()
        ask([], [ana], done: moved())
        XCTAssertNil(asking.question)
        XCTAssertEqual(
            AppRouter.shared.notice?.text, "Moved to Thu, Jan 7. Ana Whitfield opted out and can’t be texted."
        )
        XCTAssertNotNil(AppRouter.shared.notice?.action)
    }

    func testSendsNothingUntilSendIsPressed() async {
        await answered("a")
        ask(["task-a"], [maria], done: moved())
        XCTAssertEqual(asking.question?.title("en"), "Text Maria Lopez about it?")
        XCTAssertEqual(asking.question?.done?.text, "Moved to Thu, Jan 7.")
        XCTAssertNil(AppRouter.shared.notice)
        var routes = await asked()
        XCTAssertEqual(routes, [])

        await asking.send()
        XCTAssertNil(asking.question)
        XCTAssertEqual(AppRouter.shared.notice?.text, "Sending to Maria Lopez.")
        routes = await asked()
        XCTAssertEqual(routes, [send])
        let texts = await body()
        XCTAssertEqual(texts, .object(["texts": .array([text("a")])]))
    }

    func testSendsTheWordsSomebodyChanged() async {
        await answered("a")
        ask([], [maria])
        asking.write("  ", for: "a")
        XCTAssertEqual(asking.question?.canSend, false)
        asking.write("We come at ten instead.", for: "a")
        await asking.send()
        let texts = await body()
        XCTAssertEqual(texts, .object(["texts": .array([text("a", "We come at ten instead.")])]))
    }

    func testDontSendDropsIt() async {
        ask([], [maria])
        await asking.dontSend()
        XCTAssertNil(asking.question)
        let routes = await asked()
        XCTAssertEqual(routes, [drop])
        let ids = await body()
        XCTAssertEqual(ids, .object(["ids": .array([.string("a")])]))
    }

    func testAsksOnceAboutSeveralAndLeavesOutWhoIsUnticked() async {
        await answered("a", "c")
        ask([], [maria, offer("b", nil), offer("c", "Ana")])
        XCTAssertEqual(asking.question?.title("en"), "Text 3 customers about it?")
        XCTAssertEqual(asking.question?.offers[1].name("en"), "(416) 555-0142")
        asking.toggle("b")
        await asking.send()
        let routes = await asked()
        XCTAssertEqual(routes, [send, drop])
        let texts = await body()
        XCTAssertEqual(texts, .object(["texts": .array([text("a"), text("c")])]))
        let ids = await body(1)
        XCTAssertEqual(ids, .object(["ids": .array([.string("b")])]))
        XCTAssertEqual(AppRouter.shared.notice?.text, "Sending to 2 customers.")
    }

    func testWithEverybodyUntickedThereIsNothingToSend() {
        ask([], [maria, offer("b", "Ana")])
        asking.toggle("a")
        asking.toggle("b")
        XCTAssertEqual(asking.question?.canSend, false)
        asking.toggle("b")
        XCTAssertEqual(asking.question?.canSend, true)
    }

    func testTwoChangesAreOneQuestionWithOnlyTheNewestTextAboutEachTask() {
        ask(["task-a"], [maria], done: moved())
        ask(["task-b"], [offer("b", "Ana")])
        XCTAssertEqual(asking.question?.title("en"), "Text 2 customers about it?")
        XCTAssertNil(asking.question?.done)
        ask(["task-a"], [offer("a2", "Maria Lopez", task: "task-a")])
        XCTAssertEqual(asking.question?.offers.map(\.id), ["b", "a2"])
        // Put back, so there is nothing to tell them anymore.
        ask(["task-a", "task-b"], [])
        XCTAssertNil(asking.question)
    }

    func testUndoTakesTheQuestionAway() async {
        var undone = 0
        ask(["task-a"], [maria], done: moved { undone += 1 })
        asking.undo()
        XCTAssertEqual(undone, 1)
        XCTAssertNil(asking.question)
        let routes = await asked()
        XCTAssertEqual(routes, [])
    }

    func testStaysWithItsWordsWhenItCouldNotBeSent() async {
        await server.answer(send, status: 422, with: "{}")
        ask([], [maria])
        asking.write("We come at ten instead.", for: "a")
        await asking.send()
        XCTAssertEqual(asking.question?.failure, "That text wasn’t sent. Try again.")
        XCTAssertEqual(asking.question?.words(of: maria), "We come at ten instead.")
        XCTAssertFalse(asking.isBusy)
        await answered("a")
        await asking.send()
        XCTAssertNil(asking.question)
    }

    func testSaysSomethingWentWrongWhenItCouldNotBeDropped() async {
        await server.answer(drop, status: 422, with: "{}")
        ask([], [maria])
        await asking.dontSend()
        XCTAssertEqual(asking.question?.failure, "Something went wrong. Try again.")
    }

    func testEachOfSeveralSaysItsNewTimeOnTheClockOfTheVisit() throws {
        let now = try XCTUnwrap(parseWireTimestamp("2026-12-23T15:00:00Z"))
        let toronto = try XCTUnwrap(TimeZone(identifier: "America/Toronto"))
        func says(_ at: String?, _ on: String? = nil, locale: String = "en", phone: TimeZone? = nil) -> String? {
            offer("a", "Maria", visit: OfferedVisit(at: at, on: on, timezone: "America/Toronto"))
                .newTime(locale: locale, now: now, phone: phone ?? toronto)
        }
        XCTAssertEqual(says("2026-12-24T14:00:00Z"), "Tomorrow 9 AM")
        XCTAssertEqual(says("2027-01-15T14:00:00Z"), "Jan 15, 9 AM")
        XCTAssertEqual(says("2027-01-15T14:00:00Z", phone: .gmt), "Jan 15, 9 AM EST")
        XCTAssertEqual(says(nil, "2027-01-15"), "Jan 15")
        XCTAssertEqual(says(nil), "Canceled")
        XCTAssertEqual(says(nil, locale: MessageLocale.frCA), "Annulé")
        // About something else, so the text speaks for itself.
        XCTAssertNil(maria.newTime(locale: "en"))
        XCTAssertNil(says("not a time"))
    }

    func testOneTextOfSeveralIsOpenAtATimeAndEachGoesWithItsOwnWords() async {
        await answered("a", "b", "c")
        ask([], [maria, offer("b", "Ana"), offer("c", "Leo")])
        asking.open("a")
        asking.write("We come at ten.", for: "a")
        asking.open("b")
        XCTAssertEqual(asking.question?.opened, "b")
        asking.write(" ", for: "b")
        XCTAssertEqual(asking.question?.canSend, false)
        asking.write("We come at noon.", for: "b")
        asking.open("b")
        XCTAssertNil(asking.question?.opened)
        await asking.send()
        let texts = await body()
        XCTAssertEqual(
            texts,
            .object(["texts": .array([text("a", "We come at ten."), text("b", "We come at noon."), text("c")])])
        )
    }

    func testAnEmptiedTextOfSomebodyLeftOutHoldsNothingUp() {
        ask([], [maria, offer("b", "Ana")])
        asking.write("", for: "b")
        XCTAssertEqual(asking.question?.canSend, false)
        asking.toggle("b")
        XCTAssertEqual(asking.question?.canSend, true)
    }

    func testSaysSoWhenATeammateSettledItFirst() async {
        await answered()
        ask([], [maria])
        await asking.send()
        XCTAssertEqual(AppRouter.shared.notice?.text, AppStrings.translate("en", "contactsTasks.askTextGone"))
    }

    func testAChangeThatConcernsNoCustomerIsAnOrdinaryNotice() {
        ask(["task-a"], [], done: moved())
        XCTAssertNil(asking.question)
        XCTAssertEqual(AppRouter.shared.notice?.text, "Moved to Thu, Jan 7.")
    }

    func testOneAnsweredInItsConversationIsNoLongerAskedAbout() {
        ask([], [maria, offer("b", "Ana")])
        let before = asking.answers
        asking.settled(["a"])
        XCTAssertEqual(asking.question?.title("en"), "Text Ana about it?")
        XCTAssertGreaterThan(asking.answers, before)
    }

    func testATaskSaysAtOnceThatItsCustomerIsBeingTold() async {
        await answered("a")
        ask([], [maria, offer("b", "Ana")])
        XCTAssertTrue(asking.isAbout("task-a"))
        asking.toggle("b")
        await asking.send()
        XCTAssertFalse(asking.isAbout("task-a"))
        XCTAssertEqual(asking.told, ["task-a"])

        // Without a Send nobody was told.
        ask([], [maria])
        await asking.dontSend()
        XCTAssertEqual(asking.told, [])
    }

    func testBringsBackTheTextWithTheNewTime() async {
        let route = "POST /v1/tasks/task-a/late-text"
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        await server.answer(route, with: #"{"offers":[{"id":"a","task_id":"task-a","conversation_id":"c1","body":"Running late.","recipient":"Maria Lopez"}]}"#)
        await asking.tellThem("task-a", api: api, companyId: "co-1")
        XCTAssertEqual(asking.question?.title("en"), "Text Maria Lopez about it?")
        XCTAssertFalse(asking.isFetching)
        let routes = await asked()
        XCTAssertEqual(routes, [route])

        // Somebody told them in the meantime, and whatever asked reads that.
        let before = asking.answers
        await server.answer(route, with: #"{"offers":[]}"#)
        await asking.tellThem("task-a", api: api, companyId: "co-1")
        XCTAssertNil(asking.question)
        XCTAssertGreaterThan(asking.answers, before)
    }

    func testTheHourIsSaidOnceWhenItIsTheSameForAll() throws {
        let morning = "2026-12-24T08:00:00Z"
        ask([], [offer("a", "Maria", sendsAt: morning), offer("b", "Ana", sendsAt: morning)])
        XCTAssertEqual(asking.question?.sendsAt, morning)
        ask([], [offer("c", "Leo")])
        XCTAssertNil(asking.question?.sendsAt)

        let now = try XCTUnwrap(parseWireTimestamp("2026-12-23T22:00:00Z"))
        XCTAssertEqual(TextOffer.goesOut(morning, locale: "en", now: now, zone: .gmt), "Would go out tomorrow 8 AM")
    }

    func testTheServersAnswersAreRead() throws {
        let json = """
        {"id":"t1","offers":[{"id":"a","conversation_id":"c1","body":"Moved.",
         "visit":{"at":null,"on":"2027-01-07","timezone":"America/Toronto"}}]}
        """
        let row = try JSONDecoder().decode(RestoredRecord.self, from: Data(json.utf8))
        XCTAssertEqual(row.offers?.map { $0.name("en") }, ["The customer"])
        XCTAssertNil(row.offers?[0].sends_at)
        XCTAssertEqual(row.offers?[0].visit, OfferedVisit(on: "2027-01-07", timezone: "America/Toronto"))
    }

    // MARK: - Pictures

    /// The question over the task list, where the shell shows it.
    private func keepQuestion(
        _ name: String, width: CGFloat = 390, height: CGFloat = 844, locale: String = "en",
        size: DynamicTypeSize = .large, notice: String? = nil, opens: String? = nil, _ offers: [TextOffer], done: String
    ) async throws {
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        AskToText.shared.changed(
            tasks: [], offers: offers, done: Toast.undoable(id: 1, text: done, locale: locale) {}, api: api,
            companyId: "co-1"
        )
        if let opens { AskToText.shared.open(opens) }
        defer { AskToText.shared.close() }
        try await keepPictures(name, width: width, height: height, locale: locale, settle: .seconds(1)) { _ in
            let _ = AppRouter.shared.notice = notice.map { ThreadNotice(id: AppRouter.newNoticeId(), text: $0) }
            A11yTasksSurface()
                .appNotices(bottom: 74 + MainAction.size + MainAction.bottom * 2)
                .dynamicTypeSize(size)
        }
    }

    private func morning(in days: Int, hour: Int = 8) -> String {
        let day = Calendar.current.date(byAdding: .day, value: days, to: Date()) ?? Date()
        return encodeDueAt(Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: day) ?? day)
    }

    private var tomorrowMorning: String { morning(in: 1) }

    private func visit(in days: Int, hour: Int) -> OfferedVisit {
        OfferedVisit(at: morning(in: days, hour: hour), timezone: TimeZone.current.identifier)
    }

    private func three(sendsAt: String? = nil) -> [TextOffer] {
        [
            offer("a", "Maria Alvarez", body: Self.words, sendsAt: sendsAt, visit: visit(in: 3, hour: 9)),
            offer("b", nil, body: Self.words, sendsAt: sendsAt, visit: visit(in: 20, hour: 13)),
            offer("c", "Bartholomew Featherstonehaugh", body: Self.words, sendsAt: sendsAt, visit: OfferedVisit()),
        ]
    }

    private var eight: [TextOffer] {
        ["Ada Bell", "Dana Whitcomb", "Jake Thompson", "Lee Chan", "Leo Martin", "Maria Alvarez", "Nina Cole", "Tom Reyes"]
            .enumerated().map { index, name in
                offer("\(index)", name, body: Self.words, visit: visit(in: 3, hour: 9 + index))
            }
    }

    func testTheQuestionAboutOneCustomer() async throws {
        let one = [offer("a", "Maria Alvarez", body: Self.words)]
        try await keepQuestion("ask to text one customer", one, done: "Moved to Thu, Jan 7.")
        try await keepQuestion(
            "ask to text one customer with a notice above", notice: "Restored", one, done: "Moved to Thu, Jan 7."
        )
        try await keepQuestion(
            "ask to text one customer in the morning",
            [offer("a", "Maria Alvarez", body: Self.words, sendsAt: tomorrowMorning)], done: "Moved to Thu, Jan 7."
        )
        try await keepQuestion(
            "ask to text one customer with the largest text", size: .accessibility5, one, done: "Moved to Thu, Jan 7."
        )
    }

    func testTheQuestionAboutSeveralCustomers() async throws {
        try await keepQuestion("ask to text three customers", three(), done: "3 visits moved to Thu, Jan 7.")
        try await keepQuestion(
            "ask to text three customers with one opened", opens: "a", three(), done: "3 visits moved to Thu, Jan 7."
        )
        try await keepQuestion("ask to text eight customers", eight, done: "8 visits moved to Thu, Jan 7.")
        try await keepQuestion(
            "ask to text eight customers on a small phone", width: 320, height: 568, eight,
            done: "8 visits moved to Thu, Jan 7."
        )
        try await keepQuestion(
            "ask to text three customers with the largest text on a small phone", width: 320, height: 568,
            size: .accessibility5, three(), done: "3 visits moved to Thu, Jan 7."
        )
        try await keepQuestion(
            "ask to text three customers with the largest text", size: .accessibility5, three(),
            done: "3 visits moved to Thu, Jan 7."
        )
    }

    func testTheQuestionInFrenchOnANarrowPhone() async throws {
        let words = "Peinture Harbour : votre rendez-vous est maintenant le jeudi 7 janvier à 9 h. "
            + "Répondez ici si cela ne convient pas."
        try await keepQuestion(
            "ask to text one customer in French", width: 320, height: 568, locale: MessageLocale.frCA,
            [offer("a", "Marie Tremblay", body: words, sendsAt: tomorrowMorning)], done: "Déplacé au jeu. 7 janv."
        )
        try await keepQuestion(
            "ask to text three customers in French", width: 320, height: 568, locale: MessageLocale.frCA,
            three(sendsAt: tomorrowMorning), done: "3 visites déplacées au jeu. 7 janv."
        )
        try await keepQuestion(
            "ask to text three customers in French with one opened", width: 320, height: 568,
            locale: MessageLocale.frCA, opens: "a", three(), done: "3 visites déplacées au jeu. 7 janv."
        )
    }
}
