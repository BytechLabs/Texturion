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

    private val asked = mutableListOf<String>()

    private fun show(enabled: Boolean, phone: PhonePushState) {
        compose.setContent {
            LoonextTheme {
                Column {
                    PushSetting(
                        enabled = enabled,
                        phone = phone,
                        onEnable = { asked += "enable" },
                        onTurnOnHere = { asked += "on here" },
                        onTurnOffHere = { asked += "off here" },
                    )
                }
            }
        }
    }

    private fun press() = compose.onNodeWithText("Notifications on this phone").performClick()

    @Test
    fun `switching on asks for this phone and turns push on in the same press`() {
        show(enabled = false, phone = PhonePushState.Off)
        compose.onNode(isToggleable()).assertIsOff()
        press()
        assertEquals(listOf("enable", "on here"), asked)
    }

    @Test
    fun `a phone that is off leaves push for the other devices alone`() {
        show(enabled = true, phone = PhonePushState.Off)
        compose.onNode(isToggleable()).assertIsOff()
        press()
        assertEquals(listOf("on here"), asked)
    }

    @Test
    fun `a phone that refused is not sent to its settings by the switch`() {
        show(enabled = false, phone = PhonePushState.Blocked)
        press()
        assertEquals(listOf("enable"), asked)
    }

    @Test
    fun `the switch turns off this phone only`() {
        show(enabled = true, phone = PhonePushState.On)
        compose.onNode(isToggleable()).assertIsOn()
        compose.onAllNodesWithText("Open settings").assertCountEquals(0)
        press()
        assertEquals(listOf("off here"), asked)
    }

    @Test
    fun `the switch is off while push is off everywhere`() {
        show(enabled = false, phone = PhonePushState.On)
        compose.onNode(isToggleable()).assertIsOff()
        press()
        assertEquals(listOf("enable"), asked)
    }

    @Test
    fun `a phone that refused has a warning and the way to allow them, and no switch`() {
        show(enabled = true, phone = PhonePushState.Blocked)
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
        compose.onNodeWithText("Blocked").assertIsDisplayed()
        compose.onNodeWithText("Off for Loonext in this phone's settings.").assertIsDisplayed()
        compose.onNodeWithText("Open settings").performClick()
        assertEquals(listOf("on here"), asked)
    }

    @Test
    fun `a phone that can't have them has no switch`() {
        show(enabled = true, phone = PhonePushState.Unavailable)
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
    }
}
