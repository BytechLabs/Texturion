package com.loonext.android.ui.common

import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.ConversationAllowed
import com.loonext.android.core.model.allows
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.snooze.DeferralKind
import com.loonext.android.core.snooze.SnoozeReturnShape
import com.loonext.android.core.snooze.laterPresets
import com.loonext.android.core.snooze.snoozeReturnShape
import com.loonext.android.core.time.TimestampFormat
import java.time.Instant
import java.time.ZoneId

/**
 * #712: ONE action list per record type.
 *
 * A record's actions (label, group, order, whether this viewer may do it) are
 * written once, by a builder per type below, and every surface that offers them
 * renders THAT list: the long-press menu, the row's more-actions menu and the
 * thread's actions sheet. Two menus for one record can therefore never disagree,
 * because there is only one list to disagree with.
 *
 * The Kotlin twin of `apps/web/src/lib/record-actions/types.ts` and the
 * per-record builders beside it. Ids, groups and order match the web lists.
 * What a surface cannot offer is `allowed = false`, never a second list.
 */
enum class ActionGroup {
    /** Where the record lives, and what you do to reach the person. */
    PRIMARY,

    /** What you do to the record's state. */
    STATE,

    /** What reaches you about it. */
    ALERTS,

    /** The photos and files. */
    ATTACHMENTS,

    /** Spam, block, delete: last, in the error colour. */
    DANGER,
}

/** One choice inside an action that needs one more answer (a person, a duration, a day). */
data class RecordSubAction(
    val id: String,
    /** A catalogue key; null when [label] is already the words (a member's name). */
    val labelKey: String? = null,
    val label: String? = null,
    /** Muted text at the row's end, e.g. the time a snooze preset resolves to. */
    val trailing: String? = null,
)

data class RecordAction(
    val id: String,
    /** A catalogue key, so every surface says the same words. */
    val labelKey: String,
    val group: ActionGroup,
    /**
     * Whether this viewer may do it. A false action is never rendered, and a
     * record with none allowed opens no menu at all.
     */
    val allowed: Boolean = true,
    val destructive: Boolean = false,
    /** Non-null means a toggle: it names a STATE and shows a trailing box (#465). */
    val checked: Boolean? = null,
    val enabled: Boolean = true,
    /** Plain explanatory text, not something to press (a carrier STOP note). */
    val note: Boolean = false,
    /** Non-empty means choosing it opens these choices. */
    val submenu: List<RecordSubAction> = emptyList(),
    /** Rarely used actions behind this one line. With one of them allowed, that one stands here itself. */
    val inside: List<RecordAction> = emptyList(),
    /** What the label's one gap says, such as the 12 of "Select all 12". */
    val count: Int? = null,
) {
    /** Choosing it shows more to choose from, rather than doing something. */
    val opens: Boolean get() = submenu.isNotEmpty() || inside.isNotEmpty()
}

/** The actions this viewer may take, in group order (stable within a group). */
fun List<RecordAction>.visible(): List<RecordAction> {
    val allowed = filter { it.allowed }.flatMap { action ->
        if (action.inside.isEmpty()) return@flatMap listOf(action)
        val inside = action.inside.visible()
        if (inside.size > 1) listOf(action.copy(inside = inside)) else inside
    }
    return ActionGroup.entries.flatMap { group -> allowed.filter { it.group == group } }
}

/** Just the ids, in render order. The parity tests compare these. */
fun List<RecordAction>.visibleIds(): List<String> = visible().map { it.id }

/** What a role may do to a record, from the capability table the screens already use. */
data class RecordViewer(val canWrite: Boolean, val canDelete: Boolean) {
    companion object {
        fun of(role: String?) = RecordViewer(
            canWrite = MemberRole.has(role, Capability.CONVERSATIONS_NOTE),
            canDelete = canDeleteRecords(role),
        )
    }
}

// ---------------------------------------------------------------------------
// Conversation
// ---------------------------------------------------------------------------

object ConversationActionId {
    const val OPEN = "open"
    const val MARK_READ = "mark-read"
    const val MARK_UNREAD = "mark-unread"
    const val CATCH_UP = "catch-up"
    const val ASSIGN = "assign"
    const val REOPEN = "reopen"
    const val CLOSE = "close"
    const val STOP_WAITING = "stop-waiting"
    const val NOT_URGENT = "not-urgent"
    const val PIN = "pin"
    const val UNSNOOZE = "unsnooze"
    const val LATER = "later"
    const val UNMUTE = "unmute"
    const val MUTE = "mute"
    const val FOLLOW = "follow"
    const val SPAM = "spam"
    const val UNBLOCK = "unblock"
    const val BLOCK = "block"
    const val DELETE = "delete"
    const val OPT_IN = "opt-in"
    const val CARRIER_STOP = "carrier-stop"
    const val OPT_OUT = "opt-out"
    const val STOP_BLOCK_DELETE = "stop-block-delete"
}

/** The choices of `later` and `mute` that are not a time. */
object ConversationChoiceId {
    const val WHEN_THEY_REPLY = "reply"
    const val PICK_A_DATE = "custom"
    const val UNFOLLOW = "unfollow"
}

data class OptOutState(
    val optedOut: Boolean,
    val carrierEnforced: Boolean,
    /** False for a member who may not text from this number. */
    val canOptIn: Boolean = true,
)

/** What this surface can offer at all: an inbox row has no catch-up, the thread has no "open". */
data class ConversationSurface(
    val canOpen: Boolean,
    val hasCatchUp: Boolean,
)

data class ConversationActionsInput(
    val unread: Boolean,
    val closed: Boolean,
    val waiting: Boolean,
    val urgent: Boolean,
    val pinned: Boolean,
    /** How it comes back, a `DeferralKind`, or null when it was not put off. */
    val hasReminder: Boolean,
    val muted: Boolean,
    val followed: Boolean,
    /** New texts reach this person anyway: theirs, nobody's, or one they follow. */
    val hears: Boolean,
    val spam: Boolean,
    /** Null where the surface does not know: neither block nor unblock is offered. */
    val blocked: Boolean?,
    /** Null where the surface does not know the contact's opt-out state. */
    val optOut: OptOutState?,
    val viewer: RecordViewer,
    val surface: ConversationSurface,
    val assignChoices: List<RecordSubAction> = emptyList(),
    /** False for somebody who works alone: there is nobody to give the conversation to. */
    val hasTeammates: Boolean = true,
    val laterChoices: List<RecordSubAction> = emptyList(),
    /** #722: the server's status, spam and trash actions for this member; null keeps the viewer checks alone. */
    val allowedActions: List<String>? = null,
)

/** The mute durations the server takes, in the order the web menu lists them. */
private val MUTE_CHOICES: List<RecordSubAction> = listOf(
    RecordSubAction("1h", labelKey = "thread.mute1h"),
    RecordSubAction("8h", labelKey = "thread.mute8h"),
    RecordSubAction("1w", labelKey = "thread.mute1w"),
    RecordSubAction("forever", labelKey = "thread.muteForever"),
)

/** The times behind "Remind me later", each an instant the server takes. */
fun laterChoices(kind: String, zone: ZoneId, locale: String?): List<RecordSubAction> =
    laterPresets(kind, zone = zone, locale = locale).map { time ->
        val at = Instant.ofEpochMilli(time.at)
        // "Tomorrow morning" names its day, "Next week" doesn't.
        val hint = if (snoozeReturnShape(time.at, zone = zone) == SnoozeReturnShape.TOMORROW) {
            TimestampFormat.clock(at, zone, locale)
        } else {
            TimestampFormat.label(at.toString(), TimestampFormat.Style.LONG, locale, zone = zone)
        }
        RecordSubAction(at.toString(), label = time.label, trailing = hint)
    }

fun conversationActions(input: ConversationActionsInput): List<RecordAction> {
    val viewer = input.viewer
    val surface = input.surface
    val canWait = viewer.canWrite && !input.closed && !input.waiting &&
        input.allowedActions.allows(ConversationAllowed.MARK_WAITING)
    val canMarkSpam = viewer.canWrite && input.allowedActions.allows(
        if (input.spam) ConversationAllowed.UNMARK_SPAM else ConversationAllowed.MARK_SPAM,
    )
    return listOf(
        RecordAction(ConversationActionId.OPEN, "recordMenu.open", ActionGroup.PRIMARY, allowed = surface.canOpen),

        if (input.unread) {
            RecordAction(ConversationActionId.MARK_READ, "recordMenu.markRead", ActionGroup.STATE)
        } else {
            RecordAction(ConversationActionId.MARK_UNREAD, "recordMenu.markUnread", ActionGroup.STATE)
        },
        RecordAction(
            ConversationActionId.CATCH_UP, "recordMenu.catchUp", ActionGroup.STATE,
            allowed = surface.hasCatchUp,
        ),
        RecordAction(
            ConversationActionId.ASSIGN, "recordMenu.assign", ActionGroup.STATE,
            allowed = viewer.canWrite && input.hasTeammates,
            submenu = input.assignChoices,
        ),
        if (input.closed) {
            RecordAction(
                ConversationActionId.REOPEN, "recordMenu.reopen", ActionGroup.STATE,
                allowed = viewer.canWrite && input.allowedActions.allows(ConversationAllowed.REOPEN),
            )
        } else {
            RecordAction(
                ConversationActionId.CLOSE, "recordMenu.close", ActionGroup.STATE,
                allowed = viewer.canWrite && input.allowedActions.allows(ConversationAllowed.CLOSE),
            )
        },
        RecordAction(
            ConversationActionId.STOP_WAITING, "recordMenu.stopWaiting", ActionGroup.STATE,
            allowed = input.waiting && viewer.canWrite && input.allowedActions.allows(ConversationAllowed.MARK_OPEN),
        ),
        RecordAction(
            ConversationActionId.NOT_URGENT, "recordMenu.notUrgent", ActionGroup.STATE,
            allowed = viewer.canWrite && input.urgent,
        ),
        RecordAction(
            ConversationActionId.PIN, "thread.pinnedInInbox", ActionGroup.STATE,
            allowed = viewer.canWrite, checked = input.pinned,
        ),
        if (input.hasReminder) {
            RecordAction(
                ConversationActionId.UNSNOOZE, "thread.cancelReminder", ActionGroup.STATE,
            )
        } else {
            RecordAction(
                ConversationActionId.LATER, "recordMenu.later", ActionGroup.STATE,
                submenu = listOfNotNull(
                    RecordSubAction(ConversationChoiceId.WHEN_THEY_REPLY, labelKey = "recordMenu.whenTheyReply").takeIf { canWait },
                ) + input.laterChoices,
            )
        },

        // One line about alerts, by what this person hears now.
        when {
            input.muted -> RecordAction(ConversationActionId.UNMUTE, "recordMenu.unmute", ActionGroup.STATE)
            input.hears -> RecordAction(
                ConversationActionId.MUTE, "recordMenu.mute", ActionGroup.STATE,
                submenu = MUTE_CHOICES + listOfNotNull(
                    RecordSubAction(ConversationChoiceId.UNFOLLOW, labelKey = "recordMenu.unfollow").takeIf { input.followed },
                ),
            )
            else -> RecordAction(ConversationActionId.FOLLOW, "recordMenu.follow", ActionGroup.STATE)
        },

        // Taking one back is one press; the rest is behind one line.
        RecordAction(
            ConversationActionId.SPAM, "recordMenu.spam", ActionGroup.DANGER,
            allowed = input.spam && canMarkSpam, checked = true,
        ),
        RecordAction(
            ConversationActionId.UNBLOCK, "recordMenu.unblock", ActionGroup.DANGER,
            allowed = viewer.canWrite && input.blocked == true,
        ),
        RecordAction(
            ConversationActionId.OPT_IN, "recordMenu.optIn", ActionGroup.DANGER,
            allowed = viewer.canWrite &&
                input.optOut?.let { it.optedOut && !it.carrierEnforced && it.canOptIn } == true,
        ),
        RecordAction(
            ConversationActionId.CARRIER_STOP, "recordMenu.carrierStop", ActionGroup.DANGER,
            allowed = input.optOut?.let { it.optedOut && it.carrierEnforced } == true,
            note = true,
        ),
        RecordAction(
            ConversationActionId.STOP_BLOCK_DELETE, "recordMenu.stopBlockDelete", ActionGroup.DANGER,
            inside = listOf(
                RecordAction(
                    ConversationActionId.SPAM, "recordMenu.markSpam", ActionGroup.DANGER,
                    allowed = !input.spam && canMarkSpam,
                ),
                RecordAction(
                    ConversationActionId.BLOCK, "recordMenu.block", ActionGroup.DANGER,
                    allowed = viewer.canWrite && input.blocked == false,
                ),
                RecordAction(
                    ConversationActionId.OPT_OUT, "recordMenu.optOut", ActionGroup.DANGER,
                    allowed = viewer.canWrite && input.optOut?.optedOut == false,
                ),
                RecordAction(
                    ConversationActionId.DELETE, "recordMenu.deleteConversation", ActionGroup.DANGER,
                    allowed = viewer.canDelete && input.allowedActions.allows(ConversationAllowed.TRASH),
                    destructive = true,
                ),
            ),
        ),
    )
}

// ---------------------------------------------------------------------------
// Message
// ---------------------------------------------------------------------------

object MessageActionId {
    const val COPY_TEXT = "copy-text"
    const val SELECT_TEXT = "select-text"
    const val EDIT = "edit"
    const val RETRY = "retry"
    const val DONE = "done"
    const val MAKE_TASK = "make-task"
    const val OPEN_TASK = "open-task"
    const val PIN = "pin"
    const val ADD_FILES = "add-files"
    const val DELETE = "delete"
}

/** Whoever wrote a note can change it and take it back. */
fun isOwnNote(message: Message, meUserId: String): Boolean =
    message.direction == MessageDirection.NOTE && message.sent_by_user_id == meUserId

fun messageActions(message: Message, viewer: RecordViewer, meUserId: String): List<RecordAction> {
    val note = message.direction == MessageDirection.NOTE
    val ownNote = viewer.canWrite && isOwnNote(message, meUserId)
    // Nothing was delivered, so there is nothing to track or to finish.
    val sent = message.direction != MessageDirection.OUTBOUND ||
        (message.status != MessageStatus.FAILED && message.status != MessageStatus.QUEUED)
    val done = message.done_at != null
    val hasTask = message.promoted_task != null || message.promoted_tasks?.isNotEmpty() == true || message.task != null
    return listOf(
        RecordAction(
            MessageActionId.RETRY, "recordMenu.retry", ActionGroup.PRIMARY,
            allowed = message.retryable && viewer.canWrite,
        ),
        RecordAction(MessageActionId.OPEN_TASK, "thread.openTask", ActionGroup.PRIMARY, allowed = sent && hasTask),
        RecordAction(
            // One text can ask for two things, and each is a task of its own (D173).
            MessageActionId.MAKE_TASK, if (hasTask) "thread.makeAnotherTask" else "recordMenu.makeTask", ActionGroup.PRIMARY,
            allowed = sent && viewer.canWrite,
        ),
        RecordAction(
            MessageActionId.DONE, if (done) "thread.markNotDone" else "thread.markDone", ActionGroup.PRIMARY,
            allowed = sent && viewer.canWrite,
        ),
        RecordAction(
            MessageActionId.COPY_TEXT, "recordMenu.copyText", ActionGroup.PRIMARY,
            allowed = message.body.isNotBlank(),
        ),
        RecordAction(
            MessageActionId.SELECT_TEXT, "thread.selectMessageText", ActionGroup.PRIMARY,
            allowed = message.body.isNotBlank(),
        ),
        RecordAction(
            MessageActionId.PIN, "thread.pinnedOnTop", ActionGroup.STATE,
            allowed = viewer.canWrite, checked = message.pinned_at != null,
        ),
        RecordAction(MessageActionId.EDIT, "recordMenu.editNote", ActionGroup.ATTACHMENTS, allowed = ownNote),
        RecordAction(
            MessageActionId.ADD_FILES, "recordMenu.addFiles", ActionGroup.ATTACHMENTS,
            allowed = note && viewer.canWrite,
        ),
        RecordAction(
            MessageActionId.DELETE,
            if (note) "recordMenu.deleteNote" else "recordMenu.deleteMessage",
            ActionGroup.DANGER,
            allowed = viewer.canDelete || ownNote, destructive = true,
        ),
    )
}

// ---------------------------------------------------------------------------
// Call
// ---------------------------------------------------------------------------

object CallActionId {
    const val CALL_BACK = "call-back"
    const val TEXT = "text"
    const val CONTACT = "contact"
    const val ADD_CONTACT = "add-contact"
    const val TASK = "task"
    const val DETAILS = "details"
    const val BLOCK = "block"
    const val UNBLOCK = "unblock"
    const val DELETE_VOICEMAIL = "delete-voicemail"
    const val DELETE_CALL = "delete-call"
}

data class CallActionsInput(
    val hasConversation: Boolean,
    val hasContact: Boolean,
    val callerE164: String?,
    val hasVoicemail: Boolean,
    val canDelete: Boolean,
    /** D64: an answered call in a conversation can become a task. */
    val canMakeTask: Boolean = false,
    /** The call's own page; false where that page is already open. */
    val canOpenDetails: Boolean = false,
    /** May change things: save the caller, make a task, block the number. */
    val canWrite: Boolean = false,
    val blocked: Boolean = false,
    /** #722: the server's call_back for this member; null keeps the checks above alone. */
    val allowedActions: List<String>? = null,
    /** One we made is called again, not back. */
    val isOutbound: Boolean = false,
)

fun callActions(input: CallActionsInput): List<RecordAction> = listOf(
    RecordAction(
        CallActionId.CALL_BACK, if (input.isOutbound) "recordMenu.call" else "recordMenu.callBack", ActionGroup.PRIMARY,
        allowed = input.canWrite &&
            (input.hasConversation || input.hasContact || !input.callerE164.isNullOrBlank()) &&
            input.allowedActions.allows("call_back"),
    ),
    RecordAction(
        CallActionId.TEXT, if (input.canWrite) "recordMenu.text" else "recordMenu.openConversation", ActionGroup.PRIMARY,
        allowed = input.hasConversation || (input.canWrite && !input.callerE164.isNullOrBlank()),
    ),
    RecordAction(
        CallActionId.CONTACT, "shell.callActionContact", ActionGroup.PRIMARY,
        allowed = input.hasContact,
    ),
    RecordAction(
        CallActionId.ADD_CONTACT, "shell.callActionAddContact", ActionGroup.PRIMARY,
        allowed = input.canWrite && !input.hasContact && !input.callerE164.isNullOrBlank(),
    ),
    RecordAction(
        CallActionId.TASK, "shell.callActionTask", ActionGroup.PRIMARY,
        allowed = input.canWrite && input.canMakeTask,
    ),
    RecordAction(
        CallActionId.DETAILS, "shell.callActionDetails", ActionGroup.PRIMARY,
        allowed = input.canOpenDetails,
    ),
    RecordAction(
        if (input.blocked) CallActionId.UNBLOCK else CallActionId.BLOCK,
        if (input.blocked) "recordMenu.unblock" else "recordMenu.block",
        ActionGroup.DANGER,
        allowed = input.canWrite && !input.callerE164.isNullOrBlank(),
    ),
    RecordAction(
        CallActionId.DELETE_VOICEMAIL, "recordMenu.deleteVoicemail", ActionGroup.DANGER,
        allowed = input.canDelete && input.hasVoicemail, destructive = true,
    ),
    RecordAction(
        CallActionId.DELETE_CALL, "recordMenu.deleteCall", ActionGroup.DANGER,
        allowed = input.canDelete, destructive = true,
    ),
)

// ---------------------------------------------------------------------------
// Task
// ---------------------------------------------------------------------------

object TaskActionId {
    const val OPEN = "open"
    const val COPY_LINK = "copy-link"
    const val DONE = "done"
    const val DUE = "due"
    const val ASSIGN = "assign"
    const val CONFIRMED = "confirmed"
    const val LINK = "link"
    const val REMOVE_CUSTOMER = "remove-customer"
    const val FOLLOWING = "following"
    const val DELETE = "delete"
}

/** What a task's menu can change its due date to. */
enum class DueChoice(val labelKey: String) {
    Today("contactsTasks.today"),
    Tomorrow("contactsTasks.tomorrow"),
    NextWeek("contactsTasks.nextWeek"),
    Remove("contactsTasks.removeDate"),
}

/** The ways one task can be linked to another, by the name the API gives each. */
val TASK_LINKS: List<RecordSubAction> = listOf(
    RecordSubAction("blocked_by", labelKey = "taskLinks.relBlockedBy"),
    RecordSubAction("blocks", labelKey = "taskLinks.relBlocks"),
    RecordSubAction("parent", labelKey = "taskLinks.relParent"),
    RecordSubAction("sub_task", labelKey = "taskLinks.relSubTask"),
)

data class TaskActionsInput(
    val done: Boolean,
    /**
     * Access to the conversation the task came from (#107). Completion is derived
     * from the source message, so without it the server refuses, and offering the
     * item would be a dead item.
     */
    val hasAccess: Boolean,
    val canDelete: Boolean,
    /** False on the task's own screen, where it is already open. */
    val canOpen: Boolean,
    val canCopyLink: Boolean,
    /** #722: the server's complete, reopen and trash for this member; null keeps the checks above alone. */
    val allowedActions: List<String>? = null,
    /** False on the task's own screen, which has the due date itself, and while a visit is the date. */
    val canMoveDue: Boolean = true,
    val hasDue: Boolean = false,
    /** False on the task's own screen, which has its people itself, and where there is nobody else. */
    val canAssign: Boolean = false,
    /** Whether the customer confirmed. Null where that can't be changed. */
    val confirmed: Boolean? = null,
    /** Whether this member hears of changes. Null where that can't be changed. */
    val following: Boolean? = null,
    val canLink: Boolean = false,
    /** False where there is no customer, or the text or call it came from decides who it is. */
    val canRemoveCustomer: Boolean = false,
)

fun taskActions(input: TaskActionsInput): List<RecordAction> = listOf(
    RecordAction(TaskActionId.OPEN, "recordMenu.open", ActionGroup.PRIMARY, allowed = input.canOpen),
    RecordAction(TaskActionId.COPY_LINK, "recordMenu.copyLink", ActionGroup.PRIMARY, allowed = input.canCopyLink),
    RecordAction(
        TaskActionId.DONE, "recordMenu.done", ActionGroup.STATE,
        allowed = input.hasAccess &&
            input.allowedActions.allows(if (input.done) "reopen" else "complete"),
        checked = input.done,
    ),
    RecordAction(
        TaskActionId.DUE, "contactsTasks.dueDate", ActionGroup.STATE,
        allowed = input.hasAccess && input.canMoveDue,
        submenu = DueChoice.entries
            .filter { it != DueChoice.Remove || input.hasDue }
            .map { RecordSubAction(it.name, labelKey = it.labelKey) },
    ),
    RecordAction(
        TaskActionId.ASSIGN, "contactsTasks.assignPeople", ActionGroup.STATE,
        allowed = input.hasAccess && input.canAssign,
    ),
    RecordAction(
        TaskActionId.CONFIRMED, "contactsTasks.customerConfirmed", ActionGroup.STATE,
        allowed = input.confirmed != null, checked = input.confirmed == true,
    ),
    RecordAction(
        TaskActionId.LINK, "contactsTasks.linkTask", ActionGroup.STATE,
        allowed = input.canLink, submenu = TASK_LINKS,
    ),
    RecordAction(
        TaskActionId.REMOVE_CUSTOMER, "contactsTasks.removeCustomer", ActionGroup.STATE,
        allowed = input.canRemoveCustomer,
    ),
    RecordAction(
        TaskActionId.FOLLOWING, "contactsTasks.tellMeOfChanges", ActionGroup.ALERTS,
        allowed = input.following != null, checked = input.following == true,
    ),
    RecordAction(
        TaskActionId.DELETE, "recordMenu.deleteTask", ActionGroup.DANGER,
        allowed = input.canDelete && input.allowedActions.allows("trash"), destructive = true,
    ),
)

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

object ContactActionId {
    const val OPEN = "open"
    const val TEXT = "text"
    const val CALL = "call"
    const val EXPORT = "export"
    const val UNBLOCK = "unblock"
    const val BLOCK = "block"
    const val OPT_IN = "opt-in"
    const val CARRIER_STOP = "carrier-stop"
    const val OPT_OUT = "opt-out"
    const val DELETE = "delete"
    const val ERASE = "erase"
}

data class ContactActionsInput(
    /** False on the contact's own screen, whose header already has Text and Call. */
    val canOpen: Boolean,
    val optedOut: Boolean,
    val carrierEnforced: Boolean,
    /** Null where the surface does not know: neither block nor unblock is offered. */
    val blocked: Boolean?,
    /** May change things. Somebody who only reads can neither text, call nor block. */
    val canWrite: Boolean,
    val canDelete: Boolean,
    /** Take a copy of the texts and calls. Only on the contact's own screen. */
    val canExport: Boolean,
    /** False when the server says this member may not allow texts again. */
    val canOptIn: Boolean = true,
)

fun contactActions(input: ContactActionsInput): List<RecordAction> = listOf(
    RecordAction(ContactActionId.OPEN, "recordMenu.open", ActionGroup.PRIMARY, allowed = input.canOpen),
    RecordAction(ContactActionId.TEXT, "recordMenu.text", ActionGroup.PRIMARY, allowed = input.canOpen && input.canWrite && !input.optedOut),
    RecordAction(ContactActionId.CALL, "recordMenu.call", ActionGroup.PRIMARY, allowed = input.canOpen && input.canWrite && !input.optedOut),
    RecordAction(
        ContactActionId.EXPORT, "recordMenu.exportHistory", ActionGroup.PRIMARY,
        allowed = input.canExport && !input.canOpen,
    ),
    if (input.blocked == true) {
        RecordAction(ContactActionId.UNBLOCK, "recordMenu.unblock", ActionGroup.DANGER, allowed = input.canWrite)
    } else {
        RecordAction(
            ContactActionId.BLOCK, "recordMenu.block", ActionGroup.DANGER,
            allowed = input.canWrite && input.blocked != null,
        )
    },
    RecordAction(
        ContactActionId.OPT_IN, "recordMenu.optIn", ActionGroup.DANGER,
        allowed = input.canWrite && input.optedOut && !input.carrierEnforced && input.canOptIn,
    ),
    RecordAction(
        ContactActionId.CARRIER_STOP, "recordMenu.carrierStop", ActionGroup.DANGER,
        allowed = input.optedOut && input.carrierEnforced, note = true,
    ),
    RecordAction(
        ContactActionId.OPT_OUT, "recordMenu.optOut", ActionGroup.DANGER,
        allowed = input.canWrite && !input.optedOut,
    ),
    RecordAction(
        ContactActionId.DELETE, "recordMenu.deleteContact", ActionGroup.DANGER,
        allowed = input.canDelete, destructive = true,
    ),
    RecordAction(
        ContactActionId.ERASE, "contactsTasks.customerErasureAction", ActionGroup.DANGER,
        allowed = input.canDelete && !input.canOpen, destructive = true,
    ),
)

// ---------------------------------------------------------------------------
// Scheduled text
// ---------------------------------------------------------------------------

object ScheduledActionId {
    const val OPEN = "open"
    const val CANCEL = "cancel"
}

/** #722: [allowedActions] is the row's server list; null keeps Cancel offered. */
fun scheduledActions(
    cancelling: Boolean = false,
    allowedActions: List<String>? = null,
): List<RecordAction> = listOf(
    RecordAction(ScheduledActionId.OPEN, "recordMenu.openConversation", ActionGroup.PRIMARY),
    RecordAction(
        ScheduledActionId.CANCEL, "thread.scheduledDontSend", ActionGroup.DANGER,
        allowed = allowedActions.allows("cancel"),
        destructive = true, enabled = !cancelling,
    ),
)
