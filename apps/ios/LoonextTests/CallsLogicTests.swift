import XCTest
@testable import Loonext

/// Pure call-display helpers — the Android `CallsLogicTest.kt` vectors, so
/// the two clients read identically.
final class CallsLogicTests: XCTestCase {
    private func call(
        outcome: String? = nil,
        direction: String = "inbound",
        forwardSeconds: Int = 0,
        contactName: String? = nil,
        callerName: String? = nil,
        callerE164: String? = nil,
        screening: String? = nil,
        answeredByName: String? = nil,
        conversationId: String? = nil,
        contactId: String? = nil,
        returned: Bool? = nil,
        heard: Bool? = nil,
        startedAt: String = "2026-07-15T12:00:00Z",
        id: String = "c1"
    ) -> Call {
        Call(
            id: id,
            call_session_id: "sess-1",
            caller_e164: callerE164,
            contact_id: contactId,
            contact_name: contactName,
            caller_name: callerName,
            phone_number_id: nil,
            conversation_id: conversationId,
            outcome: outcome,
            direction: direction,
            forward_seconds: forwardSeconds,
            screening_result: screening,
            stir_attestation: nil,
            voicemail_seconds: nil,
            answered_by_user_id: nil,
            answered_by_name: answeredByName,
            started_at: startedAt,
            returned: returned,
            voicemail_heard: heard
        )
    }

    func testCallerResolutionOrderIsContactThenCnamThenNumber() {
        XCTAssertEqual(
            "Dana Fix-It",
            knownCaller(call(
                contactName: "Dana Fix-It",
                callerName: "DANA F",
                callerE164: "+14155550134"
            ))
        )
        XCTAssertEqual(
            "DANA F",
            knownCaller(call(callerName: "DANA F", callerE164: "+14155550134"))
        )
        XCTAssertEqual(
            "(415) 555-0134",
            knownCaller(call(callerE164: "+14155550134"))
        )
        XCTAssertNil(knownCaller(call()))
        XCTAssertEqual("Unknown caller", callerDisplayName(call(), locale: "en"))
        XCTAssertEqual("Appelant inconnu", callerDisplayName(call(), locale: "fr-CA"))
    }

    func testVoIPPushHidesTheWorkspaceNumberBeforeTheInvite() {
        let identity = pushedCallerIdentity(
            number: "(416) 555-0134",
            name: "Workspace name",
            workspaceNumbers: ["+14165550134"],
            locale: "fr-CA"
        )
        XCTAssertEqual(AppStrings.translate("fr-CA", "shell.pushCallTitle"), identity.name)
        XCTAssertEqual("", identity.number)
    }

    func testVoIPPushOnColdStartUsesAGenericCaller() {
        let identity = pushedCallerIdentity(
            number: "+14165550134",
            name: "Workspace name",
            workspaceNumbers: nil,
            locale: "en"
        )
        XCTAssertEqual("Incoming call", identity.name)
        XCTAssertEqual("", identity.number)
    }

    func testVoIPPushKeepsAnExternalCaller() {
        let identity = pushedCallerIdentity(
            number: "+14165550135",
            name: "Dana",
            workspaceNumbers: ["+14165550134"],
            locale: "en"
        )
        XCTAssertEqual("Dana", identity.name)
        XCTAssertEqual("+14165550135", identity.number)
    }

    func testOutcomeLabelsMatchTheWebsPlainLanguage() {
        XCTAssertEqual("Missed", callOutcomeLabel(call(outcome: "missed")))
        XCTAssertEqual(
            "Called, no answer",
            callOutcomeLabel(call(outcome: "missed", direction: "outbound"))
        )
        XCTAssertEqual("Voicemail", callOutcomeLabel(call(outcome: "voicemail")))
        XCTAssertEqual("Answered", callOutcomeLabel(call(outcome: "answered")))
        XCTAssertEqual(
            "Answered, 4 min",
            callOutcomeLabel(call(outcome: "answered", forwardSeconds: 272))
        )
        XCTAssertEqual(
            "You called, 58 sec",
            callOutcomeLabel(call(
                outcome: "answered",
                direction: "outbound",
                forwardSeconds: 58
            ))
        )
        XCTAssertEqual(
            "You called",
            callOutcomeLabel(call(outcome: "answered", direction: "outbound"))
        )
        XCTAssertEqual("In progress", callOutcomeLabel(call(outcome: nil)))
        XCTAssertEqual(
            "Calling…",
            callOutcomeLabel(call(outcome: nil, direction: "outbound"))
        )
        // Unknown future outcome values degrade to the in-flight copy, never crash.
        XCTAssertEqual("In progress", callOutcomeLabel(call(outcome: "some_new_state")))
    }

    func testCanadianFrenchLocalizesOutcomeReasonActorAndDuration() {
        let locale = "fr-CA"
        var missed = call(outcome: "missed")
        missed.ended_reason = "caller_hung_up"
        var voicemail = call(outcome: "voicemail")
        voicemail.ended_reason = "no_answer_in_time"
        let answered = call(outcome: "answered", forwardSeconds: 66, answeredByName: "Sam")

        XCTAssertEqual("Manqué. L'appelant a raccroché", callOutcomeLabel(missed, locale: locale))
        XCTAssertEqual("Message vocal", callOutcomeLabel(voicemail, locale: locale))
        voicemail.routing = "after_hours"
        XCTAssertEqual("Message vocal. Hors des heures, personne de garde", callOutcomeLabel(voicemail, locale: locale))
        XCTAssertEqual("Répondu par Sam, 1 min", callOutcomeLabel(answered, locale: locale))
        XCTAssertEqual("Appel en cours…", callOutcomeLabel(call(direction: "outbound"), locale: locale))
        XCTAssertEqual("Answered by Sam, 1 min", callOutcomeLabel(answered, locale: "en"))
    }

    func testAnsweredCallNamesTheActingPlacerOrAnswerer() {
        // #191: name the placer of an outbound call and the answerer of an
        // inbound one, mirroring the web's callOutcomeLabel exactly.
        XCTAssertEqual(
            "Sam called, 3 min",
            callOutcomeLabel(call(
                outcome: "answered",
                direction: "outbound",
                forwardSeconds: 192,
                answeredByName: "Sam"
            ))
        )
        XCTAssertEqual(
            "Answered by Sam, 4 min",
            callOutcomeLabel(call(
                outcome: "answered",
                direction: "inbound",
                forwardSeconds: 272,
                answeredByName: "Sam"
            ))
        )
        // Legacy/pre-#191 rows carry no actor → the viewer-neutral fallbacks.
        XCTAssertEqual(
            "You called",
            callOutcomeLabel(call(outcome: "answered", direction: "outbound"))
        )
        XCTAssertEqual(
            "Answered",
            callOutcomeLabel(call(outcome: "answered", direction: "inbound"))
        )
    }

    func testOnlyAnInboundMissIsActionableUrgency() {
        XCTAssertTrue(isActionableMiss(call(outcome: "missed")))
        XCTAssertFalse(isActionableMiss(call(outcome: "missed", direction: "outbound")))
        XCTAssertFalse(isActionableMiss(call(outcome: "answered")))
        XCTAssertFalse(isActionableMiss(call(outcome: "missed", returned: true)))
        var optedOut = call(outcome: "missed")
        optedOut.opted_out = true
        XCTAssertFalse(isActionableMiss(optedOut))
        var blocked = call(outcome: "missed")
        blocked.routing = "blocked"
        XCTAssertFalse(isActionableMiss(blocked))
    }

    func testNobodyRingsAStrangersLikelySpamBack() {
        XCTAssertFalse(isActionableMiss(call(outcome: "missed", screening: "spam_likely")))
        XCTAssertTrue(isActionableMiss(call(outcome: "missed", contactName: "Maria", screening: "spam_likely")))
        XCTAssertEqual(callsToReturn([call(outcome: "voicemail", screening: "spam_likely")]), ["c1"])
    }

    func testACallerWithSeveralCallsHasOneToReturnTheNewest() {
        let calls = [
            call(outcome: "missed", contactId: "maria", id: "3"),
            call(outcome: "voicemail", contactId: "maria", id: "2"),
            call(outcome: "missed", callerE164: "+14155550123", id: "leo"),
            call(outcome: "missed", id: "hidden"),
            call(outcome: "missed", id: "hidden-too"),
            call(outcome: "answered", contactId: "sam", id: "sam"),
            call(outcome: "missed", contactId: "ana", returned: true, id: "ana"),
        ]
        XCTAssertEqual(callsToReturn(calls), ["3", "leo", "hidden", "hidden-too"])
    }

    private func folded(_ calls: [Call]) throws -> [String] {
        var toronto = Calendar(identifier: .gregorian)
        toronto.timeZone = try XCTUnwrap(TimeZone(identifier: "America/Toronto"))
        return foldCalls(calls, calendar: toronto).map { "\($0.id) \($0.times)" }
    }

    private func miss(
        _ id: String, outcome: String = "missed", direction: String = "inbound", contactId: String? = "maria",
        startedAt: String = "2026-08-08T18:00:00Z"
    ) -> Call {
        call(outcome: outcome, direction: direction, contactId: contactId, startedAt: startedAt, id: id)
    }

    func testSomebodyWhoRangThreeTimesIsOneRow() throws {
        XCTAssertEqual(try folded([miss("a"), miss("b"), miss("c")]), ["a 3"])
        XCTAssertEqual(
            try folded([miss("a", direction: "outbound"), miss("b", direction: "outbound")]), ["a 2"]
        )
        let number = "+14155550123"
        XCTAssertEqual(
            try folded(["a", "b"].map { call(outcome: "missed", callerE164: number, id: $0) }), ["a 2"]
        )
        XCTAssertEqual(try folded([]), [])
    }

    func testOnlyTheSameCallersMissesInARowFold() throws {
        let between = [
            ("somebody else rang in between", miss("b", contactId: "jake")),
            ("a caller with no number", miss("b", contactId: nil)),
            ("a voicemail, which holds words", miss("b", outcome: "voicemail")),
            ("a talk", miss("b", outcome: "answered")),
            ("a call the other way", miss("b", direction: "outbound")),
            ("another day", miss("b", startedAt: "2026-08-07T18:00:00Z")),
        ]
        for (why, other) in between {
            XCTAssertEqual(try folded([miss("a"), other, miss("c")]), ["a 1", "b 1", "c 1"], why)
        }
        XCTAssertEqual(try folded([miss("a", contactId: nil), miss("b", contactId: nil)]), ["a 1", "b 1"])
    }

    /// The day is the one on the reader's own clock, not UTC's.
    func testADayIsTheReadersOwn() throws {
        XCTAssertEqual(
            try folded([miss("a", startedAt: "2026-08-09T01:00:00Z"), miss("b", startedAt: "2026-08-08T23:00:00Z")]),
            ["a 2"]
        )
        XCTAssertEqual(
            try folded([miss("a", startedAt: "2026-08-08T05:00:00Z"), miss("b", startedAt: "2026-08-08T03:00:00Z")]),
            ["a 1", "b 1"]
        )
    }

    func testAFoldedRowSaysHowMany() {
        var missed = call(outcome: "missed")
        missed.ended_reason = "caller_hung_up"
        let called = call(outcome: "missed", direction: "outbound")
        XCTAssertEqual(callOutcomeLabel(missed, times: 3), "Missed 3 times")
        XCTAssertEqual(callOutcomeLabel(called, times: 2), "Called 2 times, no answer")
        XCTAssertEqual(callOutcomeLabel(missed, locale: "fr-CA", times: 3), "Manqué 3 fois")
        XCTAssertEqual(callOutcomeLabel(called, locale: "fr-CA", times: 2), "Appelé 2 fois, sans réponse")
    }

    func testANewVoicemailIsOneNobodyHeardOrGotBackTo() {
        XCTAssertTrue(isNewVoicemail(call(outcome: "voicemail", heard: false)))
        XCTAssertTrue(isNewVoicemail(call(outcome: "voicemail", returned: false, heard: false)))
        XCTAssertFalse(isNewVoicemail(call(outcome: "voicemail", heard: true)))
        XCTAssertFalse(isNewVoicemail(call(outcome: "voicemail", returned: true, heard: false)))
        XCTAssertFalse(isNewVoicemail(call(outcome: "missed", heard: false)))
        XCTAssertFalse(isNewVoicemail(call(outcome: "voicemail", direction: "outbound", heard: false)))
        // An older server says nothing about it, and nothing is marked.
        XCTAssertFalse(isNewVoicemail(call(outcome: "voicemail")))
    }

    private func company(_ extra: [String: Any] = [:]) throws -> CompanyView {
        let plain: [String: Any] = [
            "id": "co-1", "name": "Brightside Plumbing", "country": "CA", "us_texting_enabled": false,
            "requested_area_code": "416", "timezone": "America/Toronto", "subscription_status": "active",
            "business_hours": [String: Any](),
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z",
        ]
        let data = try JSONSerialization.data(withJSONObject: plain.merging(extra) { _, new in new })
        return try JSONDecoder().decode(CompanyView.self, from: data)
    }

    /// The cases of the web's `text-back-offer.test.tsx`.
    func testTextingBackIsOfferedToSomebodyWhoCanTurnItOnAndMissedACall() throws {
        let missed = [call(outcome: CallOutcome.missed, contactName: "Owen Price")]
        XCTAssertTrue(offersTextBack(try company(), role: MemberRole.owner, calls: missed))
        XCTAssertTrue(offersTextBack(try company(), role: MemberRole.admin, calls: missed))
        XCTAssertFalse(offersTextBack(try company(), role: MemberRole.member, calls: missed))
        XCTAssertFalse(offersTextBack(try company(), role: nil, calls: missed))
    }

    func testTextingBackIsNotOfferedWhenNobodyWasMissed() throws {
        let others = [
            [],
            [call(outcome: CallOutcome.answered)],
            [call(outcome: CallOutcome.missed, direction: "outbound")],
            [call(outcome: CallOutcome.missed, callerName: "SPAM LIKELY")],
        ]
        for calls in others {
            XCTAssertFalse(offersTextBack(try company(), role: MemberRole.owner, calls: calls))
        }
    }

    func testTextingBackIsNotOfferedOnceUsedOrWhereNoTextCanGoOut() throws {
        func offers(_ extra: [String: Any]) throws -> Bool {
            offersTextBack(
                try company(extra), role: MemberRole.owner, calls: [call(outcome: CallOutcome.missed)]
            )
        }
        XCTAssertFalse(try offers(["mctb_enabled": true]))
        XCTAssertFalse(try offers(["mctb_message": "Hi"]), "it was used and turned off")
        XCTAssertFalse(try offers(["country": "US"]), "US texting isn't approved yet")
        XCTAssertTrue(try offers(["country": "US", "registration": ["campaign": campaign("approved")]]))
        XCTAssertFalse(try offers(["country": "US", "registration": ["campaign": campaign("pending")]]))
        XCTAssertFalse(try offers(["numbers": [number("hosted")]]), "a landline rings elsewhere")
        XCTAssertTrue(try offers(["numbers": [number("hosted"), number("loonext")]]))
    }

    private func campaign(_ status: String) -> [String: Any] {
        ["kind": "campaign", "status": status, "sole_proprietor": false, "submission_count": 1]
    }

    private func number(_ source: String) -> [String: Any] {
        [
            "id": "n-\(source)", "status": NumberStatus.active, "country": "CA",
            "number_e164": "+14165550134", "created_at": "2026-01-01T00:00:00Z", "source": source,
        ]
    }

    func testAVoicemailsWordsAreShownOnlyWhenThereAreSome() {
        var voicemail = call(outcome: "voicemail")
        XCTAssertNil(voicemailWords(voicemail))
        voicemail.voicemail_transcript = "  "
        XCTAssertNil(voicemailWords(voicemail))
        voicemail.voicemail_transcript = "The sink leaks again."
        XCTAssertEqual(voicemailWords(voicemail), "The sink leaks again.")
    }

    private struct ScreeningVector: Decodable {
        let result: String?
        let callerName: String?
        let spam: Bool
    }

    /// #721: the cases `packages/shared/src/call-screening.ts` generates. Every
    /// production call carries `"action":"flag_calls"`, and the old word match
    /// labelled all of them spam.
    func testScreeningAgreesWithTheSharedVectors() throws {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        var cases: [ScreeningVector] = []
        while dir.path != "/" {
            let candidate = dir.appendingPathComponent("packages/shared/vectors/call-screening.json")
            if FileManager.default.fileExists(atPath: candidate.path) {
                cases = try JSONDecoder().decode([ScreeningVector].self, from: Data(contentsOf: candidate))
                break
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTAssertFalse(cases.isEmpty, "call-screening.json not found; run node scripts/generate-parity-vectors.mjs")
        for vector in cases {
            XCTAssertEqual(
                callLooksSpam(vector.result, callerName: vector.callerName),
                vector.spam,
                "result \(vector.result ?? "nil"), caller \(vector.callerName ?? "nil")"
            )
        }
        XCTAssertEqual("Spam likely", screeningLabel("spam_likely", callerName: nil))
        XCTAssertEqual("Probablement du pourriel", screeningLabel("spam_likely", callerName: nil, locale: "fr-CA"))
        XCTAssertNil(screeningLabel(#"{"action":"flag_calls","reputation":0}"#, callerName: nil))
    }

    private struct RoutingVector: Decodable {
        let routing: String
        let reason: String?
    }

    /// #721: every route's reason, in the web's words.
    func testRoutingReasonsAgreeWithTheSharedVectors() throws {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        var cases: [RoutingVector] = []
        while dir.path != "/" {
            let candidate = dir.appendingPathComponent("packages/shared/vectors/call-routing.json")
            if FileManager.default.fileExists(atPath: candidate.path) {
                cases = try JSONDecoder().decode([RoutingVector].self, from: Data(contentsOf: candidate))
                break
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTAssertFalse(cases.isEmpty, "call-routing.json not found; run node scripts/generate-parity-vectors.mjs")
        for vector in cases {
            XCTAssertEqual(callRoutingReason(vector.routing), vector.reason, vector.routing)
        }
        var voicemail = call(outcome: "voicemail")
        voicemail.routing = "after_hours"
        XCTAssertEqual(callOutcomeLabel(voicemail), "Voicemail. After hours, nobody on call")
        var rang = call(outcome: "missed")
        rang.routing = "rang"
        XCTAssertEqual(callOutcomeLabel(rang), "Missed")
    }

    private struct EndReasonVector: Decodable {
        let reason: String
        let words: String?
    }

    /// #725: every end reason, in the web's words.
    func testEndReasonsAgreeWithTheSharedVectors() throws {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        var cases: [EndReasonVector] = []
        while dir.path != "/" {
            let candidate = dir.appendingPathComponent("packages/shared/vectors/call-end-reasons.json")
            if FileManager.default.fileExists(atPath: candidate.path) {
                cases = try JSONDecoder().decode([EndReasonVector].self, from: Data(contentsOf: candidate))
                break
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTAssertFalse(cases.isEmpty, "call-end-reasons.json not found; run node scripts/generate-parity-vectors.mjs")
        for vector in cases {
            XCTAssertEqual(callEndReason(vector.reason), vector.words, vector.reason)
        }
        XCTAssertNil(callEndReason(nil))
        XCTAssertNil(callEndReason("a_reason_from_the_future"))
        var missed = call(outcome: "missed")
        missed.ended_reason = "caller_hung_up"
        XCTAssertEqual(callOutcomeLabel(missed), "Missed. The caller hung up")
        var voicemail = call(outcome: "voicemail")
        voicemail.routing = "after_hours"
        voicemail.ended_reason = "caller_hung_up"
        XCTAssertEqual(callOutcomeLabel(voicemail), "Voicemail. After hours, nobody on call")
    }

    func testDurationsFormatLikeTheWeb() {
        XCTAssertEqual("58 sec", formatCallDuration(58))
        XCTAssertEqual("4 min", formatCallDuration(272))
        XCTAssertEqual("2 min", formatCallDuration(120))
        XCTAssertEqual("0 sec", formatCallDuration(-5))
    }

    func testACallOverAnHourReadsWithHours() {
        // #570: it read "183m 12s". Nothing caps talk time — the timeouts in the
        // call code bound RINGING and a transfer, not a connected call.
        XCTAssertEqual("3 hr 3 min", formatCallDuration(3 * 3600 + 3 * 60 + 12))
        XCTAssertEqual("1 hr", formatCallDuration(3600))
        // The hour boundary, both sides.
        XCTAssertEqual("59 min", formatCallDuration(3599))
        XCTAssertEqual("1 hr", formatCallDuration(3601))
        // Seconds are kept under a minute only.
        XCTAssertEqual("1 hr", formatCallDuration(3600 + 59))
        XCTAssertEqual("59 sec", formatCallDuration(59))
    }

    func testTheLiveClockAndTheLoggedDurationAgree() {
        // #570: they did not. formatTimer has always rolled over to 1:02:33 while
        // formatCallDuration said "62m 33s", so one call was described two ways
        // depending on whether it was still happening.
        let oneHourTwoMinutes = 3600 + 2 * 60 + 33
        XCTAssertEqual("1:02:33", formatTimer(elapsedMs: oneHourTwoMinutes * 1000))
        XCTAssertEqual("1 hr 2 min", formatCallDuration(oneHourTwoMinutes))
    }

    func testTheLiveTimerFormatsMinutesAndHours() {
        XCTAssertEqual("0:00", formatTimer(elapsedMs: 0))
        XCTAssertEqual("0:42", formatTimer(elapsedMs: 42_000))
        XCTAssertEqual("12:04", formatTimer(elapsedMs: (12 * 60 + 4) * 1000))
        XCTAssertEqual("1:02:33", formatTimer(elapsedMs: (3600 + 2 * 60 + 33) * 1000))
    }

    func testDialableNumbersAreNanp() {
        XCTAssertEqual("+14155550134", dialableE164("4155550134"))
        XCTAssertEqual("+14155550134", dialableE164("(415) 555-0134"))
        XCTAssertEqual("+14155550134", dialableE164("14155550134"))
        XCTAssertEqual("+14155550134", dialableE164("+1 415 555 0134"))
        XCTAssertNil(dialableE164("415555"))
        XCTAssertNil(dialableE164(""))
        XCTAssertNil(dialableE164("24155550134"))
    }

    func testProgressiveDialFormatting() {
        XCTAssertEqual("", formatAsYouDial(""))
        XCTAssertEqual("(415", formatAsYouDial("415"))
        XCTAssertEqual("(415) 555", formatAsYouDial("415555"))
        XCTAssertEqual("(415) 555-0134", formatAsYouDial("4155550134"))
        XCTAssertEqual("(415) 555-0134", formatAsYouDial("14155550134"))
    }

    func testVoicemailLengthFormatsLikeTheTimer() {
        XCTAssertEqual("0:42", formatVoicemailLength(42))
        XCTAssertEqual("2:00", formatVoicemailLength(120))
    }

    /// #516 — mirrors CallsLogicTest.kt's `note control says Linking while the
    /// thread link resolves`, case for case, because the two are hand-ported.
    func testNoteControlSaysLinkingWhileTheThreadLinkResolves() {
        XCTAssertEqual("contactsTasks.linking", noteControlKey(linked: false, resolving: true))
        XCTAssertEqual("contactsTasks.note", noteControlKey(linked: true, resolving: false))
        // Resolution genuinely gave up: honest plain label, no endless pending.
        XCTAssertEqual("contactsTasks.note", noteControlKey(linked: false, resolving: false))
        // A linked note is never pending, whatever the resolver flag says.
        XCTAssertEqual("contactsTasks.note", noteControlKey(linked: true, resolving: true))
    }

    /// #734: only a missed call or a voicemail has a button in the list.
    func testOnlyAMissedCallOrAVoicemailDrawsCallBack() {
        let number = "+14155550101"
        XCTAssertTrue(callWantsCallBack(call(outcome: "missed", callerE164: number)))
        XCTAssertTrue(callWantsCallBack(call(outcome: "voicemail", callerE164: number)))
        XCTAssertFalse(callWantsCallBack(call(outcome: "answered", callerE164: number)))
        XCTAssertFalse(callWantsCallBack(call(outcome: "missed", callerE164: number, returned: true)))
        XCTAssertFalse(callWantsCallBack(call(outcome: "missed", direction: "outbound", callerE164: number)))
        // A caller we cannot reach gets none; a thread alone can still be rung.
        XCTAssertFalse(callWantsCallBack(call(outcome: "missed")))
        XCTAssertTrue(callWantsCallBack(call(outcome: "missed", conversationId: "conv-1")))
    }

    /// #734 — everything else that leaves the row is in the record menu, and the
    /// row's tap is its Details item.
    func testTheRecordMenuHoldsEverythingTheRowNoLongerDraws() {
        func ids(_ call: Call, canDelete: Bool = false) -> [String] {
            callActions(
                CallActionsInput(
                    hasConversation: call.conversation_id != nil,
                    hasContact: call.contact_id != nil,
                    callerE164: call.caller_e164,
                    hasVoicemail: false,
                    canDelete: canDelete,
                    canMakeTask: call.outcome == "answered" && call.conversation_id != nil,
                    canOpenDetails: true,
                    canWrite: true
                )
            ).visibleIds
        }
        let linked = call(
            outcome: "answered", callerE164: "+14155550101",
            conversationId: "conv-1", contactId: "con-1"
        )
        XCTAssertEqual(
            ["call-back", "text", "contact", "task", "details", "block", "delete-call"],
            ids(linked, canDelete: true)
        )
        // An unsaved number offers Add contact in place of Contact; a miss has no task.
        XCTAssertEqual(
            ["call-back", "text", "add-contact", "details", "block"],
            ids(call(outcome: "missed", callerE164: "+14155550101"))
        )
        // No number and no thread: Details is all that is left.
        XCTAssertEqual(["details"], ids(call(outcome: "missed")))
    }
}
