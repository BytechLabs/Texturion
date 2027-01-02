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
import androidx.compose.foundation.rememberScrollState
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

/**
 * Moves everything on one day, or gives one person's day to somebody else. Shows where each visit lands first.
 * Any of them can stay, or go somewhere else. Somebody who is off that day has theirs go to whoever is free.
 */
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
    var ask by remember { mutableStateOf(DayMoveAsk(date, person = onePerson?.id, isShared = opened.needsCover(onePerson?.id, date))) }
    var answer by remember { mutableStateOf<Pair<DayMoveAsk, DayMove>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    /** What somebody chose instead for a visit, by its first booking. */
    var chosen by remember { mutableStateOf(emptyMap<String, Chosen>()) }
    var changing by remember { mutableStateOf<List<PlannerBooking>?>(null) }
    /** The visit that was changed last. */
    var changed by remember { mutableStateOf<String?>(null) }
    /** "Use this time" stood where "Move" stands. */
    val second = remember { SecondTap() }
    val scroll = rememberScrollState()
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
    val going = if (ask.isShared) null else ask.giveTo ?: ask.person
    // Nobody is named on a visit when only those chosen above go to it.
    fun namesOn(ids: List<String>): List<String> =
        if (opened.people.size == 1 || !ask.isShared && ids.all { if (going == null) it in people else it == going }) emptyList()
        // A line ends between two names and not inside one.
        else ids.map { nameOf(it).replace(' ', '\u00A0') }

    // In the order of the day, which stays the same whatever is pressed.
    val whose = ask.person?.let(::listOf) ?: people
    val crews = bookings.map(opened::visitOf).distinct()
        .filter { crew -> whose.isEmpty() || crew.any { it.assignee_id in whose } }
        .sortedBy { it.first().start }
    fun isKept(crew: List<PlannerBooking>) = crew.first().id in ask.keep

    fun placeOf(crew: List<PlannerBooking>): MovedVisit? {
        val booking = crew.first()
        val own = chosen[booking.id]?.visits?.first() ?: return move?.visits?.firstOrNull { booking.id in it.ids }
        val was = VisitTimes(booking.start, booking.end).takeIf { own.start != booking.start || own.end != booking.end }
        return MovedVisit(own.task_id, own.title, own.date, own.start, own.end, own.assignee_ids, was = was)
    }

    val moving = crews.filterNot(::isKept).mapNotNull { crew -> placeOf(crew)?.let { crew to it } }

    /** What moves beside this visit, and the week without the places the others leave. */
    fun without(days: PlannerWeek, crew: List<PlannerBooking>): Pair<PlannerWeek, List<FilledVisit>> {
        val others = moving.filter { (other) -> other != crew }
        val gone = others.flatMap { (other) -> other.map { it.id } }.toSet()
        return days.copy(bookings = days.bookings.filter { it.id !in gone }) to
            others.map { (_, visit) -> FilledVisit(visit.task_id, visit.title, visit.date, visit.start, visit.end, visit.assignee_ids) }
    }

    fun warningOf(crew: List<PlannerBooking>, visit: MovedVisit): PlannerWarning? {
        val own = chosen[crew.first().id] ?: return visit.warning ?: opened.pastDue(visit.task_id, visit.date)
        val (days, others) = without(own.looked, crew)
        return days.withVisits(others).clashOf(own.choice, crew)
    }

    /** What was worked out, with what somebody chose instead. */
    fun change(of: DayMove): BookingChange {
        val mine = moving.mapNotNull { (crew) -> chosen[crew.first().id]?.let { crew to it.looked.changeFor(it.choice, crew) } }
        val replaced = mine.flatMap { (crew) -> crew.map { it.id } }.toSet()
        return BookingChange(
            save = of.save.filter { it.id !in replaced } + mine.flatMap { (_, change) -> change.save },
            remove = of.remove.filter { it !in replaced } + mine.flatMap { (_, change) -> change.remove },
            texts = (of.texts + mine.map { (crew) -> crew.first().task_id }).distinct(),
        )
    }

    val change = move?.let(::change)?.takeIf { error == null && answer?.first == ask && it.save.size + it.remove.size > 0 }

    /** Nobody gave one of them to somebody else again. */
    val givesAll = moving.all { (crew, visit) -> crew.first().id !in chosen || ask.giveTo in visit.assignee_ids }

    fun message(): String {
        if (ask.isShared) return AppStrings.translate(locale, "common.saved")
        ask.giveTo?.let {
            return if (givesAll) AppStrings.translate(locale, "contactsTasks.planGiven", mapOf("name" to nameOf(it)))
            else AppStrings.translate(locale, "common.saved")
        }
        val days = moving.map { (_, visit) -> LocalDate.parse(visit.date) }.sorted()
        val (first, last) = days.first() to days.last()
        val said = if (first == last) TimestampFormat.weekdayDate(first, false, locale) else TimestampFormat.dayRange(first, last, locale)
        return AppStrings.translate(locale, "contactsTasks.planMoved", mapOf("when" to said))
    }

    changing?.let { crew ->
        val booking = crew.first()
        val visit = placeOf(crew)?.takeUnless { isKept(crew) }
        val booked = crew.mapNotNull { it.assignee_id }
        val (days, others) = without(opened, crew)
        BookingSheet(
            opened = days,
            offers = null,
            start = BookingStart(
                taskId = booking.task_id,
                assigneeIds = visit?.assignee_ids ?: booked,
                booking = booking,
                planned = PlannedTime(listOf(visit?.date ?: date), visit?.start ?: booking.start, visit?.end ?: booking.end, visit?.warning),
            ),
            from = null,
            busy = false,
            error = null,
            loadWeek = loadWeek,
            onDismiss = { changing = null },
            onBook = { choice, looked ->
                second.expect()
                // Put back where it is, it stays.
                val isThere = choice.dates == listOf(date) && choice.start == booking.start && choice.end == booking.end &&
                    choice.assigneeIds.toSet() == booked.toSet()
                if (!isThere) chosen = chosen + (booking.id to Chosen(choice, looked))
                ask = ask.copy(keep = if (isThere) (ask.keep + booking.id).distinct() else ask.keep - booking.id)
                changed = booking.id
                changing = null
            },
            onRemove = { _, _ -> },
            onOffered = {},
            onOpenTask = null,
            besides = others,
        )
        return
    }

    val day = TimestampFormat.fullDay(LocalDate.parse(date), locale)
    PlannerSheet(
        when {
            people.isEmpty() -> t("contactsTasks.planMoveDayTitle", "day" to day)
            onePerson != null -> t("contactsTasks.planMoveVisitsTitle", "name" to nameOf(onePerson.id))
            else -> t("contactsTasks.planMoveVisits")
        },
        onDismiss,
        scroll = scroll,
        subtitle = listOfNotNull(
            // A line ends between two names and not inside one.
            onIt.joinToString(", ") { nameOf(it.id).replace(' ', '\u00A0') }.takeIf { onePerson == null },
            day.replaceFirstChar(Char::titlecase),
        ).joinToString("\n").takeIf { people.isNotEmpty() },
        footer = {
            Button(
                onClick = { change?.takeUnless { second.isIt() }?.let { onMove(it, message()) } },
                enabled = change != null && !busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                val giveTo = ask.giveTo
                Text(
                    when {
                        giveTo == null -> t("contactsTasks.planMove")
                        givesAll -> t("contactsTasks.planGiveTo", "name" to nameOf(giveTo))
                        else -> t("common.save")
                    },
                )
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
                    ) {
                        // Nothing chosen so far is about somebody else's visits.
                        ask = ask.copy(person = it, giveTo = null, isShared = opened.needsCover(it, date), keep = emptyList())
                        chosen = emptyMap()
                    }
                }
                if (mover != null) {
                    Choices(
                        t("contactsTasks.planWhoGoes"),
                        listOf(SelectOption<String?>(mover, nameOf(mover)), SelectOption<String?>(null, t("contactsTasks.planWhoeverIsFree"))) +
                            opened.people.filter { it.id != mover }.map { SelectOption<String?>(it.id, nameOf(it.id)) },
                        chosen = going,
                        Modifier.weight(1f),
                    ) {
                        ask = ask.copy(giveTo = it.takeIf { id -> id != mover }, isShared = it == null)
                        chosen = emptyMap()
                    }
                }
            }
        }
        BookingDays(
            opened, more, loadWeek,
            people = going?.let(::listOf) ?: (if (ask.isShared) opened.people else onIt).map { it.id },
            dates = listOfNotNull(ask.to ?: move?.to),
            isOpen = { it >= opened.today && (it != date || ask.giveTo != null || ask.isShared) && move?.full?.contains(it) != true },
        ) { ask = ask.copy(to = it) }
        // What is still being worked out keeps its place, and a visit that is over by now has none.
        val rows = crews.map { it to placeOf(it) }.filter { (crew, visit) -> visit != null || isKept(crew) || answer?.first != ask }
        // The day marked above isn't said again. A visit it has no room for goes to another, maybe past the days shown.
        fun isElsewhere(visit: MovedVisit) = visit.date != (ask.to ?: move?.to) || visit.date !in opened.days
        fun dayName(of: String) = TimestampFormat.weekdayDate(LocalDate.parse(of), false, locale)
        when {
            error != null -> LoadError(error, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            move == null -> SkeletonList(rows = bookings.size)
            rows.isEmpty() -> Text(
                t("contactsTasks.planMoveNone"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((crew, visit) in rows) {
                    val (id, task, _, _, begins, ends) = crew.first()
                    val title = visit?.title ?: opened.task(task)?.title.orEmpty()
                    val stays = isKept(crew)
                    VisitRow(
                        title,
                        isOn = !stays,
                        onToggle = { isOn: Boolean -> ask = ask.copy(keep = if (isOn) ask.keep - id else ask.keep + id) }.takeIf { rows.size > 1 },
                        onOpen = { changing = crew },
                        isShown = id == changed,
                    ) {
                        if (visit != null && !stays) {
                            WhereItLands(
                                visit.copy(warning = warningOf(crew, visit)),
                                namesOn(visit.assignee_ids),
                                repeats = opened.task(task)?.repeats == true,
                                day = dayName(visit.date).takeIf { isElsewhere(visit) },
                                isShared = ask.isShared,
                            )
                        } else {
                            val time = TimestampFormat.timeRange(LocalTime.parse(begins), LocalTime.parse(ends), locale)
                            val names = namesOn(crew.mapNotNull { it.assignee_id })
                            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            Text(
                                if (!stays) time else (listOf(t("contactsTasks.planStays", "when" to time)) + names).joinToString(", "),
                                style = MaterialTheme.typography.bodySmall,
                            )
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

/** One visit of a list that can only be read. */
@Composable
internal fun MovedVisitCard(visit: MovedVisit, names: List<String>) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) { WhereItLands(visit, names) }
    }
}

/** Where one visit lands, before it is saved: the new time, and the one it had when that has to change. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WhereItLands(
    visit: MovedVisit,
    names: List<String>,
    repeats: Boolean = false,
    /** Said where the day isn't plain. */
    day: String? = null,
    /** Somebody else goes, so the names are what is new. The time is too only when it changed. */
    isShared: Boolean = false,
) {
    val locale = LocalAppLocale.current
    fun range(start: String, end: String) = TimestampFormat.timeRange(LocalTime.parse(start), LocalTime.parse(end), locale)
    val was = visit.was
    val quiet = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.75f)
    val small = MaterialTheme.typography.bodySmall
    val strong = SpanStyle(fontWeight = FontWeight.SemiBold)
    Text(visit.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(
                buildAnnotatedString {
                    withStyle(if (isShared && was == null && day == null) SpanStyle() else strong) { append(listOfNotNull(day?.replaceFirstChar(Char::titlecase), range(visit.start, visit.end)).joinToString(", ")) }
                    if (was == null && names.isNotEmpty()) {
                        append(", ")
                        withStyle(if (isShared) strong else SpanStyle()) { append(names.joinToString(", ")) }
                    }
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
    if (was != null && names.isNotEmpty()) Text(names.joinToString(", "), style = small, fontWeight = FontWeight.SemiBold.takeIf { isShared })
    if (visit.assignee_ids.isEmpty()) WarningLine(t("contactsTasks.planNobody"))
    visit.warning?.let { WarningRow(it) }
    if (visit.untold) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Icon(Icons.Outlined.SpeakerNotesOff, contentDescription = null, modifier = Modifier.size(IconSize.Small))
            Text(t("contactsTasks.planLateUntold", "name" to (visit.customer ?: t("contactsTasks.planTheCustomer"))), style = small)
        }
    }
}
