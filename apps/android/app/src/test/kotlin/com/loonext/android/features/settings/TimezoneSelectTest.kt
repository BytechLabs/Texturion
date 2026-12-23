package com.loonext.android.features.settings

import com.loonext.android.core.model.MessageLocale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The time zones offered: the ones a US or Canadian number can be in. */
class TimezoneSelectTest {
    private fun zones(stored: String) = timezoneOptions(stored, MessageLocale.EN).map { it.value }

    @Test
    fun `each North American zone is offered once, by name`() {
        val options = timezoneOptions("America/Toronto", MessageLocale.EN)
        assertEquals(1, options.count { it.value == "America/Toronto" })
        assertEquals("Eastern Time (Toronto)", options.first { it.value == "America/Toronto" }.label)
        assertEquals(options.map { it.label }.sorted(), options.map { it.label })
        assertFalse(options.any { it.value == "America/Argentina/Buenos_Aires" })
    }

    @Test
    fun `a stored zone from somewhere else is kept`() {
        assertTrue("Europe/London" in zones("Europe/London"))
        assertFalse("Europe/London" in zones("America/Toronto"))
    }

    @Test
    fun `nothing blank is offered before a zone has loaded`() {
        assertFalse(zones("").any { it.isEmpty() })
    }
}
