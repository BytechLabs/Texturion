import Foundation

/// #712: ONE action list per record type.
///
/// A record's actions (label, group, order, whether this viewer may do it) are
/// written once, by a builder per type below, and every surface that offers them
/// renders THAT list: the long-press menu, the row's more-actions menu and the
/// thread's actions sheet. Two menus for one record can therefore never disagree,
/// because there is only one list to disagree with.
///
/// The Swift twin of `apps/web/src/lib/record-actions/types.ts`, the per-record
/// builders beside it, and Android's `RecordActions.kt`. Ids, groups and order
/// match. What a surface cannot offer is `allowed: false`, never a second list.

/// The groups, in the order they are drawn.
enum ActionGroup: Int, CaseIterable, Sendable {
    /// Where the record lives, and what you do to reach the person.
    case primary
    /// What you do to the record's state.
    case state
    /// What reaches you about it.
    case alerts
    /// The photos and files.
    case attachments
    /// Spam, block, delete: last, in the destructive style.
    case danger
}

/// One choice inside an action that needs one more answer (a person, a duration, a day).
struct RecordSubAction: Identifiable, Equatable, Sendable {
    let id: String
    /// A catalogue key; nil when `label` is already the words (a member's name).
    var labelKey: String?
    var label: String?
    /// Muted text at the row's end, e.g. the time a snooze preset resolves to.
    var trailing: String?
}

struct RecordAction: Identifiable, Equatable, Sendable {
    let id: String
    /// A `recordMenu.*` catalogue key, so every surface says the same words.
    let labelKey: String
    let group: ActionGroup
    /// Whether this viewer may do it. A false action is never rendered, and a
    /// record with none allowed opens no menu at all.
    var allowed: Bool = true
    var destructive: Bool = false
    /// Non-nil means a toggle: it names a STATE and shows a trailing mark (#465).
    var checked: Bool?
    var enabled: Bool = true
    /// Plain explanatory text, not something to press (a carrier STOP note).
    var note: Bool = false
    /// Non-empty means choosing it opens these choices.
    var submenu: [RecordSubAction] = []
    /// Rarely used actions behind this one line. With one of them allowed, that one stands here itself.
    var inside: [RecordAction] = []
    /// What the label's one gap says, such as the 12 of "Select all 12".
    var count: Int?

    /// Choosing it shows more to choose from, rather than doing something.
    var opens: Bool { !submenu.isEmpty || !inside.isEmpty }
}

extension Array where Element == RecordAction {
    /// The actions this viewer may take, in group order (stable within a group).
    var visible: [RecordAction] {
        var allowed: [RecordAction] = []
        for action in self where action.allowed {
            let inside = action.inside.visible
            if action.inside.isEmpty {
                allowed.append(action)
            } else if inside.count > 1 {
                var line = action
                line.inside = inside
                allowed.append(line)
            } else {
                allowed += inside
            }
        }
        return ActionGroup.allCases.flatMap { group in
            allowed.filter { $0.group == group }
        }
    }

    /// Just the ids, in render order. The parity tests compare these.
    var visibleIds: [String] { visible.map(\.id) }
}

/// What a role may do to a record, from the capability table the screens already use.
struct RecordViewer: Equatable, Sendable {
    let canWrite: Bool
    let canDelete: Bool

    /// May text and call customers.
    let canReach: Bool

    init(canWrite: Bool, canDelete: Bool) {
        self.canWrite = canWrite
        self.canDelete = canDelete
        canReach = canWrite
    }

    init(role: String?) {
        canWrite = MemberRole.has(role, Capability.conversationsNote)
        canDelete = RecordDeletion.canDelete(role: role)
        canReach = MemberRole.has(role, Capability.conversationsSend)
    }
}

// MARK: - Conversation

enum ConversationActionId {
    static let open = "open"
    static let markRead = "mark-read"
    static let markUnread = "mark-unread"
    static let catchUp = "catch-up"
    static let assign = "assign"
    static let reopen = "reopen"
    static let close = "close"
    static let stopWaiting = "stop-waiting"
    static let notUrgent = "not-urgent"
    static let pin = "pin"
    static let unsnooze = "unsnooze"
    static let later = "later"
    static let unmute = "unmute"
    static let mute = "mute"
    static let follow = "follow"
    static let spam = "spam"
    static let unblock = "unblock"
    static let block = "block"
    static let delete = "delete"
    static let optIn = "opt-in"
    static let carrierStop = "carrier-stop"
    static let optOut = "opt-out"
    static let stopBlockDelete = "stop-block-delete"
}

/// The choices of `later` and `mute` that are not a time.
enum ConversationChoiceId {
    static let whenTheyReply = "reply"
    static let pickADate = "custom"
    static let unfollow = "unfollow"
}

struct OptOutState: Equatable, Sendable {
    let optedOut: Bool
    let carrierEnforced: Bool
    /// False for a member who may not text from this number.
    var canOptIn: Bool = true
}

/// What this surface can offer at all: an inbox row has no catch-up, the thread has no "open".
struct ConversationSurface: Equatable, Sendable {
    let canOpen: Bool
    let hasCatchUp: Bool
}

struct ConversationActionsInput: Sendable {
    let unread: Bool
    let closed: Bool
    let waiting: Bool
    let urgent: Bool
    let pinned: Bool
    /// How it comes back, or nil when it was not put off.
    let hasReminder: Bool
    let muted: Bool
    let followed: Bool
    /// New texts reach this person anyway: theirs, nobody's, or one they follow.
    let hears: Bool
    let spam: Bool
    /// Nil where the surface does not know: neither block nor unblock is offered.
    let blocked: Bool?
    /// Nil where the surface does not know the contact's opt-out state.
    let optOut: OptOutState?
    let viewer: RecordViewer
    let surface: ConversationSurface
    var assignChoices: [RecordSubAction] = []
    /// False for somebody who works alone: there is nobody to give the conversation to.
    var hasTeammates = true
    var laterChoices: [RecordSubAction] = []
    /// #722: the server's status, spam and trash actions for this member; nil keeps the viewer checks alone.
    var allowedActions: [String]? = nil
}

/// The mute durations the server takes, in the order the web menu lists them.
private let muteChoices: [RecordSubAction] = [
    RecordSubAction(id: "1h", labelKey: "thread.mute1h"),
    RecordSubAction(id: "8h", labelKey: "thread.mute8h"),
    RecordSubAction(id: "1w", labelKey: "thread.mute1w"),
    RecordSubAction(id: "forever", labelKey: "thread.muteForever"),
]

/// The times behind "Remind me later", each an instant the server takes.
func laterChoices(_ kind: DeferralKind, locale: String?) -> [RecordSubAction] {
    laterPresets(kind, locale: locale).map { time in
        // "Tomorrow morning" names its day, "Next week" doesn't.
        let namesItsDay = snoozeReturnShape(until: time.at) == .tomorrow
        return RecordSubAction(
            id: snoozeInstantISO(time.at),
            label: time.label,
            trailing: namesItsDay
                ? TimestampFormat.clock(time.at, locale: locale)
                : TimestampFormat.label(time.at, style: .long, locale: locale)
        )
    }
}

func conversationActions(_ input: ConversationActionsInput) -> [RecordAction] {
    let viewer = input.viewer
    let surface = input.surface
    var list: [RecordAction] = []

    list.append(RecordAction(
        id: ConversationActionId.open, labelKey: "recordMenu.open",
        group: .primary, allowed: surface.canOpen
    ))

    list.append(
        input.unread
            ? RecordAction(
                id: ConversationActionId.markRead, labelKey: "recordMenu.markRead", group: .state
            )
            : RecordAction(
                id: ConversationActionId.markUnread, labelKey: "recordMenu.markUnread", group: .state
            )
    )
    list.append(RecordAction(
        id: ConversationActionId.catchUp, labelKey: "recordMenu.catchUp",
        group: .state, allowed: surface.hasCatchUp
    ))
    list.append(RecordAction(
        id: ConversationActionId.assign, labelKey: "recordMenu.assign",
        group: .state, allowed: viewer.canWrite && input.hasTeammates,
        submenu: input.assignChoices
    ))
    list.append(
        input.closed
            ? RecordAction(
                id: ConversationActionId.reopen, labelKey: "recordMenu.reopen",
                group: .state,
                allowed: viewer.canWrite && input.allowedActions.allows(ConversationAllowed.reopen)
            )
            : RecordAction(
                id: ConversationActionId.close, labelKey: "recordMenu.close",
                group: .state,
                allowed: viewer.canWrite && input.allowedActions.allows(ConversationAllowed.close)
            )
    )
    list.append(RecordAction(
        id: ConversationActionId.stopWaiting, labelKey: "recordMenu.stopWaiting",
        group: .state,
        allowed: input.waiting && viewer.canWrite && input.allowedActions.allows(ConversationAllowed.markOpen)
    ))
    list.append(RecordAction(
        id: ConversationActionId.notUrgent, labelKey: "recordMenu.notUrgent",
        group: .state, allowed: viewer.canWrite && input.urgent
    ))
    list.append(RecordAction(
        id: ConversationActionId.pin, labelKey: "thread.pinnedInInbox",
        group: .state, allowed: viewer.canWrite, checked: input.pinned
    ))
    list.append(laterAction(input))
    list.append(alertsAction(input))

    // Taking one back is one press; the rest is behind one line.
    let canMarkSpam = viewer.canWrite && input.allowedActions.allows(
        input.spam ? ConversationAllowed.unmarkSpam : ConversationAllowed.markSpam
    )
    list.append(RecordAction(
        id: ConversationActionId.spam, labelKey: "recordMenu.spam",
        group: .danger, allowed: input.spam && canMarkSpam, checked: true
    ))
    list.append(RecordAction(
        id: ConversationActionId.unblock, labelKey: "recordMenu.unblock",
        group: .danger, allowed: viewer.canWrite && input.blocked == true
    ))
    let optedOut = input.optOut?.optedOut ?? false
    let carrier = input.optOut?.carrierEnforced ?? false
    list.append(RecordAction(
        id: ConversationActionId.optIn, labelKey: "recordMenu.optIn",
        group: .danger,
        allowed: viewer.canWrite && input.optOut?.canOptIn == true && optedOut && !carrier
    ))
    list.append(RecordAction(
        id: ConversationActionId.carrierStop, labelKey: "recordMenu.carrierStop",
        group: .danger, allowed: input.optOut != nil && optedOut && carrier, note: true
    ))
    list.append(RecordAction(
        id: ConversationActionId.stopBlockDelete, labelKey: "recordMenu.stopBlockDelete", group: .danger,
        inside: [
            RecordAction(
                id: ConversationActionId.spam, labelKey: "recordMenu.markSpam",
                group: .danger, allowed: !input.spam && canMarkSpam
            ),
            RecordAction(
                id: ConversationActionId.block, labelKey: "recordMenu.block",
                group: .danger, allowed: viewer.canWrite && input.blocked == false
            ),
            RecordAction(
                id: ConversationActionId.optOut, labelKey: "recordMenu.optOut",
                group: .danger, allowed: viewer.canWrite && input.optOut != nil && !optedOut
            ),
            RecordAction(
                id: ConversationActionId.delete, labelKey: "recordMenu.deleteConversation",
                group: .danger,
                allowed: viewer.canDelete && input.allowedActions.allows(ConversationAllowed.trash),
                destructive: true
            ),
        ]
    ))
    return list
}

/// Putting it off, or bringing it back.
private func laterAction(_ input: ConversationActionsInput) -> RecordAction {
    if input.hasReminder {
        return RecordAction(
            id: ConversationActionId.unsnooze,
            labelKey: "thread.cancelReminder",
            group: .state
        )
    }
    var choices = input.laterChoices
    if input.viewer.canWrite, !input.closed, !input.waiting,
        input.allowedActions.allows(ConversationAllowed.markWaiting) {
        choices.insert(
            RecordSubAction(id: ConversationChoiceId.whenTheyReply, labelKey: "recordMenu.whenTheyReply"), at: 0
        )
    }
    return RecordAction(
        id: ConversationActionId.later, labelKey: "recordMenu.later", group: .state, submenu: choices
    )
}

/// One line about alerts, by what this person hears now.
private func alertsAction(_ input: ConversationActionsInput) -> RecordAction {
    if input.muted {
        return RecordAction(id: ConversationActionId.unmute, labelKey: "recordMenu.unmute", group: .state)
    }
    guard input.hears else {
        return RecordAction(id: ConversationActionId.follow, labelKey: "recordMenu.follow", group: .state)
    }
    var choices = muteChoices
    if input.followed {
        choices.append(RecordSubAction(id: ConversationChoiceId.unfollow, labelKey: "recordMenu.unfollow"))
    }
    return RecordAction(
        id: ConversationActionId.mute, labelKey: "recordMenu.mute", group: .state, submenu: choices
    )
}

// MARK: - Message

enum MessageActionId {
    static let copyText = "copy-text"
    static let selectText = "select-text"
    static let edit = "edit"
    static let retry = "retry"
    static let done = "done"
    static let makeTask = "make-task"
    static let openTask = "open-task"
    static let pin = "pin"
    static let addFiles = "add-files"
    static let delete = "delete"
}

func messageActions(
    _ message: Message,
    viewer: RecordViewer,
    /// Whoever wrote a note can change it.
    canEdit: Bool = false,
    /// A simulator has no camera.
    fileSources: [NoteFileSource] = NoteFileSource.allCases
) -> [RecordAction] {
    let note = message.direction == MessageDirection.note
    // Nothing was delivered, so there is nothing to track or to finish.
    let sent = message.direction != MessageDirection.outbound
        || (message.status != MessageStatus.failed && message.status != MessageStatus.queued)
    let hasTask = taskLink(of: message) != nil
    return [
        RecordAction(
            id: MessageActionId.retry, labelKey: "recordMenu.retry",
            group: .primary, allowed: message.retryable && viewer.canWrite
        ),
        RecordAction(
            id: MessageActionId.openTask, labelKey: "thread.openTask",
            group: .primary, allowed: sent && hasTask
        ),
        RecordAction(
            id: MessageActionId.makeTask,
            // One text can ask for two things, and each is a task of its own (D173).
            labelKey: hasTask ? "thread.makeAnotherTask" : "recordMenu.makeTask",
            group: .primary, allowed: sent && viewer.canWrite
        ),
        RecordAction(
            id: MessageActionId.done,
            labelKey: message.done_at == nil ? "thread.markDone" : "thread.markNotDone",
            group: .primary, allowed: sent && viewer.canWrite
        ),
        RecordAction(
            id: MessageActionId.copyText, labelKey: "recordMenu.copyText",
            group: .primary, allowed: !message.body.isBlank
        ),
        RecordAction(
            id: MessageActionId.selectText, labelKey: "thread.selectMessageText",
            group: .primary, allowed: !message.body.isBlank
        ),
        RecordAction(
            id: MessageActionId.pin, labelKey: "thread.pinnedOnTop",
            group: .state, allowed: viewer.canWrite, checked: message.pinned_at != nil
        ),
        RecordAction(
            id: MessageActionId.edit, labelKey: "recordMenu.editNote",
            group: .attachments, allowed: canEdit
        ),
        RecordAction(
            id: MessageActionId.addFiles, labelKey: "recordMenu.addFiles",
            group: .attachments, allowed: note && viewer.canWrite,
            submenu: fileSources.map { RecordSubAction(id: $0.rawValue, labelKey: $0.labelKey) }
        ),
        RecordAction(
            id: MessageActionId.delete,
            labelKey: note ? "recordMenu.deleteNote" : "recordMenu.deleteMessage",
            group: .danger, allowed: viewer.canDelete, destructive: true
        ),
    ]
}

// MARK: - Call

enum CallActionId {
    static let callBack = "call-back"
    static let text = "text"
    static let contact = "contact"
    static let addContact = "add-contact"
    static let task = "task"
    static let details = "details"
    static let block = "block"
    static let unblock = "unblock"
    static let deleteVoicemail = "delete-voicemail"
    static let deleteCall = "delete-call"
}

struct CallActionsInput: Sendable {
    let hasConversation: Bool
    let hasContact: Bool
    let callerE164: String?
    let hasVoicemail: Bool
    let canDelete: Bool
    /// D64: an answered call in a conversation can become a task. After the
    /// required fields and defaulted, so call sites that omit it keep compiling.
    var canMakeTask: Bool = false
    /// The call's own page; false where that page is already open.
    var canOpenDetails: Bool = false
    /// May change things: save the caller, make a task, block the number.
    var canWrite: Bool = false
    var blocked: Bool = false
    /// #722: the server's call_back for this member; nil keeps the checks above alone.
    var allowedActions: [String]? = nil
    /// One we made is called again, not back.
    var isOutbound: Bool = false
}

func callActions(_ input: CallActionsInput) -> [RecordAction] {
    let hasNumber = !(input.callerE164?.isBlank ?? true)
    return [
        RecordAction(
            id: CallActionId.callBack, labelKey: input.isOutbound ? "recordMenu.call" : "recordMenu.callBack",
            group: .primary,
            allowed: input.canWrite && (input.hasConversation || input.hasContact || hasNumber)
                && input.allowedActions.allows("call_back")
        ),
        RecordAction(
            id: CallActionId.text, labelKey: input.canWrite ? "recordMenu.text" : "recordMenu.openConversation",
            group: .primary, allowed: input.hasConversation || (input.canWrite && hasNumber)
        ),
        RecordAction(
            id: CallActionId.contact, labelKey: "shell.callActionContact",
            group: .primary, allowed: input.hasContact
        ),
        RecordAction(
            id: CallActionId.addContact, labelKey: "shell.callActionAddContact",
            group: .primary, allowed: input.canWrite && !input.hasContact && hasNumber
        ),
        RecordAction(
            id: CallActionId.task, labelKey: "shell.callActionTask",
            group: .primary, allowed: input.canWrite && input.canMakeTask
        ),
        RecordAction(
            id: CallActionId.details, labelKey: "shell.callActionDetails",
            group: .primary, allowed: input.canOpenDetails
        ),
        RecordAction(
            id: input.blocked ? CallActionId.unblock : CallActionId.block,
            labelKey: input.blocked ? "recordMenu.unblock" : "recordMenu.block",
            group: .danger, allowed: input.canWrite && hasNumber
        ),
        RecordAction(
            id: CallActionId.deleteVoicemail, labelKey: "recordMenu.deleteVoicemail",
            group: .danger, allowed: input.canDelete && input.hasVoicemail, destructive: true
        ),
        RecordAction(
            id: CallActionId.deleteCall, labelKey: "recordMenu.deleteCall",
            group: .danger, allowed: input.canDelete, destructive: true
        ),
    ]
}

// MARK: - Task

enum TaskActionId {
    static let open = "open"
    static let copyLink = "copy-link"
    static let done = "done"
    static let assign = "assign"
    static let due = "due"
    static let confirmed = "confirmed"
    static let link = "link"
    static let removeCustomer = "remove-customer"
    static let following = "following"
    static let delete = "delete"
}

/// What a task's menu can change its due date to.
enum DueChoice: String, CaseIterable {
    case today, tomorrow, nextWeek, remove

    var labelKey: String {
        switch self {
        case .today: "contactsTasks.today"
        case .tomorrow: "contactsTasks.tomorrow"
        case .nextWeek: "contactsTasks.nextWeek"
        case .remove: "contactsTasks.removeDate"
        }
    }
}

struct TaskActionsInput: Sendable {
    let done: Bool
    /// Access to the conversation the task came from (#107). Completion is derived
    /// from the source message, so without it the server refuses, and offering the
    /// item would be a dead item.
    let hasAccess: Bool
    let canDelete: Bool
    /// False on the task's own screen, where it is already open.
    let canOpen: Bool
    let canCopyLink: Bool
    /// False on the task's own screen, where the date itself can be pressed, and while a
    /// visit is the date.
    var movesDue = true
    var hasDue = false
    /// False where nobody else could have it, and on the task's own screen.
    var canAssign = false
    /// Whether the customer said they'll be there. Nil leaves it out, as a list row does.
    var isConfirmed: Bool? = nil
    /// Whether the viewer hears about changes. Nil leaves it out, as a list row does.
    var isFollowing: Bool? = nil
    var canLink = false
    /// False where there is no customer, or the text or call it came from decides who it is.
    var canRemoveCustomer = false
    /// #722: the server's complete, reopen and trash for this member; nil keeps the checks above alone.
    var allowedActions: [String]? = nil
}

func taskActions(_ input: TaskActionsInput) -> [RecordAction] {
    [
        RecordAction(
            id: TaskActionId.open, labelKey: "recordMenu.open",
            group: .primary, allowed: input.canOpen
        ),
        RecordAction(
            id: TaskActionId.copyLink, labelKey: "recordMenu.copyLink",
            group: .primary, allowed: input.canCopyLink
        ),
        RecordAction(
            id: TaskActionId.done, labelKey: "recordMenu.done",
            group: .state,
            allowed: input.hasAccess && input.allowedActions.allows(input.done ? "reopen" : "complete"),
            checked: input.done
        ),
        RecordAction(
            id: TaskActionId.assign, labelKey: "contactsTasks.assign",
            group: .state, allowed: input.canAssign
        ),
        RecordAction(
            id: TaskActionId.due, labelKey: "contactsTasks.dueDate",
            group: .state, allowed: input.hasAccess && input.movesDue,
            submenu: DueChoice.allCases
                .filter { $0 != .remove || input.hasDue }
                .map { RecordSubAction(id: $0.rawValue, labelKey: $0.labelKey) }
        ),
        RecordAction(
            id: TaskActionId.confirmed, labelKey: "recordMenu.customerConfirmed",
            group: .state, allowed: input.isConfirmed != nil, checked: input.isConfirmed ?? false
        ),
        RecordAction(
            id: TaskActionId.link, labelKey: "recordMenu.linkTask",
            group: .state, allowed: input.canLink,
            submenu: TaskRelation.all.map { RecordSubAction(id: $0, labelKey: TaskRelation.labelKey($0)) }
        ),
        RecordAction(
            id: TaskActionId.removeCustomer, labelKey: "contactsTasks.removeCustomer",
            group: .state, allowed: input.canRemoveCustomer
        ),
        RecordAction(
            id: TaskActionId.following, labelKey: "recordMenu.tellMeOfChanges",
            group: .alerts, allowed: input.isFollowing != nil, checked: input.isFollowing ?? false
        ),
        RecordAction(
            id: TaskActionId.delete, labelKey: "recordMenu.deleteTask",
            group: .danger,
            allowed: input.canDelete && input.allowedActions.allows("trash"),
            destructive: true
        ),
    ]
}

// MARK: - Contact

enum ContactActionId {
    static let open = "open"
    static let text = "text"
    static let call = "call"
    static let export = "export"
    static let unblock = "unblock"
    static let block = "block"
    static let optIn = "opt-in"
    static let carrierStop = "carrier-stop"
    static let optOut = "opt-out"
    static let delete = "delete"
    static let erase = "erase"
}

struct ContactActionsInput: Sendable {
    /// False on the contact's own screen, whose header already has Text and Call.
    let canOpen: Bool
    let optedOut: Bool
    let carrierEnforced: Bool
    /// Nil where the surface does not know: neither block nor unblock is offered.
    let blocked: Bool?
    /// May change things. Somebody who only reads can neither text, call nor block.
    let canWrite: Bool
    let canDelete: Bool
    /// Take a copy of the texts and calls. Only on the contact's own screen.
    let canExport: Bool
    /// False when the server says this member may not allow texts again.
    var canOptIn: Bool = true
}

func contactActions(_ input: ContactActionsInput) -> [RecordAction] {
    [
        RecordAction(
            id: ContactActionId.open, labelKey: "recordMenu.open",
            group: .primary, allowed: input.canOpen
        ),
        RecordAction(
            id: ContactActionId.text, labelKey: "recordMenu.text",
            group: .primary, allowed: input.canOpen && input.canWrite && !input.optedOut
        ),
        RecordAction(
            id: ContactActionId.call, labelKey: "recordMenu.call",
            group: .primary, allowed: input.canOpen && input.canWrite && !input.optedOut
        ),
        RecordAction(
            id: ContactActionId.export, labelKey: "recordMenu.exportHistory",
            group: .primary, allowed: input.canExport && !input.canOpen
        ),
        input.blocked == true
            ? RecordAction(
                id: ContactActionId.unblock, labelKey: "recordMenu.unblock",
                group: .danger, allowed: input.canWrite
            )
            : RecordAction(
                id: ContactActionId.block, labelKey: "recordMenu.block",
                group: .danger, allowed: input.canWrite && input.blocked != nil
            ),
        RecordAction(
            id: ContactActionId.optIn, labelKey: "recordMenu.optIn",
            group: .danger, allowed: input.canWrite && input.optedOut && !input.carrierEnforced && input.canOptIn
        ),
        RecordAction(
            id: ContactActionId.carrierStop, labelKey: "recordMenu.carrierStop",
            group: .danger, allowed: input.optedOut && input.carrierEnforced, note: true
        ),
        RecordAction(
            id: ContactActionId.optOut, labelKey: "recordMenu.optOut",
            group: .danger, allowed: input.canWrite && !input.optedOut
        ),
        RecordAction(
            id: ContactActionId.delete, labelKey: "recordMenu.deleteContact",
            group: .danger, allowed: input.canDelete, destructive: true
        ),
        RecordAction(
            id: ContactActionId.erase, labelKey: "contactsTasks.customerErasureAction",
            group: .danger, allowed: input.canDelete && !input.canOpen, destructive: true
        ),
    ]
}

// MARK: - Scheduled text

enum ScheduledActionId {
    static let open = "open"
    static let cancel = "cancel"
}

/// #722: `allowedActions` is the row's server list; nil keeps Cancel offered.
func scheduledActions(cancelling: Bool = false, allowedActions: [String]? = nil) -> [RecordAction] {
    [
        RecordAction(
            id: ScheduledActionId.open, labelKey: "recordMenu.openConversation", group: .primary
        ),
        RecordAction(
            id: ScheduledActionId.cancel, labelKey: "thread.scheduledDontSend",
            group: .danger, allowed: allowedActions.allows("cancel"), destructive: true,
            enabled: !cancelling
        ),
    ]
}
