package com.loonext.android.features.contacts

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.nio.IntBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A customer's Files tab: every conversation and task, seen without leaving the app. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class ContactFilesTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    /** A sample photo on disk: a wall with a panel on it. */
    private fun photo(n: Int): String {
        val bitmap = Bitmap.createBitmap(240, 240, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.HSVToColor(floatArrayOf(30f + n * 40f, 0.25f, 0.85f)))
        val panel = Paint().apply { color = Color.HSVToColor(floatArrayOf(200f + n * 20f, 0.3f, 0.45f)) }
        canvas.drawRect(60f + n * 6, 40f, 180f, 210f, panel)
        // Robolectric's pixel buffers have to be first used from this thread, not the loader's.
        bitmap.copyPixelsToBuffer(IntBuffer.allocate(240 * 240))
        return File.createTempFile("photo-$n", ".png").apply {
            deleteOnExit()
            outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }.toURI().toString()
    }

    private fun item(id: String, kind: String, name: String?, url: String) =
        """{"id":"$id","source":"task","kind":"$kind","file_name":${name?.let { "\"$it\"" }},
          "content_type":"${if (kind == "image") "image/png" else "application/pdf"}","size_bytes":48000,
          "created_at":"2026-12-02T15:00:00Z","url":"$url"}"""

    private fun show(photos: Int, dark: Boolean = false, locale: String = "en") {
        server.answer(
            "GET /v1/contacts/k1",
            """{"id":"k1","name":"Dana Whitfield","phone_e164":"+14165550188","opted_out":false,
              "created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"}""",
        )
        val items = (0 until photos).map { item("p$it", "image", "panel-$it.png", photo(it)) } +
            item("f1", "file", "permit.pdf", "https://files.example/permit") +
            item("f2", "file", null, "https://files.example/2")
        server.answer(
            "GET /v1/contacts/k1/attachments",
            """{"data":[${if (photos < 0) "" else items.joinToString(",")}],"next_cursor":null}""",
        )
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        ContactDetailScreen(
                            graph = server.graph,
                            mutations = ContactMutations(server.graph.api, server.url),
                            companyId = "co_1",
                            contactId = "k1",
                            role = "owner",
                            onBack = {},
                            onOpenConversation = {},
                            onComposeNew = {},
                        )
                    }
                }
            }
        }
        waitFor("Dana Whitfield")
        compose.onNodeWithText(if (locale == "en") "Files" else "Fichiers").performClick()
    }

    private fun waitFor(text: String) = compose.waitUntil(5_000) {
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun shoot(name: String) {
        // The photos are read off the main thread.
        repeat(10) {
            Thread.sleep(50)
            compose.waitForIdle()
        }
        keep(name, compose.onRoot().captureToImage().asAndroidBitmap())
    }

    private fun keep(name: String, picture: Bitmap) {
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun `the newest photos and files show, and the rest are one press away`() {
        show(photos = 8)
        waitFor("permit.pdf")
        shoot("customer-files")
        assertEquals(6, compose.onAllNodes(hasContentDescription("panel-", substring = true)).fetchSemanticsNodes().size)
        compose.onNodeWithText("See all photos and files").performClick()
        waitFor("Photos and files")
        shoot("customer-files-all")
        assertEquals(8, compose.onAllNodes(hasContentDescription("panel-", substring = true)).fetchSemanticsNodes().size)
        compose.onNodeWithContentDescription("Back").performClick()
        // Back on the tab they left, not on Details.
        waitFor("See all photos and files")
        assertTrue(server.sent.none { "/v1/conversations/" in it && "attachments" in it })
    }

    @Test
    fun `holding a file offers to save or report it`() {
        show(photos = 2)
        waitFor("permit.pdf")
        compose.onNodeWithText("permit.pdf").performTouchInput { longClick() }
        waitFor("Save")
        keep("customer-files-menu", compose.pictureOfAllWindows())
        compose.onNodeWithText("Report this file").performClick()
        waitFor("Report")
        assertTrue(server.sent.none { "report" in it })
    }

    @Test
    fun `a photo opens in the app, and nothing more is offered when that is all`() {
        show(photos = 2, dark = true, locale = "fr-CA")
        waitFor("permit.pdf")
        waitFor("Fichier")
        shoot("customer-files-dark-fr")
        assertTrue(compose.onAllNodes(hasText("Voir les photos et fichiers")).fetchSemanticsNodes().isEmpty())
        compose.onNodeWithContentDescription("panel-1.png").performClick()
        compose.waitUntil(5_000) {
            compose.onAllNodes(hasContentDescription("Fermer")).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun `a customer with nothing shared says where files come from`() {
        show(photos = -1)
        waitFor("Photos and files from their texts, notes and tasks show here.")
    }
}
