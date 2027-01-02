package com.loonext.android.core.time

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.TemporalAccessor
import java.util.Locale

/**
 * #720: the ONE place this app draws a date or a time a person reads.
 *
 * The label comes from [timestampShape] ("now", "12m", "3:42 PM", "Yesterday",
 * "Sat", "Sep 9", "Sep 9, 2025"); [exact] is the full moment with its zone
 * ("Tue, Nov 10, 2026, 3:42 PM EST") for a long-press and for a screen reader.
 * `TimestampGuardTest` fails on any other file drawing a date itself.
 */
object TimestampFormat {
    /** The one compact label ("12m"), which a screen reader cannot say. */
    private val MINUTES_LABEL = Regex("""\d+m""")

    /**
     * [CLOCK] is [LONG] that never says an age, for a record whose times are
     * read against each other ("Started 3:42 PM, Ended 3:51 PM"). [SCHEDULE] is
     * for a planned time days away, inside a sentence: "until Sun 8 AM", with the
     * minutes only when there are some, the weekday where [LONG] says "Tomorrow",
     * and no year. [TIME] is the hour alone, under a heading that says the day.
     */
    enum class Style { SHORT, LONG, CLOCK, SCHEDULE, TIME }

    /**
     * The reader's language for callers that have no composition to read it
     * from. MainActivity keeps it in step with `LocalAppLocale`. Compose state, so a time
     * already on screen is drawn again when the language changes.
     */
    var readerLocale: String by mutableStateOf(MessageLocale.DEFAULT)

    private fun tagOf(locale: String?): Locale =
        Locale.forLanguageTag(locale ?: readerLocale)

    private fun isFrench(tag: Locale) = tag.language == "fr"

    /** "9 h 30" is one time, so it never breaks over two lines. */
    private fun unbroken(time: String) = time.replace(' ', '\u00A0')

    /** "3:42 PM", or "15 h 42". */
    private fun drawClock(at: ZonedDateTime, tag: Locale): String =
        if (isFrench(tag)) {
            unbroken(at.format(DateTimeFormatter.ofPattern("H 'h' mm", tag)))
        } else {
            at.format(DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH))
        }

    /** A time of day alone ("3:42 PM"), for a clock that sits under a heading that names the day. */
    fun clock(at: ZonedDateTime, locale: String? = null): String = drawClock(at, tagOf(locale))

    fun clock(at: Instant, zone: ZoneId, locale: String? = null): String =
        clock(at.atZone(zone), locale)

    /** A wall-clock time with no date or zone, such as the hour where a number is. */
    fun clock(at: LocalTime, locale: String? = null): String =
        clock(at.atDate(java.time.LocalDate.EPOCH).atZone(ZoneId.of("UTC")), locale)

    /** "9 AM", "5:30 PM" or "9 h": the minutes only when there are some. */
    fun shortClock(at: ZonedDateTime, locale: String? = null): String = when {
        at.minute > 0 -> clock(at, locale)
        isFrench(tagOf(locale)) -> unbroken("${at.hour} h")
        else -> at.format(DateTimeFormatter.ofPattern("h a", Locale.ENGLISH))
    }

    fun shortClock(at: LocalTime, locale: String? = null): String =
        shortClock(at.atDate(java.time.LocalDate.EPOCH).atZone(ZoneId.of("UTC")), locale)

    fun compactWallHour(hour: Int, locale: String?): String {
        if (locale == MessageLocale.FR_CA) return "$hour\u00A0h"
        val twelve = if (hour % 12 == 0) 12 else hour % 12
        val suffix = if (hour < 12) "AM" else "PM"
        return "$twelve\u00A0$suffix"
    }

    fun weekday(day: DayOfWeek, locale: String? = null): String =
        day.getDisplayName(TextStyle.FULL, tagOf(locale))

    private fun draw(at: TemporalAccessor, tag: Locale, english: String, french: String): String =
        DateTimeFormatter.ofPattern(if (isFrench(tag)) french else english, tag).format(at)

    fun monthAndYear(month: YearMonth, locale: String? = null): String =
        draw(month, tagOf(locale), "MMMM yyyy", "MMMM yyyy")

    /** "Mar", or "mars". */
    fun shortMonth(month: YearMonth, locale: String? = null): String =
        draw(month, tagOf(locale), "MMM", "MMM")

    fun monthAndDay(date: LocalDate, locale: String? = null, dayFirstInEnglish: Boolean = false): String =
        draw(date, tagOf(locale), if (dayFirstInEnglish) "d MMMM" else "MMMM d", "d MMMM")

    /** "Eastern Time" for "America/Toronto"; a zone this phone does not know stays as it is. */
    fun timezoneName(timezone: String, locale: String? = null): String =
        runCatching { ZoneId.of(timezone).getDisplayName(TextStyle.FULL, tagOf(locale)) }
            .getOrDefault(timezone)

    /** "Pacific Time" for "America/Los_Angeles", to start a line with. */
    fun timezoneTitle(timezone: String, locale: String? = null): String =
        timezoneName(timezone, locale)
            // Some phones add their own bracket: "Central Time (Canada)" for Winnipeg.
            .replace(Regex(""" \(.*\)$"""), "")
            // French writes these names in lower case.
            .replaceFirstChar { it.titlecase(tagOf(locale)) }

    /** "Pacific Time (Los Angeles)" for "America/Los_Angeles". */
    fun timezoneLabel(timezone: String, locale: String? = null): String {
        val city = timezone.substringAfterLast('/').replace('_', ' ')
        return "${timezoneTitle(timezone, locale)} ($city)"
    }

    /** "Aug 12" or "12 août", with [includeYear] for a day whose year does not go without saying. */
    fun shortDate(date: LocalDate, locale: String? = null, includeYear: Boolean = false): String =
        if (includeYear) {
            draw(date, tagOf(locale), "MMM d, yyyy", "d MMM yyyy")
        } else {
            draw(date, tagOf(locale), "MMM d", "d MMM")
        }

    fun weekdayDate(date: LocalDate, includeYear: Boolean, locale: String? = null): String =
        if (includeYear) {
            draw(date, tagOf(locale), "EEE MMM d yyyy", "EEE d MMM yyyy")
        } else {
            draw(date, tagOf(locale), "EEE MMM d", "EEE d MMM")
        }

    /** "Thu", or "jeu.". */
    fun shortWeekday(date: LocalDate, locale: String? = null): String =
        draw(date, tagOf(locale), "EEE", "EEE")

    /** "T", or "J": the head of a column too narrow for [shortWeekday]. */
    fun weekdayLetter(date: LocalDate, locale: String? = null): String =
        draw(date, tagOf(locale), "EEEEE", "EEEEE")

    /** "Thursday, December 24", or "jeudi 24 décembre". */
    fun fullDay(date: LocalDate, locale: String? = null): String =
        draw(date, tagOf(locale), "EEEE, MMMM d", "EEEE d MMMM")

    /** "Dec 21 – 27", or "Dec 28 – Jan 3" across two months. */
    fun dayRange(first: LocalDate, last: LocalDate, locale: String? = null): String = when {
        first.month != last.month -> "${shortDate(first, locale)} – ${shortDate(last, locale)}"
        isFrench(tagOf(locale)) -> "${first.dayOfMonth} – ${shortDate(last, locale)}"
        else -> "${shortDate(first, locale)} – ${last.dayOfMonth}"
    }

    /** "1:30 – 3:00 PM", or "9 AM – 5 PM" on the hour. */
    fun timeRange(start: LocalTime, end: LocalTime, locale: String? = null): String {
        val tag = tagOf(locale)
        val onTheHour = start.minute == 0 && end.minute == 0
        if (isFrench(tag)) {
            fun part(at: LocalTime) = if (onTheHour) unbroken("${at.hour} h") else clock(at, locale)
            return "${part(start)} – ${part(end)}"
        }
        val time = if (onTheHour) "h" else "h:mm"
        val sameHalf = (start.hour < 12) == (end.hour < 12) && end > start
        val from = DateTimeFormatter.ofPattern(if (sameHalf) time else "$time a", Locale.ENGLISH)
        return "${start.format(from)} – ${end.format(DateTimeFormatter.ofPattern("$time a", Locale.ENGLISH))}"
    }

    fun longDate(date: LocalDate, locale: String? = null): String =
        draw(date, tagOf(locale), "MMMM d, yyyy", "d MMMM yyyy")

    fun longDate(
        iso: String?,
        locale: String? = null,
        zone: ZoneId = ZoneId.systemDefault(),
    ): String? = parseServerTime(iso)?.atZone(zone)?.toLocalDate()?.let { longDate(it, locale) }

    /** A bad or absent timestamp is blank, never "Invalid Date". */
    fun label(
        iso: String?,
        style: Style = Style.SHORT,
        locale: String? = null,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val instant = parseServerTime(iso) ?: return ""
        val tag = tagOf(locale)
        val key = locale ?: readerLocale
        val at = instant.atZone(zone)
        if (style == Style.TIME) return drawClock(at, tag)
        val long = style != Style.SHORT
        val isExact = style == Style.CLOCK || style == Style.SCHEDULE
        val time = if (style == Style.SCHEDULE) shortClock(at, locale) else drawClock(at, tag)
        val shape = timestampShape(instant.toEpochMilli(), now.toEpochMilli(), zone)
        return when (shape.bucket) {
            TimestampBucket.NOW ->
                if (isExact) time else AppStrings.translate(key, "time.now")
            TimestampBucket.MINUTES_AGO ->
                if (isExact) {
                    time
                } else {
                    AppStrings.translate(key, "time.minutesAgo", mapOf("count" to shape.minutes.toString()))
                }
            TimestampBucket.TODAY -> time
            TimestampBucket.YESTERDAY ->
                if (long) {
                    AppStrings.translate(key, "time.yesterdayAt", mapOf("time" to time))
                } else {
                    AppStrings.translate(key, "time.yesterday")
                }
            TimestampBucket.TOMORROW ->
                if (style == Style.SCHEDULE) {
                    "${draw(at, tag, "EEE", "EEE")} $time"
                } else if (long) {
                    AppStrings.translate(key, "time.tomorrowAt", mapOf("time" to time))
                } else {
                    AppStrings.translate(key, "time.tomorrow")
                }
            TimestampBucket.THIS_WEEK -> {
                val day = draw(at, tag, "EEE", "EEE")
                if (long) "$day $time" else day
            }
            TimestampBucket.THIS_YEAR -> {
                val day = draw(at, tag, "MMM d", "d MMM")
                if (long) "$day, $time" else day
            }
            TimestampBucket.OLDER -> {
                val day = if (style == Style.SCHEDULE) {
                    draw(at, tag, "MMM d", "d MMM")
                } else {
                    draw(at, tag, "MMM d, yyyy", "d MMM yyyy")
                }
                if (long) "$day, $time" else day
            }
        }
    }

    /** A plain calendar date, "Aug 8, 2026" or "8 août 2026", in the reader's zone; blank when unparseable. */
    fun calendarDate(
        iso: String?,
        locale: String? = null,
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val instant = parseServerTime(iso) ?: return ""
        return draw(instant.atZone(zone), tagOf(locale), "MMM d, yyyy", "d MMM yyyy")
    }

    /** "EST", or "HNE" in French. */
    fun zoneSign(at: ZonedDateTime, locale: String? = null): String =
        (if (at.zone is ZoneOffset) "O" else "zzz").let { draw(at, tagOf(locale), it, it) }

    /** "Tue, Nov 10, 2026, 3:42 PM EST": weekday, date, time and zone. */
    fun exact(
        iso: String?,
        locale: String? = null,
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val instant = parseServerTime(iso) ?: return ""
        val tag = tagOf(locale)
        val at = instant.atZone(zone)
        val date = draw(at, tag, "EEE, MMM d, yyyy", "EEE d MMM yyyy")
        return "$date, ${drawClock(at, tag)} ${zoneSign(at, locale)}"
    }

    /** What a screen reader says: the visible label, then the exact time. */
    fun spoken(
        iso: String?,
        locale: String? = null,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val exact = exact(iso, locale, zone)
        if (exact.isEmpty()) return ""
        val label = label(iso, Style.LONG, locale, now, zone)
        // "12m" is read aloud as "12 m"; the exact time says the same thing in words.
        return if (label.matches(MINUTES_LABEL)) exact else "$label, $exact"
    }
}
