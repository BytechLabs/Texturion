package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.settings.TimeButton
import com.loonext.android.features.settings.WeekdayRow
import com.loonext.android.features.settings.hasBusinessHours
import com.loonext.android.features.settings.isValidDayWindow
import com.loonext.android.features.settings.toFormState
import com.loonext.android.features.settings.usualWeek
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.PickerOption
import com.loonext.android.ui.common.SearchablePicker
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.asToggleButton
import java.time.LocalDate

private fun List<String>.toggled(value: String): List<String> = if (value in this) this - value else this + value

/** Books a task, or changes a booking. [from] is the earliest day offered when no day was pressed. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BookingSheet(
    week: PlannerWeek,
    start: BookingStart,
    from: String,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onBook: (BookingChoice) -> Unit,
    onRemove: (List<PlannerBooking>) -> Unit,
    onOpenTask: (String) -> Unit,
) {
    val editing = start.booking
    var taskId by remember { mutableStateOf(start.taskId.orEmpty()) }
    var people by remember { mutableStateOf(week.likelyPeople(start)) }
    var dates by remember {
        mutableStateOf(listOf(editing?.date ?: start.date ?: week.nextWorkingDay(people.firstOrNull(), from)))
    }
    var typedTimes by remember { mutableStateOf(editing?.let { it.start to it.end }) }
    var remind by remember { mutableStateOf<Boolean?>(null) }

    val task = week.task(taskId)
    val (begins, ends) = typedTimes
        ?: week.usualTimes(task, people.firstOrNull(), dates)
    val everyBooking = week.bookings.filter { it.task_id == taskId }
    val reminder = task?.reminderFor(dates, begins)
    val ready = taskId.isNotEmpty() && dates.isNotEmpty() && begins != ends

    PlannerSheet(if (start.taskId == null) t("contactsTasks.planBookTask") else task?.title.orEmpty(), onDismiss) {
        if (start.taskId == null) {
            SearchablePicker(
                options = week.tasks.filter { !it.done }.sortedBy { it.booked }.map { PickerOption(it.id, it.title) },
                selected = taskId,
                onSelect = {
                    taskId = it
                    remind = null
                    if (start.assigneeId == null) people = week.likelyPeople(BookingStart(taskId = it))
                },
                placeholder = taskId.ifEmpty { t("contactsTasks.planTaskPlaceholder") },
                label = t("contactsTasks.planTask"),
                searchPlaceholder = t("contactsTasks.planTaskSearch"),
                fillWidth = true,
                openAtStart = true,
                onTyped = { taskId = it },
            )
        }
        if (week.people.size > 1) {
            Column {
                SectionLabel(t("contactsTasks.planWho"))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (person in week.people) {
                        ChoiceChip(
                            label = person.name ?: t("contactsTasks.teammate"),
                            chosen = person.id in people,
                            onClick = { people = people.toggled(person.id) },
                        )
                    }
                    ChoiceChip(
                        label = t("contactsTasks.planNobody"),
                        chosen = people.isEmpty(),
                        onClick = { people = emptyList() },
                    )
                }
            }
        }
        BookingDays(week, people, dates, pressed = start.date) { dates = dates.toggled(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            BookingTime(t("contactsTasks.planFrom"), begins, Modifier.weight(1f)) {
                // The length stays the same when the start moves.
                typedTimes = it to addMinutes(it, minutesBetween(begins, ends))
            }
            BookingTime(t("contactsTasks.planTo"), ends, Modifier.weight(1f)) { typedTimes = begins to it }
        }
        if (reminder != null) {
            SwitchRow(
                label = reminder.customer?.let { t("contactsTasks.planRemind", "name" to it) }
                    ?: t("contactsTasks.planRemindCustomer"),
                checked = remind ?: reminder.on,
                onChange = { remind = it },
            )
        }
        Column {
            InlineError(error)
            Button(
                onClick = {
                    onBook(BookingChoice(taskId, people, dates.sorted(), begins, ends, remind.takeIf { reminder != null }))
                },
                enabled = ready && !busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(t(if (editing == null) "contactsTasks.planBook" else "common.save")) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (task != null) SecondaryButton(onClick = { onOpenTask(task.id) }, compact = true) { Text(t("contactsTasks.planOpenTask")) }
                if (editing != null) {
                    SecondaryButton(compact = true, onClick = { onRemove(listOf(editing)) }, enabled = !busy) {
                        Text(t("contactsTasks.planRemove"))
                    }
                    if (everyBooking.size > 1) {
                        SecondaryButton(compact = true, onClick = { onRemove(everyBooking) }, enabled = !busy) {
                            Text(t("contactsTasks.planRemoveAll", "count" to everyBooking.size.toString()))
                        }
                    }
                }
            }
        }
    }
}

/** Two weeks of days to turn on and off. A day everybody going has off is muted, and can still be picked. */
@Composable
private fun BookingDays(
    week: PlannerWeek,
    people: List<String>,
    dates: List<String>,
    pressed: String?,
    onToggle: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val counted = week.people.filter { people.isEmpty() || it.id in people }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SectionLabel(t("contactsTasks.planDays"))
        Row(Modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (day in week.days.take(WEEK_DAYS)) {
                Text(
                    TimestampFormat.shortWeekday(LocalDate.parse(day), locale),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        for (row in week.days.chunked(WEEK_DAYS)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (day in row) {
                    val on = day in dates
                    val everyoneOff = counted.all { it.days[day]?.off == true }
                    val open = day >= week.today || on || day == pressed
                    val date = LocalDate.parse(day)
                    val spoken = TimestampFormat.fullDay(date, locale)
                    val ink = when {
                        on -> MaterialTheme.colorScheme.onPrimary
                        everyoneOff -> MaterialTheme.colorScheme.onSurfaceVariant
                        else -> MaterialTheme.colorScheme.onSurface
                    }
                    Surface(
                        onClick = { onToggle(day) },
                        enabled = open,
                        shape = MaterialTheme.shapes.small,
                        color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
                        contentColor = if (open) ink else ink.copy(alpha = 0.38f),
                        modifier = Modifier.weight(1f).semantics { contentDescription = spoken }.asToggleButton(on),
                    ) {
                        Text(
                            date.dayOfMonth.toString(),
                            style = MaterialTheme.typography.bodyMedium,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.heightIn(min = 48.dp).wrapContentHeight().clearAndSetSemantics {},
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun BookingTime(label: String, value: String, modifier: Modifier, onChange: (String) -> Unit) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SectionLabel(label, Modifier.clearAndSetSemantics {})
        TimeButton(label, value, onChange, Modifier.fillMaxWidth().heightIn(min = 48.dp))
    }
}

/** The week one person works. Null sent to [onSave] goes back to the company's hours. */
@Composable
internal fun PersonHoursSheet(
    person: PlannerPerson,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (Map<String, DayHours>?) -> Unit,
) {
    var days by remember { mutableStateOf(if (hasBusinessHours(person.hours)) toFormState(person.hours) else usualWeek()) }
    val name = person.name ?: t("contactsTasks.teammate")
    PlannerSheet(t("contactsTasks.planHoursTitle", "name" to name), onDismiss) {
        Column {
            for (day in days) {
                WeekdayRow(day, enabled = !busy) { changed ->
                    days = days.map { if (it.weekday == changed.weekday) changed else it }
                }
            }
        }
        Column {
            InlineError(error)
            Button(
                onClick = { onSave(days.filter { it.enabled }.associate { it.weekday to DayHours(it.open, it.close) }) },
                enabled = !busy && days.all { !it.enabled || isValidDayWindow(it.open, it.close) },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(t("common.save")) }
            if (person.own_hours) {
                SecondaryButton(onClick = { onSave(null) }, enabled = !busy, compact = true) { Text(t("contactsTasks.planCompanyHours")) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlannerSheet(title: String, onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    AppSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier
                .testTag("planner-sheet")
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.asHeading())
            content()
        }
    }
}
