package com.loonext.android.ui.common

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MessageTaskLink
import com.loonext.android.core.snooze.DeferralKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #712: one action list per record type. Every surface draws what the builder
 * returns, so these pin the list itself: its ids, its order, and who sees what.
 * The lists mirror `apps/web/src/lib/record-actions` and the per-record builders.
 */
class RecordActionsTest {
    private val roles = listOf(MemberRole.OWNER, MemberRole.MEMBER, MemberRole.READ_ONLY)

    private fun viewer(role: String) = RecordViewer.of(role)

    private fun conversation(
        role: String,
        unread: Boolean = false,
        closed: Boolean = false,
        waiting: Boolean = false,
        urgent: Boolean = false,
        hasReminder: Boolean = false,
        muted: Boolean = false,
        followed: Boolean = false,
        hears: Boolean = true,
        spam: Boolean = false,
        blocked: Boolean? = false,
        optOut: OptOutState? = OptOutState(optedOut = false, carrierEnforced = false),
        surface: ConversationSurface = ConversationSurface(
            canOpen = false, hasCatchUp = true,
        ),
    ) = conversationActions(
        ConversationActionsInput(
            unread = unread, closed = closed, waiting = waiting, urgent = urgent, pinned = false,
            hasReminder = hasReminder,
            muted = muted, followed = followed, hears = hears, spam = spam, blocked = blocked, optOut = optOut,
            viewer = viewer(role), surface = surface,
        ),
    )

    /** What one line of the list has behind it. */
    private fun behind(actions: List<RecordAction>, id: String): List<String> =
        actions.visible().filter { it.id == id }.flatMap { action -> action.inside.map { it.id } + action.submenu.map { it.id } }

    @Test
    fun `an owner's conversation list is the web order, with the serious ones behind the last line`() {
        val list = conversation(MemberRole.OWNER)
        assertEquals(
            listOf("mark-unread", "catch-up", "assign", "close", "pin", "later", "mute", "stop-block-delete"),
            list.visibleIds(),
        )
        assertEquals(listOf("spam", "block", "opt-out", "delete"), behind(list, "stop-block-delete"))
        assertEquals(listOf("delete"), list.visible().last().inside.filter { it.destructive }.map { it.id })
    }

    @Test
    fun `taking one back is one press, and what is left alone behind the line stands there itself`() {
        assertEquals(
            listOf("spam", "unblock", "opt-in", "delete"),
            conversation(MemberRole.OWNER, spam = true, blocked = true, optOut = OptOutState(optedOut = true, carrierEnforced = false))
                .visible().filter { it.group == ActionGroup.DANGER }.map { it.id },
        )
    }

    @Test
    fun `one line about alerts, by what this person hears now`() {
        fun alerts(list: List<RecordAction>) = list.visibleIds().filter { it in setOf("mute", "unmute", "follow") }
        val heard = conversation(MemberRole.MEMBER)
        assertEquals(listOf("mute"), alerts(heard))
        assertFalse("unfollow" in behind(heard, "mute"))
        val followed = conversation(MemberRole.MEMBER, followed = true)
        assertEquals(listOf("mute"), alerts(followed))
        assertEquals("unfollow", behind(followed, "mute").last())
        assertEquals(listOf("follow"), alerts(conversation(MemberRole.MEMBER, hears = false)))
        assertEquals(listOf("unmute"), alerts(conversation(MemberRole.MEMBER, muted = true)))
    }

    @Test
    fun `an inbox row never offers a catch-up or opt-out it cannot know`() {
        val ids = conversation(
            MemberRole.OWNER,
            blocked = null,
            optOut = null,
            surface = ConversationSurface(
                canOpen = true, hasCatchUp = false,
            ),
        ).visibleIds()
        assertEquals(
            listOf(
                "open", "mark-unread", "assign", "close", "pin", "later", "mute", "stop-block-delete",
            ),
            ids,
        )
    }

    @Test
    fun `a member keeps the state actions but not delete, and a read-only viewer loses the writes`() {
        val member = conversation(MemberRole.MEMBER)
        assertEquals(listOf("spam", "block", "opt-out"), behind(member, "stop-block-delete"))
        assertTrue("close" in member.visibleIds() && "reply" in behind(member, "later"))

        val readOnlyList = conversation(MemberRole.READ_ONLY)
        assertFalse("reply" in behind(readOnlyList, "later"))
        val readOnly = readOnlyList.visibleIds()
        for (write in listOf("assign", "close", "pin", "spam", "block", "delete", "stop-block-delete")) {
            assertFalse("$write for read-only", write in readOnly)
        }
        // What reaches only me stays: nobody else's inbox changes when I snooze.
        assertTrue("later" in readOnly && "mute" in readOnly)
    }

    @Test
    fun `states swap their verb and a deferred thread offers only the way back`() {
        val ids = conversation(MemberRole.OWNER, unread = true, closed = true, hasReminder = true, muted = true).visibleIds()
        assertTrue("mark-read" in ids && "mark-unread" !in ids)
        assertTrue("reopen" in ids && "close" !in ids)
        assertFalse("reply" in behind(conversation(MemberRole.OWNER, closed = true), "later"))
        val waitingList = conversation(MemberRole.OWNER, waiting = true)
        assertFalse("reply" in behind(waitingList, "later"))
        val waiting = waitingList.visibleIds()
        assertTrue("stop-waiting" in waiting && "close" in waiting)
        assertTrue("not-urgent" in conversation(MemberRole.OWNER, urgent = true).visibleIds() && "not-urgent" !in waiting)
        assertTrue("unsnooze" in ids && "later" !in ids)
        assertTrue("unmute" in ids && "mute" !in ids)
    }

    @Test
    fun `a carrier STOP is a note and never an opt-in`() {
        val ids = conversation(MemberRole.OWNER, optOut = OptOutState(optedOut = true, carrierEnforced = true)).visibleIds()
        assertTrue("carrier-stop" in ids && "opt-in" !in ids && "opt-out" !in ids)
        val ours = conversation(MemberRole.OWNER, optOut = OptOutState(optedOut = true, carrierEnforced = false)).visibleIds()
        assertTrue("opt-in" in ours && "carrier-stop" !in ours)
        val noteOnly = conversation(
            MemberRole.MEMBER,
            optOut = OptOutState(optedOut = true, carrierEnforced = false, canOptIn = false),
        ).visibleIds()
        assertTrue("opt-in" !in noteOnly && "opt-out" !in noteOnly)
        // Somebody who may only look can't stop the texts or start them again (D335).
        for (stopped in listOf(false, true)) {
            val reader = conversation(MemberRole.READ_ONLY, optOut = OptOutState(optedOut = stopped, carrierEnforced = false))
            assertTrue(reader.visibleIds().none { it == "opt-in" || it == "stop-block-delete" })
        }
    }

    @Test
    fun `a record with nothing allowed has no menu`() {
        val nothing = listOf(
            RecordAction("x", "recordMenu.open", ActionGroup.PRIMARY, allowed = false),
            RecordAction("y", "recordMenu.deleteTask", ActionGroup.DANGER, allowed = false),
        )
        assertTrue(nothing.visible().isEmpty())
        assertTrue(
            callActions(
                CallActionsInput(
                    hasConversation = false, hasContact = false, callerE164 = null,
                    hasVoicemail = false, canDelete = false,
                ),
            ).visible().isEmpty(),
        )
    }

    private fun message(
        direction: String = MessageDirection.OUTBOUND,
        status: String? = MessageStatus.DELIVERED,
        body: String = "hello",
        promoted: Boolean = false,
    ) = Message(
        id = "m1", conversation_id = "c1", direction = direction, body = body, status = status,
        telnyx_message_id = "t1", created_at = "2026-07-15T00:00:00Z", promoted_task = if (promoted) MessageTaskLink("t9", "Fix the tap") else null,
    )

    @Test
    fun `a message offers make a task, done, copy and pin, with delete last for owners only`() {
        assertEquals(
            listOf("make-task", "done", "copy-text", "select-text", "pin", "delete"),
            messageActions(message(), viewer(MemberRole.OWNER), "usr_1").visibleIds(),
        )
        assertEquals(
            listOf("make-task", "done", "copy-text", "select-text", "pin"),
            messageActions(message(), viewer(MemberRole.MEMBER), "usr_1").visibleIds(),
        )
        assertEquals(
            // The server refuses the rest to somebody who only reads.
            listOf("copy-text", "select-text"),
            messageActions(message(), viewer(MemberRole.READ_ONLY), "usr_1").visibleIds(),
        )
    }

    @Test
    fun `making a task comes first, and what never arrived can only be sent again`() {
        val failed = message(status = MessageStatus.FAILED).copy(telnyx_message_id = null, error_code = "internal")
        assertEquals(
            listOf("retry", "copy-text", "select-text", "pin", "delete"),
            messageActions(failed, viewer(MemberRole.OWNER), "usr_1").visibleIds(),
        )
        assertEquals(listOf("make-task", "done", "copy-text"), messageActions(message(), viewer(MemberRole.OWNER), "usr_1").visibleIds().take(3))
        val note = message(direction = MessageDirection.NOTE, status = null)
        val ids = messageActions(note, viewer(MemberRole.OWNER), "usr_1").visibleIds()
        assertEquals("a note can be a task too", "make-task", ids.first())
        assertTrue(messageActions(note, viewer(MemberRole.OWNER), "usr_1").last().labelKey == "recordMenu.deleteNote")
        assertFalse("copy-text" in messageActions(message(body = " "), viewer(MemberRole.OWNER), "usr_1").visibleIds())
        val again = messageActions(message(promoted = true), viewer(MemberRole.OWNER), "usr_1").visible().take(2)
        assertEquals(listOf("thread.openTask", "thread.makeAnotherTask"), again.map { it.labelKey })
    }

    @Test
    fun `whoever wrote a note can change it and delete it`() {
        val note = message(direction = MessageDirection.NOTE, status = null).copy(sent_by_user_id = "usr_1")
        fun ids(role: String, me: String) = messageActions(note, viewer(role), me).visibleIds()
        assertTrue("edit" in ids(MemberRole.MEMBER, "usr_1"))
        assertEquals("delete", ids(MemberRole.MEMBER, "usr_1").last())
        assertFalse(ids(MemberRole.MEMBER, "usr_2").any { it == "edit" || it == "delete" })
        assertFalse("edit" in ids(MemberRole.OWNER, "usr_2"))
        assertFalse(ids(MemberRole.READ_ONLY, "usr_1").any { it == "edit" || it == "delete" })
    }

    @Test
    fun `only a note takes more files, and only from someone who may write notes`() {
        val note = message(direction = MessageDirection.NOTE, status = null)
        assertTrue("add-files" in messageActions(note, viewer(MemberRole.MEMBER), "usr_1").visibleIds())
        assertFalse("add-files" in messageActions(note, viewer(MemberRole.READ_ONLY), "usr_1").visibleIds())
        assertFalse("add-files" in messageActions(message(), viewer(MemberRole.OWNER), "usr_1").visibleIds())
    }

    @Test
    fun `a call offers call back, text, copy and the two deletes last`() {
        fun actions(role: String, voicemail: Boolean) = callActions(
            CallActionsInput(
                hasConversation = true, hasContact = true, callerE164 = "+14165550100",
                hasVoicemail = voicemail, canDelete = viewer(role).canDelete,
                canWrite = role != MemberRole.READ_ONLY,
            ),
        )
        fun list(role: String, voicemail: Boolean) =
            actions(role, voicemail).visibleIds().filter { it != "block" }
        assertEquals(
            listOf("call-back", "text", "contact", "delete-voicemail", "delete-call"),
            list(MemberRole.OWNER, voicemail = true),
        )
        assertEquals(listOf("call-back", "text", "contact", "delete-call"), list(MemberRole.OWNER, voicemail = false))
        assertEquals(listOf("call-back", "text", "contact"), list(MemberRole.MEMBER, voicemail = true))
        // Somebody who may only look opens the conversation, and can't call or text (D335).
        assertEquals(listOf("text", "contact"), list(MemberRole.READ_ONLY, voicemail = true))
        assertEquals("recordMenu.openConversation", actions(MemberRole.READ_ONLY, voicemail = true).visible().first().labelKey)
        assertEquals("recordMenu.text", actions(MemberRole.MEMBER, voicemail = true).first { it.id == "text" }.labelKey)
    }

    @Test
    fun `a call we made is called again and not back`() {
        fun label(isOutbound: Boolean) = callActions(
            CallActionsInput(true, true, "+14165550100", hasVoicemail = false, canDelete = false, isOutbound = isOutbound),
        ).first().labelKey
        assertEquals("recordMenu.call", label(isOutbound = true))
        assertEquals("recordMenu.callBack", label(isOutbound = false))
    }

    @Test
    fun `a caller can be blocked and unblocked by someone who may, where there is a number`() {
        fun list(number: String?, blocked: Boolean, canWrite: Boolean = true) = callActions(
            CallActionsInput(
                hasConversation = false, hasContact = false, callerE164 = number,
                hasVoicemail = false, canDelete = true, canWrite = canWrite, blocked = blocked,
            ),
        ).visibleIds()
        val number = "+14165550100"
        assertEquals(listOf("call-back", "text", "add-contact", "block", "delete-call"), list(number, blocked = false))
        assertEquals(listOf("call-back", "text", "add-contact", "unblock", "delete-call"), list(number, blocked = true))
        assertEquals(listOf("delete-call"), list(number, blocked = false, canWrite = false))
        assertEquals(listOf("delete-call"), list(null, blocked = false))
    }

    private fun task(role: String, canOpen: Boolean, hasAccess: Boolean = true) = taskActions(
        TaskActionsInput(
            done = false, hasAccess = hasAccess, canDelete = viewer(role).canDelete,
            canOpen = canOpen, canCopyLink = true,
        ),
    ).visibleIds()

    @Test
    fun `a task offers open, copy link, done, a due date and delete last`() {
        assertEquals(
            listOf("open", "copy-link", "done", "due", "delete"),
            task(MemberRole.OWNER, canOpen = true),
        )
        assertEquals(listOf("open", "copy-link", "done", "due"), task(MemberRole.MEMBER, canOpen = true))
        assertEquals(listOf("copy-link", "done", "due"), task(MemberRole.READ_ONLY, canOpen = false))
    }

    @Test
    fun `somebody who works alone can't assign a conversation`() {
        val open = ConversationActionsInput(
            unread = false, closed = false, waiting = false, urgent = false, pinned = false, hasReminder = false, muted = false,
            followed = false, hears = true, spam = false, blocked = null, optOut = null, viewer = viewer(MemberRole.OWNER),
            surface = ConversationSurface(canOpen = false, hasCatchUp = false),
        )
        assertTrue("assign" in conversationActions(open).visibleIds())
        assertFalse("assign" in conversationActions(open.copy(hasTeammates = false)).visibleIds())
    }

    @Test
    fun `assigning is offered where there is somebody to assign`() {
        val row = TaskActionsInput(done = false, hasAccess = true, canDelete = false, canOpen = true, canCopyLink = true, canAssign = true)
        assertEquals(listOf("open", "copy-link", "done", "due", "assign"), taskActions(row).visibleIds())
        assertEquals(listOf("open", "copy-link"), taskActions(row.copy(hasAccess = false)).visibleIds())
    }

    @Test
    fun `a due date can be removed only where there is one`() {
        fun choices(hasDue: Boolean) =
            taskActions(TaskActionsInput(false, true, true, true, true, hasDue = hasDue))
                .single { it.id == "due" }.submenu.map { it.id }
        assertEquals(listOf("Today", "Tomorrow", "NextWeek"), choices(hasDue = false))
        assertEquals(listOf("Today", "Tomorrow", "NextWeek", "Remove"), choices(hasDue = true))
    }

    @Test
    fun `without access to its conversation a task offers no done and no due date`() {
        assertEquals(listOf("copy-link", "delete"), task(MemberRole.OWNER, canOpen = false, hasAccess = false))
        assertEquals(listOf("copy-link"), task(MemberRole.MEMBER, canOpen = false, hasAccess = false))
    }

    @Test
    fun `a task's own screen adds confirmed, a link and following, and leaves the due date to its row`() {
        val open = TaskActionsInput(
            done = false, hasAccess = true, canDelete = true, canOpen = false, canCopyLink = true,
            canMoveDue = false, confirmed = false, following = true, canLink = true, canRemoveCustomer = true,
        )
        assertEquals(
            listOf("copy-link", "done", "confirmed", "link", "remove-customer", "following", "delete"),
            taskActions(open).visibleIds(),
        )
        assertEquals(listOf("following"), taskActions(open).visible().filter { it.checked == true }.map { it.id })
        val hidden = open.copy(hasAccess = false, confirmed = null, following = null, canLink = false, canRemoveCustomer = false)
        assertEquals(listOf("copy-link", "delete"), taskActions(hidden).visibleIds())
    }

    private fun contact(
        role: String,
        optedOut: Boolean = false,
        carrier: Boolean = false,
        blocked: Boolean? = false,
        canOpen: Boolean = true,
        canOptIn: Boolean = true,
    ) =
        contactActions(
            ContactActionsInput(
                canOpen = canOpen, optedOut = optedOut, carrierEnforced = carrier, blocked = blocked,
                canWrite = viewer(role).canWrite, canDelete = viewer(role).canDelete,
                canExport = MemberRole.has(role, Capability.CONTACTS_BULK),
                canOptIn = canOptIn,
            ),
        ).visibleIds()

    @Test
    fun `a contact offers open, text, call, copy, then block, opt out and delete last`() {
        assertEquals(
            listOf("open", "text", "call", "block", "opt-out", "delete"),
            contact(MemberRole.OWNER),
        )
        assertEquals(
            listOf("open", "text", "call", "block", "opt-out"),
            contact(MemberRole.MEMBER),
        )
        assertEquals(listOf("open"), contact(MemberRole.READ_ONLY))
    }

    @Test
    fun `a contact's own screen offers what its header does not`() {
        assertEquals(
            listOf("export", "block", "opt-out", "delete", "erase"),
            contact(MemberRole.OWNER, canOpen = false),
        )
        assertEquals(listOf("block", "opt-out"), contact(MemberRole.MEMBER, canOpen = false))
    }

    @Test
    fun `only somebody who may text the contact is offered to allow texts again`() {
        assertTrue("opt-in" in contact(MemberRole.MEMBER, optedOut = true))
        assertFalse("opt-in" in contact(MemberRole.MEMBER, optedOut = true, canOptIn = false))
    }

    @Test
    fun `a contact opted out by a carrier STOP can only be told, never re-opted in`() {
        assertEquals(
            listOf("open", "block", "carrier-stop", "delete"),
            contact(MemberRole.OWNER, optedOut = true, carrier = true),
        )
        assertEquals(
            listOf("open", "block", "opt-in", "delete"),
            contact(MemberRole.OWNER, optedOut = true, carrier = false),
        )
        assertFalse("block" in contact(MemberRole.OWNER, blocked = null) || "unblock" in contact(MemberRole.OWNER, blocked = null))
    }

    @Test
    fun `a scheduled text offers open then cancel in the destructive group`() {
        assertEquals(listOf("open", "cancel"), scheduledActions().visibleIds())
        assertTrue(scheduledActions().last().destructive)
    }

    @Test
    fun `every label key in every list exists in both languages`() {
        val lists = conversation(MemberRole.OWNER, optOut = OptOutState(true, true)) +
            conversation(MemberRole.OWNER, urgent = true, waiting = true, followed = true) +
            conversation(MemberRole.OWNER, hasReminder = true, muted = true, blocked = true, spam = true) +
            conversation(MemberRole.OWNER, hears = false) +
            messageActions(message(), viewer(MemberRole.OWNER), "usr_1") +
            messageActions(message(direction = MessageDirection.NOTE, status = null), viewer(MemberRole.OWNER), "usr_1") +
            callActions(CallActionsInput(true, true, "+1", true, true, canWrite = true)) +
            callActions(CallActionsInput(true, true, "+1", true, true, canWrite = true, blocked = true)) +
            taskActions(TaskActionsInput(false, true, true, true, true, hasDue = true, canAssign = true, confirmed = false, following = false, canLink = true, canRemoveCustomer = true)) +
            contactActions(ContactActionsInput(true, false, false, false, true, true, canExport = true)) +
            scheduledActions()
        val everything = lists + lists.flatMap { it.inside }
        val keys = everything.map { it.labelKey } + everything.flatMap { it.submenu }.mapNotNull { it.labelKey }
        for (locale in listOf("en", MessageLocale.FR_CA)) {
            for (key in keys.toSet()) {
                val text = AppStrings.translate(locale, key)
                assertTrue("$locale $key", text.isNotBlank() && text != key)
            }
        }
    }

    @Test
    fun `the group order is primary, state, alerts, attachments, danger`() {
        assertEquals(
            listOf(
                ActionGroup.PRIMARY, ActionGroup.STATE, ActionGroup.ALERTS,
                ActionGroup.ATTACHMENTS, ActionGroup.DANGER,
            ),
            ActionGroup.entries,
        )
        val shuffled = listOf(
            RecordAction("d", "recordMenu.open", ActionGroup.DANGER),
            RecordAction("p", "recordMenu.open", ActionGroup.PRIMARY),
            RecordAction("s", "recordMenu.open", ActionGroup.STATE),
        )
        assertEquals(listOf("p", "s", "d"), shuffled.visibleIds())
    }
}
