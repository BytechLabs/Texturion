package com.loonext.android.core.snooze

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * #293 — when "later" is.
 *
 * A hand-port of packages/shared/src/snooze.ts, mirrored again in
 * apps/ios/Loonext/Core/SnoozeLogic.swift. A snooze set on this phone has to
 * mean the same instant as the identical tap on a laptop, so what is shared is
 * the SPEC: which presets exist, what hour each lands on, the order they are
 * offered in, the wording, and the rule that decides when one is not offered.
 *
 * The calendar arithmetic is deliberately NOT shared. It uses java.time here
 * and Foundation on iOS because only a real calendar gets DST right — "tomorrow
 * at 8" the night the clocks go forward is not "now plus 24 hours", and a
 * hand-rolled millisecond offset would be wrong twice a year in a way nobody
 * would report as a bug, only as the app being odd.
 *
 * Resolved in the DEVICE's zone, which is the user's zone (#292): the client
 * sends an absolute instant, so the server never guesses a timezone it was not
 * told, and somebody working away from home gets the morning they are in.
 */
object SnoozeTiming {
    /** The hours a deferral lands on, in the user's own clock. */
    const val MORNING_HOUR = 8
    const val AFTERNOON_HOUR = 15
    const val EVENING_HOUR = 18

    /**
     * A preset resolving nearer than this is not offered. At 14:55 "This
     * afternoon" is five minutes away — the thread would blink out and come
     * straight back, which reads as a broken feature rather than a badly
     * chosen time.
     */
    const val MIN_LEAD_MS = 10L * 60L * 1000L

    /** Snoozing further out than this is neither offered nor accepted. */
    const val MAX_DAYS = 365L

    /**
     * The reason a person leaves on a deferral, in characters. This is the
     * `char_length(note) <= 120` CHECK on conversation_snoozes, so the picker
     * stops taking characters exactly where the database stops accepting them
     * rather than turning a thoughtful note into an error on Snooze.
     */
    const val NOTE_MAX = 120
}

enum class SnoozePresetId { LATER_TODAY, THIS_EVENING, TOMORROW, NEXT_WEEK }

/**
 * The wording, one place, so three clients cannot drift apart on it.
 *
 * #228: keys rather than sentences — this map is built at class-init, and a
 * sentence written here could only ever be written in one language.
 */
val SNOOZE_PRESET_KEYS: Map<SnoozePresetId, String> = mapOf(
    SnoozePresetId.LATER_TODAY to "domain.snoozePresetAfternoon",
    SnoozePresetId.THIS_EVENING to "domain.snoozePresetEvening",
    SnoozePresetId.TOMORROW to "domain.snoozePresetTomorrow",
    SnoozePresetId.NEXT_WEEK to "domain.snoozePresetNextWeek",
)

val SNOOZE_PRESET_LABELS: Map<SnoozePresetId, String>
    get() = SNOOZE_PRESET_KEYS.mapValues { (_, key) -> AppStrings.translate(null, key) }

data class SnoozePreset(
    val id: SnoozePresetId,
    val label: String,
    /** The absolute instant it resolves to, epoch milliseconds. */
    val at: Long,
)

/** Days from [date] forward to the next Monday — never 0, always next week. */
fun daysUntilNextMonday(date: LocalDateTime): Long =
    if (date.dayOfWeek == DayOfWeek.SUNDAY) 1L
    // Monday = 1 … Saturday = 6, so Monday itself lands seven days out:
    // "next week" on a Monday is not today.
    else 8L - date.dayOfWeek.value

/**
 * The presets to offer right now, in order, already resolved.
 *
 * Anything at or before `now + MIN_LEAD_MS` is dropped rather than disabled:
 * at 4pm there is no "this afternoon" to offer, and a shorter list is a better
 * answer than a greyed-out button.
 */
fun snoozePresets(
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
    locale: String? = null,
): List<SnoozePreset> {
    val local = LocalDateTime.ofInstant(now, zone)
    val floor = now.toEpochMilli() + SnoozeTiming.MIN_LEAD_MS

    fun at(addDays: Long, hour: Int): Long =
        local.toLocalDate().plusDays(addDays).atTime(hour, 0)
            .atZone(zone).toInstant().toEpochMilli()

    val candidates = listOf(
        SnoozePresetId.LATER_TODAY to at(0, SnoozeTiming.AFTERNOON_HOUR),
        SnoozePresetId.THIS_EVENING to at(0, SnoozeTiming.EVENING_HOUR),
        SnoozePresetId.TOMORROW to at(1, SnoozeTiming.MORNING_HOUR),
        SnoozePresetId.NEXT_WEEK to
            at(daysUntilNextMonday(local), SnoozeTiming.MORNING_HOUR),
    )

    return candidates
        .filter { (_, millis) -> millis > floor }
        .map { (id, millis) ->
            SnoozePreset(
                id,
                AppStrings.translate(locale, SNOOZE_PRESET_KEYS.getValue(id)),
                millis,
            )
        }
}

// ---------------------------------------------------------------------------
// #293 — the other ladder.
// ---------------------------------------------------------------------------

/** How a deferral comes back: quietly, or as something to chase. */
object DeferralKind {
    const val SNOOZE = "snooze"
    const val FOLLOW_UP = "follow_up"
}

enum class FollowUpPresetId { THREE_DAYS, NEXT_WEEK, TWO_WEEKS }

val FOLLOW_UP_PRESET_KEYS: Map<FollowUpPresetId, String> = mapOf(
    FollowUpPresetId.THREE_DAYS to "domain.followUpPresetThreeDays",
    // The SAME key the snooze ladder uses: two ladders, one week, and a second
    // sentence for it would be two names for one Monday.
    FollowUpPresetId.NEXT_WEEK to "domain.snoozePresetNextWeek",
    FollowUpPresetId.TWO_WEEKS to "domain.followUpPresetTwoWeeks",
)

val FOLLOW_UP_PRESET_LABELS: Map<FollowUpPresetId, String>
    get() = FOLLOW_UP_PRESET_KEYS.mapValues { (_, key) -> AppStrings.translate(null, key) }

data class FollowUpPreset(
    val id: FollowUpPresetId,
    val label: String,
    val at: Long,
)

/**
 * When to chase.
 *
 * A SEPARATE ladder from [snoozePresets], and that is the point rather than
 * duplication: "this afternoon" is a meaningful time to pick a thread back up
 * and a meaningless time to chase a quote. Deferring your own next action and
 * waiting on somebody else's answer run on different clocks, so one ladder for
 * both would put three useless options in front of whichever job you were
 * actually doing.
 *
 * All three land on the morning hour, in the user's own clock: a reminder that
 * fires at 11pm is read the next day anyway.
 */
fun followUpPresets(
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
    locale: String? = null,
): List<FollowUpPreset> {
    val local = LocalDateTime.ofInstant(now, zone)
    val floor = now.toEpochMilli() + SnoozeTiming.MIN_LEAD_MS

    fun at(addDays: Long): Long =
        local.toLocalDate().plusDays(addDays).atTime(SnoozeTiming.MORNING_HOUR, 0)
            .atZone(zone).toInstant().toEpochMilli()

    return listOf(
        FollowUpPresetId.THREE_DAYS to at(3),
        FollowUpPresetId.NEXT_WEEK to at(daysUntilNextMonday(local)),
        FollowUpPresetId.TWO_WEEKS to at(14),
    )
        // Every rung here is days out, so the floor cannot bite — but it stays,
        // because the day this gains a "this evening" is the day somebody
        // discovers it silently could.
        .filter { (_, millis) -> millis > floor }
        .map { (id, millis) ->
            FollowUpPreset(
                id,
                AppStrings.translate(locale, FOLLOW_UP_PRESET_KEYS.getValue(id)),
                millis,
            )
        }
}

/** One time "Remind me later" offers. */
data class LaterTime(val label: String, val at: Long)

/**
 * Which ladder "Remind me later" offers, so nobody has to choose between two. With our
 * text the last one, somebody is waiting for their answer and will chase them in days.
 * With theirs the last one, they are waiting for ours.
 */
fun laterKind(lastDirection: String?): String =
    if (lastDirection == MessageDirection.OUTBOUND) DeferralKind.FOLLOW_UP else DeferralKind.SNOOZE

/** The times of one ladder, soonest first. On a Friday "In 3 days" and "Next week" are one Monday, offered once. */
fun laterPresets(
    kind: String,
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
    locale: String? = null,
): List<LaterTime> {
    val times = if (kind == DeferralKind.FOLLOW_UP) {
        followUpPresets(now, zone, locale).map { LaterTime(it.label, it.at) }
    } else {
        snoozePresets(now, zone, locale).map { LaterTime(it.label, it.at) }
    }
    return times.sortedBy { it.at }.distinctBy { it.at }
}

/**
 * Is a custom instant one the API will accept?
 *
 * Mirrors the route's two gates so the picker can say so before the round trip
 * instead of rendering an error the user could have been spared.
 */
fun isSnoozeTargetValid(targetMs: Long, nowMs: Long = System.currentTimeMillis()): Boolean =
    targetMs > nowMs && targetMs - nowMs <= SnoozeTiming.MAX_DAYS * 86_400_000L

/**
 * The SHAPE of a return-time label. Only the shape is decided here; the
 * formatting is the platform's, because a hand-rolled month table is how a
 * product ends up saying "Aug" to somebody whose phone is in French.
 */
enum class SnoozeReturnShape { TODAY, TOMORROW, WEEKDAY, DATE }

fun snoozeReturnShape(
    untilMs: Long,
    nowMs: Long = System.currentTimeMillis(),
    zone: ZoneId = ZoneId.systemDefault(),
): SnoozeReturnShape {
    // Day boundaries, not elapsed hours: 11pm to 1am is "tomorrow", and 1am to
    // 11pm is "today", however few or many hours that is.
    val today = LocalDateTime.ofInstant(Instant.ofEpochMilli(nowMs), zone).toLocalDate()
    val back = LocalDateTime.ofInstant(Instant.ofEpochMilli(untilMs), zone).toLocalDate()
    val days = back.toEpochDay() - today.toEpochDay()
    return when {
        days <= 0L -> SnoozeReturnShape.TODAY
        days == 1L -> SnoozeReturnShape.TOMORROW
        // Inside a week a weekday name is unambiguous and shorter than a date;
        // past that "Thursday" could be any of several, so it has to be a date.
        days < 7L -> SnoozeReturnShape.WEEKDAY
        else -> SnoozeReturnShape.DATE
    }
}

/**
 * Is this row currently deferred by the caller?
 *
 * Computed from the return time rather than the field's presence, matching the
 * server exactly: a snooze whose moment has passed is simply over, with no
 * sweep to run late. An unparseable timestamp counts as NOT deferred — hiding a
 * live thread because a date failed to parse is the one direction this must
 * never fail in.
 */
fun isSnoozed(snoozedUntil: String?, nowMs: Long = System.currentTimeMillis()): Boolean {
    val until = parseServerTime(snoozedUntil) ?: return false
    return until.toEpochMilli() > nowMs
}

/** The sentences a time can stand in: on a conversation, and in the message that says it was set. */
enum class SnoozeLead(val key: String) {
    BACK("thread.snoozeLeadBack"),
    TOAST("thread.snoozeLeadToast"),
}

/**
 * "Reminder at 3:00 PM" / "Reminder tomorrow, 8:00 AM" / "Reminder Thursday,
 * 8:00 AM" / "Reminder Aug 12".
 *
 * No [locale] means the reader's, as in [TimestampFormat].
 */
fun snoozeReturnLabel(
    untilIso: String,
    lead: SnoozeLead = SnoozeLead.BACK,
    locale: String? = null,
    nowMs: Long = System.currentTimeMillis(),
    zone: ZoneId = ZoneId.systemDefault(),
): String {
    val reader = locale ?: TimestampFormat.readerLocale
    val until = parseServerTime(untilIso)
        ?: return AppStrings.translate(reader, "domain.snoozeFallback")
    val day = until.atZone(zone).toLocalDate()
    val time = TimestampFormat.clock(until, zone, reader)
    val returns = when (snoozeReturnShape(until.toEpochMilli(), nowMs, zone)) {
        SnoozeReturnShape.TODAY ->
            AppStrings.translate(reader, "thread.snoozeWhenAt", mapOf("time" to time))
        SnoozeReturnShape.TOMORROW ->
            AppStrings.translate(reader, "thread.snoozeWhenTomorrow", mapOf("time" to time))
        SnoozeReturnShape.WEEKDAY -> AppStrings.translate(
            reader,
            "thread.snoozeWhenWeekday",
            mapOf("weekday" to TimestampFormat.weekday(day.dayOfWeek, reader), "time" to time),
        )
        SnoozeReturnShape.DATE -> AppStrings.translate(
            reader,
            "thread.snoozeWhenDate",
            mapOf("date" to TimestampFormat.shortDate(day, reader)),
        )
    }
    return AppStrings.translate(reader, lead.key, mapOf("when" to returns))
}
