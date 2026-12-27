package com.loonext.android.features.contacts

import com.loonext.android.core.model.Call
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.Page
import com.loonext.android.features.calls.callOutcomeLabel
import com.loonext.android.features.calls.formatCallDuration
import com.loonext.android.features.calls.formatTimer
import com.loonext.android.features.calls.formatVoicemailLength
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private fun call(
    id: String = "c1",
    startedAt: String = "2026-07-15T12:00:00Z",
    outcome: String? = null,
    direction: String = "inbound",
    forwardSeconds: Int = 0,
    answeredByName: String? = null,
) = Call(
    id = id,
    call_session_id = "sess-$id",
    outcome = outcome,
    direction = direction,
    forward_seconds = forwardSeconds,
    answered_by_name = answeredByName,
    started_at = startedAt,
)

private fun page(calls: List<Call>, cursor: String? = null) =
    Page(data = calls, next_cursor = cursor)

class ContactCallsLogicTest {

    @Test
    fun `outcome labels match the call log's plain language`() {
        assertEquals("Missed", callOutcomeLabel(call(outcome = "missed")))
        assertEquals(
            "Called, no answer",
            callOutcomeLabel(call(outcome = "missed", direction = "outbound")),
        )
        assertEquals("Voicemail", callOutcomeLabel(call(outcome = "voicemail")))
        assertEquals("Answered", callOutcomeLabel(call(outcome = "answered")))
        assertEquals(
            "Answered, 4 min",
            callOutcomeLabel(call(outcome = "answered", forwardSeconds = 272)),
        )
        assertEquals(
            "You called, 58 sec",
            callOutcomeLabel(
                call(outcome = "answered", direction = "outbound", forwardSeconds = 58),
            ),
        )
        assertEquals(
            "You called",
            callOutcomeLabel(call(outcome = "answered", direction = "outbound")),
        )
        assertEquals("In progress", callOutcomeLabel(call(outcome = null)))
        assertEquals(
            "Calling…",
            callOutcomeLabel(call(outcome = null, direction = "outbound")),
        )
        // Unknown future outcomes degrade to the in-flight copy, never crash.
        assertEquals("In progress", callOutcomeLabel(call(outcome = "some_new_state")))
    }

    @Test
    fun `#191 an answered call names the acting placer or answerer`() {
        assertEquals(
            "Sam called, 3 min",
            callOutcomeLabel(
                call(
                    outcome = "answered",
                    direction = "outbound",
                    forwardSeconds = 192,
                    answeredByName = "Sam",
                ),
            ),
        )
        assertEquals(
            "Answered by Sam, 4 min",
            callOutcomeLabel(
                call(
                    outcome = "answered",
                    direction = "inbound",
                    forwardSeconds = 272,
                    answeredByName = "Sam",
                ),
            ),
        )
        // Falls back to the crew-side copy when the actor is unknown (legacy rows).
        assertEquals(
            "You called",
            callOutcomeLabel(call(outcome = "answered", direction = "outbound")),
        )
        assertEquals(
            "Answered",
            callOutcomeLabel(call(outcome = "answered", direction = "inbound")),
        )
    }

    @Test
    fun `durations and timers format like the call log`() {
        assertEquals("58 sec", formatCallDuration(58))
        assertEquals("4 min", formatCallDuration(272))
        assertEquals("2 min", formatCallDuration(120))
        assertEquals("0 sec", formatCallDuration(-5))
        assertEquals("0:00", formatTimer(0))
        assertEquals("0:42", formatTimer(42_000))
        assertEquals("12:04", formatTimer((12 * 60 + 4) * 1000L))
        assertEquals("1:02:33", formatTimer((3600 + 2 * 60 + 33) * 1000L))
        assertEquals("0:42", formatVoicemailLength(42))
    }

    @Test
    fun `first page merge with no cache is just the page`() {
        val merged = mergeContactCallsFirstPage(null, page(listOf(call(id = "a")), "cur1"))
        assertEquals(listOf("a"), merged.calls.map { it.id })
        assertEquals("cur1", merged.nextCursor)
    }

    @Test
    fun `first page merge keeps the accumulated tail deduped and the cached cursor`() {
        val cached = ContactCallsLog(
            calls = listOf(call(id = "a"), call(id = "b"), call(id = "c")),
            nextCursor = "deep",
        )
        // The fresh first page has a new call and overlaps the old head.
        val merged = mergeContactCallsFirstPage(
            cached,
            page(listOf(call(id = "new"), call(id = "a")), "fresh"),
        )
        assertEquals(listOf("new", "a", "b", "c"), merged.calls.map { it.id })
        assertEquals("deep", merged.nextCursor)
    }

    @Test
    fun `first page merge with an equal or larger page replaces the cache`() {
        val cached = ContactCallsLog(listOf(call(id = "a")), nextCursor = "deep")
        val merged = mergeContactCallsFirstPage(
            cached,
            page(listOf(call(id = "a"), call(id = "b")), null),
        )
        assertEquals(listOf("a", "b"), merged.calls.map { it.id })
        assertNull(merged.nextCursor)
    }

    @Test
    fun `show more appends deduped and adopts the new cursor`() {
        val base = ContactCallsLog(listOf(call(id = "a"), call(id = "b")), "cur1")
        val appended = appendContactCallsPage(
            base,
            page(listOf(call(id = "b"), call(id = "c")), "cur2"),
        )
        assertEquals(listOf("a", "b", "c"), appended.calls.map { it.id })
        assertEquals("cur2", appended.nextCursor)

        val last = appendContactCallsPage(appended, page(listOf(call(id = "d")), null))
        assertEquals(listOf("a", "b", "c", "d"), last.calls.map { it.id })
        assertNull(last.nextCursor)
    }

    @Test
    fun `contact call outcomes and durations localize in Canadian French`() {
        val locale = MessageLocale.FR_CA
        val missed = call(outcome = "missed").copy(ended_reason = "caller_hung_up")
        val answered = call(outcome = "answered", forwardSeconds = 66, answeredByName = "Sam")
        assertEquals("Manqué. L'appelant a raccroché", callOutcomeLabel(missed, locale))
        assertEquals("Répondu par Sam, 1 min", callOutcomeLabel(answered, locale))
        assertEquals("1 min", formatCallDuration(66, locale))
    }
}
