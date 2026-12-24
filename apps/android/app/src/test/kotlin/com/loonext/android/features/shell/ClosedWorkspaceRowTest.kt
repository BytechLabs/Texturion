package com.loonext.android.features.shell

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.model.ClosedWorkspace
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp")
class ClosedWorkspaceRowTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened = 0

    private fun show(role: String) {
        val closed = ClosedWorkspace("c9", "Harbour Painting", role, "2027-01-23T18:00:00Z")
        val me = previewMe().copy(closed_workspaces = listOf(closed))
        compose.setContent {
            LoonextTheme {
                AccountSheetContent(
                    me = me,
                    companyId = me.memberships.single().company_id,
                    unreadNotifications = 0,
                    theme = "light",
                    onSelectTheme = {},
                    onOpenContacts = {},
                    onOpenNotifications = {},
                    onOpenSettings = {},
                    onSwitchWorkspace = {},
                    onOpenClosedWorkspace = { opened++ },
                    onSignOut = {},
                    onDismiss = {},
                )
            }
        }
    }

    @Test
    fun `an owner finds the workspace they closed next to the open one`() {
        show(MemberRole.OWNER)
        compose.onNodeWithText("Harbour Painting").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(1, opened) }
    }

    @Test
    fun `the crew of a closed workspace has nothing to do there`() {
        show(MemberRole.MEMBER)
        compose.onNodeWithText("Harbour Painting").assertDoesNotExist()
    }
}
