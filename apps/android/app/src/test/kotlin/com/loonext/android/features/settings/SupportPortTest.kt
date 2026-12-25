package com.loonext.android.features.settings

import com.loonext.android.core.diag.RecentErrors
import com.loonext.android.core.i18n.AppStrings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SupportPortTest {
    @Test
    fun `the answers cover the confusions the issue names`() {
        val all = SUPPORT_TOPICS
            .joinToString(" ") { (question, answer) -> AppStrings.translate(null, question) + AppStrings.translate(null, answer) }
            .lowercase()
        for (subject in listOf("registration", "spending cap", "stop", "transfer")) {
            assertTrue("no answer mentions $subject", all.contains(subject))
        }
    }

    @Test
    fun `a recorded error keeps the diagnostic and drops the customer`() {
        // A buffer that holds PII and filters on read is one careless caller
        // away from leaking it. The digits were never the diagnostic.
        assertEquals(
            "send to [number] failed: carrier_rejected",
            RecentErrors.scrub("send to +1 415 555 0142 failed: carrier_rejected"),
        )
        assertEquals("mail to [email] bounced", RecentErrors.scrub("mail to bob@acme.co bounced"))
    }

    @Test
    fun `the ring reports newest first and stays bounded`() {
        RecentErrors.clear()
        for (i in 1..20) RecentErrors.record("failure $i")
        val lines = RecentErrors.recentLines()
        assertEquals(6, lines.size)
        assertTrue(lines.first().endsWith("failure 20"))
        assertTrue(lines.last().endsWith("failure 15"))
        RecentErrors.clear()
    }
}
