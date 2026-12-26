package com.loonext.android.features.settings

import com.loonext.android.core.model.Usage
import com.loonext.android.core.model.UsageStatus
import com.loonext.android.core.model.UsageVoice
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #178: which meter a warning names, what this period used of each cap, and
 * the decode default that keeps
 * pre-#178 payloads rendering as the calm state.
 */
class UsageStatusLogicTest {
    private fun usage(
        usedSegments: Long = 0,
        includedSegments: Long = 500,
        capSegments: Long? = 5000,
        usedMinutes: Long = 0,
        includedMinutes: Long = 2500,
        capMinutes: Long? = 25000,
    ) = Usage(
        used_segments = usedSegments,
        included_segments = includedSegments,
        cap_segments = capSegments,
        voice = UsageVoice(
            used_minutes = usedMinutes,
            included_minutes = includedMinutes,
            cap_minutes = capMinutes,
        ),
    )

    @Test
    fun `the hotter meter is named, and both once both run hot`() {
        val messages = listOf(UsageMeter.MESSAGES)
        assertEquals(messages, hotMeters(usage(usedSegments = 450, usedMinutes = 100)))
        assertEquals(listOf(UsageMeter.CALLING), hotMeters(usage(usedSegments = 50, usedMinutes = 2400)))
        assertEquals(UsageMeter.entries, hotMeters(usage(usedSegments = 600, usedMinutes = 2000)))
        assertEquals(messages, hotMeters(usage(usedSegments = 600, usedMinutes = 1500)))
        assertEquals(messages, hotMeters(usage(includedSegments = 0, includedMinutes = 0)))
    }

    @Test
    fun `a missing message cap means the ceiling, and calling can have none`() {
        val uncapped = usage(capSegments = null, capMinutes = null, usedSegments = 400)
        assertEquals(CapUse(400, 5000), messageCap(uncapped))
        assertNull(minuteCap(uncapped))
    }

    @Test
    fun `a cap is reached at its own number`() {
        assertFalse(messageCap(usage(usedSegments = 4999)).isReached)
        assertTrue(messageCap(usage(usedSegments = 5000)).isReached)
        assertEquals(0.95, minuteCap(usage(usedMinutes = 23750))!!.share, 1e-9)
    }

    // -- decode default -------------------------------------------------------

    @Test
    fun `payloads without status decode as the calm state`() {
        val json = Json { ignoreUnknownKeys = true }
        val decoded = json.decodeFromString<Usage>("""{"used_segments":12}""")
        assertEquals(UsageStatus.QUIET, decoded.status)
    }
}
