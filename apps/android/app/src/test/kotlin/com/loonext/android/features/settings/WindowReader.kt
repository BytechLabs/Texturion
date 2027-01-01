package com.loonext.android.features.settings

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getAllSemanticsNodes
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.text.AnnotatedString
import java.io.File
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowLooper

/**
 * Reads and presses what the open dialog shows, from its views: the test rule's own finders wait
 * forever on a dialog with a text field in it.
 */
internal class WindowReader(private val compose: AndroidComposeTestRule<*, out ComponentActivity>) {

    /** Presses a button on the page under the dialog. */
    fun pressOnPage(words: String) {
        settle()
        nodes(compose.activity.window.decorView).single { it.words() == words && it.isButton() }.press()
    }

    /** Whether the dialog has a line that is, or with [partly] contains, [words]. */
    fun shows(words: String, partly: Boolean = false) =
        dialog().any { if (partly) words in it.words() else it.words() == words }

    fun canPress(words: String) = SemanticsProperties.Disabled !in button(words).config

    /** Whether the cursor is in the field that [words] are about. */
    fun hasFocus(words: String) =
        dialog(isMerged = false).any { node ->
            node.config.getOrNull(SemanticsProperties.Focused) == true && node.children.any { it.words() == words }
        }

    fun press(words: String) = button(words).press()

    /** Types in the dialog's field, or in the one that [label] names where it has several. */
    fun type(words: String, label: String? = null) {
        val field = dialog().single {
            SemanticsActions.SetText in it.config &&
                (label == null || label in it.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty())
        }
        field.config[SemanticsActions.SetText].action!!.invoke(AnnotatedString(words))
        settle()
    }

    fun waitUntil(what: String, isTrue: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 30_000
        while (!isTrue()) {
            check(System.currentTimeMillis() < deadline) { "Still waiting: $what" }
            settle()
            Thread.sleep(10)
        }
    }

    /** Keeps what the dialog looks like with the build's pictures, for a pull request. */
    fun keepPicture(name: String) {
        val view = checkNotNull(ShadowDialog.getLatestDialog()?.window?.decorView)
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        compose.runOnUiThread {
            val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(picture))
            file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    private fun dialog(isMerged: Boolean = true) =
        ShadowDialog.getLatestDialog()?.window?.let { nodes(it.decorView, isMerged) }.orEmpty()

    private fun button(words: String) = dialog().single { it.words() == words && it.isButton() }

    private fun SemanticsNode.press() {
        config[SemanticsActions.OnClick].action!!.invoke()
        settle()
    }

    private fun SemanticsNode.words() = config.getOrNull(SemanticsProperties.Text).orEmpty().joinToString("") { it.text }

    private fun SemanticsNode.isButton() = SemanticsActions.OnClick in config

    private fun nodes(view: View, isMerged: Boolean = true) =
        roots(view).flatMap { it.semanticsOwner.getAllSemanticsNodes(mergingEnabled = isMerged) }

    private fun roots(view: View): List<RootForTest> {
        val own = listOfNotNull(view as? RootForTest)
        val children = (view as? ViewGroup)?.let { group -> (0 until group.childCount).map(group::getChildAt) }.orEmpty()
        return own + children.flatMap(::roots)
    }

    private fun settle() {
        Snapshot.sendApplyNotifications()
        compose.mainClock.advanceTimeBy(200)
        ShadowLooper.idleMainLooper()
    }
}
