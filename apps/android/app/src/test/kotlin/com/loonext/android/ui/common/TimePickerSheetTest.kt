package com.loonext.android.ui.common

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.ui.theme.LoonextTheme
import java.time.LocalTime
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class, qualifiers = "w360dp-h740dp-xhdpi")
class TimePickerSheetTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun `the clock opens whole, with Save in reach`() {
        var picked: LocalTime? = null
        compose.setContent {
            LoonextTheme { TimePickerSheet("Opens at", LocalTime.of(8, 30), onDismiss = {}, onPick = { picked = it }) }
        }
        compose.onNodeWithText("Save").assertIsDisplayed().performClick()
        assertEquals(LocalTime.of(8, 30), picked)
    }

    @Test
    @Config(qualifiers = "w320dp-h533dp-xhdpi")
    fun `Save stays in reach on the smallest phone`() {
        compose.setContent {
            LoonextTheme { TimePickerSheet("Opens at", LocalTime.of(8, 30), onDismiss = {}, onPick = {}) }
        }
        compose.onNodeWithText("Save").assertIsDisplayed()
        compose.onNodeWithText("Opens at").assertIsDisplayed()
    }

    @Test
    fun `the French clock has 24 hours, as the times on the page do`() {
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) {
                LoonextTheme { TimePickerSheet("Ferme à", LocalTime.of(17, 0), onDismiss = {}, onPick = {}) }
            }
        }
        compose.onNodeWithText("Enregistrer").assertIsDisplayed()
        compose.onNodeWithText("PM").assertDoesNotExist()
    }
}
