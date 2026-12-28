package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.thread.joinNames
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.wrappedGap
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.CancellationException

/** Books every task that is waiting at once. Shows when each one is and who goes first. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun FillWeekSheet(
    week: PlannerWeek,
    from: String,
    busy: Boolean,
    load: suspend (String, List<String>?) -> FilledWeek,
    onDismiss: () -> Unit,
    /** Also gets what to say once it is saved. */
    onBook: (BookingChange, String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var people by remember { mutableStateOf<List<String>?>(null) }
    var filled by remember { mutableStateOf<FilledWeek?>(null) }
    var answered by remember { mutableStateOf<List<String>?>(null) }
    var skipped by remember { mutableStateOf(emptySet<String>()) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(people, attempt) {
        error = null
        try {
            filled = load(from, people)
            answered = people
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }

    fun nameOf(id: String) = week.people.firstOrNull { it.id == id }?.name
        ?: AppStrings.translate(locale, "contactsTasks.teammate")

    fun counted(one: String, many: String, count: Int) =
        if (count == 1) AppStrings.translate(locale, one) else AppStrings.translate(locale, many, mapOf("count" to count.toString()))

    val shown = filled
    val booked = shown?.without(skipped)
    val count = booked?.visits?.size ?: 0

    PlannerSheet(
        t("contactsTasks.planBookAllTitle"),
        onDismiss,
        footer = {
            Button(
                onClick = {
                    booked?.let {
                        val later = it.later(week)
                        val saved = when (later) {
                            0 -> counted("contactsTasks.planBookedAllOne", "contactsTasks.planBookedAllMany", count)
                            count -> counted("contactsTasks.planBookedLaterOne", "contactsTasks.planBookedLaterMany", count)
                            else -> AppStrings.translate(
                                locale, "contactsTasks.planBookedSomeLater", mapOf("count" to "$count", "later" to "$later"),
                            )
                        }
                        onBook(it.change(), saved)
                    }
                },
                enabled = count > 0 && error == null && answered == people && !busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(counted("contactsTasks.planBookAllOne", "contactsTasks.planBookAllMany", count)) }
        },
    ) {
        val (again, once) = shown?.visits.orEmpty().partition { it.carried }
        val choose = { task: String, isBooked: Boolean -> skipped = if (isBooked) skipped - task else skipped + task }
        fun said(visit: FilledVisit) = listOfNotNull(
            TimestampFormat.timeRange(LocalTime.parse(visit.start), LocalTime.parse(visit.end), locale),
            joinNames(visit.assignee_ids.map(::nameOf), locale).takeIf { week.people.size > 1 },
        ).joinToString(", ")
        if (again.isNotEmpty() && error == null) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                SheetHeading(t("contactsTasks.planSameAgain", "days" to daysOf(again, locale)))
                for ((task, visits) in again.groupBy { it.task_id }) {
                    val lines = visits.groupBy { Triple(it.start, it.end, it.assignee_ids) }.values
                        .map { alike -> "${weekdays(alike, locale)}, ${said(alike.first())}" }
                    VisitToBook(visits.first().title, lines, isBooked = task !in skipped) { choose(task, it) }
                }
            }
        }
        val chosen = people ?: shown?.people
        if (shown?.people != null && chosen != null && week.people.size > 1) {
            Column {
                FieldLabel(t("contactsTasks.planBookAllPeople"))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                ) {
                    for (person in week.people) {
                        val isOn = person.id in chosen
                        ChoiceChip(label = nameOf(person.id), chosen = isOn, onClick = {
                            val next = if (isOn) chosen - person.id else chosen + person.id
                            // Somebody has to go.
                            if (next.isNotEmpty()) people = next
                        })
                    }
                }
            }
        }
        when {
            error != null -> LoadError(error, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            shown == null -> SkeletonList(rows = week.toBook().size.coerceAtMost(6))
            else -> Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                val (later, soon) = once.partition { it.date > week.lastDayShown }
                for ((date, visits) in soon.groupBy { it.date }) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(TimestampFormat.weekdayDate(LocalDate.parse(date), false, locale).replaceFirstChar(Char::titlecase))
                        for (visit in visits) {
                            VisitToBook(visit.title, listOf(said(visit)), isBooked = visit.task_id !in skipped, warning = week.pastDue(visit.task_id, visit.date)) {
                                choose(visit.task_id, it)
                            }
                        }
                    }
                }
                if (later.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(t("contactsTasks.planWeekAfter", "days" to daysOf(later, locale)))
                        for (visit in later) {
                            val line = "${weekdays(listOf(visit), locale)}, ${said(visit)}"
                            VisitToBook(visit.title, listOf(line), isBooked = visit.task_id !in skipped, warning = week.pastDue(visit.task_id, visit.date)) {
                                choose(visit.task_id, it)
                            }
                        }
                    }
                }
                val placed = shown.visits.map { it.task_id }.toSet()
                val noRoom = if (shown.left > 0) week.toBook().filter { it.id !in placed } else emptyList()
                if (noRoom.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(t("contactsTasks.planNoRoom"))
                        for (task in noRoom) NoRoomRow(task, week.today)
                    }
                }
            }
        }
    }
}

/** "Mon – Wed and Fri". */
private fun weekdays(visits: List<FilledVisit>, locale: String): String {
    val runs = dayRuns(visits.map { LocalDate.parse(it.date) }).map { run ->
        listOf(run.start, run.endInclusive).distinct().joinToString(" – ") { TimestampFormat.shortWeekday(it, locale) }
    }
    return joinNames(runs, locale).orEmpty().replaceFirstChar(Char::titlecase)
}

/** "Jan 4 – 8", or "Jan 4" for one day. */
private fun daysOf(visits: List<FilledVisit>, locale: String): String {
    val (first, last) = LocalDate.parse(visits.first().date) to LocalDate.parse(visits.last().date)
    return if (first == last) TimestampFormat.shortDate(first, locale) else TimestampFormat.dayRange(first, last, locale)
}

@Composable
private fun VisitToBook(
    title: String,
    lines: List<String>,
    isBooked: Boolean,
    warning: PlannerWarning? = null,
    onChange: (Boolean) -> Unit,
) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier
                .toggleable(isBooked, role = Role.Checkbox, onValueChange = onChange)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                for (line in lines) Text(line, style = MaterialTheme.typography.bodySmall)
                warning?.let { WarningRow(it) }
            }
            Checkbox(checked = isBooked, onCheckedChange = null)
        }
    }
}

/** Over the visits of one day. */
@Composable
internal fun SheetHeading(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.asHeading())
}

/** A task that stays where it is. Nothing to tick. */
@Composable
private fun NoRoomRow(task: PlannerTask, today: String) {
    Column(
        Modifier.fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceContainerHigh, MaterialTheme.shapes.medium)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(task.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        DueLine(task, today)
    }
}
