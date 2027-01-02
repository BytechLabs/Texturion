package com.loonext.android.features.tasks

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TeammateVisit
import com.loonext.android.core.time.TimestampFormat
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

/** The task list's headings, in order. The web twin of this file is `task-when.ts`. */
internal enum class TaskGroup(val labelKey: String) {
    Overdue("contactsTasks.overdue"),
    Today("contactsTasks.today"),
    Tomorrow("contactsTasks.tomorrow"),
    ThisWeek("contactsTasks.thisWeek"),
    NextWeek("contactsTasks.nextWeek"),
    Later("contactsTasks.later"),
    NoDate("contactsTasks.noDate"),
}

/** The one day a task is listed under. [at] is set when a time was given. */
internal data class TaskWhen(val day: LocalDate, val at: ZonedDateTime?, val booked: Boolean)

internal data class ListedTask(val task: Task, val time: TaskWhen?)

internal data class GroupedTasks(val group: TaskGroup, val rows: List<ListedTask>)

/** A date this far off needs its year. */
private val HALF_YEAR = Duration.ofDays(183)

private val SOONEST_FIRST = compareBy<ListedTask>(
    { it.time?.day },
    { it.time?.at == null },
    { it.time?.at?.toInstant() },
)

/** While a visit is still to come, it is the task's date. */
internal fun hasVisitAhead(task: Task, now: ZonedDateTime): Boolean {
    val visit = visitWhen(task.scheduled_at, now) ?: return false
    return visit.day >= now.toLocalDate()
}

private fun timed(iso: String?, now: ZonedDateTime, booked: Boolean): TaskWhen? =
    parseInstant(iso)?.atZone(now.zone)?.let { TaskWhen(it.toLocalDate(), it, booked) }

internal fun visitWhen(startsAt: String?, now: ZonedDateTime): TaskWhen? = timed(startsAt, now, booked = true)

/** A booking still to come wins over the due date, which wins over a visit that has passed. */
internal fun taskWhen(scheduledAt: String?, dueOn: String?, dueAt: String?, now: ZonedDateTime): TaskWhen? {
    val booking = visitWhen(scheduledAt, now)
    if (booking != null && booking.day >= now.toLocalDate()) return booking
    return dueOn?.let { TaskWhen(LocalDate.parse(it), at = null, booked = false) }
        ?: timed(dueAt, now, booked = false)
        ?: booking
}

internal fun taskWhen(task: Task, now: ZonedDateTime): TaskWhen? =
    taskWhen(task.scheduled_at, task.due_on, task.due_at, now)

/**
 * The day it is due, when its visit comes later and that day can still be met. A task that repeats
 * breaks no promise: the repeat made its due date.
 */
internal fun dueBeforeVisit(task: Task, now: ZonedDateTime): LocalDate? {
    if (task.done || task.repeat != null) return null
    val visit = visitWhen(task.scheduled_at, now) ?: return null
    return taskWhen(null, task.due_on, task.due_at, now)?.day?.takeIf { it >= now.toLocalDate() && it < visit.day }
}

/** When it was finished. A row says the day, its own page the time too. */
internal fun doneWhen(doneAt: String?, now: ZonedDateTime): TaskWhen? = timed(doneAt, now, booked = false)

internal fun isOverdue(task: Task, now: ZonedDateTime): Boolean {
    if (task.done) return false
    task.due_on?.let { return LocalDate.parse(it) < now.toLocalDate() }
    return parseInstant(task.due_at)?.isBefore(now.toInstant()) == true
}

private fun taskGroup(task: Task, time: TaskWhen?, now: ZonedDateTime): TaskGroup {
    if (time == null) return TaskGroup.NoDate
    val today = now.toLocalDate()
    val nextMonday = mondayOf(today).plusWeeks(1)
    return when {
        time.day < today || (!time.booked && isOverdue(task, now)) -> TaskGroup.Overdue
        time.day == today -> TaskGroup.Today
        time.day == today.plusDays(1) -> TaskGroup.Tomorrow
        time.day < nextMonday -> TaskGroup.ThisWeek
        time.day < nextMonday.plusWeeks(1) -> TaskGroup.NextWeek
        else -> TaskGroup.Later
    }
}

/** Soonest first. A task with no time follows the timed ones on its day. */
internal fun groupTasks(tasks: List<Task>, now: ZonedDateTime): List<GroupedTasks> =
    tasks.map { ListedTask(it, taskWhen(it, now)) }
        .groupBy { taskGroup(it.task, it.time, now) }
        .toSortedMap()
        .map { (group, rows) -> GroupedTasks(group, rows.sortedWith(SOONEST_FIRST)) }

/** "9 AM", or "9 AM EST" when [phone]'s own clock says something else. */
internal fun taskClock(at: ZonedDateTime, locale: String?, phone: ZoneId = ZoneId.systemDefault()): String {
    val clock = TimestampFormat.shortClock(at, locale)
    val sameClock = at.withZoneSameInstant(phone).offset == at.offset
    return if (sameClock) clock else "$clock ${TimestampFormat.zoneSign(at, locale)}"
}

/** "9 AM", "tomorrow", "Fri 9 AM" or "Jan 8, 9 AM". [underHeading] leaves out a day the heading already says. */
internal fun formatWhen(
    time: TaskWhen,
    now: ZonedDateTime,
    locale: String?,
    underHeading: Boolean = false,
    phone: ZoneId = ZoneId.systemDefault(),
    /** False inside a list of times, where the last one says the time zone for all of them. */
    signed: Boolean = true,
    /** A heading above says which week. Anywhere else "Fri" is the Friday to come, and one after that has its date. */
    inItsWeek: Boolean = false,
): String {
    val today = now.toLocalDate()
    val clock = time.at?.let { if (signed) taskClock(it, locale, phone) else TimestampFormat.shortClock(it, locale) }
    val named = when (time.day) {
        today -> "contactsTasks.onToday"
        today.plusDays(1) -> "contactsTasks.onTomorrow"
        else -> null
    }
    if (named != null && underHeading) return clock.orEmpty()
    if (named != null) return listOfNotNull(AppStrings.translate(locale, named), clock).joinToString(" ")
    val nearby = if (inItsWeek) mondayOf(today).plusWeeks(2) else today.plusWeeks(1)
    if (time.day > today && time.day < nearby) {
        return listOfNotNull(TimestampFormat.shortWeekday(time.day, locale), clock).joinToString(" ")
    }
    val farOff = Duration.between(now, time.day.atStartOfDay(now.zone)).abs() > HALF_YEAR
    return listOfNotNull(TimestampFormat.shortDate(time.day, locale, includeYear = farOff), clock).joinToString(", ")
}

/** "Sam is booked Fri 9 AM": a visit to somebody's work that a colleague goes to. */
internal fun teammateTiming(visit: TeammateVisit, at: String, locale: String?): String {
    val name = visit.name?.trim()?.substringBefore(' ')?.ifEmpty { null } ?: AppStrings.translate(locale, "inbox.teammateFallback")
    return AppStrings.translate(locale, "inbox.forYouTeammateVisit", mapOf("name" to name, "when" to at))
}

/** The same moment with its full date, for a screen reader. */
internal fun exactWhen(time: TaskWhen, locale: String?): String =
    time.at?.let { TimestampFormat.exact(it.toInstant().toString(), locale, it.zone) }
        ?: TimestampFormat.fullDay(time.day, locale)
