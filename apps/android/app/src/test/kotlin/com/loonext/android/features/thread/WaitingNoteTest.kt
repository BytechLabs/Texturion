package com.loonext.android.features.thread

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WaitingNoteTest {
    @get:Rule
    val compose = createComposeRule()

    private val pressed = mutableListOf<String>()

    private fun show(body: String, fileCount: Int = 0) = compose.setContent {
        WaitingNoteText(
            WaitingNote("n1", body, fileCount, noSignal = false, refusal = "This note is too long."),
            onRetry = { pressed += "retry" },
            onDelete = { pressed += "delete" },
        )
    }

    @Test
    fun `a refused note offers to try again, and to delete it once it is pressed`() {
        show("Gate code is 4521.")
        compose.onNodeWithText("Try again").performClick()
        compose.onAllNodesWithText("Delete").assertCountEquals(0)

        compose.onNodeWithText("Gate code is 4521.", useUnmergedTree = true).performClick()
        compose.onNodeWithText("Delete note").performClick()
        compose.onNodeWithText("Delete").performClick()
        assertEquals(listOf("retry", "delete"), pressed)
    }

    @Test
    fun `a file that was turned down can only be deleted`() {
        show("", fileCount = 1)
        compose.onAllNodesWithText("Try again").assertCountEquals(0)
        compose.onNodeWithText("Delete").performClick()
        compose.onNodeWithText("Delete this file?").assertExists()
    }
}
