package com.loonext.android.ui.common

import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class BesideOrUnderTest {
    @get:Rule
    val compose = createComposeRule()

    private fun show(fontScale: Float, title: String) = compose.setContent {
        CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
            LoonextTheme {
                BesideOrUnderIfNeeded({ Text("Move day") }, Modifier.width(320.dp)) { place -> Text(title, place) }
            }
        }
    }

    private fun bounds(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).getBoundsInRoot()

    private fun assertBeside(title: String) = assertTrue(bounds("Move day").left >= bounds(title).right)

    @Test
    fun `a button stands beside a long title at the usual size`() {
        show(1f, LONG)
        assertBeside(LONG)
    }

    @Test
    fun `in large text it stays beside a short title`() {
        show(1.5f, "Open")
        assertBeside("Open")
    }

    @Test
    fun `in large text it goes under a title that leaves no room`() {
        show(2f, LONG)
        assertTrue(bounds("Move day").top >= bounds(LONG).bottom)
    }

    private companion object {
        const val LONG = "Wednesday, September 23, in the week after"
    }
}
