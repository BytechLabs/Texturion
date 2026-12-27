package com.loonext.android.ui.common

import android.icu.text.DateFormat
import androidx.compose.material3.DatePicker
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.ui.theme.LoonextTheme
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MonthPickerTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `the week starts on Monday on a phone set to America or Canada`() {
        for (locale in listOf(Locale.US, Locale.CANADA, Locale.CANADA_FRENCH)) {
            // The phone's own calendar, which Android reads weeks from.
            assertEquals(
                "$locale",
                android.icu.util.Calendar.MONDAY,
                android.icu.util.Calendar.getInstance(mondayFirst(locale)).firstDayOfWeek,
            )
        }
    }

    @Test
    fun `dates are still written the phone's way`() {
        for (locale in listOf(Locale.US, Locale.CANADA, Locale.CANADA_FRENCH)) {
            for (skeleton in listOf("yMMMd", "yMd", "yMMMM")) {
                assertEquals(
                    DateFormat.getPatternInstance(skeleton, locale).format(0L),
                    DateFormat.getPatternInstance(skeleton, mondayFirst(locale)).format(0L),
                )
            }
        }
    }

    @Test
    fun `the month is in the app's language, Monday first`() {
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides "fr-CA") {
                    DatePicker(rememberMonthState(initialSelectedDateMillis = 1_798_329_600_000L))
                }
            }
        }
        val days = setOf("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
        val shown = compose.onAllNodes(SemanticsMatcher("a weekday") { node ->
            node.config.getOrNull(SemanticsProperties.ContentDescription)?.singleOrNull() in days
        }, useUnmergedTree = true).fetchSemanticsNodes()
            .sortedBy { it.positionInRoot.x }
            .map { it.config[SemanticsProperties.ContentDescription].single() }
        assertEquals("lundi", shown.first())
        assertEquals("dimanche", shown.last())
    }
}
