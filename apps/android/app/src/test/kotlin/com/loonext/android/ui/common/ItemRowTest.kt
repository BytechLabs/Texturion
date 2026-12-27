package com.loonext.android.ui.common

import androidx.compose.foundation.layout.width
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ItemRowTest {
    @get:Rule
    val compose = createComposeRule()

    private fun show(fontScale: Float) = compose.setContent {
        CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
            LoonextTheme { ItemRow("Service the furnace", Modifier.width(320.dp), value = "20 days left", onOpen = {}) }
        }
    }

    private fun bounds(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).getBoundsInRoot()

    @Test
    fun `the figure stands beside the name`() {
        show(1f)
        assertTrue(bounds("20 days left").left >= bounds("Service the furnace").right)
    }

    @Test
    fun `with large text the figure stands under the name`() {
        show(2f)
        assertTrue(bounds("20 days left").top >= bounds("Service the furnace").bottom)
    }
}
