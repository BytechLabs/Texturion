package com.loonext.android.ui.common

import androidx.compose.ui.text.font.FontWeight
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.ui.theme.LoonextTypography
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #731: a settings group heading must not look like the rows under it. Web
 * pins this with `GROUP_HEADING_CLASS` (12px, semibold, muted) against
 * `NAV_LINK_CLASS` (14px, medium, ink); this pins the phone's heading against
 * a row's title.
 */
class SectionHeadingStyleTest {
    @Test
    fun `a heading is smaller than a row title`() {
        assertTrue(SectionHeadingStyle.fontSize.value < LoonextTypography.bodyLarge.fontSize.value)
        assertEquals(12.5f, SectionHeadingStyle.fontSize.value, 0.001f)
    }

    @Test
    fun `a heading is bolder than a row title`() {
        val row = LoonextTypography.bodyLarge.fontWeight ?: FontWeight.Normal
        assertTrue(SectionHeadingStyle.weight.weight > row.weight)
    }

    @Test
    fun `no words are stored in capitals`() {
        // Keywords a customer texts, and an example of one.
        val keywords = setOf("settings.emergencyAddWordPlaceholder")
        val shouted = (AppStrings.en.entries + AppStrings.frCA.entries).filter { (key, words) ->
            key !in keywords && words.count { it.isLetter() } > 5 && words == words.uppercase()
        }
        assertEquals(emptyList<String>(), shouted.map { "${it.key}: ${it.value}" })
    }
}
