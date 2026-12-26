package com.loonext.android.features.foryou

import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.core.model.ForYouTriageTask
import com.loonext.android.core.model.QueuedTask
import com.loonext.android.core.model.TeammateVisit
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a task in the queue says about itself. The website's `for-you-view.test.tsx` covers the same cases. */
class QueuedTaskTextTest {
    /** Wednesday 23 December 2026, 10 in the morning. */
    private val now = ZonedDateTime.of(2026, 12, 23, 10, 0, 0, 0, ZoneId.of("America/Toronto"))

    private fun at(day: Int, hour: Int) = now.withDayOfMonth(day).withHour(hour).toInstant().toString()

    private val task = ForYouTask("t1", "Paint the hallway")

    private fun timing(task: QueuedTask, locale: String? = null) = queuedTaskTiming(task, now, locale)

    private fun said(task: QueuedTask, locale: String? = null) = timing(task, locale)?.text?.visible

    @Test
    fun `my visit is the date, however late the task is`() {
        val booked = task.copy(due_at = at(21, 9), overdue = true, scheduled_at = at(24, 9))
        assertEquals("Booked tomorrow 9 AM", said(booked))
        assertEquals("Planifiée : demain 9 h", said(booked, "fr-CA"))
        assertEquals(false, timing(booked)?.late)
    }

    @Test
    fun `a teammate's visit names who is going`() {
        assertEquals("Sam is booked today 2 PM", said(task.copy(teammate_visit = TeammateVisit("Sam", at(23, 14)))))
        assertEquals("Teammate is booked today 2 PM", said(task.copy(teammate_visit = TeammateVisit(null, at(23, 14)))))
    }

    @Test
    fun `a due day needs no time`() {
        assertEquals("Due today", said(task.copy(due_on = "2026-12-23")))
        assertEquals("Due Fri 3 PM", said(task.copy(due_at = at(25, 15))))
        val late = task.copy(due_on = "2026-12-20", overdue = true)
        assertEquals("Overdue since Dec 20", said(late))
        assertEquals(true, timing(late)?.late)
    }

    @Test
    fun `a screen reader hears the whole date`() {
        val spoken = timing(task.copy(scheduled_at = at(24, 9)))?.text?.spoken.orEmpty()
        assertTrue(spoken, "Dec 24, 2026" in spoken)
    }

    @Test
    fun `a task with nothing planned says nothing`() {
        assertNull(timing(task))
        assertEquals("", queuedTaskPlace(task))
    }

    @Test
    fun `who and where are said together, or alone`() {
        assertEquals("Maria Alvarez, 14 Birch Lane", queuedTaskPlace(task.copy(customer = "Maria Alvarez", address = "14 Birch Lane")))
        assertEquals("14 Birch Lane", queuedTaskPlace(ForYouTriageTask("t2", "Quote", customer = " ", address = "14 Birch Lane")))
    }

    @Test
    fun `finishing a task takes it off the list and the counts`() {
        val queue = ForYou(my_tasks = listOf(task, task.copy(task_id = "t2")), totals = ForYouTotals(my_tasks = 2))
        val left = queue.withoutMyTask("t1")
        assertEquals(listOf("t2"), left.my_tasks.map { it.task_id })
        assertEquals(ForYouTotals(my_tasks = 1), left.totals)
        assertEquals(queue, queue.withoutMyTask("gone"))
    }

    @Test
    fun `clearing a reminder takes it off the list`() {
        val day = fullDay().forYou
        val left = day.withoutReminder("c2")
        assertEquals(emptyList<ForYouFollowUp>(), left.follow_ups)
        assertEquals(day, day.withoutReminder("gone"))
    }
}
