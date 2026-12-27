package com.loonext.android.features.settings

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.TrashCallDetail
import com.loonext.android.core.model.TrashConversationDetail
import com.loonext.android.core.model.TrashFileDetail
import com.loonext.android.core.model.TrashItem
import com.loonext.android.core.model.TrashLinkedTask
import com.loonext.android.core.model.TrashMessageDetail
import com.loonext.android.core.model.TrashTaskDetail
import com.loonext.android.core.model.TrashVoicemailDetail
import java.time.Instant
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** #735: the Trash row's words and arithmetic, the same as web's trash-row. */
class TrashLogicTest {
    private val en: Say = { key, vars -> AppStrings.translate(MessageLocale.EN, key, vars) }
    private val fr: Say = { key, vars -> AppStrings.translate(MessageLocale.FR_CA, key, vars) }
    private val now = Instant.parse("2026-11-10T12:00:00Z")

    private fun item(kind: String, id: String = "x1", build: (TrashItem) -> TrashItem = { it }) = build(
        TrashItem(id = id, kind = kind, deleted_at = "2026-11-09T12:00:00Z", purge_after = "2026-12-09T12:00:00Z"),
    )

    @Test
    fun `days left rounds up and never says a day when less than a day remains`() {
        assertEquals(0, trashDaysLeft("2026-11-11T11:59:59Z", now))
        assertEquals(1, trashDaysLeft("2026-11-11T12:00:00Z", now))
        assertEquals(2, trashDaysLeft("2026-11-11T12:00:01Z", now))
        assertEquals(30, trashDaysLeft("2026-12-10T12:00:00Z", now))
        assertEquals(0, trashDaysLeft("not a date", now))
        assertEquals(0, trashDaysLeft("2026-11-01T12:00:00Z", now))
    }

    @Test
    fun `days left label picks today, one and many`() {
        assertEquals("Erased within a day", trashDaysLeftLabel("2026-11-10T20:00:00Z", en, now))
        assertEquals("1 day left", trashDaysLeftLabel("2026-11-11T12:00:00Z", en, now))
        assertEquals("30 days left", trashDaysLeftLabel("2026-12-10T12:00:00Z", en, now))
        assertEquals("30 jours restants", trashDaysLeftLabel("2026-12-10T12:00:00Z", fr, now))
    }

    @Test
    fun `kind label tells a note from a message`() {
        assertEquals("Conversation", trashKindLabel(item("conversation"), en))
        assertEquals("Message", trashKindLabel(item("message") { it.copy(message = TrashMessageDetail(direction = "inbound")) }, en))
        assertEquals("Note", trashKindLabel(item("message") { it.copy(message = TrashMessageDetail(direction = "note")) }, en))
        assertEquals("Call", trashKindLabel(item("call"), en))
        assertEquals("Message vocal", trashKindLabel(item("voicemail"), fr))
    }

    private fun file(detail: TrashFileDetail?) = item("file") { it.copy(file = detail) }

    @Test
    fun `a photo is shown by its customer, and never by its file name`() {
        val named = TrashFileDetail(
            contact_name = "Dana",
            contact_phone = "+14165550134",
            file_name = "IMG_4021.jpg",
            content_type = "image/jpeg",
        )
        assertEquals("Photo", trashKindLabel(file(named), en))
        assertEquals("Dana", trashWhoLabel(file(named), en))
        assertEquals("Photo", trashDetailLabel(file(named), en))
        assertEquals("(416) 555-0134", trashWhoLabel(file(named.copy(contact_name = null)), en))
        val alone = file(TrashFileDetail(file_name = "IMG_4021.jpg", content_type = "image/jpeg"))
        assertEquals("IMG_4021.jpg", trashWhoLabel(alone, en))
        assertEquals("Photo", trashDetailLabel(alone, en))
        val bare = file(TrashFileDetail(content_type = "image/jpeg"))
        assertEquals("Photo", trashWhoLabel(bare, en))
        assertEquals("", trashDetailLabel(bare, en))
    }

    @Test
    fun `any other file says its name under the customer`() {
        val named = TrashFileDetail(contact_name = "Dana", file_name = "quote.pdf", content_type = "application/pdf")
        assertEquals("File", trashKindLabel(file(named), en))
        assertEquals("Dana", trashWhoLabel(file(named), en))
        assertEquals("quote.pdf", trashDetailLabel(file(named), en))
        assertEquals("File", trashDetailLabel(file(named.copy(file_name = null)), en))
        assertEquals("quote.pdf", trashWhoLabel(file(named.copy(contact_name = null)), en))
        assertEquals("", trashDetailLabel(file(named.copy(contact_name = null)), en))
        assertEquals("File", trashWhoLabel(file(null), en))
        assertEquals("", trashDetailLabel(file(null), en))
    }

    @Test
    fun `a task goes by its title, and by its number when there is no title`() {
        val task = TrashLinkedTask("t1", 7, trashed = true, title = "Replace the tap")
        assertEquals("Includes the task \u201CReplace the tap\u201D", trashTaskLabel(task, en))
        assertEquals("Linked to the task \u201CReplace the tap\u201D", trashTaskLabel(task.copy(trashed = false), en))
        assertEquals("Includes task #7", trashTaskLabel(task.copy(title = null), en))
        assertEquals("Linked task #7", trashTaskLabel(task.copy(trashed = false, title = null), en))
    }

    @Test
    fun `a deleted task is itself, with its customer and the later ones under it`() {
        fun task(later: Int, name: String? = "Dana") = item("task") {
            it.copy(task = TrashTaskDetail(contact_name = name, title = "Replace the tap", later = later))
        }
        assertEquals("Task", trashKindLabel(task(0), en))
        assertEquals("Replace the tap", trashWhoLabel(task(0), en))
        assertEquals("Dana", trashDetailLabel(task(0), en))
        assertEquals("", trashDetailLabel(task(0, name = null), en))
        assertEquals(null, trashLaterLine(task(0), en))
        assertEquals("Includes the one after it", trashLaterLine(task(1), en))
        assertEquals("Includes the 3 after it", trashLaterLine(task(3), en))
        assertEquals("The task \u201CReplace the tap\u201D can't be brought back.", trashPurgeLabel(task(0), en))
    }

    @Test
    fun `two deleted tasks of one name are told apart by their time`() {
        val now = ZonedDateTime.parse("2026-12-22T10:00:00-05:00[America/New_York]")
        fun line(task: TrashTaskDetail, locale: String = "en") =
            trashTimeLine(item("task") { it.copy(task = task) }, now, locale)?.replace(Regex("""\s+"""), " ")
        val booked = TrashTaskDetail(title = "Replace the tap", scheduled_at = "2026-12-26T15:00:00Z")
        assertEquals("Booked Sat 10 AM", line(booked)?.removeSuffix(" EST"))
        assertEquals("Was booked Dec 19, 10 AM", line(booked.copy(scheduled_at = "2026-12-19T15:00:00Z"))?.removeSuffix(" EST"))
        assertEquals("Due tomorrow", line(TrashTaskDetail(due_on = "2026-12-23")))
        assertEquals("Was due Dec 19", line(TrashTaskDetail(due_on = "2026-12-19")))
        assertEquals(null, line(TrashTaskDetail(title = "Replace the tap")))
        assertEquals(null, trashTimeLine(item("call") { it }, now, "en"))
    }

    @Test
    fun `delete forever says only what is true of what is erased`() {
        fun message(direction: String) =
            item("message") { it.copy(message = TrashMessageDetail(contact_name = "Dana", direction = direction)) }
        assertEquals("This message from Dana can't be brought back.", trashPurgeLabel(message("inbound"), en))
        assertEquals("This message to Dana can't be brought back.", trashPurgeLabel(message("outbound"), en))
        assertEquals("This note about Dana can't be brought back.", trashPurgeLabel(message("note"), en))
        assertEquals(
            "This call with (416) 555-0134 can't be brought back.",
            trashPurgeLabel(item("call") { it.copy(call = TrashCallDetail(contact_phone = "+14165550134")) }, en),
        )
        assertEquals("This can't be brought back.", trashPurgeLabel(item("conversation"), en))
        val photo = TrashFileDetail(contact_name = "Dana", file_name = "IMG_4021.jpg", content_type = "image/jpeg")
        assertEquals("This photo can't be brought back.", trashPurgeLabel(file(photo), en))
        assertEquals(
            "The file \u201Cquote.pdf\u201D can't be brought back.",
            trashPurgeLabel(file(photo.copy(file_name = "quote.pdf", content_type = "application/pdf")), en),
        )
    }

    @Test
    fun `who is the name, then the number, then unknown`() {
        val named = item("conversation") { it.copy(conversation = TrashConversationDetail(contact_name = " Dana ", contact_phone = "+14165550134")) }
        val numbered = item("conversation") { it.copy(conversation = TrashConversationDetail(contact_name = "  ", contact_phone = "+14165550134")) }
        val neither = item("conversation") { it.copy(conversation = TrashConversationDetail()) }
        assertEquals("Dana", trashWhoLabel(named, en))
        assertEquals("(416) 555-0134", trashWhoLabel(numbered, en))
        assertEquals("Unknown contact", trashWhoLabel(neither, en))
    }

    @Test
    fun `detail line says what is inside`() {
        assertEquals("1 message", trashDetailLabel(item("conversation") { it.copy(conversation = TrashConversationDetail(message_count = 1)) }, en))
        assertEquals("12 messages", trashDetailLabel(item("conversation") { it.copy(conversation = TrashConversationDetail(message_count = 12)) }, en))
        assertEquals("“See you”", trashDetailLabel(item("message") { it.copy(message = TrashMessageDetail(snippet = " See you ")) }, en))
        assertEquals("No text", trashDetailLabel(item("message") { it.copy(message = TrashMessageDetail(snippet = null)) }, en))
        assertEquals("Missed", trashDetailLabel(item("call") { it.copy(call = TrashCallDetail(outcome = "missed")) }, en))
        assertEquals(
            "Answered. Includes a voicemail",
            trashDetailLabel(item("call") { it.copy(call = TrashCallDetail(outcome = "answered", has_voicemail = true)) }, en),
        )
        assertEquals(
            "Went to voicemail",
            trashDetailLabel(item("call") { it.copy(call = TrashCallDetail(outcome = "voicemail", has_voicemail = true)) }, en),
        )
        assertEquals("Voicemail, 42 sec", trashDetailLabel(item("voicemail") { it.copy(voicemail = TrashVoicemailDetail(voicemail_seconds = 42)) }, en))
        assertEquals("Voicemail", trashDetailLabel(item("voicemail") { it.copy(voicemail = TrashVoicemailDetail()) }, en))
    }

    @Test
    fun `deleted line names you or a colleague, and nobody when the server doesn't know`() {
        val mine = item("call") { it.copy(deleted_by_user_id = "me") }
        val theirs = item("call") { it.copy(deleted_by_user_id = "other") }
        val names = mapOf("other" to "Sam Okafor")
        assertEquals("Deleted 3:42 PM by you", trashDeletedLine(mine, "me", names, "3:42 PM", en))
        assertEquals("Deleted 3:42 PM by Sam Okafor", trashDeletedLine(theirs, "me", names, "3:42 PM", en))
        assertEquals("Deleted 3:42 PM by someone", trashDeletedLine(theirs, "me", emptyMap(), "3:42 PM", en))
        assertEquals("Deleted 3:42 PM", trashDeletedLine(item("call"), "me", names, "3:42 PM", en))
    }

    @Test
    fun `a label is a number to copy only when it is the customer's number`() {
        val numbered = item("call") { it.copy(call = TrashCallDetail(contact_phone = "+14165550134")) }
        assertEquals("+14165550134", trashNumberIn("(416) 555-0134", numbered))
        assertEquals(null, trashNumberIn("Missed", numbered))
        val file = item("file") { it.copy(file = TrashFileDetail(contact_phone = "+14165550134", file_name = "quote.pdf")) }
        assertEquals("+14165550134", trashNumberIn(trashWhoLabel(file, en), file))
        assertEquals(null, trashNumberIn(trashDetailLabel(file, en), file))
    }

    @Test
    fun `a call and its voicemail are two rows`() {
        assertTrue(trashKey(item("call", "c1")) != trashKey(item("voicemail", "c1")))
    }

    @Test
    fun `every trash key is in both languages`() {
        val keys = AppStrings.en.keys.filter { it.startsWith("trash.") }
        assertTrue(keys.size > 30)
        assertEquals(keys.toSet(), AppStrings.frCA.keys.filter { it.startsWith("trash.") }.toSet())
    }
}
