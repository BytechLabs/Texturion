package com.loonext.android.features.tasks

import android.os.SystemClock
import android.view.ViewConfiguration
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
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
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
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
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.BesideOrUnderIfNeeded
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.PickerOption
import com.loonext.android.ui.common.SearchablePicker
import com.loonext.android.ui.common.SearchablePickerSheet
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SelectTrigger
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.asToggleButton
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.wrappedGap
import java.time.LocalDate
import kotlinx.coroutines.CancellationException

private fun List<String>.toggled(value: String): List<String> = if (value in this) this - value else this + value

/** Of a double tap on a button that made room for another one in the same place. It isn't for the new one. */
internal class SecondTap {
    private var since: Long? = null

    fun expect() {
        since = SystemClock.uptimeMillis()
    }

    fun isIt(): Boolean = since?.let { SystemClock.uptimeMillis() - it < ViewConfiguration.getDoubleTapTimeout() } == true
}

/** Books a task, or changes a booking. [from] is the day in view, and the earliest one offered when none was pressed. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BookingSheet(
    /** The two weeks it was opened from. */
    opened: PlannerWeek,
    /** Null where nothing is saved yet, so nobody is asked. */
    offers: VisitOffersApi?,
    start: BookingStart,
    from: String?,
    busy: Boolean,
    error: String?,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    onDismiss: () -> Unit,
    /** Also gets every day that was looked at. */
    onBook: (BookingChoice, PlannerWeek) -> Unit,
    /** With true, the visits after it go too. */
    onRemove: (List<PlannerBooking>, Boolean) -> Unit,
    /** The customer was asked to pick instead, so there is nothing to book yet. Gets the words that say so. */
    onOffered: (news: String) -> Unit,
    /** Null on the task's own page, which is right behind this, and where something isn't saved yet. */
    onOpenTask: ((String) -> Unit)?,
    /** The visits that are about to be booked with this one, which isn't booked itself. */
    besides: List<FilledVisit>? = null,
) {
    val locale = LocalAppLocale.current
    val editing = start.booking
    val planned = start.planned
    val more = remember { mutableStateMapOf<String, PlannerWeek>() }
    val looked = remember(opened, more.toMap()) { opened.withDaysOf(more.values) }
    val week = remember(looked, besides) { if (besides == null) looked else looked.withVisits(besides) }

    // A visit already booked is moved: another day or person takes the place of the one chosen.
    var adding by remember { mutableStateOf(editing == null || besides != null) }
    // One that is only planned moves to another day too, unless the job has several.
    val addsDays = adding && (besides == null || (planned?.dates?.size ?: 0) > 1)
    var taskId by remember { mutableStateOf(start.taskId.orEmpty()) }
    var people by remember { mutableStateOf(week.likelyPeople(start)) }
    var dates by remember {
        val likely = people.firstOrNull()
        mutableStateOf(planned?.dates ?: listOf(editing?.date ?: start.date ?: start.after?.let { week.workingDayAfter(likely, it.date) } ?: week.nextWorkingDay(likely, from)))
    }
    val hadCrew = remember { people.size > 1 }
    var typedTimes by remember {
        mutableStateOf((editing ?: start.after)?.takeIf { besides == null }?.let { it.start to it.end } ?: planned?.takeIf { addsDays }?.let { it.start to it.end })
    }
    var later by remember { mutableStateOf(false) }
    var repeat by remember { mutableStateOf<UsualRepeat?>(null) }
    var choosesRepeat by remember { mutableStateOf(false) }
    // D277. What was chosen here is still here after "Back".
    var offering by remember { mutableStateOf(false) }
    // The task's own page adds a day itself, and has the repeat of one that is booked already.
    val addsDay = onOpenTask != null
    val asksRepeat = besides == null && start.after == null && (editing == null || addsDay)
    val moreKey = when {
        week.people.size > 1 -> if (addsDay) "contactsTasks.planAddDayOrPerson" else "contactsTasks.planAddPerson"
        else -> "contactsTasks.planAddDay".takeIf { addsDay }
    }
    val filledIn = listOf(people, dates, typedTimes, later, repeat)
    val opensWith = remember { filledIn }
    // With something to save, nothing here leads away from it.
    val changed = filledIn != opensWith

    val task = week.task(taskId)
    // What the sheet was opened for. Its name leads to its own page.
    val named = task.takeIf { start.taskId != null }
    val (begins, ends) = typedTimes
        ?: planned?.let { week.timesInPlan(it, start.assigneeIds, people, dates, editing ?: task?.agreed) }
        ?: week.usualTimes(task, people.firstOrNull(), dates)
    val visit = editing?.let(week::visitOf).orEmpty()
    val left = week.visitsLeft(visit)
    // The drive there is only known to the server, so what it said counts until something changes.
    val isAsPlanned = planned?.copy(warning = null) == PlannedTime(dates, begins, ends) && people == start.assigneeIds
    val choice = BookingChoice(taskId, people, dates, begins, ends)
    val clash = planned?.warning?.takeIf { isAsPlanned } ?: week.clashOf(choice, visit)
    val swap = clash?.let { week.standIn(choice) }
    val ready = taskId.isNotEmpty() && dates.isNotEmpty() && dates.all { it in week.days } && begins != ends

    // The late ones come first. What has a day already comes up when it is searched for.
    val choices = (week.toBook() + week.offered() + week.tasks.filter { it.booked && !it.goes_on && !it.done }).map { choice ->
        val next = week.bookings.firstOrNull { it.task_id == choice.id && it.date >= week.today }?.takeIf { choice.booked }
        PickerOption(
            choice.id, choice.title,
            description = next?.let { t("contactsTasks.bookedWhen", "when" to TimestampFormat.weekdayDate(LocalDate.parse(it.date), false, locale)) },
            detail = if (next != null) null else { { DueLine(choice, week.today) } },
            isOnlyFound = choice.booked && !choice.goes_on,
        )
    }
    fun choose(id: String) {
        taskId = id
        if (start.assigneeIds.isEmpty()) people = week.likelyPeople(BookingStart(taskId = id))
    }
    if (taskId.isEmpty()) {
        // Which task comes first, on a sheet of its own: the rest has nothing to be about yet.
        SearchablePickerSheet(
            options = choices,
            selected = taskId,
            onPick = ::choose,
            onDismiss = onDismiss,
            title = t("contactsTasks.planBookTask"),
            searchPlaceholder = t("contactsTasks.planTaskSearch"),
            onTyped = { taskId = it },
        )
        return
    }
    if (offering && task != null && offers != null) {
        OfferTimesSheet(
            offers, week, task, people,
            times = chosenTimes(dates, begins, ends),
            minutes = minutesBetween(begins, ends),
            onBack = { offering = false },
            onDismiss = onDismiss,
            onSent = onOffered,
        )
        return
    }

    PlannerSheet(
        named?.title ?: t("contactsTasks.planBookTask"),
        onDismiss,
        subtitle = named?.placeLine,
        onTitle = onOpenTask?.takeIf { named != null && !changed }?.let { open -> { open(taskId) } },
        menu = {
            if (editing != null && task != null && besides == null) {
                VisitMenu(
                    listOfNotNull(
                        moreKey?.takeIf { !adding }?.let { LineAction(t(it)) { adding = true } },
                        LineAction(t("contactsTasks.planRemove")) { onRemove(visit, false) },
                        LineAction(t("contactsTasks.planRemoveLater")) { onRemove(visit, true) }.takeIf { task.repeats },
                        LineAction(t("contactsTasks.planRemoveAll", "count" to left.size.toString())) { onRemove(left.flatten(), false) }
                            .takeIf { !task.repeats && left.size > 1 },
                    ),
                    enabled = !busy,
                )
            }
        },
        footer = {
            if (editing != null && task?.repeats == true && besides == null) {
                SwitchRow(t("contactsTasks.planLaterToo"), later) { later = it }
            }
            InlineError(error)
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val half = Modifier.weight(1f).fillMaxHeight().heightIn(min = 48.dp)
                if (offers != null && canOffer(task, editing, repeat)) {
                    SecondaryButton(onClick = { offering = true }, enabled = !busy, modifier = half) {
                        Text(t("contactsTasks.offerInstead"), textAlign = TextAlign.Center)
                    }
                }
                Button(
                    onClick = {
                        onBook(BookingChoice(taskId, people, dates.sorted(), begins, ends, later, repeat.takeIf { task?.repeats != true }), looked)
                    },
                    enabled = ready && !busy,
                    modifier = half,
                ) {
                    Text(
                        t(
                            when {
                                besides != null -> "contactsTasks.planUseTime"
                                editing == null -> "contactsTasks.planBook"
                                else -> "common.save"
                            },
                        ),
                    )
                }
            }
        },
    ) {
        if (start.taskId == null) {
            SearchablePicker(
                options = choices,
                selected = taskId,
                onSelect = ::choose,
                placeholder = taskId,
                label = t("contactsTasks.planTask"),
                searchPlaceholder = t("contactsTasks.planTaskSearch"),
                fillWidth = true,
                onTyped = { taskId = it },
            )
        }
        if (week.people.size > 1) {
            Column {
                FieldLabel(t("contactsTasks.planWho"))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                ) {
                    for (person in week.people) {
                        val isOff = dates.isNotEmpty() && dates.all { person.days[it]?.off == true }
                        // The warning says what is wrong, and with several going this says for whom.
                        val isStuck = !isOff && people.size > 1 && person.id in people && week.isKept(choice, person)
                        ChoiceChip(
                            label = person.name ?: t("contactsTasks.teammate"),
                            chosen = person.id in people,
                            mark = if (isStuck) Icons.Outlined.WarningAmber else Icons.Outlined.EventBusy.takeIf { isOff },
                            markDescription = t(if (isStuck) "contactsTasks.planNeedsLook" else "contactsTasks.planOff"),
                            onClick = { people = if (adding || hadCrew) people.toggled(person.id) else listOf(person.id) },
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
        BookingDays(
            remember(opened, besides) { if (besides == null) opened else opened.withVisits(besides) },
            more, loadWeek, people, dates, taskId = taskId,
            isOpen = { it >= week.today || it in dates || it == start.date },
        ) { dates = if (addsDays) dates.toggled(it) else listOf(it) }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                BookingTime(t("contactsTasks.planFrom"), begins, Modifier.weight(1f)) {
                    // The length stays the same when the start moves.
                    typedTimes = it to addMinutes(it, minutesBetween(begins, ends))
                }
                BookingTime(t("contactsTasks.planTo"), ends, Modifier.weight(1f)) { typedTimes = begins to it }
            }
            ZoneLine()
            BesideOrUnderIfNeeded(
                trail = {
                    swap?.let { (goes, instead) ->
                        SecondaryButton(
                            onClick = {
                                // They go at the same time.
                                typedTimes = begins to ends
                                people = people.map { if (it == instead.id) goes.id else it }
                            },
                            compact = true,
                        ) {
                            val name = goes.name ?: t("contactsTasks.teammate")
                            // With several going, it says who stays home.
                            Text(
                                if (people.size > 1) {
                                    t("contactsTasks.planReplaceOneWith", "who" to (instead.name ?: t("contactsTasks.teammate")), "name" to name)
                                } else {
                                    t("contactsTasks.planReplaceWith", "name" to name)
                                },
                            )
                        }
                    }
                },
                isMeasured = true,
            ) { place -> Box(place.semantics { liveRegion = LiveRegionMode.Polite }) { clash?.let { WarningRow(it) } } }
        }
        if (task?.repeats == true) {
            // How it does is changed on its own page.
            onOpenTask?.let { open ->
                SelectTrigger(
                    text = task.repeat?.let { repeatSummary(it, locale) } ?: t("contactsTasks.repeats"),
                    label = null,
                    enabled = !busy && !changed,
                    fillWidth = true,
                    goesElsewhere = true,
                ) { open(task.id) }
            }
        } else if (asksRepeat && !choosesRepeat) {
            // Few visits do, so it takes one more press.
            IconTextButton(Icons.Outlined.Repeat, t("contactsTasks.repeat"), onClick = { choosesRepeat = true })
        } else if (asksRepeat) {
            Column {
                FieldLabel(t("contactsTasks.repeat"))
                SelectField(
                    options = listOf(SelectOption<UsualRepeat?>(null, t("contactsTasks.repeatEndsNever"))) +
                        UsualRepeat.entries.map { SelectOption(it, t(it.labelKey)) },
                    selected = repeat,
                    onSelect = { repeat = it },
                    label = t("contactsTasks.repeat"),
                    fillWidth = true,
                )
            }
        }
    }
}

/** What else can be done with a visit, behind one button beside its title. */
@Composable
private fun VisitMenu(actions: List<LineAction>, enabled: Boolean) {
    var isOpen by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { isOpen = true }, enabled = enabled) {
            Icon(Icons.Outlined.MoreHoriz, contentDescription = t("recordMenu.moreActions"))
        }
        ActionMenu(isOpen, onDismiss = { isOpen = false }, actions)
    }
}

/**
 * Two weeks of days to turn on and off, with the ones before and after an arrow
 * away. Those are loaded into [more] by their first day. A day everybody going
 * has off, or one of them is away, is striped and can still be picked.
 */
@Composable
internal fun BookingDays(
    opened: PlannerWeek,
    more: SnapshotStateMap<String, PlannerWeek>,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    /** Empty counts everybody. */
    people: List<String>,
    dates: List<String>,
    /** The task being booked, whose own days are marked whoever is going. */
    taskId: String? = null,
    isOpen: (String) -> Boolean,
    onToggle: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var from by remember { mutableStateOf(LocalDate.parse(opened.days.first())) }
    var daysError by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    val week = remember(opened, more.toMap()) { opened.withDaysOf(more.values) }
    LaunchedEffect(from, attempt) {
        daysError = null
        if (from.toString() in week.days) return@LaunchedEffect
        try {
            more[from.toString()] = loadWeek(from)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            daysError = cause.userMessage(locale)
        }
    }
    val dayOff = t("contactsTasks.planOff")
    val counted = week.people.filter { people.isEmpty() || it.id in people }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val days = (0L until LOADED_DAYS).map { from.plusDays(it).toString() }
        Row(verticalAlignment = Alignment.CenterVertically) {
            FieldLabel(TimestampFormat.dayRange(from, from.plusDays(LOADED_DAYS - 1L), locale), Modifier.weight(1f))
            IconButton(
                onClick = { from = from.minusDays(LOADED_DAYS.toLong()) },
                enabled = from > mondayOf(LocalDate.parse(week.today)),
            ) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = t("contactsTasks.planEarlier")) }
            IconButton(onClick = { from = from.plusDays(LOADED_DAYS.toLong()) }) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = t("contactsTasks.planLater"))
            }
        }
        Row(Modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (day in days.take(WEEK_DAYS)) {
                Text(
                    weekdayHead(LocalDate.parse(day)),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        for (row in days.chunked(WEEK_DAYS)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (day in row) {
                    val on = day in dates
                    val isOff = !on && counted.areAllOff(day)
                    val isBooked = week.hasWork(people, day, taskId)
                    val open = isOpen(day)
                    val date = LocalDate.parse(day)
                    val spoken = TimestampFormat.fullDay(date, locale)
                        .let { if (isBooked) AppStrings.translate(locale, "contactsTasks.planDayBooked", mapOf("day" to it)) else it } +
                        if (isOff) ", $dayOff" else ""
                    val ink = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                    Surface(
                        onClick = { onToggle(day) },
                        enabled = open,
                        shape = MaterialTheme.shapes.small,
                        color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
                        contentColor = if (open) ink else ink.copy(alpha = 0.38f),
                        border = if (!on && day == week.today) todayRing() else null,
                        modifier = Modifier.weight(1f).semantics { contentDescription = spoken }.asToggleButton(on),
                    ) {
                        Box(
                            Modifier.then(if (isOff) Modifier.awayStripes() else Modifier).heightIn(min = 48.dp).clearAndSetSemantics {},
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(date.dayOfMonth.toString(), style = MaterialTheme.typography.bodyMedium)
                            if (isBooked) BookedDot(Modifier.align(Alignment.BottomCenter).padding(bottom = 6.dp))
                        }
                    }
                }
            }
        }
        if (daysError != null) LoadError(daysError, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
    }
}

/** Somebody has something that day. */
@Composable
internal fun BookedDot(modifier: Modifier = Modifier) {
    Box(modifier.size(4.dp).background(LocalContentColor.current, CircleShape))
}

@Composable
internal fun BookingTime(label: String, value: String, modifier: Modifier, enabled: Boolean = true, onChange: (String) -> Unit) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        FieldLabel(label, Modifier.clearAndSetSemantics {})
        TimeButton(label, value, onChange, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled)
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
                WeekdayRow(day, enabled = !busy, closedLabel = t("contactsTasks.planNeverWorks")) { changed ->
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
internal fun PlannerSheet(
    title: String,
    onDismiss: () -> Unit,
    /** Under the title. */
    subtitle: String? = null,
    /** Opens what the title names. */
    onTitle: (() -> Unit)? = null,
    /** Beside the title. */
    menu: @Composable () -> Unit = {},
    /** The phone's own Back goes a step back instead of closing it. */
    onBack: (() -> Unit)? = null,
    closesOnTouch: Boolean = true,
    /** Kept by whoever shows this again, where it was left. */
    scroll: ScrollState = rememberScrollState(),
    /** What saves it. In view however long the rest is. */
    footer: @Composable ColumnScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    AppSheet(
        onDismissRequest = onDismiss,
        closesOnTouch = closesOnTouch,
    ) {
        BackHandler(enabled = onBack != null) { onBack?.invoke() }
        Column(Modifier.testTag("planner-sheet").fillMaxWidth()) {
            Column(
                Modifier.weight(1f, fill = false).verticalScroll(scroll).padding(start = 18.dp, end = 18.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val opens = onTitle?.let {
                        Modifier.clickable(onClickLabel = t("contactsTasks.planOpenTask"), role = Role.Button, onClick = it).heightIn(min = 48.dp)
                    }
                    Column(Modifier.weight(1f).then(opens ?: Modifier), verticalArrangement = Arrangement.Center) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f, fill = false).asHeading())
                            if (onTitle != null) {
                                Icon(
                                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(IconSize.Default),
                                )
                            }
                        }
                        if (subtitle != null) {
                            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    menu()
                }
                content()
            }
            // A switch stands clear of the button under it.
            Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = footer)
        }
    }
}
