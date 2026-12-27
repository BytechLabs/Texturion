package com.loonext.android.features.tasks

import com.loonext.android.core.time.workspaceZone
import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * #689 A: the quick-add line.
 *
 *   "Fix furnace @rehman tomorrow 9am #urgent"
 *
 * becomes a title, one person, a due time, a priority and labels. Nothing here
 * saves anything: it returns what it understood, and the screen shows that as a
 * preview the member confirms.
 *
 * Hand port of `packages/shared/src/quick-add.ts`; the rules are written out in
 * its header and the vectors in `packages/shared/vectors/quick-add.json` are run
 * by `QuickAddVectorsTest`. No look-behind and no word-boundary escape: `\b` is a
 * backspace in a Kotlin string, so the words are split by hand and matched with
 * anchored patterns. All wall-clock times are the MEMBER's zone.
 */
data class QuickAddMember(val userId: String, val name: String)

data class QuickAddLabel(val id: String, val name: String)

data class QuickAddContext(
    /** The instant the line is typed. */
    val now: Instant,
    /** IANA zone of the member who is typing. */
    val timeZone: String,
    /** The member typing, for "@me". */
    val selfUserId: String,
    val members: List<QuickAddMember>,
    val labels: List<QuickAddLabel>,
)

data class QuickAddUnderstood(
    /** "assignee", "due", "priority" or "label". */
    val kind: String,
    /** The words as typed. */
    val text: String,
)

data class QuickAddResult(
    /** What is left once everything understood is taken out. */
    val title: String,
    /** In the order they were named. */
    val assignees: List<QuickAddMember>,
    /** UTC instant, ISO 8601, or null. */
    val dueAt: String?,
    /** True when the line named a time of day. */
    val dueHasTime: Boolean,
    val priority: String?,
    val labels: List<QuickAddLabel>,
    val understood: List<QuickAddUnderstood>,
    /** Words that looked like a mention or a label and matched nothing; they stay in the title. */
    val ignored: List<String>,
)

private val PRIORITY_WORDS = mapOf(
    "urgent" to "urgent", "urgente" to "urgent",
    "high" to "high", "haute" to "high", "elevee" to "high",
    "low" to "low", "basse" to "low", "faible" to "low",
    "normal" to "normal", "normale" to "normal",
)

private val WEEKDAYS = mapOf(
    "sunday" to 0, "sun" to 0, "dimanche" to 0,
    "monday" to 1, "mon" to 1, "lundi" to 1,
    "tuesday" to 2, "tue" to 2, "tues" to 2, "mardi" to 2,
    "wednesday" to 3, "wed" to 3, "mercredi" to 3,
    "thursday" to 4, "thu" to 4, "thur" to 4, "thurs" to 4, "jeudi" to 4,
    "friday" to 5, "fri" to 5, "vendredi" to 5,
    "saturday" to 6, "sat" to 6, "samedi" to 6,
)

private val MONTHS = mapOf(
    "jan" to 1, "january" to 1, "janvier" to 1, "feb" to 2, "february" to 2, "fevrier" to 2,
    "mar" to 3, "march" to 3, "mars" to 3, "apr" to 4, "april" to 4, "avril" to 4, "may" to 5, "mai" to 5,
    "jun" to 6, "june" to 6, "juin" to 6, "jul" to 7, "july" to 7, "juillet" to 7, "aug" to 8, "august" to 8, "aout" to 8,
    "sep" to 9, "sept" to 9, "september" to 9, "septembre" to 9, "oct" to 10, "october" to 10, "octobre" to 10,
    "nov" to 11, "november" to 11, "novembre" to 11, "dec" to 12, "december" to 12, "decembre" to 12,
)

private enum class Part(val hour: Int) { MORNING(9), AFTERNOON(13), EVENING(18) }

private val PARTS = mapOf(
    "morning" to Part.MORNING, "matin" to Part.MORNING,
    "afternoon" to Part.AFTERNOON, "apres-midi" to Part.AFTERNOON,
    "evening" to Part.EVENING, "night" to Part.EVENING, "soir" to Part.EVENING,
)

private val TODAY = setOf("today", "aujourd'hui", "aujourdhui")
private val TOMORROW = setOf("tomorrow", "tmrw", "tmr", "demain")
private val THIS = setOf("this", "ce", "cet")
private val IN = setOf("in", "dans")
private val ONE = setOf("a", "an", "un", "une")
private val AND = setOf("and", "et", "&")
private val TO = setOf("to", "through", "thru", "until", "till", "-", "–", "a", "au", "jusqu'a", "jusqu'au")
private val BETWEEN = setOf("between", "entre")
private val ARTICLE = setOf("the", "le")

/** Words that go with the date or the time they stand in front of. */
private val DATE_LEADS = setOf("by", "for", "before", "due", "pour", "avant", "d'ici")

/** The same, in front of a named day only: "turn the water on tomorrow". */
private val NAMED_DATE_LEADS = setOf("on", "the", "le")
private val TIME_LEADS = setOf("at", "by", "around", "before", "avant", "vers")

/** "Stop by friday" is a visit, not a deadline. */
private val DROP_BY = setOf("stop", "drop", "swing", "come", "pass", "go")

/** What can follow "at 9" when 9 is an hour and not a street number. */
private val AFTER_HOUR = TO + setOf("for", "with", "and", "on", "sharp")

private val SEND = setOf("send", "envoyer", "envoie", "envoyez", "envoyons")

/** What follows a person who is sent somewhere, and not something sent to them. */
private val AFTER_SENT = setOf(
    "to", "over", "out", "back", "home", "there", "for", "at", "on", "with", "chez", "au", "aux", "pour",
    "avec", "sur",
)

private const val DEFAULT_HOUR = 9
private const val AFTERNOON_HOUR = 17
private const val MINUTE_MS = 60_000L
private const val HOUR_MS = 3_600_000L

/** What a JavaScript `\s` matches, so the words split exactly as the web's do. */
private val WHITESPACE = Regex("""[\s   -     　﻿]+""")

private val ACCENTS = Regex("""[\u0300-\u036F]+""")
private val MERIDIEM = Regex("""^(am|pm|a\.m|p\.m)$""")
private val CLOCK_AMPM = Regex("""^(\d{1,2})(?::(\d{2}))?(am|pm|a\.m|p\.m)$""")
private val CLOCK_24 = Regex("""^(\d{1,2}):(\d{2})$""")
private val CLOCK_H = Regex("""^(\d{1,2})h(\d{2})?$""")
private val HOUR_WORD = Regex("""^(h|heures?)$""")
private val BARE_HOUR = Regex("""^(\d{1,2})$""")
private val TWO_DIGITS = Regex("""^\d{2}$""")
private val ORDINAL_DAY = Regex("""^(\d{1,2})(?:st|nd|rd|th|er)?$""")
private val AMOUNT = Regex("""^\d{1,3}$""")
private val YEAR = Regex("""^20\d{2}$""")
private val MINUTES = Regex("""^(minutes?|mins?)$""")
private val HOURS = Regex("""^(hours?|hrs?|heures?|h)$""")
private val DAYS = Regex("""^(days?|jours?)$""")
private val WEEKS = Regex("""^(weeks?|semaines?)$""")
private val ISO_DATE = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")
private val TASK_TAG = Regex("""^t-\d{1,9}$""")
private val CONTACT_TAG = Regex("""^contact-[0-9a-f]{8}$""")
private val CONV_TAG = Regex("""^conv-[0-9a-f]{8}$""")

private val ISO_MILLIS: DateTimeFormatter =
    DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneId.of("UTC"))

private data class Clock(
    val h: Int,
    val mi: Int,
    /** Written with "am", so an afternoon or an evening leaves it alone. */
    val am: Boolean = false,
)

private data class Word(
    val raw: String,
    /** Lower case, without accents or trailing sentence punctuation. */
    val low: String,
)

private fun weekdayOf(date: LocalDate): Int = date.dayOfWeek.value % 7

/** The instant at which a zone's wall clock reads this civil date and time. */
private fun zonedToInstant(civil: LocalDate, clock: Clock, zone: ZoneId): Long {
    fun offsetAt(instant: Long): Long =
        zone.rules.getOffset(Instant.ofEpochMilli(instant)).totalSeconds * 1000L

    val guess = civil.atTime(clock.h, clock.mi).toEpochSecond(java.time.ZoneOffset.UTC) * 1000L
    var instant = guess - offsetAt(guess)
    // Across a daylight-saving change the offset at the guess is not the offset
    // at the answer; one more step settles it.
    val corrected = guess - offsetAt(instant)
    if (corrected != instant) instant = corrected
    return instant
}

private fun stripTail(text: String): String = text.trimEnd { it in ",.;!?)" }

private fun fold(text: String): String =
    Normalizer.normalize(text.lowercase(Locale.ROOT).replace('’', '\''), Normalizer.Form.NFD).replace(ACCENTS, "")

private fun toWords(line: String): List<Word> =
    line.split(WHITESPACE)
        .filter { it.isNotEmpty() }
        .map { Word(it, fold(stripTail(it))) }

private fun List<Word>.low(i: Int): String = getOrNull(i)?.low.orEmpty()

/** An hour alone, read the way a trade day is read. */
private fun parseBareHour(low: String): Clock? {
    val hour = BARE_HOUR.find(low)?.value?.toInt() ?: return null
    if (hour < 1 || hour > 23) return null
    return Clock(if (hour <= 6) hour + 12 else hour, 0)
}

private class ClockHit(
    val clock: Clock,
    val words: Int,
    /** "9h": a time only with something beside it that says so. */
    val loose: Boolean = false,
)

/** The time of day that starts at [i]: 9am, "9 am", 9:30pm, 14:00, noon, 9h30, "14 h 30". */
private fun clockAt(words: List<Word>, i: Int): ClockHit? {
    val low = words.getOrNull(i)?.low ?: return null
    if (low == "noon" || low == "midi") return ClockHit(Clock(12, 0), 1)

    val next = words.low(i + 1)
    val half = if (MERIDIEM.matches(next)) next else ""
    CLOCK_AMPM.find(low + half)?.let { m ->
        val hour = m.groupValues[1].toInt()
        val minute = m.groupValues[2].ifEmpty { "0" }.toInt()
        if (hour < 1 || hour > 12 || minute > 59) return null
        val pm = m.groupValues[3].startsWith("p")
        return ClockHit(Clock(hour % 12 + (if (pm) 12 else 0), minute, am = !pm), if (half.isEmpty()) 1 else 2)
    }
    CLOCK_24.find(low)?.let { m ->
        val hour = m.groupValues[1].toInt()
        val minute = m.groupValues[2].toInt()
        return if (hour > 23 || minute > 59) null else ClockHit(Clock(hour, minute), 1)
    }

    val joined = CLOCK_H.find(low)
    val apart = BARE_HOUR.matches(low) && HOUR_WORD.matches(next)
    if (joined == null && !apart) return null
    val last = words.low(i + 2)
    val minutesApart = apart && TWO_DIGITS.matches(last)
    val hour = joined?.groupValues?.get(1) ?: low
    val minute = joined?.groupValues?.get(2) ?: if (minutesApart) last else ""
    val count = if (joined != null) 1 else if (minutesApart) 3 else 2
    val mi = minute.ifEmpty { "0" }.toInt()
    val clock = if (hour.startsWith("0")) Clock(hour.toInt(), 0) else parseBareHour(hour)
    if (clock == null || mi > 59) return null
    return ClockHit(Clock(clock.h, mi), count, loose = true)
}

private fun ordinalDay(low: String): Int? =
    ORDINAL_DAY.find(low)?.groupValues?.get(1)?.toInt()?.takeIf { it in 1..31 }

/** Where the second half of "x to y" starts, when [j] is the word between them. */
private fun afterTo(words: List<Word>, first: Int, j: Int): Int? {
    val low = words.low(j)
    val between = low in AND && words.low(first - 1) in BETWEEN
    return if (low in TO || between) j + 1 else null
}

/** The next time this month and day come round, today included; null when no year has it. */
private fun nextOccurrence(month: Int, day: Int, today: LocalDate): LocalDate? {
    for (year in today.year..today.year + 4) {
        if (day > YearMonth.of(year, month).lengthOfMonth()) continue
        val candidate = LocalDate.of(year, month, day)
        if (candidate >= today) return candidate
    }
    return null
}

private data class DayHit(
    val civil: LocalDate,
    val words: Int,
    /** A weekday or a date, and not "tomorrow" or "in 3 days". */
    val named: Boolean,
)

private fun nextMonday(today: LocalDate): Int = ((8 - weekdayOf(today)) % 7).let { if (it == 0) 7 else it }

/** "nov 12", "12 nov", "12th of november 2026": without a year, the next one from [from] on. */
private fun monthDateAt(words: List<Word>, i: Int, from: LocalDate): DayHit? {
    var count = 2
    var month = MONTHS[words.low(i)]
    var day = ordinalDay(words.low(i + 1))
    if (month == null || day == null) {
        day = ordinalDay(words.low(i))
        if (words.low(i + 1) == "of") count = 3
        month = MONTHS[words.low(i + count - 1)]
        if (month == null || day == null) return null
    }
    val typed = words.low(i + count)
    if (YEAR.matches(typed)) {
        val year = typed.toInt()
        if (day > YearMonth.of(year, month).lengthOfMonth()) return null
        return LocalDate.of(year, month, day).takeIf { it >= from }?.let { DayHit(it, count + 1, named = true) }
    }
    return nextOccurrence(month, day, from)?.let { DayHit(it, count, named = true) }
}

private fun amountOf(low: String): Int? =
    if (low in ONE) 1 else low.takeIf(AMOUNT::matches)?.toInt()?.takeIf { it >= 1 }

/** The day that starts at [i]. A bare weekday or date is the next one after [from]. */
private fun dayAt(words: List<Word>, i: Int, today: LocalDate, from: LocalDate): DayHit? {
    fun low(offset: Int): String = words.low(i + offset)
    fun relative(days: Int, count: Int) = DayHit(today.plusDays(days.toLong()), count, named = false)
    val w = low(0)

    if (w in TODAY) return relative(0, 1)
    if (w in TOMORROW) return relative(1, 1)
    if (w == "apres-demain") return relative(2, 1)
    if (w == "apres" && low(1) == "demain") return relative(2, 2)
    if (w == "day" && low(1) == "after" && low(2) == "tomorrow") {
        return relative(2, 3).copy(named = words.low(i - 1) == "the")
    }
    if (w == "next" && low(1) == "week") return relative(nextMonday(today), 2)
    if (w == "semaine" && low(1) == "prochaine") return relative(nextMonday(today), 2)
    if (w == "la" && low(1) == "semaine" && low(2) == "prochaine") return relative(nextMonday(today), 3)

    fun inNextWeek(weekday: Int, count: Int) =
        relative(nextMonday(today) + (weekday + 6) % 7, count).copy(named = true)
    val second = WEEKDAYS[low(1)]
    if (w == "next" && second != null) return inNextWeek(second, 2)
    val named = if (w in THIS) second else WEEKDAYS[w]
    if (named != null) {
        val count = if (w in THIS) 2 else 1
        if (low(count) == "prochain") return inNextWeek(named, count + 1)
        val the = if (low(count) in ARTICLE) 1 else 0
        monthDateAt(words, i + count + the, today)?.let { return it.copy(words = count + the + it.words) }
        val ahead = ((named - weekdayOf(from) + 7) % 7).let { if (it == 0) 7 else it }
        return DayHit(from.plusDays(ahead.toLong()), count, named = true)
    }

    if (w in IN) {
        val n = amountOf(low(1))
        if (n != null && DAYS.matches(low(2))) return relative(n, 3)
        if (n != null && WEEKS.matches(low(2))) return relative(n * 7, 3)
    }

    ISO_DATE.find(w)?.let { m ->
        val (y, mo, d) = m.destructured.toList().map(String::toInt)
        if (mo !in 1..12 || d < 1 || d > YearMonth.of(y, mo).lengthOfMonth()) return null
        return DayHit(LocalDate.of(y, mo, d), 1, named = true)
    }
    return monthDateAt(words, i, from)
}

private fun partAt(words: List<Word>, i: Int): Pair<Part, Int>? {
    if (words.low(i) == "apres" && words.low(i + 1) == "midi") return Part.AFTERNOON to 2
    return PARTS[words.low(i)]?.let { it to 1 }
}

private sealed interface DateHit {
    val words: Int
    val named: Boolean

    data class Day(
        val civil: LocalDate,
        val part: Part?,
        override val words: Int,
        override val named: Boolean,
    ) : DateHit

    data class At(val instant: Long, override val words: Int) : DateHit {
        override val named get() = false
    }
}

/** The date that starts at [i], if any, with the part of the day after it. */
private fun dateAt(words: List<Word>, i: Int, today: LocalDate, now: Long): DateHit? {
    val low = words.low(i)
    if (low == "tonight") return DateHit.Day(today, Part.EVENING, 1, named = false)
    if (low in THIS) {
        partAt(words, i + 1)?.let { (part, count) -> return DateHit.Day(today, part, 1 + count, named = false) }
    }
    if (low in IN) {
        val n = amountOf(words.low(i + 1))
        val unit = words.low(i + 2)
        if (n != null && MINUTES.matches(unit)) return DateHit.At(now + n * MINUTE_MS, 3)
        if (n != null && HOURS.matches(unit)) return DateHit.At(now + n * HOUR_MS, 3)
    }
    val day = dayAt(words, i, today, today) ?: return null
    val part = partAt(words, i + day.words)
    return DateHit.Day(day.civil, part?.first, day.words + (part?.second ?: 0), day.named)
}

/** "tuesday to thursday", "nov 12 to 14", "du 12 au 14 novembre": the last day, and how many words. */
private fun dateRangeAt(words: List<Word>, i: Int, today: LocalDate): Pair<LocalDate, Int>? {
    fun the(j: Int): Int = if (words.low(j) in ARTICLE) j + 1 else j
    val firstDay = ordinalDay(words.low(i))
    val second = afterTo(words, i, i + 1)
    if (firstDay != null && second != null) {
        val lastDay = ordinalDay(words.low(the(second)))
        val end = monthDateAt(words, the(second), today)
        if (end != null && lastDay != null && lastDay > firstDay) return end.civil to the(second) + end.words - i
    }

    val start = dayAt(words, i, today, today) ?: return null
    val from = start.civil
    val j = afterTo(words, i, i + start.words) ?: return null
    dayAt(words, the(j), today, from)?.let { end ->
        return if (end.civil > from) end.civil to the(j) + end.words - i else null
    }
    if (words.low(i) !in MONTHS) return null
    val lastDay = ordinalDay(words.low(j)) ?: return null
    if (lastDay <= from.dayOfMonth || lastDay > from.lengthOfMonth()) return null
    return from.withDayOfMonth(lastDay) to j + 1 - i
}

/** "9am to 11am", "2 to 4pm", "de 9h à 11h": the first time, and how many words. */
private fun clockRangeAt(words: List<Word>, i: Int, besideDate: Boolean): Pair<Clock, Int>? {
    val start = clockAt(words, i)
    val bare = if (start == null) parseBareHour(words.low(i)) ?: return null else null
    val j = afterTo(words, i, i + (start?.words ?: 1)) ?: return null
    val end = clockAt(words, j)
    if (start != null) {
        if (end == null && parseBareHour(words.low(j)) == null) return null
        return start.clock to j + (end?.words ?: 1) - i
    }
    if (end != null) {
        val hour = words.low(i).toInt()
        val sameHalf = hour < 12 && hour + 12 <= end.clock.h
        return Clock(if (sameHalf) hour + 12 else hour, 0) to j + end.words - i
    }
    val sure = besideDate || words.low(i - 1) == "at"
    return if (sure && bare != null && parseBareHour(words.low(j)) != null) bare to j + 1 - i else null
}

private fun isReferenceTag(tag: String): Boolean =
    TASK_TAG.matches(tag) || CONTACT_TAG.matches(tag) || CONV_TAG.matches(tag)

private fun nameParts(member: QuickAddMember): List<String> =
    fold(member.name).split(WHITESPACE).filter { it.isNotEmpty() }

/** The one member the query names, or null when it names none or several. */
private fun matchMember(members: List<QuickAddMember>, query: String): QuickAddMember? =
    members.filter { nameParts(it).firstOrNull() == query }.singleOrNull()
        ?: members.filter { m -> nameParts(m).any { it.startsWith(query) } }.singleOrNull()
        ?: members.filter { nameParts(it).joinToString("").startsWith(query) }.singleOrNull()

/** A teammate written in full, or by a first name only one of them has. */
private fun memberNamedAt(words: List<Word>, i: Int, members: List<QuickAddMember>): Pair<QuickAddMember, Int>? {
    for (member in members) {
        val parts = nameParts(member)
        if (parts.size > 1 && parts.withIndex().all { (k, part) -> words.low(i + k) == part }) return member to parts.size
    }
    if (i >= words.size) return null
    return members.filter { nameParts(it).firstOrNull() == words.low(i) }.singleOrNull()?.let { it to 1 }
}

/** The teammates sent somewhere by the "send" at [i], and how many words name them. */
private fun sentAt(
    words: List<Word>,
    i: Int,
    members: List<QuickAddMember>,
    endsAt: (Int) -> Boolean,
): Pair<List<QuickAddMember>, Int>? {
    val found = mutableListOf<QuickAddMember>()
    var j = i + 1
    while (true) {
        val (member, count) = memberNamedAt(words, j, members) ?: return null
        found += member
        j += count
        if (words.low(j) in AND) {
            j += 1
        } else if (!words[j - 1].raw.endsWith(",") || memberNamedAt(words, j, members) == null) {
            break
        }
    }
    val after = words.getOrNull(j)
    val sent = after == null || after.low in AFTER_SENT || after.raw.lowercase(Locale.ROOT) == "à" || endsAt(j)
    return if (sent) found to j - i - 1 else null
}

/** "at 9", unless a street name follows. */
private fun bareHourAt(words: List<Word>, i: Int, dateFollows: (Int) -> Boolean): ClockHit? {
    val clock = parseBareHour(words[i].low) ?: return null
    val after = words.getOrNull(i + 1)
    val alone = after == null || words[i].raw != words[i].low || after.low.startsWith("@") ||
        after.low.startsWith("#") || after.low in AFTER_HOUR || dateFollows(i + 1)
    return if (alone) ClockHit(clock, 1) else null
}

private fun isDateLead(low: String, named: Boolean): Boolean =
    low in DATE_LEADS || (named && low in NAMED_DATE_LEADS)

fun parseQuickAdd(line: String, ctx: QuickAddContext): QuickAddResult {
    val words = toWords(line)
    val zone = workspaceZone(ctx.timeZone)
    val now = ctx.now.toEpochMilli()
    val today = ctx.now.atZone(zone).toLocalDate()

    val kept: Array<String?> = Array(words.size) { words[it].raw }
    val understood = mutableListOf<QuickAddUnderstood>()
    val ignored = mutableListOf<String>()
    val labels = mutableListOf<QuickAddLabel>()
    val assignees = mutableListOf<QuickAddMember>()
    var priority: String? = null
    var mentionedAt = -2

    var dateHit: DateHit? = null
    var dateText = ""
    var dateEnd = -1
    var ranged = false
    var clock: Clock? = null
    var clockText = ""
    var clockWords = IntRange.EMPTY

    fun textOf(from: Int, count: Int): String = words.subList(from, from + count).joinToString(" ") { it.raw }

    fun take(from: Int, count: Int): String {
        for (k in from until from + count) kept[k] = null
        return textOf(from, count)
    }

    fun assign(member: QuickAddMember) {
        if (assignees.none { it.userId == member.userId }) assignees += member
    }

    /** Where the date or time at [at] starts, once the small words in front are counted in. */
    fun withLeads(at: Int, leads: (String) -> Boolean): Int {
        var from = at
        while (from > 0 && at - from < 2 && kept[from - 1] != null && leads(words[from - 1].low)) {
            if (words[from - 1].low == "by" && words.low(from - 2) in DROP_BY) break
            from -= 1
        }
        return from
    }

    /** Whether a date starts at [at], counting the small words in front of it. */
    fun dateFollows(at: Int): Boolean {
        for (j in at until at + 3) {
            if (dateAt(words, j, today, now) != null) return true
            if (!isDateLead(words.low(j), named = true)) return false
        }
        return false
    }

    var i = 0
    while (i < words.size) {
        val word = words[i]
        val low = word.low

        if (low.startsWith("@") && low.length > 1) {
            val query = low.substring(1)
            val found = if (query == "me" || query == "moi") {
                ctx.members.firstOrNull { it.userId == ctx.selfUserId }
            } else {
                matchMember(ctx.members, query)
            }
            if (found == null) {
                ignored += word.raw
            } else {
                if (mentionedAt == i - 2 && words[i - 1].low in AND) kept[i - 1] = null
                mentionedAt = i
                assign(found)
                understood += QuickAddUnderstood("assignee", take(i, 1))
            }
            i += 1
            continue
        }

        if (low.startsWith("#") && low.length > 1) {
            val tag = low.substring(1)
            if (isReferenceTag(tag)) {
                i += 1
                continue
            }
            val named = PRIORITY_WORDS[tag]
            if (named != null) {
                if (priority == null) {
                    priority = named
                    understood += QuickAddUnderstood("priority", take(i, 1))
                }
                i += 1
                continue
            }
            val label = ctx.labels.firstOrNull { fold(it.name) == tag }
            if (label == null) {
                ignored += word.raw
            } else if (labels.any { it.id == label.id }) {
                take(i, 1)
            } else {
                labels += label
                understood += QuickAddUnderstood("label", take(i, 1))
            }
            i += 1
            continue
        }

        if (low in SEND) {
            val sent = sentAt(words, i, ctx.members) { dateFollows(it) || clockAt(words, it) != null }
            if (sent != null) {
                val (people, count) = sent
                people.forEach(::assign)
                understood += QuickAddUnderstood("assignee", textOf(i + 1, count))
                i += 1 + count
                continue
            }
        }

        if (dateHit == null) {
            val range = dateRangeAt(words, i, today)
            if (range != null) {
                val (last, count) = range
                dateHit = DateHit.Day(last, null, count, named = true)
                dateText = textOf(i, count)
                // The times belong to every day of it, so they stay with it.
                for (k in clockWords) kept[k] = words[k].raw
                clock = null
                clockText = ""
                ranged = true
                i += count
                continue
            }
            val hit = dateAt(words, i, today, now)
            if (hit != null) {
                val from = withLeads(i) { isDateLead(it, hit.named) }
                dateHit = hit
                i += hit.words
                dateText = take(from, i - from)
                dateEnd = i
                continue
            }
        }

        if (clock == null && !ranged) {
            val range = clockRangeAt(words, i, besideDate = dateEnd == i)
            if (range != null) {
                clock = range.first
                clockText = textOf(i, range.second)
                i += range.second
                continue
            }
            val before = words.getOrNull(i - 1)
            val at = before?.low == "at" && kept[i - 1] != null
            val hit = clockAt(words, i) ?: if (at) bareHourAt(words, i, ::dateFollows) else null
            if (hit != null) {
                val accented = before?.raw?.lowercase(Locale.ROOT) == "à"
                val from = withLeads(i) { it in TIME_LEADS || (it == "a" && (accented || hit.loose)) }
                if (!hit.loose || from < i || dateEnd == i || dateFollows(i + hit.words)) {
                    clock = hit.clock
                    i += hit.words
                    clockText = take(from, i - from)
                    clockWords = from until i
                    continue
                }
            }
        }
        i += 1
    }

    var dueAt: String? = null
    var dueHasTime = false
    val hit = dateHit
    val typed = clock
    if (hit != null || typed != null) {
        var instant: Long
        when (hit) {
            is DateHit.At -> {
                instant = hit.instant
                dueHasTime = true
                if (typed != null) {
                    instant = zonedToInstant(Instant.ofEpochMilli(instant).atZone(zone).toLocalDate(), typed, zone)
                }
            }
            is DateHit.Day -> {
                val part = hit.part
                var at = typed
                if (at == null && part != null) {
                    val usual = Clock(part.hour, 0)
                    // "this morning" typed after it is only today.
                    if (hit.civil != today || zonedToInstant(hit.civil, usual, zone) > now) at = usual
                } else if (at != null && at.h < 12 && !at.am && part != null && part != Part.MORNING) {
                    at = Clock(at.h + 12, at.mi)
                }
                dueHasTime = at != null
                instant = zonedToInstant(hit.civil, at ?: Clock(DEFAULT_HOUR, 0), zone)
                if (at == null && hit.civil == today && instant <= now) {
                    instant = zonedToInstant(hit.civil, Clock(AFTERNOON_HOUR, 0), zone)
                }
            }
            null -> {
                val only = typed as Clock
                instant = zonedToInstant(today, only, zone)
                if (instant <= now) instant = zonedToInstant(today.plusDays(1), only, zone)
                dueHasTime = true
            }
        }
        dueAt = ISO_MILLIS.format(Instant.ofEpochMilli(instant))
        understood += QuickAddUnderstood(
            "due",
            listOf(dateText, clockText).filter { it.isNotEmpty() }.joinToString(" "),
        )
    }

    val title = kept.filterNotNull().joinToString(" ")
    return QuickAddResult(title, assignees, dueAt, dueHasTime, priority, labels, understood, ignored)
}
