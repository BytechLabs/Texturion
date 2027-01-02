package com.loonext.android.features.tasks

import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TeammateVisit
import com.loonext.android.core.time.workspaceZone
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as the web's `task-when.test.ts`. */
class TaskWhenTest {

    /** Wednesday 23 December 2026, 10 in the morning. */
    private val now = ZonedDateTime.of(2026, 12, 23, 10, 0, 0, 0, ZoneId.of("America/Toronto"))

    private fun at(day: Int, hour: Int, minute: Int = 0) =
        now.withDayOfMonth(day).withHour(hour).withMinute(minute).toInstant().toString()

    private fun task(id: String, dueOn: String? = null, dueAt: String? = null, scheduledAt: String? = null) = Task(
        id = id, company_id = "c1", title = id, due_on = dueOn, due_at = dueAt, scheduled_at = scheduledAt,
        created_by_user_id = "u1", created_at = "2026-12-01T00:00:00Z", updated_at = "2026-12-01T00:00:00Z",
    )

    private fun dayOf(task: Task) = taskWhen(task, now)?.let { it.day.toString() to it.booked }

    private fun said(task: Task, underHeading: Boolean = false, locale: String = MessageLocale.EN) =
        formatWhen(taskWhen(task, now)!!, now, locale, underHeading, phone = now.zone)

    @Test
    fun `a booking still to come wins, then the due date, then a visit that has passed`() {
        assertEquals("2026-12-24" to true, dayOf(task("a", dueOn = "2026-12-30", scheduledAt = at(24, 9))))
        assertEquals("2026-12-30" to false, dayOf(task("a", dueOn = "2026-12-30", scheduledAt = at(21, 9))))
        assertEquals("2026-12-21" to true, dayOf(task("a", scheduledAt = at(21, 9))))
        assertNull(taskWhen(task("a"), now))
    }

    @Test
    fun `a weekday alone is only the one to come`() {
        // It is Wednesday. "Wed" and "Fri" can't be next week's, unless the heading above says so.
        assertEquals("Tue 9 AM", said(task("a", scheduledAt = at(29, 9))))
        assertEquals("Dec 30, 9 AM", said(task("a", scheduledAt = at(30, 9))))
        assertEquals("Jan 1", said(task("a", dueOn = "2027-01-01")))
        fun inItsWeek(day: String) = formatWhen(taskWhen(task("a", dueOn = day), now)!!, now, MessageLocale.EN, inItsWeek = true)
        assertEquals("Fri", inItsWeek("2027-01-01"))
        assertEquals("Jan 4", inItsWeek("2027-01-04"))
    }

    @Test
    fun `a late task says so, and under Overdue its date is enough`() {
        fun words(task: Task, underHeading: Boolean = false) =
            taskTiming(taskWhen(task, now)!!, now, MessageLocale.EN, isOverdue(task, now), underHeading, phone = now.zone)?.visible
        assertEquals("Due Fri 3 PM", words(task("a", dueAt = at(25, 15))))
        assertEquals("Was due today 8 AM", words(task("a", dueAt = at(23, 8))))
        assertEquals("Today 8 AM", words(task("a", dueAt = at(23, 8)), underHeading = true))
        assertEquals("tomorrow 9 AM", words(task("a", scheduledAt = at(24, 9))))
        assertEquals("Due", words(task("a", dueOn = "2026-12-24"), underHeading = true))
        assertEquals("Due 9 AM", words(task("a", dueAt = at(24, 9)), underHeading = true))
        assertEquals("9 AM", words(task("a", scheduledAt = at(24, 9)), underHeading = true))
    }

    @Test
    fun `it says who goes when it isn't the person whose list this is`() {
        fun words(name: String?, underHeading: Boolean, locale: String = MessageLocale.EN) =
            taskTiming(visitWhen(at(24, 9), now)!!, now, locale, isLate = false, underHeading, now.zone, TeammateVisit(name, at(24, 9))).visible
        assertEquals("Dana is booked 9 AM", words("Dana Brightside", underHeading = true))
        assertEquals("Teammate is booked tomorrow 9 AM", words(null, underHeading = false))
        assertEquals("Dana y va 9\u00A0h", words("Dana", underHeading = true, MessageLocale.FR_CA))
    }

    @Test
    fun `a visit after the day a task is due names that day, while it can still be met`() {
        fun missed(due: Int, on: Int = 28) = dueBeforeVisit(task("a", dueOn = "2026-12-$due", scheduledAt = at(on, 9)), now)
        assertEquals(LocalDate.of(2026, 12, 24), missed(24))
        assertEquals(LocalDate.of(2026, 12, 23), dueBeforeVisit(task("a", dueAt = at(23, 18), scheduledAt = at(28, 9)), now))
        assertNull(missed(28))
        assertNull(missed(22))
        assertNull(dueBeforeVisit(task("a", dueOn = "2026-12-24", scheduledAt = at(28, 9)).copy(done = true), now))
        assertNull(dueBeforeVisit(task("a", dueOn = "2026-12-24"), now))
    }

    @Test
    fun `at a customer a visit says that it is booked`() {
        fun words(task: Task) = namedTaskTiming(taskWhen(task, now)!!, now, MessageLocale.EN, isOverdue(task, now))?.visible?.substringBefore(" 9")
        assertEquals("Booked tomorrow", words(task("a", scheduledAt = at(24, 9))))
        assertEquals("Was booked Dec 22,", words(task("a", scheduledAt = at(22, 9))))
        assertEquals("Due Fri", words(task("a", dueOn = "2026-12-25")))
        assertEquals("Was due Dec 15", words(task("a", dueOn = "2026-12-15")))
    }

    @Test
    fun `each task is under its day, soonest first and untimed last`() {
        val groups = groupTasks(
            listOf(
                task("someday"),
                task("next month", dueOn = "2027-01-20"),
                task("next week", dueOn = "2026-12-28"),
                task("sunday", dueOn = "2026-12-27"),
                task("tomorrow, any time", dueOn = "2026-12-24"),
                task("tomorrow at 1", scheduledAt = at(24, 13)),
                task("tomorrow at 9", scheduledAt = at(24, 9)),
                task("this morning", dueAt = at(23, 8)),
                task("tonight", dueAt = at(23, 18)),
                task("last week", dueOn = "2026-12-15"),
            ),
            now,
        )
        assertEquals(
            listOf(
                TaskGroup.Overdue to listOf("last week", "this morning"),
                TaskGroup.Today to listOf("tonight"),
                TaskGroup.Tomorrow to listOf("tomorrow at 9", "tomorrow at 1", "tomorrow, any time"),
                TaskGroup.ThisWeek to listOf("sunday"),
                TaskGroup.NextWeek to listOf("next week"),
                TaskGroup.Later to listOf("next month"),
                TaskGroup.NoDate to listOf("someday"),
            ),
            groups.map { (group, rows) -> group to rows.map { it.task.id } },
        )
    }

    @Test
    fun `a booking that started today stays under Today`() {
        assertEquals(TaskGroup.Today, groupTasks(listOf(task("a", scheduledAt = at(23, 8))), now).single().group)
    }

    @Test
    fun `the words leave out what the heading already says`() {
        assertEquals("9 AM", said(task("a", scheduledAt = at(24, 9)), underHeading = true))
        assertEquals("", said(task("a", dueOn = "2026-12-24"), underHeading = true))
        assertEquals("tomorrow 9 AM", said(task("a", scheduledAt = at(24, 9))))
        assertEquals("today 5:30 PM", said(task("a", dueAt = at(23, 17, 30))))
        assertEquals("Fri 3 PM", said(task("a", dueAt = at(25, 15))))
        assertEquals("Jan 20", said(task("a", dueOn = "2027-01-20")))
        assertEquals("Sep 1, 2027", said(task("a", dueOn = "2027-09-01")))
        assertEquals("Nov 20", said(task("a", dueOn = "2026-11-20")))
    }

    @Test
    fun `a phone on another clock is told whose time it is`() {
        val visit = taskWhen(task("a", scheduledAt = at(24, 9)), now)!!
        val vancouver = ZoneId.of("America/Vancouver")
        assertEquals("tomorrow 9 AM EST", formatWhen(visit, now, MessageLocale.EN, phone = vancouver))
        assertEquals("demain 9\u00A0h HNE", formatWhen(visit, now, MessageLocale.FR_CA, phone = vancouver))
        assertEquals("tomorrow 9 AM", formatWhen(visit, now, MessageLocale.EN, phone = ZoneId.of("America/New_York")))
    }

    @Test
    fun `the words read as French`() {
        assertEquals("demain 9\u00A0h", said(task("a", scheduledAt = at(24, 9)), locale = MessageLocale.FR_CA))
        assertEquals("aujourd'hui 17\u00A0h\u00A030", said(task("a", dueAt = at(23, 17, 30)), locale = MessageLocale.FR_CA))
        assertEquals("20 janv.", said(task("a", dueOn = "2027-01-20"), locale = MessageLocale.FR_CA))
        assertEquals("1 sept. 2027", said(task("a", dueOn = "2027-09-01"), locale = MessageLocale.FR_CA))
    }

    @Test
    fun `an unknown workspace zone falls back to the phone's`() {
        assertEquals(ZoneId.systemDefault(), workspaceZone(null))
        assertEquals(ZoneId.systemDefault(), workspaceZone("Not/AZone"))
        assertEquals(ZoneId.of("America/Toronto"), workspaceZone("America/Toronto"))
    }

    @Test
    fun `a day is overdue the day after it`() {
        val yesterday = LocalDate.from(now).minusDays(1).toString()
        assertEquals(true, isOverdue(task("a", dueOn = yesterday), now))
        assertEquals(false, isOverdue(task("a", dueOn = "2026-12-23"), now))
        assertEquals(false, isOverdue(task("a"), now))
        assertEquals(false, isOverdue(task("a", dueOn = yesterday).copy(done = true), now))
    }
}
