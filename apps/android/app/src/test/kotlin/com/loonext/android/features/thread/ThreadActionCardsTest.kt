package com.loonext.android.features.thread

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h640dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ThreadActionCardsTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun tallCardsScrollWithoutMovingTheComposerOffscreen() {
        var taps = 0
        compose.setContent {
            LoonextTheme {
                Column(Modifier.fillMaxSize()) {
                    ThreadActionCards {
                        repeat(24) { Text("Card $it", Modifier.heightIn(min = 48.dp)) }
                    }
                    TextButton(onClick = { taps++ }) { Text("Send") }
                }
            }
        }

        val send = compose.onNodeWithText("Send")
        send.assertIsDisplayed()
        compose.onNodeWithText("Card 23").performScrollTo().assertIsDisplayed()
        send.assertIsDisplayed().performTouchInput { click() }
        compose.runOnIdle { assertEquals(1, taps) }
    }
}
