package com.loonext.android.ui.common

import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.time.TimestampFormat
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** An app read in French on a phone set to English: its times are French too. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TimedTextTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val old = "2025-05-08T17:00:00Z"

    @After
    fun english() {
        TimestampFormat.readerLocale = MessageLocale.DEFAULT
    }

    @Test
    fun `a time in a sentence is in the language of the sentence`() {
        var line = ""
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) {
                line = timedText { time -> "Dernière activité ${time(old)}" }.visible
            }
        }
        compose.waitForIdle()
        assertEquals("Dernière activité 8 mai 2025", line)
    }

    @Test
    fun `a time already on screen follows a change of language`() {
        compose.setContent { Text(relativeTime(old)) }
        compose.onNodeWithText("May 8, 2025").assertExists()
        TimestampFormat.readerLocale = MessageLocale.FR_CA
        compose.onNodeWithText("8 mai 2025").assertExists()
    }
}
