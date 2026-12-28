package com.loonext.android.features.foryou

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.QueuedTask
import com.loonext.android.features.tasks.exactWhen
import com.loonext.android.features.tasks.formatWhen
import com.loonext.android.features.tasks.taskWhen
import com.loonext.android.features.tasks.visitWhen
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.plainText
import java.time.ZonedDateTime

internal data class QueuedTaskTiming(val text: TimedText, val late: Boolean, val booked: Boolean = false)

/**
 * "Booked today 9 AM", "Sam is booked Fri 9 AM" or "Due tomorrow". Null when
 * nothing is planned. The web twin is `taskTiming` in `task-rows.tsx`.
 */
internal fun queuedTaskTiming(task: QueuedTask, now: ZonedDateTime, locale: String?): QueuedTaskTiming? {
    fun say(key: String, vararg vars: Pair<String, String>) = AppStrings.translate(locale, key, mapOf(*vars))

    if (task.calendar_hold) {
        val hold = say("contactsTasks.calendarHold")
        return QueuedTaskTiming(plainText(hold), late = true)
    }
    val teammate = task.teammate_visit
    val visit = teammate?.let { visitWhen(it.starts_at, now) }
    if (visit != null) {
        val name = teammate.name ?: say("inbox.teammateFallback")
        fun line(at: String) = say("inbox.forYouTeammateVisit", "name" to name, "when" to at)
        return QueuedTaskTiming(TimedText(line(formatWhen(visit, now, locale)), line(exactWhen(visit, locale))), late = false, booked = true)
    }
    val time = taskWhen(task.scheduled_at, task.due_on, task.due_at, now) ?: return null
    val late = task.overdue && !time.booked
    val key = when {
        time.booked -> "contactsTasks.bookedWhen"
        late -> "inbox.forYouWhyOverdueSince"
        else -> "contactsTasks.dueWhen"
    }
    return QueuedTaskTiming(
        TimedText(say(key, "when" to formatWhen(time, now, locale)), say(key, "when" to exactWhen(time, locale))),
        late,
        time.booked,
    )
}

/** "Maria Alvarez, 14 Birch Lane" */
internal fun queuedTaskPlace(task: QueuedTask): String =
    listOfNotNull(task.customer, task.address).filter { it.isNotBlank() }.joinToString(", ")

/** The queue without a reminder that is dealt with. A customer who waits as well is still on it. */
internal fun ForYou.withoutReminder(conversationId: String): ForYou =
    copy(follow_ups = follow_ups.filterNot { it.conversation_id == conversationId })

/** The queue as it will be once my task is done, so the row goes on the tap. */
internal fun ForYou.withoutMyTask(taskId: String): ForYou {
    if (my_tasks.none { it.task_id == taskId }) return this
    return copy(
        my_tasks = my_tasks.filterNot { it.task_id == taskId },
        totals = totals?.let { it.copy(my_tasks = (it.my_tasks - 1).coerceAtLeast(0)) },
    )
}
