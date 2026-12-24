package com.loonext.android.features.tasks

import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.ui.common.DueChoice
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** A due date on the reader's own clock. Without a time it's any time that day. */
internal data class TaskDue(val day: LocalDate, val time: LocalTime? = null) {
    /** What the API takes when there is no time. */
    val dueOn: String? get() = day.toString().takeIf { time == null }

    /** What the API takes when there is one. */
    fun dueAt(zone: ZoneId): String? = time?.let { encodeDueAt(day.atTime(it), zone) }

    fun toWhen(zone: ZoneId) = TaskWhen(day, time?.let { day.atTime(it).atZone(zone) }, booked = false)

    fun isPast(now: LocalDateTime): Boolean =
        if (time == null) day < now.toLocalDate() else day.atTime(time) < now
}

internal fun dueFromInstant(iso: String?, zone: ZoneId): TaskDue? {
    val at = parseInstant(iso)?.atZone(zone) ?: return null
    return TaskDue(at.toLocalDate(), at.toLocalTime().truncatedTo(ChronoUnit.MINUTES))
}

internal fun taskDue(task: TaskDetail, zone: ZoneId): TaskDue? = readDue(task.due_on, task.due_at, zone)

internal fun taskDue(task: Task, zone: ZoneId): TaskDue? = readDue(task.due_on, task.due_at, zone)

private fun readDue(dueOn: String?, dueAt: String?, zone: ZoneId): TaskDue? =
    dueOn?.let { TaskDue(LocalDate.parse(it)) } ?: dueFromInstant(dueAt, zone)

/** The days people pick most, offered wherever a due date can change. */
internal fun quickDueDays(today: LocalDate): Map<DueChoice, LocalDate> = mapOf(
    DueChoice.Today to today,
    DueChoice.Tomorrow to today.plusDays(1),
    DueChoice.NextWeek to mondayOf(today).plusWeeks(1),
)

/** Keeps the time, unless it has already passed on that day. */
internal fun dueOnDay(day: LocalDate, time: LocalTime?, now: LocalDateTime): TaskDue =
    TaskDue(day, time?.takeIf { day.atTime(it) > now })
