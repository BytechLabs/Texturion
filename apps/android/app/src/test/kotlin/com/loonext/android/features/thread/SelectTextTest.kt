package com.loonext.android.features.thread

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.features.settings.WindowReader
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SelectTextTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun `a text opens on its own, so a part of it can be copied`() {
        val words = "Side gate is open, the code is 4521. The shutoff is behind the dryer, and my cell is (415) 555-0199."
        var closed = 0
        compose.setContent {
            LoonextTheme {
                MessageActionsSheet(
                    message = Message(
                        id = "m1", conversation_id = "c1", direction = MessageDirection.INBOUND, body = words,
                        created_at = "2026-07-15T00:00:00Z",
                    ),
                    authorName = "Maria Alvarez", theirZone = null,
                    viewer = RecordViewer.of(MemberRole.OWNER), meUserId = "usr_1",
                    onToggleDone = {}, onTogglePin = {}, onRetry = {}, onMakeTask = {}, onOpenTask = {},
                    onEdit = {}, onAddFiles = {}, onCopied = {}, onDelete = {}, onDismiss = { closed++ },
                )
            }
        }
        val sheet = WindowReader(compose)
        sheet.waitUntil("the message's menu") { sheet.shows("Copy text") }
        sheet.keepPicture("message-menu")
        sheet.press("Select text")

        assertTrue(sheet.shows(words))
        assertFalse(sheet.shows("Copy text"))
        assertEquals(0, closed)
        sheet.keepPicture("message-select-text")
    }
}
