package com.loonext.android.ui.common

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FitSegmentsTest {
    private fun fit(vararg words: Int, room: Dp = 300.dp, byLabel: Boolean = false): SegmentFit {
        val labels = words.map { it.dp }
        return fitSegments(labels, labels, labels.map { 0.dp }, room, padding = 11.dp, byLabel = byLabel)
    }

    /** What each label is left with, beside what it needs. */
    private fun SegmentFit.roomFor(index: Int, room: Dp = 300.dp) =
        room * (shares[index] / shares.sum()) - padding * 2

    @Test
    fun `short labels share the width equally`() {
        assertEquals(SegmentFit(listOf(1f, 1f, 1f), 11.dp, 1f), fit(40, 50, 78))
    }

    @Test
    fun `a label too long for its share takes some of the others`() {
        val fit = fit(40, 50, 120)
        assertEquals(1f, fit.scale)
        assertEquals(11.dp, fit.padding)
        assertTrue(fit.roomFor(2) >= 120.dp)
        assertTrue(fit.roomFor(0) >= 40.dp)
    }

    @Test
    fun `the padding gives way before the letters do`() {
        val fit = fit(70, 80, 120)
        assertEquals(1f, fit.scale)
        assertTrue(fit.padding < 11.dp)
        assertTrue(fit.roomFor(2) >= 120.dp)
    }

    @Test
    fun `words wider than the screen are drawn smaller and stay whole`() {
        val fit = fit(110, 120, 160)
        assertTrue(fit.scale in 0.6f..0.72f)
        assertTrue(fit.roomFor(2) >= 160.dp * fit.scale)
        assertTrue(fit.roomFor(0) >= 110.dp * fit.scale)
    }
}
