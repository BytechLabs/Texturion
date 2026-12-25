package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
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
    val onIt = remember { opened.people.filter { person -> bookings.any { it.assignee_id == person.id } } }
    val onePerson = remember { onIt.singleOrNull()?.takeIf { bookings.all { it.assignee_id != null } } }
    // Somebody who is off that day is why the day is being moved.
    val away = remember { onIt.singleOrNull { it.days[date]?.off == true }?.takeIf { onIt.size > 1 } }
    var ask by remember { mutableStateOf(DayMoveAsk(date, person = (onePerson ?: away)?.id)) }
    var answer by remember { mutableStateOf<Pair<DayMoveAsk, DayMove>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var textCustomers by remember { mutableStateOf(true) }
    LaunchedEffect(ask, attempt) {
        error = null
        try {
            answer = ask to loadMove(ask)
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
    val isReady = move != null && error == null && answer?.first == ask && move.save.size + move.remove.size > 0

    fun message(of: DayMove): String {
        ask.giveTo?.let { return AppStrings.translate(locale, "contactsTasks.planGiven", mapOf("name" to nameOf(it))) }
        val first = LocalDate.parse(of.visits.firstOrNull()?.date ?: of.to)
        val last = LocalDate.parse(of.visits.lastOrNull()?.date ?: of.to)
        val days = if (first == last) TimestampFormat.weekdayDate(first, false, locale) else TimestampFormat.dayRange(first, last, locale)
        return AppStrings.translate(locale, "contactsTasks.planMoved", mapOf("when" to days))
    }

    PlannerSheet(
        t("contactsTasks.planMoveDayTitle", "day" to TimestampFormat.fullDay(LocalDate.parse(date), locale)),
        onDismiss,
    ) {
        if (onePerson == null && onIt.isNotEmpty()) {
            Choices(
                t("contactsTasks.planWhose"),
                listOf(null to t("contactsTasks.planEverybody")) + onIt.map { it.id to nameOf(it.id) },
                chosen = ask.person,
            ) { ask = ask.copy(person = it, giveTo = null) }
        }
        ask.person?.takeIf { opened.people.size > 1 }?.let { person ->
            Choices(
                t("contactsTasks.planWhoGoes"),
                (listOf(person) + opened.people.map { it.id }.filter { it != person }).map { it to nameOf(it) },
                chosen = going,
            ) { ask = ask.copy(giveTo = it.takeIf { id -> id != person }) }
        }
        BookingDays(
            opened, more, loadWeek,
            people = going?.let(::listOf) ?: onIt.map { it.id },
            dates = listOfNotNull(ask.to ?: move?.to),
            isOpen = { it >= opened.today && (it != date || ask.giveTo != null) },
        ) { ask = ask.copy(to = it) }
        when {
            error != null -> LoadError(error, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            move == null -> SkeletonList(rows = bookings.size)
            move.visits.isEmpty() -> Text(
                t("contactsTasks.planMoveNone"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (visit in move.visits) MovedVisitCard(visit, visit.assignee_ids.map(::nameOf).takeIf { opened.people.size > 1 }.orEmpty())
            }
        }
        if (!move?.texts.isNullOrEmpty()) {
            SwitchRow(t("contactsTasks.planTextCustomers"), textCustomers) { textCustomers = it }
        }
        Button(
            onClick = { move?.let { onMove(it.change(textCustomers), message(it)) } },
            enabled = isReady && !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) {
            Text(ask.giveTo?.let { t("contactsTasks.planGiveTo", "name" to nameOf(it)) } ?: t("contactsTasks.planMove"))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Choices(label: String, options: List<Pair<String?, String>>, chosen: String?, onChoose: (String?) -> Unit) {
    Column {
        FieldLabel(label)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((id, name) in options) ChoiceChip(label = name, chosen = id == chosen, onClick = { onChoose(id) })
        }
    }
}

@Composable
private fun MovedVisitCard(visit: MovedVisit, names: List<String>) {
    val locale = LocalAppLocale.current
    val day = TimestampFormat.weekdayDate(LocalDate.parse(visit.date), false, locale)
    val time = TimestampFormat.timeRange(LocalTime.parse(visit.start), LocalTime.parse(visit.end), locale)
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("$day, $time", style = MaterialTheme.typography.bodySmall)
            Text(visit.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (names.isNotEmpty()) Text(names.joinToString(", "), style = MaterialTheme.typography.bodySmall)
            visit.warning?.let { WarningRow(it) }
        }
    }
}
