package com.loonext.android.features.thread

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.ScheduledMessage
import com.loonext.android.features.compose.ScheduleOutcome
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h740dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ScheduledStripTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val changes = mutableListOf<ScheduledTextChange>()
    private val canceled = mutableListOf<String>()
    private val sentNow = mutableListOf<String>()
    private var outcome: (ScheduledTextChange) -> ScheduleOutcome = { ScheduleOutcome.Scheduled }

    private fun waiting(id: String, status: String = "pending", actions: List<String> = listOf("edit", "cancel")) =
        ScheduledMessage(
            id = id,
            conversation_id = "thread",
            body = "Text $id",
            send_at = "2099-01-15T16:00:00Z",
            clock_timezone = "America/Toronto",
            status = status,
            held_reason_key = "domain.scheduledHoldCustomerReplied".takeIf { status == "held" },
            allowed_actions = actions,
        )

    private fun show(vararg rows: ScheduledMessage, locale: String = MessageLocale.EN) = compose.setContent {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            LoonextTheme {
                Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(vertical = 12.dp)) {
                    ScheduledStrip(
                        rows = rows.toList(),
                        clock = null,
                        onSend = { sentNow += it },
                        onUpdate = { _, change ->
                            changes += change
                            outcome(change)
                        },
                        onCancel = { canceled += it },
                    )
                }
            }
        }
    }

    @Test
    fun `a waiting text says when it goes out and is changed by pressing it`() {
        show(waiting("a"))
        // The hour and its AM never part at the end of a line.
        compose.onNodeWithText("11\u00A0AM", substring = true).assertExists()
        compose.onNodeWithText("Goes out", substring = true).assertExists()
        compose.onNode(hasText("Text a") and hasClickAction()).assertHeightIsAtLeast(48.dp).performClick()
        listOf("Send now", "Edit text", "Change time").forEach { compose.onNodeWithText(it).assertExists() }
        compose.onNodeWithText("Don't send").performClick()
        compose.waitForIdle()
        assertEquals(listOf("a"), canceled)
        assertEquals(emptyList<ScheduledTextChange>(), changes)
    }

    @Test
    fun `a held text is sent right away once the late hour there is confirmed`() {
        outcome = { if (it.quietHoursConfirmed) ScheduleOutcome.Scheduled else ScheduleOutcome.NeedsQuietHoursConfirm(22) }
        show(waiting("a", status = "held"))
        compose.onNodeWithText("They wrote back first, so this text hasn't gone out.").assertExists()
        compose.onNodeWithText("Send now").performClick()
        compose.waitForIdle()
        compose.onAllNodesWithText("Send now")[1].performClick()
        compose.waitForIdle()
        assertEquals(
            listOf(ScheduledTextChange(sendNow = true), ScheduledTextChange(sendNow = true, quietHoursConfirmed = true)),
            changes,
        )
    }

    /** D317. */
    private fun unsent(id: String) = waiting(id, status = "held").copy(held_reason_key = "domain.scheduledHoldNeedsYes", needs_yes = true)

    @Test
    fun `one that nobody has sent goes with Send, whatever the hour`() {
        show(unsent("a"))
        compose.onNodeWithText("Nobody has sent this yet.").assertExists()
        compose.onNodeWithText("Send").performClick()
        compose.waitForIdle()
        assertEquals(listOf("a"), sentNow)
        assertEquals(emptyList<ScheduledTextChange>(), changes)

        compose.onNode(hasText("Text a") and hasClickAction()).performClick()
        listOf("Edit text", "Change time").forEach { compose.onNodeWithText(it).assertExists() }
        compose.onNodeWithText("Send now").assertDoesNotExist()
        // Beside Send, and not in here as well.
        compose.onNodeWithText("Don't send").performClick()
        compose.waitForIdle()
        assertEquals(listOf("a"), canceled)
    }

    private fun optedOut(id: String) =
        unsent(id).copy(held_reason_key = "domain.scheduledHoldNeedsYesOptedOut", allowed_actions = listOf("cancel"))

    @Test
    fun `one to somebody who opted out can only be marked as told`() {
        show(optedOut("a"))
        compose.onNodeWithText("Not sent").assertExists()
        for (gone in listOf("Send", "Don't send")) compose.onNodeWithText(gone).assertDoesNotExist()
        compose.onNodeWithText("Mark as told").performClick()
        compose.waitForIdle()
        assertEquals(listOf("a"), canceled)
    }

    @Test
    fun `picture of one nobody has sent, beside one that is held`() {
        show(
            unsent("a").copy(body = "Hi Maria, your appointment is now Thu 9 AM to 11 AM."),
            optedOut("c").copy(body = "Your appointment is now Fri 1 PM."),
            waiting("b", status = "held").copy(body = "Still thinking about that quote?"),
        )
        compose.keepPicture("unsent-text")
    }

    @Test
    fun `a long queue folds to the next one and any that is stuck`() {
        show(waiting("a"), waiting("b"), waiting("c", status = "held"), waiting("d"))
        compose.onNodeWithText("Text b").assertDoesNotExist()
        compose.onNodeWithText("Text c").assertExists()
        compose.onNodeWithText("Show all 4").performClick()
        listOf("a", "b", "c", "d").forEach { compose.onNodeWithText("Text $it").assertExists() }
    }

    @Test
    fun `picture of one waiting and one held`() {
        show(
            waiting("a").copy(body = "Morning Maria. Sam is on the way with the new heater, about 20 minutes out."),
            waiting("b", status = "held").copy(body = "Still thinking about that quote?"),
        )
        compose.onNodeWithText("Morning Maria", substring = true).performClick()
        val file = File("build/screenshots/evidence/scheduled-texts.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun `somebody who may not change it only sees it`() {
        show(waiting("a", actions = emptyList()))
        compose.onNode(hasText("Text a") and hasClickAction()).assertDoesNotExist()
        compose.onNodeWithText("Text a").assertExists()
    }
}
