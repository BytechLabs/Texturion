package com.loonext.android.core.time

import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ClockRulesTest {
    private val nineInVancouver = Instant.parse("2026-12-29T16:00:00Z")

    @Test
    fun `a visit is at the right hour on a phone that still turns its clock back`() {
        // Los Angeles still changes its clock, as Vancouver did under the old rules.
        val old = zoneOf("America/Vancouver") { ZoneId.of("America/Los_Angeles") }
        assertEquals("9:00 AM", TimestampFormat.clock(nineInVancouver.atZone(old)).replace('\u202F', ' '))
        assertEquals("GMT-7", TimestampFormat.zoneSign(nineInVancouver.atZone(old)))
        assertEquals("Pacific Time", TimestampFormat.timezoneTitle(zoneNameId(old!!)))
    }

    @Test
    fun `every zone that stopped is right whatever rules this machine has`() {
        val hours = listOf("Vancouver", "Edmonton", "Winnipeg", "Whitehorse")
            .map { nineInVancouver.atZone(zoneOf("America/$it")).hour }
        assertEquals(listOf(9, 10, 11, 9), hours)
    }

    @Test
    fun `a phone with today's rules keeps them, and so does a zone that still changes`() {
        assertEquals(ZoneId.of("America/Phoenix"), zoneOf("America/Vancouver") { ZoneId.of("America/Phoenix") })
        assertEquals(ZoneId.of("America/Toronto"), zoneOf("America/Toronto"))
        assertEquals("America/Toronto", zoneNameId(ZoneId.of("America/Toronto")))
        assertEquals(ZoneOffset.ofHours(-5), zoneOf("America/Toronto")!!.rules.getOffset(nineInVancouver))
        assertNull(zoneOf("America/Atlantis"))
        assertNull(zoneOf(null))
    }

    @Test
    fun `no screen makes a zone of its own`() {
        val root = listOf("src/main/kotlin", "app/src/main/kotlin", "apps/android/app/src/main/kotlin")
            .map(::File).first { it.exists() }
        val files = root.walkTopDown().filter { it.extension == "kt" && "/core/time/" !in it.invariantSeparatorsPath }.toList()
        assertTrue("the scan found no sources", files.size > 100)
        val own = files.flatMap { file ->
            Regex("""ZoneId\.of\((?!"UTC"\))[^\n]*""").findAll(file.readText()).map { "${file.name}: ${it.value}" }
        }
        assertEquals("Use zoneOf or workspaceZone, which are right on phones with old clock rules.", emptyList<String>(), own)
    }
}
