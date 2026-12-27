import XCTest
@testable import Loonext

/// Timeline assembly vectors ported 1:1 from the Android TimelineTest.kt:
/// interleave, pending rows, time headings, and the audit-event lines.
final class MessagingTimelineTests: XCTestCase {
    /// UTC calendar + a fixed "now" (2026-07-15T12:00:00Z) so Today/Yesterday
    /// stay deterministic — the Android test pins zone/today the same way.
    private var calendar: Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC") ?? .current
        cal.locale = Locale(identifier: "en_US_POSIX")
        return cal
    }

    private var now: Date {
        parseWireTimestamp("2026-07-15T12:00:00Z") ?? Date()
    }

    private func message(
        _ id: String,
        at: String,
        direction: String = MessageDirection.inbound,
        by author: String? = nil
    ) -> Message {
        Message(
            id: id,
            conversation_id: "c1",
            direction: direction,
            body: "body \(id)",
            status: direction == MessageDirection.note ? nil : MessageStatus.received,
            segments: nil,
            encoding: nil,
            sent_by_user_id: author,
            error_code: nil,
            error_detail: nil,
            telnyx_message_id: nil,
            done_at: nil,
            done_by_user_id: nil,
            pinned_at: nil,
            pinned_by_user_id: nil,
            created_at: at,
            attachments: [],
            has_task: false,
            promoted_task: nil,
            task_id: nil,
            task: nil
        )
    }

    private func event(
        _ id: String,
        at: String,
        type: String = "status_changed"
    ) -> ConversationEvent {
        ConversationEvent(
            id: id,
            conversation_id: "c1",
            actor_user_id: "u1",
            type: type,
            payload: .object(["to": .string("closed")]),
            created_at: at
        )
    }

    private func build(
        messages: [Message],
        events: [ConversationEvent] = [],
        pending: [PendingSend] = [],
        allMessagesLoaded: Bool = true,
        awayFromNewest: Bool = false
    ) -> [TimelineItem] {
        buildTimeline(
            messages: messages,
            events: events,
            pending: pending,
            allMessagesLoaded: allMessagesLoaded,
            calendar: calendar,
            now: now,
            awayFromNewest: awayFromNewest
        )
    }

    private func call(_ id: String, at: String, _ payload: [String: JSONValue] = [:]) -> ConversationEvent {
        ConversationEvent(
            id: id,
            conversation_id: "c1",
            actor_user_id: "u1",
            type: "call_completed",
            payload: .object(payload),
            created_at: at
        )
    }

    /// The clock writes a narrow space before AM.
    private func plain(_ label: String) -> String {
        label.replacingOccurrences(of: "\u{202F}", with: " ")
    }

    private func headings(_ timeline: [TimelineItem]) -> [String] {
        timeline.compactMap { item in
            if case let .timeHeading(label, _) = item { return plain(label) }
            return nil
        }
    }

    private func callTimes(_ timeline: [TimelineItem]) -> [String?] {
        timeline.compactMap { item in
            if case let .event(_, time) = item { return .some(time.map(plain)) }
            return nil
        }
    }

    func testReactionFoldsOntoItsLoadedTargetAndARemovalClearsIt() {
        let target = message("outbound", at: "2026-07-15T10:00:00Z", direction: MessageDirection.outbound)
        var reaction = message("reaction", at: "2026-07-15T11:00:00Z")
        reaction.reaction_to_message_id = target.id
        reaction.reaction_emoji = "👍"
        var removal = message("remove", at: "2026-07-15T12:00:00Z")
        removal.reaction_to_message_id = target.id
        removal.reaction_emoji = "👍"
        removal.reaction_removed = true

        XCTAssertEqual(foldTapbacks([reaction]).messages.map(\.id), [reaction.id])
        let folded = foldTapbacks([reaction, target])
        XCTAssertEqual(folded.messages.map(\.id), [target.id])
        XCTAssertEqual(folded.reactions[target.id], "👍")
        XCTAssertTrue(foldTapbacks([removal, reaction, target]).reactions.isEmpty)
    }

    func testTextsAndCallsInterleaveNewestFirstUnderTheTimeTheTalkBegan() {
        let timeline = build(
            messages: [
                message("m2", at: "2026-07-15T10:40:00Z"),
                message("m1", at: "2026-07-15T10:00:00Z"),
            ],
            events: [call("e1", at: "2026-07-15T10:20:00Z")]
        )
        XCTAssertEqual(timeline.map(\.key), ["m:m2", "e:e1", "m:m1", "t:m:m1"])
        XCTAssertEqual(callTimes(timeline), [nil])
    }

    /// #718: an anchored window leaves out calls newer than its newest text.
    func testAnAnchoredWindowLeavesOutCallsNewerThanItsNewestText() {
        let keys = build(
            messages: [message("m1", at: "2026-07-15T10:00:00Z")],
            events: [
                call("newer", at: "2026-07-20T10:00:00Z"),
                call("inside", at: "2026-07-15T09:30:00Z"),
            ],
            awayFromNewest: true
        ).map(\.key)
        XCTAssertFalse(keys.contains("e:newer"))
        XCTAssertTrue(keys.contains("e:inside"))
    }

    func testPendingSendsRenderNewestBottomOfAReversedList() {
        let timeline = build(
            messages: [message("m1", at: "2026-07-15T10:00:00Z")],
            pending: [
                PendingSend(
                    localId: "p1",
                    body: "hi",
                    mediaCount: 0,
                    createdAt: "2026-07-15T12:00:00Z",
                    idempotencyKey: "k1"
                ),
            ]
        )
        XCTAssertEqual(timeline.first?.key, "p:p1")
    }

    func testAHeadingSaysTheDayAndTheTime() {
        let timeline = build(
            messages: [
                message("m2", at: "2026-07-15T09:00:00Z"),
                message("m1", at: "2026-07-14T09:00:00Z"),
            ]
        )
        XCTAssertEqual(timeline.map(\.key), ["m:m2", "t:m:m2", "m:m1", "t:m:m1"])
        XCTAssertEqual(headings(timeline), ["Today 9:00 AM", "Yesterday 9:00 AM"])
    }

    func testANewHeadingStartsAfterAnHourOfSilenceAndNotBefore() {
        func count(_ times: [String]) -> Int {
            headings(build(messages: times.reversed().map { message("m" + $0, at: "2026-07-15T\($0)Z") })).count
        }
        XCTAssertEqual(count(["10:00:00", "10:59:59"]), 1)
        XCTAssertEqual(count(["10:00:00", "11:00:00"]), 2)
    }

    func testACallAfterASilenceSaysTheTimeItself() {
        let timeline = build(
            messages: [message("m1", at: "2026-07-15T08:00:00Z")],
            events: [call("e1", at: "2026-07-15T12:00:00Z")]
        )
        XCTAssertEqual(timeline.map(\.key), ["e:e1", "m:m1", "t:m:m1"])
        XCTAssertEqual(callTimes(timeline), ["Today 12:00 PM"])
    }

    func testTheNameIsDueAgainWhenSomebodyElseWritesOrTheAutomationDoes() {
        func ours(_ id: String, _ at: String, by: String, automation: String? = nil) -> Message {
            var text = message(id, at: "2026-07-15T\(at)Z", direction: MessageDirection.outbound, by: by)
            text.automated = automation != nil
            text.automation = automation
            return text
        }
        let timeline = build(
            messages: [
                ours("m5", "10:20:00", by: "u2"),
                ours("m4", "10:03:00", by: "u2", automation: "away_reply"),
                ours("m3", "10:02:00", by: "u2"),
                ours("m2", "10:01:00", by: "u1"),
                ours("m1", "10:00:00", by: "u1"),
            ]
        )
        var opens: [String: Bool] = [:]
        for case let .message(message, opensRun, _) in timeline { opens[message.id] = opensRun }
        XCTAssertEqual(opens, ["m1": true, "m2": false, "m3": true, "m4": true, "m5": true])
    }

    func testAnAutomationThatAsksOneThingAfterAnotherIsNamedOnce() {
        func asked(_ id: String, _ at: String) -> Message {
            var text = message(id, at: "2026-07-15T\(at)Z", direction: MessageDirection.outbound, by: "u1")
            text.automated = true
            text.automation = "front_desk"
            return text
        }
        let timeline = build(
            messages: [
                asked("m6", "14:00:00"),
                asked("m5", "10:21:00"),
                message("m4", at: "2026-07-15T10:20:00Z", direction: MessageDirection.outbound, by: "u1"),
                asked("m3", "10:06:00"),
                message("m2", at: "2026-07-15T10:05:00Z"),
                asked("m1", "10:00:00"),
            ]
        )
        var opens: [String: Bool] = [:]
        for case let .message(message, opensRun, _) in timeline { opens[message.id] = opensRun }
        XCTAssertEqual(opens, ["m1": true, "m2": true, "m3": false, "m4": true, "m5": true, "m6": true])
        var follows: [String] = []
        for case let .message(message, _, followsAutomation) in timeline where followsAutomation { follows.append(message.id) }
        XCTAssertEqual(follows, ["m4"])
    }

    func testOnlyTheCallsSitAmongTheTextsAndAVoicemailsCallOnce() {
        let quiet = ["assigned", "status_changed", "quote_sent", "payment_paid", "note_attachment_added"]
            .map { event("e-" + $0, at: "2026-07-15T10:00:00Z", type: $0) }
        XCTAssertEqual(eventsAmongTexts(quiet).map(\.id), [])
        let missed = call(
            "e1", at: "2026-07-15T10:00:00Z",
            ["call_session_id": .string("s1"), "outcome": .string("voicemail")]
        )
        let voicemail = call(
            "e2", at: "2026-07-15T10:00:20Z",
            ["call_session_id": .string("s1"), "kind": .string("voicemail")]
        )
        XCTAssertEqual(eventsAmongTexts([missed, voicemail]).map(\.id), ["e2"])
        XCTAssertEqual(eventsAmongTexts([missed]).map(\.id), ["e1"], "until the voicemail is written")
        XCTAssertEqual(
            whatHappened([voicemail, missed, quiet[0], quiet[4]]).map(\.id),
            ["e-assigned"],
            "what is among the texts is not told again"
        )
    }

    func testCallsOlderThanTheLoadedTextsStayHidden() {
        func keys(loaded: Bool) -> [String] {
            build(
                messages: [message("m1", at: "2026-07-15T10:00:00Z")],
                events: [call("e0", at: "2026-07-10T10:00:00Z")],
                allMessagesLoaded: loaded
            ).map(\.key)
        }
        XCTAssertFalse(keys(loaded: false).contains("e:e0"))
        XCTAssertTrue(keys(loaded: true).contains("e:e0"))
    }

    func testEventLinesResolveActorsStatusesAndUnknownTypesSafely() {
        let names = ["u1": "Dana"]
        XCTAssertEqual(
            eventLine(
                event("e1", at: "2026-07-15T00:00:00Z"),
                memberNames: names,
                contactName: "Sam"
            ),
            "Dana moved this to Closed"
        )
        let unknown = ConversationEvent(
            id: "e2",
            conversation_id: "c1",
            actor_user_id: nil,
            type: "brand_new_event_type",
            payload: .object([:]),
            created_at: "2026-07-15T00:00:00Z"
        )
        XCTAssertEqual(
            eventLine(unknown, memberNames: names, contactName: "Sam"),
            "Brand new event type"
        )
    }

    /// #225: the quiet-hours line states a FACT, never an attestation.
    ///
    /// It used to read "confirmed sending during quiet hours". Once an admin can
    /// switch the confirmation step off (#225 ask 5) the same event is written
    /// for a send nobody was asked about, and the old wording would have put a
    /// confirmation nobody gave into the customer's own audit trail. Web has
    /// always said it this way; this is the parity assertion.
    func testTheQuietHoursLineDoesNotClaimSomebodyConfirmed() {
        let asked = ConversationEvent(
            id: "e-quiet",
            conversation_id: "c1",
            actor_user_id: "u1",
            type: "quiet_hours_confirmed",
            payload: .object(["destination_local_hour": .number(23), "confirmed": .bool(true)]),
            created_at: "2026-07-15T00:00:00Z"
        )
        let line = eventLine(asked, memberNames: ["u1": "Dana"], contactName: "Sam")
        XCTAssertEqual(line, "Dana sent during this customer's quiet hours")
        XCTAssertFalse(line.contains("confirmed"))

        // The switched-off case renders identically — the event type is shared,
        // so the sentence has to be true for both readings of it.
        let notAsked = ConversationEvent(
            id: "e-quiet-2",
            conversation_id: "c1",
            actor_user_id: "u1",
            type: "quiet_hours_confirmed",
            payload: .object(["destination_local_hour": .number(2), "confirmed": .bool(false)]),
            created_at: "2026-07-15T00:00:00Z"
        )
        XCTAssertEqual(
            eventLine(notAsked, memberNames: ["u1": "Dana"], contactName: "Sam"),
            line
        )
    }

    // MARK: - #273: one call event, six readings
    //
    // Every shape that was not a voicemail collapsed to "Call with X ended", so
    // an outbound call, a missed call and a transfer were indistinguishable on
    // the phone while web showed all three. Same table as the Kotlin twin.
    //
    // Durations read "4m 32s", not "4:32" as #273's examples say: all three
    // formatCallDuration implementations agree on the m/s form, so the issue's
    // quoted web strings were illustrative rather than literal.

    private func callLine(_ payload: [String: JSONValue]) -> String {
        let event = ConversationEvent(
            id: "call-1",
            conversation_id: "c1",
            actor_user_id: nil,
            type: "call_completed",
            payload: .object(payload),
            created_at: "2026-07-15T00:00:00Z"
        )
        return eventLine(
            event,
            memberNames: ["u1": "Sam", "u2": "Alex"],
            contactName: "Dana"
        )
    }

    func testAnOutboundCallSpeaksFromTheCrewSideWithItsLength() {
        XCTAssertEqual(
            callLine([
                "direction": .string("outbound"),
                "outcome": .string("answered"),
                "forward_seconds": .number(272),
            ]),
            "You called, 4m 32s"
        )
        XCTAssertEqual(
            callLine(["direction": .string("outbound"), "outcome": .string("answered")]),
            "You called"
        )
        XCTAssertEqual(
            callLine(["direction": .string("outbound"), "outcome": .string("missed")]),
            "Called, no answer"
        )
    }

    func testATransferNamesWhoHandedTheCallToWhom() {
        XCTAssertEqual(
            callLine([
                "kind": .string("transferred"),
                "from_user_id": .string("u1"),
                "to_user_id": .string("u2"),
            ]),
            "Sam transferred the call to Alex"
        )
        // An unresolvable sender still names the recipient rather than going
        // generic — the useful half of the sentence survives.
        XCTAssertEqual(
            callLine(["kind": .string("transferred"), "to_user_id": .string("u2")]),
            "Call transferred to Alex"
        )
        XCTAssertEqual(callLine(["kind": .string("transferred")]), "Call transferred")
    }

    func testAnInboundCallReportsItsOutcome() {
        XCTAssertEqual(
            callLine([
                "direction": .string("inbound"),
                "outcome": .string("answered"),
                "forward_seconds": .number(272),
            ]),
            "Call answered, 4m 32s"
        )
        XCTAssertEqual(
            callLine(["direction": .string("inbound"), "outcome": .string("answered")]),
            "Call answered"
        )
        XCTAssertEqual(
            callLine(["direction": .string("inbound"), "outcome": .string("missed")]),
            "Missed call"
        )
        XCTAssertEqual(
            callLine(["direction": .string("inbound"), "outcome": .string("voicemail")]),
            "Call went to voicemail"
        )
    }

    func testAVoicemailCarriesTheMessageLengthNotTheCallOutcome() {
        // Branch order is the point: a voicemail also has outcome=voicemail, so
        // testing outcome first would swallow the message duration. And the
        // seconds arrive as a JSON NUMBER (#270).
        XCTAssertEqual(
            callLine([
                "kind": .string("voicemail"),
                "outcome": .string("voicemail"),
                "voicemail_seconds": .number(45),
            ]),
            "Left a voicemail, 45s"
        )
        XCTAssertEqual(
            callLine(["kind": .string("voicemail"), "outcome": .string("voicemail")]),
            "Left a voicemail"
        )
    }

    func testATransferredCallIsReadAsATransferNotAsItsDirection() {
        // The other ordering trap: a transferred call still carries a direction.
        XCTAssertEqual(
            callLine([
                "kind": .string("transferred"),
                "direction": .string("inbound"),
                "from_user_id": .string("u1"),
                "to_user_id": .string("u2"),
            ]),
            "Sam transferred the call to Alex"
        )
    }

    func testABarePayloadNeverReadsAsTheOldCatchAll() {
        // "Call with Dana ended" was the bug. "Call answered" is the honest
        // default for an inbound call the server told us completed.
        let line = callLine([:])
        XCTAssertEqual(line, "Call answered")
        XCTAssertFalse(line.contains("ended"))
    }

    // MARK: - #465: which timeline lines go somewhere when tapped
    //
    // Vectors ported 1:1 from TimelineTest.kt so the phone and the laptop
    // cannot disagree about which lines are live.

    private func targetEvent(
        _ type: String,
        _ key: String? = nil,
        _ value: String? = nil
    ) -> ConversationEvent {
        var payload: [String: JSONValue] = [:]
        if let key, let value { payload[key] = .string(value) }
        return ConversationEvent(
            id: "e-target",
            conversation_id: "c1",
            actor_user_id: "u1",
            type: type,
            payload: .object(payload),
            created_at: "2026-07-15T00:00:00Z"
        )
    }

    func testTaskLinesOpenTheirTask() {
        for type in [
            "task_created",
            "task_assigned",
            "task_due_set",
            "task_attachment_added",
            "task_attachment_removed",
        ] {
            XCTAssertEqual(
                eventTarget(of: targetEvent(type, "task_id", "t1")),
                .openTask("t1"),
                "\(type) should open its task"
            )
        }
    }

    func testADeletedTaskOffersNothingToOpen() {
        // The task it names no longer exists, so a tap would dead-end.
        XCTAssertNil(eventTarget(of: targetEvent("task_deleted", "task_id", "t1")))
    }

    func testDoneAndUndoneLinesGoToTheMessageTheyQuote() {
        XCTAssertEqual(
            eventTarget(of: targetEvent("message_done", "message_id", "m1")),
            .jumpToMessage("m1")
        )
        XCTAssertEqual(
            eventTarget(of: targetEvent("message_undone", "message_id", "m1")),
            .jumpToMessage("m1")
        )
    }

    func testALineWhosePayloadNamesNoTargetStaysInert() {
        // A truncated or older payload must not produce a tap that goes nowhere.
        XCTAssertNil(eventTarget(of: targetEvent("task_created")))
        XCTAssertNil(eventTarget(of: targetEvent("message_done")))
    }

    func testLinesThatNameNoDestinationAreNeverActionable() {
        // Restraint is the point: an assignment or a tag change has nowhere to
        // go, and a false affordance is worse than a quiet line.
        for type in [
            "assigned",
            "tag_added",
            "tag_removed",
            "status_changed",
            "call_completed",
            "missed_call",
            "opted_out",
            "media_refused",
        ] {
            XCTAssertNil(
                eventTarget(of: targetEvent(type, "task_id", "t1")),
                "\(type) should not be tappable"
            )
        }
    }

    private func about(_ id: String, _ type: String, _ at: String, _ payload: [String: JSONValue]) -> ConversationEvent {
        ConversationEvent(
            id: id,
            conversation_id: "c1",
            actor_user_id: nil,
            type: type,
            payload: .object(payload),
            created_at: "2026-07-01T\(at)Z"
        )
    }

    func testWhatHappenedKeepsTheLatestOfEachPaymentAndQuoteOnceSomethingCameOfIt() {
        let first: [String: JSONValue] = ["payment_request_id": .string("p1")]
        let opened = about("e0", "status_changed", "08:00:00", ["to": .string("open")])
        let sent = about("e1", "quote_sent", "09:00:00", ["quote_id": .string("q1")])
        let accepted = about("e2", "quote_accepted", "09:30:00", ["quote_id": .string("q1")])
        let asked = about("e3", "payment_requested", "10:00:00", first)
        let other = about("e4", "payment_requested", "10:30:00", ["payment_request_id": .string("p2")])
        let paid = about("e5", "payment_paid", "11:00:00", first)
        XCTAssertEqual(
            foldEvents([paid, other, asked, accepted, sent, opened]).map(\.id), ["e5", "e2", "e0"]
        )
        let back = about(
            "e6", "payment_requested", "12:00:00",
            ["payment_request_id": .string("p1"), "reopened": .bool(true)]
        )
        XCTAssertEqual(foldEvents([back, paid, asked]).map(\.id), [])
        let old = about("e7", "payment_paid", "12:00:00", [:])
        XCTAssertEqual(foldEvents([old, old]).map(\.id), ["e7", "e7"], "a line that names nothing stays")
    }

    func testWhatHappenedKeepsTheLatestOfEachTaskAndWhoHasTheConversationNow() {
        let task: JSONValue = .string("t1")
        let made = about("e1", "task_created", "09:00:00", ["task_id": task])
        let given = about("e2", "task_assigned", "09:30:00", ["task_id": task, "to_user_id": .string("u2")])
        let nobodys = about("e3", "task_assigned", "09:40:00", ["task_id": task, "to_user_id": .null])
        let first = about("e4", "assigned", "10:00:00", ["to": .string("u1")])
        let second = about("e5", "assigned", "11:00:00", ["to": .string("u2")])
        let nobody = about("e6", "assigned", "12:00:00", ["to": .null])
        XCTAssertEqual(foldEvents([second, first, given, made]).map(\.id), ["e5", "e2"])
        XCTAssertEqual(foldEvents([nobody, second, first, nobodys, given, made]).map(\.id), ["e1"])
        let done = about("e7", "message_done", "09:00:00", ["message_id": .string("m1")])
        let undone = about("e8", "message_undone", "09:01:00", ["message_id": .string("m1")])
        XCTAssertEqual(foldEvents([undone, done]).map(\.id), [], "done and taken back")
    }
}
