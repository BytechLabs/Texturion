package com.loonext.android.features.thread

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AttachmentViewerTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun opensPhotoInLightTheme() = openAndZoom(dark = false)

    @Test
    fun opensPhotoInDarkTheme() = openAndZoom(dark = true)

    @Test
    fun showsANotesPhotoAndNamedFileUnderItsText() {
        val opened = mutableListOf<String>()
        val note = Message(
            id = "note",
            conversation_id = "c1",
            direction = MessageDirection.NOTE,
            body = "Pressure regulator reads 90 psi at the hose bib. Flag it while we're there.",
            created_at = "2026-07-15T13:54:00Z",
            attachments = listOf(
                AttachmentSummary("spec", "application/pdf", 193_000, "heater-spec.pdf"),
                AttachmentSummary("gauge", "image/jpeg", 123_000, "gauge.jpg"),
            ),
        )
        val photoSource = photoFixture()
        compose.setContent {
            LoonextTheme(darkTheme = false) {
                Surface(Modifier.testTag("note")) {
                    MessageBubble(
                        message = note,
                        authorName = "Sam Rivera",
                        onPress = {},
                        onRetry = {},
                        mintAttachmentUrl = { photoSource },
                        onOpenAttachment = { opened += it.id },
                    )
                }
            }
        }

        val photo = compose.onNodeWithContentDescription("gauge.jpg")
        compose.waitUntil(timeoutMillis = 5_000) { photo.isDisplayed() }
        val text = compose.onNodeWithText(note.body, useUnmergedTree = true)
        assertTrue(photo.getUnclippedBoundsInRoot().top > text.getUnclippedBoundsInRoot().top)
        saveEvidence("note-files", compose.onNodeWithTag("note"))

        compose.onNodeWithText("heater-spec.pdf").performClick()
        assertEquals(listOf("spec"), opened)
    }

    @Test
    fun deletesANotesFileFromItsMenuAndItsPhotoFromTheViewer() {
        val deleted = mutableListOf<String>()
        showFiles(MessageDirection.NOTE, deleted)

        compose.onNodeWithContentDescription("Actions for heater-spec.pdf").performClick()
        compose.onNodeWithText("Save").assertIsDisplayed()
        compose.onNodeWithText("Delete file").performClick()
        assertEquals(listOf("spec"), deleted)

        compose.onNodeWithContentDescription("gauge.jpg").performClick()
        compose.onNodeWithContentDescription("Delete file").performClick()
        compose.onNode(isDialog()).assertDoesNotExist()
        assertEquals(listOf("spec", "gauge"), deleted)
    }

    @Test
    fun aCustomersFilesCanOnlyBeSaved() {
        showFiles(MessageDirection.INBOUND, mutableListOf())
        compose.onNodeWithContentDescription("Actions for heater-spec.pdf").assertDoesNotExist()
        compose.onNodeWithContentDescription("gauge.jpg").performClick()
        compose.onNodeWithText("Save").assertIsDisplayed()
        compose.onNodeWithContentDescription("Delete file").assertDoesNotExist()
    }

    @Test
    fun aNotesVideoShowsItsStillAndPlaysWhenPressed() {
        val asked = mutableListOf<String>()
        val still = photoFixture()
        compose.setContent {
            LoonextTheme {
                Surface {
                    MessageBubble(
                        message = Message(
                            id = "m1",
                            conversation_id = "c1",
                            direction = MessageDirection.NOTE,
                            body = "The noise comes from the pump.",
                            created_at = "2026-07-15T13:54:00Z",
                            attachments = listOf(
                                AttachmentSummary("clip", "video/mp4", 9_000_000, "pump.mp4", has_preview = true),
                            ),
                        ),
                        authorName = "Sam Rivera",
                        onPress = {},
                        onRetry = {},
                        mintAttachmentUrl = { asked += "still"; still },
                        mintOriginalAttachmentUrl = { asked += "video"; still },
                        onOpenAttachment = {},
                    )
                }
            }
        }
        compose.waitUntil(timeoutMillis = 5_000) { asked.isNotEmpty() }
        assertEquals("the video waits for a press", listOf("still"), asked)

        compose.onNodeWithContentDescription("Video").performClick()
        compose.onNode(isDialog()).assertIsDisplayed()
        compose.waitUntil(timeoutMillis = 5_000) { "video" in asked }
    }

    private fun showFiles(direction: String, deleted: MutableList<String>) {
        val photoSource = photoFixture()
        compose.setContent {
            LoonextTheme {
                Surface {
                    MessageBubble(
                        message = Message(
                            id = "m1",
                            conversation_id = "c1",
                            direction = direction,
                            body = "The heater's spec sheet and gauge.",
                            created_at = "2026-07-15T13:54:00Z",
                            attachments = listOf(
                                AttachmentSummary("spec", "application/pdf", 193_000, "heater-spec.pdf"),
                                AttachmentSummary("gauge", "image/jpeg", 123_000, "gauge.jpg"),
                            ),
                        ),
                        authorName = "Sam Rivera",
                        onPress = {},
                        onRetry = {},
                        mintAttachmentUrl = { photoSource },
                        onOpenAttachment = {},
                        onDeleteFile = { deleted += it.id },
                    )
                }
            }
        }
        compose.waitUntil(timeoutMillis = 5_000) { compose.onNodeWithContentDescription("gauge.jpg").isDisplayed() }
    }

    private fun openAndZoom(dark: Boolean) {
        val source = photoFixture()
        val originalMints = AtomicInteger()
        val longPresses = AtomicInteger()
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                Surface {
                    SignedAttachmentImage(
                        attachment = AttachmentSummary("photo", "image/jpeg", null),
                        mintUrl = { source },
                        mintOriginal = {
                            originalMints.incrementAndGet()
                            source
                        },
                        onLongPress = { longPresses.incrementAndGet() },
                    )
                }
            }
        }

        assertEquals(0, originalMints.get())
        compose.onNodeWithContentDescription("Photo").performClick()
        compose.onNodeWithText("Save").assertIsDisplayed()
        compose.waitUntil { originalMints.get() == 1 }
        compose.onNodeWithContentDescription("Zoom in").performClick()
        compose.onNodeWithText("150%").assertIsDisplayed()

        val mode = if (dark) "dark" else "light"
        saveEvidence("attachment-viewer-$mode", compose.onNode(isDialog()))

        compose.onNodeWithContentDescription("Reset zoom").performClick()
        compose.onNodeWithText("100%").assertIsDisplayed()
        compose.onNodeWithContentDescription("Close").performClick()
        compose.onNode(isDialog()).assertDoesNotExist()
        compose.onNodeWithContentDescription("Photo").performTouchInput { longClick() }
        assertEquals(1, longPresses.get())
    }

    private fun saveEvidence(name: String, node: SemanticsNodeInteraction) {
        val directory = File("build/screenshots/evidence").apply { mkdirs() }
        File(directory, "$name.png").outputStream().use { output ->
            node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, output)
        }
    }

    private fun photoFixture(): String {
        val evidencePhoto = System.getenv("LOONEXT_MEDIA_EVIDENCE_PHOTO")?.let(::File)
        if (evidencePhoto?.isFile == true) return Uri.fromFile(evidencePhoto).toString()

        val file = File(compose.activity.cacheDir, "attachment-test.jpg")
        val bitmap = Bitmap.createBitmap(400, 300, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLUE }
        canvas.drawColor(Color.GREEN)
        canvas.drawCircle(200f, 150f, 120f, paint)
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        return Uri.fromFile(file).toString()
    }
}
