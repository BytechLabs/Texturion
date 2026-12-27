package com.loonext.android.features.foryou

import com.loonext.android.core.model.LeadSourceCount
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.MessageLocale
import org.junit.Assert.assertEquals
import org.junit.Test

/** #301: the rows the lead-source card works out for itself, as the website does. */
class LeadSourcesCardTest {

    private val locale = MessageLocale.DEFAULT

    private fun source(name: String, total: Int) =
        LeadSourceCount(lead_source_id = name, name = name, by_number = total, total = total)

    @Test
    fun `a long tail is folded into one row rather than listed`() {
        // A list of eleven channels is a list nobody reads to the bottom.
        val many = LeadSourceReport(
            sources = listOf(
                source("A", 10),
                source("B", 9),
                source("C", 8),
                source("D", 7),
                source("E", 6),
                source("F", 5),
            ),
            unknown = 0,
            total = 45,
        )
        val rows = visibleRows(many, locale)
        assertEquals(5, rows.size)
        assertEquals("2 more" to 11, rows[4])
    }

    @Test
    fun `the website is ranked with the sources, not pinned under them`() {
        // #232. A workspace whose site brings in most of the work should read
        // that at the TOP of the list — position is what an owner reads first,
        // and a row pinned last says the opposite of its own number. Same
        // order as web's LC-8 and iOS's, because a hand-port is exactly where
        // two platforms start showing different pictures of one month.
        val report = LeadSourceReport(
            sources = listOf(source("Truck", 30), source("Google", 10)),
            widget = 45,
            unknown = 10,
            total = 95,
        )
        assertEquals(
            listOf("Your website" to 45, "Truck" to 30, "Google" to 10),
            visibleRows(report, locale),
        )
    }

    @Test
    fun `a short list is not folded at all`() {
        val few = LeadSourceReport(
            sources = listOf(source("A", 10), source("B", 9)),
            unknown = 0,
            total = 19,
        )
        assertEquals(listOf("A" to 10, "B" to 9), visibleRows(few, locale))
    }
}
