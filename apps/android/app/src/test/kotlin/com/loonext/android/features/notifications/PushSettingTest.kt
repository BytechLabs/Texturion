package com.loonext.android.features.notifications

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PushSettingTest {
    @get:Rule
    val compose = createComposeRule()

    private val changes = mutableListOf<Boolean>()
    private var timesAsked = 0

    private fun show(enabled: Boolean, phone: PhonePushState) {
        compose.setContent {
            LoonextTheme {
                Column {
                    PushSetting(
                        enabled = enabled,
                        phone = phone,
                        onChange = { changes += it },
                        onTurnOnHere = { timesAsked++ },
                    )
                }
            }
        }
    }

    @Test
    fun `switching push on asks for this phone in the same press`() {
        show(enabled = false, phone = PhonePushState.Off)
        compose.onNodeWithText("Push notifications").performClick()
        assertEquals(listOf(true), changes)
        assertEquals(1, timesAsked)
    }

    @Test
    fun `a phone that refused is not sent to its settings by the switch`() {
        show(enabled = false, phone = PhonePushState.Blocked)
        compose.onNodeWithText("Push notifications").performClick()
        assertEquals(listOf(true), changes)
        assertEquals(0, timesAsked)
    }

    @Test
    fun `a phone that is allowed has only the switch`() {
        show(enabled = true, phone = PhonePushState.On)
        compose.onNode(isToggleable()).assertIsOn()
        compose.onAllNodesWithText("Turn on here").assertCountEquals(0)
        compose.onAllNodesWithText("Open settings").assertCountEquals(0)
    }

    @Test
    fun `a phone that is off has only Turn on here`() {
        show(enabled = true, phone = PhonePushState.Off)
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
        compose.onNodeWithText("Turn on here").performClick()
        assertEquals(1, timesAsked)
    }

    @Test
    fun `a phone that refused says so, and links to its settings`() {
        show(enabled = true, phone = PhonePushState.Blocked)
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
        compose.onNodeWithText("Off for Loonext in this phone's settings.").assertIsDisplayed()
        compose.onNodeWithText("Open settings").performClick()
        assertEquals(1, timesAsked)
    }

    @Test
    fun `nothing is said about this phone while push is off`() {
        show(enabled = false, phone = PhonePushState.Off)
        compose.onNode(isToggleable()).assertIsOff()
        compose.onAllNodesWithText("Turn on here").assertCountEquals(0)
    }
}
