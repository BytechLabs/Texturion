package com.loonext.android.core.oncall

import com.loonext.android.core.i18n.AppStrings
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * #244 — the windows and the words for "who is holding the phone tonight".
 *
 * Hand-port of `packages/shared/src/on-call.ts`; `OnCallTest` carries the same
 * cases as the TS and Swift suites.
 *
 * PRESETS, NOT A DATETIME BUILDER. The decision a contractor is making is "Dana
 * has tonight", not a pair of ISO instants. A start/end picker turns a
 * five-second choice into a form, and a form does not get filled in from a van.
 */
object OnCall {

    const val EVENING_START_HOUR = 18
    const val MORNING_END_HOUR = 8

    data class Window(val startsAt: String, val endsAt: String)

    data class Preset(val key: String, val label: String)

    /**
     * #228 — how every sentence in this object reaches a reader.
     *
     * `t()` is `@Composable` and this object is not: it is a plain `object`
     * whose constants are read at class-init, long before any composition
     * exists. So each sentence is a KEY, resolved by a function that takes the
     * reader's language LAST and DEFAULTED — the shape `AppLock.headline` and
     * `ongoingStatusLabel` already use.
     *
     * The old `const val` names are kept as properties over those functions, so
     * a call site that has not been given a reader keeps rendering exactly what
     * it rendered before rather than a bare key. A screen that HAS one should
     * move to the `…_KEY` constant and `t()`, or to the locale-taking function
     * beside it.
     */
    private fun say(key: String, locale: String? = null): String =
        AppStrings.translate(locale, key)

    const val PRESET_TONIGHT_KEY = "domain.onCallPresetTonight"
    const val PRESET_WEEKEND_KEY = "domain.onCallPresetWeekend"
    const val PRESET_WEEK_KEY = "domain.onCallPresetWeek"

    /** The three offers, in the reader's language. */
    fun presets(locale: String? = null): List<Preset> = listOf(
        Preset("tonight", say(PRESET_TONIGHT_KEY, locale)),
        Preset("weekend", say(PRESET_WEEKEND_KEY, locale)),
        Preset("week", say(PRESET_WEEK_KEY, locale)),
    )

    /** When a choice starts and ends. Mirrors `onCallWindowLine` in shared. */
    fun windowLine(window: Window, now: Date, locale: String? = null, time: (String) -> String): String {
        val end = time(window.endsAt)
        // Both are written the same way, so the earlier text is the earlier time.
        return if (window.startsAt <= iso(now.time)) {
            AppStrings.translate(locale, "domain.onCallUntilTime", mapOf("end" to end))
        } else {
            AppStrings.translate(locale, "domain.onCallFromTo", mapOf("start" to time(window.startsAt), "end" to end))
        }
    }

    /**
     * What happens to a call after hours while nobody is on call, under the
     * workspace's own setting. With no hours set there is no "after hours".
     * Mirrors `nobodyOnCallKey` in shared.
     */
    fun nobodyKey(isAlone: Boolean, hasHours: Boolean, afterHoursCalls: String): String {
        val goesToVoicemail = hasHours && afterHoursCalls == "voicemail"
        return when {
            isAlone && goesToVoicemail -> "domain.onCallAloneVoicemail"
            isAlone -> "domain.onCallAlone"
            !hasHours || afterHoursCalls == "ring_everyone" -> "domain.onCallNobody"
            goesToVoicemail -> "domain.onCallNobodyVoicemail"
            else -> "domain.onCallNobodyRings"
        }
    }

    const val UNTIL_KEY = "domain.onCallUntil"
    val UNTIL: String get() = say(UNTIL_KEY)

    /**
     * What being on call changes about a call after hours. Both other settings
     * ring only the person on call. Mirrors `onCallRingsKey` in shared.
     */
    fun ringsKey(hasHours: Boolean, afterHoursCalls: String): String = when {
        !hasHours -> "domain.onCallNoHours"
        afterHoursCalls == "ring_everyone" -> "domain.onCallRingsEveryone"
        else -> "domain.onCallRingsOnlyThem"
    }

    const val READ_ONLY_KEY = "domain.onCallReadOnly"

    /**
     * One whole sentence rather than a name glued to a fragment: the verb sits
     * in a different place in the two languages, and a sentence assembled from
     * pieces can only ever be assembled in one word order.
     */
    fun line(name: String, until: String, locale: String? = null): String =
        AppStrings.translate(
            locale,
            "domain.onCallLine",
            mapOf("name" to name, "until" to until),
        )

    // -- #244 the unclaimed-page banner ------------------------------------

    /** Unclaimed. Says what is owed, not what happened. */
    const val BANNER_WAITING_KEY = "domain.onCallBannerWaiting"
    val BANNER_WAITING: String get() = say(BANNER_WAITING_KEY)

    /** The action. First person, because that is what tapping it means. */
    const val BANNER_CLAIM_KEY = "domain.onCallBannerClaim"
    val BANNER_CLAIM: String get() = say(BANNER_CLAIM_KEY)

    /** Claimed by somebody else — the sentence that stops a second callback. */
    const val BANNER_TAKEN_KEY = "domain.onCallBannerTaken"
    val BANNER_TAKEN: String get() = say(BANNER_TAKEN_KEY)

    /** Claimed by you. Confirms it stuck, and that the others were told. */
    const val BANNER_YOURS_KEY = "domain.onCallBannerYours"
    val BANNER_YOURS: String get() = say(BANNER_YOURS_KEY)

    fun alertTakenLine(name: String, locale: String? = null): String =
        AppStrings.translate(locale, "domain.onCallTakenLine", mapOf("name" to name))

    // -- #244 a member's own quiet hours -----------------------------------

    const val QUIET_HEADING_KEY = "domain.quietHoursHeading"
    const val QUIET_REASSURANCE_KEY = "domain.quietHoursReassurance"

    /** The window most people want, offered rather than imposed. */
    const val QUIET_DEFAULT_FROM = "22:00"
    const val QUIET_DEFAULT_TO = "07:00"

    // -- #297 when push notifications arrive --------------------------------

    const val DELIVERY_HEADING_KEY = "domain.deliveryHeading"

    const val DELIVERY_IMMEDIATE = "immediate"
    const val DELIVERY_BATCHED = "batched"
    const val DELIVERY_SUMMARY = "summary"

    /**
     * The categories, in the words a member would use.
     *
     * The KEYS are the stored vocabulary and never change; the labels beside
     * them are what a person reads. Ordered, because the order is the order the
     * rows are drawn in.
     */
    val CATEGORY_KEYS = linkedMapOf(
        "messages_mine" to "domain.categoryMessagesMine",
        "messages_all" to "domain.categoryMessagesAll",
        "mentions" to "domain.categoryMentions",
        "assignments" to "domain.categoryAssignments",
        "tasks" to "domain.categoryTasks",
        "scheduled_texts" to "domain.categoryScheduledTexts",
        "send_failures" to "domain.categorySendFailures",
        "missed_calls" to "domain.categoryMissedCalls",
        "voicemails" to "domain.categoryVoicemails",
    )

    fun categoryLabels(locale: String? = null): Map<String, String> =
        CATEGORY_KEYS.mapValues { (_, key) -> say(key, locale) }

    val BATCH_WINDOW_CHOICES = listOf(5, 15, 30, 60)

    const val DEFAULT_BATCH_WINDOW = 15
    const val DEFAULT_SUMMARY_TIME = "17:00"

    /**
     * Turn a preset into a real window.
     *
     * `offsetMinutes` is the crew's offset from UTC, passed in rather than
     * resolved here so the three ports only have to agree about arithmetic and
     * not about a tz database.
     */
    fun window(preset: String, now: Date, offsetMinutes: Int): Window {
        val nowMs = now.time
        val localMs = nowMs + offsetMinutes * 60_000L
        val utc = TimeZone.getTimeZone("UTC")
        val cal = Calendar.getInstance(utc).apply { timeInMillis = localMs }
        val startOfLocalDay = Calendar.getInstance(utc).apply {
            timeInMillis = localMs
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis

        if (preset == "week") {
            return Window(iso(nowMs), iso(nowMs + 7 * 86_400_000L))
        }

        if (preset == "weekend") {
            // ALREADY the weekend means THIS one. Booking eight days out would
            // leave tonight uncovered by the very action taken to cover it.
            val weekday = cal.get(Calendar.DAY_OF_WEEK) - 1 // 0 = Sunday
            val daysToFriday = when (weekday) {
                6 -> -1
                0 -> -2
                else -> 5 - weekday
            }
            val friday = startOfLocalDay + daysToFriday * 86_400_000L
            return Window(
                // Begun already, it starts now: backdated, it would lie under a shift put down since.
                toUtc(maxOf(localMs, friday + EVENING_START_HOUR * 3_600_000L), offsetMinutes),
                toUtc(
                    friday + 3 * 86_400_000L + MORNING_END_HOUR * 3_600_000L,
                    offsetMinutes,
                ),
            )
        }

        // Past 6pm already, it starts NOW rather than retroactively — a
        // backdated shift claims responsibility for hours nobody was holding.
        val eveningStart = startOfLocalDay + EVENING_START_HOUR * 3_600_000L
        val start = if (localMs > eveningStart) localMs else eveningStart
        return Window(
            toUtc(start, offsetMinutes),
            toUtc(
                startOfLocalDay + 86_400_000L + MORNING_END_HOUR * 3_600_000L,
                offsetMinutes,
            ),
        )
    }

    private fun toUtc(local: Long, offsetMinutes: Int): String =
        iso(local - offsetMinutes * 60_000L)

    private fun iso(millis: Long): String {
        // Locale.US and an explicit UTC zone for the same reason the rating
        // formatter pins its locale: a device in another locale would otherwise
        // emit a string the API cannot parse, on that device only.
        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        format.timeZone = TimeZone.getTimeZone("UTC")
        return format.format(Date(millis))
    }
}
