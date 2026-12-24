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

    func testAllSentinelInjectsStatusOpen() {
        // "all" is UI sugar: the assignee pin is dropped and status=open is
        // injected so the route's Open·Mine default is not re-applied.
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll)),
            ["status": "open", "limit": "25"]
        )
    }

    func testAllSentinelSuppressedWhenAnotherExplicitParamSurvives() {
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll, q: "roof")),
            ["q": "roof", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(status: "done", assignedUserId: assigneeAll)),
            ["status": "done", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll, priority: ["high"])),
            ["priority": "high", "limit": "25"]
        )
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll, tagId: "t1")),
            ["tag_id": "t1", "limit": "25"]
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

    func testConversationScopeSerializesAndSuppressesTheSentinel() {
        // A conversation pin is itself an explicit param — the "all" sugar
        // must not inject status=open on top of it.
        XCTAssertEqual(
            sent(TaskListFilters(assignedUserId: assigneeAll, conversationId: "conv-1")),
            ["conversation_id": "conv-1", "limit": "25"]
        )
    }

    // MARK: TaskNarrowing

    private func asked(_ narrowing: TaskNarrowing) -> [String: String] {
        sent(narrowing.filters(status: TaskStatusFilter.open))
    }

    func testTheListStartsWithEveryonesOpenTasks() {
        XCTAssertEqual(asked(TaskNarrowing()), ["status": "open", "limit": "25"])
        XCTAssertFalse(TaskNarrowing().isNarrowed)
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
}
