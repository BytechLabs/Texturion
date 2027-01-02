package com.loonext.android.features.tasks

import com.loonext.android.ui.common.onAPhoneIn
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The times a customer can pick from (D277), before anything is sent. */
class VisitOffersTest {

    private val maria = CustomerText("Maria")
    private val task = PlannerTask("t1", "Swap the water heater", customer_text = maria)
    private val monday = OfferedTime("2026-12-28", "08:00", "10:00")
    private val tuesday = OfferedTime("2026-12-29", "13:00", "15:00")
    private val wednesday = OfferedTime("2026-12-30", "08:00", "10:00")

    @Test
    fun `a customer who can be texted picks for one new visit`() {
        assertTrue(canOffer(task, editing = null, repeat = null))
        assertFalse("nobody to text", canOffer(task.copy(customer_text = null), null, null))
        assertFalse("already booked", canOffer(task.copy(booked = true), null, null))
        assertFalse("done", canOffer(task.copy(done = true), null, null))
        assertFalse("a visit being changed", canOffer(task, PlannerBooking("b1", "t1", "u1", "2026-12-28", "08:00", "10:00"), null))
        assertFalse("it repeats", canOffer(task, null, UsualRepeat.EveryWeek))
        assertFalse(canOffer(null, null, null))
    }

    @Test
    fun `two or three chosen days are offered, and one or four are left to the server`() {
        val days = listOf("2026-12-29", "2026-12-28")
        assertEquals(listOf(monday, monday.copy(date = "2026-12-29")), chosenTimes(days, "08:00", "10:00"))
        assertNull(chosenTimes(days.take(1), "08:00", "10:00"))
        assertNull(chosenTimes(days + listOf("2026-12-30", "2026-12-31"), "08:00", "10:00"))
        assertNull("a time that isn't filled in", chosenTimes(days, "08:00", "08:00"))
    }

    @Test
    fun `suggested times are the server's until one is changed`() {
        val draft = OfferDraft(null)
        assertNull(draft.asked)
        draft.suggest(listOf(monday, tuesday, wednesday))
        assertNull(draft.asked)
        assertTrue(draft.isComplete)

        val first = draft.rows.first()
        draft.toggle(first.key)
        val moved = monday.copy(date = "2026-12-31")
        draft.change(first.key, moved)
        assertEquals("it stays under the finger", moved, draft.rows.first().time)
        assertEquals("and is asked in its order", listOf(tuesday, wednesday, moved), draft.asked)
        draft.suggest(listOf(monday))
        assertEquals("nothing is put back", listOf(tuesday, wednesday, moved), draft.asked)
    }

    @Test
    fun `a time is taken out and another put in, two at least`() {
        val day = PlannerDay(off = false, start = "08:00", end = "17:00", free = "08:00")
        val days = (0L until 14).map { LocalDate.parse("2026-12-21").plusDays(it).toString() }
        val week = PlannerWeek(
            today = "2026-12-23", days = days, tasks = listOf(task), bookings = emptyList(),
            people = listOf(PlannerPerson("u1", "Sam", days = days.associateWith { day.copy(off = LocalDate.parse(it).dayOfWeek.value > 5) })),
        )
        val draft = OfferDraft(listOf(monday, tuesday))
        assertTrue(draft.isComplete)
        draft.remove(draft.rows.last().key)
        assertFalse(draft.isComplete)
        draft.add(week, "u1", 120)
        assertEquals(listOf(monday, monday.copy(date = "2026-12-29")), draft.asked)
        assertEquals("open to be changed", draft.rows.last().key, draft.openKey)
        val added = draft.rows.last()
        draft.change(added.key, added.time.copy(end = added.time.start))
        assertFalse("a time that ends when it starts", draft.isComplete)
    }

    @Test
    fun `it stays one offer until it is refused, whatever is changed`() {
        val draft = OfferDraft(listOf(monday, tuesday))
        val id = draft.id
        draft.change(draft.rows.first().key, wednesday)
        assertEquals(id, draft.id)
        draft.refused()
        assertNotEquals(id, draft.id)
    }

    // What is said about it

    private val toronto = ZoneId.of("America/Toronto")
    private val now = ZonedDateTime.of(2026, 12, 27, 10, 0, 0, 0, toronto)

    private fun span(day: Int, hour: Int): OfferedSpan {
        val from = now.withDayOfMonth(day).withHour(hour)
        return OfferedSpan(from.toInstant().toString(), from.plusHours(2).toInstant().toString())
    }

    private val offer = VisitOffer("o1", "t1", "c1", listOf(span(28, 9), span(29, 13), span(30, 8)))

    @Test
    fun `the times are read in one line, and the one they picked by itself`() {
        assertEquals("Waiting for them to pick", offerLine(offer, now, "en"))
        assertEquals("Tomorrow 9 AM, Tue 1 PM, Wed 8 AM", offeredWords(offer, now, "en").withoutSign())
        assertEquals("They picked Tue 1 PM", offerLine(offer.copy(picked = 2), now, "en").withoutSign())
        assertEquals("En attente de son choix", offerLine(offer, now, "fr-CA"))
    }

    @Test
    fun `where nothing else says whose it is, the line has the name`() {
        val picked = offer.copy(picked = 2).pickedTime?.starts_at
        assertEquals("Maria is picking a time", offerLine(null, now, "en", "Maria"))
        assertEquals("Maria picked Tue\u00A01\u00A0PM", offerLine(picked, now, "en", "Maria").replace("\u00A0EST", ""))
        assertEquals("Maria a choisi : mar.\u00A013\u00A0h", offerLine(picked, now, "fr-CA", "Maria").replace("\u00A0HNE", ""))
    }

    @Test
    fun `an hour in French isn't cut in two`() {
        assertEquals("1: lun. 28 déc. à 8\u00A0h\u00A000", "1: lun. 28 déc. à 8 h 00".withWholeHours())
        assertEquals("8\u00A0h\u00A000 – 10\u00A0h\u00A030", "8 h 00 – 10 h 30".withWholeHours())
        assertEquals("Heure choisie : mar. 13\u00A0h", offerLine(offer.copy(picked = 2), now, "fr-CA").removeSuffix(" HNE"))
    }

    @Test
    fun `on another clock than the reader's, the zone is said once`() {
        onAPhoneIn("America/Vancouver") {
            assertEquals("Tomorrow 9 AM, Tue 1 PM, Wed 8 AM EST", offeredWords(offer, now, "en"))
            assertEquals("They picked Tue 1 PM EST", offerLine(offer.copy(picked = 2), now, "en"))
        }
    }

    private fun String.withoutSign() = removeSuffix(" EST")
}
