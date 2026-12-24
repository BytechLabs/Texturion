package com.loonext.android.core.time

import com.loonext.android.ui.common.PatternGuard
import com.loonext.android.ui.common.regexRule
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerTimeTest {
    private val guard = PatternGuard(
        name = "ServerTimeTest",
        home = setOf("core/time/ServerTime.kt"),
        rules = listOf(regexRule("parse", Regex("""\b(?:Instant|OffsetDateTime|ZonedDateTime)\.parse\("""))),
        roster = emptyList(),
    )

    @Test fun `reads every way the server writes a moment`() {
        val noon = Instant.ofEpochSecond(1_784_116_800)
        listOf(
            "2026-07-15T12:00:00Z",
            "2026-07-15T12:00:00+00:00",
            "2026-07-15T12:00:00.000+00:00",
            "2026-07-15T08:00:00-04:00",
        ).forEach { assertEquals(it, noon, parseServerTime(it)) }
    }

    @Test fun `answers null for a time it can't read`() {
        listOf(null, "", "soon", "2026-07-15").forEach { assertNull(it, parseServerTime(it)) }
    }

    // Unit tests run on a newer Java that reads both, so only the source shows the difference.
    @Test fun `no other file reads a server time itself`() {
        guard.scansRealSource()
        guard.noUnlistedCopies()
    }
}
