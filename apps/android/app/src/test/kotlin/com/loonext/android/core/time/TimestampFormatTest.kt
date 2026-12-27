package com.loonext.android.core.time

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Test

/** #720: the labels, in both languages, pinned to a zone and a "now". */
class TimestampFormatTest {
    private val zone = ZoneId.of("America/Toronto")
    private val now = Instant.parse("2026-11-10T20:00:00Z") // Tue 3:00 PM EST

    @Test
    fun calendarNamesAndBillingDatesFollowTheReaderAndTheSuppliedZone() {
        val day = LocalDate.of(2026, 11, 12)
        assertEquals("12 novembre", TimestampFormat.monthAndDay(day, "fr-CA"))
        assertEquals("November 12", TimestampFormat.monthAndDay(day, "en"))
        assertEquals("novembre 2026", TimestampFormat.monthAndYear(YearMonth.from(day), "fr-CA"))

        val instant = "2026-12-01T00:15:00Z"
        val utc = ZoneId.of("UTC")
        assertEquals("1 décembre 2026", TimestampFormat.longDate(instant, "fr-CA", utc))
        assertEquals("30 novembre 2026", TimestampFormat.longDate(instant, "fr-CA", zone))
        assertEquals("December 1, 2026", TimestampFormat.longDate(instant, "en", utc))
    }

    private fun short(iso: String, locale: String = "en") =
        TimestampFormat.label(iso, TimestampFormat.Style.SHORT, locale, now, zone)

    private fun long(iso: String, locale: String = "en") =
        TimestampFormat.label(iso, TimestampFormat.Style.LONG, locale, now, zone)

    @Test
    fun `a planner day and its times read as people write them`() {
        val monday = LocalDate.of(2026, 12, 21)
        assertEquals("Dec 21 – 27", TimestampFormat.dayRange(monday, monday.plusDays(6), "en"))
        assertEquals("Dec 28 – Jan 3", TimestampFormat.dayRange(monday.plusDays(7), monday.plusDays(13), "en"))
        assertEquals("21 – 27 déc.", TimestampFormat.dayRange(monday, monday.plusDays(6), "fr-CA"))
        assertEquals("Monday, December 21", TimestampFormat.fullDay(monday, "en"))
        assertEquals("lundi 21 décembre", TimestampFormat.fullDay(monday, "fr-CA"))
        assertEquals("Mon", TimestampFormat.shortWeekday(monday, "en"))
        assertEquals("M", TimestampFormat.weekdayLetter(monday, "en"))
        assertEquals("L", TimestampFormat.weekdayLetter(monday, "fr-CA"))

        fun range(start: String, end: String, locale: String = "en") =
            TimestampFormat.timeRange(LocalTime.parse(start), LocalTime.parse(end), locale)
        assertEquals("1 – 3 PM", range("13:00", "15:00"))
        assertEquals("8 AM – 5 PM", range("08:00", "17:00"))
        assertEquals("9:30 – 11:00 AM", range("09:30", "11:00"))
        assertEquals("11 PM – 1 AM", range("23:00", "01:00"))
        assertEquals("13\u00A0h – 15\u00A0h", range("13:00", "15:00", "fr-CA"))
    }

    @Test
    fun `a time zone has the name people say`() {
        assertEquals("Eastern Time", TimestampFormat.timezoneName("America/Toronto", "en"))
        assertEquals("heure de l’Est", TimestampFormat.timezoneName("America/Toronto", "fr-CA"))
        assertEquals("Not/AZone", TimestampFormat.timezoneName("Not/AZone", "en"))
    }

    @Test
    fun `a time zone in a list is named with its city`() {
        assertEquals("Pacific Time (Los Angeles)", TimestampFormat.timezoneLabel("America/Los_Angeles", "en"))
        assertEquals("Central Time (Winnipeg)", TimestampFormat.timezoneLabel("America/Winnipeg", "en"))
        assertEquals("Heure de l’Est (Toronto)", TimestampFormat.timezoneLabel("America/Toronto", "fr-CA"))
    }

    @Test
    fun `short labels follow the buckets`() {
        assertEquals("now", short("2026-11-10T19:59:40Z"))
        assertEquals("12m", short("2026-11-10T19:48:00Z"))
        assertEquals("1:42 PM", short("2026-11-10T18:42:00Z"))
        assertEquals("Yesterday", short("2026-11-09T20:42:00Z"))
        assertEquals("Tomorrow", short("2026-11-11T20:42:00Z"))
        assertEquals("Sat", short("2026-11-07T20:42:00Z"))
        assertEquals("Sep 9", short("2026-09-09T19:42:00Z"))
        assertEquals("Sep 9, 2025", short("2025-09-09T19:42:00Z"))
    }

    @Test
    fun `minutes are short the way French writes them`() {
        val now = Instant.parse("2026-11-10T20:00:00Z")
        assertEquals("12\u00a0min", TimestampFormat.label("2026-11-10T19:48:00Z", locale = "fr-CA", now = now, zone = ZoneId.of("UTC")))
    }

    @Test
    fun `long labels add the time`() {
        assertEquals("Yesterday 3:42 PM", long("2026-11-09T20:42:00Z"))
        assertEquals("Tomorrow 3:42 PM", long("2026-11-11T20:42:00Z"))
        assertEquals("Sat 3:42 PM", long("2026-11-07T20:42:00Z"))
        assertEquals("Sep 9, 3:42 PM", long("2026-09-09T19:42:00Z"))
        assertEquals("Sep 9, 2025, 3:42 PM", long("2025-09-09T19:42:00Z"))
    }

    @Test
    fun `a clock never counts minutes, and is otherwise the long label`() {
        fun clock(iso: String) = TimestampFormat.label(iso, TimestampFormat.Style.CLOCK, "en", now, zone)
        assertEquals("2:59 PM", clock("2026-11-10T19:59:40Z"))
        assertEquals("2:48 PM", clock("2026-11-10T19:48:00Z"))
        assertEquals("Yesterday 3:42 PM", clock("2026-11-09T20:42:00Z"))
    }

    @Test
    fun `a planned time is the weekday and a short clock, with no year`() {
        fun planned(iso: String, locale: String = "en") =
            TimestampFormat.label(iso, TimestampFormat.Style.SCHEDULE, locale, now, zone)
        assertEquals("5 PM", planned("2026-11-10T22:00:00Z"))
        assertEquals("5:46 PM", planned("2026-11-10T22:46:00Z"))
        assertEquals("Wed 8 AM", planned("2026-11-11T13:00:00Z"))
        assertEquals("Nov 20, 8 AM", planned("2026-11-20T13:00:00Z"))
        assertEquals("Jan 4, 8 AM", planned("2027-01-04T13:00:00Z"))
        assertEquals("mer. 8\u00A0h", planned("2026-11-11T13:00:00Z", "fr-CA"))
    }

    @Test
    fun `french words and day-month order`() {
        assertEquals("maintenant", short("2026-11-10T19:59:40Z", "fr-CA"))
        assertEquals("Hier", short("2026-11-09T20:42:00Z", "fr-CA"))
        assertEquals("Demain", short("2026-11-11T20:42:00Z", "fr-CA"))
        assertEquals("9 sept.", short("2026-09-09T19:42:00Z", "fr-CA").replace(" ", " "))
    }

    @Test
    fun `exact names the weekday date time and zone`() {
        assertEquals(
            "Tue, Nov 10, 2026, 3:42 PM EST",
            TimestampFormat.exact("2026-11-10T20:42:00Z", "en", zone),
        )
        assertEquals(
            "Wed, Sep 9, 2026, 3:42 PM EDT",
            TimestampFormat.exact("2026-09-09T19:42:00Z", "en", zone),
        )
    }

    @Test
    fun `spoken is the label then the exact time`() {
        assertEquals(
            "Yesterday 3:42 PM, Mon, Nov 9, 2026, 3:42 PM EST",
            TimestampFormat.spoken("2026-11-09T20:42:00Z", "en", now, zone),
        )
    }

    @Test
    fun `a time minutes ago is spoken as the exact time alone`() {
        assertEquals(
            "Tue, Nov 10, 2026, 2:48 PM EST",
            TimestampFormat.spoken(now.minusSeconds(12 * 60).toString(), "en", now, zone),
        )
    }

    @Test
    fun `a bad timestamp is blank`() {
        assertEquals("", short("not a date"))
        assertEquals("", TimestampFormat.exact(null, "en", zone))
    }
}
