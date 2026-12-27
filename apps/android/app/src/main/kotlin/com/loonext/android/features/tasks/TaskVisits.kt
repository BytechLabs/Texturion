package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.colors
import com.loonext.android.ui.common.SecondaryButton
import java.time.ZonedDateTime

/** With more visits than this, only the next one and [LATER_SHOWN] later ones show at first. */
private const val MOST_SHOWN = 4
private const val LATER_SHOWN = 2

/** When the visit a task has ahead of it starts. One that is over stays as it was, and the next is booked. */
internal fun visitAhead(task: TaskDetail, now: ZonedDateTime): ZonedDateTime? =
    parseInstant(task.scheduled_at)?.atZone(now.zone)?.takeIf { !task.done && it.toLocalDate() >= now.toLocalDate() }

/** When the task is booked: a line for every visit still ahead, or the one that was last. */
@Composable
internal fun TaskVisits(
    task: TaskDetail,
    now: ZonedDateTime,
    /** What is known about the next visit, at the end of its line. */
    marks: (@Composable () -> Unit)?,
    /** Changes that visit, or books another when there is none. Null for somebody who can only read. */
    onBook: ((visit: ZonedDateTime?) -> Unit)?,
) {
    val last = parseInstant(task.scheduled_at)?.atZone(now.zone) ?: return
    val next = visitAhead(task, now)
    if (next != null) {
        FieldRow(Icons.Outlined.EditCalendar, action = marks) {
            VisitLine(t("contactsTasks.bookedWhen", "when" to visitWords(next, now)), next, onBook)
            LaterVisits(task.visits.mapNotNull { parseInstant(it)?.atZone(now.zone) }.filter { it > next }, now, onBook)
        }
        return
    }
    val bookAgain: (@Composable () -> Unit)? = onBook?.let {
        { SecondaryButton(onClick = { it(null) }, compact = true) { Text(t("contactsTasks.bookAgain")) } }
    }
    FieldRow(Icons.Outlined.EditCalendar, late = !task.done, action = if (task.done) marks else bookAgain) {
        FieldButton(
            text = t(
                if (task.done) "contactsTasks.bookedWhen" else "thread.leadWasBooked",
                "when" to visitWords(last, now),
            ),
            onClick = null,
            color = if (task.done) MaterialTheme.colorScheme.onSurface else LeadTone.LATE.colors().ink,
        )
    }
}

@Composable
private fun ColumnScope.LaterVisits(
    later: List<ZonedDateTime>,
    now: ZonedDateTime,
    onBook: ((visit: ZonedDateTime?) -> Unit)?,
) {
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val shown = if (showsAll || later.size < MOST_SHOWN) later else later.take(LATER_SHOWN)
    shown.forEach { VisitLine(visitWords(it, now).replaceFirstChar(Char::titlecase), it, onBook) }
    if (shown.size < later.size) {
        FieldButton(
            text = t("contactsTasks.showMoreTasks", "count" to "${later.size - shown.size}"),
            onClick = { showsAll = true },
            empty = true,
        )
    }
}

@Composable
private fun VisitLine(words: String, at: ZonedDateTime, onBook: ((visit: ZonedDateTime?) -> Unit)?) =
    FieldButton(text = words, onClick = onBook?.let { { it(at) } })

@Composable
private fun visitWords(at: ZonedDateTime, now: ZonedDateTime): String =
    formatWhen(TaskWhen(at.toLocalDate(), at, booked = true), now, LocalAppLocale.current)
