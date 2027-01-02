import XCTest
@testable import Loonext

/// What GET /v1/tasks is asked for: the route's silent defaults, the word "all", and
/// the search and filters above the list.
final class TaskFiltersTests: XCTestCase {
    private func sent(_ filters: TaskListFilters, cursor: String? = nil) -> [String: String] {
        taskQueryParams(filters, cursor: cursor).compactMapValues { $0 }
    }

    // MARK: taskQueryParams

    func testNoParamsMeansTheRoutesSilentDefaults() {
        // NO filter params at all → the route applies status=open + assignee=me.
        XCTAssertEqual(sent(TaskListFilters()), ["limit": "25"])
    }

    func testAnyParamIsPassedThroughWithoutInjectedDefaults() {
        // Any explicit param kills BOTH route defaults — the client must not
        // re-inject them.
        XCTAssertEqual(
            sent(TaskListFilters(q: "roof")),
            ["q": "roof", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(unassigned: true)),
            ["unassigned": "true", "limit": "25"]
        )
    }

    func testMeAndConcreteAssigneesAreSentVerbatim() {
        XCTAssertEqual(
            sent(TaskListFilters(status: "open", assignedUserId: assigneeMe)),
            ["status": "open", "assigned_user_id": "me", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(status: "open", assignedUserId: "user-7")),
            ["status": "open", "assigned_user_id": "user-7", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll)),
            ["assigned_user_id": "all", "limit": "25"]
        )
    }

    func testCursorRidesAlong() {
        XCTAssertEqual(
            sent(TaskListFilters(status: "open", assignedUserId: assigneeMe), cursor: "c9"),
            ["status": "open", "assigned_user_id": "me", "cursor": "c9", "limit": "25"]
        )
    }

    func testCustomLimitRidesTheQueryUnchanged() {
        let params = taskQueryParams(
            TaskListFilters(status: TaskStatusFilter.open),
            cursor: "opaque-token",
            limit: 100
        ).compactMapValues { $0 }
        XCTAssertEqual(params["cursor"], "opaque-token")
        XCTAssertEqual(params["limit"], "100")
    }

    func testConversationScopeRidesAlong() {
        XCTAssertEqual(
            sent(TaskListFilters(conversationId: "conv-1")),
            ["conversation_id": "conv-1", "limit": "25"]
        )
    }

    func testOneCustomersTasksAreAskedForWhoeverHasThem() {
        var filters = TaskListFilters(status: TaskStatusFilter.open, assignedUserId: assigneeAll)
        filters.contactId = "contact-1"
        XCTAssertEqual(
            sent(filters),
            ["status": "open", "assigned_user_id": "all", "contact_id": "contact-1", "limit": "25"]
        )
    }

    // MARK: TaskNarrowing

    private func asked(_ narrowing: TaskNarrowing) -> [String: String] {
        sent(narrowing.filters(status: TaskStatusFilter.open))
    }

    func testTheListStartsWithEveryonesOpenTasks() {
        XCTAssertEqual(asked(TaskNarrowing()), ["status": "open", "assigned_user_id": "all", "limit": "25"])
        XCTAssertFalse(TaskNarrowing().isNarrowed)
    }

    func testNoStatusAsksForOpenAndDoneTasks() {
        XCTAssertEqual(sent(TaskNarrowing().filters(status: nil)), ["assigned_user_id": "all", "limit": "25"])
    }

    func testWhoseTasks() {
        XCTAssertEqual(asked(TaskNarrowing(who: .me))["assigned_user_id"], "me")
        XCTAssertEqual(asked(TaskNarrowing(who: .person("u7")))["assigned_user_id"], "u7")
        let unassigned = asked(TaskNarrowing(who: .unassigned))
        XCTAssertEqual(unassigned["unassigned"], "true")
        XCTAssertNil(unassigned["assigned_user_id"])
    }

    func testSearchPrioritiesAndTagReachTheQuery() {
        let query = asked(TaskNarrowing(q: "roof", priorities: [.high, .urgent], tagId: "t1"))
        XCTAssertEqual(query["q"], "roof")
        XCTAssertEqual(query["priority"], "urgent,high")
        XCTAssertEqual(query["tag_id"], "t1")
    }

    func testTheFilterCountLeavesOutThePersonAndTheSearch() {
        XCTAssertEqual(TaskNarrowing(who: .me, q: "roof").filterCount, 0)
        XCTAssertEqual(TaskNarrowing(priorities: [.urgent, .high], tagId: "t1").filterCount, 3)
    }

    func testOnlyAPersonsListIsOnePersons() {
        XCTAssertTrue(TaskNarrowing(who: .me).isOnePerson)
        XCTAssertTrue(TaskNarrowing(who: .person("u7")).isOnePerson)
        XCTAssertFalse(TaskNarrowing().isOnePerson)
        XCTAssertFalse(TaskNarrowing(who: .unassigned).isOnePerson)
    }

    // MARK: Whose list it is

    func testJustMeStaysChosenUntilSomebodyWantsEverybodys() {
        let kept = KeptTaskWho(companyId: "c-kept", userId: "u1")
        defer { kept.keep(.everyone) }
        XCTAssertEqual(kept.who, .everyone)
        kept.keep(.me)
        XCTAssertEqual(KeptTaskWho(companyId: "c-kept", userId: "u1").who, .me)
        // A look at a colleague's work, or at what nobody has, doesn't change it.
        kept.keep(.person("u2"))
        kept.keep(.unassigned)
        XCTAssertEqual(kept.who, .me)
        XCTAssertEqual(KeptTaskWho(companyId: "c-kept", userId: "u2").who, .everyone)
        kept.keep(.everyone)
        XCTAssertEqual(kept.who, .everyone)
    }

    func testOnlyWhoseTasksTheyAreIsToldApartFromASearch() {
        XCTAssertFalse(TaskNarrowing().isOnlyWhose)
        XCTAssertTrue(TaskNarrowing(who: .me).isOnlyWhose)
        XCTAssertFalse(TaskNarrowing(who: .me, q: "sink").isOnlyWhose)
    }
}
