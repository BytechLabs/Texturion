import XCTest

@testable import Loonext

/// #476 — the first-run checklist, hand-ported from web.
///
/// Every case asserts a POSITIVE as well as a refusal, deliberately. A port
/// that never marks anything done passes a suite made only of refusals, and
/// that is the shape an inverted condition actually takes.
///
/// The mirror of this file is
/// `apps/android/app/src/test/kotlin/com/loonext/android/features/inbox/GettingStartedLogicTest.kt`.
/// Adding a case here means adding it there.
final class GettingStartedLogicTests: XCTestCase {

    private func number(_ status: String) -> PhoneNumberSummary {
        PhoneNumberSummary(
            id: "num-1",
            status: status,
            country: "CA",
            number_e164: "+14155560100",
            requested_area_code: nil,
            created_at: "2026-08-01T00:00:00Z",
            source: nil,
            voice_enabled: nil,
            suspended_at: nil,
            released_at: nil,
            failure_reason: nil,
            provision_attempts: nil,
            retrying: nil
        )
    }

    private func member(deactivated: String?) -> Member {
        Member(
            id: "m-\(deactivated ?? "active")",
            user_id: "u-\(deactivated ?? "active")",
            role: MemberRole.member,
            deactivated_at: deactivated,
            created_at: "2026-08-01T00:00:00Z",
            display_name: "Sam"
        )
    }

    /// `@Default` supplies a decoding fallback, NOT a memberwise default, so
    /// every field is spelled out here.
    private func firsts(
        replied: Bool = false,
        noted: Bool = false,
        markedDone: Bool = false,
        // #286: nothing in this file is about the joining flow, and the
        // checklist reads none of it — but the memberwise init demands every
        // field, so it is spelled out here for the same reason the other three
        // are.
        oriented: Bool = true
    ) -> MemberFirsts {
        MemberFirsts(
            replied: replied,
            noted: noted,
            marked_done: markedDone,
            oriented: oriented
        )
    }

    // MARK: - the paid gate

    func testTreatsPastDueAndUnpaidAsPaidLikeWebDoes() {
        // The narrow reading (only "active") would hide the card from a
        // workspace in exactly the state where somebody is most likely to be
        // confused about their account.
        XCTAssertTrue(hasPaidStatus("active"))
        XCTAssertTrue(hasPaidStatus("past_due"))
        XCTAssertTrue(hasPaidStatus("unpaid"))
    }

    func testDoesNotTreatAnUnstartedOrCancelledWorkspaceAsPaid() {
        XCTAssertFalse(hasPaidStatus("incomplete"))
        XCTAssertFalse(hasPaidStatus("incomplete_expired"))
        XCTAssertFalse(hasPaidStatus("canceled"))
        XCTAssertFalse(hasPaidStatus(nil))
    }

    // MARK: - who sees which card

    func testOwnerAndAdminGetTheSetupList() {
        XCTAssertEqual(startedAudience(MemberRole.owner), .setup)
        XCTAssertEqual(startedAudience(MemberRole.admin), .setup)
    }

    func testAMemberGetsTheDoingTheJobList() {
        XCTAssertEqual(startedAudience(MemberRole.member), .doingTheJob)
    }

    func testAReadOnlyObserverGetsNoCardAtAll() {
        // Web hands read_only the member list, whose three items are all
        // things that role provably cannot do: it holds workspace.access and
        // conversations.read and nothing else. A checklist of instructions
        // somebody cannot follow is worse than no checklist.
        XCTAssertFalse(MemberRole.has("read_only", Capability.conversationsSend))
        XCTAssertEqual(startedAudience("read_only"), .none)
        // Fail closed on anything the client does not recognise.
        XCTAssertEqual(startedAudience(nil), .none)
        XCTAssertEqual(startedAudience("something_new"), .none)
    }

    // MARK: - the owner list

    func testCreditsTheSetupAlreadyDoneSoTheBarNeverStartsAtZero() {
        let steps = ownerSteps(
            numbers: [],
            hasConversation: false,
            hasReplied: false,
            activeMemberCount: 1
        )
        XCTAssertEqual(steps.first?.key, "signup")
        XCTAssertEqual(steps.first?.done, true)
        XCTAssertNil(steps.first?.hint)
    }

    func testMarksTheNumberDoneOnlyWhenOneIsActuallyActive() {
        let provisioning = ownerSteps(
            numbers: [number("provisioning")],
            hasConversation: false,
            hasReplied: false,
            activeMemberCount: 1
        )
        let pending = provisioning.first { $0.key == "number" }
        XCTAssertEqual(pending?.done, false)
        XCTAssertEqual(pending?.hint, "It's on its way, usually under a minute.")

        let live = ownerSteps(
            numbers: [number("active")],
            hasConversation: false,
            hasReplied: false,
            activeMemberCount: 1
        )
        XCTAssertEqual(live.first { $0.key == "number" }?.done, true)
        XCTAssertNil(live.first { $0.key == "number" }?.hint)
    }

    func testStopsPromisingAMinuteOnceThePurchaseHasActuallyStalled() {
        let stalled = ownerSteps(
            numbers: [number("provision_failed")],
            hasConversation: false,
            hasReplied: false,
            activeMemberCount: 1
        )
        XCTAssertEqual(
            stalled.first { $0.key == "number" }?.hint,
            "Taking a little longer than usual. You don't need to do anything."
        )
    }

    func testDerivesInboundReplyAndTeammateFromRealCounts() {
        let nothing = ownerSteps(
            numbers: [],
            hasConversation: false,
            hasReplied: false,
            activeMemberCount: 1
        )
        XCTAssertEqual(nothing.first { $0.key == "inbound" }?.done, false)
        XCTAssertEqual(nothing.first { $0.key == "reply" }?.done, false)
        XCTAssertEqual(nothing.first { $0.key == "teammate" }?.done, false)

        let everything = ownerSteps(
            numbers: [number("active")],
            hasConversation: true,
            hasReplied: true,
            activeMemberCount: 2
        )
        XCTAssertEqual(everything.first { $0.key == "inbound" }?.done, true)
        XCTAssertEqual(everything.first { $0.key == "reply" }?.done, true)
        XCTAssertEqual(everything.first { $0.key == "teammate" }?.done, true)
        XCTAssertTrue(stepsComplete(everything))
    }

    func testOneMemberIsNotATeammate() {
        // The owner alone is one active member; the step is about a SECOND.
        XCTAssertEqual(countActiveStartedMembers([member(deactivated: nil)]), 1)
        XCTAssertEqual(
            countActiveStartedMembers([
                member(deactivated: nil),
                member(deactivated: "2026-01-01T00:00:00Z"),
            ]),
            1
        )
        XCTAssertEqual(
            countActiveStartedMembers([member(deactivated: nil), member(deactivated: nil)]),
            2
        )
        let alone = ownerSteps(
            numbers: [],
            hasConversation: true,
            hasReplied: true,
            activeMemberCount: 1
        )
        XCTAssertEqual(alone.first { $0.key == "teammate" }?.done, false)
        let crew = ownerSteps(
            numbers: [],
            hasConversation: true,
            hasReplied: true,
            activeMemberCount: 2
        )
        XCTAssertEqual(crew.first { $0.key == "teammate" }?.done, true)
    }

    // MARK: - the member list

    func testTheMemberListEmptiesItselfAsTheyDoTheThings() {
        let fresh = memberSteps(firsts())
        XCTAssertEqual(fresh.map(\.key), ["reply", "note", "done"])
        XCTAssertTrue(fresh.allSatisfy { !$0.done })
        XCTAssertFalse(stepsComplete(fresh))
        // Every undone row explains itself; a bare label teaches nothing.
        XCTAssertTrue(fresh.allSatisfy { $0.hint != nil })

        let allDone = memberSteps(firsts(replied: true, noted: true, markedDone: true))
        XCTAssertTrue(stepsComplete(allDone))
        XCTAssertTrue(allDone.allSatisfy { $0.hint == nil })
    }

    func testTheNoteRowWarnsThatANoteIsNotAText() {
        // The one worth learning deliberately rather than by accident: getting
        // it wrong means a customer received something meant for a colleague.
        let note = memberSteps(firsts()).first { $0.key == "note" }
        XCTAssertTrue(note?.hint?.contains("The customer never sees them") == true)
    }

    func testAPartlyFinishedListIsNotComplete() {
        XCTAssertFalse(stepsComplete(memberSteps(firsts(replied: true))))
        XCTAssertFalse(stepsComplete(memberSteps(firsts(replied: true, noted: true))))
    }

    // MARK: - Pictures

    @MainActor
    func testTheCardInBothThemes() async throws {
        let me = Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [
                Membership(company_id: "c1", name: "Harbour Painting", role: MemberRole.member, subscription_status: "active"),
            ],
            email_state: nil,
            company: nil
        )
        for (name, isOpen, height) in [("getting started", false, 90.0), ("getting started open", true, 330.0)] {
            try await keepPictures(
                name,
                height: height,
                answers: ["GET /v1/me/firsts": #"{"replied":true,"noted":false,"marked_done":false}"#],
                until: "GET /v1/me/firsts"
            ) { server in
                GettingStartedCard(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server),
                    companyId: "c1",
                    me: me,
                    latestConversationId: "v1",
                    onOpenConversation: { _ in },
                    isOpen: isOpen
                )
                .padding(.horizontal, 16)
                .background(BrandColor.canvas)
            }
        }
    }

    @MainActor
    func testWithOnlyInvitingLeftItIsOneLineWithACross() async throws {
        let company = try JSONDecoder().decode(CompanyView.self, from: Data("""
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,"plan":"starter",
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z",
        "numbers":[{"id":"n1","status":"active","country":"CA","number_e164":"+14165550123","requested_area_code":"416",
        "created_at":"2026-01-01T00:00:00Z","source":"provisioned","voice_enabled":true}]}
        """.utf8))
        let me = Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [
                Membership(company_id: "c1", name: "Harbour Painting", role: MemberRole.owner, subscription_status: "active"),
            ],
            email_state: nil,
            company: company
        )
        let member = #"{"id":"m1","user_id":"u1","role":"owner","deactivated_at":null,"created_at":"2026-01-01T00:00:00Z","display_name":"Jo"}"#
        let text = """
        {"id":"v1","company_id":"c1","contact_id":"k1","phone_number_id":"n1","status":"open","is_spam":false,
        "last_message_at":"2026-01-02T00:00:00Z","created_at":"2026-01-02T00:00:00Z","updated_at":"2026-01-02T00:00:00Z",
        "contact":{"id":"k1","name":"Maria Lopez","phone_e164":"+14165550110"},"tags":[],"unread":false,"assigned_user_id":"u1"}
        """
        try await keepPictures(
            "inbox alone",
            height: 520,
            answers: [
                "GET /v1/conversations": "{\"data\":[\(text)],\"next_cursor\":null}",
                "GET /v1/usage": #"{"used_segments":0}"#,
                "GET /v1/members": "{\"data\":[\(member)],\"next_cursor\":null}",
                // Nothing is sent yet this month, and their first reply was long ago.
                "GET /v1/me/firsts": #"{"replied":true,"noted":false,"marked_done":false}"#,
            ],
            until: "GET /v1/me/firsts",
            settle: .seconds(1)
        ) { server in
            InboxTab(graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "c1", me: me)
                .background(BrandColor.canvas)
        }
    }

    // MARK: - dismissal

    @MainActor
    func testDismissalIsPerCompanyAndPerCardKind() {
        let suiteName = "started-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName) ?? .standard
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let store = StartedDismissals(defaults: defaults)

        XCTAssertFalse(store.isDismissed("co-1", .setup))
        store.dismiss("co-1", .setup)
        XCTAssertTrue(store.isDismissed("co-1", .setup))
        // Dismissing one card must not hide the other, and must not reach
        // another workspace.
        XCTAssertFalse(store.isDismissed("co-1", .doingTheJob))
        XCTAssertFalse(store.isDismissed("co-2", .setup))
    }

    /// A card that comes in after the conversations pushes them down under somebody's thumb.
    @MainActor
    func testTheListAsItWasLastReadIsThereFromTheStart() {
        let suiteName = "started-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName) ?? .standard
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let store = StartedDismissals(defaults: defaults)
        func me(_ userId: String) -> Me {
            Me(user_id: userId, display_name: "Jo Painter", memberships: [], email_state: nil, company: nil)
        }
        let steps = memberSteps(firsts(replied: true))

        XCTAssertEqual(store.remembered(.doingTheJob, companyId: "co-1", me: me("u1"), locale: nil), [])
        store.keep(steps, .doingTheJob, companyId: "co-1", me: me("u1"))
        XCTAssertEqual(store.remembered(.doingTheJob, companyId: "co-1", me: me("u1"), locale: nil), steps)
        // Nobody else who signs in on this phone, and no other workspace.
        XCTAssertEqual(store.remembered(.doingTheJob, companyId: "co-1", me: me("u2"), locale: nil), [])
        XCTAssertEqual(store.remembered(.doingTheJob, companyId: "co-2", me: me("u1"), locale: nil), [])
        // Setting up needs the workspace to have paid.
        store.keep(steps, .setup, companyId: "co-1", me: me("u1"))
        XCTAssertEqual(store.remembered(.setup, companyId: "co-1", me: me("u1"), locale: nil), [])
    }
}
