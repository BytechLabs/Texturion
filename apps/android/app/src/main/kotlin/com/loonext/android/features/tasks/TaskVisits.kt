package com.loonext.android.features.tasks

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.vector.ImageVector
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.colors
import com.loonext.android.ui.common.SecondaryButton
import java.time.ZonedDateTime

/** With more visits than this, only [SHOWN_AT_FIRST] of them show until the rest are asked for. */
private const val MOST_SHOWN = 4
private const val SHOWN_AT_FIRST = 3

/** A visit still to come: the booking to change, when it starts and who goes. */
internal class VisitAhead(
    /** Null for a visit known only by its time. */
    val id: String?,
    val at: ZonedDateTime,
    val crew: List<String>,
)

/** The visits still to come, soonest first. A task that is done has none, and one that is over stays as it was. */
internal fun visitsAhead(task: TaskDetail, now: ZonedDateTime): List<VisitAhead> {
    val next = parseInstant(task.scheduled_at)?.atZone(now.zone) ?: return emptyList()
    if (task.done || next.toLocalDate() < now.toLocalDate()) return emptyList()
    return task.visits
        .mapNotNull { visit -> parseInstant(visit.starts_at)?.let { VisitAhead(visit.id, it.atZone(now.zone), visit.assignee_ids) } }
        .ifEmpty { listOf(VisitAhead(null, next, task.assigneeIdList)) }
}

/** Whether a visit has to say who goes: it isn't everybody on the task every time, or it is nobody. */
internal fun crewsDiffer(people: List<String>, visits: List<VisitAhead>): Boolean =
    visits.any { it.crew.isEmpty() || it.crew.toSet() != people.toSet() }

/** The visits that show before the rest are asked for. The first one nobody is going to always does, where visits say who goes. */
internal fun visitsShownFirst(visits: List<VisitAhead>, namesCrews: Boolean): List<VisitAhead> {
    if (visits.size <= MOST_SHOWN) return visits
    val missing = if (namesCrews) visits.indexOfFirst { it.crew.isEmpty() } else -1
    return visits.filterIndexed { index, _ -> index < SHOWN_AT_FIRST || index == missing }
}

/** Whether everybody on the task is named by a visit that shows from the start. */
internal fun crewsNameEverybody(people: List<String>, visits: List<VisitAhead>): Boolean {
    val shown = visitsShownFirst(visits, namesCrews = true)
    return people.all { person -> shown.any { person in it.crew } }
}

/** When the task is booked: a line for every visit still ahead, or the one that was last. */
@Composable
internal fun TaskVisits(
    task: TaskDetail,
    visits: List<VisitAhead>,
    now: ZonedDateTime,
    /** What is known about the next visit, at the end of its line. */
    marks: (@Composable () -> Unit)?,
    /** Names who goes, and says when nobody does. Null while everybody on the task goes every time. */
    crewText: ((ids: List<String>) -> String)?,
    /** Changes that visit, or books another when there is none. Null for somebody who can only read. */
    onBook: ((visit: VisitAhead?) -> Unit)?,
) {
    val next = visits.firstOrNull()
    if (next != null) {
        VisitLine(t("contactsTasks.bookedWhen", "when" to visitWords(next.at, now)), next, crewText, onBook, Icons.Outlined.EditCalendar, marks)
        LaterVisits(visits, now, crewText, onBook)
        return
    }
    val last = parseInstant(task.scheduled_at)?.atZone(now.zone) ?: return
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
private fun LaterVisits(
    /** The next one too, which is shown above these. */
    visits: List<VisitAhead>,
    now: ZonedDateTime,
    crewText: ((ids: List<String>) -> String)?,
    onBook: ((visit: VisitAhead?) -> Unit)?,
) {
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val shown = if (showsAll) visits else visitsShownFirst(visits, namesCrews = crewText != null)
    shown.drop(1).forEach { VisitLine(visitWords(it.at, now).replaceFirstChar(Char::titlecase), it, crewText, onBook) }
    if (shown.size < visits.size) {
        FieldRow(null) {
            FieldButton(
                text = t("contactsTasks.showMoreTasks", "count" to "${visits.size - shown.size}"),
                onClick = { showsAll = true },
                empty = true,
            )
        }
    }
}

/** One visit. With nobody to go, it is in the colour of what needs somebody. */
@Composable
private fun VisitLine(
    day: String,
    visit: VisitAhead,
    crewText: ((ids: List<String>) -> String)?,
    onBook: ((visit: VisitAhead?) -> Unit)?,
    icon: ImageVector? = null,
    marks: (@Composable () -> Unit)? = null,
) {
    val missing = crewText != null && visit.crew.isEmpty()
    FieldRow(icon, late = missing, action = marks) {
        FieldButton(
            text = listOfNotNull(day, crewText?.invoke(visit.crew)).joinToString(", "),
            onClick = onBook?.let { { it(visit) } },
            color = if (missing) LeadTone.LATE.colors().ink else MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun visitWords(at: ZonedDateTime, now: ZonedDateTime): String =
    formatWhen(TaskWhen(at.toLocalDate(), at, booked = true), now, LocalAppLocale.current)
