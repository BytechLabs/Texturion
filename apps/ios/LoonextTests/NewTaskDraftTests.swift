import XCTest
@testable import Loonext

/// What the New task form fills in and what it sends, whatever it was opened from.
/// The cases of the web's `new-task.test.tsx`.
final class NewTaskDraftTests: XCTestCase {
    private func at(_ day: Int, _ hour: Int) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour)
        )!
    }

    private let clock = TaskClock(in: .current)

    /// Wednesday 23 December 2026, 10 in the morning on this phone.
    private var context: QuickAddContext {
        QuickAddContext(
            now: at(23, 10),
            timeZone: TimeZone.current,
            selfUserId: "me",
            members: [QuickAddMember(userId: "me", name: "Sam"), QuickAddMember(userId: "u2", name: "Ben")],
            labels: [QuickAddLabel(id: "t1", name: "Warranty")]
        )
    }

    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func text(_ body: String) throws -> Message {
        try decode(#"""
        {"id":"m1","conversation_id":"v1","direction":"inbound","body":"\#(body)",
         "created_at":"2026-12-23T09:00:00Z"}
        """#)
    }

    private func pat(address: String = "null") throws -> Contact {
        try decode(#"""
        {"id":"k1","phone_e164":"+14165550100","name":"Pat Plumber","address":\#(address),
         "created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"}
        """#)
    }

    private func sent(_ draft: NewTaskDraft, callId: String? = nil) -> JSONValue {
        draft.body(draft.filled(in: context), callId: callId)
    }

    private let napa = TaskAddress(
        street: "14 Birch Lane", unit: nil, city: "Napa", state: nil, postal_code: nil, country: nil
    )

    private func found(due: String? = nil, address: TaskAddress? = nil) -> TaskEnrichment {
        TaskEnrichment(
            address: address, address_provenance: address == nil ? nil : AddressProvenance.message,
            due_at: due, enrichment_disabled: nil
        )
    }

    private let everything = CompanyAiSettings(enrich_task_address: true, enrich_task_due: true)

    // MARK: The title

    func testATitleAloneMakesATaskForMe() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "  Order a furnace filter "
        XCTAssertEqual(sent(draft), ["title": "Order a furnace filter", "assignee_ids": ["me"]])
    }

    func testTheServerPicksThePersonWhenWeDoNotKnowWhoIsAsking() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Order a filter"
        let unknown = QuickAddContext(
            now: at(23, 10), timeZone: TimeZone.current, selfUserId: "", members: [], labels: []
        )
        XCTAssertEqual(draft.body(draft.filled(in: unknown), callId: nil), ["title": "Order a filter"])
    }

    func testTheTitleFillsInTheRestAndThoseWordsLeaveIt() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Fix Maria's sink tomorrow 9am @Ben #high #warranty"
        XCTAssertEqual(sent(draft), [
            "title": "Fix Maria's sink",
            "assignee_ids": ["u2"],
            "due_at": .string(encodeDueAt(at(24, 9))),
            "priority": "high",
            "label_ids": ["t1"],
        ])
    }

    func testADayWithNoTimeIsSentAsADay() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Fix the sink tomorrow"
        let body = sent(draft)
        XCTAssertEqual(body["due_on"], "2026-12-24")
        XCTAssertNil(body["due_at"])
    }

    func testWhatWasPickedWinsOverWhatTheTitleSays() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Fix the sink tomorrow @Ben #high #warranty"
        draft.pick(due: TaskDue(day: "2026-12-30"))
        draft.pick(people: [])
        draft.pick(priority: .low)
        let warranty = draft.filled(in: context).tags[0]
        draft.remove(tag: warranty)
        let task = draft.filled(in: context)
        XCTAssertEqual(task.due, TaskDue(day: "2026-12-30"))
        XCTAssertEqual(task.people, [])
        XCTAssertEqual(task.priority, .low)
        XCTAssertTrue(task.tags.isEmpty)
        draft.pick(due: nil)
        XCTAssertNil(draft.filled(in: context).due)
    }

    func testATagNobodyHasUsedIsMadeOnceTheTaskExists() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Fix the boiler"
        draft.add(tag: Tag(id: "t1", name: "Warranty", color: nil, created_at: nil, updated_at: nil))
        draft.add(newTag: "Callback")
        let task = draft.filled(in: context)
        XCTAssertEqual(task.tags.map(\.name), ["Warranty", "Callback"])
        XCTAssertEqual(task.newTags, ["Callback"])
        XCTAssertEqual(sent(draft)["label_ids"], ["t1"])
    }

    // MARK: The other rows

    func testAnAddressIsSentInItsParts() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Quote"
        draft.address = "14 Birch Lane, Napa, CA 94559"
        let address = sent(draft)["address"]
        XCTAssertEqual(address?["street"], "14 Birch Lane")
        XCTAssertEqual(address?["city"], "Napa")
        XCTAssertEqual(address?["state"], "CA")
        XCTAssertEqual(address?["postal_code"], "94559")
        XCTAssertEqual(address?["provenance"], "manual")
    }

    func testARepeatCountsFromTheDayTheTaskIsDue() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Change the filter"
        draft.pick(due: TaskDue(day: "2026-12-24"))
        draft.pick(repeats: TaskRepeatDraft(unit: TaskRepeatUnit.month), from: TaskDue(day: "2026-12-24"))
        let rule = sent(draft)["repeat"]
        XCTAssertEqual(rule?["unit"], "month")
        XCTAssertEqual(rule?["month_day"], 24)
    }

    func testARepeatGoesWhenItsDateDoes() {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Change the filter"
        draft.pick(repeats: TaskRepeatDraft(unit: TaskRepeatUnit.month), from: TaskDue(day: "2026-12-24"))
        XCTAssertEqual(sent(draft)["due_on"], "2026-12-24")
        draft.pick(due: nil)
        XCTAssertNil(sent(draft)["repeat"])
    }

    // MARK: Whose task it is

    func testACustomerIsLinkedByTheirConversationWhenThereIsOne() throws {
        var draft = NewTaskDraft(NewTaskContext())
        draft.title = "Quote the boiler"
        draft.pick(customer: try pat(address: "\"9 Elm Road\""))
        XCTAssertEqual(draft.address, "9 Elm Road")
        XCTAssertEqual(sent(draft)["contact_id"], "k1")

        draft.found(conversation: "v1")
        XCTAssertEqual(sent(draft)["conversation_id"], "v1")
        XCTAssertNil(sent(draft)["contact_id"])

        draft.pick(customer: nil)
        XCTAssertNil(sent(draft)["conversation_id"])
    }

    func testACustomersAddressDoesNotReplaceOneAlreadyTyped() throws {
        var draft = NewTaskDraft(NewTaskContext())
        draft.address = "14 Birch Lane"
        draft.pick(customer: try pat(address: "\"9 Elm Road\""))
        XCTAssertEqual(draft.address, "14 Birch Lane")
    }

    func testACustomersAddressLeavesWithThem() throws {
        var draft = NewTaskDraft(NewTaskContext())
        draft.pick(customer: try pat(address: "\"9 Elm Road\""))
        draft.pick(customer: nil)
        XCTAssertEqual(draft.address, "")

        draft.pick(customer: try pat(address: "\"9 Elm Road\""))
        draft.address = "9 Elm Road, side door"
        draft.pick(customer: nil)
        XCTAssertEqual(draft.address, "9 Elm Road, side door")
    }

    func testACustomersPageStartsWithThatCustomer() {
        var draft = NewTaskDraft(NewTaskContext(contactId: "k1", contactName: "Pat", address: "9 Elm Road"))
        draft.title = "Quote"
        XCTAssertEqual(draft.customer?.name, "Pat")
        XCTAssertEqual(draft.address, "9 Elm Road")
        XCTAssertEqual(sent(draft)["contact_id"], "k1")
    }

    // MARK: From a text

    func testATextIsTheOnlyLinkAndItsWordsAreNotRead() throws {
        let message = try text("Can you come tomorrow at 9? @Ben")
        let draft = NewTaskDraft(NewTaskContext.text(message, from: "Pat", locale: MessageLocale.en))
        XCTAssertEqual(draft.customer?.name, "Pat")
        XCTAssertEqual(sent(draft), [
            "message_id": "m1",
            "independent_source": true,
            "title": "Come tomorrow at 9",
            "assignee_ids": ["me"],
        ])
    }

    func testATextWithAShorterNameIsQuotedInFull() throws {
        let words = "Hi, our furnace stopped blowing warm air. Can you come look this week?"
        let draft = NewTaskDraft(NewTaskContext.text(try text(words), from: "Pat", locale: MessageLocale.en))
        XCTAssertEqual(draft.title, "Furnace stopped blowing warm air")
        XCTAssertEqual(draft.quote, words)
        let short = NewTaskDraft(NewTaskContext.text(try text("Sink is leaking"), from: "Pat", locale: MessageLocale.en))
        XCTAssertNil(short.quote)
    }

    func testAPictureWithNoWordsStillHasATitle() throws {
        let draft = NewTaskDraft(NewTaskContext.text(try text(""), from: "Pat", locale: MessageLocale.en))
        XCTAssertEqual(draft.title, "Follow up")
        XCTAssertNil(draft.quote)
    }

    func testWhatLouReadsFillsTheDateAndAddress() throws {
        let nine = encodeDueAt(at(24, 9))
        var draft = NewTaskDraft(NewTaskContext.text(try text("Come at 9"), from: "Pat", locale: nil))
        draft.apply(try XCTUnwrap(TaskSuggestion(found(due: nine, address: napa), wanting: everything, clock: clock)))
        XCTAssertEqual(draft.address, "14 Birch Lane, Napa")
        let body = sent(draft)
        XCTAssertEqual(body["due_at"], .string(nine))
        XCTAssertEqual(body["address"]?["city"], "Napa")
        XCTAssertEqual(body["address"]?["provenance"], "message")
        XCTAssertEqual(draft.aiOutcome(due: draft.filled(in: context).due), AiOutcome.used)
    }

    func testAChangedAddressIsNoLongerLous() throws {
        var draft = NewTaskDraft(NewTaskContext.text(try text("Come over"), from: "Pat", locale: nil))
        draft.apply(try XCTUnwrap(TaskSuggestion(found(address: napa), wanting: everything, clock: clock)))
        draft.address = "16 Birch Lane, Napa"
        XCTAssertEqual(sent(draft)["address"]?["provenance"], "manual")
        XCTAssertEqual(draft.aiOutcome(due: nil), AiOutcome.edited)
        draft.address = ""
        XCTAssertEqual(draft.aiOutcome(due: nil), AiOutcome.discarded)
    }

    func testLouFillsInOnlyWhatTheBusinessLeftOn() throws {
        let dateOnly = CompanyAiSettings(enrich_task_address: false, enrich_task_due: true)
        let read = try XCTUnwrap(
            TaskSuggestion(found(due: encodeDueAt(at(24, 9)), address: napa), wanting: dateOnly, clock: clock)
        )
        XCTAssertNil(read.address)
        XCTAssertEqual(read.due, TaskDue(at: at(24, 9), clock: clock))
        XCTAssertNil(NewTaskDraft(NewTaskContext()).aiOutcome(due: nil))
    }

    // MARK: From a call

    func testACallIsTheOnlyLink() {
        let draft = NewTaskDraft(NewTaskContext(
            conversationId: "v1", contactName: "Pat", title: "Follow up with Pat", callSessionId: "s1"
        ))
        XCTAssertEqual(sent(draft, callId: "c1"), [
            "source_call_id": "c1",
            "independent_source": true,
            "title": "Follow up with Pat",
            "assignee_ids": ["me"],
        ])
    }

    func testAVoicemailBringsWhatItSaid() {
        let draft = NewTaskDraft(NewTaskContext(
            conversationId: "v1", title: "Leaking tap", callId: "c1", voicemailNotes: "Kitchen, since Monday"
        ))
        XCTAssertEqual(sent(draft, callId: "c1")["description"], "Kitchen, since Monday")
    }

    func testACallTaskIsNamedAfterThePerson() {
        let name = ["name": "Pat"]
        XCTAssertEqual(
            AppStrings.translate(MessageLocale.en, "thread.callTaskTitle", name), "Follow up with Pat"
        )
        XCTAssertEqual(
            AppStrings.translate(MessageLocale.frCA, "thread.callTaskTitle", name), "Faire un suivi avec Pat"
        )
    }
}
