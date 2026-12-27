package com.loonext.android.features.thread

import com.loonext.android.core.model.DestinationClock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #225 — the composer's "what time is it there" line.
 *
 * Two things are pinned, and both are about restraint: it appears ONLY when it
 * is quiet there, and it never claims more certainty than the rung it came
 * from. Ported 1:1 to iOS and web, because the failure mode is one app telling
 * somebody a different hour than another — worse than no hint at all.
 */
class DestinationClockCopyTest {
    private fun clock(
        hour: Int = 21,
        quiet: Boolean = true,
        source: String = "area_code",
    ) = DestinationClock(
        timezone = "America/Toronto",
        source = source,
        local_hour = hour,
        quiet = quiet,
    )

    @Test
    fun `says nothing during the day`() {
        // The whole design: silent when the answer would not change anything.
        assertNull(theirTimeLine(clock(hour = 14, quiet = false)))
    }

    @Test
    fun `says nothing when the clock could not be resolved`() {
        assertNull(theirTimeLine(null))
    }

    @Test
    fun `gives the hour in plain twelve-hour terms when it is quiet`() {
        val line = theirTimeLine(clock(hour = 21))
        assertTrue(line, line!!.contains("9pm"))
        assertTrue(line, line.contains("where they are"))
    }

    @Test
    fun `uses a Canadian French hour for the destination clock`() {
        val line = theirTimeLine(clock(), locale = "fr-CA")!!
        assertEquals("Il est environ 21\u00A0h chez lui, d'après son indicatif régional.", line)
        val midnight = theirTimeLine(clock(hour = 0, source = "contact"), locale = "fr-CA")
        assertEquals("Il est environ 0\u00A0h chez lui.", midnight)
    }

    @Test
    fun `handles midnight and noon without saying zero`() {
        assertTrue(theirTimeLine(clock(hour = 0))!!.contains("12am"))
        // Noon is never quiet under the default window, but Texas Sundays make
        // it reachable — and "0pm" would be the giveaway nobody checked.
        assertTrue(theirTimeLine(clock(hour = 12))!!.contains("12pm"))
    }

    @Test
    fun `says when the time is a guess`() {
        assertEquals("It's about 9pm where they are.", theirTimeLine(clock(source = "contact")))
        assertEquals("It's about 9pm where they are, going by their area code.", theirTimeLine(clock()))
        // Our own clock must not read as the customer's.
        assertEquals(
            "It's about 9pm at your business. We don't know their time zone.",
            theirTimeLine(clock(source = "company")),
        )
    }
}
