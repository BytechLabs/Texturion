package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.CancellationException

/** Moves everything on one day, or gives one person's day to somebody else. Shows where each visit lands first. */
@Composable
internal fun MoveDaySheet(
    opened: PlannerWeek,
    date: String,
    /** Whose visits, when it was opened from their row. They all have the same ones. */
    people: List<String>,
    busy: Boolean,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    loadMove: suspend (DayMoveAsk) -> DayMove,
    onDismiss: () -> Unit,
    /** Also gets what to say once it is saved. */
    onMove: (BookingChange, String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val more = remember { mutableStateMapOf<String, PlannerWeek>() }
    val bookings = remember { opened.movableOn(date) }
    val onIt = remember {
        opened.people.filter { person -> (people.isEmpty() || person.id in people) && bookings.any { it.assignee_id == person.id } }
    }
    val onePerson = remember { onIt.singleOrNull()?.takeIf { people.isNotEmpty() || bookings.all { it.assignee_id != null } } }
    var ask by remember { mutableStateOf(DayMoveAsk(date, person = onePerson?.id)) }
    var answer by remember { mutableStateOf<Pair<DayMoveAsk, DayMove>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(ask, attempt) {
        error = null
        try {
            // Everybody in a row has the same visits, so asking for one of them answers for all.
            answer = ask to loadMove(ask.copy(person = ask.person ?: people.firstOrNull()))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }

    fun nameOf(id: String) = opened.people.firstOrNull { it.id == id }?.name
        ?: AppStrings.translate(locale, "contactsTasks.teammate")

    val move = answer?.second
    val going = ask.giveTo ?: ask.person
    // Nobody is named on a visit when only those chosen above go to it.
    fun namesOn(visit: MovedVisit): List<String> =
        if (opened.people.size == 1 || visit.assignee_ids.all { if (going == null) it in people else it == going }) emptyList()
        else visit.assignee_ids.map(::nameOf)
    val isReady = move != null && error == null && answer?.first == ask && move.save.size + move.remove.size > 0

    fun message(of: DayMove): String {
        ask.giveTo?.let { return AppStrings.translate(locale, "contactsTasks.planGiven", mapOf("name" to nameOf(it))) }
        val first = LocalDate.parse(of.visits.firstOrNull()?.date ?: of.to)
        val last = LocalDate.parse(of.visits.lastOrNull()?.date ?: of.to)
        val days = if (first == last) TimestampFormat.weekdayDate(first, false, locale) else TimestampFormat.dayRange(first, last, locale)
        return AppStrings.translate(locale, "contactsTasks.planMoved", mapOf("when" to days))
    }

    val day = TimestampFormat.fullDay(LocalDate.parse(date), locale)
    PlannerSheet(
        when {
            people.isEmpty() -> t("contactsTasks.planMoveDayTitle", "day" to day)
            onePerson != null -> t("contactsTasks.planMoveVisitsTitle", "name" to nameOf(onePerson.id))
            else -> t("contactsTasks.planMoveVisits")
        },
        onDismiss,
        subtitle = listOfNotNull(
            // A line ends between two names and not inside one.
            onIt.joinToString(", ") { nameOf(it.id).replace(' ', '\u00A0') }.takeIf { onePerson == null },
            day.replaceFirstChar(Char::titlecase),
        ).joinToString("\n").takeIf { people.isNotEmpty() },
        footer = {
            Button(
                onClick = { move?.let { onMove(it.change(), message(it)) } },
                enabled = isReady && !busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(ask.giveTo?.let { t("contactsTasks.planGiveTo", "name" to nameOf(it)) } ?: t("contactsTasks.planMove"))
            }
        },
    ) {
        val showsWhose = people.isEmpty() && onePerson == null && onIt.isNotEmpty()
        val mover = ask.person?.takeIf { opened.people.size > 1 }
        if (showsWhose || mover != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (showsWhose) {
                    Choices(
                        t("contactsTasks.planWhose"),
                        listOf(SelectOption<String?>(null, t("contactsTasks.planEverybody"))) + onIt.map { SelectOption(it.id, nameOf(it.id)) },
                        chosen = ask.person,
                        Modifier.weight(1f),
                    ) { ask = ask.copy(person = it, giveTo = null) }
                }
                if (mover != null) {
                    Choices(
                        t("contactsTasks.planWhoGoes"),
                        (listOf(mover) + opened.people.map { it.id }.filter { it != mover }).map { SelectOption(it, nameOf(it)) },
                        chosen = going,
                        Modifier.weight(1f),
                    ) { ask = ask.copy(giveTo = it.takeIf { id -> id != mover }) }
                }
            }
        }
        BookingDays(
            opened, more, loadWeek,
            people = going?.let(::listOf) ?: onIt.map { it.id },
            dates = listOfNotNull(ask.to ?: move?.to),
            isOpen = { it >= opened.today && (it != date || ask.giveTo != null) && move?.full?.contains(it) != true },
        ) { ask = ask.copy(to = it) }
        when {
            error != null -> LoadError(error, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            move == null -> SkeletonList(rows = bookings.size)
            move.visits.isEmpty() -> Text(
                t("contactsTasks.planMoveNone"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                val byDay = move.visits.map { it.copy(warning = it.warning ?: opened.pastDue(it.task_id, it.date)) }.groupBy { it.date }
                for ((day, visits) in byDay) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        // The day marked above isn't said again. A visit it has no room for goes to another, maybe past the days shown.
                        if (byDay.keys != setOf(move.to) || day !in opened.days) SheetHeading(TimestampFormat.weekdayDate(LocalDate.parse(day), false, locale).replaceFirstChar(Char::titlecase))
                        // The ones to look at come first: another time, then something wrong or nobody going.
                        for (visit in visits.sortedWith(compareBy({ it.was == null }, { it.warning == null && it.assignee_ids.isNotEmpty() }))) {
                            val repeats = opened.task(visit.task_id)?.repeats == true
                            MovedVisitCard(visit, namesOn(visit), repeats)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun <T> Choices(label: String, options: List<SelectOption<T>>, chosen: T, modifier: Modifier, onChoose: (T) -> Unit) {
    Column(modifier) {
        FieldLabel(label)
        SelectField(options = options, selected = chosen, onSelect = onChoose, label = label, fillWidth = true)
    }
}

/** Where one visit lands, before it is saved: the new time, and the one it had when that has to change. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MovedVisitCard(visit: MovedVisit, names: List<String>, repeats: Boolean = false) {
    val locale = LocalAppLocale.current
    fun range(start: String, end: String) = TimestampFormat.timeRange(LocalTime.parse(start), LocalTime.parse(end), locale)
    val was = visit.was
    val quiet = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.75f)
    val small = MaterialTheme.typography.bodySmall
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(visit.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(
                        buildAnnotatedString {
                            withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(range(visit.start, visit.end)) }
                            if (was == null) names.forEach { append(", $it") }
                        },
                        style = small,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (repeats) {
                        Icon(Icons.Outlined.Repeat, contentDescription = t("contactsTasks.repeats"), modifier = Modifier.size(IconSize.Small))
                    }
                }
                if (was != null) Text(t("contactsTasks.planWas", "time" to range(was.start, was.end)), style = small, color = quiet)
            }
            if (was != null && names.isNotEmpty()) Text(names.joinToString(", "), style = small)
            if (visit.assignee_ids.isEmpty()) WarningLine(t("contactsTasks.planNobody"))
            visit.warning?.let { WarningRow(it) }
            if (visit.untold) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Icon(Icons.Outlined.SpeakerNotesOff, contentDescription = null, modifier = Modifier.size(IconSize.Small))
                    Text(t("contactsTasks.planLateUntold", "name" to (visit.customer ?: t("contactsTasks.planTheCustomer"))), style = small)
                }
            }
        }
    }
}
