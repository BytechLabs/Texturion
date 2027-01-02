import SwiftUI
import XCTest
@testable import Loonext

/// #714 / #725: the vectors of `apps/web/src/components/activity/activity-line.test.ts`
/// and `activity-timeline.test.tsx`, so the phone reads one event the way the
/// web does. Mirrors `ActivityLineTest.kt`.
final class ActivityLineTests: XCTestCase {
    private let fr = MessageLocale.frCA
    private let names: [String: String] = ["u1": "Sam Ortiz", "u2": "Ana Lee"]

    private func nameOf(_ id: String?) -> String? {
        guard let id else { return nil }
        return names[id]
    }

    private func item(
        _ kind: String,
        _ payload: [String: JSONValue] = [:],
        category: String = "change",
        source: ActivitySource? = nil,
        actor: ActivityActor = ActivityActor(type: "member", user_id: "u1", display_name: "Sam Ortiz")
    ) -> ActivityItem {
        ActivityItem(
            id: "id-\(kind)",
            kind: kind,
            category: category,
            occurred_at: "2026-11-10T15:00:00.000Z",
            actor: actor,
            payload: payload,
            source: source
        )
    }

    private func step(_ kind: String, _ payload: [String: JSONValue] = [:]) -> ActivityItem {
        item(kind, payload, category: "call", source: ActivitySource(type: "call", id: "call-1"))
    }

    private func say(
        _ item: ActivityItem,
        _ locale: String? = nil,
        type: ActivityRecordType = .contact,
        recordId: String = "c1"
    ) -> String {
        activityLine(
            item, recordType: type, recordId: recordId, nameOf: nameOf, locale: locale
        ).text
    }

    private let callSteps = [
        "call_arrived", "call_placed", "call_rang", "call_declined",
        "call_answered", "call_voicemail", "call_ended",
    ]

    func testEveryCallStepKindHasItsOwnSentenceInBothLanguages() {
        let unknownEn = AppStrings.translate(nil, "activity.unknownKind")
        let unknownFr = AppStrings.translate(fr, "activity.unknownKind")
        for kind in callSteps {
            XCTAssertNotEqual(say(step(kind)), unknownEn, kind)
            XCTAssertNotEqual(say(step(kind), fr), unknownFr, kind)
        }
    }

    func testNamesWhosePhonesRangAndWhoAskedToBeRung() {
        XCTAssertEqual(
            say(step("call_rang", ["user_ids": ["u1", "u2"]])),
            "Rang Sam Ortiz, Ana Lee"
        )
        XCTAssertEqual(
            say(step("call_rang", ["user_ids": ["u2"], "asked": true])),
            "Ana Lee asked to be rung"
        )
        XCTAssertEqual(say(step("call_rang", ["user_ids": ["nobody"]])), "Rang someone")
    }

    func testSaysWhyItCameInAndWhyItWentToVoicemail() {
        XCTAssertEqual(say(step("call_arrived", ["routing": "rang"])), "Call came in")
        XCTAssertEqual(
            say(step("call_arrived", ["routing": "after_hours"])),
            "Call came in. " + AppStrings.translate(nil, "shell.callRoutingAfterHours")
        )
        XCTAssertEqual(
            say(step("call_voicemail", ["cause": "no_answer_in_time"])),
            "Went to voicemail. " + AppStrings.translate(nil, "shell.callEndedNoAnswerInTime")
        )
        XCTAssertEqual(
            say(step("call_voicemail", ["cause": "after_hours"])),
            "Went to voicemail. " + AppStrings.translate(nil, "shell.callRoutingAfterHours")
        )
        XCTAssertEqual(say(step("call_voicemail", ["cause": .null])), "Went to voicemail")
    }

    func testSaysHowLongTheCallLastedAndWhyItEnded() {
        XCTAssertEqual(
            say(step("call_ended", ["reason": "caller_hung_up", "seconds": 12])),
            "Call ended, after 12 sec. " + AppStrings.translate(nil, "shell.callEndedCallerHungUp")
        )
        XCTAssertEqual(
            say(step("call_ended", ["reason": "answered", "seconds": 0])),
            "Call ended"
        )
    }

    func testAnAutomatedTextSaysWhichAutomationSentIt() {
        func text(_ payload: [String: JSONValue]) -> ActivityItem {
            item("text_out", payload, category: "message")
        }
        XCTAssertEqual(
            say(text(["automated": true, "automation": "missed_call_text"])),
            "Text sent automatically. Missed-call text"
        )
        XCTAssertEqual(
            say(text(["automated": true, "automation": .null])),
            "Text sent automatically"
        )
        XCTAssertEqual(say(text(["automated": false])), "Text sent")
        XCTAssertEqual(
            say(text(["automated": true, "automation": "missed_call_text"]), fr),
            "Texto envoyé automatiquement. Texto d’appel manqué"
        )
    }

    func testSaysACallWithItsDirectionOutcomeTalkTimeAndWhyItEnded() {
        let line = say(
            item(
                "call",
                [
                    "direction": "inbound", "outcome": "missed", "talk_seconds": 0,
                    "ended_reason": "no_answer_in_time",
                ],
                category: "call"
            )
        )
        XCTAssertTrue(line.contains("Incoming call, not answered"), line)
        XCTAssertEqual(line.components(separatedBy: ", ").count, 2)
    }

    func testSaysAnEditWithTheFieldBeforeAndAfter() {
        XCTAssertEqual(
            say(item("edited", ["field": "name", "from": "Jane", "to": "Jane Doe"])),
            "Changed name from Jane to Jane Doe"
        )
    }

    func testSaysAClearedFieldAndABoolean() {
        XCTAssertEqual(
            say(item("edited", ["field": "email", "from": "a@b.co", "to": .null])),
            "Cleared email (was a@b.co)"
        )
        XCTAssertEqual(
            say(item("edited", ["field": "spam", "to": true])),
            "Set spam flag to yes"
        )
    }

    func testAChangeToATaskReadsAsWordsNeverAsACode() {
        let none: JSONValue = ["contact_id": nil, "conversation_id": nil]
        let maria: JSONValue = ["contact_id": "a0000000-1", "conversation_id": "b0000000-1"]
        let other: JSONValue = ["contact_id": "a0000000-2", "conversation_id": nil]
        let link: JSONValue = ["relation": "blocks", "number": 4, "title": "Order the tile"]
        let weekly: JSONValue = ["kind": "schedule", "unit": "week", "every": 1, "weekdays": [2], "ends_kind": "never"]
        func edit(_ field: String, _ from: JSONValue, _ to: JSONValue, _ locale: String? = nil) -> String {
            say(item("edited", ["field": .string(field), "from": from, "to": to]), locale)
        }
        XCTAssertEqual(edit("customer", none, maria), "Added the customer")
        XCTAssertEqual(edit("customer", maria, other), "Changed the customer")
        XCTAssertEqual(edit("customer", maria, none), "Removed the customer")
        XCTAssertEqual(edit("confirmation", nil, "2026-12-26T15:27:35Z"), "Customer confirmed")
        XCTAssertEqual(edit("confirmation", "2026-12-26T15:27:35Z", nil), "Took back the confirmation")
        XCTAssertEqual(edit("description", "Old", "New"), "Changed the details")
        XCTAssertEqual(edit("reminders", false, true), "Turned reminders off")
        XCTAssertEqual(edit("reminders", true, false), "Turned reminders on")
        XCTAssertEqual(edit("repeat", nil, weekly), "Repeats every Tuesday")
        XCTAssertEqual(edit("repeat", weekly, nil), "Stopped it repeating")
        XCTAssertEqual(edit("link_added", nil, link), "Linked T-4 Order the tile")
        XCTAssertEqual(edit("link_removed", link, nil), "Unlinked T-4 Order the tile")
        XCTAssertEqual(edit("due", nil, "2026-12-24"), "Set due date to Dec 24")
        XCTAssertEqual(edit("priority", "normal", "urgent"), "Changed priority from Normal to Urgent")
        XCTAssertEqual(edit("status", "open", "closed"), "Changed status from Open to Closed")
        XCTAssertEqual(edit("customer", maria, none, fr), "Client retiré")

        // The field can be feminine or plural, so nothing in the sentence agrees with it.
        XCTAssertEqual(edit("address", "1 Elm St", "2 Oak Ave", fr), "Adresse : 2 Oak Ave (avant : 1 Elm St)")
        XCTAssertEqual(edit("address", nil, "2 Oak Ave", fr), "Adresse : 2 Oak Ave")
        XCTAssertEqual(edit("address", "1 Elm St", nil, fr), "Adresse : vide (avant : 1 Elm St)")
        XCTAssertEqual(edit("notes", "Old", "New", fr), "Modification : Notes")
        func secondAddress(_ change: String) -> String {
            say(item("edited", ["field": "other_address", "change": .string(change), "to": "2 Oak Ave"]), fr)
        }
        XCTAssertEqual(secondAddress("added"), "Ajout : Adresse supplémentaire, 2 Oak Ave")
        XCTAssertEqual(secondAddress("updated"), "Adresse supplémentaire : 2 Oak Ave")
        XCTAssertEqual(secondAddress("removed"), "Retrait : Adresse supplémentaire")
    }

    func testNamesTheTeammateInAnAssignmentAndAMentionAndFallsBackForOneWhoLeft() {
        XCTAssertEqual(say(item("assigned", ["to_user_id": "u1"])), "Assigned to Sam Ortiz")
        XCTAssertEqual(say(item("mentioned", ["user_id": "gone"])), "Mentioned someone")
        XCTAssertEqual(say(item("unassigned")), "Unassigned")
    }

    func testSaysHowAnOptOutHappened() {
        XCTAssertEqual(
            say(item("opted_out", ["source": "stop_keyword"])), "Opted out by texting STOP"
        )
        XCTAssertEqual(
            say(item("opted_out", ["source": "manual"])), "Opted out by a teammate"
        )
        XCTAssertEqual(say(item("opted_out")), "Opted out")
    }

    func testLinksATextToItsMessageInItsThreadAndAJobToTheJob() {
        let text = activityLine(
            item(
                "text_in", category: "message",
                source: ActivitySource(type: "message", id: "m1", conversation_id: "conv-1")
            ),
            recordType: .contact, recordId: "c1", nameOf: nameOf
        )
        XCTAssertEqual(text.open, .thread(conversationId: "conv-1", messageId: "m1"))
        let task = activityLine(
            item(
                "task_created", ["title": "Fix tap"],
                source: ActivitySource(type: "task", id: "t1")
            ),
            recordType: .contact, recordId: "c1", nameOf: nameOf
        )
        XCTAssertEqual(task.open, .task(taskId: "t1"))
        XCTAssertEqual(task.text, "Task created: Fix tap")
    }

    func testDoesNotLinkAJobsOwnEventsBackToTheJob() {
        let line = activityLine(
            item("created", source: ActivitySource(type: "task", id: "t1")),
            recordType: .task, recordId: "t1", nameOf: nameOf
        )
        XCTAssertNil(line.open)
    }

    func testATasksOwnPageDoesNotRepeatItsTitle() {
        let created = item("created", ["title": "Fix tap"])
        XCTAssertEqual(say(created, type: .task, recordId: "t1"), "Created")
        XCTAssertTrue(say(created, type: .contact).contains("Fix tap"))
    }

    func testAnAddressReadsAsOneLine() {
        let address: JSONValue = [
            "street": "14 Birch Lane", "unit": .null, "city": "Napa",
            "state": "CA", "postal_code": "94559", "country": .null,
        ]
        XCTAssertEqual(activityValue("address", address), "14 Birch Lane, Napa, CA 94559")
    }

    func testTheNewestIsFirstAndBeingCreatedLast() {
        func event(_ kind: String, _ id: String, _ iso: String) -> ActivityItem {
            ActivityItem(
                id: id, kind: kind, category: "change", occurred_at: iso,
                actor: ActivityActor(type: "system"), payload: [:]
            )
        }
        // The server sends the newest first, and puts the person on the task in the same moment it is made.
        let rows = newestFirst([
            event("completed", "a3", "2026-11-10T10:00:00Z"),
            event("created", "a1", "2026-11-10T08:00:00Z"),
            event("edited", "a2", "2026-11-10T08:00:00Z"),
        ])
        XCTAssertEqual(rows.map(\.id), ["a3", "a2", "a1"])
    }

    func testATaskSaysHowEachThingStandsNotEveryTurnItTook() {
        let steps: [(kind: String, payload: [String: JSONValue])] = [
            ("reopened", [:]),
            ("completed", [:]),
            ("edited", ["field": "customer", "to": nil]),
            ("edited", ["field": "due", "to": "2026-12-24"]),
            ("edited", ["field": "customer", "to": ["contact_id": "a1"]]),
            ("edited", ["field": "link_removed", "from": ["task_id": "t4"]]),
            ("edited", ["field": "link_added", "to": ["task_id": "t4"]]),
            ("edited", ["field": "link_added", "to": ["task_id": "t5"]]),
            ("unassigned", ["from_user_id": "u1"]),
            ("assigned", ["to_user_id": "u2"]),
            ("assigned", ["to_user_id": "u1"]),
            ("text_out", [:]),
            ("text_out", [:]),
            ("created", [:]),
        ]
        let newest = steps.enumerated().map { place, step in
            ActivityItem(
                id: String(place), kind: step.kind, category: "change", occurred_at: "2026-12-20T10:00:00Z",
                actor: ActivityActor(type: "system"), payload: step.payload
            )
        }
        XCTAssertEqual(latestOfEach(newest).map(\.id), ["0", "2", "3", "5", "7", "8", "9", "11", "12", "13"])
    }

    func testACustomersHistorySaysADaysTextsOnceForEachSide() {
        let steps: [(kind: String, at: String, automation: String?)] = [
            ("text_out", "2026-12-20T18:04:00Z", "front_desk"),
            ("text_in", "2026-12-20T18:03:00Z", nil),
            ("text_out", "2026-12-20T18:02:00Z", "front_desk"),
            ("text_in", "2026-12-20T18:01:00Z", nil),
            ("text_out", "2026-12-20T18:00:00Z", nil),
            ("text_in", "2026-12-18T18:00:00Z", nil),
        ]
        let newest = steps.enumerated().map { place, step in
            ActivityItem(
                id: String(place), kind: step.kind, category: "message", occurred_at: step.at,
                actor: ActivityActor(type: "system"),
                payload: step.automation.map { ["automation": .string($0)] } ?? [:]
            )
        }
        XCTAssertEqual(latestOfEach(newest, ofContact: true).map(\.id), ["0", "1", "4", "5"])
        XCTAssertEqual(latestOfEach(newest).count, 6)
    }

    func testSpeaksFrenchForEveryKindItKnows() {
        let kinds = [
            "text_in", "text_out", "scheduled_queued", "scheduled_sent", "scheduled_cancelled",
            "call", "voicemail", "created", "edited", "tagged", "untagged", "merged", "unmerged",
            "deleted", "restored", "assigned", "unassigned", "mentioned", "referenced",
            "opted_out", "opted_in", "blocked", "unblocked", "task_created", "task_completed",
            "completed", "reopened",
        ] + callSteps
        let unknown = AppStrings.translate(nil, "activity.unknownKind")
        for kind in kinds {
            XCTAssertNotEqual(say(item(kind), fr), "", kind)
            XCTAssertNotEqual(say(item(kind)), unknown, kind)
        }
    }

    func testTheCatalogueHasTheSameActivityKeysInBothLanguages() {
        let english = Set(AppStrings.en.keys.filter { $0.hasPrefix("activity.") })
        let french = Set(AppStrings.frCA.keys.filter { $0.hasPrefix("activity.") })
        XCTAssertEqual(english, french)
        XCTAssertGreaterThan(english.count, 100)
    }

    func testWhoDidIt() {
        XCTAssertEqual(activityActor(item("created"), nameOf: nameOf), "Sam Ortiz")
        XCTAssertEqual(
            activityActor(
                item("created", actor: ActivityActor(type: "member", user_id: "u2")),
                nameOf: nameOf
            ),
            "Ana Lee"
        )
        XCTAssertEqual(
            activityActor(
                item("created", actor: ActivityActor(type: "member", user_id: "gone")),
                nameOf: nameOf
            ),
            "A teammate"
        )
        XCTAssertEqual(
            activityActor(item("text_in", actor: ActivityActor(type: "customer")), nameOf: nameOf),
            "The customer"
        )
        XCTAssertEqual(
            activityActor(item("text_out", actor: ActivityActor(type: "automation")), nameOf: nameOf),
            "Automation"
        )
        XCTAssertEqual(
            activityActor(item("call_arrived", actor: ActivityActor(type: "system")), nameOf: nameOf),
            "Loonext"
        )
    }

    func testTheFourPathsAndTheFourFilters() {
        XCTAssertEqual(ActivityRecordType.contact.path("x"), "/v1/contacts/x/activity")
        XCTAssertEqual(ActivityRecordType.conversation.path("x"), "/v1/conversations/x/activity")
        XCTAssertEqual(ActivityRecordType.call.path("x"), "/v1/calls/x/activity")
        XCTAssertEqual(ActivityRecordType.task.path("x"), "/v1/tasks/x/record-activity")
        XCTAssertEqual(
            activityFilterOptions.map { AppStrings.translate(nil, $0.labelKey) },
            ["All", "Messages", "Calls", "Changes"]
        )
        XCTAssertEqual(
            activityFilterOptions.map { $0.category?.rawValue },
            [nil, "message", "call", "change"]
        )
    }

    func testKeepsTheOrderGivenAndGroupsByLocalCalendarDay() {
        func at(_ iso: String) -> ActivityItem {
            ActivityItem(
                id: iso, kind: "created", category: "change", occurred_at: iso,
                actor: ActivityActor(type: "system"), payload: [:]
            )
        }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let groups = groupActivityByDay(
            [at("2026-11-10T20:00:00Z"), at("2026-11-10T08:00:00Z"), at("2026-11-09T08:00:00Z")],
            calendar: calendar
        )
        XCTAssertEqual(groups.map(\.id), ["2026-11-10", "2026-11-09"])
        XCTAssertEqual(groups[0].items.count, 2)
        var west = Calendar(identifier: .gregorian)
        west.timeZone = TimeZone(secondsFromGMT: -8 * 3600) ?? .current
        let evening = groupActivityByDay([at("2026-11-10T03:00:00Z")], calendar: west)
        XCTAssertEqual(evening.map(\.id), ["2026-11-09"])
    }

    func testAnActivityPageDecodesFromTheWire() throws {
        let json = #"""
        {"data":[{"id":"a1","kind":"call_rang","category":"call","occurred_at":"2026-11-10T15:00:00.000Z",
        "actor":{"type":"system","user_id":null,"display_name":null},
        "payload":{"user_ids":["u1"],"asked":false},
        "source":{"type":"call","id":"call-1","conversation_id":null}}],"next_cursor":null}
        """#
        let page = try JSONDecoder().decode(Page<ActivityItem>.self, from: Data(json.utf8))
        XCTAssertEqual(page.data.count, 1)
        XCTAssertEqual(page.data[0].source?.type, "call")
        XCTAssertEqual(say(page.data[0], type: .call, recordId: "call-1"), "Rang Sam Ortiz")
    }
}
