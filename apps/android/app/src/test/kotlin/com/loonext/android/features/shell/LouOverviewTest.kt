package com.loonext.android.features.shell

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.model.AiFeatureUsage
import com.loonext.android.core.model.AiOutcomeLine
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w411dp-h891dp")
class LouOverviewTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened = 0

    private fun show(vararg features: AiFeatureUsage, canTurnOn: Boolean = true) {
        compose.setContent {
            LoonextTheme { LouSkills(features.toList(), canTurnOn, onOpenSettings = { opened++ }) }
        }
    }

    private fun feature(key: String, used: Long = 0, enabled: Boolean = true) =
        AiFeatureUsage(key = key, label = key, used = used, cap = 100, enabled = enabled)

    @Test
    fun `an unused skill says it is on and names its button`() {
        show(feature("suggest_reply"))
        compose.onNodeWithText("Draft a reply").assertExists()
        compose.onNodeWithText("On").assertExists()
        compose.onNodeWithText("Draft with Lou", substring = true).assertExists()
    }

    @Test
    fun `a used skill says what happened to the work`() {
        show(
            feature("suggest_reply", used = 12).copy(
                outcomes = listOf(AiOutcomeLine("sent as written", 9), AiOutcomeLine("not used", 3)),
                outcomesRecorded = 12,
            ),
        )
        compose.onNodeWithText("12 this month").assertExists()
        compose.onNodeWithText("9 sent as written · 3 not used").assertExists()
    }

    @Test
    fun `a skill that is off comes last and opens the settings`() {
        show(feature("voicemail_intake", enabled = false), feature("call_wrapup"))
        val off = compose.onNodeWithText("Pick out what a caller needs").getUnclippedBoundsInRoot().top
        val on = compose.onNodeWithText("Write down your call notes").getUnclippedBoundsInRoot().top
        assertTrue("on at $on, off at $off", on < off)
        compose.onNodeWithContentDescription("Turn on: Pick out what a caller needs").performClick()
        assertEquals(1, opened)
    }

    @Test
    fun `somebody who cannot change it is offered no switch`() {
        show(feature("voicemail_intake", enabled = false), canTurnOn = false)
        compose.onAllNodesWithText("Turn on").assertCountEquals(0)
    }

    @Test
    fun `the limit shows when it is close and when it is used up`() {
        show(feature("suggest_reply", used = 80), feature("enrich", used = 100))
        compose.onNodeWithText("80 of 100").assertExists()
        compose.onNodeWithText("Close to this month's limit", substring = true).assertExists()
        compose.onNodeWithText("limit is used up", substring = true).assertExists()
    }
}
