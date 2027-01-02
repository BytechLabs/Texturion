package com.loonext.android.features.foryou

import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouCovering
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.core.model.ForYouWaiting
import com.loonext.android.core.model.TeammateVisit
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.ForYouDispute
import com.loonext.android.core.model.TextOffer
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What belongs in the list at the top of For you today. */
class NeedRowsTest {
    /** Wednesday 23 December 2026, 10 in the morning. */
    private val now = ZonedDateTime.of(2026, 12, 23, 10, 0, 0, 0, ZoneId.of("America/Toronto"))
    private val task = ForYouTask("t1", "Paint the hallway")

    private fun at(day: Int) = now.withDayOfMonth(day).withHour(14).toInstant().toString()

    @Test
    fun `a task is for today when it is late, today or needs sorting out`() {
        assertTrue(task.copy(due_on = "2026-12-20", overdue = true).isForToday(now))
        assertTrue(task.copy(scheduled_at = at(23)).isForToday(now))
        assertTrue(task.copy(calendar_hold = true).isForToday(now))
    }

    @Test
    fun `a task for another day, with no day, or a teammate's can wait`() {
        assertFalse(task.isForToday(now))
        assertFalse(task.copy(scheduled_at = at(24)).isForToday(now))
        assertFalse(task.copy(due_on = "2026-12-20", overdue = true, teammate_visit = TeammateVisit("Sam", at(23))).isForToday(now))
    }

    @Test
    fun `the day reads failed text, today's visit, the new customer, late task, reminder, then who waits`() {
        val day = fullDay(now)
        assertEquals(listOf("c1", "t2", "c4", "t1", "c2", "c3"), day.forYou.needsYou(now).map { it.id })
        assertEquals(0, day.forYou.waitingNotSent)
    }

    @Test
    fun `a customer who doesn't know about the change comes with the failed texts, and is counted once`() {
        val day = fullDay(now).forYou
        val untold = TextOffer("s1", "t3", "c8", "Your appointment is now Thursday.", "Ana Whitfield", "+14155550142")
        val needs = day.copy(not_told = listOf(untold, untold.copy(id = "s2"))).needsYou(now)
        assertEquals(listOf("c1", "c8", "t2"), needs.take(3).map { it.id })
        assertEquals(day.needsYou(now).size + 1, needs.size)
        val alert = (needs[1] as NeedRow.TextAlert).item
        assertEquals("not_told" to "Ana Whitfield", alert.kind to alert.contact.name)
        val stopped = day.copy(not_told = listOf(untold.copy(opted_out = true))).needsYou(now)[1] as NeedRow.TextAlert
        assertEquals("not_told_opted_out", stopped.item.kind)
    }

    @Test
    fun `a dispute to answer is first, and its conversation is there once`() {
        val day = fullDay(now).forYou
        val taken = ForYouDispute("c1", 45_000, "usd", at(29), ContactSummary("p1", "Jake Thompson", "+14155560144"))
        val needs = day.copy(disputes = listOf(taken)).needsYou(now)
        assertEquals(NeedRow.Dispute(taken), needs.first())
        assertEquals(day.needsYou(now).size, needs.size)
    }

    @Test
    fun `customers the server counted but didn't send are still counted`() {
        val waiting = ForYouWaiting("c1", "open", last_message_at = at(22))
        assertEquals(4, ForYou(waiting_on_you = listOf(waiting), totals = ForYouTotals(waiting_on_you = 3, triage_conversations = 2)).waitingNotSent)
        assertEquals(0, ForYou(waiting_on_you = listOf(waiting)).waitingNotSent)
        val sams = ForYouCovering("c2", "open", last_message_at = at(22))
        assertEquals(6, ForYou(covering = listOf(sams), totals = ForYouTotals(covering = 7)).waitingNotSent)
    }

    @Test
    fun `a customer of somebody who is off waits with the others`() {
        val waiting = ForYouWaiting("c1", "open", last_message_at = at(21))
        val sams = ForYouCovering("c2", "open", assignee_name = "Sam Rivera", last_message_at = at(22))
        val needs = ForYou(waiting_on_you = listOf(waiting), covering = listOf(sams)).needsYou(now)
        assertEquals(listOf("c2" to "Sam Rivera", "c1" to null), needs.map { it.id to (it as NeedRow.Waiting).offToday })
    }
}
