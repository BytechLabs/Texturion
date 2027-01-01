import XCTest
@testable import Loonext

/// #712: one action list per record type. Every surface draws what the builder
/// returns, so these pin the list itself: its ids, its order, and who sees what.
/// Ported 1:1 from Android's `RecordActionsTest.kt`; both mirror the web lists in
/// `apps/web/src/lib/record-actions` and the per-record builders beside it.
final class RecordActionsTests: XCTestCase {
    private let roles = [MemberRole.owner, MemberRole.member, MemberRole.readOnly]

    private func viewer(_ role: String) -> RecordViewer { RecordViewer(role: role) }

    private func conversation(
        _ role: String,
        unread: Bool = false,
        closed: Bool = false,
        waiting: Bool = false,
        urgent: Bool = false,
        hasReminder: Bool = false,
        muted: Bool = false,
        followed: Bool = false,
        hears: Bool = true,
        spam: Bool = false,
        blocked: Bool? = false,
        optOut: OptOutState? = OptOutState(optedOut: false, carrierEnforced: false),
        surface: ConversationSurface = ConversationSurface(
            canOpen: false, hasCatchUp: true
        )
    ) -> [RecordAction] {
        conversationActions(
            ConversationActionsInput(
                unread: unread,
                closed: closed,
                waiting: waiting,
                urgent: urgent,
                pinned: false,
                hasReminder: hasReminder,
                muted: muted,
                followed: followed,
                hears: hears,
                spam: spam,
                blocked: blocked,
                optOut: optOut,
                viewer: viewer(role),
                surface: surface
            )
        )
    }

    /// What one line of the list has behind it.
    private func behind(_ actions: [RecordAction], _ id: String) -> [String] {
        guard let line = actions.visible.first(where: { $0.id == id }) else { return [] }
        return line.inside.map(\.id) + line.submenu.map(\.id)
    }

    func testAnOwnersConversationListIsTheWebOrderWithTheSeriousOnesBehindTheLastLine() {
        let list = conversation(MemberRole.owner)
        XCTAssertEqual(
            list.visibleIds,
            ["mark-unread", "catch-up", "assign", "close", "pin", "later", "mute", "stop-block-delete"]
        )
        XCTAssertEqual(behind(list, "stop-block-delete"), ["spam", "block", "opt-out", "delete"])
        XCTAssertEqual(list.visible.last?.inside.filter(\.destructive).map(\.id), ["delete"])
    }

    func testTakingOneBackIsOnePressAndWhatIsLeftAloneBehindTheLineStandsThereItself() {
        let optedOut = OptOutState(optedOut: true, carrierEnforced: false)
        let list = conversation(MemberRole.owner, spam: true, blocked: true, optOut: optedOut)
        XCTAssertEqual(
            list.visible.filter { $0.group == .danger }.map(\.id),
            ["spam", "unblock", "opt-in", "delete"]
        )
    }

    func testOneLineAboutAlertsByWhatThisPersonHearsNow() {
        func alerts(_ list: [RecordAction]) -> [String] {
            list.visibleIds.filter { ["mute", "unmute", "follow"].contains($0) }
        }
        let heard = conversation(MemberRole.member)
        XCTAssertEqual(alerts(heard), ["mute"])
        XCTAssertFalse(behind(heard, "mute").contains("unfollow"))
        let followed = conversation(MemberRole.member, followed: true)
        XCTAssertEqual(alerts(followed), ["mute"])
        XCTAssertEqual(behind(followed, "mute").last, "unfollow")
        XCTAssertEqual(alerts(conversation(MemberRole.member, hears: false)), ["follow"])
        XCTAssertEqual(alerts(conversation(MemberRole.member, muted: true)), ["unmute"])
    }

    func testAnInboxRowNeverOffersACatchUpOrOptOutItCannotKnow() {
        let ids = conversation(
            MemberRole.owner,
            blocked: nil,
            optOut: nil,
            surface: ConversationSurface(
                canOpen: true, hasCatchUp: false
            )
        ).visibleIds
        XCTAssertEqual(
            ids,
            [
                "open", "mark-unread", "assign", "close", "pin", "later", "mute", "stop-block-delete",
            ]
        )
    }

    func testAMemberKeepsTheStateActionsButNotDeleteAndReadOnlyLosesTheWrites() {
        let member = conversation(MemberRole.member)
        XCTAssertEqual(behind(member, "stop-block-delete"), ["spam", "block", "opt-out"])
        XCTAssertTrue(member.visibleIds.contains("close"))
        XCTAssertEqual(behind(member, "later"), ["reply"])

        let readOnlyList = conversation(MemberRole.readOnly)
        XCTAssertEqual(behind(readOnlyList, "later"), [])
        let readOnly = readOnlyList.visibleIds
        for write in ["assign", "close", "pin", "spam", "block", "delete", "stop-block-delete"] {
            XCTAssertFalse(readOnly.contains(write), "\(write) for read-only")
        }
        // What reaches only me stays: nobody else's inbox changes when I snooze.
        XCTAssertTrue(readOnly.contains("later") && readOnly.contains("mute"))
    }

    func testStatesSwapTheirVerbAndADeferredThreadOffersOnlyTheWayBack() {
        let ids = conversation(
            MemberRole.owner, unread: true, closed: true, hasReminder: true, muted: true
        ).visibleIds
        XCTAssertTrue(ids.contains("mark-read") && !ids.contains("mark-unread"))
        XCTAssertTrue(ids.contains("reopen") && !ids.contains("close"))
        XCTAssertEqual(behind(conversation(MemberRole.owner, closed: true), "later"), [])
        let waitingList = conversation(MemberRole.owner, waiting: true)
        XCTAssertEqual(behind(waitingList, "later"), [])
        let waiting = waitingList.visibleIds
        XCTAssertTrue(waiting.contains("stop-waiting") && waiting.contains("close"))
        XCTAssertTrue(conversation(MemberRole.owner, urgent: true).visibleIds.contains("not-urgent"))
        XCTAssertFalse(waiting.contains("not-urgent"))
        XCTAssertTrue(ids.contains("unsnooze") && !ids.contains("later"))
        XCTAssertTrue(ids.contains("unmute") && !ids.contains("mute"))
    }

    func testACarrierStopIsANoteAndNeverAnOptIn() {
        let carrier = conversation(
            MemberRole.owner, optOut: OptOutState(optedOut: true, carrierEnforced: true)
        ).visibleIds
        XCTAssertTrue(
            carrier.contains("carrier-stop") && !carrier.contains("opt-in")
                && !carrier.contains("opt-out")
        )
        let ours = conversation(
            MemberRole.owner, optOut: OptOutState(optedOut: true, carrierEnforced: false)
        ).visibleIds
        XCTAssertTrue(ours.contains("opt-in") && !ours.contains("carrier-stop"))
        // Somebody who may only look can't stop the texts or start them again (D335).
        for stopped in [false, true] {
            let reader = conversation(
                MemberRole.readOnly, optOut: OptOutState(optedOut: stopped, carrierEnforced: false)
            ).visibleIds
            XCTAssertFalse(reader.contains("opt-in") || reader.contains("stop-block-delete"))
        }
        let noteOnly = conversation(
            MemberRole.member,
            optOut: OptOutState(optedOut: true, carrierEnforced: false, canOptIn: false)
        ).visibleIds
        XCTAssertFalse(noteOnly.contains("opt-in") || noteOnly.contains("opt-out"))
    }

    func testARecordWithNothingAllowedHasNoMenu() {
        let nothing = [
            RecordAction(id: "x", labelKey: "recordMenu.open", group: .primary, allowed: false),
            RecordAction(id: "y", labelKey: "recordMenu.deleteTask", group: .danger, allowed: false),
        ]
        XCTAssertTrue(nothing.visible.isEmpty)
        XCTAssertTrue(
            callActions(
                CallActionsInput(
                    hasConversation: false, hasContact: false, callerE164: nil,
                    hasVoicemail: false, canDelete: false
                )
            ).visible.isEmpty
        )
    }

    func testACallWeMadeIsCalledAgainAndNotBack() {
        func label(isOutbound: Bool) -> String? {
            callActions(
                CallActionsInput(
                    hasConversation: true, hasContact: true, callerE164: "+14165550100",
                    hasVoicemail: false, canDelete: false, isOutbound: isOutbound
                )
            ).first?.labelKey
        }
        XCTAssertEqual(label(isOutbound: true), "recordMenu.call")
        XCTAssertEqual(label(isOutbound: false), "recordMenu.callBack")
    }

    private func message(
        direction: String = MessageDirection.outbound,
        status: String? = MessageStatus.delivered,
        body: String = "hello",
        telnyxId: String? = "t1",
        errorCode: String? = nil,
        hasTask: Bool = false
    ) -> Message {
        Message(
            id: "m1",
            conversation_id: "c1",
            direction: direction,
            body: body,
            status: status,
            segments: nil,
            encoding: nil,
            sent_by_user_id: nil,
            error_code: errorCode,
            error_reason: nil,
            error_detail: nil,
            telnyx_message_id: telnyxId,
            done_at: nil,
            done_by_user_id: nil,
            pinned_at: nil,
            pinned_by_user_id: nil,
            created_at: "2026-07-15T00:00:00Z",
            attachments: [],
            has_task: hasTask,
            promoted_task: nil,
            task_id: nil,
            task: nil
        )
    }

    func testAMessageOffersATaskFirstAndDeleteLastForOwnersOnly() {
        XCTAssertEqual(
            messageActions(message(), viewer: viewer(MemberRole.owner)).visibleIds,
            ["make-task", "done", "copy-text", "select-text", "pin", "delete"]
        )
        XCTAssertEqual(
            messageActions(message(), viewer: viewer(MemberRole.member)).visibleIds,
            ["make-task", "done", "copy-text", "select-text", "pin"]
        )
        // The server refuses the rest to somebody who only reads.
        XCTAssertEqual(
            messageActions(message(), viewer: viewer(MemberRole.readOnly)).visibleIds,
            ["copy-text", "select-text"]
        )
    }

    func testWhatNeverArrivedCanOnlyBeSentAgainAndABlankBodyHasNothingToCopy() {
        let failed = message(
            status: MessageStatus.failed, telnyxId: nil, errorCode: "internal"
        )
        XCTAssertEqual(
            messageActions(failed, viewer: viewer(MemberRole.owner)).visibleIds,
            ["retry", "copy-text", "select-text", "pin", "delete"]
        )
        let note = message(direction: MessageDirection.note, status: nil)
        let ids = messageActions(note, viewer: viewer(MemberRole.owner)).visibleIds
        XCTAssertEqual(ids.first, "make-task", "a note can be a task too")
        XCTAssertEqual(
            messageActions(note, viewer: viewer(MemberRole.owner)).last?.labelKey,
            "recordMenu.deleteNote"
        )
        XCTAssertFalse(
            messageActions(message(body: " "), viewer: viewer(MemberRole.owner))
                .visibleIds.contains("copy-text")
        )
        XCTAssertFalse(
            messageActions(message(body: " "), viewer: viewer(MemberRole.owner))
                .visibleIds.contains("select-text")
        )
        XCTAssertTrue(
            messageActions(message(hasTask: true), viewer: viewer(MemberRole.owner))
                .visibleIds.contains("make-task")
        )
    }

    func testWhoeverWroteANoteCanChangeItAndDeleteIt() {
        let note = message(direction: MessageDirection.note, status: nil)
        let own = messageActions(note, viewer: RecordViewer(canWrite: true, canDelete: true), canEdit: true)
        XCTAssertTrue(own.visibleIds.contains("edit"))
        XCTAssertEqual(own.visibleIds.last, "delete")
        XCTAssertFalse(messageActions(note, viewer: viewer(MemberRole.owner)).visibleIds.contains("edit"))
    }

    func testOnlyANoteTakesMoreFilesAndOnlyFromSomeoneWhoMayWriteNotes() {
        let note = message(direction: MessageDirection.note, status: nil)
        XCTAssertTrue(messageActions(note, viewer: viewer(MemberRole.member)).visibleIds.contains("add-files"))
        XCTAssertFalse(messageActions(note, viewer: viewer(MemberRole.readOnly)).visibleIds.contains("add-files"))
        XCTAssertFalse(messageActions(message(), viewer: viewer(MemberRole.owner)).visibleIds.contains("add-files"))
        let withoutCamera = messageActions(note, viewer: viewer(MemberRole.member), fileSources: [.photos, .files])
        XCTAssertEqual(withoutCamera.first { $0.id == "add-files" }?.submenu.map(\.id), ["photos", "files"])
    }

    func testACallOffersCallBackTextCopyAndTheTwoDeletesLast() {
        func actions(_ role: String, voicemail: Bool) -> [RecordAction] {
            callActions(
                CallActionsInput(
                    hasConversation: true,
                    hasContact: true,
                    callerE164: "+14165550100",
                    hasVoicemail: voicemail,
                    canDelete: viewer(role).canDelete,
                    canWrite: role != MemberRole.readOnly
                )
            ).visible
        }
        func list(_ role: String, voicemail: Bool) -> [String] {
            actions(role, voicemail: voicemail).map(\.id).filter { $0 != "block" }
        }
        XCTAssertEqual(
            list(MemberRole.owner, voicemail: true),
            ["call-back", "text", "contact", "delete-voicemail", "delete-call"]
        )
        XCTAssertEqual(
            list(MemberRole.owner, voicemail: false),
            ["call-back", "text", "contact", "delete-call"]
        )
        XCTAssertEqual(
            list(MemberRole.member, voicemail: true), ["call-back", "text", "contact"]
        )
        // Somebody who may only look opens the conversation, and can't call or text (D335).
        XCTAssertEqual(list(MemberRole.readOnly, voicemail: true), ["text", "contact"])
        XCTAssertEqual(
            actions(MemberRole.readOnly, voicemail: true).first?.labelKey, "recordMenu.openConversation"
        )
        XCTAssertEqual(
            actions(MemberRole.member, voicemail: true).first { $0.id == "text" }?.labelKey, "recordMenu.text"
        )
    }

    private func task(_ role: String, canOpen: Bool, hasAccess: Bool = true) -> [String] {
        taskActions(
            TaskActionsInput(
                done: false,
                hasAccess: hasAccess,
                canDelete: viewer(role).canDelete,
                canOpen: canOpen,
                canCopyLink: true
            )
        ).visibleIds
    }

    func testATaskOffersOpenCopyLinkDoneADueDateAndDeleteLast() {
        XCTAssertEqual(
            task(MemberRole.owner, canOpen: true),
            ["open", "copy-link", "done", "due", "delete"]
        )
        XCTAssertEqual(
            task(MemberRole.member, canOpen: true), ["open", "copy-link", "done", "due"]
        )
        XCTAssertEqual(
            task(MemberRole.readOnly, canOpen: false), ["copy-link", "done", "due"]
        )
    }

    func testWithoutAccessToItsConversationATaskOffersNoDoneAndNoDueDate() {
        XCTAssertEqual(
            task(MemberRole.owner, canOpen: false, hasAccess: false), ["copy-link", "delete"]
        )
        XCTAssertEqual(
            task(MemberRole.member, canOpen: false, hasAccess: false), ["copy-link"]
        )
    }

    func testATasksOwnMenuHoldsWhatItsScreenDoesNotShow() {
        let actions = taskActions(
            TaskActionsInput(
                done: false, hasAccess: true, canDelete: true, canOpen: false, canCopyLink: false,
                movesDue: false, isConfirmed: true, isFollowing: false, canLink: true, canRemoveCustomer: true
            )
        )
        XCTAssertEqual(actions.visibleIds, ["done", "confirmed", "link", "remove-customer", "following", "delete"])
        XCTAssertEqual(actions.first { $0.id == TaskActionId.confirmed }?.checked, true)
        XCTAssertEqual(actions.first { $0.id == TaskActionId.following }?.checked, false)
        XCTAssertEqual(
            actions.first { $0.id == TaskActionId.link }?.submenu.map(\.id), TaskRelation.all
        )
    }

    func testATaskCanBeAssignedFromItsMenuOnlyWhereSomebodyElseCouldHaveIt() {
        func offered(canAssign: Bool) -> [String] {
            taskActions(
                TaskActionsInput(
                    done: false, hasAccess: true, canDelete: false, canOpen: true, canCopyLink: false,
                    canAssign: canAssign
                )
            ).visibleIds
        }
        XCTAssertEqual(offered(canAssign: true), ["open", "done", "assign", "due"])
        XCTAssertEqual(offered(canAssign: false), ["open", "done", "due"])
    }

    func testADueDateCanBeRemovedOnlyWhereThereIsOne() {
        func choices(hasDue: Bool) -> [String] {
            taskActions(
                TaskActionsInput(
                    done: false, hasAccess: true, canDelete: true, canOpen: true, canCopyLink: true,
                    hasDue: hasDue
                )
            )
            .first { $0.id == TaskActionId.due }?.submenu.map(\.id) ?? []
        }
        XCTAssertEqual(choices(hasDue: false), ["today", "tomorrow", "nextWeek"])
        XCTAssertEqual(choices(hasDue: true), ["today", "tomorrow", "nextWeek", "remove"])
    }

    private func contact(
        _ role: String,
        optedOut: Bool = false,
        carrier: Bool = false,
        blocked: Bool? = false,
        canOpen: Bool = true,
        canOptIn: Bool = true
    ) -> [String] {
        contactActions(
            ContactActionsInput(
                canOpen: canOpen,
                optedOut: optedOut,
                carrierEnforced: carrier,
                blocked: blocked,
                canWrite: viewer(role).canWrite,
                canDelete: viewer(role).canDelete,
                canExport: MemberRole.has(role, Capability.contactsBulk),
                canOptIn: canOptIn
            )
        ).visibleIds
    }

    func testACallerCanBeBlockedAndUnblockedBySomeoneWhoMay() {
        func list(_ number: String?, blocked: Bool, canWrite: Bool = true) -> [String] {
            callActions(
                CallActionsInput(
                    hasConversation: false, hasContact: false, callerE164: number,
                    hasVoicemail: false, canDelete: true, canWrite: canWrite, blocked: blocked
                )
            ).visible.map(\.id)
        }
        let number = "+14165550100"
        XCTAssertEqual(list(number, blocked: false), ["call-back", "text", "add-contact", "block", "delete-call"])
        XCTAssertEqual(list(number, blocked: true), ["call-back", "text", "add-contact", "unblock", "delete-call"])
        XCTAssertEqual(list(number, blocked: false, canWrite: false), ["delete-call"])
        XCTAssertEqual(list(nil, blocked: false), ["delete-call"])
    }

    func testAContactOffersOpenTextCallCopyThenBlockOptOutAndDeleteLast() {
        XCTAssertEqual(
            contact(MemberRole.owner),
            ["open", "text", "call", "block", "opt-out", "delete"]
        )
        XCTAssertEqual(
            contact(MemberRole.member),
            ["open", "text", "call", "block", "opt-out"]
        )
        XCTAssertEqual(
            contact(MemberRole.readOnly), ["open"]
        )
    }

    func testAContactsOwnScreenOffersWhatItsHeaderDoesNot() {
        XCTAssertEqual(
            contact(MemberRole.owner, canOpen: false),
            ["export", "block", "opt-out", "delete", "erase"]
        )
        XCTAssertEqual(contact(MemberRole.member, canOpen: false), ["block", "opt-out"])
    }

    func testAContactOptedOutByACarrierStopCanOnlyBeToldNeverReOptedIn() {
        XCTAssertEqual(
            contact(MemberRole.owner, optedOut: true, carrier: true),
            ["open", "block", "carrier-stop", "delete"]
        )
        XCTAssertEqual(
            contact(MemberRole.owner, optedOut: true, carrier: false),
            ["open", "block", "opt-in", "delete"]
        )
        XCTAssertFalse(
            contact(MemberRole.member, optedOut: true, canOptIn: false).contains("opt-in")
        )
        let unknown = contact(MemberRole.owner, blocked: nil)
        XCTAssertFalse(unknown.contains("block") || unknown.contains("unblock"))
    }

    func testAScheduledTextOffersOpenThenCancelInTheDestructiveGroup() {
        XCTAssertEqual(scheduledActions().visibleIds, ["open", "cancel"])
        XCTAssertEqual(scheduledActions().last?.destructive, true)
    }

    func testEveryLabelKeyInEveryListExistsInBothLanguages() {
        let everything: [RecordAction] =
            conversation(MemberRole.owner, optOut: OptOutState(optedOut: true, carrierEnforced: true))
            + conversation(MemberRole.owner)
            + messageActions(message(), viewer: viewer(MemberRole.owner))
            + messageActions(
                message(direction: MessageDirection.note, status: nil),
                viewer: viewer(MemberRole.owner), canEdit: true
            )
            + callActions(
                CallActionsInput(
                    hasConversation: true, hasContact: true, callerE164: "+1",
                    hasVoicemail: true, canDelete: true
                )
            )
            + taskActions(
                TaskActionsInput(
                    done: false, hasAccess: true, canDelete: true, canOpen: true, canCopyLink: true,
                    hasDue: true, isConfirmed: true, isFollowing: true, canLink: true, canRemoveCustomer: true
                )
            )
            + contactActions(
                ContactActionsInput(
                    canOpen: true, optedOut: false, carrierEnforced: false, blocked: false,
                    canWrite: true, canDelete: true, canExport: true
                )
            )
            + scheduledActions()
        let keys = Set(
            everything.map(\.labelKey)
                + everything.flatMap(\.inside).map(\.labelKey)
                + everything.flatMap(\.submenu).compactMap(\.labelKey)
        )
        for locale in [MessageLocale.en, MessageLocale.frCA] {
            for key in keys {
                let text = AppStrings.translate(locale, key)
                XCTAssertTrue(!text.isEmpty && text != key, "\(locale) \(key)")
            }
        }
    }

    func testTheGroupOrderIsPrimaryStateAlertsAttachmentsDanger() {
        XCTAssertEqual(
            ActionGroup.allCases,
            [.primary, .state, .alerts, .attachments, .danger]
        )
        let shuffled = [
            RecordAction(id: "d", labelKey: "recordMenu.open", group: .danger),
            RecordAction(id: "p", labelKey: "recordMenu.open", group: .primary),
            RecordAction(id: "s", labelKey: "recordMenu.open", group: .state),
        ]
        XCTAssertEqual(shuffled.visibleIds, ["p", "s", "d"])
    }

    func testATaskLinkOpensTheTasksBoardOnThatTask() {
        XCTAssertEqual(
            taskLink(origin: URL(string: "https://app.loonext.com")!, taskId: "abc-123"),
            "https://app.loonext.com/tasks?task=abc-123"
        )
    }
}
