package com.loonext.android.features.inbox

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A card that comes in after the conversations pushes them down under somebody's thumb. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class GettingStartedKeptTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun steps(hasReplied: Boolean) = ownerSteps(previewMe().company!!.numbers, true, hasReplied, 1, "en")

    private fun remembered(audience: StartedAudience = StartedAudience.SETUP, companyId: String = "co_1", userId: String = "usr_1") =
        rememberedSteps(compose.activity, audience, companyId, previewMe().copy(user_id = userId), "en")

    @Test
    fun `the next step stands over the inbox from the first frame`() {
        keepSteps(compose.activity, StartedAudience.SETUP, "co_1", previewMe(), steps(hasReplied = false))
        // Nothing has been read yet when the first frame is drawn.
        compose.mainClock.autoAdvance = false
        compose.setContent {
            LoonextTheme {
                InboxTab(
                    graph = server.graph, companyId = "co_1", me = previewMe(), destination = null,
                    onDestinationConsumed = {}, onOpenThread = { _, _, _ -> }, onOpenTask = {}, onComposeNew = {},
                    onOpenContact = {}, onOpenTeam = {}, phoneLineId = null, scheduledOpen = false, onCloseScheduled = {},
                )
            }
        }
        compose.onNodeWithText("Next: Send your first reply").assertExists()
    }

    @Test
    fun `it is kept for one person, one workspace and one list`() {
        assertEquals(emptyList<StartedStep>(), remembered())
        keepSteps(compose.activity, StartedAudience.SETUP, "co_1", previewMe(), steps(hasReplied = true))
        assertEquals(steps(hasReplied = true), remembered())
        assertEquals(emptyList<StartedStep>(), remembered(userId = "usr_2"))
        assertEquals(emptyList<StartedStep>(), remembered(companyId = "co_2"))
        assertEquals(emptyList<StartedStep>(), remembered(StartedAudience.DOING_THE_JOB))
    }
}
