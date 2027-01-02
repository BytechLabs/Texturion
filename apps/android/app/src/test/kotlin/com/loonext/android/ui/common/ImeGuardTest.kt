package com.loonext.android.ui.common

import android.graphics.Insets
import android.view.ViewGroup
import android.view.WindowInsets
import androidx.activity.ComponentActivity
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * [assertAboveIme] on a screen with a keyboard. [ImeCoverageTest] covers the sum and never saw
 * that the modifier under it had stopped calling back, which Compose 1.13 did.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class ImeGuardTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun screen(above: Dp, scroll: ScrollState? = null) {
        compose.setContent {
            val column = Modifier.fillMaxSize().assertAboveIme("test")
            Column(if (scroll != null) column.verticalScroll(scroll) else column) {
                Spacer(Modifier.height(above))
                BasicTextField("", {}, Modifier.height(40.dp).testTag("field"))
                if (scroll != null) Spacer(Modifier.height(2000.dp))
            }
        }
        compose.onNodeWithTag("field").requestFocus()
    }

    private fun openKeyboard() {
        val insets = WindowInsets.Builder()
            .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, 300))
            .setVisible(WindowInsets.Type.ime(), true)
            .build()
        compose.runOnUiThread {
            compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0).dispatchApplyWindowInsets(insets)
        }
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
    }

    @Test
    fun `a focused field under the keyboard is reported`() {
        screen(above = 500.dp)
        try {
            openKeyboard()
        } catch (e: IllegalStateException) {
            assertTrue(e.message.orEmpty(), e.message.orEmpty().contains("IME-COVERED INPUT"))
            return
        }
        fail("the guard said nothing")
    }

    @Test
    fun `a focused field above the keyboard is left alone`() {
        screen(above = 100.dp)
        openKeyboard()
    }

    @Test
    fun `a focused field somebody scrolled away from is left alone`() {
        val scroll = ScrollState(0)
        screen(above = 100.dp, scroll = scroll)
        compose.runOnIdle { scroll.dispatchRawDelta(900f) }
        openKeyboard()
        assertTrue("the field is still on the screen", scroll.value > 140)
    }
}
