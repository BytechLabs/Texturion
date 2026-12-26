package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.requestFocus
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val DEFAULT_TEXT = "Thanks for texting us."
private val WORDS = mapOf("business_name" to "Ace Plumbing", "job_day" to "[day]")
private const val CLEAR_HINT = "Clear the box to go back to the default."

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AutoMessageFieldTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var text by mutableStateOf(DEFAULT_TEXT)

    private fun show() = compose.setContent {
        LoonextTheme {
            Column {
                AutoMessageField(
                    value = text,
                    label = "Your message",
                    words = WORDS,
                    defaultText = DEFAULT_TEXT,
                    maxLength = 1000,
                    enabled = true,
                    onChange = { text = it },
                )
                OutlinedTextField("", {}, Modifier.testTag("next"))
            }
        }
    }

    private fun messageBox() = compose.onNode(hasSetTextAction() and !hasTestTag("next"))

    @Test fun `the default and a blank box store nothing`() {
        assertNull(customMessage(DEFAULT_TEXT, DEFAULT_TEXT))
        assertNull(customMessage(" $DEFAULT_TEXT\n", DEFAULT_TEXT))
        assertNull(customMessage("   ", DEFAULT_TEXT))
        assertEquals("Back at 8.", customMessage(" Back at 8. ", DEFAULT_TEXT))
    }

    @Test fun `the default is the one the server sends, in the workspace's language`() {
        val key = "settings.awayDefault"
        assertEquals("From the server", defaultMessage("en", key, null, "From the server"))
        // The server names the owner's words once there are some, so the default is the app's copy.
        val french = defaultMessage("fr-CA", key, "Back at 8.", "Back at 8.")
        assertEquals(true, french.startsWith("Merci de nous avoir ecrit."))
    }

    @Test fun `the box shows names, and what is stored keeps its tokens`() {
        text = "{business_name} comes {job_day}."
        show()
        compose.onNodeWithContentDescription("Your message").performTextReplacement("Ace Plumbing comes [day]. Bye.")
        compose.runOnIdle { assertEquals("{business_name} comes {job_day}. Bye.", text) }
        compose.onAllNodesWithText("Ace Plumbing comes [day]. Bye.").assertCountEquals(1)
    }

    @Test fun `a cleared box gets the default back when you leave it`() {
        text = "Back at 8."
        show()
        compose.onAllNodesWithText(CLEAR_HINT).assertCountEquals(1)
        messageBox().requestFocus()
        messageBox().performTextClearance()
        compose.runOnIdle { assertEquals("", text) }
        compose.onNodeWithTag("next").requestFocus()
        compose.runOnIdle { assertEquals(DEFAULT_TEXT, text) }
        compose.onAllNodesWithText(CLEAR_HINT).assertCountEquals(0)
    }
}
