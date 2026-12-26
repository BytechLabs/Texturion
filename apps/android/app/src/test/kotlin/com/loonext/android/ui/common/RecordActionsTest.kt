package com.loonext.android.ui.common

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MessageTaskLink
import com.loonext.android.features.thread.SheetBlock
import com.loonext.android.features.thread.conversationSheetBlocks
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
        deferred: Boolean = false,
        muted: Boolean = false,
        blocked: Boolean? = false,
        optOut: OptOutState? = OptOutState(optedOut = false, carrierEnforced = false),
        surface: ConversationSurface = ConversationSurface(
            canOpen = false, hasCatchUp = true,
        ),
    ) = conversationActions(
        ConversationActionsInput(
            unread = unread, closed = closed, waiting = waiting, urgent = urgent, pinned = false, deferred = deferred,
            muted = muted, followed = false, spam = false, blocked = blocked, optOut = optOut,
            viewer = viewer(role), hasMembers = true, surface = surface,
        ),
    )

    @Test
    fun `an owner's conversation list is the web order, destructive last`() {
        assertEquals(
            listOf(
                "mark-unread", "catch-up", "assign", "close", "wait", "pin", "snooze", "follow-up",
                "mute", "follow",
                "spam", "block", "delete", "opt-out",
            ),
            conversation(MemberRole.OWNER).visibleIds(),
        )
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
                "open", "mark-unread", "assign", "close", "wait", "pin", "snooze", "follow-up",
                "mute", "follow", "spam", "delete",
            ),
            ids,
        )
    }

    @Test
    fun `a member keeps the state actions but not delete, and a read-only viewer loses the writes`() {
        val member = conversation(MemberRole.MEMBER).visibleIds()
        assertFalse("delete" in member)
        assertTrue("close" in member && "spam" in member && "block" in member)

        val readOnly = conversation(MemberRole.READ_ONLY).visibleIds()
        for (write in listOf("assign", "close", "wait", "pin", "spam", "block", "delete")) {
            assertFalse("$write for read-only", write in readOnly)
        }
        // What reaches only me stays: nobody else's inbox changes when I snooze.
        assertTrue("snooze" in readOnly && "mute" in readOnly && "follow" in readOnly)
    }

    @Test
    fun `states swap their verb and a deferred thread offers only the way back`() {
        val ids = conversation(MemberRole.OWNER, unread = true, closed = true, deferred = true, muted = true).visibleIds()
        assertTrue("mark-read" in ids && "mark-unread" !in ids)
        assertTrue("reopen" in ids && "close" !in ids && "wait" !in ids)
        val waiting = conversation(MemberRole.OWNER, waiting = true).visibleIds()
        assertTrue("stop-waiting" in waiting && "close" in waiting && "wait" !in waiting)
        assertTrue("not-urgent" in conversation(MemberRole.OWNER, urgent = true).visibleIds() && "not-urgent" !in waiting)
        assertTrue("unsnooze" in ids && "snooze" !in ids && "follow-up" !in ids)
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
    }

    @Test
    fun `the thread sheet draws every action of the list exactly once, in the list's order`() {
        for (role in roles) {
            val actions = conversation(role)
            val drawn = conversationSheetBlocks(actions).flatMap { block ->
                when (block) {
                    is SheetBlock.Rows -> block.actions.map { it.id }
                    SheetBlock.Deferral ->
                        listOf("snooze", "unsnooze", "follow-up").filter { it in actions.visibleIds() }
                }
            }
            assertEquals("role $role", actions.visibleIds(), drawn)
        }
    }

    @Test
    fun `the thread sheet breaks a card at every group and keeps destructive rows last`() {
        val blocks = conversationSheetBlocks(conversation(MemberRole.OWNER))
        val last = blocks.last() as SheetBlock.Rows
        assertEquals(listOf("spam", "block", "delete", "opt-out"), last.actions.map { it.id })
        assertTrue(blocks.first() is SheetBlock.Rows)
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
            listOf("make-task", "done", "copy-text", "pin", "delete"),
            messageActions(message(), viewer(MemberRole.OWNER), "usr_1").visibleIds(),
        )
        assertEquals(
            listOf("make-task", "done", "copy-text", "pin"),
            messageActions(message(), viewer(MemberRole.MEMBER), "usr_1").visibleIds(),
        )
        assertEquals(
            listOf("make-task", "done", "copy-text", "pin"),
            messageActions(message(), viewer(MemberRole.READ_ONLY), "usr_1").visibleIds(),
        )
    }

    @Test
    fun `making a task comes first, and what never arrived can only be sent again`() {
        val failed = message(status = MessageStatus.FAILED).copy(telnyx_message_id = null, error_code = "internal")
        assertEquals(
            listOf("retry", "copy-text", "pin", "delete"),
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
        fun list(role: String, voicemail: Boolean) = callActions(
            CallActionsInput(
                hasConversation = true, hasContact = true, callerE164 = "+14165550100",
                hasVoicemail = voicemail, canDelete = viewer(role).canDelete,
            ),
        ).visibleIds()
        assertEquals(
            listOf("call-back", "text", "contact", "delete-voicemail", "delete-call"),
            list(MemberRole.OWNER, voicemail = true),
        )
        assertEquals(listOf("call-back", "text", "contact", "delete-call"), list(MemberRole.OWNER, voicemail = false))
        assertEquals(listOf("call-back", "text", "contact"), list(MemberRole.MEMBER, voicemail = true))
        assertEquals(listOf("call-back", "text", "contact"), list(MemberRole.READ_ONLY, voicemail = true))
    }

    @Test
    fun `a caller can be blocked and unblocked by someone who may, where there is a number`() {
        fun list(number: String?, blocked: Boolean, canBlock: Boolean = true) = callActions(
            CallActionsInput(
                hasConversation = false, hasContact = false, callerE164 = number,
                hasVoicemail = false, canDelete = true, canBlock = canBlock, blocked = blocked,
            ),
        ).visibleIds()
        val number = "+14165550100"
        assertEquals(listOf("call-back", "text", "add-contact", "block", "delete-call"), list(number, blocked = false))
        assertEquals(listOf("call-back", "text", "add-contact", "unblock", "delete-call"), list(number, blocked = true))
        assertFalse("block" in list(number, blocked = false, canBlock = false))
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
                canBlock = viewer(role).canWrite, canDelete = viewer(role).canDelete,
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
        assertEquals(listOf("open", "text", "call", "opt-out"), contact(MemberRole.READ_ONLY))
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
            listOf("open", "text", "call", "block", "carrier-stop", "delete"),
            contact(MemberRole.OWNER, optedOut = true, carrier = true),
        )
        assertEquals(
            listOf("open", "text", "call", "block", "opt-in", "delete"),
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
        val everything = conversation(MemberRole.OWNER, optOut = OptOutState(true, true)) +
            conversation(MemberRole.OWNER) +
            messageActions(message(), viewer(MemberRole.OWNER), "usr_1") +
            messageActions(message(direction = MessageDirection.NOTE, status = null), viewer(MemberRole.OWNER), "usr_1") +
            callActions(CallActionsInput(true, true, "+1", true, true, canBlock = true)) +
            callActions(CallActionsInput(true, true, "+1", true, true, canBlock = true, blocked = true)) +
            taskActions(TaskActionsInput(false, true, true, true, true, hasDue = true, confirmed = false, following = false, canLink = true, canRemoveCustomer = true)) +
            contactActions(ContactActionsInput(true, false, false, false, true, true, canExport = true)) +
            scheduledActions()
        val keys = everything.map { it.labelKey } +
            everything.flatMap { it.submenu }.mapNotNull { it.labelKey } +
            MUTE_CHOICES.mapNotNull { it.labelKey }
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
