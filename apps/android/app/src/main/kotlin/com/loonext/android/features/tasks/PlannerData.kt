package com.loonext.android.features.tasks

import android.icu.text.ListFormatter
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.model.TaskRepeat
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.pathSegment
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.settings.hasBusinessHours
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale
import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put

internal const val WEEK_DAYS = 7

/** Two weeks are loaded, so a booking can run into the next one. */
internal const val LOADED_DAYS = 14

/** How long a task is booked for when nobody has said. */
private const val USUAL_MINUTES = 120

/** What the server leaves out when it looks for somebody's next free time. */
private const val SHORTEST_GAP = 60L
private const val MIDNIGHT = "00:00"
private const val DAY_MINUTES = 24 * 60L

@Serializable
internal data class PlannerWarning(
    val reason: String,
    val minutes: Int? = null,
    val title: String? = null,
    /** For "due", which is said here and not by the server: the day the task is due. */
    val due: String? = null,
    /** For "picked", which is said here too: the time the customer chose. */
    val pickedAt: String? = null,
    /** For "picked" and "offered": who they are. */
    val customer: String? = null,
)

/** A time that is out with a customer who hasn't answered. */
@Serializable
internal data class HeldTime(
    val task_id: String, val assignee_id: String, val date: String, val start: String, val end: String, val customer: String? = null,
)

/** Dates and times are the workspace's own: "2026-12-24", "13:00". */
@Serializable
internal data class PlannerBooking(
    val id: String,
    val task_id: String,
    /** Null when nobody is going yet. */
    val assignee_id: String? = null,
    val date: String,
    val start: String,
    val end: String,
    val warning: PlannerWarning? = null,
)

@Serializable
internal data class PlannerDay(
    val off: Boolean,
    val start: String,
    val end: String,
    val free: String,
    /** A weekend nobody said they work. */
    val rest: Boolean = false,
)

/** Whole days, both ends included. */
@Serializable
internal data class TimeOff(val id: String, val from: String, val to: String)

@Serializable
internal data class PlannerPerson(
    val id: String,
    val name: String? = null,
    val hours: Map<String, DayHours?> = emptyMap(),
    val own_hours: Boolean = false,
    /** Days they are away, from today or the first day loaded on. */
    val time_off: List<TimeOff> = emptyList(),
    val days: Map<String, PlannerDay> = emptyMap(),
)

/** The customer who can be texted about a task, by the name somebody typed. */
@Serializable
internal data class CustomerText(val customer: String? = null)

@Serializable
internal data class PlannerTask(
    val id: String,
    val title: String,
    /** Whose it is and where, as far as is known. */
    val place: List<String> = emptyList(),
    val due: String? = null,
    val done: Boolean = false,
    val booked: Boolean = false,
    /** It ran for days the week before, so it may need days in these weeks too. */
    val goes_on: Boolean = false,
    /** The last day it was or is booked, once it has had one. */
    val last_day: String? = null,
    /** It is booked again by itself each time it comes round. */
    val repeats: Boolean = false,
    /** How it repeats. */
    val repeat: TaskRepeat? = null,
    val minutes: Int? = null,
    val assignee_ids: List<String> = emptyList(),
    /** Its customer was texted times and picks one. */
    val offer: OfferedDay? = null,
    /** Null when there is no customer to text. */
    val customer_text: CustomerText? = null,
) {
    val placeLine: String? get() = place.joinToString(", ").ifEmpty { null }
}

/** `picked_at` is the time they chose, when somebody has to look at it, and `picked` the visit that makes. */
@Serializable
internal data class OfferedDay(val picked_at: String? = null, val picked: PickedVisit? = null)

@Serializable
internal data class PickedVisit(val date: String, val start: String, val end: String)

@Serializable
internal data class PlannerWeek(
    val today: String,
    val days: List<String>,
    val people: List<PlannerPerson>,
    val tasks: List<PlannerTask>,
    val bookings: List<PlannerBooking>,
    val more_tasks: Boolean = false,
    /** Today, or the next day with work in it once today has none left. */
    val opens_on: String? = null,
    /** Whoever has a visit today they can still be late for. */
    val can_run_late: List<String> = emptyList(),
    val held: List<HeldTime> = emptyList(),
)

@Serializable
internal data class TaskPeople(val task_id: String, val assignee_ids: List<String>)

@Serializable
internal data class TaskReminder(val task_id: String, val on: Boolean)

@Serializable
internal data class BookingChange(
    val save: List<PlannerBooking> = emptyList(),
    val remove: List<String> = emptyList(),
    /** Only in what the server returns for Undo: who was on each task before, and which had reminders. */
    val assignees: List<TaskPeople>? = null,
    val reminders: List<TaskReminder>? = null,
    /** Tasks whose customer could be told about the visit. The server offers the text for it (D317). */
    val texts: List<String>? = null,
    /** They are told that somebody runs late, and at once. */
    val late: Boolean? = null,
    /** Do the same to the visits after this one, for a task that repeats. */
    val later: Boolean? = null,
    val repeat: BookingRepeat? = null,
    /** Only in Undo, sent back as it came: what each repeat said before, and when that was saved. */
    val series: JsonElement? = null,
    val saved_at: String? = null,
)

/**
 * Makes a task repeat from its visit. Without a unit it is what Undo sends back:
 * the task stops repeating and is due when it was before.
 */
@Serializable
internal data class BookingRepeat(
    val task_id: String,
    val unit: String? = null,
    val every: Int? = null,
    val due_on: String? = null,
    val due_at: String? = null,
)

@Serializable
internal data class SavedBookings(
    val week: PlannerWeek,
    val undo: BookingChange,
    /** The first problem with what was saved, on whichever day it is. */
    val warning: PlannerWarning? = null,
    /** The texts it could send about this. None goes before somebody sends it. */
    val offers: List<TextOffer> = emptyList(),
    /** Every time the task repeats is now booked like this. */
    val repeated: Boolean = false,
)

/** What came of saving days off, with the visits still booked on them. */
@Serializable
internal data class SavedTimeOff(val week: PlannerWeek, val id: String, val visits: Int = 0, val first_visit: String? = null)

@Serializable
private data class PlannerAnswer(val week: PlannerWeek)

@Serializable
private data class SaveTimeOff(
    val day: String,
    val days: Int,
    val task: String?,
    val assignee_id: String,
    val from: String,
    val to: String,
    val undo: Boolean,
)

@Serializable
private data class SaveBookings(
    val day: String,
    val days: Int,
    val task: String?,
    val save: List<PlannerBooking>,
    val remove: List<String>,
    val assignees: List<TaskPeople>?,
    val reminders: List<TaskReminder>?,
    val texts: List<String>?,
    val late: Boolean?,
    val later: Boolean?,
    val repeat: BookingRepeat?,
    val series: JsonElement?,
    val saved_at: String?,
)

/** Two times on the clock of the business. */
@Serializable
internal data class VisitTimes(val start: String, val end: String)

/** One visit of a day being moved, where it lands. */
@Serializable
internal data class MovedVisit(
    val task_id: String,
    val title: String,
    val date: String,
    val start: String,
    val end: String,
    val assignee_ids: List<String> = emptyList(),
    val warning: PlannerWarning? = null,
    /** The time it had, when it has to change. */
    val was: VisitTimes? = null,
    /** When somebody runs late: no text reaches this customer. */
    val untold: Boolean = false,
    val customer: String? = null,
    /** The bookings it is made of, one for each person. */
    val ids: List<String> = emptyList(),
)

/** One visit "Book all" proposes. */
@Serializable
internal data class FilledVisit(
    val task_id: String,
    val title: String,
    val date: String,
    val start: String,
    val end: String,
    val assignee_ids: List<String> = emptyList(),
    /** The same weekday, hours and people as the week before. */
    val carried: Boolean = false,
)

/** The first and the last day of each run of days in a row. */
internal fun dayRuns(dates: List<LocalDate>): List<ClosedRange<LocalDate>> = dates.fold(emptyList()) { runs, date ->
    val run = runs.lastOrNull()
    if (run?.endInclusive?.plusDays(1) == date) runs.dropLast(1) + listOf(run.start..date) else runs + listOf(date..date)
}

/** Where a day's visits land when the day is moved, worked out by the server. */
@Serializable
internal data class DayMove(
    val to: String,
    val visits: List<MovedVisit> = emptyList(),
    val save: List<PlannerBooking> = emptyList(),
    val remove: List<String> = emptyList(),
    /** Tasks whose customer could be told about the change. */
    val texts: List<String> = emptyList(),
    /** Days with no room for any of the visits. */
    val full: List<String> = emptyList(),
) {
    fun change() = BookingChange(save, remove, texts = texts)
}

/**
 * What the sheet asks for. Without [to], the server picks the day. The visits of the bookings in [keep] stay where they are.
 * With [isShared], each visit of [person] goes to whoever is free.
 */
internal data class DayMoveAsk(
    val from: String,
    val to: String? = null,
    val person: String? = null,
    val giveTo: String? = null,
    val isShared: Boolean = false,
    val keep: List<String> = emptyList(),
)

/** A day, a time and somebody for every task still to book, worked out by the server. */
@Serializable
internal data class FilledWeek(
    /** Who the tasks nobody is on went to. Null when every task already has somebody. */
    val people: List<String>? = null,
    val visits: List<FilledVisit> = emptyList(),
    val save: List<PlannerBooking> = emptyList(),
    /** Tasks whose customer could be told they are booked. */
    val texts: List<String> = emptyList(),
    /** How many tasks there was no room for. */
    val left: Int = 0,
) {
    /** How many visits only fit in the week after the one on screen. */
    fun later(week: PlannerWeek): Int = visits.count { week.isWeekAfter(it.date) }

    fun without(tasks: Set<String>) = copy(
        visits = visits.filter { it.task_id !in tasks },
        save = save.filter { it.task_id !in tasks },
        texts = texts.filter { it !in tasks },
    )

    fun change() = BookingChange(save, texts = texts)
}

/** What was pressed to open the booking sheet. */
internal data class BookingStart(
    val taskId: String? = null,
    /** The people whose row was pressed. */
    val assigneeIds: List<String> = emptyList(),
    /** The day pressed. Without one, the first day with time left. */
    val date: String? = null,
    val booking: PlannerBooking? = null,
    /** The visit another day comes after: the same people, for the same hours. */
    val after: PlannerBooking? = null,
    /** When a list that isn't saved yet has it. With a [booking] it moves there. */
    val planned: PlannedTime? = null,
)

internal data class PlannedTime(val dates: List<String>, val start: String, val end: String, val warning: PlannerWarning? = null)

/** What the booking sheet holds when it is sent. [taskId] is what was typed when it's a new task. */
internal data class BookingChoice(
    val taskId: String,
    /** Empty when nobody is going yet. */
    val assigneeIds: List<String>,
    val dates: List<String>,
    val start: String,
    val end: String,
    /** Whether the visits after this one change too. */
    val later: Boolean = false,
    /** How often the task happens again, when that was chosen here. */
    val repeat: UsualRepeat? = null,
)

/** Reads and saves weeks. [task] is always among the tasks read, booked or not. */
internal class PlannerApi(
    private val api: ApiClient,
    private val companyId: String,
    /** This one is in every answer, booked or not. */
    private val task: String? = null,
) {
    private fun query(monday: LocalDate) =
        mapOf("day" to monday.toString(), "days" to LOADED_DAYS.toString(), "task" to task)

    suspend fun week(monday: LocalDate): PlannerWeek = api.get("/v1/planner", query(monday), companyId, onlyFresh = true)

    /** The week as the phone last read it (D352). */
    suspend fun keptWeek(monday: LocalDate): PlannerWeek? = api.kept("/v1/planner", query(monday), companyId)

    suspend fun save(monday: LocalDate, change: BookingChange): SavedBookings = api.put(
        "/v1/planner/bookings",
        SaveBookings(
            monday.toString(), LOADED_DAYS, task, change.save, change.remove, change.assignees, change.reminders,
            change.texts, change.late, change.later, change.repeat, change.series, change.saved_at,
        ),
        companyId,
    )

    suspend fun dayMove(ask: DayMoveAsk): DayMove = api.get(
        "/v1/planner/move",
        mapOf(
            "from" to ask.from, "to" to ask.to, "person" to ask.person, "give_to" to ask.giveTo,
            "share" to "true".takeIf { ask.isShared }, "keep" to ask.keep.joinToString(",").ifEmpty { null },
        ),
        companyId,
    )

    /** Where today's visits of [person] land when they are [minutes] late. */
    suspend fun late(person: String, minutes: Int): DayMove =
        api.get("/v1/planner/late", mapOf("person" to person, "by" to minutes.toString()), companyId)

    /** Without [people], the server picks who the tasks nobody is on go to. */
    suspend fun filledWeek(from: String, people: List<String>?): FilledWeek =
        api.get("/v1/planner/fill", mapOf("from" to from, "people" to people?.joinToString(","), "carry" to "true"), companyId)

    /** With [undo], nobody is told: they were not told it was gone either. */
    suspend fun addTimeOff(monday: LocalDate, assigneeId: String, from: String, to: String, undo: Boolean = false): SavedTimeOff =
        api.post(
            "/v1/planner/time-off",
            SaveTimeOff(monday.toString(), LOADED_DAYS, task, assigneeId, from, to, undo),
            companyId,
        )

    suspend fun removeTimeOff(monday: LocalDate, id: String, undo: Boolean = false): PlannerWeek =
        api.deleteReturning<PlannerAnswer>(
            "/v1/planner/time-off/${pathSegment(id)}",
            companyId,
            query = mapOf("day" to monday.toString(), "days" to LOADED_DAYS.toString(), "task" to task, "undo" to undo.toString()),
        ).week

    /** Null [hours] goes back to the company's. */
    suspend fun saveHours(monday: LocalDate, assigneeId: String, hours: Map<String, DayHours>?): PlannerWeek = api.put(
        "/v1/planner/hours",
        buildJsonObject {
            put("day", monday.toString())
            put("days", LOADED_DAYS)
            if (task != null) put("task", task)
            put("assignee_id", assigneeId)
            put("hours", if (hours == null) JsonNull else api.json.encodeToJsonElement(hours))
        },
        companyId,
    )
}

/**
 * Pressing a day picks it. Pressing a later one takes every day up to it, and
 * the next press starts again.
 */
internal fun daysPicked(picked: List<String>, day: String): List<String> {
    val first = picked.singleOrNull() ?: return listOf(day)
    if (day == first) return emptyList()
    if (day < first) return listOf(day)
    val last = LocalDate.parse(day)
    return generateSequence(LocalDate.parse(first)) { it.plusDays(1) }.takeWhile { it <= last }.map { it.toString() }.toList()
}

internal fun mondayOf(date: LocalDate): LocalDate = date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))

internal fun PlannerWeek.task(id: String): PlannerTask? = tasks.firstOrNull { it.id == id }

internal fun PlannerWeek.bookingsOn(personId: String?, date: String): List<PlannerBooking> =
    bookings.filter { it.assignee_id == personId && it.date == date }

/**
 * People whose days here are exactly the same share a row, so a crew on one task is said
 * once. Somebody who is free or away has their own. Every client does the same, and
 * `vectors/planner-rows.json` holds the cases.
 */
internal fun PlannerWeek.rows(dates: List<String>): List<List<PlannerPerson>> = people.groupBy<PlannerPerson, Any> { person ->
    val visits = bookings.filter { it.assignee_id == person.id && it.date in dates }
    if (visits.isEmpty() || dates.any { person.awayOn(it) != null }) person.id
    else dates.map { person.days[it]?.off == true } to visits.map { it.copy(id = "", assignee_id = null) }.toSet()
}.values.toList()

/** Visits that can still move off this day. */
internal fun PlannerWeek.movableOn(date: String): List<PlannerBooking> =
    if (date < today) emptyList() else bookings.filter { it.date == date && task(it.task_id)?.done == false }

/** The days off this one is part of. A weekday they never work isn't one. */
internal fun PlannerPerson.awayOn(date: String): TimeOff? = time_off.firstOrNull { date in it.from..it.to }

/** Whether somebody is off that day while others work, so that their visits start with whoever is free. */
internal fun PlannerWeek.needsCover(personId: String?, date: String): Boolean =
    people.any { it.id == personId && it.awayOn(date) != null } && people.any { it.id != personId && it.days[date]?.off != true }

/**
 * Whether something booked that day still needs somebody, or a problem looked at.
 * An hour outside the working day, or one a customer may still pick, was chosen knowing that: the visit says it.
 */
internal fun PlannerWeek.needsLook(date: String): Boolean =
    movableOn(date).any { it.assignee_id == null || (it.warning != null && it.warning.reason !in setOf("hours", "offered")) }

/** Whether nobody of these can work that day. One of them being off is said beside their name, and on their visit. */
internal fun List<PlannerPerson>.areAllOff(date: String): Boolean =
    isNotEmpty() && all { it.days[date]?.off == true }

/** The Sunday of the week on screen. The one after it is loaded too. */
internal val PlannerWeek.lastDayShown: String get() = days.take(WEEK_DAYS).last()

internal fun PlannerWeek.isWeekAfter(date: String): Boolean =
    date > lastDayShown && date <= LocalDate.parse(lastDayShown).plusDays(WEEK_DAYS.toLong()).toString()

/** Whether any of these people has something that day, or anybody when nobody is named. The task's own visits always count. */
internal fun PlannerWeek.hasWork(people: Collection<String>, date: String, taskId: String? = null): Boolean =
    bookings.any { it.date == date && (people.isEmpty() || it.task_id == taskId || it.assignee_id in people) }

internal fun PlannerTask.isOverdue(today: String): Boolean = due != null && due < today

/**
 * A visit after the day its task is due, while that day can still be met. Moving one of a task that
 * repeats breaks no promise: the repeat made its due date.
 */
internal fun PlannerWeek.pastDue(taskId: String, date: String): PlannerWarning? {
    val task = task(taskId)?.takeIf { !it.done && !it.repeats && !it.isOverdue(today) }
    return task?.due?.takeIf { date > it }?.let { PlannerWarning("due", due = it) }
}

/** Open tasks without a day, the ones due first at the top. */
private fun PlannerWeek.withoutDay(): List<PlannerTask> =
    tasks.filter { !it.done && (!it.booked || it.goes_on) }.sortedWith(compareBy(nullsLast()) { it.due })

/** Its customer still has to answer. */
private val PlannerTask.isPicking: Boolean get() = offer != null && offer.picked_at == null

/** The ones that wait for somebody to give them a day, a customer's answer first. */
internal fun PlannerWeek.toBook(): List<PlannerTask> =
    withoutDay().filterNot { it.isPicking }.sortedByDescending { it.offer != null }

/** The ones whose day is up to the customer. */
internal fun PlannerWeek.offered(): List<PlannerTask> = withoutDay().filter { it.isPicking }

/** Who a booking starts with: the only person there is, else whoever it was made for, else the people on the task. */
internal fun PlannerWeek.likelyPeople(start: BookingStart): List<String> {
    people.singleOrNull()?.let { return listOf(it.id) }
    if (start.planned != null) return start.assigneeIds
    (start.booking ?: start.after)?.let { like -> return visitOf(like).mapNotNull { it.assignee_id } }
    if (start.assigneeIds.isNotEmpty()) return start.assigneeIds
    val known = people.map { it.id }.toSet()
    return start.taskId?.let(::task)?.assignee_ids.orEmpty().filter { it in known }
}

/** With nobody chosen, anybody's time counts. */
private fun PlannerWeek.whoseTime(assigneeId: String?): List<PlannerPerson> =
    if (assigneeId == null) people else people.filter { it.id == assigneeId }

/** The first day this person still has time in, from [from] or today on. A day of rest counts only when it is [from]. */
internal fun PlannerWeek.nextWorkingDay(assigneeId: String?, from: String?): String {
    val anyOf = whoseTime(assigneeId)
    val first = from ?: today
    return days.firstOrNull { date ->
        date >= first && anyOf.any { person ->
            val day = person.days[date]
            day != null && !day.off && (!day.rest || date == from) && day.free < day.end
        }
    } ?: first
}

/** The first day after [date] that this person still has time in. */
internal fun PlannerWeek.workingDayAfter(assigneeId: String?, date: String): String =
    copy(today = LocalDate.parse(date).plusDays(1).toString()).nextWorkingDay(assigneeId, from = null)

/** One day starts when the person is next free, or anybody is with nobody going yet. Several days are whole working days. */
internal fun PlannerWeek.usualTimes(task: PlannerTask?, assigneeId: String?, dates: List<String>): Pair<String, String> {
    val day = whoseTime(assigneeId).mapNotNull { it.days[dates.minOrNull()] }
        .minWithOrNull(compareBy({ it.off }, { it.free }))
        ?: return "08:00" to "10:00"
    if (dates.size > 1) return day.start to day.end
    return day.free to addMinutes(day.free, (task?.minutes ?: USUAL_MINUTES).toLong())
}

/**
 * The time that was worked out, also when somebody goes along. On another day, or with somebody else, a visit that moves
 * keeps the time it has as a [booking], and so does one the customer picked, unless somebody is busy then and another
 * time is free. Anything else gets the time that is free then.
 */
internal fun PlannerWeek.timesInPlan(
    planned: PlannedTime, who: List<String>, people: List<String>, dates: List<String>, booking: PlannerBooking? = null,
): Pair<String, String> {
    if (dates == planned.dates && (people.isEmpty() || people.first() == who.firstOrNull())) return planned.start to planned.end
    val (free, _) = usualTimes(null, people.firstOrNull(), dates)
    val next = free to addMinutes(free, minutesBetween(planned.start, planned.end))
    if (booking == null) return next
    fun clashAt(start: String, end: String) = clashOf(BookingChoice(booking.task_id, people, dates, start, end))?.reason
    // The customer said yes to this time, so another one has to solve something.
    val solves = clashAt(booking.start, booking.end) == "overlap" && clashAt(next.first, next.second) !in listOf("overlap", "hours")
    return if (solves) next else booking.start to booking.end
}

/** "Booked Sam for Thu Jan 2.", "Booked for Thu Jan 2." for somebody who works alone, or where the visit in [was] went: "Moved to Thu Jan 2, 9 – 11 AM." */
internal fun bookedMessage(choice: BookingChoice, week: PlannerWeek, locale: String, was: PlannerBooking? = null): String {
    val day = choice.dates.singleOrNull()
    val dayName = day?.let { TimestampFormat.weekdayDate(LocalDate.parse(it), false, locale) }
    if (was != null && dayName != null && (was.date != day || was.start != choice.start || was.end != choice.end)) {
        val times = TimestampFormat.timeRange(LocalTime.parse(choice.start), LocalTime.parse(choice.end), locale)
        return AppStrings.translate(locale, "contactsTasks.planMoved", mapOf("when" to "$dayName, $times"))
    }
    val days = dayName
        ?: AppStrings.translate(locale, "contactsTasks.planDayCount", mapOf("count" to choice.dates.size.toString()))
    if (choice.assigneeIds.isEmpty()) {
        return AppStrings.translate(locale, "contactsTasks.planBookedNobody", mapOf("when" to days))
    }
    if (choice.assigneeIds == week.people.singleOrNull()?.let { listOf(it.id) }) {
        return AppStrings.translate(locale, "contactsTasks.planBookedAlone", mapOf("when" to days))
    }
    val names = choice.assigneeIds.map { id ->
        week.people.firstOrNull { it.id == id }?.name ?: AppStrings.translate(locale, "contactsTasks.teammate")
    }
    val who = ListFormatter.getInstance(Locale.forLanguageTag(locale)).format(names)
    return AppStrings.translate(locale, "contactsTasks.planBooked", mapOf("who" to who, "when" to days))
}

/** [message], and that every repeat is booked like this when it is. */
internal fun SavedBookings.news(message: String, locale: String): String = listOfNotNull(
    message,
    AppStrings.translate(locale, "contactsTasks.planEveryTime").takeIf { repeated },
).joinToString(" ")

/** The tasks [change] was about. What was taken off is only in what puts it back. */
internal fun SavedBookings.tasksOf(change: BookingChange): List<String> = (change.save + undo.save).map { it.task_id }.distinct()

internal fun addMinutes(time: String, minutes: Long): String = LocalTime.parse(time).plusMinutes(minutes).toString()

internal fun minutesBetween(start: String, end: String): Long =
    Math.floorMod(ChronoUnit.MINUTES.between(LocalTime.parse(start), LocalTime.parse(end)), DAY_MINUTES)

/** From midnight, and past it when the end is the next morning. */
private fun spanOf(start: String, end: String): Pair<Long, Long> {
    val from = minutesBetween(MIDNIGHT, start)
    return from to from + minutesBetween(start, end)
}

/**
 * What is wrong with a booking while it is being made. The drive there and the
 * customer's own hours are only known to the server, so for a visit nobody has
 * changed yet its own warning counts.
 */
internal fun PlannerWeek.clashOf(choice: BookingChoice, editing: List<PlannerBooking> = emptyList()): PlannerWarning? {
    val isAsBooked = editing.isNotEmpty() && choice.dates.size == 1 &&
        editing.mapNotNull { it.assignee_id }.toSet() == choice.assigneeIds.toSet() &&
        editing.all { it.date == choice.dates[0] && it.start == choice.start && it.end == choice.end }
    val late = choice.dates.maxOrNull()?.let { pastDue(choice.taskId, it) }
    if (isAsBooked) return editing.firstNotNullOfOrNull { it.warning } ?: late
    val (from, until) = spanOf(choice.start, choice.end)
    for (date in choice.dates.filter { it >= today }.sorted()) {
        for (person in people.filter { it.id in choice.assigneeIds }) {
            val other = bookings.firstOrNull {
                val (begins, ends) = spanOf(it.start, it.end)
                it.assignee_id == person.id && it.date == date && it.task_id != choice.taskId && begins < until && ends > from &&
                    task(it.task_id)?.done != true
            }
            if (other != null) return PlannerWarning("overlap", title = task(other.task_id)?.title)
            val day = person.days[date] ?: continue
            if (day.off) return PlannerWarning("off")
            val isOutside = from < spanOf(day.start, day.end).first || until > spanOf(day.start, day.end).second
            if (isOutside && hasBusinessHours(person.hours)) return PlannerWarning("hours")
        }
    }
    val maybe = held.firstOrNull {
        val (begins, ends) = spanOf(it.start, it.end)
        it.assignee_id in choice.assigneeIds && it.date in choice.dates && it.task_id != choice.taskId && begins < until && ends > from
    }
    if (maybe != null) return PlannerWarning("offered", customer = maybe.customer)
    val task = task(choice.taskId)
    val picked = task?.offer?.picked ?: return late
    if (choice.dates.singleOrNull() == picked.date && choice.start == picked.start) return late
    return PlannerWarning("picked", pickedAt = task.offer.picked_at, customer = task.customer_text?.customer)
}

/** What keeps somebody from going, and nobody else. */
private val THEIR_OWN = setOf("overlap", "off", "hours", "offered")

/** Who can go, in place of somebody who can't. */
internal data class StandIn(val goes: PlannerPerson, val instead: PlannerPerson)

private fun PlannerWeek.ownClash(choice: BookingChoice, person: PlannerPerson) =
    clashOf(choice.copy(assigneeIds = listOf(person.id)))?.takeIf { it.reason in THEIR_OWN }

/** Whether something keeps [person] from going then. */
internal fun PlannerWeek.isKept(choice: BookingChoice, person: PlannerPerson): Boolean = ownClash(choice, person) != null

/**
 * Who can go at the same time in place of the one the warning is about: somebody on the task, else whoever goes on
 * visits, with the least to do on those days.
 */
internal fun PlannerWeek.standIn(choice: BookingChoice): StandIn? {
    val clash = clashOf(choice) ?: return null
    val instead = people.firstOrNull { it.id in choice.assigneeIds && ownClash(choice, it) == clash } ?: return null
    val onTask = task(choice.taskId)?.assignee_ids.orEmpty()
    fun visitsOf(person: PlannerPerson) = bookings.filter { it.assignee_id == person.id }
    fun minutesOn(person: PlannerPerson) = visitsOf(person).filter { it.date in choice.dates }.sumOf { minutesBetween(it.start, it.end) }
    return people.filter { it.id !in choice.assigneeIds && !isKept(choice, it) }
        .minWithOrNull(compareBy({ it.id !in onTask }, { visitsOf(it).isEmpty() }, ::minutesOn))
        ?.let { StandIn(it, instead) }
}

/** The visit its customer picked, which isn't booked yet. */
internal val PlannerTask.agreed: PlannerBooking?
    get() = offer?.picked?.let { PlannerBooking(id = "", task_id = id, date = it.date, start = it.start, end = it.end) }

/** Everybody booked on the same task at the same time: one visit, which is moved and changed together. */
internal fun PlannerWeek.visitOf(booking: PlannerBooking): List<PlannerBooking> {
    if (booking.assignee_id == null) return listOf(booking)
    return bookings.filter {
        it.id == booking.id || it.assignee_id != null && it.task_id == booking.task_id &&
            it.date == booking.date && it.start == booking.start && it.end == booking.end
    }
}

/** All that can be taken off with a visit: it, and every one of the task's from today on. */
internal fun PlannerWeek.visitsLeft(visit: List<PlannerBooking>): List<List<PlannerBooking>> =
    bookings.filter { it in visit || it.task_id == visit.firstOrNull()?.task_id && it.date >= today }.map(::visitOf).distinct()

/** This week with the days of [more] added, so a booking can be made in any of them. */
internal fun PlannerWeek.withDaysOf(more: Collection<PlannerWeek>): PlannerWeek = more.fold(this) { all, next ->
    val known = all.bookings.map { it.id }.toSet()
    all.copy(
        days = (all.days + next.days).distinct(),
        people = all.people.map { person ->
            person.copy(days = next.people.firstOrNull { it.id == person.id }?.days.orEmpty() + person.days)
        },
        bookings = all.bookings + next.bookings.filter { it.id !in known },
    )
}

/** This week as if [visits] were booked too, so that the next one finds its time beside them. */
internal fun PlannerWeek.withVisits(visits: List<FilledVisit>): PlannerWeek {
    val added = visits.flatMap { visit ->
        visit.assignee_ids.map { PlannerBooking("${visit.task_id}/${visit.date}/${visit.start}/$it", visit.task_id, it, visit.date, visit.start, visit.end) }
    }
    val all = bookings + added
    return copy(
        bookings = all,
        people = people.map { person ->
            val filled = added.filter { it.assignee_id == person.id }.map { it.date }.toSet()
            person.copy(
                days = person.days.mapValues { (date, day) ->
                    if (date !in filled) return@mapValues day
                    day.copy(free = day.nextFree(all.filter { it.assignee_id == person.id && it.date == date }))
                },
            )
        },
    )
}

private fun PlannerDay.nextFree(booked: List<PlannerBooking>): String {
    val (earliest, closes) = minutesBetween(MIDNIGHT, free) to minutesBetween(MIDNIGHT, end)
    var next = earliest
    for ((from, until) in booked.map { spanOf(it.start, it.end) }.sortedBy { it.first }) {
        if (until <= next) continue
        if (from - next >= SHORTEST_GAP) break
        next = until
    }
    return if (next > closes - SHORTEST_GAP) free else addMinutes(MIDNIGHT, next)
}

/**
 * One booking per person per day. A booking already there is changed rather
 * than doubled, and one with nobody on it is filled first.
 */
internal fun PlannerWeek.changeFor(choice: BookingChoice, editing: List<PlannerBooking> = emptyList()): BookingChange {
    val going: List<String?> = choice.assigneeIds.ifEmpty { listOf(null) }
    val edited = editing.map { it.id }.toSet()
    // Bookings no longer needed where they were. A person's own is used again first.
    val spare = editing.filter { it.assignee_id !in going || it.date !in choice.dates }.toMutableList()
    val save = choice.dates.flatMap { date ->
        val sameDay = bookings.filter { it.task_id == choice.taskId && it.date == date }
        val open = sameDay.filter { it.assignee_id == null && it.id !in edited }.toMutableList()
        going.map { person ->
            fun isHere(booking: PlannerBooking) = booking.assignee_id == person && booking.date == date
            val known = editing.firstOrNull(::isHere) ?: sameDay.firstOrNull(::isHere) ?: open.removeFirstOrNull()
                ?: (spare.firstOrNull { it.assignee_id == person } ?: spare.firstOrNull())?.also { spare.remove(it) }
            val id = known?.id ?: UUID.randomUUID().toString()
            PlannerBooking(id, choice.taskId, person, date, choice.start, choice.end)
        }
    }
    return BookingChange(
        save,
        spare.map { it.id },
        later = choice.later.takeIf { it },
        repeat = choice.repeat?.let { BookingRepeat(choice.taskId, it.unit, it.every) },
    )
}

/** Takes visits off. With [later], the ones after them go too. */
internal fun removalOf(bookings: List<PlannerBooking>, later: Boolean) =
    BookingChange(remove = bookings.map { it.id }, later = later.takeIf { it })

/** The week as it will look once [change] is saved. */
internal fun PlannerWeek.applying(change: BookingChange): PlannerWeek {
    val replaced = change.remove.toSet() + change.save.map { it.id }
    val booked = change.save.map { it.task_id }.toSet()
    return copy(
        tasks = tasks.map { if (it.id in booked) it.copy(booked = true, goes_on = false) else it },
        bookings = (bookings.filter { it.id !in replaced } + change.save).sortedWith(compareBy({ it.date }, { it.start })),
    )
}
