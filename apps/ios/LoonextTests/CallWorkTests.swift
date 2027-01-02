import XCTest
@testable import Loonext

/// The same cases as the website's `call-work.test.tsx`.
@MainActor
final class CallWorkTests: XCTestCase {
    private func line(_ work: CallFacts, me: String = "user-1") -> CallWorkLine? {
        CallWorkLine(work, me: me, clock: TaskClock(in: .current), locale: MessageLocale.en)
    }

    func testTheirNextVisitSaysWhenAndWhoIsGoing() throws {
        let visit = try XCTUnwrap(line(.fixture(.visit)))
        XCTAssertEqual(visit.words, "Booked tomorrow 1 PM, Sam Ortiz")
        XCTAssertEqual(visit.detail, "Replace faucet")
        XCTAssertEqual(visit.taskId, "1")
        XCTAssertTrue(visit.isVisit)
        XCTAssertFalse(visit.hasMore)
        XCTAssertFalse(visit.isLate)
    }

    func testWithMoreThanOneItSaysHowMany() throws {
        let next = try XCTUnwrap(line(.fixture(.more)))
        XCTAssertEqual(next.words, "Booked tomorrow 1 PM, Sam Ortiz")
        XCTAssertEqual(next.detail, "Replace faucet, and 1 more")
        XCTAssertTrue(next.hasMore)
    }

    func testWorkThatIsLateIsMarked() throws {
        let late = try XCTUnwrap(line(.fixture(.late)))
        XCTAssertTrue(late.isLate)
        XCTAssertFalse(late.isVisit, "nobody is booked to go for work that is only due")
        XCTAssertTrue(late.words.hasPrefix("Was due "), late.words)
        XCTAssertTrue(late.words.hasSuffix(", Sam Ortiz"), late.words)
    }

    func testWorkWithoutADaySaysWhatItIs() throws {
        let more = CallFacts.fixture(.more)
        let plain = try XCTUnwrap(line(CallFacts(members: more.members, tasks: more.tasks.filter { $0.scheduled_at == nil })))
        XCTAssertEqual(plain.words, "Boiler service")
        XCTAssertEqual(plain.detail, "")
    }

    func testSomebodyWhoWorksAloneIsNotToldThatItIsTheirs() throws {
        let visit = CallFacts.fixture(.visit)
        let alone = CallFacts(members: visit.members.filter { $0.user_id == "user-2" }, tasks: visit.tasks)
        XCTAssertEqual(line(alone, me: "user-2")?.words, "Booked tomorrow 1 PM")
        XCTAssertEqual(line(visit, me: "user-2")?.words, "Booked tomorrow 1 PM, you")
    }

    /// With more than one, the press leads to the list of them, and only that conversation opens so.
    func testTheListOfTheirWorkOpensOnce() {
        let router = AppRouter.shared
        router.openWork(ofConversation: "conversation-1")
        XCTAssertEqual(router.openConversationId, "conversation-1")
        router.openConversationId = nil
        XCTAssertFalse(router.takesWork("conversation-2"))
        XCTAssertTrue(router.takesWork("conversation-1"))
        XCTAssertFalse(router.takesWork("conversation-1"))
    }

    func testNothingOpenHasNoLine() {
        XCTAssertNil(line(.fixture(.nothing)))
    }

    /// What they ask for is said now, so a day in it is read, as in any new task.
    func testATaskMadeDuringACallReadsItsTitle() {
        let source = NewTaskContext.thisCall("session-1", from: "Maria Lopez", conversationId: "conversation-1")
        XCTAssertTrue(source.isFromSource)
        var draft = NewTaskDraft(source)
        draft.title = "Fix the kitchen tap tomorrow 2pm"
        let clock = TaskClock(in: .current)
        let filled = draft.filled(
            in: QuickAddContext(now: clock.now, timeZone: .current, selfUserId: "user-1", members: [], labels: [])
        )
        XCTAssertEqual(filled.title, "Fix the kitchen tap")
        XCTAssertNotNil(filled.due?.at)
    }
}
