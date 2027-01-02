package com.loonext.android.features.thread

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** D349: a reported file says so where it was, and an owner or admin can release it there. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FileHoldTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val released = mutableListOf<String>()
    private val isInView = mutableStateOf(true)
    private var held = 0

    private fun show(mayRelease: Boolean, pressed: String?, dark: Boolean = false) {
        val release: suspend (String) -> Unit = { released += it }
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                Surface {
                    FileHoldHost(release.takeIf { mayRelease }) {
                        if (isInView.value) MessageBubble(
                            message = Message(
                                id = "m1",
                                conversation_id = "c1",
                                direction = MessageDirection.INBOUND,
                                body = "Here is the leak.",
                                created_at = "2026-07-15T13:54:00Z",
                                attachments = listOf(
                                    AttachmentSummary("leak", "image/jpeg", 123_000, "leak.jpg"),
                                    AttachmentSummary("spec", "application/pdf", 193_000, "heater-spec.pdf", quarantined_at = "2026-07-15T14:00:00Z"),
                                    AttachmentSummary("voice", "audio/mpeg", 93_000, quarantined_at = "2026-07-15T14:00:00Z"),
                                ),
                            ),
                            authorName = "Dana",
                            onPress = { held++ },
                            onRetry = {},
                            mintAttachmentUrl = {
                                if (it !in released) throw ApiException(ApiErrorCode.FORBIDDEN, "On hold", 403)
                                "file:///leak.jpg"
                            },
                            onOpenAttachment = {},
                            modifier = Modifier.padding(16.dp),
                        )
                    }
                }
            }
        }
        compose.waitUntil(5_000) { compose.onNodeWithContentDescription("leak.jpg, On hold").isDisplayed() }
        compose.keepPicture(if (dark) "file-on-hold-thread-dark" else "file-on-hold-thread")
        pressed?.let { compose.onNodeWithText(it).performClick() }
    }

    @Test
    fun anOwnerOrAdminReleasesItWhereItWas() {
        show(mayRelease = true, pressed = "heater-spec.pdf")
        compose.keepPicture("file-on-hold")
        compose.onNodeWithText("Release file").performClick()
        compose.waitUntil(5_000) { compose.onNodeWithContentDescription("Save").isDisplayed() }
        assertEquals(listOf("spec"), released)
        compose.onNodeWithText("This file is on hold").assertDoesNotExist()

        // Scrolled away and back: the list still has the old answer.
        isInView.value = false
        compose.waitForIdle()
        isInView.value = true
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Save").assertExists()
    }

    @Test
    fun holdingItOpensTheMenuOfTheText() {
        show(mayRelease = true, pressed = null)
        compose.onNodeWithContentDescription("leak.jpg, On hold").performTouchInput { longClick() }
        compose.onNodeWithText("heater-spec.pdf").performTouchInput { longClick() }
        compose.runOnIdle { assertEquals(2, held) }
    }

    @Test
    fun anybodyElseReadsWhoCan() {
        show(mayRelease = false, pressed = "Audio message", dark = true)
        compose.onNodeWithText("An owner or admin can release it.", substring = true).assertExists()
        compose.keepPicture("file-on-hold-member")
        compose.onNodeWithText("Release file").assertDoesNotExist()
        compose.onNodeWithText("Close").performClick()
        compose.onNodeWithContentDescription("leak.jpg, On hold").assertExists()
    }
}
