package com.loonext.android.features.tasks

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.net.pathSegment
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.features.thread.TitleWithArrow
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.BesideOrUnderIfNeeded
import com.loonext.android.ui.common.ConnectionNotice
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.RecordSubAction
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.asToggleButton
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.isDarkTheme
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * One week of who is doing what. A booking saves as soon as it is made and can
 * be undone; a clash is said, never refused.
 */
@Composable
internal fun Planner(
    graph: AppGraph,
    companyId: String,
    role: String?,
    meUserId: String,
    timezone: String?,
    onClose: () -> Unit,
    onOpenTask: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val planner = remember(companyId) { PlannerApi(graph.api, companyId) }
    val newTask = remember(companyId) { TaskMutations(graph.api) }
    val zone = workspaceZone(timezone)
    val today = LocalDate.now(zone)
    /** Null until the first answer says which day to open on. */
    var picked by remember(companyId) { mutableStateOf<LocalDate?>(null) }
    val date = picked ?: today
    val monday = mondayOf(date)

    var loaded by remember { mutableStateOf<Pair<LocalDate, PlannerWeek>?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var booking by remember { mutableStateOf<BookingStart?>(null) }
    /** The day being moved, and whose visits when it was opened from their row. */
    var moving by remember { mutableStateOf<Pair<String, List<String>>?>(null) }
    /** Who is running late, while that is asked. */
    var late by remember { mutableStateOf<List<String>>(emptyList()) }
    var filling by remember { mutableStateOf(false) }
    /** Whose days off are open. */
    var offFor by remember { mutableStateOf<String?>(null) }
    var hoursFor by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var sheetError by remember { mutableStateOf<String?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val week = loaded?.takeIf { it.first == monday }?.second
    val isOffline by graph.connectionWatch.offline.collectAsState()
    /** It is the week the phone kept, or a newer one couldn't be read. */
    var isOld by remember { mutableStateOf(false) }
    // D352: nothing can be changed then. A visit opens its task, with the address and the notes.
    val isLive = !isOffline && !isOld
    val canBook = isLive && MemberRole.has(role, Capability.CONVERSATIONS_NOTE)
    val canSetHours = isLive && MemberRole.has(role, Capability.SETTINGS_MANAGE)

    LaunchedEffect(monday, refresh) {
        loadError = null
        try {
            val fresh = planner.week(monday)
            // Kept from an earlier day, it may say a day that went by.
            val first = picked ?: fresh.opens_on?.let(LocalDate::parse)?.coerceAtLeast(today) ?: today
            picked = first
            // That week is read next, so this one never shows.
            if (mondayOf(first) != monday) return@LaunchedEffect
            // A save on its way shows its own answer, and this one may be older.
            if (!busy || loaded?.first != monday) loaded = monday to fresh
            isOld = false
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            val old = loaded?.takeIf { it.first == monday }?.second
                ?: planner.keptWeek(monday).takeIf { (cause as? ApiException)?.code == ApiErrorCode.NETWORK }
            if (old == null) {
                loadError = cause.userMessage(locale)
            } else {
                picked = date
                loaded = monday to old
                isOld = true
            }
        }
    }
    /** The tasks that open with no signal. */
    var keptTasks by remember { mutableStateOf(emptySet<String>()) }
    LaunchedEffect(week, isLive) {
        keptTasks = week?.bookings.orEmpty().map { it.task_id }.distinct()
            .filter { graph.api.isKept("/v1/tasks/${pathSegment(it)}", companyId) }.toSet()
    }
    LaunchedEffect(isOffline) {
        if (!isOffline && (loadError != null || isOld)) refresh++
    }
    // A phone with a network that leads nowhere isn't told when it does again.
    LaunchedEffect(isOld, isOffline) {
        while (isOld && !isOffline) {
            delay(TRY_AGAIN_MS)
            refresh++
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            if (event.event in TASK_LIST_EVENTS) refresh++
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refresh++ }
    }
    ResyncOnResume(companyId) { refresh++ }

    fun show(at: LocalDate, next: PlannerWeek) {
        // Another week may be on screen by now, and that one is loaded again.
        if (loaded?.first == at) loaded = at to next else refresh++
    }

    /** Said here, or over the app once the planner has closed. */
    fun say(message: String) {
        if (scope.isActive) scope.launch { snackbar.showSnackbar(message) } else graph.taskNotices.tryEmit(TaskNotice(message))
    }

    fun offerUndo(message: String, undo: suspend () -> Unit) {
        if (!scope.isActive) {
            graph.taskNotices.tryEmit(TaskNotice(message, undo = undo))
            return
        }
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showUndo(message, AppStrings.translate(locale, "thread.undo")) { graph.finish(undo) }
        }
    }

    /** Shows [change] at once and sends it. Null when it could not be saved, and the week is put back. */
    suspend fun send(at: LocalDate, change: BookingChange): SavedBookings? {
        val before = loaded?.takeIf { it.first == at }?.second
        if (before != null) show(at, before.applying(change))
        busy = true
        return try {
            planner.save(at, change).also { show(at, it.week) }
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: ApiDecodeException) {
            // Saved: only the answer could not be read.
            refresh++
            null
        } catch (cause: Exception) {
            if (before != null) show(at, before)
            say(cause.userMessage(locale))
            null
        } finally {
            busy = false
        }
    }

    suspend fun save(change: BookingChange, message: String) {
        val at = monday
        val saved = send(at, change) ?: return
        val tasks = saved.tasksOf(change)
        val undo = suspend {
            send(at, saved.undo)?.let { graph.askToText(companyId, locale, tasks, it.offers) }
            Unit
        }
        val news = saved.news(message, locale)
        graph.askToText(companyId, locale, tasks, saved.offers, TaskNotice(news, undo = undo)) { offerUndo(news, undo) }
    }

    fun failed(cause: Exception) {
        if (scope.isActive) sheetError = cause.userMessage(locale) else say(cause.userMessage(locale))
    }

    /** [current] has every day looked at in the sheet. */
    fun book(choice: BookingChoice, current: PlannerWeek, editing: PlannerBooking?) {
        graph.finish {
            var taskId = choice.taskId
            if (current.task(taskId) == null) {
                busy = true
                sheetError = null
                try {
                    taskId = checkNotNull(newTask.create(companyId, title = taskId)).id
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    failed(cause)
                    return@finish
                } finally {
                    busy = false
                }
            }
            booking = null
            choice.dates.minOrNull()?.let { picked = LocalDate.parse(it) }
            val change = current.changeFor(choice.copy(taskId = taskId), editing?.let(current::visitOf).orEmpty())
            save(change.copy(texts = listOf(taskId)), bookedMessage(choice, current, locale, editing))
        }
    }

    fun remove(bookings: List<PlannerBooking>, later: Boolean) {
        booking = null
        graph.finish {
            save(removalOf(bookings, later), AppStrings.translate(locale, "contactsTasks.planRemoved"))
        }
    }

    /** Sends one change from an open sheet, which stays open and says so when it fails. */
    fun sendFromSheet(work: suspend (LocalDate) -> Unit) {
        val at = monday
        busy = true
        sheetError = null
        graph.finish {
            try {
                work(at)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                failed(cause)
            } finally {
                busy = false
            }
        }
    }

    fun undoable(message: String, undo: suspend () -> PlannerWeek) {
        val at = monday
        offerUndo(message) {
            try {
                show(at, undo())
                refresh++
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                say(cause.userMessage(locale))
            }
        }
    }

    fun saveTimeOff(personId: String, from: String, to: String) = sendFromSheet { at ->
        val saved = planner.addTimeOff(at, personId, from, to)
        show(at, saved.week)
        offFor = null
        undoable(
            listOfNotNull(
                AppStrings.translate(locale, "contactsTasks.planTimeOffSaved"),
                when (saved.visits) {
                    0 -> null
                    1 -> AppStrings.translate(locale, "contactsTasks.planStillBookedOne")
                    else -> AppStrings.translate(locale, "contactsTasks.planStillBookedMany", mapOf("count" to saved.visits.toString()))
                },
            ).joinToString(" "),
        ) { planner.removeTimeOff(at, saved.id, undo = true) }
        // The visits left behind say so, beside the button that moves them.
        saved.first_visit?.let { picked = LocalDate.parse(it) }
    }

    fun removeTimeOff(personId: String, off: TimeOff) = sendFromSheet { at ->
        show(at, planner.removeTimeOff(at, off.id))
        offFor = null
        undoable(AppStrings.translate(locale, "contactsTasks.planTimeOffRemoved")) {
            planner.addTimeOff(at, personId, off.from, off.to, undo = true).week
        }
    }

    fun saveHours(personId: String, hours: Map<String, DayHours>?) {
        sendFromSheet { at ->
            show(at, planner.saveHours(at, personId, hours))
            hoursFor = null
        }
    }

    fun canSetOff(person: PlannerPerson) = isLive && (canSetHours || person.id == meUserId)

    fun openTimeOff(person: PlannerPerson) {
        sheetError = null
        offFor = person.id
    }

    fun open(start: BookingStart) {
        sheetError = null
        if (canBook) booking = start else start.taskId?.let(onOpenTask)
    }

    // It covers the app, which says this otherwise.
    val notice = if (isOffline) t("shell.offline") else t("shell.serverUnreachable").takeIf { isOld }
    ConnectionNotice(notice, Modifier.background(MaterialTheme.colorScheme.background)) {
        LazyColumn(
            Modifier.fillMaxSize().testTag("planner-days"),
            contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item(key = "header") {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        PaperIconButton(Icons.AutoMirrored.Outlined.ArrowBack, t("common.back"), onClick = onClose)
                        Column {
                            ScreenTitle(t("contactsTasks.planner"))
                            ZoneLine(zone = zone)
                        }
                    }
                    if (week != null && canBook) {
                        ToBookLine(
                            week,
                            onBookAll = { filling = true },
                            onPick = { if (it.offer == null) open(BookingStart(taskId = it.id)) else onOpenTask(it.id) },
                        )
                    }
                    WeekSwitcher(monday, isToday = date == today, onToday = { picked = today }) {
                        picked = date.plusWeeks(it)
                    }
                    DayStrip(monday, date, today, week) { picked = it }
                }
            }
            if (week == null) {
                item(key = "waiting") {
                    when {
                        loadError == null -> SkeletonList(rows = 6)
                        isOffline -> Text(
                            t("contactsTasks.planNotKept"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 16.dp),
                        )
                        else -> LoadError(loadError, onRetry = { refresh++ })
                    }
                }
            } else {
                item(key = "day") {
                    BesideOrUnderIfNeeded(
                        trail = {
                            if (canBook && week.movableOn(date.toString()).isNotEmpty()) {
                                SecondaryButton(onClick = { moving = date.toString() to emptyList() }, compact = true) { Text(t("contactsTasks.planMoveDay")) }
                            }
                        },
                        modifier = Modifier.padding(top = 10.dp).heightIn(min = 48.dp),
                    ) { place ->
                        Text(
                            TimestampFormat.fullDay(date, locale).replaceFirstChar(Char::titlecase),
                            style = MaterialTheme.typography.titleMedium,
                            modifier = place.asHeading(),
                        )
                    }
                }
                item(key = "people") {
                    DayCard(
                        week = week,
                        date = date,
                        onBook = { people: List<PlannerPerson> ->
                            open(BookingStart(assigneeIds = people.map { it.id }, date = date.toString()))
                        }.takeIf { canBook },
                        onMove = { people: List<PlannerPerson> -> moving = date.toString() to people.map { it.id } }.takeIf { canBook },
                        onLate = { people: List<PlannerPerson> -> late = people.map { it.id } }.takeIf { canBook },
                        canSetOff = ::canSetOff,
                        onTimeOff = ::openTimeOff,
                        canOpen = { isLive || it.task_id in keptTasks },
                        onOpen = { open(BookingStart(taskId = it.task_id, booking = it)) },
                    )
                }
            }
        }
        if (canBook && week != null) {
            MainActionButton(
                icon = Icons.Outlined.Add,
                contentDescription = t("contactsTasks.planBookTask"),
                onClick = { open(BookingStart()) },
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = 18.dp, bottom = 18.dp),
            )
        }
        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = 76.dp))
    }

    val start = booking
    if (start != null && week != null) {
        BookingSheet(
            opened = week,
            offers = remember(companyId) { VisitOffersApi(graph.api, companyId) },
            start = start,
            from = maxOf(date.toString(), week.today),
            busy = busy,
            error = sheetError,
            loadWeek = planner::week,
            onDismiss = { booking = null },
            onBook = { choice, days -> book(choice, days, start.booking) },
            onRemove = ::remove,
            onOffered = { news ->
                booking = null
                scope.launch { snackbar.showSnackbar(news) }
            },
            onOpenTask = {
                booking = null
                onOpenTask(it)
            },
        )
    }
    moving?.let { (day, people) ->
        if (week != null) {
            MoveDaySheet(
                opened = week,
                date = day,
                people = people,
                busy = busy,
                loadWeek = planner::week,
                loadMove = planner::dayMove,
                onDismiss = { moving = null },
                onMove = { change, message ->
                    moving = null
                    graph.finish { save(change, message) }
                },
            )
        }
    }
    if (late.isNotEmpty() && week != null) {
        RunningLateSheet(
            people = late,
            meUserId = meUserId,
            nameOf = { id -> week.people.firstOrNull { it.id == id }?.name },
            busy = busy,
            load = planner::late,
            onDismiss = { late = emptyList() },
            onMove = { change, message ->
                late = emptyList()
                graph.finish { save(change, message) }
            },
        )
    }
    if (filling && week != null) {
        FillWeekSheet(
            week = week,
            from = maxOf(monday.toString(), week.today),
            busy = busy,
            load = planner::filledWeek,
            loadWeek = planner::week,
            onDismiss = { filling = false },
            onBook = { change, message ->
                filling = false
                graph.finish { save(change, message) }
            },
        )
    }
    val off = offFor
    if (off != null && week != null) {
        TimeOffSheet(
            opened = week,
            people = week.people.filter(::canSetOff),
            startWith = off,
            busy = busy,
            error = sheetError,
            loadWeek = planner::week,
            onDismiss = { offFor = null },
            onSave = { person, from, to -> saveTimeOff(person.id, from, to) },
            onRemove = { person, days -> removeTimeOff(person.id, days) },
            onHours = { person: PlannerPerson ->
                offFor = null
                hoursFor = person.id
            }.takeIf { canSetHours },
        )
    }
    week?.people?.firstOrNull { it.id == hoursFor }?.let { person ->
        PersonHoursSheet(
            person = person,
            busy = busy,
            error = sheetError,
            onDismiss = { hoursFor = null },
            onSave = { saveHours(person.id, it) },
        )
    }
}

@Composable
private fun WeekSwitcher(monday: LocalDate, isToday: Boolean, onToday: () -> Unit, onMove: (Long) -> Unit) {
    BesideOrUnderIfNeeded(
        // Always there, so the arrow beside it never moves from under a thumb.
        trail = { SecondaryButton(onToday, enabled = !isToday, compact = true) { Text(t("contactsTasks.today")) } },
    ) { place ->
        Row(place, verticalAlignment = Alignment.CenterVertically) {
            PaperIconButton(
                Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                t("contactsTasks.planPrevWeek"),
                onClick = { onMove(-1) },
            )
            Text(
                TimestampFormat.dayRange(monday, monday.plusDays(WEEK_DAYS - 1L), LocalAppLocale.current),
                style = MaterialTheme.typography.titleSmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            PaperIconButton(
                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                t("contactsTasks.planNextWeek"),
                onClick = { onMove(1) },
            )
        }
    }
}

@Composable
private fun DayStrip(monday: LocalDate, chosen: LocalDate, today: LocalDate, week: PlannerWeek?, onPick: (LocalDate) -> Unit) {
    val locale = LocalAppLocale.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (offset in 0L until WEEK_DAYS) {
            val day = monday.plusDays(offset)
            val on = day == chosen
            val booked = week?.bookings?.any { it.date == day.toString() } == true
            val needsLook = week?.needsLook(day.toString()) == true
            val everybodyOff = !on && week != null && week.people.areAllOff(day.toString())
            val spoken = listOfNotNull(
                TimestampFormat.fullDay(day, locale),
                t("contactsTasks.planNeedsLook").takeIf { needsLook },
            ).joinToString(", ")
            Surface(
                onClick = { onPick(day) },
                shape = MaterialTheme.shapes.medium,
                color = if (on) MaterialTheme.colorScheme.primary else Color.Transparent,
                contentColor = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onBackground,
                border = if (!on && day == today) todayRing() else null,
                modifier = Modifier.weight(1f).semantics { contentDescription = spoken }.asToggleButton(on),
            ) {
                Column(
                    Modifier.then(if (everybodyOff) Modifier.awayStripes() else Modifier)
                        .heightIn(min = 60.dp).padding(vertical = 7.dp).clearAndSetSemantics {},
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                ) {
                    Text(weekdayHead(day), style = MaterialTheme.typography.labelSmall, maxLines = 1)
                    Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.titleSmall, maxLines = 1)
                    Box(Modifier.size(12.dp), contentAlignment = Alignment.Center) {
                        if (needsLook) {
                            Icon(
                                Icons.Outlined.WarningAmber,
                                contentDescription = null,
                                tint = if (on) MaterialTheme.colorScheme.onPrimary else warningInk(),
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else if (booked) {
                            BookedDot()
                        }
                    }
                }
            }
        }
    }
}

/**
 * Everybody's day: what is booked, a striped band for a day off, and "Nothing
 * booked" for a free one. A crew on the same visits is one row, and people who
 * never work that weekday are one line.
 */
@Composable
private fun DayCard(
    week: PlannerWeek,
    date: LocalDate,
    /** Null for somebody who can look but not book. */
    onBook: ((List<PlannerPerson>) -> Unit)?,
    onMove: ((List<PlannerPerson>) -> Unit)?,
    onLate: ((List<PlannerPerson>) -> Unit)?,
    canSetOff: (PlannerPerson) -> Boolean,
    onTimeOff: (PlannerPerson) -> Unit,
    canOpen: (PlannerBooking) -> Boolean,
    onOpen: (PlannerBooking) -> Unit,
) {
    val day = date.toString()
    val isAlone = week.people.size == 1
    val nobodyYet = week.bookingsOn(null, day)
    val (idle, shown) = week.rows(listOf(day)).partition { (person) ->
        !isAlone && person.days[day]?.off == true && person.awayOn(day) == null && week.bookingsOn(person.id, day).isEmpty()
    }
    val row = @Composable { people: List<PlannerPerson>, note: String? ->
        RowDay(week, people, date, onBook, onMove, onLate, canSetOff, onTimeOff, canOpen, onOpen, note)
    }
    val nothing = t("contactsTasks.planNothing")
    PaperCard(Modifier.fillMaxWidth()) {
        if (nobodyYet.isNotEmpty()) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = warningInk(), modifier = Modifier.size(IconSize.Default))
                    Text(t("contactsTasks.planNobody"), style = MaterialTheme.typography.titleSmall, modifier = Modifier.asHeading())
                }
                BookingCards(week, nobodyYet, isUnderOff = false, canOpen, onOpen)
            }
            RowDivider()
        }
        shown.forEachIndexed { index, people ->
            if (index > 0) RowDivider()
            row(people, nothing)
        }
        if (idle.isNotEmpty()) {
            if (shown.isNotEmpty()) RowDivider()
            var isOpen by remember(day) { mutableStateOf(false) }
            val people = idle.flatten()
            val canPlan = onBook != null || people.any(canSetOff)
            NotWorking(people, isOpen, onToggle = { isOpen = !isOpen }.takeIf { canPlan })
            if (isOpen) idle.forEach { row(it, null) }
        }
    }
}

/** Who never works that day, in one line. It opens to the people, so what is behind a name is never out of reach. */
@Composable
private fun NotWorking(people: List<PlannerPerson>, isOpen: Boolean, onToggle: (() -> Unit)?) {
    val teammate = t("contactsTasks.teammate")
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    val pressable = if (onToggle == null) Modifier else {
        val toggle = { onToggle(); true }
        Modifier.clickable(role = Role.Button, onClick = onToggle)
            .semantics { if (isOpen) collapse(action = toggle) else expand(action = toggle) }
    }
    Row(
        pressable.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.Outlined.EventBusy, contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Default))
        Text(
            if (isOpen) t("contactsTasks.planNeverWorks")
            else t("contactsTasks.planNotWorking", "names" to people.joinToString(", ") { it.name ?: teammate }),
            style = MaterialTheme.typography.bodyMedium,
            color = quiet,
            modifier = Modifier.weight(1f),
        )
        if (onToggle != null) {
            Icon(
                if (isOpen) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}

/** The day of the people in one row, which is the same for all of them. */
@Composable
private fun RowDay(
    week: PlannerWeek,
    people: List<PlannerPerson>,
    date: LocalDate,
    onBook: ((List<PlannerPerson>) -> Unit)?,
    onMove: ((List<PlannerPerson>) -> Unit)?,
    onLate: ((List<PlannerPerson>) -> Unit)?,
    canSetOff: (PlannerPerson) -> Boolean,
    onTimeOff: (PlannerPerson) -> Unit,
    canOpen: (PlannerBooking) -> Boolean,
    onOpen: (PlannerBooking) -> Unit,
    /** Under the name of somebody with nothing booked. */
    note: String?,
) {
    val person = people.first()
    val bookings = week.bookingsOn(person.id, date.toString())
    val off = person.awayOn(date.toString())
    val isFree = bookings.isEmpty() && off == null
    val canBeOff = people.filter(canSetOff)
    val canMove = onMove != null && week.movableOn(date.toString()).any { it.assignee_id == person.id }
    val canBeLate = onLate != null && date.toString() == week.today && person.id in week.can_run_late
    RowNames(
        people,
        note = note.takeIf { isFree },
        actions = listOf(
            RecordAction(ROW_BOOK, "contactsTasks.planBookTask", ActionGroup.PRIMARY, allowed = onBook != null && off == null),
            RecordAction(ROW_LATE, "contactsTasks.planLate", ActionGroup.PRIMARY, allowed = canBeLate),
            RecordAction(ROW_MOVE, "contactsTasks.planMoveVisits", ActionGroup.PRIMARY, allowed = canMove),
            RecordAction(
                ROW_OFF, "contactsTasks.planTimeOff", ActionGroup.PRIMARY,
                allowed = canBeOff.isNotEmpty(),
                // With one of them it is theirs.
                submenu = canBeOff.takeIf { it.size > 1 }.orEmpty()
                    .map { RecordSubAction(it.id, label = it.name ?: t("contactsTasks.teammate")) },
            ),
        ),
    ) { action, whose ->
        when (action) {
            ROW_BOOK -> onBook?.invoke(people)
            ROW_LATE -> onLate?.invoke(people)
            ROW_MOVE -> onMove?.invoke(people)
            ROW_OFF -> onTimeOff(canBeOff.firstOrNull { it.id == whose } ?: canBeOff.first())
        }
    }
    if (!isFree) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (off != null) {
                BesideOrUnderIfNeeded(
                    trail = {
                        if (canMove) SecondaryButton(onClick = { onMove?.invoke(people) }, compact = true) { Text(t("contactsTasks.planMoveVisits")) }
                    },
                    isMeasured = true,
                ) { place -> AwayBand(person, off, date, isBooked = canMove, onTimeOff.takeIf { canSetOff(person) }, place) }
            }
            BookingCards(week, bookings, isUnderOff = off != null, canOpen, onOpen)
        }
    }
}

private const val TRY_AGAIN_MS = 20_000L
private const val ROW_BOOK = "plan-book"
private const val ROW_LATE = "plan-late"
private const val ROW_MOVE = "plan-move"
private const val ROW_OFF = "plan-off"

/** Who shares a row, and behind their names what can be done for them. */
@Composable
private fun RowNames(people: List<PlannerPerson>, note: String?, actions: List<RecordAction>, onSelect: (String, String?) -> Unit) {
    val teammate = t("contactsTasks.teammate")
    // Of several names, a line ends between two of them and not inside one.
    val name = people.singleOrNull()?.let { it.name ?: teammate }
        ?: people.joinToString(", ") { (it.name ?: teammate).replace(' ', '\u00A0') }
    var isOpen by remember { mutableStateOf(false) }
    val canOpen = actions.any { it.allowed }
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    Box {
        Row(
            Modifier.fillMaxWidth()
                .then(if (isOpen) Modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh) else Modifier)
                .then(if (canOpen) Modifier.clickable(role = Role.DropdownList) { isOpen = true } else Modifier)
                .heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = if (people.size > 1) 12.dp else 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (people.size == 1) TaskAvatar(name, memberId = people[0].id) else CrewSign()
            Column(Modifier.weight(1f)) {
                val style = MaterialTheme.typography.titleSmall
                TitleWithArrow(
                    name, Icons.Outlined.KeyboardArrowDown.takeIf { canOpen }, MaterialTheme.colorScheme.onSurface,
                    style.fontWeight ?: FontWeight.Medium, arrowColor = quiet, style = style, maxLines = Int.MAX_VALUE,
                )
                if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = quiet)
            }
        }
        RecordMenu(isOpen, onDismiss = { isOpen = false }, actions, onSelect)
    }
}

/** In the place of a face, for a row that is several people's. */
@Composable
private fun CrewSign() {
    Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
        Icon(
            Icons.Outlined.Group, contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** Somebody's day off. Striped, so nobody takes it for a day with nothing booked. Pressing it changes it. */
@Composable
private fun AwayBand(
    person: PlannerPerson,
    off: TimeOff,
    date: LocalDate,
    /** Visits are still theirs that day, so somebody has to look at it. */
    isBooked: Boolean,
    onTimeOff: ((PlannerPerson) -> Unit)?,
    modifier: Modifier,
) {
    val last = LocalDate.parse(off.to)
    val label = if (last <= date) t("contactsTasks.planOff")
    else t("contactsTasks.planOffDays", "days" to TimestampFormat.dayRange(LocalDate.parse(off.from), last, LocalAppLocale.current))
    val change = t("contactsTasks.planTimeOffTitle", "name" to (person.name ?: t("contactsTasks.teammate")))
    val needsLook = t("contactsTasks.planNeedsLook")
    val pressable = if (onTimeOff == null) Modifier else {
        Modifier.clickable(role = Role.Button) { onTimeOff(person) }
            .semantics { contentDescription = listOfNotNull(change, label, needsLook.takeIf { isBooked }).joinToString(", ") }
    }
    Box(
        modifier.clip(MaterialTheme.shapes.medium).awayStripes().then(pressable).heightIn(min = 48.dp).padding(6.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (isBooked) AwayWords(label, Icons.Outlined.WarningAmber, tint = warningInk(), says = needsLook.takeIf { onTimeOff == null })
        else AwayWords(label, Icons.Outlined.EventBusy)
    }
}

/** The words on a striped band. They sit on a plain patch, so the stripes never run through them. */
@Composable
internal fun AwayWords(label: String, icon: ImageVector? = null, tint: Color = LocalContentColor.current, says: String? = null) {
    Row(
        Modifier.clip(MaterialTheme.shapes.small).background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(horizontal = 6.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (icon != null) Icon(icon, contentDescription = says, tint = tint, modifier = Modifier.size(IconSize.Small))
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

/** Today, everywhere the planner shows days. The one chosen is filled instead. */
@Composable
internal fun todayRing() = BorderStroke(1.5.dp, MaterialTheme.colorScheme.onBackground)

/** A day somebody is off, everywhere the planner shows one. Its shade alone never has to say it. */
@Composable
internal fun Modifier.awayStripes(): Modifier {
    val line = MaterialTheme.colorScheme.outline.copy(alpha = if (isDarkTheme()) 0.55f else 0.35f)
    return background(MaterialTheme.colorScheme.surfaceContainerHigh).drawBehind {
        val gap = 8.dp.toPx()
        clipRect {
            var x = -size.height
            while (x < size.width) {
                drawLine(line, Offset(x, size.height), Offset(x + size.height, 0f), strokeWidth = 1.5.dp.toPx())
                x += gap
            }
        }
    }
}

/**
 * What is waiting for a day, one line until it is pressed, with the customers who are picking one below it. Not there
 * when nothing waits.
 */
@Composable
private fun ToBookLine(week: PlannerWeek, onBookAll: () -> Unit, onPick: (PlannerTask) -> Unit) {
    val waiting = week.toBook()
    val offered = week.offered()
    val counted = waiting.ifEmpty { offered }
    var isOpen by rememberSaveable { mutableStateOf(false) }
    if (counted.isEmpty()) return
    val toggle = { isOpen = !isOpen; true }
    val one = waiting.singleOrNull()
    val isLate = waiting.any { it.offer != null || it.isOverdue(week.today) }
    PaperCard(Modifier.fillMaxWidth()) {
        BesideOrUnderIfNeeded(
            trail = {
                if (waiting.isNotEmpty()) {
                    SecondaryButton(
                        onClick = { if (one != null && !one.goes_on && one.offer == null) onPick(one) else onBookAll() },
                        compact = true,
                    ) { Text(t(if (one != null) "contactsTasks.planBook" else "contactsTasks.planBookAll")) }
                }
            },
            modifier = Modifier.padding(end = 10.dp),
            gap = 0.dp,
            // Where the words of the line start.
            underStart = 48.dp,
            underBottom = 8.dp,
        ) { place ->
            Row(
                place.clickable(role = Role.Button) { isOpen = !isOpen }
                    .semantics { if (isOpen) collapse(action = toggle) else expand(action = toggle) }
                    .heightIn(min = 56.dp).padding(start = 16.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                val quiet = MaterialTheme.colorScheme.onSurfaceVariant
                Icon(
                    when {
                        isLate -> Icons.Outlined.WarningAmber
                        waiting.isEmpty() -> Icons.Outlined.HourglassEmpty
                        else -> Icons.Outlined.Checklist
                    },
                    contentDescription = t("contactsTasks.planNeedsLook").takeIf { isLate },
                    tint = if (isLate) warningInk() else quiet,
                    modifier = Modifier.size(IconSize.Default),
                )
                Text(
                    when {
                        one != null -> t("contactsTasks.planWaitingOne")
                        waiting.isNotEmpty() -> t("contactsTasks.planWaitingMany", "count" to waiting.size.toString())
                        offered.size == 1 -> t("contactsTasks.planPickingOne")
                        else -> t("contactsTasks.planPickingMany", "count" to offered.size.toString())
                    },
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Icon(
                    if (isOpen) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                    contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Default),
                )
            }
        }
        if (isOpen) {
            for (task in waiting + offered) {
                RowDivider()
                ToBookRow(task, week.today) { onPick(task) }
            }
            if (week.more_tasks) {
                RowDivider()
                Box(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) { Muted(t("contactsTasks.planMoreTasks")) }
            }
        }
    }
}

@Composable
private fun BookingCards(week: PlannerWeek, bookings: List<PlannerBooking>, isUnderOff: Boolean, canOpen: (PlannerBooking) -> Boolean, onOpen: (PlannerBooking) -> Unit) {
    for (booking in bookings) {
        val task = week.task(booking.task_id) ?: continue
        val open = { onOpen(booking) }.takeIf { canOpen(booking) }
        BookingCard(booking, task, booking.warning ?: week.pastDue(task.id, booking.date), isUnderOff, open)
    }
}

@Composable
private fun BookingCard(
    booking: PlannerBooking,
    task: PlannerTask,
    warning: PlannerWarning?,
    /** Their day off is said right above, for all of them. */
    isUnderOff: Boolean,
    onOpen: (() -> Unit)?,
) {
    val locale = LocalAppLocale.current
    PlannerCard(onOpen, tint = if (onOpen == null) Color.Transparent else MaterialTheme.colorScheme.primaryContainer) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(
                TimestampFormat.timeRange(LocalTime.parse(booking.start), LocalTime.parse(booking.end), locale),
                style = MaterialTheme.typography.bodySmall,
            )
            if (task.repeats) {
                Icon(Icons.Outlined.Repeat, contentDescription = t("contactsTasks.repeats"), modifier = Modifier.size(IconSize.Small))
            }
        }
        Text(
            task.title,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            textDecoration = TextDecoration.LineThrough.takeIf { task.done },
        )
        task.placeLine?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
        warning?.takeUnless { isUnderOff && it.reason == "off" }?.let { WarningRow(it) }
    }
}

@Composable
private fun ToBookRow(task: PlannerTask, today: String, onOpen: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(task.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            DueLine(task, today)
        }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** Whose turn it is once a customer was texted times: theirs until they answer. */
@Composable
private fun OfferLine(offer: OfferedDay, name: String?) {
    val words = offerLine(offer.picked_at, workspaceNow(), LocalAppLocale.current, name)
    if (offer.picked_at != null) return WarningLine(words, ink = warningInk())
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    SignedLine(Icons.Outlined.HourglassEmpty, words, tint = quiet, ink = quiet)
}

/** The day a task is due, with the triangle once that has passed. Or what its customer has to do with the day. */
@Composable
internal fun DueLine(task: PlannerTask, today: String) {
    task.offer?.let { return OfferLine(it, task.customer_text?.customer) }
    val isLate = task.isOverdue(today)
    val date = if (isLate) task.due else task.last_day ?: task.due
    val day = TimestampFormat.weekdayDate(LocalDate.parse(date ?: return), false, LocalAppLocale.current)
    if (isLate) {
        WarningLine(t("inbox.forYouWhyOverdueSince", "when" to day), ink = warningInk())
    } else {
        Text(
            t(
                when {
                    task.last_day == null -> "contactsTasks.planDue"
                    task.last_day < today -> "contactsTasks.planLastVisit"
                    else -> "contactsTasks.planBookedUntil"
                },
                "day" to day,
            ),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun PlannerCard(
    onClick: (() -> Unit)?,
    tint: Color,
    content: @Composable () -> Unit,
) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = tint,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            (if (onClick == null) Modifier.semantics(mergeDescendants = true) {} else Modifier.clickable(role = Role.Button, onClick = onClick))
                .heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
        ) { content() }
    }
}

@Composable
private fun Muted(text: String) = Text(
    text,
    style = MaterialTheme.typography.bodyMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
)

@Composable
internal fun WarningRow(warning: PlannerWarning) {
    val locale = LocalAppLocale.current
    val words = when (warning.reason) {
        "picked" -> offerLine(warning.pickedAt, workspaceNow(), locale, warning.customer)
        else -> warningText(warning, locale)
    }
    words?.let { WarningLine(it) }
}

@Composable
internal fun WarningLine(text: String, modifier: Modifier = Modifier, ink: Color = Color.Unspecified) =
    SignedLine(Icons.Outlined.WarningAmber, text, tint = warningInk(), ink = ink, modifier = modifier)

/** The sign stands beside the first line, and grows with the words. */
@Composable
private fun SignedLine(sign: ImageVector, text: String, tint: Color, ink: Color, modifier: Modifier = Modifier) {
    val style = MaterialTheme.typography.bodySmall
    val (line, size) = with(LocalDensity.current) { style.lineHeight.toDp() to IconSize.Small.value.sp.toDp() }
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(Modifier.height(line), contentAlignment = Alignment.Center) {
            Icon(sign, contentDescription = null, tint = tint, modifier = Modifier.size(size))
        }
        Text(text, style = style, color = ink)
    }
}

/** Null for a reason this version doesn't know. */
internal fun warningText(warning: PlannerWarning, locale: String): String? = when (warning.reason) {
    "overlap" -> AppStrings.translate(locale, "contactsTasks.planWarnOverlap", mapOf("title" to warning.title.orEmpty()))
    "off" -> AppStrings.translate(locale, "contactsTasks.planWarnOff")
    "travel" -> AppStrings.translate(
        locale,
        "contactsTasks.planWarnTravel",
        mapOf("minutes" to (warning.minutes ?: 0).toString()),
    )
    "window" -> AppStrings.translate(locale, "contactsTasks.planWarnWindow")
    "hours" -> AppStrings.translate(locale, "contactsTasks.planWarnHours")
    "offered" -> if (warning.customer.isNullOrBlank()) {
        AppStrings.translate(locale, "contactsTasks.planWarnOfferedSomebody")
    } else {
        AppStrings.translate(locale, "contactsTasks.planWarnOffered", mapOf("name" to warning.customer))
    }
    "due" -> warning.due?.let {
        AppStrings.translate(
            locale,
            "contactsTasks.planWarnDue",
            mapOf("day" to TimestampFormat.weekdayDate(LocalDate.parse(it), false, locale)),
        )
    }
    else -> null
}
