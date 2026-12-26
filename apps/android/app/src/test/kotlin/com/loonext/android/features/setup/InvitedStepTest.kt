package com.loonext.android.features.setup

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.Me
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.temporal.ChronoUnit
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp")
class InvitedStepTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val invite = Invite(
        id = "i1",
        company_id = "c1",
        email = "jo@example.test",
        role = "member",
        invited_by = "u2",
        expires_at = Instant.now().plus(7, ChronoUnit.DAYS).toString(),
        created_at = "2026-12-23T00:00:00Z",
        company_name = "Harbour Painting",
    )
    private val joined = mutableListOf<Pair<String, String>>()
    private var refreshes = 0

    private fun show(name: String, failure: String? = null, isInviteRefused: Boolean = false) {
        val step = RootState.NeedsWorkspace(
            me = Me(user_id = "u1", display_name = name, memberships = emptyList()),
            invites = listOf(invite),
            failure = failure,
            isInviteRefused = isInviteRefused,
        )
        compose.setContent {
            LoonextTheme {
                InvitedStep(
                    step,
                    onJoin = { invite, name -> joined += invite.id to name },
                    onSetUpOwn = {},
                    onRefresh = { refreshes++ },
                    onSignOut = {},
                )
            }
        }
    }

    @Test
    fun joinsInOneTapWhenTheirNameIsKnown() {
        show(name = "Jo Painter")
        compose.onNodeWithText("Your name").assertDoesNotExist()
        compose.onNodeWithText("Join Harbour Painting").performClick()
        compose.runOnIdle { assertEquals(listOf("i1" to "Jo Painter"), joined) }
    }

    @Test
    fun asksForAMissingNameFirst() {
        show(name = "")
        compose.onNodeWithText("Join Harbour Painting").assertIsNotEnabled()
        compose.onNodeWithText("Your name").performTextInput(" Jo Painter ")
        compose.onNodeWithText("Join Harbour Painting").assertIsEnabled().performClick()
        compose.runOnIdle { assertEquals(listOf("i1" to "Jo Painter"), joined) }
    }

    @Test
    fun saysWhyJoiningFailed() {
        show(name = "Jo Painter", failure = "You're offline.")
        compose.onNodeWithText("You're offline.").assertIsDisplayed()
        compose.onNodeWithText("Join Harbour Painting").assertIsEnabled()
    }

    @Test
    fun anInviteThatCannotBeUsedIsTitledSoAndLooksForANewOne() {
        show(name = "Jo Painter", failure = "This invite is no longer valid.", isInviteRefused = true)
        compose.onNodeWithText("This invite can't be used").assertIsDisplayed()
        compose.onNodeWithText("You're invited").assertDoesNotExist()
        compose.onNodeWithText("Join Harbour Painting").assertDoesNotExist()
        compose.onNodeWithText("Set up my own business").assertIsDisplayed()
        compose.onNodeWithText("Check again").performClick()
        compose.runOnIdle { assertEquals(1, refreshes) }
    }

    @Test
    fun pullingDownLooksForInvitesAgain() {
        show(name = "Jo Painter")
        compose.onRoot().performTouchInput { swipeDown(startY = height * 0.25f, endY = height * 0.8f) }
        compose.runOnIdle { assertEquals(1, refreshes) }
    }
}
