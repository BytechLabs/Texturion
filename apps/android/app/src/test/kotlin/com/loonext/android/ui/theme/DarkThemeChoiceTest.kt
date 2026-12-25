package com.loonext.android.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.v2.createComposeRule
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.ui.common.GuardException
import com.loonext.android.ui.common.PatternGuard
import com.loonext.android.ui.common.callRule
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Dark is picked in the app as often as on the phone, so a color asks [isDarkTheme]. The
 * phone's own setting is read only where the theme is chosen.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class DarkThemeChoiceTest {
    @get:Rule val compose = createComposeRule()

    private val rule = "reads the phone's setting instead of the app's"

    private val guard = PatternGuard(
        name = "DarkThemeChoiceTest",
        home = setOf("ui/theme/Theme.kt"),
        rules = listOf(callRule(rule, "isSystemInDarkTheme", Regex(""))),
        roster = listOf(
            GuardException("MainActivity.kt", rule, 1, "Chooses the theme: the phone's setting when the app has none."),
            GuardException("features/calls/CallActivity.kt", rule, 1, "Chooses the theme for a call that opens by itself."),
        ),
    )

    private fun noteInk(isDark: Boolean): Color {
        var ink = Color.Unspecified
        compose.setContent { LoonextTheme(darkTheme = isDark) { ink = NoteAmber.ink() } }
        compose.waitForIdle()
        return ink
    }

    @Test
    fun `dark picked in the app wins over a phone in light mode`() =
        assertEquals(BrandColor.DarkAmber, noteInk(isDark = true))

    @Test
    @Config(qualifiers = "+night")
    fun `light picked in the app wins over a phone in dark mode`() =
        assertEquals(BrandColor.Amber, noteInk(isDark = false))

    @Test fun `G-0 the scan walked real source`() = guard.scansRealSource()
    @Test fun `G-1 no color follows the phone past the app`() = guard.noUnlistedCopies()
    @Test fun `G-2 every named exception still matches`() = guard.rosterIsClosed()
    @Test fun `G-3 every exception gives a reason`() = guard.everyExceptionGivesAReason()
}
