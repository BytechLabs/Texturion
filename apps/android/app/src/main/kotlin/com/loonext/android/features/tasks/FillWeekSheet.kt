package com.loonext.android.features.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.thread.joinNames
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.wrappedGap
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.CancellationException

/** What somebody chose instead for a task, with every day that was looked at for it. */
private data class Chosen(val choice: BookingChoice, val looked: PlannerWeek) {
    val visits: List<FilledVisit>
        get() = choice.dates.map {
            FilledVisit(choice.taskId, looked.task(choice.taskId)?.title.orEmpty(), it, choice.start, choice.end, choice.assigneeIds)
        }
}

/** Books every task that is waiting at once. Shows when each one is and who goes first. Any of them can be changed before that. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun FillWeekSheet(
    week: PlannerWeek,
    from: String,
    busy: Boolean,
    load: suspend (String, List<String>?) -> FilledWeek,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    onDismiss: () -> Unit,
    /** Also gets what to say once it is saved. */
    onBook: (BookingChange, String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var people by remember { mutableStateOf<List<String>?>(null) }
    var filled by remember { mutableStateOf<FilledWeek?>(null) }
    var answered by remember { mutableStateOf<List<String>?>(null) }
    var skipped by remember { mutableStateOf(emptySet<String>()) }
    var chosen by remember { mutableStateOf(emptyMap<String, Chosen>()) }
    var changing by remember { mutableStateOf<BookingStart?>(null) }
    /** The task whose visit was changed last. Another day can put it further down. */
    var changed by remember { mutableStateOf<String?>(null) }
    /** "Use this time" stood where "Book" stands. */
    val second = remember { SecondTap() }
    val scroll = rememberScrollState()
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

    val shown = filled?.with(chosen)
    val booked = shown?.without(skipped)
    val count = booked?.visits?.size ?: 0

    fun besides(task: String) = booked?.visits.orEmpty().filter { it.task_id != task }

    changing?.let { start ->
        val task = start.taskId ?: return@let
        BookingSheet(
            opened = week,
            offers = null,
            start = start,
            from = from,
            busy = false,
            error = null,
            loadWeek = loadWeek,
            onDismiss = { changing = null },
            onBook = { choice, looked ->
                chosen = chosen + (task to Chosen(choice, looked))
                skipped = skipped - task
                changed = task
                changing = null
                second.expect()
            },
            onRemove = { _, _ -> },
            onOffered = {},
            onOpenTask = null,
            besides = besides(task),
        )
        return
    }

    PlannerSheet(
        t("contactsTasks.planBookAllTitle"),
        onDismiss,
        scroll = scroll,
        footer = {
            Button(
                onClick = {
                    booked?.takeUnless { second.isIt() }?.let {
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
        val nobody = t("contactsTasks.planNobody")
        fun said(visit: FilledVisit) = listOfNotNull(
            TimestampFormat.timeRange(LocalTime.parse(visit.start), LocalTime.parse(visit.end), locale),
            (joinNames(visit.assignee_ids.map(::nameOf), locale) ?: nobody).takeIf { week.people.size > 1 },
        ).joinToString(", ")

        /** Nothing else of this list is in the way of a visit that was worked out, only of one that somebody chose. */
        fun warningOf(visit: FilledVisit): PlannerWarning? = chosen[visit.task_id]
            ?.let { it.looked.withVisits(besides(visit.task_id)).clashOf(it.choice) }
            ?: week.pastDue(visit.task_id, visit.date)

        fun change(visits: List<FilledVisit>) {
            val visit = visits.first()
            val planned = PlannedTime(visits.map { it.date }, visit.start, visit.end)
            changing = BookingStart(taskId = visit.task_id, assigneeIds = visit.assignee_ids, planned = planned)
        }

        @Composable
        fun Job(visits: List<FilledVisit>, isOneDay: Boolean) {
            val (task, title) = visits.first()
            // The days of one job can differ in their hours or people. Those are booked as they are, or left out.
            val alike = visits.groupBy { Triple(it.start, it.end, it.assignee_ids) }.values
            VisitToBook(
                title,
                lines = alike.map { days -> if (isOneDay) said(days.first()) else "${weekdays(days, locale)}, ${said(days.first())}" },
                isBooked = task !in skipped,
                warning = if (visits.first().carried) null else warningOf(visits.first()),
                onOpen = { change(visits) }.takeIf { alike.size == 1 },
                isShown = task == changed,
            ) { skipped = if (it) skipped - task else skipped + task }
        }
        if (again.isNotEmpty() && error == null) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                SheetHeading(t("contactsTasks.planSameAgain", "days" to daysOf(again, locale)))
                for (visits in again.groupBy { it.task_id }.values) Job(visits, isOneDay = false)
            }
        }
        val sharing = people ?: shown?.people
        if (shown?.people != null && sharing != null && week.people.size > 1) {
            Column {
                FieldLabel(t("contactsTasks.planBookAllPeople"))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                ) {
                    for (person in week.people) {
                        val isOn = person.id in sharing
                        ChoiceChip(label = nameOf(person.id), chosen = isOn, onClick = {
                            val next = if (isOn) sharing - person.id else sharing + person.id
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
                // What doesn't fit in the week on screen goes to the one after. Further on, somebody chose the day.
                val (later, byDay) = once.groupBy { it.task_id }.values.partition { week.isWeekAfter(it.first().date) }
                for ((date, jobs) in byDay.groupBy { it.first().date }) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(TimestampFormat.weekdayDate(LocalDate.parse(date), false, locale).replaceFirstChar(Char::titlecase))
                        for (visits in jobs) Job(visits, isOneDay = visits.size == 1)
                    }
                }
                if (later.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(t("contactsTasks.planWeekAfter", "days" to daysOf(later.flatten(), locale)))
                        for (visits in later) Job(visits, isOneDay = false)
                    }
                }
                val placed = shown.visits.map { it.task_id }.toSet()
                val noRoom = if (shown.left > 0) week.toBook().filter { it.id !in placed } else emptyList()
                if (noRoom.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SheetHeading(t("contactsTasks.planNoRoom"))
                        for (task in noRoom) NoRoomRow(task, week.today) { changing = BookingStart(taskId = task.id) }
                    }
                }
            }
        }
    }
}

/** What was worked out, with what somebody [chosen] instead. */
private fun FilledWeek.with(chosen: Map<String, Chosen>): FilledWeek = without(chosen.keys).let { rest ->
    rest.copy(
        visits = (rest.visits + chosen.values.flatMap { it.visits }).sortedWith(compareBy({ it.date }, { it.start })),
        save = rest.save + chosen.values.flatMap { it.looked.changeFor(it.choice).save },
        texts = rest.texts + chosen.keys,
    )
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
    warning: PlannerWarning?,
    /** Changes its day, its time or who goes. */
    onOpen: (() -> Unit)?,
    /** Scrolls until it is in view. */
    isShown: Boolean,
    onChange: (Boolean) -> Unit,
) {
    val place = remember { BringIntoViewRequester() }
    LaunchedEffect(isShown) {
        if (!isShown) return@LaunchedEffect
        withFrameNanos { }
        place.bringIntoView()
    }
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth().bringIntoViewRequester(place),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = isBooked, onCheckedChange = onChange, modifier = Modifier.semantics { contentDescription = title })
            OpensRow(onOpen) {
                Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                for (line in lines) Text(line, style = MaterialTheme.typography.bodySmall)
                warning?.let { WarningRow(it) }
            }
        }
    }
}

/** Words that open something, with the arrow that says so. */
@Composable
private fun OpensRow(onOpen: (() -> Unit)?, modifier: Modifier = Modifier, words: @Composable ColumnScope.() -> Unit) {
    val opens = onOpen?.let { Modifier.clickable(role = Role.Button, onClick = it) } ?: Modifier
    Row(modifier.fillMaxWidth().then(opens).padding(end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp), content = words)
        if (onOpen != null) {
            Icon(
                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}

/** Over the visits of one day. */
@Composable
internal fun SheetHeading(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.asHeading())
}

/** A task that stays where it is, unless somebody finds a day for it. */
@Composable
private fun NoRoomRow(task: PlannerTask, today: String, onOpen: () -> Unit) {
    Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = Modifier.fillMaxWidth()) {
        OpensRow(onOpen, Modifier.padding(start = 14.dp)) {
            Text(task.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            DueLine(task, today)
        }
    }
}
