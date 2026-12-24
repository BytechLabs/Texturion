import XCTest
@testable import Loonext

/// #693: task priority, labels and repeating jobs on iOS. Decoding with and
/// without the new fields, the exact request bodies, the sentence a repeat reads
/// as, which edits ask "this one or this and future", and the repeat a person builds.
/// The vectors mirror the API contract and the Android twin.
final class TaskPriorityRepeatTests: XCTestCase {
    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private let en = MessageLocale.en

    private let baseTask = #"""
    "id":"t1","company_id":"c1","message_id":"m1","conversation_id":"conv1",
    "title":"Service the furnace","assigned_user_id":null,
    "due_at":"2026-07-20T15:00:00-04:00","created_by_user_id":"u1",
    "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z",
    "done":false,"status":"open"
    """#

    // MARK: decoding

    func testARowFromBeforeTheFeatureStillDecodesAndReadsAsNormal() throws {
        let task: TaskItem = try decode("{\(baseTask)}")
        XCTAssertNil(task.priority)
        XCTAssertEqual(task.priorityValue, .normal)
        XCTAssertEqual(task.labelList.count, 0)
        XCTAssertNil(task.repeatRule)
        XCTAssertFalse(taskShowsRepeatIcon(task.repeatRule))
        XCTAssertNil(task.series_id)
    }

    func testARowWithPriorityLabelsAndARepeatDecodes() throws {
        let task: TaskItem = try decode(#"""
        {\#(baseTask),"priority":"urgent",
         "labels":[{"id":"l1","name":"Warranty","color":null},{"id":"l2","name":"Roof","color":"#336699"}],
         "series_id":"s1","occurrence_no":3,
         "repeat":{"id":"r1","kind":"schedule","unit":"week","every":1,"weekdays":[1,4],
                   "month_day":null,"nth":null,"nth_weekday":null,
                   "ends":{"kind":"after","on":null,"after":5},"paused":false,"stopped":false}}
        """#)
        XCTAssertEqual(task.priorityValue, .urgent)
        XCTAssertEqual(task.labelList.map(\.name), ["Warranty", "Roof"])
        XCTAssertNil(task.labelList.first?.color)
        XCTAssertEqual(task.occurrence_no, 3)
        let rule = try XCTUnwrap(task.repeatRule)
        XCTAssertEqual(rule.kind, "schedule")
        XCTAssertEqual(rule.weekdays, [1, 4])
        XCTAssertEqual(rule.ends?.kind, "after")
        XCTAssertEqual(rule.ends?.after, 5)
        XCTAssertTrue(taskShowsRepeatIcon(rule))
    }

    func testAnUnknownPriorityWordReadsAsNormalRatherThanFailing() throws {
        let task: TaskItem = try decode(#"""
        {\#(baseTask),"priority":"critical"}
        """#)
        XCTAssertEqual(task.priorityValue, .normal)
    }

    func testTheDetailAndThePatchRowCarryTheSameFields() throws {
        let detail: TaskDetail = try decode(#"""
        {\#(baseTask),"description":"","assignee":null,"created_by":null,"source_message":null,
         "priority":"low","labels":[],"repeat":{"kind":"after_done","unit":"month","every":6}}
        """#)
        XCTAssertEqual(detail.priorityValue, .low)
        XCTAssertEqual(detail.repeatRule?.isAfterDone, true)
        XCTAssertEqual(detail.repeatRule?.interval, 6)

        let row: TaskRowPatch = try decode(#"""
        {"id":"t1","title":"x","assigned_user_id":null,"due_at":null,
         "updated_at":"2026-07-01T00:00:00Z","priority":"high","repeat":null}
        """#)
        XCTAssertEqual(row.priority, "high")
        XCTAssertNil(row.`repeat`)
    }

    func testAStoppedRepeatShowsNoIconButANeedsNoScopeEither() {
        let stopped = TaskRepeatRule(kind: "schedule", unit: "day", stopped: true)
        XCTAssertFalse(taskShowsRepeatIcon(stopped))
        XCTAssertFalse(taskNeedsScope(stopped))
        let live = TaskRepeatRule(kind: "schedule", unit: "day", paused: true)
        XCTAssertTrue(taskShowsRepeatIcon(live))
        XCTAssertTrue(taskNeedsScope(live))
        XCTAssertFalse(taskNeedsScope(nil))
    }

    func testTheTimelineEntryCarriesTheRepeatWhenThereIsOne() throws {
        let plain: TimelineEntry = try decode(#"""
        {"kind":"task","id":"a","occurred_at":"2026-07-01T00:00:00Z","conversation_id":null,
         "status":null,"detail":"Job","talk_seconds":null,"due_at":null,"done":false,
         "answered_by_user_id":null}
        """#)
        XCTAssertNil(plain.repeatRule)
        XCTAssertFalse(timelineShowsRepeatIcon(plain.repeatRule))

        let repeating: TimelineEntry = try decode(#"""
        {"kind":"task","id":"b","occurred_at":"2026-07-01T00:00:00Z","conversation_id":null,
         "status":null,"detail":"Job","talk_seconds":null,"due_at":null,"done":false,
         "answered_by_user_id":null,"series_id":"s1",
         "repeat":{"kind":"schedule","unit":"month","every":1,"paused":false,"stopped":false}}
        """#)
        XCTAssertEqual(repeating.series_id, "s1")
        XCTAssertTrue(timelineShowsRepeatIcon(repeating.repeatRule))

        let ended: TimelineEntry = try decode(#"""
        {"kind":"task","id":"c","occurred_at":"2026-07-01T00:00:00Z","conversation_id":null,
         "status":null,"detail":"Job","talk_seconds":null,"due_at":null,"done":true,
         "answered_by_user_id":null,
         "repeat":{"kind":"schedule","unit":"month","every":1,"paused":false,"stopped":true}}
        """#)
        XCTAssertFalse(timelineShowsRepeatIcon(ended.repeatRule))
    }

    // MARK: request bodies

    func testCreateBodyOmitsTheDefaultsAndCarriesTheNewFields() {
        let plain = taskCreateBody(
            messageId: nil, title: "T", assignedUserId: nil, dueAt: nil
        )
        XCTAssertEqual(plain, .object(["title": .string("T")]))

        let rich = taskCreateBody(
            messageId: nil,
            title: "T",
            assignedUserId: nil,
            dueAt: "2026-07-20T15:00:00-04:00",
            priority: "high",
            labelIds: ["l1", "l2"],
            repeatRule: .object(["kind": .string("schedule"), "unit": .string("day")])
        )
        XCTAssertEqual(
            rich,
            .object([
                "title": .string("T"),
                "due_at": .string("2026-07-20T15:00:00-04:00"),
                "priority": .string("high"),
                "label_ids": .array([.string("l1"), .string("l2")]),
                "repeat": .object(["kind": .string("schedule"), "unit": .string("day")]),
            ])
        )
    }

    func testScopeRidesAPatchOnlyWhenOneIsGiven() {
        XCTAssertEqual(
            taskScoped(taskRenameBody("x"), scope: nil),
            .object(["title": .string("x")])
        )
        XCTAssertEqual(
            taskScoped(taskRenameBody("x"), scope: TaskScope.future),
            .object(["title": .string("x"), "scope": .string("future")])
        )
        XCTAssertEqual(
            taskScoped(.object(taskDueFields(nil)), scope: TaskScope.this),
            .object(["due_at": .null, "scope": .string("this")])
        )
    }

    func testPriorityPatchBody() {
        XCTAssertEqual(taskPriorityBody(.urgent), .object(["priority": .string("urgent")]))
        XCTAssertEqual(taskPriorityBody(TaskPriority.none), .object(["priority": .string("none")]))
    }

    func testTagBodiesSendAnIdOrANameNeverBoth() {
        XCTAssertEqual(
            taskTagAddBody(tagId: "t9", name: "ignored", scope: nil),
            .object(["tag_id": .string("t9")])
        )
        XCTAssertEqual(
            taskTagAddBody(tagId: nil, name: "Warranty", scope: TaskScope.future),
            .object(["name": .string("Warranty"), "scope": .string("future")])
        )
    }

    func testBulkBodies() {
        func body(_ action: String, _ more: [String: JSONValue] = [:]) -> JSONValue {
            let base: [String: JSONValue] = ["action": .string(action), "ids": .array([.string("a"), .string("b")])]
            return .object(base.merging(more) { _, new in new })
        }
        let cases: [(TaskBulkChange, JSONValue)] = [
            (.markDone, body("mark_done")),
            (.markNotDone, body("mark_undone")),
            (.delete, body("delete")),
            (.setPriority(.high), body("set_priority", ["priority": .string("high")])),
            (.addTag("t1"), body("add_label", ["tag_id": .string("t1")])),
            (.removeTag("t1"), body("remove_label", ["tag_id": .string("t1")])),
            (.assign(["u1", "u2"]), body("assign", ["assignee_ids": .array([.string("u1"), .string("u2")])])),
            // An explicit null is what unassigns.
            (.unassign, body("assign", ["target_user_id": .null])),
        ]
        for (change, expected) in cases {
            XCTAssertEqual(change.body(ids: ["a", "b"]), expected, "\(change)")
        }
    }

    // MARK: priority

    func testOnlyHighAndUrgentEarnAMark() {
        XCTAssertEqual(TaskPriority.allCases.filter(\.isFlagged), [.high, .urgent])
        XCTAssertEqual(TaskPriority.rankedForMenus, [.urgent, .high, .normal, .low])
        XCTAssertEqual(TaskPriority.from(nil), .normal)
        XCTAssertEqual(TaskPriority.from("none"), TaskPriority.none)
    }

    func testPriorityWordsAreInBothLanguages() {
        XCTAssertEqual(AppStrings.translate(en, TaskPriority.urgent.labelKey), "Urgent")
        XCTAssertEqual(AppStrings.translate(MessageLocale.frCA, TaskPriority.urgent.labelKey), "Urgente")
    }

    // MARK: summary text

    private func rule(
        _ kind: String,
        _ unit: String,
        every: Int? = nil,
        weekdays: [Int]? = nil,
        monthDay: Int? = nil,
        nth: Int? = nil,
        nthWeekday: Int? = nil
    ) -> TaskRepeatRule {
        TaskRepeatRule(
            kind: kind, unit: unit, every: every, weekdays: weekdays,
            month_day: monthDay, nth: nth, nth_weekday: nthWeekday
        )
    }

    func testScheduleSummaries() {
        XCTAssertEqual(taskRepeatSummary(rule("schedule", "day"), locale: en), "Repeats every day")
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "day", every: 3), locale: en),
            "Repeats every 3 days"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "week", every: 1, weekdays: [1]), locale: en),
            "Repeats every Monday"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "week", every: 1, weekdays: [5, 1, 3]), locale: en),
            "Repeats every Monday, Wednesday and Friday"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "week", every: 2, weekdays: [2, 4]), locale: en),
            "Repeats every 2 weeks on Tuesday and Thursday"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "month", every: 1, monthDay: 15), locale: en),
            "Repeats on day 15 of every month"
        )
        XCTAssertEqual(
            taskRepeatSummary(
                rule("schedule", "month", every: 3, nth: -1, nthWeekday: 5), locale: en
            ),
            "Repeats on the last Friday every 3 months"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("schedule", "year"), locale: en),
            "Repeats every year"
        )
    }

    func testAfterDoneSummaries() {
        XCTAssertEqual(
            taskRepeatSummary(rule("after_done", "month", every: 6), locale: en),
            "Repeats 6 months after it's done"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("after_done", "week", every: 1), locale: en),
            "Repeats 1 week after it's done"
        )
        XCTAssertEqual(
            taskRepeatSummary(rule("after_done", "day", every: 10), locale: en),
            "Repeats 10 days after it's done"
        )
    }

    func testTheDetailLineAddsTheEndAndThePause() {
        var withEnd = rule("schedule", "week", every: 1, weekdays: [1])
        withEnd.ends = TaskRepeatEnds(kind: "after", on: nil, after: 5)
        withEnd.paused = true
        XCTAssertEqual(
            taskRepeatDetailLine(withEnd, locale: en),
            "Repeats every Monday, 5 times, Paused"
        )
        var untilDate = rule("schedule", "day")
        untilDate.ends = TaskRepeatEnds(kind: "on", on: "2026-12-01", after: nil)
        XCTAssertEqual(
            taskRepeatDetailLine(untilDate, locale: en),
            "Repeats every day, until 2026-12-01"
        )
        var never = rule("schedule", "day")
        never.ends = TaskRepeatEnds(kind: "never", on: nil, after: nil)
        XCTAssertEqual(taskRepeatDetailLine(never, locale: en), "Repeats every day")
    }

    func testTheFrenchSummaryIsFrench() {
        XCTAssertEqual(
            taskRepeatSummary(
                rule("after_done", "month", every: 6), locale: MessageLocale.frCA
            ),
            "Se répète 6 mois après avoir été terminée"
        )
    }

    // MARK: the repeat draft

    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .current
        return calendar
    }

    private func date(_ iso: String) throws -> Date {
        try XCTUnwrap(ISO8601DateFormatter().date(from: iso))
    }

    func testIsoWeekdayRunsMondayToSunday() throws {
        // 2026-07-20 is a Monday; 2026-07-26 is a Sunday.
        XCTAssertEqual(isoWeekday(try date("2026-07-20T12:00:00Z"), calendar: utc), 1)
        XCTAssertEqual(isoWeekday(try date("2026-07-23T12:00:00Z"), calendar: utc), 4)
        XCTAssertEqual(isoWeekday(try date("2026-07-26T12:00:00Z"), calendar: utc), 7)
    }

    func testAWeeklyScheduleBody() {
        var draft = TaskRepeatDraft()
        draft.kind = TaskRepeatKind.schedule
        draft.unit = TaskRepeatUnit.week
        draft.every = 2
        draft.weekdays = [4, 1, 1]
        XCTAssertEqual(
            draft.wireBody(due: "2026-07-20"),
            .object([
                "kind": .string("schedule"),
                "unit": .string("week"),
                "every": .number(2),
                "paused": .bool(false),
                "weekdays": .array([.number(1), .number(4)]),
                "ends": .object(["kind": .string("never")]),
            ])
        )
    }

    func testAMonthlyScheduleIsOnTheDayTheTaskIsDue() {
        var byDay = TaskRepeatDraft()
        byDay.unit = TaskRepeatUnit.month
        let dayBody = byDay.wireBody(due: "2026-07-20")
        XCTAssertEqual(dayBody["month_day"], .number(20))
        XCTAssertNil(dayBody["nth"])
        XCTAssertNil(dayBody["weekdays"])

        // 20 July 2026 is the third Monday, and 31 July the last Friday.
        var byWeek = byDay
        byWeek.monthMode = .nth
        let third = byWeek.wireBody(due: "2026-07-20")
        XCTAssertEqual(third["nth"], .number(3))
        XCTAssertEqual(third["nth_weekday"], .number(1))
        XCTAssertNil(third["month_day"])
        let last = byWeek.wireBody(due: "2026-07-31")
        XCTAssertEqual(last["nth"], .number(-1))
        XCTAssertEqual(last["nth_weekday"], .number(5))
    }

    func testAfterDoneSendsNoScheduleDetailAndNeverAYear() {
        var draft = TaskRepeatDraft()
        draft.unit = TaskRepeatUnit.year
        draft.weekdays = [1, 2]
        draft.setKind(TaskRepeatKind.afterDone)
        // A year is not offered after it's done, so it moves to months.
        XCTAssertEqual(draft.unit, TaskRepeatUnit.month)
        draft.every = 6
        XCTAssertEqual(
            draft.wireBody(due: "2026-07-20"),
            .object([
                "kind": .string("after_done"),
                "unit": .string("month"),
                "every": .number(6),
                "paused": .bool(false),
                "ends": .object(["kind": .string("never")]),
            ])
        )
    }

    func testEndsOnADateAndAfterNTimes() throws {
        var onDate = TaskRepeatDraft()
        onDate.endsKind = "on"
        onDate.endsOn = try XCTUnwrap(taskDay("2026-12-01"))
        XCTAssertEqual(
            onDate.wireBody(due: nil)["ends"],
            .object(["kind": .string("on"), "on": .string("2026-12-01")])
        )
        var afterN = TaskRepeatDraft()
        afterN.endsKind = "after"
        afterN.endsAfter = 4
        XCTAssertEqual(
            afterN.wireBody(due: nil)["ends"],
            .object(["kind": .string("after"), "after": .number(4)])
        )
    }

    func testAWeeklyRepeatIsOnTheDayTheTaskIsDueUntilDaysArePicked() {
        var draft = TaskRepeatDraft()
        XCTAssertEqual(draft.asRule(due: "2026-07-20").weekdays, [1])
        XCTAssertEqual(draft.asRule(due: "2026-07-23").weekdays, [4])
        draft.weekdays = [2, 5]
        XCTAssertEqual(draft.asRule(due: "2026-07-23").weekdays, [2, 5])
    }

    func testTheFullFormStartsAfterTheWorkIsDoneForACustomer() {
        XCTAssertEqual(TaskRepeatDraft.starting(hasCustomer: false).kind, TaskRepeatKind.schedule)
        let forCustomer = TaskRepeatDraft.starting(hasCustomer: true)
        XCTAssertEqual(forCustomer.kind, TaskRepeatKind.afterDone)
        XCTAssertEqual(forCustomer.unit, TaskRepeatUnit.month)
    }

    func testAScheduleWithNoDueDateStartsOnItsFirstDay() {
        // Wednesday 23 December 2026.
        let today = "2026-12-23"
        var draft = TaskRepeatDraft()
        XCTAssertEqual(draft.firstDay(today: today), today)
        draft.weekdays = [3, 5]
        XCTAssertEqual(draft.firstDay(today: today), today)
        draft.weekdays = [1]
        XCTAssertEqual(draft.firstDay(today: today), "2026-12-28")
        draft.setKind(TaskRepeatKind.afterDone)
        XCTAssertNil(draft.firstDay(today: today))
    }

    func testEditingAnExistingRuleSendsItBackUnchanged() {
        var existing = rule("schedule", "month", every: 2, nth: 3, nthWeekday: 1)
        existing.ends = TaskRepeatEnds(kind: "after", on: nil, after: 7)
        existing.paused = true
        existing.remind_customer = true
        let draft = TaskRepeatDraft(rule: existing, due: "2026-07-20")
        XCTAssertEqual(draft.monthMode, .nth)
        XCTAssertEqual(draft.endsAfter, 7)
        XCTAssertEqual(draft.remindCustomer, true)
        XCTAssertEqual(
            taskRepeatDetailLine(draft.asRule(due: "2026-07-20"), locale: en),
            taskRepeatDetailLine(existing, locale: en)
        )
    }

    func testARepeatOnTheDueDayMovesWithItAndOtherDaysStay() {
        let onTheDay = TaskRepeatDraft(
            rule: rule("schedule", "week", every: 1, weekdays: [1]), due: "2026-07-20"
        )
        XCTAssertEqual(onTheDay.asRule(due: "2026-07-23").weekdays, [4])
        let twoDays = TaskRepeatDraft(
            rule: rule("schedule", "week", every: 1, weekdays: [1, 4]), due: "2026-07-20"
        )
        XCTAssertEqual(twoDays.asRule(due: "2026-07-24").weekdays, [1, 4])
    }

    // MARK: activity lines

    private func event(_ kind: String, from: JSONValue? = nil, to: JSONValue? = nil) -> TaskFeedItem {
        TaskFeedItem(
            kind: "event", id: "e1", created_at: "2026-11-10T12:00:00Z", event: kind,
            from: from, to: to, from_user: nil, to_user: nil, actor: nil,
            body: nil, author: nil, edited_at: nil, attachments: nil
        )
    }

    func testPriorityLabelAndRepeatEventsReadAsSentences() {
        XCTAssertEqual(
            taskHistorySentence(event("priority", to: "urgent"), by: "Sam", locale: en),
            "Sam set the priority to Urgent"
        )
        XCTAssertEqual(
            taskHistorySentence(
                event("label_added", to: ["tag_id": "t1", "name": "Warranty"]),
                by: "Sam", locale: en
            ),
            "Sam added the tag Warranty"
        )
        XCTAssertEqual(
            taskHistorySentence(
                event("label_removed", from: ["tag_id": "t1", "name": "Warranty"]),
                by: "Sam", locale: en
            ),
            "Sam removed the tag Warranty"
        )
        XCTAssertEqual(
            taskHistorySentence(
                event("repeat", to: ["kind": "after_done", "unit": "month", "every": 6]),
                by: "Sam", locale: en
            ),
            "Sam set this to repeat: Repeats 6 months after it's done"
        )
        XCTAssertEqual(
            taskHistorySentence(event("repeat", from: ["kind": "schedule"], to: nil), by: "Sam", locale: en),
            "Sam stopped this repeating"
        )
    }

    func testAnEventWithNothingUsableFallsBackToUpdated() {
        XCTAssertEqual(
            taskHistorySentence(event("label_added", to: ["tag_id": "t1"]), by: "Sam", locale: en),
            "Sam updated this task"
        )
        XCTAssertEqual(
            taskHistorySentence(event("repeat", to: ["note": "x"]), by: "Sam", locale: en),
            "Sam updated this task"
        )
    }
}
