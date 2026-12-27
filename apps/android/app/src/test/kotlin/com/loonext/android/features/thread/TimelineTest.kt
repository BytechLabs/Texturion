package com.loonext.android.features.thread

import com.loonext.android.core.model.ConversationEvent
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import java.time.LocalDate
import java.time.ZoneOffset
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test

/** Timeline assembly: interleave, filters, pending rows, day dividers. */
class TimelineTest {

    private val zone = ZoneOffset.UTC
    private val today = LocalDate.parse("2026-07-15")

    private fun message(
        id: String,
        at: String,
        direction: String = MessageDirection.INBOUND,
    ) = Message(
        id = id,
        conversation_id = "c1",
        direction = direction,
        body = "body $id",
        status = if (direction == MessageDirection.NOTE) null else MessageStatus.RECEIVED,
        created_at = at,
    )

    private fun event(id: String, at: String, type: String = "status_changed") =
        ConversationEvent(
            id = id,
            conversation_id = "c1",
            actor_user_id = "u1",
            type = type,
            payload = buildJsonObject { put("to", "closed") },
            created_at = at,
        )

    @Test
    fun `reaction folds onto its loaded target and a removal clears it`() {
        val target = message("outbound", "2026-07-15T10:00:00Z", MessageDirection.OUTBOUND)
        val reaction = message("reaction", "2026-07-15T11:00:00Z").copy(
            reaction_to_message_id = target.id,
            reaction_emoji = "👍",
        )
        val removal = reaction.copy(id = "remove", created_at = "2026-07-15T12:00:00Z", reaction_removed = true)

        assertEquals(listOf(reaction) to emptyMap<String, String>(), foldTapbacks(listOf(reaction)))
        assertEquals(listOf(target) to mapOf(target.id to "👍"), foldTapbacks(listOf(reaction, target)))
        assertEquals(listOf(target) to emptyMap<String, String>(), foldTapbacks(listOf(removal, reaction, target)))
    }

    private fun timeline(
        messages: List<Message>,
        events: List<ConversationEvent> = emptyList(),
        pending: List<PendingSend> = emptyList(),
        allMessagesLoaded: Boolean = true,
        awayFromNewest: Boolean = false,
    ) = buildTimeline(messages, events, pending, allMessagesLoaded, zone, today, awayFromNewest = awayFromNewest)

    private fun call(id: String, at: String, vararg payload: Pair<String, String>) =
        event(id, at, type = "call_completed").copy(payload = JsonObject(payload.associate { (key, value) -> key to JsonPrimitive(value) }))

    @Test
    fun `texts and calls interleave newest-first, under the time the talk began`() {
        val rows = timeline(
            messages = listOf(message("m2", "2026-07-15T10:40:00Z"), message("m1", "2026-07-15T10:00:00Z")),
            events = listOf(call("e1", "2026-07-15T10:20:00Z")),
        )
        assertEquals(listOf("m:m2", "e:e1", "m:m1", "t:m:m1"), rows.map { it.key })
        assertNull(rows.filterIsInstance<TimelineItem.EventItem>().single().time)
    }

    @Test
    fun `pending sends render newest (bottom of a reversed list)`() {
        val rows = timeline(
            messages = listOf(message("m1", "2026-07-15T10:00:00Z")),
            pending = listOf(PendingSend("p1", "hi", 0, "2026-07-15T12:00:00Z", "k1")),
        )
        assertEquals("p:p1", rows.first().key)
    }

    @Test
    fun `a heading says the day and the time`() {
        val rows = timeline(messages = listOf(message("m2", "2026-07-15T09:00:00Z"), message("m1", "2026-07-14T09:00:00Z")))
        assertEquals(listOf("m:m2", "t:m:m2", "m:m1", "t:m:m1"), rows.map { it.key })
        val labels = rows.filterIsInstance<TimelineItem.TimeHeading>().map { it.label.replace('\u202f', ' ') }
        assertEquals(listOf("Today 9:00 AM", "Yesterday 9:00 AM"), labels)
    }

    @Test
    fun `a new heading starts after an hour of silence, and not before`() {
        fun headings(vararg times: String) =
            timeline(times.map { message("m$it", "2026-07-15T${it}Z") }.asReversed()).count { it is TimelineItem.TimeHeading }
        assertEquals(1, headings("10:00:00", "10:59:59"))
        assertEquals(2, headings("10:00:00", "11:00:00"))
    }

    @Test
    fun `a call after a silence says the time itself`() {
        val rows = timeline(
            messages = listOf(message("m1", "2026-07-15T08:00:00Z")),
            events = listOf(call("e1", "2026-07-15T12:00:00Z")),
        )
        assertEquals(listOf("e:e1", "m:m1", "t:m:m1"), rows.map { it.key })
        assertEquals("Today 12:00 PM", (rows.first() as TimelineItem.EventItem).time?.replace('\u202f', ' '))
    }

    @Test
    fun `the name is due again when somebody else writes, or the automation does`() {
        fun ours(id: String, at: String, by: String, automation: String? = null) =
            message(id, at, MessageDirection.OUTBOUND).copy(sent_by_user_id = by, automated = automation != null, automation = automation)
        val rows = timeline(
            listOf(
                ours("m1", "2026-07-15T10:00:00Z", "u1"),
                ours("m2", "2026-07-15T10:01:00Z", "u1"),
                ours("m3", "2026-07-15T10:02:00Z", "u2"),
                ours("m4", "2026-07-15T10:03:00Z", "u2", automation = "away_reply"),
                ours("m5", "2026-07-15T10:20:00Z", "u2"),
            ).asReversed(),
        )
        val opens = rows.filterIsInstance<TimelineItem.MessageItem>().associate { it.message.id to it.opensRun }
        assertEquals(mapOf("m1" to true, "m2" to false, "m3" to true, "m4" to true, "m5" to true), opens.toSortedMap())
    }

    @Test
    fun `an automation that asks one thing after another is named once`() {
        fun asked(id: String, at: String) = message(id, at, MessageDirection.OUTBOUND)
            .copy(sent_by_user_id = "u1", automated = true, automation = "front_desk")
        val rows = timeline(
            listOf(
                asked("m1", "2026-07-15T10:00:00Z"),
                message("m2", "2026-07-15T10:05:00Z"),
                asked("m3", "2026-07-15T10:06:00Z"),
                message("m4", "2026-07-15T10:20:00Z", MessageDirection.OUTBOUND).copy(sent_by_user_id = "u1"),
                asked("m5", "2026-07-15T10:21:00Z"),
                asked("m6", "2026-07-15T14:00:00Z"),
            ).asReversed(),
        )
        val opens = rows.filterIsInstance<TimelineItem.MessageItem>().associate { it.message.id to it.opensRun }
        assertEquals(mapOf("m1" to true, "m2" to true, "m3" to false, "m4" to true, "m5" to true, "m6" to true), opens.toSortedMap())
        assertEquals(listOf("m4"), rows.filterIsInstance<TimelineItem.MessageItem>().filter { it.followsAutomation }.map { it.message.id })
    }

    @Test
    fun `only the calls sit among the texts, and a voicemail's call once`() {
        val quiet = listOf("assigned", "status_changed", "quote_sent", "payment_paid", "note_attachment_added")
            .map { event("e-$it", "2026-07-15T10:00:00Z", type = it) }
        assertEquals(emptyList<ConversationEvent>(), eventsAmongTexts(quiet))
        val missed = call("e1", "2026-07-15T10:00:00Z", "call_session_id" to "s1", "outcome" to "voicemail")
        val voicemail = call("e2", "2026-07-15T10:00:20Z", "call_session_id" to "s1", "kind" to "voicemail")
        assertEquals(listOf(voicemail), eventsAmongTexts(listOf(missed, voicemail)))
        assertEquals("until the voicemail is written", listOf(missed), eventsAmongTexts(listOf(missed)))
        assertEquals("what is among the texts is not told again", listOf(quiet[0]), whatHappened(listOf(voicemail, missed, quiet[0], quiet[4])))
    }

    @Test
    fun `an anchored window leaves out calls newer than its newest text`() {
        val rows = timeline(
            messages = listOf(message("m1", "2026-07-15T10:00:00Z")),
            events = listOf(call("newer", "2026-07-20T10:00:00Z"), call("inside", "2026-07-15T09:30:00Z")),
            awayFromNewest = true,
        )
        assertFalse(rows.any { it.key == "e:newer" })
        assertTrue(rows.any { it.key == "e:inside" })
    }

    @Test
    fun `calls older than the loaded texts stay hidden`() {
        fun rows(loaded: Boolean) = timeline(
            messages = listOf(message("m1", "2026-07-15T10:00:00Z")),
            events = listOf(call("e0", "2026-07-10T10:00:00Z")),
            allMessagesLoaded = loaded,
        )
        assertFalse(rows(loaded = false).any { it.key == "e:e0" })
        assertTrue(rows(loaded = true).any { it.key == "e:e0" })
    }

    @Test
    fun `event lines resolve actors, statuses, and unknown types safely`() {
        val names = mapOf("u1" to "Dana")
        assertEquals(
            "Dana moved this to Closed",
            eventLine(event("e1", "2026-07-15T00:00:00Z"), names, "Sam"),
        )
        val unknown = ConversationEvent(
            id = "e2",
            conversation_id = "c1",
            actor_user_id = null,
            type = "brand_new_event_type",
            payload = buildJsonObject {},
            created_at = "2026-07-15T00:00:00Z",
        )
        assertEquals("Brand new event type", eventLine(unknown, names, "Sam"))
    }

    // ---------------------------------------------------------------------
    // #273 — one call event, six readings. Every shape that was not a
    // voicemail used to collapse to "Call with X ended", so an outbound call,
    // a missed call and a transfer were indistinguishable on the phone while
    // web showed all three. Same table as the iOS twin and web.
    //
    // The durations read "4m 32s", not "4:32" as #273's examples say: all three
    // formatCallDuration implementations agree on the m/s form, so the issue's
    // quoted web strings were illustrative rather than literal.
    // ---------------------------------------------------------------------

    private fun callEvent(payload: Map<String, String>): ConversationEvent =
        ConversationEvent(
            id = "call-1",
            conversation_id = "c1",
            actor_user_id = null,
            type = "call_completed",
            payload = buildJsonObject { payload.forEach { (k, v) -> put(k, v) } },
            created_at = "2026-07-15T00:00:00Z",
        )

    private fun callLine(payload: Map<String, String>): String =
        eventLine(callEvent(payload), mapOf("u1" to "Sam", "u2" to "Alex"), "Dana")

    @Test
    fun `an outbound call speaks from the crew side, with its length`() {
        assertEquals(
            "You called, 4m 32s",
            callLine(mapOf("direction" to "outbound", "outcome" to "answered", "forward_seconds" to "272")),
        )
        assertEquals(
            "You called",
            callLine(mapOf("direction" to "outbound", "outcome" to "answered")),
        )
        assertEquals(
            "Called, no answer",
            callLine(mapOf("direction" to "outbound", "outcome" to "missed")),
        )
    }

    @Test
    fun `a transfer names who handed the call to whom`() {
        assertEquals(
            "Sam transferred the call to Alex",
            callLine(mapOf("kind" to "transferred", "from_user_id" to "u1", "to_user_id" to "u2")),
        )
        // An unresolvable sender still names the recipient rather than going
        // generic — the useful half of the sentence survives.
        assertEquals(
            "Call transferred to Alex",
            callLine(mapOf("kind" to "transferred", "to_user_id" to "u2")),
        )
        assertEquals("Call transferred", callLine(mapOf("kind" to "transferred")))
    }

    @Test
    fun `an inbound call reports its outcome`() {
        assertEquals(
            "Call answered, 4m 32s",
            callLine(mapOf("direction" to "inbound", "outcome" to "answered", "forward_seconds" to "272")),
        )
        assertEquals("Call answered", callLine(mapOf("direction" to "inbound", "outcome" to "answered")))
        assertEquals("Missed call", callLine(mapOf("direction" to "inbound", "outcome" to "missed")))
        assertEquals(
            "Call went to voicemail",
            callLine(mapOf("direction" to "inbound", "outcome" to "voicemail")),
        )
    }

    @Test
    fun `an answered call uses French duration units in the thread`() {
        val event = callEvent(
            mapOf("direction" to "inbound", "outcome" to "answered", "forward_seconds" to "66"),
        )
        assertEquals("Appel répondu, 1 min 6 s", eventLine(event, emptyMap(), "Dana", "fr-CA"))
    }

    @Test
    fun `a voicemail carries the MESSAGE length, not the call outcome`() {
        // Branch order is the point: a voicemail also has outcome=voicemail, so
        // testing outcome first would swallow the message duration.
        assertEquals(
            "Left a voicemail, 45s",
            callLine(mapOf("kind" to "voicemail", "outcome" to "voicemail", "voicemail_seconds" to "45")),
        )
        assertEquals(
            "Left a voicemail",
            callLine(mapOf("kind" to "voicemail", "outcome" to "voicemail")),
        )
    }

    @Test
    fun `an outbound transfer is read as a transfer, not as an outbound call`() {
        // The other ordering trap: a transferred call still carries a direction.
        assertEquals(
            "Sam transferred the call to Alex",
            callLine(
                mapOf(
                    "kind" to "transferred",
                    "direction" to "inbound",
                    "from_user_id" to "u1",
                    "to_user_id" to "u2",
                ),
            ),
        )
    }

    @Test
    fun `a bare payload never reads as the old catch-all`() {
        // "Call with Dana ended" was the bug. Anything is better than a line
        // that hides the outcome, and "Call answered" is the honest default for
        // an inbound call the server told us completed.
        val line = callLine(emptyMap())
        assertEquals("Call answered", line)
        assertFalse(line.contains("ended"))
    }

    // ---------------------------------------------------------------------
    // #272 — the audio row's caption. Extracted from the composable so the
    // failed wording is asserted rather than assumed, and so it stays
    // identical to the iOS twin.
    // ---------------------------------------------------------------------

    @Test
    fun `the audio row says what it is, and says when it cannot play`() {
        assertEquals("Audio message", audioRowCaption(false))
        assertEquals("Audio unavailable. Tap to retry.", audioRowCaption(true))
    }

    @Test
    fun `the failed caption tells the user what to DO about it`() {
        // The bug it replaces was silence: the icon flipped to pause, the bar
        // stayed at zero and nothing said the tap had failed or was retryable.
        val caption = audioRowCaption(true)
        assertTrue(caption.contains("unavailable"))
        assertTrue(caption.contains("retry"))
    }

    /**
     * #225: the quiet-hours line states a FACT, never an attestation.
     *
     * It used to read "confirmed sending during quiet hours". Once an admin can
     * switch the confirmation step off (#225 ask 5) the same event is written for
     * a send nobody was asked about, and the old wording would have put a
     * confirmation nobody gave into the customer's own audit trail. Web has
     * always said it this way; this is the parity assertion.
     */
    @Test
    fun `the quiet-hours line does not claim somebody confirmed`() {
        val asked = ConversationEvent(
            id = "e-quiet",
            conversation_id = "c1",
            actor_user_id = "u1",
            type = "quiet_hours_confirmed",
            payload = buildJsonObject {
                put("destination_local_hour", 23)
                put("confirmed", true)
            },
            created_at = "2026-07-15T00:00:00Z",
        )
        val line = eventLine(asked, mapOf("u1" to "Dana"), "Sam")
        assertEquals("Dana sent during this customer's quiet hours", line)
        assertFalse(line.contains("confirmed"))

        // The switched-off case renders identically — the event type is shared, so
        // the sentence has to be true for both readings of it.
        val notAsked = asked.copy(
            id = "e-quiet-2",
            payload = buildJsonObject {
                put("destination_local_hour", 2)
                put("confirmed", false)
            },
        )
        assertEquals(line, eventLine(notAsked, mapOf("u1" to "Dana"), "Sam"))
    }

    /* ---------------------------------------------------------------- */
    /* #465: which timeline lines go somewhere when tapped.              */
    /* ---------------------------------------------------------------- */

    private fun payloadEvent(type: String, key: String?, value: String?) =
        ConversationEvent(
            id = "e-target",
            conversation_id = "c1",
            actor_user_id = "u1",
            type = type,
            payload = buildJsonObject { if (key != null && value != null) put(key, value) },
            created_at = "2026-07-15T00:00:00Z",
        )

    @Test
    fun `task lines open their task`() {
        for (type in listOf(
            "task_created",
            "task_assigned",
            "task_due_set",
            "task_attachment_added",
            "task_attachment_removed",
        )) {
            assertEquals(
                "$type should open its task",
                EventTarget.OpenTask("t1"),
                eventTargetOf(payloadEvent(type, "task_id", "t1")),
            )
        }
    }

    @Test
    fun `a deleted task offers nothing to open`() {
        // The task it names no longer exists, so a tap would dead-end.
        assertNull(eventTargetOf(payloadEvent("task_deleted", "task_id", "t1")))
    }

    @Test
    fun `done and undone lines go to the message they quote`() {
        assertEquals(
            EventTarget.JumpToMessage("m1"),
            eventTargetOf(payloadEvent("message_done", "message_id", "m1")),
        )
        assertEquals(
            EventTarget.JumpToMessage("m1"),
            eventTargetOf(payloadEvent("message_undone", "message_id", "m1")),
        )
    }

    @Test
    fun `a line whose payload names no target stays inert`() {
        // A truncated or older payload must not produce a tap that goes nowhere.
        assertNull(eventTargetOf(payloadEvent("task_created", null, null)))
        assertNull(eventTargetOf(payloadEvent("message_done", null, null)))
    }

    @Test
    fun `lines that name no destination are never actionable`() {
        // Restraint is the point: an assignment or a tag change has nowhere to
        // go, and a false affordance is worse than a quiet line.
        for (type in listOf(
            "assigned",
            "tag_added",
            "tag_removed",
            "status_changed",
            "call_completed",
            "missed_call",
            "opted_out",
            "media_refused",
        )) {
            assertNull(
                "$type should not be tappable",
                eventTargetOf(payloadEvent(type, "task_id", "t1")),
            )
        }
    }

    private fun about(id: String, type: String, at: String, vararg payload: Pair<String, String?>) = ConversationEvent(
        id = id,
        conversation_id = "c1",
        type = type,
        payload = JsonObject(payload.associate { (key, value) -> key to JsonPrimitive(value) }),
        created_at = "2026-07-01T${at}Z",
    )

    @Test
    fun `what happened keeps the latest of each payment and quote, once something came of it`() {
        val opened = about("e0", "status_changed", "08:00:00", "to" to "open")
        val sent = about("e1", "quote_sent", "09:00:00", "quote_id" to "q1")
        val accepted = about("e2", "quote_accepted", "09:30:00", "quote_id" to "q1")
        val asked = about("e3", "payment_requested", "10:00:00", "payment_request_id" to "p1")
        val other = about("e4", "payment_requested", "10:30:00", "payment_request_id" to "p2")
        val paid = about("e5", "payment_paid", "11:00:00", "payment_request_id" to "p1")
        assertEquals(listOf(paid, accepted, opened), foldEvents(listOf(paid, other, asked, accepted, sent, opened)))
        val back = about("e6", "payment_requested", "12:00:00", "payment_request_id" to "p1")
            .let { it.copy(payload = JsonObject(it.payload.orEmpty() + ("reopened" to JsonPrimitive(true)))) }
        assertEquals(emptyList<ConversationEvent>(), foldEvents(listOf(back, paid, asked)))
        val old = about("e7", "payment_paid", "12:00:00")
        assertEquals("a line that names nothing stays", listOf(old, old), foldEvents(listOf(old, old)))
    }

    @Test
    fun `what happened keeps the latest of each task, and who has the conversation now`() {
        val made = about("e1", "task_created", "09:00:00", "task_id" to "t1")
        val given = about("e2", "task_assigned", "09:30:00", "task_id" to "t1", "to_user_id" to "u2")
        val nobodys = about("e3", "task_assigned", "09:40:00", "task_id" to "t1", "to_user_id" to null)
        val first = about("e4", "assigned", "10:00:00", "to" to "u1")
        val second = about("e5", "assigned", "11:00:00", "to" to "u2")
        val nobody = about("e6", "assigned", "12:00:00", "to" to null)
        assertEquals(listOf(second, given), foldEvents(listOf(second, first, given, made)))
        assertEquals(listOf(made), foldEvents(listOf(nobody, second, first, nobodys, given, made)))
        val done = about("e7", "message_done", "09:00:00", "message_id" to "m1")
        val undone = about("e8", "message_undone", "09:01:00", "message_id" to "m1")
        assertEquals("done and taken back", emptyList<ConversationEvent>(), foldEvents(listOf(undone, done)))
    }
}
