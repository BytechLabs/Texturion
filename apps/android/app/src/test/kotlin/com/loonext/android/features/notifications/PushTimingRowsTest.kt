package com.loonext.android.features.notifications

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.model.NotificationPrefs
import com.loonext.android.core.oncall.OnCall
import com.loonext.android.ui.theme.LoonextTheme
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PushTimingRowsTest {
    @get:Rule
    val compose = createComposeRule()

    private val everythingAtOnce = NotificationPrefs(email_enabled = true, push_enabled = true)
    private val saves = mutableListOf<NotificationPrefs>()
    private var timesNever = 0

    private fun show(prefs: NotificationPrefs = everythingAtOnce) {
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    PushTimingRows(prefs, onSave = { saves += it }, onNever = { timesNever++ })
                }
            }
        }
    }

    private fun press(text: String) {
        compose.onNodeWithText(text).performScrollTo().performClick()
    }

    private fun showChoices(prefs: NotificationPrefs = everythingAtOnce) {
        show(prefs)
        press("When they arrive")
        compose.waitForIdle()
    }

    private fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y

    private fun allSetTo(mode: String) = OnCall.CATEGORY_KEYS.keys.associateWith { mode }

    @Test
    fun `the row says the choice, and opens the rest`() {
        show()
        compose.onNodeWithText("Straight away").assertIsDisplayed()
        compose.onAllNodesWithText("Grouped up").assertCountEquals(0)
        press("When they arrive")
        compose.onNodeWithText("Grouped up").assertExists()
        compose.onAllNodesWithText("Voicemails").assertCountEquals(0)
    }

    @Test
    fun `one choice sets every kind, with the window filled in`() {
        showChoices()
        press("Grouped up")
        assertEquals(
            listOf(
                everythingAtOnce.copy(
                    delivery = allSetTo(OnCall.DELIVERY_BATCHED),
                    batch_window_minutes = 15,
                ),
            ),
            saves,
        )
    }

    @Test
    fun `once a day fills in a time`() {
        showChoices()
        press("Once a day")
        assertEquals("17:00", saves.single().summary_at)
        assertEquals(allSetTo(OnCall.DELIVERY_SUMMARY), saves.single().delivery)
    }

    @Test
    fun `straight away clears every kind and the window`() {
        showChoices(
            everythingAtOnce.copy(
                delivery = allSetTo(OnCall.DELIVERY_BATCHED),
                batch_window_minutes = 30,
            ),
        )
        press("Straight away")
        assertEquals(listOf(everythingAtOnce), saves)
    }

    @Test
    fun `never is for every device, and closes the choices`() {
        showChoices()
        press("Never")
        compose.waitForIdle()
        assertEquals(1, timesNever)
        assertTrue(saves.isEmpty())
        compose.onAllNodesWithText("Grouped up").assertCountEquals(0)
    }

    @Test
    fun `with push off only the choice is left, and any other one turns it back on`() {
        showChoices(everythingAtOnce.copy(push_enabled = false))
        compose.onAllNodes(isToggleable()).assertCountEquals(0)
        press("Straight away")
        assertEquals(listOf(everythingAtOnce), saves)
    }

    @Test
    fun `only the choices that wait say that emergencies don't`() {
        showChoices()
        for (detail in listOf(
            "Each one as it happens.",
            "One notification covers everything since the last one. Emergencies don't wait.",
            "Everything waits for your daily summary, except emergencies.",
            "Off on all your devices, emergencies too.",
            "Choose for texts, calls, tasks and more.",
        )) compose.onNodeWithText(detail).assertExists()
    }

    @Test
    fun `asking for each kind lists them and saves nothing`() {
        showChoices()
        press("Different for each kind")
        compose.onNodeWithText("Voicemails").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Missed calls").performScrollTo().assertIsDisplayed()
        assertTrue(saves.isEmpty())
        // Nothing between the choice and its lists.
        assertTrue(top("Never") < top("Different for each kind"))
    }

    @Test
    fun `kinds that already differ are listed at once`() {
        showChoices(
            everythingAtOnce.copy(
                delivery = mapOf("voicemails" to OnCall.DELIVERY_SUMMARY),
                summary_at = "17:00",
            ),
        )
        compose.onNodeWithText("Voicemails").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun `a daily summary that notifications wait for has no switch`() {
        show(
            everythingAtOnce.copy(
                delivery = allSetTo(OnCall.DELIVERY_SUMMARY),
                summary_at = "17:00",
            ),
        )
        compose.onAllNodes(isToggleable()).assertCountEquals(1)
        compose.onNode(isToggleable() and hasText("Quiet hours")).assertExists()
    }

    @Test
    fun `quiet hours start filled in, in this phone's time zone`() {
        show()
        press("Quiet hours")
        assertEquals(
            listOf(
                everythingAtOnce.copy(
                    quiet_from = "22:00",
                    quiet_to = "07:00",
                    quiet_timezone = TimeZone.getDefault().id,
                ),
            ),
            saves,
        )
    }

    @Test
    fun `quiet hours that are on show both times`() {
        show(everythingAtOnce.copy(quiet_from = "22:00", quiet_to = "07:00"))
        compose.onNodeWithText("to").performScrollTo().assertIsDisplayed()
    }
}
