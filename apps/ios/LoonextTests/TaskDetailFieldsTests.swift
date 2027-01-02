import XCTest
@testable import Loonext

/// What an open task shows in its rows, and what stays when an edit comes back.
@MainActor
final class TaskDetailFieldsTests: XCTestCase {
    private func at(_ day: Int, _ hour: Int) -> Date {
        Calendar(identifier: .gregorian).date(
            from: DateComponents(year: 2026, month: 12, day: day, hour: hour)
        )!
    }

    /// Wednesday 23 December 2026, 10 in the morning on this phone.
    private var clock: TaskClock { TaskClock(now: at(23, 10), in: .current) }

    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func task(_ more: String = "", done: Bool = false) throws -> TaskDetail {
        let rest = more.isEmpty ? "" : "," + more
        return try decode(#"""
        {"id":"t1","company_id":"c1","title":"Fix the sink","created_by_user_id":"u1",
         "created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z",
         "done":\#(done),"status":"open"\#(rest)}
        """#)
    }

    private func rows(_ task: TaskDetail) -> TaskFieldValues {
        TaskFieldValues(task, clock: clock, locale: MessageLocale.en, meUserId: "u1", nameOf: { $0 == "u2" ? "Ben" : nil })
    }

    // MARK: When

    func testABookedTaskShowsItsVisitAndItsDueDateOnlyIfItHasOne() throws {
        let booked = rows(try task("\"scheduled_at\":\"\(encodeDueAt(at(24, 9)))\""))
        XCTAssertEqual(booked.booked, TaskWhen(day: "2026-12-24", at: at(24, 9), booked: true))
        XCTAssertNil(booked.due)

        let both = rows(try task(
            "\"scheduled_at\":\"\(encodeDueAt(at(24, 9)))\",\"due_on\":\"2026-12-30\""
        ))
        XCTAssertEqual(both.due, TaskDue(day: "2026-12-30"))
    }

    func testAnOpenTasksVisitIsOverOnceItsDayHasPassed() throws {
        let yesterday = "\"scheduled_at\":\"\(encodeDueAt(at(22, 9)))\""
        XCTAssertTrue(rows(try task(yesterday)).isVisitOver)
        XCTAssertFalse(rows(try task(yesterday, done: true)).isVisitOver)
        XCTAssertFalse(rows(try task("\"scheduled_at\":\"\(encodeDueAt(at(23, 8)))\"")).isVisitOver)
        XCTAssertFalse(rows(try task()).isVisitOver)
    }

    /// Three visits, on 24, 26 and 28 December.
    private func visits(_ crews: [[String]]) -> String {
        let all = zip([24, 26, 28], crews).map { day, crew in
            #"{"id":"b\#(day)","starts_at":"\#(encodeDueAt(at(day, 9)))","assignee_ids":\#(crew)}"#
        }
        return #""scheduled_at":"\#(encodeDueAt(at(24, 9)))","assignee_ids":["u1","u2"],"visits":[\#(all.joined(separator: ","))]"#
    }

    func testEveryVisitStillAheadHasALineOfItsOwn() throws {
        let json = visits([["u1", "u2"], ["u2", "u1"], ["u1", "u2"]])
        let shown = rows(try task(json))
        XCTAssertEqual(shown.visits.map(\.id), ["b24", "b26", "b28"])
        XCTAssertEqual(shown.visits.map(\.when.day), ["2026-12-24", "2026-12-26", "2026-12-28"])
        XCTAssertFalse(shown.visits.crewsDiffer(from: shown.people))
        XCTAssertEqual(rows(try task(json, done: true)).visits, [])
        XCTAssertEqual(rows(try task("\"scheduled_at\":\"\(encodeDueAt(at(24, 9)))\"")).visits.map(\.id), [nil])
    }

    func testTheFirstVisitNobodyIsGoingToIsNeverFoldedAway() {
        func visits(_ crews: [Int]) -> [VisitAhead] {
            crews.enumerated().map { index, people in
                VisitAhead(
                    id: "b\(index)", when: TaskWhen(day: "2026-12-2\(index)", at: nil, booked: true),
                    crew: (0 ..< people).map { AssigneeFace(id: "u\($0)", name: nil) }
                )
            }
        }
        let long = visits([1, 1, 1, 1, 0, 0, 1])
        XCTAssertEqual(long.shownFirst(namesCrews: true).map(\.id), ["b0", "b1", "b2", "b4"])
        XCTAssertEqual(long.shownFirst(namesCrews: false).map(\.id), ["b0", "b1", "b2"])
        XCTAssertEqual(visits([0, 1, 1, 1, 0]).shownFirst(namesCrews: true).map(\.id), ["b0", "b1", "b2"])
        XCTAssertEqual(visits([1, 1, 1, 1]).shownFirst(namesCrews: true).count, 4)
        XCTAssertTrue(long.nameEverybody(of: [AssigneeFace(id: "u0", name: nil)]))
        XCTAssertFalse(visits([1, 1, 1, 1, 2]).nameEverybody(of: [AssigneeFace(id: "u1", name: nil)]))
    }

    func testVisitsSayWhoGoesWhenItIsNotEverybodyEveryTime() throws {
        let shown = rows(try task(visits([["u1", "u2"], ["u2"], []])))
        XCTAssertTrue(shown.visits.crewsDiffer(from: shown.people))
        XCTAssertTrue(shown.visits.nameEverybody(of: shown.people))
        let words = shown.visits.map { $0.crewText(meUserId: "u1", locale: MessageLocale.en) }
        XCTAssertEqual(words, [listed(["you", "Ben"], locale: MessageLocale.en), "Ben", "nobody yet"])
        XCTAssertFalse(Array(shown.visits.dropFirst(2)).nameEverybody(of: shown.people))
        let nobody = rows(try task("\"scheduled_at\":\"\(encodeDueAt(at(24, 9)))\""))
        XCTAssertTrue(nobody.visits.crewsDiffer(from: nobody.people))
    }

    func testAFinishedTaskSaysWhenItWasDoneAndByWhomInsteadOfWhenItWasDue() throws {
        func done(by person: String) -> String {
            #""due_on":"2026-12-30","done_at":"\#(encodeDueAt(at(22, 13)))","done_by_user_id":"\#(person)""#
        }
        let shown = rows(try task(done(by: "u2"), done: true))
        XCTAssertEqual(shown.finished, TaskWhen(day: "2026-12-22", at: at(22, 13), booked: false))
        XCTAssertEqual(shown.finishedBy, AssigneeFace(id: "u2", name: "Ben"))
        XCTAssertNil(shown.due)
        XCTAssertNil(rows(try task(done(by: "u9"), done: true)).finishedBy?.name)

        let open = rows(try task("\"due_on\":\"2026-12-30\""))
        XCTAssertNil(open.finished)
        XCTAssertEqual(open.due, TaskDue(day: "2026-12-30"))
    }

    func testAFinishedTaskSaysWhatNobodyAskedForYet() throws {
        let work = #""to_bill":{"quote_id":"q1","conversation_id":"c1","amount_cents":45000,"currency":"usd","description":"Deck"}"#
        XCTAssertEqual(rows(try task(work, done: true)).money?.title, "$450 to bill")
        XCTAssertNil(rows(try task(work)).money)
        XCTAssertNil(rows(try task(done: true)).money)
    }

    func testAFinishedTaskGoesOnSayingWhereItsMoneyStands() throws {
        func payment(_ status: String) -> String {
            #""payment":{"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","#
                + #""description":"Deck","status":"\#(status)","created_at":"\#(encodeDueAt(Date()))"}"#
        }
        let owed = rows(try task(payment("requested"), done: true)).money
        XCTAssertEqual(owed?.title, "$450 owed")
        XCTAssertEqual(owed?.symbol, "hourglass")
        XCTAssertEqual(rows(try task(payment("paid"), done: true)).money?.title, "$450 paid")
        let settled = #""settled":{"quote_id":"q1","amount_cents":45000,"currency":"usd"}"#
        XCTAssertEqual(rows(try task(settled, done: true)).money?.title, "$450, nothing left to bill")
    }

    func testAFinishedTaskSaysWhenTheNextOneIs() throws {
        let next = #""next_task":{"id":"t2","due_on":"2027-12-23","due_at":null,"scheduled_at":null}"#
        XCTAssertEqual(
            rows(try task(next, done: true)).nextOne,
            OtherTask(id: "t2", when: TaskWhen(day: "2027-12-23", at: nil, booked: false))
        )
        XCTAssertNil(rows(try task(next)).nextOne)

        let booked = #""next_task":{"id":"t2","due_on":"2027-12-23","scheduled_at":"\#(encodeDueAt(at(28, 9)))"}"#
        XCTAssertEqual(
            rows(try task(booked, done: true)).nextOne?.when, TaskWhen(day: "2026-12-28", at: at(28, 9), booked: true)
        )
    }

    func testOneThatCameBackSaysWhenItWasDoneLast() throws {
        let last = #""last_task":{"id":"t0","done_at":"\#(encodeDueAt(at(2, 15)))"}"#
        XCTAssertEqual(
            rows(try task(last)).lastOne,
            OtherTask(id: "t0", when: TaskWhen(day: "2026-12-02", at: nil, booked: false))
        )
        XCTAssertNil(rows(try task(last, done: true)).lastOne)
        XCTAssertNil(rows(try task()).lastOne)
    }

    /// Its visit is on a number they can't see, so there is nothing to press.
    /// Booked at noon on that day in December, with what the server says about the way there.
    private func way(_ said: String, day: Int = 23) -> String {
        #""scheduled_at":"\#(encodeDueAt(at(day, 12)))","on_my_way":{"conversation_id":"th1",\#(said)}"#
    }

    func testOnTheDayTheCustomerCanBeToldThatSomebodyIsOnTheWay() throws {
        let choices = #""failed":false,"choices":[{"minutes":20,"text":"En route - environ 20 minutes."}]"#
        XCTAssertEqual(rows(try task(way(choices))).onMyWay.map(\.text), ["En route - environ 20 minutes."])
        XCTAssertNil(rows(try task(way(choices))).told)
        // What was read yesterday, without signal since.
        XCTAssertTrue(rows(try task(way(choices, day: 24))).onMyWay.isEmpty)
    }

    @MainActor
    func testOnTheRoadOnlyRunningLateIsLeftToSay() throws {
        let words = #""failed":false,"late":true,"choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]"#
        let before = rows(try task(way(words)))
        XCTAssertTrue(before.canRunLate)
        XCTAssertEqual(onMyWayStep(before.onMyWay, locale: "en", onLate: {}, onChoose: { _ in })?.instead?.label, "Running late")

        let there = encodeDueAt(clock.now.addingTimeInterval(20 * 60))
        let onTheRoad = #""coming":{"by":"u1","there_at":"\#(there)"},"failed":false,"late":true,"choices":[]"#
        let after = rows(try task(way(onTheRoad)))
        XCTAssertTrue(after.canRunLate)
        XCTAssertEqual(onMyWayStep(after.onMyWay, locale: "en", onLate: {}, onChoose: { _ in })?.label, "Running late")
        XCTAssertNil(onMyWayStep(after.onMyWay, locale: "en", onChoose: { _ in }))
        // What was read yesterday, without signal since.
        XCTAssertFalse(rows(try task(way(onTheRoad, day: 24))).canRunLate)
    }

    func testTheTaskSaysWhoIsOnTheWayUntilTheyAreThere() throws {
        func told(_ name: String, minutesAgo: Double) throws -> String? {
            let there = encodeDueAt(clock.now.addingTimeInterval(-minutesAgo * 60))
            let said = #""coming":{"by":"\#(name)","there_at":"\#(there)"},"failed":false,"choices":[]"#
            return rows(try task(way(said))).told?.words
        }
        XCTAssertTrue(try XCTUnwrap(told("u2", minutesAgo: -20)).hasPrefix("Ben arrives about\u{00A0}10:20"))
        XCTAssertTrue(try XCTUnwrap(told("u1", minutesAgo: 10)).hasPrefix("You arrive about\u{00A0}9:50"))
        XCTAssertNil(try told("u2", minutesAgo: 16))
    }

    func testATextAboutTheWayThereThatNeverArrivedSaysSo() throws {
        let told = rows(try task(way(#""failed":true,"choices":[]"#))).told
        XCTAssertEqual(told?.words, "Text not delivered")
        XCTAssertEqual(told?.state, .failed)
    }

    func testACustomerWhomNobodyToldAboutTheLaterTimeStillExpectsTheOldOne() throws {
        // However long ago that was.
        let there = encodeDueAt(clock.now.addingTimeInterval(-7200))
        func values(_ name: String) throws -> TaskFieldValues {
            let said = #""expected":{"by":"\#(name)","there_at":"\#(there)"},"late":true,"failed":false,"choices":[]"#
            return rows(try task(way(said)))
        }
        let ben = try XCTUnwrap(values("u2").told)
        XCTAssertTrue(ben.words.hasPrefix("Still expects Ben about\u{00A0}8"), ben.words)
        XCTAssertEqual(ben.state, .outdated)
        XCTAssertTrue(try XCTUnwrap(values("u1").told).words.hasPrefix("Still expects you about\u{00A0}8"))
        // They need more than a reminder now.
        XCTAssertNil(try values("u1").reminder)
        XCTAssertTrue(try values("u1").canRunLate)
    }

    @MainActor
    func testWhoeverStillExpectsTheOldTimeCanBeToldTheNewOne() throws {
        let there = encodeDueAt(clock.now.addingTimeInterval(-7200))
        func values(_ more: String) throws -> TaskFieldValues {
            let choices = #""choices":[{"minutes":20,"text":"On my way - about 20 minutes."}]"#
            return rows(try task(way(#""expected":{"by":"u1","there_at":"\#(there)"},"failed":false,\#(more),\#(choices)"#)))
        }
        let untold = try values(#""tell":true"#)
        XCTAssertTrue(untold.canTell)
        let step = onMyWayStep(untold.onMyWay, locale: "en", onTell: {}, onLate: {}, onChoose: { _ in })
        XCTAssertEqual(step?.actions.map(\.label), ["Tell them"])

        // Somebody pressed Send, and it goes within a minute.
        let sending = try values(#""sending":true"#)
        XCTAssertFalse(sending.canTell)
        XCTAssertNil(sending.told)
        XCTAssertEqual(sending.onMyWay.count, 1)
    }

    func testAHiddenTaskKeepsItsVisitToItself() throws {
        let hidden = rows(try task("\"viewer_level\":\"none\",\"scheduled_at\":\"\(encodeDueAt(at(22, 9)))\""))
        XCTAssertNil(hidden.booked)
        XCTAssertFalse(hidden.isVisitOver)
    }

    func testOnlyAnOpenTaskIsLate() throws {
        XCTAssertTrue(rows(try task("\"due_on\":\"2026-12-22\"")).isOverdue)
        XCTAssertFalse(rows(try task("\"due_on\":\"2026-12-23\"")).isOverdue)
        XCTAssertFalse(rows(try task("\"due_on\":\"2026-12-22\"", done: true)).isOverdue)
        XCTAssertFalse(rows(try task()).isOverdue)
    }

    // MARK: Photos

    /// D224: the customer's page shows what the crew took, and only an image is a photo.
    func testOnlyTheCrewsPhotosCanBeGivenToTheCustomer() throws {
        func holding(_ source: String, _ kind: String) throws -> Bool {
            try task(#""attachments":[{"id":"f1","source":"\#(source)","kind":"\#(kind)","created_at":"2026-12-20T15:00:00Z"}]"#).hasCrewPhotos
        }
        XCTAssertTrue(try holding("note", "image"))
        XCTAssertFalse(try holding("mms", "image"))
        XCTAssertFalse(try holding("note", "file"))
    }

    func testALiveLinkIsReadOnAnyVisit() throws {
        XCTAssertEqual(
            try task(#""photo_share":{"expires_at":"2027-01-20T15:00:00Z"}"#).photo_share?.expires_at,
            "2027-01-20T15:00:00Z"
        )
        XCTAssertNil(try task(#""photo_share":null"#).photo_share)
        XCTAssertNil(try task().photo_share)
    }

    func testTakingALabelOffIsSentAsNull() {
        XCTAssertEqual(photoLabelBody("after"), .object(["work_phase": .string("after")]))
        XCTAssertEqual(photoLabelBody(nil), .object(["work_phase": .null]))
    }

    // MARK: Reminders

    func testAReminderIsOfferedOnlyWhereATextCanGoOut() throws {
        let due = "\"due_on\":\"2026-12-24\",\"conversation_id\":\"v1\""
        XCTAssertEqual(rows(try task(due)).reminder, TaskReminder(isOn: true, news: nil))
        XCTAssertEqual(
            rows(try task(due + #","reminders":{"state":"sent"}"#)).reminder,
            TaskReminder(isOn: true, news: "A reminder was sent.")
        )
        XCTAssertEqual(
            rows(try task(due + #","reminders_off":true"#)).reminder, TaskReminder(isOn: false, news: nil)
        )

        let none = [
            #""due_on":"2026-12-24""#,
            #""conversation_id":"v1""#,
            #""due_on":"2026-12-22","conversation_id":"v1""#,
            due + #","reminders":{"state":"none_configured"}"#,
            due + #","viewer_level":"none""#,
            due + #","calendar_hold":true"#,
        ]
        for more in none {
            XCTAssertNil(rows(try task(more)).reminder, more)
        }
        XCTAssertNil(rows(try task(due, done: true)).reminder)
    }

    // MARK: Who and where

    func testTheCustomerIsTheContactOrWhoeverCalled() throws {
        XCTAssertNil(rows(try task()).customer)
        XCTAssertEqual(
            rows(try task(#""contact":{"id":"k1","name":"Pat"}"#)).customer,
            TaskCustomer(contactId: "k1", name: "Pat")
        )
        let call = #"""
        "source_call":{"id":"call1","call_session_id":"s1","caller_e164":null,"caller_name":null,
         "outcome":"answered","started_at":"2026-12-23T09:00:00Z","ended_at":null,"contact_id":null}
        """#
        XCTAssertEqual(
            rows(try task(call)).customer, TaskCustomer(contactId: nil, name: "Unknown caller")
        )
    }

    func testPeopleAreNamedFromTheTaskThenFromTheTeam() throws {
        let shown = rows(try task(#"""
        "assignee_ids":["u1","u2"],"assignees":[{"user_id":"u1","display_name":"Sam"}]
        """#)).people
        XCTAssertEqual(shown, [AssigneeFace(id: "u1", name: "Sam"), AssigneeFace(id: "u2", name: "Ben")])
    }

    func testAnAddressSaysWhereItCameFromUnlessSomebodyTypedIt() throws {
        let place = #""addr_street":"14 Birch Lane","addr_city":"Napa","addr_provenance":"#
        let read = rows(try task(place + #""message""#))
        XCTAssertEqual(read.address, "14 Birch Lane, Napa")
        XCTAssertEqual(read.addressSource, "From the message")
        XCTAssertNil(rows(try task(place + #""manual""#)).addressSource)
    }

    func testAStoppedRepeatIsGone() throws {
        let live = #""repeat":{"kind":"schedule","unit":"day","every":1}"#
        XCTAssertNotNil(rows(try task(live)).repeatRule)
        let stopped = #""repeat":{"kind":"schedule","unit":"day","every":1,"stopped":true}"#
        XCTAssertNil(rows(try task(stopped)).repeatRule)
    }

    func testATaskOnANumberTheyCannotSeeIsHidden() throws {
        XCTAssertTrue(try task(#""viewer_level":"none""#).isHidden)
        XCTAssertFalse(try task().isHidden)
    }

    // MARK: After an edit

    func testAnEditKeepsWhatItsAnswerLeavesOut() throws {
        let before = try task(#"""
        "scheduled_at":"2026-12-24T14:00:00Z","number":142,"allowed_actions":["complete"],
        "priority":"high","labels":[{"id":"l1","name":"Warranty"}],
        "contact":{"id":"k1","name":"Pat"},"due_on":"2026-12-30","reminders":{"state":"sent"}
        """#)
        let row: TaskRowPatch = try decode(#"""
        {"id":"t1","title":"Fix the tap","description":"Bring washers","due_on":"2026-12-30",
         "updated_at":"2026-12-02T00:00:00Z"}
        """#)
        let after = before.applying(row)
        XCTAssertEqual(after.title, "Fix the tap")
        XCTAssertEqual(after.description, "Bring washers")
        XCTAssertEqual(after.due_on, "2026-12-30")
        XCTAssertEqual(after.scheduled_at, "2026-12-24T14:00:00Z")
        XCTAssertEqual(after.number, 142)
        XCTAssertEqual(after.allowed_actions, ["complete"])
        XCTAssertEqual(after.priorityValue, .high)
        XCTAssertEqual(after.labelList.map(\.name), ["Warranty"])
        XCTAssertEqual(after.contact?.name, "Pat")
        XCTAssertEqual(after.reminders?.state, "sent")
    }

    func testANewTimeForgetsTheOldReminder() throws {
        let before = try task(#""due_at":"2026-12-24T14:00:00Z","reminders":{"state":"sent"}"#)
        let row: TaskRowPatch = try decode(#"""
        {"id":"t1","title":"Fix the sink","due_at":"2026-12-28T14:00:00Z",
         "updated_at":"2026-12-02T00:00:00Z"}
        """#)
        XCTAssertNil(before.applying(row).reminders)
    }
}
