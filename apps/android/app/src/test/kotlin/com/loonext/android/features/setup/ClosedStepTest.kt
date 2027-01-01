package com.loonext.android.features.setup

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.model.ClosedWorkspace
import com.loonext.android.core.model.LockedWorkspace
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Membership
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp")
class ClosedStepTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val pressed = mutableListOf<String>()

    private fun show(
        role: String = MemberRole.OWNER,
        renewsOn: String? = "2027-01-08T18:00:00Z",
        memberships: List<Membership> = emptyList(),
        opening: String? = null,
        failure: String? = null,
        locked: List<LockedWorkspace> = emptyList(),
        isClosedToo: Boolean = true,
    ) {
        val closed = ClosedWorkspace("c1", "Harbour Painting", role, "2027-01-23T18:00:00Z", renewsOn)
        val step = RootState.NeedsWorkspace(
            me = Me(
                user_id = "u1",
                display_name = "Jo Painter",
                memberships = memberships,
                closed_workspaces = listOfNotNull(closed.takeIf { isClosedToo }),
                locked_workspaces = locked,
            ),
            opening = opening,
            failure = failure,
        )
        compose.setContent {
            LoonextTheme {
                ClosedStep(
                    step,
                    onReopen = { pressed += "reopen $it" },
                    onJoin = { _, _ -> },
                    onStartNew = { pressed += "start new" },
                    onRefresh = { pressed += "back" },
                    onSignOut = {},
                )
            }
        }
    }

    @Test
    fun theOwnerSeesWhenItIsErasedAndReopensItInOneTap() {
        show()
        compose.onNodeWithText("Harbour Painting is closed").assertIsDisplayed()
        compose.onNodeWithText("It will be erased on Jan 23, 2027", substring = true).assertIsDisplayed()
        compose.onNodeWithText("renews on Jan 8, 2027", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Reopen Harbour Painting").performClick()
        compose.onNodeWithText("Start a new workspace").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(listOf("reopen c1", "start new"), pressed) }
    }

    @Test
    fun theCrewIsToldWhoCanReopenIt() {
        show(role = MemberRole.MEMBER, renewsOn = null)
        compose.onNodeWithText("The owner can reopen it until Jan 23, 2027. After that it is erased.").assertIsDisplayed()
        compose.onNodeWithText("Reopen Harbour Painting").assertDoesNotExist()
    }

    @Test
    fun somebodyWithAnotherWorkspaceGoesBackToIt() {
        show(memberships = listOf(Membership("c2", "Brightside Plumbing", MemberRole.OWNER, SubscriptionStatus.ACTIVE)))
        compose.onNodeWithText("Start a new workspace").assertDoesNotExist()
        compose.onNodeWithContentDescription("Back").performClick()
        compose.runOnIdle { assertEquals(listOf("back"), pressed) }
    }

    @Test
    fun nothingCanBePressedTwiceWhileItReopens() {
        show(opening = "c1")
        compose.onNodeWithText("Reopening…").assertIsNotEnabled()
        compose.onNodeWithText("Start a new workspace").performScrollTo().assertIsNotEnabled()
    }

    @Test
    fun saysWhyItCouldNotBeReopened() {
        show(failure = "This workspace is being erased.")
        compose.onNodeWithText("This workspace is being erased.").assertIsDisplayed()
    }

    @Test
    fun aLockedOneSaysSoAndOffersNothingToPressForIt() {
        show(locked = listOf(LockedWorkspace("c9", "Cedar Plumbing")), isClosedToo = false)
        compose.onNodeWithText("Cedar Plumbing is locked for now").assertIsDisplayed()
        compose.onNodeWithText("Our support is finding out whose it is.", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Reopen", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Start a new workspace").assertDoesNotExist()
    }

    @Test
    fun aClosedOneStandsBelowALockedOne() {
        show(locked = listOf(LockedWorkspace("c9", "Cedar Plumbing")))
        compose.onNodeWithText("Cedar Plumbing is locked for now").assertIsDisplayed()
        compose.onNodeWithText("Harbour Painting is closed").performScrollTo().assertIsDisplayed()
    }
}
