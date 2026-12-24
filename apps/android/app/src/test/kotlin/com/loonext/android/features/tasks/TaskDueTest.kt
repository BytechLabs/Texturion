package com.loonext.android.features.tasks

import com.loonext.android.core.model.TaskDetail
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as the web's `task-due.test.ts`. */
class TaskDueTest {
    private val toronto = ZoneId.of("America/Toronto")
    private val day = LocalDate.of(2026, 12, 24)

    private fun task(dueOn: String? = null, dueAt: String? = null) = TaskDetail(
        id = "t1", company_id = "c1", title = "Fix the sink", due_on = dueOn, due_at = dueAt,
        created_by_user_id = "u1", created_at = "2026-01-01T00:00:00Z", updated_at = "2026-01-01T00:00:00Z",
    )

    @Test
    fun `a day without a time stays a day`() {
        val due = taskDue(task(dueOn = "2026-12-24"), toronto)!!
        assertEquals(TaskDue(day), due)
        assertEquals("2026-12-24", due.dueOn)
        assertNull(due.dueAt(toronto))
    }

    @Test
    fun `a day and time become an instant and come back`() {
        val due = TaskDue(day, LocalTime.of(9, 30))
        assertNull(due.dueOn)
        assertEquals("2026-12-24T09:30:00-05:00", due.dueAt(toronto))
        assertEquals(due, taskDue(task(dueAt = "2026-12-24T14:30:00Z"), toronto))
    }

    @Test
    fun `nothing set, or an instant that can't be read, is no due date`() {
        assertNull(taskDue(task(), toronto))
        assertNull(dueFromInstant("soon", toronto))
    }

    @Test
    fun `the quick days are today, tomorrow and next Monday`() {
        assertEquals(
            listOf(day, day.plusDays(1), LocalDate.of(2026, 12, 28)),
            quickDueDays(day).values.toList(),
        )
    }

    @Test
    fun `a new day keeps the time, unless it has passed today, and adds none`() {
        val afternoon = day.atTime(15, 0)
        val morning = LocalTime.of(9, 30)
        assertEquals(TaskDue(day.plusDays(1), morning), dueOnDay(day.plusDays(1), morning, afternoon))
        assertEquals(TaskDue(day), dueOnDay(day, morning, afternoon))
        assertEquals(TaskDue(day.plusDays(1)), dueOnDay(day.plusDays(1), null, afternoon))
    }

    @Test
    fun `a day is late once it's over and a time as soon as it has passed`() {
        val noon = day.atTime(12, 0)
        assertFalse(TaskDue(day).isPast(noon))
        assertTrue(TaskDue(day.minusDays(1)).isPast(noon))
        assertTrue(TaskDue(day, LocalTime.of(11, 59)).isPast(noon))
        assertFalse(TaskDue(day, LocalTime.of(12, 1)).isPast(noon))
    }
}
