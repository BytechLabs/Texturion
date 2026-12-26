package com.loonext.android.features.foryou

import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.core.model.ForYouWaiting
import com.loonext.android.core.model.TeammateVisit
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
    fun `customers the server counted but didn't send are still counted`() {
        val waiting = ForYouWaiting("c1", "open", last_message_at = at(22))
        assertEquals(4, ForYou(waiting_on_you = listOf(waiting), totals = ForYouTotals(waiting_on_you = 3, triage_conversations = 2)).waitingNotSent)
        assertEquals(0, ForYou(waiting_on_you = listOf(waiting)).waitingNotSent)
    }
}
